#!/usr/bin/env node
/**
 * ORBIT Swarm Board MCP Server (stdio JSON-RPC 2.0)
 * Connects OpenCode agents directly to the ORBIT Virtual Office & Swarm Graph UI.
 */
import readline from "node:readline";
import { SwarmBoardStore } from "./board-store.mjs";

const HUB_URL = process.env.ORBIT_SWARM_URL || "http://127.0.0.1:4790";
const fallbackStore = new SwarmBoardStore();

async function callHub(endpoint, method = "POST", body = null) {
  try {
    const res = await fetch(`${HUB_URL}${endpoint}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) return await res.json();
  } catch {
    // Hub not running yet — fallback cleanly to shared state file
  }
  return null;
}

const TOOLS = [
  {
    name: "swarm_init",
    description: "Initialize or rename the ORBIT Virtual Office swarm mission and goal.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short mission title (4-8 words)" },
        goal: { type: "string", description: "One-line mission goal" },
        reset: { type: "boolean", description: "Reset previous messages & roster (default false)" },
      },
      required: ["title"],
    },
  },
  {
    name: "swarm_add_worker",
    description: "Register or update an agent in the Virtual Office (hq|research|dev|vision|audit|meeting|coffee) with its live task and speech bubble.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short lowercase worker name (e.g. explorer, builder, auditor, vision)" },
        role: { type: "string", description: "Role title shown on badge" },
        model: { type: "string", description: "Model ID running this worker" },
        zone: { type: "string", enum: ["hq", "research", "dev", "vision", "audit", "meeting", "coffee"] },
        task: { type: "string", description: "Current owned task" },
        bubble: { type: "string", description: "Short speech bubble text shown above character" },
      },
      required: ["name"],
    },
  },
  {
    name: "swarm_post",
    description: "Post a message to the shared Swarm Board with @mentions. Animates the sender speaking and handing off tasks in the Virtual Office & Swarm Graph UI.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Sender agent name (e.g. coordinator, explorer, auditor)" },
        to: { type: "string", description: "Primary recipient agent name (or 'all')" },
        text: { type: "string", description: "Full message body (start completion posts with [done])" },
        summary: { type: "string", description: "Concise <=90 char speech-bubble point for the Virtual Office" },
        channel: { type: "string", description: "Optional channel name (default 'main')" },
      },
      required: ["from", "text"],
    },
  },
  {
    name: "swarm_read_board",
    description: "Read recent messages from the shared Swarm Board since a sequence number.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "number", description: "Last seen #seq (default 0)" },
        limit: { type: "number", description: "Max messages (default 20)" },
      },
    },
  },
  {
    name: "swarm_status",
    description: "Get the live roster, office zones, states, and latest board sequence number.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "swarm_update_agent",
    description: "Move an agent between office zones or update its state (idle|walking|working|waiting|done|blocked), task, and floating speech bubble.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        state: { type: "string", enum: ["idle", "walking", "working", "waiting", "done", "blocked"] },
        zone: { type: "string", enum: ["hq", "research", "dev", "vision", "audit", "meeting", "coffee"] },
        task: { type: "string" },
        bubble: { type: "string" },
      },
      required: ["name"],
    },
  },
];

async function executeTool(name, args = {}) {
  switch (name) {
    case "swarm_init": {
      const r = (await callHub("/api/swarm/init", "POST", args)) || fallbackStore.initSwarm(args);
      return JSON.stringify({ ok: true, ui: HUB_URL, title: r.title, goal: r.goal, head: r.seq }, null, 2);
    }
    case "swarm_add_worker": {
      const r = (await callHub("/api/swarm/worker", "POST", args)) || fallbackStore.addWorker(args);
      return JSON.stringify({ ok: true, agent: r, ui: HUB_URL }, null, 2);
    }
    case "swarm_post": {
      const r = (await callHub("/api/board/post", "POST", args)) || fallbackStore.postMessage(args);
      return JSON.stringify({ ok: true, message: r, ui: HUB_URL }, null, 2);
    }
    case "swarm_read_board": {
      const qs = `?since=${Number(args.since || 0)}&limit=${Number(args.limit || 20)}`;
      const r = (await callHub(`/api/board/messages${qs}`, "GET")) || fallbackStore.readBoard(args);
      return JSON.stringify(r, null, 2);
    }
    case "swarm_status": {
      const r = (await callHub("/api/state", "GET")) || fallbackStore.snapshot();
      return JSON.stringify(
        {
          ui: HUB_URL,
          title: r.title,
          goal: r.goal,
          head: r.seq,
          agents: (r.agents || []).map((a) => ({
            name: a.name,
            role: a.role,
            state: a.state,
            zone: a.zone,
            task: a.task,
            bubble: a.bubble,
          })),
        },
        null,
        2
      );
    }
    case "swarm_update_agent": {
      const r = (await callHub("/api/swarm/agent", "POST", args)) || fallbackStore.updateAgent(args);
      return JSON.stringify({ ok: true, agent: r }, null, 2);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let requestQueue = Promise.resolve();
rl.on("line", (line) => {
  requestQueue = requestQueue.then(() => processLine(line)).catch(() => {});
});
async function processLine(line) {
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
          serverInfo: { name: "orbit-swarm", version: "2.0.0" },
        },
      });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      const text = await executeTool(params?.name, params?.arguments || {});
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
    } else if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
    } else {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: "2.0", id, error: { code: -32000, message: String(err?.message || err) } });
  }
}
