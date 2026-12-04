import fs from "node:fs";
import path from "node:path";
import { tool, type Plugin } from "@opencode-ai/plugin";

type ModelRef = { providerID: string; modelID: string };

interface SessionState {
  agent?: string;
  model?: ModelRef;
  failoverCount: number;
  isFailingOver: boolean;
  lastUserText?: string;
  activeProtocol?: string;
  swarmActive?: boolean;
}

const COMMAND_PROTOCOLS: Record<string, string> = {
  SWARM: `<swarm-protocol>
Mandatory Multi-Agent Swarm & Critic Loop (activated by [SWARM]):
1. First, call \`todowrite\` to create a live 3-7 step checklist (first step \`in_progress\`) and update it at every phase transition until all steps are \`completed\`.
2. Call the \`skill\` tool to load the matching flagship skill(s) from \`AGENTS.md\`.
3. Delegate codebase/file reconnaissance to \`@explorer\` (read-only) in parallel via \`task\`, passing exact skill/reference path(s) and scope in the brief.
4. Plan surgical edits and execute them (delegate repetitive/boilerplate edits to \`@executor-gpu\`, pasting distilled skill rules and file boundaries in the brief).
5. If the task produces UI, diagrams, 3D renders, or video, delegate visual inspection to \`@vision\` (request concise text-only findings).
6. ALWAYS invoke \`@auditor\` (fresh context) with the skill's Self-Audit Gate criteria to inspect \`git diff\` and run real tests/builds/checks. If \`REVISE\`, fix every \`file:line\` defect and re-submit (max 3 loops) until \`PASS\`.
7. Mark all \`todowrite\` items \`completed\`, report concise verified results in the user's language, and end with \`Skill Evolution: ...\`.
</swarm-protocol>`,
  GOAL: `<goal-protocol>
Autonomous Thorough Execution (activated by [GOAL]):
1. Call \`todowrite\` immediately with 3-8 concrete steps (active step \`in_progress\`) and update it on every transition until all steps are \`completed\`.
2. Load the matching flagship skill(s) via \`skill\` first, and pass skill/reference paths in every subagent brief.
3. Define clear, measurable acceptance criteria before editing.
4. Do NOT stop at partial fixes or unverified claims — run real builds, tests, probes, or visual checks (\`@vision\`) after every change.
5. Run \`@auditor\` before finishing; loop on fixes until every check passes with exit code 0.
6. Keep \`<workspace>/.agents/WORKSPACE_STATE.md\` updated on major milestones.
</goal-protocol>`,
  "GRILL-ME": `<grill-me-protocol>
Interactive Design Interview (activated by [GRILL-ME]):
Do NOT write code or edit files yet, and NEVER echo the "[GRILL-ME]" tag in your reply.
1. Load any relevant flagship skill via \`skill\` first so you know what tools/capabilities you already have (never complain about missing tools you already own like \`@vision\`, \`ffmpeg\`, or \`bash\`).
2. Identify the 2-4 most critical design decisions, trade-offs, or ambiguities that genuinely need the user's input.
3. MANDATORY: You MUST invoke the built-in \`question\` tool to present clickable multiple-choice options (put the recommended option first with "(Recommended)"). Do NOT dump a plain-text numbered list of questions when the \`question\` tool is available.
4. Wait for the user's selections before moving to implementation.
</grill-me-protocol>`,
  AUDIT: `<audit-protocol>
Independent Audit (activated by [AUDIT]):
Invoke \`@auditor\` (fresh context, read-only + bash) immediately to audit the current workspace changes:
1. Inspect \`git status\` and \`git diff\`.
2. Run real tests, linters, builds, or probes.
3. Check for secret leaks, edge cases, and regressions.
4. Conclude strictly with \`PASS\` or \`REVISE\` (citing exact \`file:line\` defects).
</audit-protocol>`,
  HANDOFF: `<handoff-protocol>
Cross-Tool Handoff (activated by [HANDOFF]):
Prepare a seamless handoff (OpenCode <-> Antigravity) for the current workspace:
1. Inspect current \`git status\` and recent verified work.
2. Create or update \`<workspace>/.agents/WORKSPACE_STATE.md\` (strictly 15-30 lines) with \`## Completed Milestones\`, \`## Current In-Progress State\`, and \`## Next Immediate Actions\`.
3. Confirm the file path and that no stray temp/scratch files remain in the workspace root.
</handoff-protocol>`,
  LEARN: `<learn-protocol>
Skill Auto-Evolution (activated by [LEARN]):
NEVER echo the "[LEARN]" tag. Capture and persist the verified technical lesson, shortcut, or user correction from this session:
1. Classify cleanly: merge into the matching flagship skill under \`skills/<name>/\` (\`SKILL.md\` <= 200 lines; deep details in \`references/\`). Never leak secrets, tokens, or personal paths.
2. Run the Two-Layer Pre-Push Gate (\`sync_skills.py --skill <name> --skillspector\`) if available.
3. Report exact files updated and gate result; end with \`Skill Evolution: Upgraded <name> — <summary>\`.
</learn-protocol>`,
  RECALL: `<recall-protocol>
Local Antigravity Corpus Recall (activated by [RECALL]):
NEVER echo the "[RECALL]" tag. Recall from the local Antigravity corpus (588 conversations, ~190k steps) and report only what the index returns:
1. Load the \`antigravity-recall\` skill first via \`skill\`.
2. Run exactly one matching CLI command — never dump transcripts into context:
   - prior work: \`python -B "%USERPROFILE%\\.gemini\\config\\skills\\antigravity-recall\\scripts\\ag_recall.py" search "<query>" -n 5\`
   - title lookup: \`title "<query>" -n 5\` | one conversation: \`show <conversation_id> --turns 12\`
   - user rules: \`rules -n 20\` | swarm briefs: \`swarm "<query>" -n 8\` | rhythm: \`workflow -n 10\` | corpus shape: \`stats\`
   If the index is missing, run \`index --rebuild\` once.
3. Cite \`conversation_id\` + title for every claim; never read \`transcript.jsonl\` directly, never echo secrets, never modify \`~/.gemini/antigravity/\`.
</recall-protocol>`,
  PLAN: `<plan-protocol>
Step-by-Step Architecture Planning (activated by [PLAN]):
NEVER echo the "[PLAN]" tag. Do NOT write or edit code yet:
1. Load matching flagship skill(s) via \`skill\` and use \`@explorer\` (read-only) to inspect relevant files.
2. If critical requirements are ambiguous, use the built-in \`question\` tool (clickable multiple-choice) before finalizing the plan.
3. Output a crisp, ordered implementation plan with exact target files, risks, and verification commands, then wait for user approval.
</plan-protocol>`,
  BOOST: `<boost-protocol>
Deep Multi-Perspective Execution (activated by [BOOST]):
NEVER echo the "[BOOST]" tag. Apply maximum rigor:
1. Call \`todowrite\` immediately with 3-8 concrete steps and load matching flagship skill(s) via \`skill\`.
2. Spawn parallel \`@explorer\` reconnaissance before designing; evaluate trade-offs and edge cases carefully.
3. Execute surgical edits and ALWAYS run \`@auditor\` (fresh context) + real tests/builds/probes until every check passes with exit code 0.
</boost-protocol>`,
};

