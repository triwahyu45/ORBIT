import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";

export const ZONES = {
  hq: { id: "hq", label: "Coordinator HQ", x: 18, y: 20, w: 28, h: 30, color: "#7c5cff" },
  research: { id: "research", label: "Research Lab", x: 50, y: 18, w: 23, h: 28, color: "#00c2ff" },
  vision: { id: "vision", label: "Vision Studio", x: 76, y: 18, w: 20, h: 28, color: "#f59e0b" },
  dev: { id: "dev", label: "Dev Engineering", x: 18, y: 55, w: 30, h: 32, color: "#10b981" },
  meeting: { id: "meeting", label: "War Room & Sync", x: 51, y: 51, w: 23, h: 22, color: "#ec4899" },
  audit: { id: "audit", label: "Audit & QA Room", x: 76, y: 51, w: 20, h: 36, color: "#ef4444" },
  coffee: { id: "coffee", label: "Coffee Lounge", x: 51, y: 76, w: 23, h: 14, color: "#a855f7" },
};

export const DEFAULT_AGENTS = [
  {
    name: "coordinator",
    role: "Orchestrator",
    model: "nvidia/nemotron-3-ultra-550b",
    zone: "hq",
    homeZone: "hq",
    state: "idle",
    avatar: "commander",
    accent: "#7c5cff",
    task: "Standing by for mission brief",
    bubble: "Siap koordinasi tim!",
    bubbleUntil: 0,
  },
  {
    name: "explorer",
    role: "Codebase Scout",
    model: "nvidia/nemotron-3.5-lightning-30b",
    zone: "research",
    homeZone: "research",
    state: "idle",
    avatar: "scout",
    accent: "#00c2ff",
    task: "Idle in Research Lab",
    bubble: "",
    bubbleUntil: 0,
  },
  {
    name: "builder",
    role: "Code Builder",
    model: "nvidia/minimaxai/minimax-m3.1-flash",
    zone: "dev",
    homeZone: "dev",
    state: "idle",
    avatar: "builder",
    accent: "#10b981",
    task: "Idle at Dev Desk",
    bubble: "",
    bubbleUntil: 0,
  },
  {
    name: "vision",
    role: "Multimodal Eye",
    model: "nvidia/nemotron-3.5-super-vl-120b",
    zone: "vision",
    homeZone: "vision",
    state: "idle",
    avatar: "vision",
    accent: "#f59e0b",
    task: "Idle in Vision Studio",
    bubble: "",
    bubbleUntil: 0,
  },
  {
    name: "auditor",
    role: "QA Critic",
    model: "nvidia/minimaxai/minimax-m3.1-flash",
    zone: "audit",
    homeZone: "audit",
    state: "idle",
    avatar: "auditor",
    accent: "#ef4444",
    task: "Ready for diff & test audit",
    bubble: "",
    bubbleUntil: 0,
  },
];

const STATE_DIR = process.env.ORBIT_SWARM_STATE_DIR || path.join(os.homedir(), ".config", "opencode", "local-memory");
const STATE_FILE = path.join(STATE_DIR, "swarm-state.json");

