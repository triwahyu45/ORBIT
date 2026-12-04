#!/usr/bin/env node
/**
 * ORBIT Local Memory & Antigravity Recall MCP Server (stdio JSON-RPC 2.0)
 * 100% LOCAL & OFFLINE — uses local SQLite FTS5 (ag_recall.py) + local lessons.jsonl.
 * ZERO Antigravity API calls, ZERO cloud quota used.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const HOME = os.homedir();
const MEMORY_DIR = process.env.ORBIT_MEMORY_DIR || path.join(HOME, ".config", "opencode", "local-memory");
const LESSONS_FILE = path.join(MEMORY_DIR, "lessons.jsonl");
const AG_RECALL_SCRIPT =
  process.env.ORBIT_AG_RECALL_SCRIPT ||
  path.join(HOME, ".gemini", "config", "skills", "antigravity-recall", "scripts", "ag_recall.py");
const PYTHON_BIN = process.env.ORBIT_PYTHON || "python";

const SECRET_RE = /(?:ghp_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|nvapi-[A-Za-z0-9_-]{15,}|AIza[0-9A-Za-z_-]{25,}|sk-[A-Za-z0-9]{18,}|sk_user_[A-Za-z0-9_-]{10,})/g;

function redact(text) {
  return String(text || "").replace(SECRET_RE, "[REDACTED_SECRET]");
}

function ensureMemoryDir() {
  fs.mkdirSync(MEMORY_DIR, { recursive: true });
}

function runAgRecall(args) {
  if (!fs.existsSync(AG_RECALL_SCRIPT)) {
    return JSON.stringify({
      error: "ag_recall.py not found locally",
      hint: "Install antigravity-recall skill or set ORBIT_AG_RECALL_SCRIPT",
    });
  }
  try {
    const out = execFileSync(PYTHON_BIN, ["-B", AG_RECALL_SCRIPT, ...args], {
      encoding: "utf8",
      timeout: 25000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    return redact(out.trim()).slice(0, 12000);
  } catch (err) {
    return JSON.stringify({ error: redact(err?.stderr || err?.message || String(err)).slice(0, 600) });
  }
}

function loadLessons() {
  if (!fs.existsSync(LESSONS_FILE)) return [];
  return fs
    .readFileSync(LESSONS_FILE, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function saveLesson({ topic, mistake, verifiedFix, tags = [] }) {
  ensureMemoryDir();
  const entry = {
    id: `mem_${Date.now().toString(36)}`,
    ts: new Date().toISOString(),
    topic: redact(topic).slice(0, 140),
    mistake: redact(mistake).slice(0, 400),
    verifiedFix: redact(verifiedFix).slice(0, 600),
    tags: Array.isArray(tags) ? tags.slice(0, 8).map((t) => String(t).slice(0, 32)) : [],
  };
  fs.appendFileSync(LESSONS_FILE, JSON.stringify(entry) + "\n", "utf8");
  return entry;
}

function searchLessons(query, limit = 8) {
  const q = String(query || "").toLowerCase().trim();
  const terms = q.split(/\s+/).filter(Boolean);
  const all = loadLessons();
  if (!terms.length) return all.slice(-limit).reverse();
  const scored = all
    .map((item) => {
      const hay = `${item.topic} ${item.mistake} ${item.verifiedFix} ${(item.tags || []).join(" ")}`.toLowerCase();
      let score = 0;
      for (const t of terms) if (hay.includes(t)) score += 1;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.item);
}

const TOOLS = [
  {
    name: "recall_search",
    description:
      "Search the user's local Antigravity chat corpus (SQLite FTS5, 100% local/offline, 0 Antigravity API tokens) for prior work, fixes, or setups before rebuilding from scratch.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords to search in local chat index" },
        limit: { type: "number", description: "Max results (default 5, max 15)" },
      },
      required: ["query"],
    },
  },
  {
    name: "recall_rules",
    description:
      "Fetch the user's recurring binding rules, constraints, and past corrections from the local Antigravity corpus (0 cloud tokens).",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max rules to return (default 15)" },
      },
    },
  },
  {
    name: "recall_show",
    description: "Inspect concise turns of a specific local Antigravity conversation_id returned by recall_search.",
    inputSchema: {
      type: "object",
      properties: {
        conversation_id: { type: "string", description: "Exact conversation_id UUID" },
        turns: { type: "number", description: "Max turns (default 8)" },
      },
      required: ["conversation_id"],
    },
  },
  {
    name: "memory_save",
    description:
      "Persist a newly verified bug fix, pitfall, or user preference into local shared memory (~/.config/opencode/local-memory/lessons.jsonl). Secrets are auto-redacted.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Short topic name (e.g. 'opencode-v2.4-plugins')" },
        mistake: { type: "string", description: "What failed or pitfall hit" },
        verifiedFix: { type: "string", description: "Exact verified working fix or rule" },
        tags: { type: "array", items: { type: "string" }, description: "Optional short tags" },
      },
      required: ["topic", "verifiedFix"],
    },
  },
  {
    name: "memory_search",
    description: "Search locally persisted ORBIT lessons/fixes from previous sessions before debugging.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords (empty returns most recent lessons)" },
        limit: { type: "number", description: "Max entries (default 8)" },
      },
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function handleCall(name, args = {}) {
  switch (name) {
    case "recall_search": {
      const n = String(Math.min(Math.max(Number(args.limit) || 5, 1), 15));
      return runAgRecall(["search", String(args.query || ""), "-n", n]);
    }
    case "recall_rules": {
      const n = String(Math.min(Math.max(Number(args.limit) || 15, 1), 30));
      return runAgRecall(["rules", "-n", n]);
    }
    case "recall_show": {
      const turns = String(Math.min(Math.max(Number(args.turns) || 8, 1), 16));
      return runAgRecall(["show", String(args.conversation_id || ""), "--turns", turns]);
    }
    case "memory_save": {
      const saved = saveLesson({
        topic: args.topic,
        mistake: args.mistake || "",
        verifiedFix: args.verifiedFix,
        tags: args.tags || [],
      });
      return JSON.stringify({ ok: true, saved }, null, 2);
    }
    case "memory_search": {
      const hits = searchLessons(args.query || "", Math.min(Math.max(Number(args.limit) || 8, 1), 20));
      return JSON.stringify({ count: hits.length, lessons: hits }, null, 2);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "notifications/initialized" || id === undefined) return;

  try {
    if (method === "initialize") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "orbit-memory", version: "2.0.0" },
        },
      });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      const text = handleCall(params?.name, params?.arguments || {});
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text }] },
      });
    } else if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
    } else {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: "2.0", id, error: { code: -32000, message: redact(err?.message || String(err)) } });
  }
});
