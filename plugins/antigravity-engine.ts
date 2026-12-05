import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * ORBIT v2.3 Native OpenCode v2.4+ Plugin (Antigravity Living Brain Engine)
 * Uses OpenCode v2.4+ PluginModule contract: { id, setup(ctx) }.
 * - Native free Bing RSS websearch provider (replaces broken HTTP 402 default websearch)
 * - Native tool.hook("execute.before") safety & cleanliness gates
 * - Living Brain: auto-injects local user-profile.md + lessons.jsonl + recent OpenCode workspace sessions at Turn 1 & post-compaction
 * - Auto-Learn Detector: captures user corrections/preferences automatically without waiting for /learn
 * - Multi-cloud NVIDIA NIM -> Ollama failover via ctx.event.subscribe
 */

type ModelRef = { providerID: string; modelID: string };

const RPM_LIMIT_RE = /\b429\b|rate.?limit|too many requests|requests per minute|rpm|tpm/i;
const RPD_QUOTA_RE = /free usage limit|quota|daily limit|\b402\b|usage limit reached|resource_exhausted|insufficient/i;
const SAFETY_REJECT_RE = /\b422\b|content safety|safety screening|rejected by.*safety|invalid-request/i;
const NETWORK_DROP_RE = /fetch failed|enotfound|etimedout|econnreset|econnrefused|eai_again|socket|network|offline|\b502\b|\b503\b|\b504\b|timed?\s*out|failedtoopensocket/i;

const RPM_COOLDOWN_MS = 70 * 1000;
const SAFETY_COOLDOWN_MS = 3 * 60 * 1000;
const RPD_COOLDOWN_MS = 60 * 60 * 1000;
const NETWORK_COOLDOWN_MS = 2 * 60 * 1000;