const COMMAND_TAG_RE = /^\s*(?:\[(SWARM|GOAL|GRILL-ME|AUDIT|HANDOFF|LEARN|RECALL|PLAN|BOOST)\]|\/(swarm|goal|grill-me|audit|handoff|learn|recall|plan|boost)\b)/i;
const SKILL_TAG_RE = /^\s*\[SKILL:([a-z0-9_-]+)\]/i;

function buildSkillProtocol(skillName: string): string {
  const extra =
    skillName === "anatomy"
      ? " Execute the real runnable kit (kit/, examples/) from skills/anatomy directly."
      : "";
  return `<skill-protocol skill="${skillName}">
NEVER echo the "[SKILL:${skillName}]" tag. Immediately call the \`skill\` tool to load \`${skillName}\` (read only the specific \`references/*.md\` needed for this task), then execute the user's request following its exact workflow and Self-Audit Gate.${extra}
</skill-protocol>`;
}

const SENSITIVE_FILE_RE = /(?:^|[/\\])(?:service\.json|\.env(?:\.[^/\\]+)?)$/i;
const SENSITIVE_BASH_READ_RE = /\b(?:service\.json)\b/i;

const RPM_LIMIT_RE = /\b429\b|rate.?limit|too many requests|requests per minute|rpm|tpm/i;
const RPD_QUOTA_RE = /free usage limit|quota|daily limit|\b402\b|usage limit reached|resource_exhausted|insufficient/i;
const SAFETY_REJECT_RE = /\b422\b|content safety|safety screening|rejected by.*safety|invalid-request/i;
const NETWORK_DROP_RE = /fetch failed|enotfound|etimedout|econnreset|econnrefused|eai_again|socket|network|offline|\b502\b|\b503\b|\b504\b|timed?\s*out|failedtoopensocket/i;

