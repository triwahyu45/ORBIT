# ORBIT v2

**Antigravity-grade OpenCode configuration, Deep-Reasoning NVIDIA NIM multi-agent orchestration, Virtual AI Office + Live Swarm Graph UI, and 100% local shared memory.**

ORBIT v2 brings the Google Antigravity workflow into [OpenCode](https://opencode.ai) v2.4+: deep reasoning (`reasoningEffort: "high"`), Evidence-First anti-hallucination DNA, live Virtual AI Office with walking division agents & floating speech bubbles, toggleable Swarm Topology Graph, shared MCP Message Board, and 100% offline SQLite recall memory (**zero Antigravity API quota used**).

## Architecture

### Agent Roster (100% NVIDIA NIM Deep-Reasoning Primary)

| Agent | Role | Primary Model (`$0` NVIDIA NIM) | Context / Output |
| :--- | :--- | :--- | :--- |
| **`orchestrator`** *(default)* | Deep-reasoning parallel coordinator | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (`reasoningEffort: high`) | 262K / 16K |
| **`plan`** | Read-only architecture & planning | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (`reasoningEffort: high`) | 262K / 16K |
| **`builder`** | Cloud code implementation worker | `nvidia/minimaxai/minimax-m3.1-flash` (`reasoningEffort: high`) | 204K / 16K |
| **`explorer`** | Fast read-only codebase recon | `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | 262K / 16K |
| **`vision`** | Multimodal (image/video/audio) | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 262K / 16K |
| **`auditor`** | Cross-family QA critic (`PASS`/`REVISE`) | `nvidia/minimaxai/minimax-m3.1-flash` (`reasoningEffort: high`) | 204K / 16K |
| **`local-orchestrator`** | Offline primary (CPU/RAM) | `ollama/planner-cpu` (`qwen3.5:9b`) | 32K / 4K |
| **`executor-gpu`** | Offline local code worker (4 GB VRAM) | `ollama/executor-gpu` (`qwen3.5:4b`) | 8K / 2K |

### ORBIT v2 Sidecar Suite

- **Virtual AI Office & Live Swarm Graph UI (`orbit-swarm/server.mjs` + `orbit-swarm/mcp-server.mjs`)**:
  - Run `node orbit-swarm/server.mjs` → open **`http://127.0.0.1:4790`** on Desktop or **`http://<tailscale-ip>:4790`** on Mobile!
  - 7 division rooms (**Coordinator HQ**, **Research Lab**, **Vision Studio**, **Dev Engineering**, **War Room & Sync**, **Audit & QA Room**, **Coffee Lounge**) with animated characters walking between rooms on `@mention` handoffs, floating **speech bubbles**, glowing message packets, toggleable **Swarm Graph View**, and live `#seq` Message Board.
  - Exposes native MCP tools to OpenCode: `swarm_init`, `swarm_add_worker`, `swarm_post`, `swarm_read_board`, `swarm_status`, `swarm_update_agent`.
- **100% Local Memory & Recall MCP (`orbit-memory/mcp-server.mjs`)**:
  - Exposes `recall_search`, `recall_rules`, `recall_show` (local SQLite FTS5) + `memory_save`, `memory_search` (`~/.config/opencode/local-memory/lessons.jsonl`, auto-redacting secrets). Zero cloud tokens.
- **100% Free Headless Playwright Web MCP (`orbit-web/mcp-server.mjs`)**:
  - Exposes `web_search` (free DuckDuckGo, zero HTTP 402), `web_read` (fetch + Headless Playwright fallback for JS SPAs), and `web_screenshot` (Headless Playwright Desktop/Mobile visual QA + console/HTTP error & overflow checks).
- **Native OpenCode v2.4+ Plugin (`plugins/antigravity-engine.ts`)**:
  - Replaces built-in HTTP 402 `websearch` natively via `ctx.websearch.transform`, enforces `service.json`/`.env` & destructive-bash safety gates via `ctx.tool.hook("execute.before")`, auto-grounds `WORKSPACE_STATE.md`, and auto-fails over on `429`/`422`/network errors.
- **Antigravity Cognitive DNA (`AGENTS.md` + `references/antigravity-dna.md`)**:
  - Evidence-First anti-hallucination laws, strict workspace boundary enforcement, zero metric cheating, native `experimental.todo: true` (`todowrite`), global `(Recommended)` + 2–4 options rule for `question` tool, and 1-line clean slash commands (`/swarm`, `/goal`, `/grill-me`, `/plan`, `/boost`, `/audit`, `/handoff`, `/learn`, `/recall`).

## Quick Install

### Windows (PowerShell)
```powershell
git clone https://github.com/triwahyu45/ORBIT.git
cd ORBIT
.\install.ps1
```

### Linux / macOS
```bash
git clone https://github.com/triwahyu45/ORBIT.git
cd ORBIT
chmod +x install.sh && ./install.sh
```

## Required Environment Variables

Set your API keys as **user environment variables** (never hardcode them in `opencode.json`):

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `NVIDIA_API_KEY` | **Yes** | Primary `$0` NVIDIA NIM models (`integrate.api.nvidia.com/v1`) |
| `GEMINI_API_KEY` | Optional | Google Gemini fallback |
| `GITHUB_MCP_TOKEN` | Optional | GitHub MCP server (disabled by default) |

## Optional: Local Hybrid Ollama Models (CPU + 4 GB VRAM)

```bash
ollama pull qwen3.5:9b
ollama pull qwen3.5:4b
ollama pull qwen3-vl:2b

ollama create planner-cpu  -f modelfiles/Modelfile.planner-cpu
ollama create executor-gpu -f modelfiles/Modelfile.executor-gpu
ollama create vision-gpu   -f modelfiles/Modelfile.vision-gpu
```

Recommended Ollama environment variables for 32 GB RAM + 4 GB VRAM laptops:
- `OLLAMA_FLASH_ATTENTION=1`
- `OLLAMA_KV_CACHE_TYPE=q8_0`
- `OLLAMA_MAX_LOADED_MODELS=2`
- `OLLAMA_KEEP_ALIVE=15m`

## License

MIT
