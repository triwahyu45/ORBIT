#!/usr/bin/env node
/**
 * ORBIT Virtual Office & Live Swarm Graph UI Server
 * Listens on 0.0.0.0:4790 (accessible via localhost AND Tailscale from mobile/tablet).
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SwarmBoardStore } from "./board-store.mjs";

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  // Older Node without built-in sqlite: auto-watcher disabled cleanly
}

const OPENCODE_DB = process.env.ORBIT_OPENCODE_DB || path.join(os.homedir(), ".local", "share", "opencode", "opencode.db");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.ORBIT_SWARM_PORT || 4790);
const HOST = process.env.ORBIT_SWARM_HOST || "0.0.0.0";
const IDLE_SHUTDOWN_MS = Number(process.env.ORBIT_IDLE_SHUTDOWN_MS || 15 * 60 * 1000);

const store = new SwarmBoardStore();
const sseClients = new Set();
let lastActivityAt = Date.now();

function touchActivity() {
  lastActivityAt = Date.now();
}

// Auto-shutdown cleanly when idle (15m default) and no browser tab is watching
const idleTimer = setInterval(() => {
  if (sseClients.size === 0 && Date.now() - lastActivityAt > IDLE_SHUTDOWN_MS) {
    clearInterval(idleTimer);
    if (dbWatchTimer) clearInterval(dbWatchTimer);
    server.close(() => process.exit(0));
  }
}, 60 * 1000);
idleTimer.unref();

// Read-only auto-watcher on OpenCode v2.4+ opencode.db (session_v2) so Virtual Office updates live even without explicit swarm_post calls
const seenSubagentState = new Map();
function agentZoneFor(agentName) {
  const n = String(agentName || "").toLowerCase();
  if (n.includes("explor")) return "research";
  if (n.includes("vision")) return "vision";
  if (n.includes("audit")) return "audit";
  if (n.includes("build") || n.includes("exec")) return "dev";
  return "hq";
}

function pollOpenCodeDb() {
  if (!DatabaseSync || !fs.existsSync(OPENCODE_DB)) return;
  let db;
  try {
    db = new DatabaseSync(OPENCODE_DB, { readOnly: true });
    const cutoff = Date.now() - 10 * 60 * 1000;
    const rows = db
      .prepare(
        "SELECT id, parent_id, title, directory, agent, model, idle_outcome, time_busy, time_idle, time_updated FROM session_v2 WHERE time_updated > ? ORDER BY time_updated DESC LIMIT 16"
      )
      .all(cutoff);
    for (const r of rows) {
      const isBusy = Number(r.time_busy || 0) > Number(r.time_idle || 0);
      const state = isBusy ? "working" : r.idle_outcome === "failed" ? "blocked" : r.idle_outcome === "succeeded" ? "done" : "idle";
      const sig = `${state}:${r.title}:${r.time_updated}`;
      if (seenSubagentState.get(r.id) === sig) continue;
      seenSubagentState.set(r.id, sig);

      const agentKey = r.parent_id ? String(r.agent || "builder").toLowerCase() : "coordinator";
      let modelStr = "";
      try {
        const m = JSON.parse(r.model || "{}");
        modelStr = m.providerID && m.id ? `${m.providerID}/${m.id}` : "";
      } catch {}
      const sessionSlug = r.directory ? path.basename(r.directory).replace(/[^a-zA-Z0-9._-]/g, "-") : undefined;
      store.updateAgent({
        sessionId: sessionSlug,
        name: agentKey,
        state,
        zone: agentZoneFor(agentKey),
        model: modelStr || undefined,
        task: r.title || agentKey,
        bubble: isBusy ? `Sedang mengerjakan: ${r.title}` : state === "done" ? `[done] ${r.title}` : state === "blocked" ? `[blocked] ${r.title}` : "",
      });
    }

    // Sync latest live todowrite checklist from session_part (OpenCode v2.4+)
    const todoRow = db
      .prepare(
        "SELECT p.session_id, p.data, p.time_updated, s.directory FROM session_part p LEFT JOIN session_v2 s ON s.id = p.session_id WHERE p.type = 'tool' AND p.data LIKE '%todowrite%' ORDER BY p.time_created DESC LIMIT 1"
      )
      .get();
    if (todoRow && todoRow.data) {
      const tSig = `${todoRow.session_id}:${todoRow.time_updated}`;
      if (seenSubagentState.get("__todos__") !== tSig) {
        seenSubagentState.set("__todos__", tSig);
        const parsed = JSON.parse(todoRow.data);
        const items = parsed?.state?.input?.todos || parsed?.state?.input?.steps;
        if (Array.isArray(items) && items.length) {
          const slug = todoRow.directory ? path.basename(todoRow.directory).replace(/[^a-zA-Z0-9._-]/g, "-") : undefined;
          store.setTodos({ sessionId: slug, todos: items });
        }
      }
    }
  } catch {
    // Ignore transient SQLite WAL lock errors cleanly
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

const dbWatchTimer = DatabaseSync ? setInterval(pollOpenCodeDb, 2500) : null;
if (dbWatchTimer) dbWatchTimer.unref();

store.on("change", (evt) => {
  touchActivity();
  const frame = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
});

// Demo simulation sequence showing agents walking, handing off tasks with speech bubbles, and passing QA
let demoTimers = [];
function runDemoSimulation() {
  for (const t of demoTimers) clearTimeout(t);
  demoTimers = [];

  store.initSwarm({
    title: "ORBIT v2 Multi-Agent Sprint",
    goal: "Audit auth flow, patch API, verify mobile UI, and pass QA gate",
    reset: true,
  });

  store.setTodos({
    todos: [
      { content: "Recon auth middleware & locate refresh loop", status: "in_progress" },
      { content: "Audit desktop & mobile login UI contrast", status: "in_progress" },
      { content: "Patch single-flight mutex in token-refresh.ts", status: "pending" },
      { content: "Run independent @auditor test suite & diff gate", status: "pending" },
    ],
  });

  const steps = [
    [
      400,
      () =>
        store.postMessage({
          from: "coordinator",
          to: "explorer",
          summary: "Scan auth middleware & cari bottleneck login",
          text: "@explorer Scan src/auth/* & cek kenapa refresh token kadang loop. Lapor file:line.",
        }),
    ],
    [
      1200,
      () =>
        store.postMessage({
          from: "coordinator",
          to: "vision",
          summary: "Cek layout mobile & kontras tombol login",
          text: "@vision Audit screenshot desktop & mobile halaman login, cek clipping & contrast.",
        }),
    ],
    [
      2900,
      () =>
        store.postMessage({
          from: "explorer",
          to: "builder",
          summary: "Ketemu bug race condition di token-refresh.ts:42!",
          text: "@builder Ketemu! Race condition di `src/auth/token-refresh.ts:42` — tambahin mutex promise tunggal.",
        }),
    ],
    [
      4400,
      () => {
        store.setTodos({
          todos: [
            { content: "Recon auth middleware & locate refresh loop", status: "completed" },
            { content: "Audit desktop & mobile login UI contrast", status: "completed" },
            { content: "Patch single-flight mutex in token-refresh.ts", status: "in_progress" },
            { content: "Run independent @auditor test suite & diff gate", status: "pending" },
          ],
        });
        store.updateAgent({
          name: "builder",
          state: "working",
          zone: "dev",
          task: "Patching mutex lock in token-refresh.ts",
          bubble: "Lagi patch mutex lock di token-refresh.ts...",
        });
      },
    ],
    [
      5800,
      () =>
        store.postMessage({
          from: "vision",
          to: "coordinator",
          summary: "[done] Mobile UI rapi, 0 clipping, 0 console error",
          text: "@coordinator [done] Audit UI mobile & desktop selesai — kontras AAA, 0 overflow, 0 console error.",
        }),
    ],
    [
      7200,
      () =>
        store.postMessage({
          from: "builder",
          to: "auditor",
          summary: "[done] Patch selesai, tolong jalankan unit test & diff check",
          text: "@auditor [done] Patch mutex di token-refresh.ts selesai. Tolong audit git diff & run test suite.",
        }),
    ],
    [
      8800,
      () =>
        store.updateAgent({
          name: "auditor",
          state: "working",
          zone: "audit",
          task: "Running pytest/vitest & secret scan",
          bubble: "Cek git diff + jalankan test suite (14/14)...",
        }),
    ],
    [
      10600,
      () => {
        store.postMessage({
          from: "auditor",
          to: "coordinator",
          summary: "[done] PASS — 14/14 test hijau, 0 secret leak!",
          text: "@coordinator [done] PASS — 14/14 test hijau, 0 regresi, 0 secret leak. Siap rilis!",
        });
        store.updateAgent({
          name: "explorer",
          state: "idle",
          zone: "coffee",
          task: "Coffee break after recon",
          bubble: "Ngopi dulu, tugas beres!",
        });
      },
    ],
    [
      12000,
      () => {
        store.setTodos({
          todos: [
            { content: "Recon auth middleware & locate refresh loop", status: "completed" },
            { content: "Audit desktop & mobile login UI contrast", status: "completed" },
            { content: "Patch single-flight mutex in token-refresh.ts", status: "completed" },
            { content: "Run independent @auditor test suite & diff gate", status: "completed" },
          ],
        });
        store.updateAgent({
          name: "coordinator",
          state: "done",
          zone: "hq",
          task: "Mission complete — all gates PASS",
          bubble: "Semua divisi PASS! Laporan siap dikirim ke user.",
        });
      },
    ],
  ];

  for (const [delay, fn] of steps) {
    demoTimers.push(setTimeout(fn, delay));
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 512 * 1024) reject(new Error("Body too large"));
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  try {
    touchActivity();

    if (url.pathname === "/api/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, headless: process.env.ORBIT_SWARM_HEADLESS === "1", viewers: sseClients.size, activeSessionId: store.activeSessionId }));
    }

    if (url.pathname === "/api/shutdown" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, shuttingDown: true }));
      setTimeout(() => server.close(() => process.exit(0)), 120);
      return;
    }

    if (url.pathname === "/api/sessions/select" && req.method === "POST") {
      const body = await readJsonBody(req);
      if (body.sessionId) store.useSession(body.sessionId);
      const snap = store.snapshot();
      store.emitUpdate("session", { sessionId: store.activeSessionId });
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(snap));
    }

    if (url.pathname === "/api/events" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`data: ${JSON.stringify({ kind: "snapshot", snapshot: store.snapshot(), ts: Date.now() })}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    if (url.pathname === "/api/state" && req.method === "GET") {
      const sid = url.searchParams.get("sessionId") || undefined;
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(store.snapshot(sid)));
    }

    if (url.pathname === "/api/board/messages" && req.method === "GET") {
      const sid = url.searchParams.get("sessionId");
      if (sid) store.useSession(sid);
      const since = Number(url.searchParams.get("since") || 0);
      const limit = Number(url.searchParams.get("limit") || 25);
      const channel = url.searchParams.get("channel") || "";
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(store.readBoard({ since, limit, channel })));
    }

    if (url.pathname === "/api/swarm/init" && req.method === "POST") {
      const body = await readJsonBody(req);
      const snap = store.initSwarm(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(snap));
    }

    if (url.pathname === "/api/swarm/worker" && req.method === "POST") {
      const body = await readJsonBody(req);
      const agent = store.addWorker(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(agent));
    }

    if (url.pathname === "/api/swarm/agent" && req.method === "POST") {
      const body = await readJsonBody(req);
      const agent = store.updateAgent(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(agent));
    }

    if (url.pathname === "/api/swarm/todos" && req.method === "POST") {
      const body = await readJsonBody(req);
      const todos = store.setTodos(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, todos }));
    }

    if (url.pathname === "/api/board/post" && req.method === "POST") {
      const body = await readJsonBody(req);
      const msg = store.postMessage(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(msg));
    }

    if (url.pathname === "/api/demo" && req.method === "POST") {
      runDemoSimulation();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, started: true }));
    }

    // Static assets from public/
    const rel = url.pathname === "/" ? "/index.html" : url.pathname;
    const safePath = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!safePath.startsWith(PUBLIC_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not found");
    }
    const ext = path.extname(safePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: String(err?.message || err) }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[ORBIT Virtual Office] Live at http://127.0.0.1:${PORT} (LAN/Tailscale: http://<your-ip>:${PORT})`);
});