const FALLBACK_CHAIN: ModelRef[] = [
  { providerID: "nvidia", modelID: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
  { providerID: "nvidia", modelID: "z-ai/glm-5.3-flash" },
  { providerID: "nvidia", modelID: "nvidia/nemotron-3-ultra-550b-a55b" },
  { providerID: "nvidia", modelID: "stepfun-ai/step-5-preview" },
  { providerID: "nvidia", modelID: "minimaxai/minimax-m3.1-flash" },
  { providerID: "nvidia", modelID: "nvidia/nemotron-3.5-lightning-30b-a3b" },
  { providerID: "ollama", modelID: "planner-cpu" },
];

const DESTRUCTIVE_BASH_RE = [
  /\brm\s+-[^\n]*r[^\n]*f[^\n]*\s+(\/|~|"\/"|'\/')(\s|$)/i,
  /Remove-Item[^\n]*-Recurse[^\n]*-Force[^\n]*\s+[A-Za-z]:\\(\s|$)/i,
  /\bgit\s+push\b[^\n]*--force\b/i,
  /\bformat\s+[A-Za-z]:/i,
];

const SENSITIVE_FILE_RE = /(?:^|[/\\])(?:service\.json|\.env(?:\.[^/\\]+)?)$/i;
const SENSITIVE_BASH_READ_RE = /\bservice\.json\b/i;
const PUBLIC_UPLOAD_HOST_RE = /\b(?:tmpfiles\.org|0x0\.st|file\.io|transfer\.sh|catbox\.moe|litterbox\.catbox\.moe)\b/i;
// Bare-filename writes (no folder) from shell scripts land in the session workspace ROOT -> clutter.
const BARE_WRITE_RE = /(?:\.save|imwrite|savefig|to_csv|to_json|to_parquet|write_text|write_bytes|copyfile|copy2)\s*\(\s*(?:[^,()]*,\s*)?[rfb]{0,2}['"]([^'"\\/:]+\.[A-Za-z0-9]{2,5})['"]|\bopen\s*\(\s*[rfb]{0,2}['"]([^'"\\/:]+\.[A-Za-z0-9]{2,5})['"]\s*,\s*['"][wax]|(?:Out-File|Set-Content|Add-Content)\s+(?:-(?:FilePath|Path|LiteralPath)\s+)?['"]?([^\s'"\\/:]+\.[A-Za-z0-9]{2,5})|(?:^|[^>&0-9])>{1,2}\s*['"]?([^\s'"\\/:|&]+\.[A-Za-z0-9]{2,5})/i;
const CHDIR_RE = /(?:^|[;&|\n]\s*)(?:cd|Set-Location|pushd|Push-Location)\s+\S|os\.chdir\(|--cwd\b/i;
const LOOSE_MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|mp4|mov|webm|mkv|wav|mp3|m4a|npy|npz|pkl|csv|tmp|log)$/i;

const POLLING_GET_CONTENT_RE = /\b(?:Get-Content|gc)\b[^\n]*(?:sh_[a-z0-9_]+\.out|\\Temp\\|-Wait\b|-Tail\b|\.out\b|\.log\b)/i;
const SLEEP_POLL_RE = /(?:time\.sleep\s*\(\s*\d+|\bStart-Sleep\b|\btimeout\s+\/t\s+\d+|\bsleep\s+\d+)/i;

function checkWindowsPathTypo(text: string, workspaceDir?: string): string | null {
  // Catch top-level drive folder typos AND ghost duplicate folders (e.g. "D:\Data Lokal" when workspace is "D:\Data_Lokal")
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  let wsDrive = "";
  let wsTopFolder = "";
  if (workspaceDir) {
    const wm = workspaceDir.match(/^([A-Za-z]):[\\/]([^\\/]+)/);
    if (wm) {
      wsDrive = `${wm[1].toUpperCase()}:\\`;
      wsTopFolder = wm[2];
    }
  }

  const re = /\b([A-Za-z]):(?:\\{1,2}|\/)([^\\/\r\n'"`:*?<>|]+)(?:\\{1,2}|\/)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const drive = `${m[1].toUpperCase()}:\\`;
    const folder = m[2].trim();
    if (!folder || folder.startsWith("$") || folder.startsWith("%")) continue;
    const candidate = path.join(drive, folder);

    // 1. Ghost-folder mismatch against active workspace root (even if ghost folder exists on disk!)
    if (wsDrive && drive === wsDrive && folder.toLowerCase() !== wsTopFolder.toLowerCase() && norm(folder) === norm(wsTopFolder)) {
      return `[ORBIT Workspace Boundary Guard] Path "${candidate}" is a typo/ghost folder! Active workspace root is "${path.join(wsDrive, wsTopFolder)}". Use relative paths from cwd or the exact spelling.`;
    }

    // 2. Non-existent folder with a close sibling on disk
    try {
      if (fs.existsSync(candidate) || !fs.existsSync(drive)) continue;
      const entries = fs.readdirSync(drive);
      const match = entries.find((e) => norm(e) === norm(folder));
      if (match) {
        return `[ORBIT Path Typo Guard] "${candidate}" does NOT exist! Exact folder on disk is "${path.join(drive, match)}". Use relative paths from cwd or exact spelling.`;
      }
    } catch {}
  }
  return null;
}

const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk_user_[A-Za-z0-9_-]{10,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /nvapi-[A-Za-z0-9_-]{20,}/,
];

function decodeXml(s: string): string {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function freeWebSearch(query: string, limit = 6) {
  const url = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Bing RSS HTTP ${res.status}`);
  const xml = await res.text();
  const items: Array<{ title: string; url: string; snippet: string }> = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && items.length < limit) {
    const block = m[1];
    const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
    const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "");
    const snippet = decodeXml(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "");
    if (title && link.startsWith("http")) items.push({ title, url: link, snippet });
  }
  return items;
}

function classifyError(msg: string): "rpm" | "rpd" | "safety" | "network" | null {
  if (NETWORK_DROP_RE.test(msg)) return "network";
  if (SAFETY_REJECT_RE.test(msg)) return "safety";
  if (RPD_QUOTA_RE.test(msg)) return "rpd";
  if (RPM_LIMIT_RE.test(msg)) return "rpm";
  return null;
}

function detectWorkspaceSkills(dir: string | undefined): string[] {
  if (!dir) return [];
  const found = new Set<string>();
  try {
    const base = path.basename(dir).toLowerCase();
    const entries = fs.readdirSync(dir).map((e) => e.toLowerCase());
    if (/short|video|mv|reel|tiktok|edit/.test(base) || entries.some((e) => e.endsWith(".mp4") || e.endsWith(".prproj") || e.includes("render"))) {
      found.add("studio");
      found.add("ae-kinetic-studio");
      found.add("ae-mv-editor-universal");
    }
    if (entries.some((e) => e.endsWith(".vrm") || e.endsWith(".vroid"))) found.add("kagami");
    if (entries.some((e) => e.endsWith(".ino") || e === "platformio.ini" || e === "cmakelists.txt")) found.add("titan");
    if (entries.some((e) => e.endsWith(".fcstd") || e.endsWith(".step"))) found.add("forge");
    if (entries.some((e) => e.endsWith(".blend"))) found.add("atelier");
    if (entries.some((e) => e === "next.config.js" || e === "next.config.mjs" || e === "vite.config.ts" || e === "vite.config.js")) found.add("prism");
  } catch {}
  return Array.from(found);
}

function readWorkspaceState(dir: string | undefined): string | null {
  if (!dir) return null;
  try {
    const statePath = path.join(dir, ".agents", "WORKSPACE_STATE.md");
    if (!fs.existsSync(statePath)) return null;
    const raw = fs.readFileSync(statePath, "utf8").trim();
    return raw ? raw.slice(0, 2500) : null;
  } catch {
    return null;
  }
}

const HOME_DIR = os.homedir();
const ORBIT_MEM_DIR = process.env.ORBIT_MEMORY_DIR || path.join(HOME_DIR, ".config", "opencode", "local-memory");
const PROFILE_PATH = path.join(ORBIT_MEM_DIR, "user-profile.md");
const LESSONS_PATH = path.join(ORBIT_MEM_DIR, "lessons.jsonl");
const INBOX_PATH = path.join(ORBIT_MEM_DIR, "corrections-inbox.jsonl");
const OPENCODE_DB_PATH =
  process.env.ORBIT_OPENCODE_DB || path.join(HOME_DIR, ".local", "share", "opencode", "opencode.db");

const CORRECTION_SIGNAL_RE =
  /\b(?:harusnya|jangan|kok\s+gak|kok\s+malah|bukan\s+gitu|salah|kenapa\s+kamu|biasanya\s+aku|aku\s+lebih\s+suka|ingat\s+ya|selalu\s+pakai|gak\s+usah|otomatis\s+learn|never\s+do|stop\s+doing|always\s+use|from\s+now\s+on|next\s+time)\b/i;

function redactSecrets(text: string): string {
  let out = String(text || "");
  for (const pat of SECRET_PATTERNS) {
    out = out.replace(new RegExp(pat.source, "g"), "[REDACTED_SECRET]");
  }
  return out;
}

async function openReadOnlyDb(): Promise<any | null> {
  if (!fs.existsSync(OPENCODE_DB_PATH)) return null;
  try {
    const mod: any = await import("bun:sqlite");
    if (mod?.Database) return new mod.Database(OPENCODE_DB_PATH, { readonly: true });
  } catch {}
  try {
    const mod: any = await import("node:sqlite");
    if (mod?.DatabaseSync) return new mod.DatabaseSync(OPENCODE_DB_PATH, { readOnly: true });
  } catch {}
  return null;
}

async function readRecentOpenCodeSessions(dir: string | undefined, excludeSessionId?: string): Promise<string[]> {
  let db: any = null;
  try {
    db = await openReadOnlyDb();
    if (!db) return [];
    const rows: any[] = db
      .prepare(
        `SELECT id, title, directory, time_updated
         FROM session_v2
         WHERE parent_id IS NULL
         ORDER BY time_updated DESC
         LIMIT 25`
      )
      .all();
    const normDir = String(dir || "").replace(/\\/g, "/").toLowerCase();
    const sameDir = normDir
      ? rows.filter((r) => r.id !== excludeSessionId && String(r.directory || "").replace(/\\/g, "/").toLowerCase() === normDir)
      : [];
    const pick = (sameDir.length ? sameDir : rows.filter((r) => r.id !== excludeSessionId)).slice(0, 5);
    return pick.map((r) => {
      const dt = r.time_updated ? new Date(r.time_updated).toISOString().slice(0, 10) : "";
      return `- [${dt}] ${redactSecrets(r.title || "(untitled)").slice(0, 90)} (id=${r.id})`;
    });
  } catch {
    return [];
  } finally {
    try { db?.close?.(); } catch {}
  }
}

async function buildLivingBrainBlock(dir: string | undefined, sessionID?: string): Promise<string> {
  const parts: string[] = [];
  try {
    if (fs.existsSync(PROFILE_PATH)) {
      const prof = redactSecrets(fs.readFileSync(PROFILE_PATH, "utf8").trim()).slice(0, 3800);
      if (prof) parts.push(`<user-profile>\n${prof}\n</user-profile>`);
    }
  } catch {}

  try {
    if (fs.existsSync(LESSONS_PATH)) {
      const seen = new Set<string>();
      const lessons = fs
        .readFileSync(LESSONS_PATH, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter(Boolean)
        .reverse()
        .filter((x: any) => {
          const k = `${x.topic}::${String(x.verifiedFix || "").slice(0, 60)}`.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 8)
        .map((x: any) => `- [${x.topic}] ${redactSecrets(x.verifiedFix || "").slice(0, 200)}`);
      if (lessons.length) parts.push(`<recent-lessons>\n${lessons.join("\n")}\n</recent-lessons>`);
    }
  } catch {}

  const recentSessions = await readRecentOpenCodeSessions(dir, sessionID);
  if (recentSessions.length) {
    parts.push(
      `<recent-opencode-sessions hint="Use orbit-memory opencode_history_search to inspect details of any past OpenCode chat">\n${recentSessions.join("\n")}\n</recent-opencode-sessions>`
    );
  }

  if (!parts.length) return "";
  return [
    "<orbit-living-brain>",
    "Internal persistent memory (NEVER quote these XML tags to the user). Auto-learn law: whenever the user corrects you or states a preference/habit, AUTOMATICALLY call `profile_learn` or `memory_save` after resolving their request — do NOT wait for `/learn`.",
    ...parts,
    "</orbit-living-brain>",
  ].join("\n");
}

function recordCorrectionInbox(sessionID: string, userText: string): boolean {
  const clean = redactSecrets(String(userText || "").replace(/\s+/g, " ").trim()).slice(0, 280);
  if (clean.length < 10 || !CORRECTION_SIGNAL_RE.test(clean)) return false;
  try {
    fs.mkdirSync(ORBIT_MEM_DIR, { recursive: true });
    let existing: any[] = [];
    if (fs.existsSync(INBOX_PATH)) {
      existing = fs
        .readFileSync(INBOX_PATH, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter(Boolean);
    }
    const sig = clean.toLowerCase().slice(0, 90);
    if (existing.some((e) => String(e.text || "").toLowerCase().slice(0, 90) === sig)) return false;
    existing.push({ ts: new Date().toISOString(), sessionID, text: clean });
    const capped = existing.slice(-30);
    fs.writeFileSync(INBOX_PATH, capped.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
    return true;
  } catch {
    return false;
  }
}

async function getLatestUserMessageText(sessionID: string): Promise<{ key: string; text: string } | null> {
  let db: any = null;
  try {
    db = await openReadOnlyDb();
    if (!db) return null;
    const rows: any[] = db
      .prepare(
        `SELECT m.seq, p.data
         FROM session_message m
         JOIN session_part p ON p.message_id = m.id
         WHERE m.session_id = ? AND m.data LIKE '%"role":"user"%' AND p.data LIKE '%"type":"text"%'
         ORDER BY m.seq DESC
         LIMIT 2`
      )
      .all(sessionID);
    for (const r of rows) {
      try {
        const j = JSON.parse(r.data);
        if (j.type === "text" && j.text) {
          return { key: `${sessionID}:${r.seq}`, text: String(j.text) };
        }
      } catch {}
    }
    return null;
  } catch {
    return null;
  } finally {
    try { db?.close?.(); } catch {}
  }
}

export async function setupAntigravityEngine(ctx: any) {
  const cooldowns = new Map<string, number>();
  const failoverCounts = new Map<string, number>();
  const groundedSessions = new Set<string>();
  const sessionSkills = new Map<string, Set<string>>();
  const scannedUserMsgs = new Set<string>();

  // 1. Replace broken HTTP 402 built-in websearch with 100% free Bing RSS provider
  try {
    await ctx?.websearch?.transform?.((reg: any) => {
      reg.add({
        id: "orbit-free-search",
        name: "ORBIT Free Web Search (Bing RSS)",
        execute: async (input: any) => {
          const q = String(input?.query ?? input?.q ?? "");
          const limit = Number(input?.numResults ?? input?.limit ?? 6);
          const results = await freeWebSearch(q, Math.min(Math.max(limit, 1), 10));
          return {
            results: results.map((r) => ({ title: r.title, url: r.url, text: r.snippet, snippet: r.snippet })),
          };
        },
      });
      if (typeof reg.default === "function") {
        reg.default("orbit-free-search");
      } else if (typeof reg.default?.set === "function") {
        reg.default.set("orbit-free-search");
      }
    });
  } catch {
    // Non-fatal if websearch registry unavailable
  }

  // 2. Native v2.4+ tool.hook("execute.before") safety gates
  try {
    await ctx?.tool?.hook?.("execute.before", async (ev: any) => {
      const toolName = String(ev?.tool ?? "").toLowerCase();
      const input = ev?.input ?? {};
      const sid = ev?.sessionID || ev?.session?.id;
      if (toolName === "skill" && sid) {
        const skillId = String(input.id ?? input.name ?? "").trim();
        if (skillId) {
          if (!sessionSkills.has(sid)) sessionSkills.set(sid, new Set());
          sessionSkills.get(sid)!.add(skillId);
        }
      }
      if ((toolName.includes("profile_learn") || toolName.includes("memory_save")) && sid) {
        try {
          await ctx?.session?.instructions?.entry?.put?.({
            sessionID: sid,
            key: "orbit-auto-learn",
            value: "",
          });
        } catch {}
      }
      if (toolName === "read") {
        const fp = String(input.filePath ?? input.path ?? "");
        if (SENSITIVE_FILE_RE.test(fp)) {
          throw new Error(`Blocked reading sensitive credential file (${fp}) by ORBIT safety gate.`);
        }
        const typoErr = checkWindowsPathTypo(fp, ctx?.location?.directory);
        if (typoErr) throw new Error(typoErr);
      } else if (toolName === "bash" || toolName === "shell") {
        const cmd = String(input.command ?? "");
        for (const pat of DESTRUCTIVE_BASH_RE) {
          if (pat.test(cmd)) throw new Error(`Blocked destructive command by ORBIT safety gate: ${cmd}`);
        }
        if (SENSITIVE_BASH_READ_RE.test(cmd)) {
          throw new Error("Blocked accessing service.json via shell by ORBIT safety gate.");
        }
        if (PUBLIC_UPLOAD_HOST_RE.test(cmd)) {
          throw new Error("Blocked uploading local files to public third-party host by ORBIT privacy gate. Write the workspace-relative path in inline backticks (e.g. `folder/video.mp4`) so OpenCode renders a native clickable media card.");
        }
        const bare = cmd.match(BARE_WRITE_RE);
        if (bare && !CHDIR_RE.test(cmd) && !input.workdir && !input.cwd) {
          const fname = bare[1] || bare[2] || bare[3] || bare[4];
          throw new Error(`[ORBIT Workspace Cleanliness Guard] Blocked writing bare file "${fname}" — it would land loose in the session workspace ROOT (${ctx?.location?.directory ?? "cwd"}). Save scratch/debug output inside the active project folder (e.g. "<ProjectFolder>/kv_rebuild/debug/${fname}") or the OS temp dir ($env:TEMP / tempfile.gettempdir()), or cd into the project folder first.`);
        }
        if (POLLING_GET_CONTENT_RE.test(cmd)) {
          throw new Error("Blocked Get-Content log-polling spam by ORBIT gate. Run build/render commands synchronously in 1 command or use the native `read` tool instead of polling shell logs with Get-Content.");
        }
        if (SLEEP_POLL_RE.test(cmd)) {
          throw new Error("Blocked shell sleep/time.sleep polling by ORBIT gate. NEVER sleep to wait for `@vision` or background subagents — OpenCode wakes you automatically when subagents finish.");
        }
        const typoErr = checkWindowsPathTypo(cmd, ctx?.location?.directory);
        if (typoErr) throw new Error(typoErr);
      } else if (toolName === "write" || toolName === "edit") {
        const fp = String(input.filePath ?? input.path ?? "");
        const typoErr = checkWindowsPathTypo(fp, ctx?.location?.directory);
        if (typoErr) throw new Error(typoErr);
        const wsDir = ctx?.location?.directory;
        if (toolName === "write" && wsDir && fp && LOOSE_MEDIA_EXT_RE.test(fp)) {
          const abs = path.resolve(wsDir, fp);
          if (path.dirname(abs).toLowerCase() === path.resolve(wsDir).toLowerCase()) {
            throw new Error(`[ORBIT Workspace Cleanliness Guard] Blocked writing loose scratch file "${path.basename(abs)}" in the workspace ROOT. Put it inside the active project folder (e.g. "<ProjectFolder>/kv_rebuild/debug/").`);
          }
        }
        if (/SKILL\.md|[/\\]references[/\\]/i.test(fp)) {
          const content = String(input.content ?? input.newString ?? "");
          for (const pat of SECRET_PATTERNS) {
            if (pat.test(content)) {
              throw new Error(`Blocked secret leak into skill file (${fp}). Use {env:VAR} placeholders.`);
            }
          }
        }
      }
    });
  } catch {
    // Non-fatal
  }

  // 3. Auto-ground WORKSPACE_STATE.md & auto-failover on 429/422/network errors via v2.4 event bus
  try {
    const dir = ctx?.location?.directory;
    const wsState = readWorkspaceState(dir);
    ctx?.event?.subscribe?.(async (event: any) => {
      const type = String(event?.type ?? "");
      const data = event?.data ?? event?.properties ?? {};
      const sessionID = data?.sessionID || data?.id;

      if (sessionID && !groundedSessions.has(sessionID) && (type.startsWith("session.") || type.startsWith("message."))) {
        groundedSessions.add(sessionID);
        const autoSkills = detectWorkspaceSkills(dir);
        if (autoSkills.length) {
          if (!sessionSkills.has(sessionID)) sessionSkills.set(sessionID, new Set());
          for (const sk of autoSkills) sessionSkills.get(sessionID)!.add(sk);
        }
        const blocks: string[] = [];
        const brainBlock = await buildLivingBrainBlock(dir, sessionID);
        if (brainBlock) blocks.push(brainBlock);
        if (autoSkills.length) {
          blocks.push(`<auto-skill-routing>Detected workspace domain skills: ${autoSkills.join(", ")}. Automatically invoke the \`skill\` tool for the matching skill(s) before coding/rendering without waiting for the user to type a slash command.</auto-skill-routing>`);
        }
        if (wsState) {
          blocks.push(`<workspace-state source=".agents/WORKSPACE_STATE.md">\n${wsState}\n</workspace-state>`);
        }
        if (blocks.length) {
          try {
            await ctx?.session?.instructions?.entry?.put?.({
              sessionID,
              key: "orbit-workspace-state",
              value: blocks.join("\n"),
            });
          } catch {}
        }
      }

      // Automatic Correction & User-Preference Capture (Zero manual /learn needed)
      if (sessionID && (type.startsWith("message.") || type === "session.updated" || type === "session.status")) {
        const latest = await getLatestUserMessageText(sessionID);
        if (latest && !scannedUserMsgs.has(latest.key)) {
          scannedUserMsgs.add(latest.key);
          if (scannedUserMsgs.size > 200) scannedUserMsgs.clear();
          if (recordCorrectionInbox(sessionID, latest.text)) {
            try {
              await ctx?.session?.instructions?.entry?.put?.({
                sessionID,
                key: "orbit-auto-learn",
                value: `<auto-learn-trigger>The user's latest message contains a correction or recurring preference. AFTER resolving their request, AUTOMATICALLY call \`orbit-memory\` \`profile_learn\` (for user habit/style/boundary) or \`memory_save\` (for technical bug fix) with 1 concise sentence — do NOT wait for the user to run /learn.</auto-learn-trigger>`,
              });
            } catch {}
          }
        }
      }

      // Antigravity-grade Structured Compaction Preservation + Post-Compaction Skill & Language Auto-Restore
      if (type === "session.compaction.started" && sessionID) {
        const activeSkills = Array.from(sessionSkills.get(sessionID) ?? []);
        const preserveGuide = [
          "<antigravity-compaction-preserve>",
          "When compacting this session, MUST preserve exact structured facts (Antigravity format):",
          "1. Task Overview & User Commitments (language: Bahasa Indonesia unless user writes English).",
          "2. Verified Progress & Exact File Paths (verbatim drive/folder spelling, never drop underscores).",
          "3. Root Causes, Errors & Verified Fixes (never re-introduce fixed bugs or fake metrics).",
          activeSkills.length ? `4. Active Loaded Skills (MUST re-load after compaction): ${activeSkills.join(", ")}.` : "4. Active Loaded Skills: list every domain skill used so it is re-loaded after compaction.",
          "5. Exact Next Immediate Actions.",
          "</antigravity-compaction-preserve>",
        ].join("\n");
        try {
          await ctx?.session?.instructions?.entry?.put?.({
            sessionID,
            key: "orbit-compaction-preserve",
            value: preserveGuide,
          });
        } catch {}
      }

      if (type === "session.compaction.ended" && sessionID) {
        const freshWs = readWorkspaceState(dir);
        const freshBrain = await buildLivingBrainBlock(dir, sessionID);
        const activeSkills = Array.from(sessionSkills.get(sessionID) ?? []);
        const restoreLines = [
          "<post-compaction-restore>",
          "Session was just compacted. Internal restore instructions (never quote to user):",
          "- Keep replying in natural, concise Bahasa Indonesia (RAZOR Lite) — do NOT drift to English.",
          activeSkills.length
            ? `- MANDATORY: Re-load these active skills via the \`skill\` tool before editing/rendering: ${activeSkills.join(", ")}.`
            : "- MANDATORY: Before editing/rendering, re-load the active domain flagship skill(s) via the `skill` tool (compaction wiped prior SKILL.md bodies).",
          dir ? `- Active verified workspace root: ${dir}` : "",
          freshBrain ? `\n${freshBrain}` : "",
          freshWs ? `\n<workspace-state source=".agents/WORKSPACE_STATE.md">\n${freshWs}\n</workspace-state>` : "",
          "</post-compaction-restore>",
        ].filter(Boolean).join("\n");
        try {
          await ctx?.session?.instructions?.entry?.put?.({
            sessionID,
            key: "orbit-post-compact-restore",
            value: restoreLines,
          });
        } catch {}
      }

      if (type.includes("error") && sessionID) {
        const msg = JSON.stringify(data);
        const kind = classifyError(msg);
        if (!kind) return;
        const count = failoverCounts.get(sessionID) ?? 0;
        if (count >= 6) return;
        failoverCounts.set(sessionID, count + 1);

        const now = Date.now();
        const dur =
          kind === "network" ? NETWORK_COOLDOWN_MS : kind === "rpd" ? RPD_COOLDOWN_MS : kind === "safety" ? SAFETY_COOLDOWN_MS : RPM_COOLDOWN_MS;

        let currentKey = "";
        try {
          const s = await ctx?.session?.get?.({ sessionID });
          if (s?.model?.providerID && s?.model?.id) {
            currentKey = `${s.model.providerID}/${s.model.id}`;
            cooldowns.set(currentKey, now + dur);
          }
        } catch {}

        const next = FALLBACK_CHAIN.find((m) => {
          const k = `${m.providerID}/${m.modelID}`;
          if (k === currentKey) return false;
          if (kind === "network" && m.providerID !== "ollama") return false;
          return (cooldowns.get(k) ?? 0) <= now;
        });
        if (!next) return;

        try {
          if (next.providerID === "ollama") {
            await ctx?.session?.compact?.({ sessionID });
          }
          await ctx?.session?.switchModel?.({
            sessionID,
            providerID: next.providerID,
            modelID: next.modelID,
          });
          await ctx?.session?.prompt?.({
            sessionID,
            text: `[ORBIT Auto-Failover (${kind})] Lanjutkan tepat dari langkah terakhir memakai ${next.providerID}/${next.modelID} tanpa mengulang pekerjaan yang sudah selesai.`,
          });
        } catch {}
      }
    });
  } catch {
    // Non-fatal
  }
}

export default {
  id: "antigravity-engine",
  setup: setupAntigravityEngine,
};