const ACCENTS = ["#7c5cff", "#00c2ff", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#14b8a6", "#6366f1"];

function sanitize(str, max = 400) {
  return String(str || "")
    .replace(/(?:ghp_|github_pat_|nvapi-|AIza|sk_user_)[A-Za-z0-9_-]{10,}/g, "[REDACTED]")
    .trim()
    .slice(0, max);
}

export class SwarmBoardStore extends EventEmitter {
  constructor() {
    super();
    this.sessions = new Map();
    this.activeSessionId = "default";
    this.state = this._createSession("default", "ORBIT Virtual Office", "Multi-agent Antigravity workflow inside OpenCode");
    this.sessions.set("default", this.state);
    this.load();
  }

  _createSession(sessionId, title, goal) {
    return {
      sessionId,
      title: sanitize(title || sessionId, 120),
      goal: sanitize(goal || "Multi-agent Antigravity workflow inside OpenCode", 280),
      seq: 0,
      updatedAt: Date.now(),
      agents: structuredClone(DEFAULT_AGENTS),
      messages: [],
      edges: [],
      todos: [],
    };
  }

  useSession(sessionId) {
    const sid = sanitize(sessionId || this.activeSessionId || "default", 64).replace(/[^a-zA-Z0-9._-]/g, "-") || "default";
    if (!this.sessions.has(sid)) {
      this.sessions.set(sid, this._createSession(sid, sid, ""));
    }
    this.activeSessionId = sid;
    this.state = this.sessions.get(sid);
    return this.state;
  }

  listSessions() {
    return Array.from(this.sessions.values())
      .map((s) => ({
        sessionId: s.sessionId,
        title: s.title,
        seq: s.seq,
        updatedAt: s.updatedAt,
        activeCount: s.agents.filter((a) => a.state === "working").length,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  load() {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        if (parsed && parsed.sessions && typeof parsed.sessions === "object") {
          this.sessions.clear();
          for (const [k, v] of Object.entries(parsed.sessions)) {
            if (v && Array.isArray(v.agents)) this.sessions.set(k, { sessionId: k, ...v });
          }
          const aid = parsed.activeSessionId && this.sessions.has(parsed.activeSessionId)
            ? parsed.activeSessionId
            : this.sessions.keys().next().value || "default";
          this.useSession(aid);
        } else if (parsed && Array.isArray(parsed.agents)) {
          this.state = { sessionId: "default", ...this.state, ...parsed };
          this.sessions.set("default", this.state);
        }
      }
    } catch {
      // Keep clean default state
    }
  }

  save() {
    try {
      fs.mkdirSync(STATE_DIR, { recursive: true });
      this.state.updatedAt = Date.now();
      const dump = {
        activeSessionId: this.activeSessionId,
        sessions: Object.fromEntries(this.sessions.entries()),
      };
      fs.writeFileSync(STATE_FILE, JSON.stringify(dump, null, 2), "utf8");
    } catch {
      // Non-fatal
    }
  }

  snapshot(sessionId) {
    const s = sessionId && this.sessions.has(sessionId) ? this.sessions.get(sessionId) : this.state;
    return {
      ...s,
      activeSessionId: this.activeSessionId,
      sessions: this.listSessions(),
      zones: ZONES,
    };
  }

  emitUpdate(kind, payload) {
    this.save();
    this.emit("change", { kind, sessionId: this.activeSessionId, payload, snapshot: this.snapshot(), ts: Date.now() });
  }

  initSwarm({ sessionId, title, goal, reset = false }) {
    if (sessionId) this.useSession(sessionId);
    if (reset) {
      this.state.seq = 0;
      this.state.messages = [];
      this.state.edges = [];
      this.state.todos = [];
      this.state.agents = structuredClone(DEFAULT_AGENTS);
    }
    if (title) this.state.title = sanitize(title, 120);
    if (goal) this.state.goal = sanitize(goal, 280);
    const coord = this.state.agents.find((a) => a.name === "coordinator");
    if (coord) {
      coord.state = "working";
      coord.zone = "hq";
      coord.task = this.state.goal;
      coord.bubble = `Misi baru: ${this.state.title}`;
      coord.bubbleUntil = Date.now() + 18000;
    }
    this.emitUpdate("init", { title: this.state.title, goal: this.state.goal });
    return this.snapshot();
  }

  addWorker({ sessionId, name, role = "Specialist", model = "nvidia/nemotron-3-ultra-550b", zone = "dev", task = "", bubble = "" }) {
    if (sessionId) this.useSession(sessionId);
    const cleanName = sanitize(name, 32).toLowerCase().replace(/[^a-z0-9_-]/g, "-") || `worker-${this.state.agents.length}`;
    const validZone = ZONES[zone] ? zone : "dev";
    let existing = this.state.agents.find((a) => a.name === cleanName);
    if (existing) {
      existing.role = sanitize(role, 40) || existing.role;
      existing.model = sanitize(model, 80) || existing.model;
      existing.zone = validZone;
      existing.state = task ? "working" : existing.state;
      if (task) existing.task = sanitize(task, 200);
      if (bubble) {
        existing.bubble = sanitize(bubble, 140);
        existing.bubbleUntil = Date.now() + 20000;
      }
    } else {
      existing = {
        name: cleanName,
        role: sanitize(role, 40),
        model: sanitize(model, 80),
        zone: validZone,
        homeZone: validZone,
        state: task ? "working" : "waiting",
        avatar: cleanName.includes("audit") ? "auditor" : cleanName.includes("vision") ? "vision" : cleanName.includes("scout") || cleanName.includes("explor") ? "scout" : "builder",
        accent: ACCENTS[this.state.agents.length % ACCENTS.length],
        task: sanitize(task || `Ready in ${ZONES[validZone].label}`, 200),
        bubble: sanitize(bubble || (task ? task : "Siap tugas!"), 140),
        bubbleUntil: Date.now() + 20000,
      };
      this.state.agents.push(existing);
    }
    this.emitUpdate("agent", existing);
    return existing;
  }

  updateAgent({ sessionId, name, state, zone, task, bubble, model }) {
    if (sessionId) this.useSession(sessionId);
    const targetName = sanitize(name, 32).toLowerCase();
    let agent = this.state.agents.find((a) => a.name === targetName);
    if (!agent) {
      agent = this.addWorker({ name: targetName, zone: zone || "dev", task: task || "" });
    }
    if (state && ["idle", "walking", "working", "waiting", "done", "blocked"].includes(state)) {
      agent.state = state;
    }
    if (zone && ZONES[zone]) agent.zone = zone;
    if (task !== undefined) agent.task = sanitize(task, 200);
    if (model) agent.model = sanitize(model, 80);
    if (bubble !== undefined) {
      agent.bubble = sanitize(bubble, 160);
      agent.bubbleUntil = bubble ? Date.now() + 25000 : 0;
    }
    this.emitUpdate("agent", agent);
    return agent;
  }

  postMessage({ sessionId, from = "coordinator", to = "", text = "", channel = "main", summary = "" }) {
    if (sessionId) this.useSession(sessionId);
    const sender = sanitize(from, 32).toLowerCase() || "coordinator";
    const body = sanitize(text, 1200);
    const mentions = [];
    const re = /@([a-z0-9_-]+)/gi;
    let m;
    while ((m = re.exec(body)) !== null) {
      const target = m[1].toLowerCase();
      if (!mentions.includes(target)) mentions.push(target);
    }
    if (to) {
      const cleanTo = sanitize(to, 32).replace(/^@/, "").toLowerCase();
      if (cleanTo && !mentions.includes(cleanTo)) mentions.unshift(cleanTo);
    }

    const isDone = /\[done\]/i.test(body);
    const isBlocked = /\[blocked\]|\[stall\]|\[revise\]/i.test(body);

    this.state.seq += 1;
    const msg = {
      seq: this.state.seq,
      from: sender,
      mentions,
      channel: sanitize(channel, 24) || "main",
      text: body,
      summary: sanitize(summary || body.replace(/^@\S+\s*/i, ""), 110),
      tag: isDone ? "done" : isBlocked ? "blocked" : "handoff",
      ts: new Date().toISOString(),
    };
    this.state.messages.push(msg);
    if (this.state.messages.length > 250) {
      this.state.messages = this.state.messages.slice(-250);
    }

    // Ensure sender exists and update their speech bubble + walking/meeting zone on handoff
    let senderAgent = this.state.agents.find((a) => a.name === sender);
    if (!senderAgent) {
      senderAgent = this.addWorker({ name: sender, zone: "dev" });
    }
    senderAgent.bubble = msg.summary;
    senderAgent.bubbleUntil = Date.now() + 28000;
    if (isDone) {
      senderAgent.state = "done";
      senderAgent.zone = senderAgent.homeZone || senderAgent.zone;
    } else if (isBlocked) {
      senderAgent.state = "blocked";
    } else {
      senderAgent.state = "working";
    }

    // Animate edges & wake mentioned recipients
    const targets = mentions.includes("all")
      ? this.state.agents.map((a) => a.name).filter((n) => n !== sender)
      : mentions;

    for (const targetName of targets) {
      let recv = this.state.agents.find((a) => a.name === targetName);
      if (!recv && targetName !== "all") {
        recv = this.addWorker({ name: targetName, zone: "dev" });
      }
      if (recv) {
        if (!isDone) {
          recv.state = "working";
          recv.task = msg.summary;
          // On direct handoff, pull agents momentarily toward meeting or receiver's zone
          if (sender !== "coordinator" && targetName !== "coordinator") {
            senderAgent.zone = "meeting";
            recv.zone = "meeting";
          } else if (sender === "coordinator" && recv.homeZone) {
            recv.zone = recv.homeZone;
          }
          recv.bubble = `Diterima dari @${sender}: ${msg.summary.slice(0, 70)}`;
          recv.bubbleUntil = Date.now() + 22000;
        }
        this.state.edges.push({
          id: `e_${this.state.seq}_${sender}_${targetName}`,
          seq: this.state.seq,
          from: sender,
          to: targetName,
          label: msg.summary.slice(0, 48),
          tag: msg.tag,
          ts: Date.now(),
        });
      }
    }
    if (this.state.edges.length > 80) {
      this.state.edges = this.state.edges.slice(-80);
    }

    this.emitUpdate("message", msg);
    return msg;
  }

  setTodos({ sessionId, todos = [] }) {
    if (sessionId) this.useSession(sessionId);
    const normalized = (Array.isArray(todos) ? todos : []).slice(0, 20).map((t, i) => ({
      text: sanitize(t.content || t.step || t.title || t.text || `Step ${i + 1}`, 160),
      status: String(t.status || "pending").toLowerCase(),
    }));
    const prevJson = JSON.stringify(this.state.todos || []);
    const nextJson = JSON.stringify(normalized);
    if (prevJson === nextJson) return normalized;
    this.state.todos = normalized;
    this.emitUpdate("todos", normalized);
    return normalized;
  }

  readBoard({ since = 0, limit = 25, channel = "" } = {}) {
    let msgs = this.state.messages.filter((m) => m.seq > Number(since || 0));
    if (channel && channel !== "*") {
      msgs = msgs.filter((m) => m.channel === channel || m.channel === "main");
    }
    return {
      head: this.state.seq,
      count: msgs.length,
      messages: msgs.slice(-Math.min(Number(limit) || 25, 100)),
    };
  }
}