const RPM_COOLDOWN_MS = 70 * 1000;
const RPD_COOLDOWN_MS = 60 * 60 * 1000;
const SAFETY_COOLDOWN_MS = 3 * 60 * 1000;
const NETWORK_COOLDOWN_MS = 2 * 60 * 1000;
const CLOUD_PROVIDERS = ["inferway", "nvidia", "opencode", "openrouter", "google", "github-copilot", "openai", "anthropic", "groq", "mistral", "huggingface"];

const FALLBACK_CHAINS: Record<string, ModelRef[]> = {
  orchestrator: [
    { providerID: "nvidia", modelID: "minimaxai/minimax-m3.1-flash" },
    { providerID: "nvidia", modelID: "nvidia/nemotron-3-ultra-550b-a55b" },
    { providerID: "nvidia", modelID: "poolside/laguna-xs-2.1" },
    { providerID: "nvidia", modelID: "mistralai/mistral-large-4-1t-a52b" },
    { providerID: "opencode", modelID: "deepseek-v4.1-flash-free" },
    { providerID: "openrouter", modelID: "nvidia/nemotron-3-ultra-550b-a55b:free" },
    { providerID: "opencode", modelID: "hy4-flash-free" },
    { providerID: "google", modelID: "gemini-3-flash-preview" },
    { providerID: "ollama", modelID: "planner-cpu" },
    { providerID: "ollama", modelID: "executor-gpu" },
  ],
  plan: [
    { providerID: "nvidia", modelID: "nvidia/nemotron-3-ultra-550b-a55b" },
    { providerID: "nvidia", modelID: "minimaxai/minimax-m3.1-flash" },
    { providerID: "nvidia", modelID: "poolside/laguna-xs-2.1" },
    { providerID: "nvidia", modelID: "mistralai/mistral-large-4-1t-a52b" },
    { providerID: "openrouter", modelID: "nvidia/nemotron-3-ultra-550b-a55b:free" },
    { providerID: "opencode", modelID: "beam-free" },
    { providerID: "opencode", modelID: "hy4-flash-free" },
    { providerID: "google", modelID: "gemini-3-flash-preview" },
    { providerID: "ollama", modelID: "planner-cpu" },
  ],
  auditor: [
    { providerID: "nvidia", modelID: "poolside/laguna-xs-2.1" },
    { providerID: "nvidia", modelID: "nvidia/nemotron-3-ultra-550b-a55b" },
    { providerID: "opencode", modelID: "beam-free" },
    { providerID: "openrouter", modelID: "nvidia/nemotron-3-ultra-550b-a55b:free" },
    { providerID: "google", modelID: "gemini-3-flash-preview" },
    { providerID: "ollama", modelID: "planner-cpu" },
  ],
  explorer: [
    { providerID: "nvidia", modelID: "nvidia/nemotron-3.5-lightning-30b-a3b" },
    { providerID: "opencode", modelID: "flint-40b-free" },
    { providerID: "google", modelID: "gemini-3-flash-preview" },
    { providerID: "ollama", modelID: "executor-gpu" },
  ],
  vision: [
    { providerID: "nvidia", modelID: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
    { providerID: "nvidia", modelID: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning" },
    { providerID: "opencode", modelID: "mimo-v2.6-flash-free" },
    { providerID: "google", modelID: "gemini-3-flash-preview" },
    { providerID: "ollama", modelID: "vision-gpu" },
  ],
};

const DESTRUCTIVE_BASH_RE = [
  /\brm\s+-[^\n]*r[^\n]*f[^\n]*\s+(\/|~|"\/"|'\/')(\s|$)/i,
  /Remove-Item[^\n]*-Recurse[^\n]*-Force[^\n]*\s+[A-Za-z]:\\(\s|$)/i,
  /\bgit\s+push\b[^\n]*--force\b/i,
  /\bformat\s+[A-Za-z]:/i,
];

const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /sk_user_[A-Za-z0-9_-]{10,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /nvapi-[A-Za-z0-9_-]{20,}/,
];

function modelKey(m: ModelRef): string {
  return `${m.providerID}/${m.modelID}`;
}

function getChainForAgent(agent: string | undefined): ModelRef[] {
  const key = (agent || "orchestrator").toLowerCase();
  if (key === "build") return FALLBACK_CHAINS.orchestrator;
  return FALLBACK_CHAINS[key] ?? FALLBACK_CHAINS.orchestrator;
}

function isCoolingDown(m: ModelRef, cooldowns: Map<string, number>, now: number): boolean {
  const modelUntil = cooldowns.get(modelKey(m)) ?? 0;
  const provUntil = cooldowns.get(m.providerID) ?? 0;
  return now < modelUntil || now < provUntil;
}

function pickNextModel(
  agent: string | undefined,
  current: ModelRef | undefined,
  cooldowns: Map<string, number>,
  now: number
): ModelRef | null {
  const chain = getChainForAgent(agent);
  const currentIdx = current
    ? chain.findIndex((m) => m.providerID === current.providerID && m.modelID === current.modelID)
    : -1;

  for (let offset = 1; offset <= chain.length; offset++) {
    const idx = (currentIdx + offset) % chain.length;
    const candidate = chain[idx];
    if (current && candidate.providerID === current.providerID && candidate.modelID === current.modelID) {
      continue;
    }
    if (!isCoolingDown(candidate, cooldowns, now)) {
      return candidate;
    }
  }
  return null;
}

function readWorkspaceState(directory: string): string | null {
  try {
    const statePath = path.join(directory, ".agents", "WORKSPACE_STATE.md");
    if (!fs.existsSync(statePath)) return null;
    const raw = fs.readFileSync(statePath, "utf8").trim();
    if (!raw) return null;
    return raw.length > 2500 ? raw.slice(0, 2500) + "\n...(truncated)" : raw;
  } catch {
    return null;
  }
}

export const AntigravityEnginePlugin: Plugin = async ({ client, directory }) => {
  const sessions = new Map<string, SessionState>();
  const cooldowns = new Map<string, number>();
  const sessionTodos = new Map<string, Array<{ text: string; status: string }>>();
  let latestProtocol: { key: string; at: number } | null = null;

  async function notifyToast(title: string, message: string, variant: "info" | "warning" | "error" = "warning") {
    try {
      await client.tui?.showToast?.({
        body: { title, message, variant, duration: 5000 },
      });
    } catch {
      // Headless / non-TUI mode: ignore toast errors
    }
  }

  async function triggerFailover(sessionID: string, reasonText: string, kind: "rpm" | "rpd" | "safety" | "network") {
    const state = sessions.get(sessionID) ?? { failoverCount: 0, isFailingOver: false };
    if (state.isFailingOver || state.failoverCount >= 12) return;
    if (state.model?.providerID === "ollama" && state.model.modelID === "executor-gpu") return;

    const now = Date.now();
    state.isFailingOver = true;
    state.failoverCount += 1;
    sessions.set(sessionID, state);

    if (kind === "network") {
      for (const pid of CLOUD_PROVIDERS) {
        cooldowns.set(pid, Math.max(cooldowns.get(pid) ?? 0, now + NETWORK_COOLDOWN_MS));
      }
    } else if (state.model && state.model.providerID !== "ollama") {
      const dur = kind === "rpd" ? RPD_COOLDOWN_MS : kind === "safety" ? SAFETY_COOLDOWN_MS : RPM_COOLDOWN_MS;
      cooldowns.set(modelKey(state.model), now + dur);
    }

    const fallbackModel = pickNextModel(state.agent, state.model, cooldowns, now);
    if (!fallbackModel) {
      state.isFailingOver = false;
      sessions.set(sessionID, state);
      return;
    }

    const prevProvider = state.model?.providerID;
    state.model = fallbackModel;
    sessions.set(sessionID, state);

    const reasonLabel =
      kind === "network"
        ? "Koneksi Cloud terputus/offline (skip ke lokal, cooldown 2m)"
        : kind === "rpd"
          ? "Kuota harian tercapai (cooldown 60m)"
          : kind === "safety"
            ? "False-positive filter 422 (cooldown model 3m)"
            : "Rate limit RPM/TPM (cooldown 70s)";

    try {
      await client.session?.abort?.({ path: { id: sessionID } });
    } catch {
      // Ignore if session already aborted
    }

    if (prevProvider !== "ollama" && fallbackModel.providerID === "ollama") {
      try {
        await client.session?.summarize?.({
          path: { id: sessionID },
          body: {
            providerID: fallbackModel.providerID,
            modelID: fallbackModel.modelID,
          },
        });
      } catch {
        // Non-fatal if session is already short or summarize is unavailable
      }
    }

    await notifyToast(
      "Auto-Failover Aktif",
      `${reasonLabel} -> Beralih ke ${fallbackModel.providerID}/${fallbackModel.modelID}`,
      "warning"
    );

    try {
      await client.session?.promptAsync?.({
        path: { id: sessionID },
        body: {
          model: fallbackModel,
          ...(state.agent ? { agent: state.agent } : {}),
          parts: [
            {
              type: "text",
              text: `[Auto-Failover: ${reasonLabel}] Lanjutkan tugas tepat dari langkah terakhir menggunakan ${fallbackModel.providerID}/${fallbackModel.modelID} tanpa mengulang pekerjaan yang sudah selesai. Konteks error: ${reasonText.slice(0, 180)}`,
            },
          ],
        },
      });
    } finally {
      const latest = sessions.get(sessionID);
      if (latest) {
        latest.isFailingOver = false;
        sessions.set(sessionID, latest);
      }
    }
  }

  function classifyError(msg: string): "rpm" | "rpd" | "safety" | "network" | null {
    if (NETWORK_DROP_RE.test(msg)) return "network";
    if (SAFETY_REJECT_RE.test(msg)) return "safety";
    if (RPD_QUOTA_RE.test(msg)) return "rpd";
    if (RPM_LIMIT_RE.test(msg)) return "rpm";
    return null;
  }

  const todoItemSchema = tool.schema.object({
    step: tool.schema.string().optional(),
    content: tool.schema.string().optional(),
    title: tool.schema.string().optional(),
    status: tool.schema.string().default("pending"),
    id: tool.schema.string().optional(),
    priority: tool.schema.string().optional(),
    activeForm: tool.schema.string().optional(),
  });

  return {
    tool: {
      todowrite: tool({
        description: "Track and update a structured multi-step task checklist for the current session.",
        args: {
          steps: tool.schema.array(todoItemSchema).optional(),
          todos: tool.schema.array(todoItemSchema).optional(),
        },
        async execute(args, context) {
          const rawItems = args.todos ?? args.steps ?? [];
          const normalized = rawItems.map((item, idx) => ({
            text: item.content ?? item.step ?? item.title ?? `Step ${idx + 1}`,
            status: item.status || "pending",
          }));
          sessionTodos.set(context.sessionID, normalized);
          const icons: Record<string, string> = {
            completed: "[x]",
            done: "[x]",
            in_progress: "[~]",
            cancelled: "[-]",
            pending: "[ ]",
          };
          const lines = normalized.map((t, i) => `${i + 1}. ${icons[t.status] ?? "[ ]"} ${t.text} (${t.status})`);
          return lines.length ? `Checklist updated (${normalized.length} items):\n${lines.join("\n")}` : "Checklist cleared.";
        },
      }),
    },

    "command.execute.before": async (input, _output) => {
      const rawCmd = String(input.command || "").replace(/^\//, "");
      const cmdKey = rawCmd.toUpperCase();
      const protoKey = COMMAND_PROTOCOLS[cmdKey] ? cmdKey : rawCmd ? `SKILL:${rawCmd.toLowerCase()}` : undefined;
      if (protoKey) {
        const prev = sessions.get(input.sessionID);
        sessions.set(input.sessionID, {
          agent: prev?.agent,
          model: prev?.model,
          failoverCount: 0,
          isFailingOver: false,
          lastUserText: input.arguments,
          activeProtocol: protoKey,
          swarmActive: cmdKey === "SWARM" ? true : prev?.swarmActive,
        });
        latestProtocol = { key: protoKey, at: Date.now() };
      }
    },

    "chat.message": async (input, output) => {
      const prev = sessions.get(input.sessionID);
      const isAutoResume = output.parts?.some(
        (p) => p.type === "text" && typeof p.text === "string" && p.text.startsWith("[Auto-Failover")
      );
      if (isAutoResume) return;

      const textPart = output.parts?.find((p) => p.type === "text" && typeof p.text === "string");
      const userText = textPart && "text" in textPart ? textPart.text : prev?.lastUserText;
      const tagMatch = typeof userText === "string" ? userText.match(COMMAND_TAG_RE) : null;
      const skillMatch = !tagMatch && typeof userText === "string" ? userText.match(SKILL_TAG_RE) : null;
      const cmdKey = tagMatch
        ? (tagMatch[1] || tagMatch[2]).toUpperCase()
        : skillMatch
          ? `SKILL:${skillMatch[1].toLowerCase()}`
          : undefined;
      if (cmdKey) {
        latestProtocol = { key: cmdKey, at: Date.now() };
      }
      const currentModel = input.model ?? prev?.model;
      sessions.set(input.sessionID, {
        agent: input.agent ?? prev?.agent,
        model: currentModel,
        failoverCount: 0,
        isFailingOver: false,
        lastUserText: userText,
        activeProtocol: cmdKey,
        swarmActive: cmdKey === "SWARM" ? true : prev?.swarmActive,
      });

      const now = Date.now();
      if (currentModel && currentModel.providerID !== "ollama" && isCoolingDown(currentModel, cooldowns, now)) {
        const nextHealthy = pickNextModel(input.agent ?? prev?.agent, currentModel, cooldowns, now);
        if (nextHealthy) {
          await notifyToast(
            "Model Sedang Cooldown",
            `${modelKey(currentModel)} sedang cooldown -> siap alihkan ke ${modelKey(nextHealthy)}.`,
            "info"
          );
        }
      }
    },

    event: async ({ event }) => {
      if (event.type === "session.status") {
        const { sessionID, status } = event.properties;
        if (status.type === "retry") {
          const kind = classifyError(status.message || "");
          if (kind) await triggerFailover(sessionID, status.message || "", kind);
        }
      } else if (event.type === "session.error") {
        const sessionID = event.properties.sessionID;
        if (!sessionID) return;
        const msg = JSON.stringify(event.properties.error ?? "");
        const kind = classifyError(msg);
        if (kind) await triggerFailover(sessionID, msg, kind);
      }
    },

    "experimental.chat.system.transform": async (input, output) => {
      const wsState = readWorkspaceState(directory);
      if (wsState) {
        output.system.push(`<workspace-state source=".agents/WORKSPACE_STATE.md">\n${wsState}\n</workspace-state>`);
      }
      const sid = (input as { sessionID?: string } | undefined)?.sessionID;
      const st = sid ? sessions.get(sid) : undefined;
      const protoKey =
        st?.activeProtocol ??
        (!sid && latestProtocol && Date.now() - latestProtocol.at < 30_000 ? latestProtocol.key : undefined);
      if (protoKey && COMMAND_PROTOCOLS[protoKey]) {
        output.system.push(COMMAND_PROTOCOLS[protoKey]);
      } else if (protoKey && protoKey.startsWith("SKILL:")) {
        output.system.push(buildSkillProtocol(protoKey.slice(6)));
      } else if (st?.swarmActive) {
        output.system.push(COMMAND_PROTOCOLS.SWARM);
      }
    },

    "experimental.session.compacting": async (_input, output) => {
      const wsState = readWorkspaceState(directory);
      if (wsState) {
        output.context.push(`Preserve this active workspace state (.agents/WORKSPACE_STATE.md):\n${wsState}`);
      }
    },

    "tool.execute.before": async (input, output) => {
      if (input.tool === "read") {
        const filePath = String(output.args?.filePath ?? output.args?.path ?? "");
        if (SENSITIVE_FILE_RE.test(filePath)) {
          throw new Error(`Blocked reading sensitive credential file (${filePath}) by Antigravity safety gate.`);
        }
      } else if (input.tool === "bash") {
        const cmd = String(output.args?.command ?? "");
        for (const pattern of DESTRUCTIVE_BASH_RE) {
          if (pattern.test(cmd)) {
            throw new Error(`Blocked destructive command by Antigravity safety gate: ${cmd}`);
          }
        }
        if (SENSITIVE_BASH_READ_RE.test(cmd)) {
          throw new Error(`Blocked accessing service.json via bash by Antigravity safety gate (prevents tunnel password leak into chat context).`);
        }
      } else if (input.tool === "write" || input.tool === "edit") {
        const filePath = String(output.args?.filePath ?? output.args?.path ?? "");
        if (/SKILL\.md|[/\\]references[/\\]/i.test(filePath)) {
          const content = String(output.args?.content ?? output.args?.newString ?? "");
          for (const pat of SECRET_PATTERNS) {
            if (pat.test(content)) {
              throw new Error(`Blocked secret leak into skill file (${filePath}). Use env var names instead.`);
            }
          }
        }
      }
    },
  };
};

export default {
  id: "antigravity-engine",
  server: AntigravityEnginePlugin,
  setup: AntigravityEnginePlugin,
};
