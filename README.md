# ORBIT

**Antigravity-grade OpenCode configuration, multi-agent orchestration, and zero-re-prompt `$0` NVIDIA NIM + Local Ollama hybrid engine.**

ORBIT brings the Google Antigravity workflow into [OpenCode](https://opencode.ai): parallel multi-agent delegation, live progress checklists (`todowrite`), automatic `WORKSPACE_STATE.md` grounding, flagship skill-first routing, and seamless failover across `$0` cloud models down to local Ollama (`Qwen 3.5`) when rate-limited or offline.

## Architecture

### Agent Roster (100% NVIDIA NIM Primary)

| Agent | Role | Primary Model (`$0` NVIDIA NIM) | Fallback Chain |
| :--- | :--- | :--- | :--- |
| **`orchestrator`** *(default)* | Parallel multi-agent coordinator | `nvidia/minimaxai/minimax-m3.1-flash` | Nemotron 3 Ultra 550B → Laguna XS 2.1 → Mistral 1T → DeepSeek Free → OpenRouter → HY4 → Gemini → `ollama/planner-cpu` |
| **`plan`** | Read-only architecture & planning | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | MiniMax M3.1 Flash → Laguna XS 2.1 → Mistral 1T → OpenRouter → Beam Free → Gemini → `ollama/planner-cpu` |
| **`auditor`** | Fresh-context critic (`PASS`/`REVISE`) | `nvidia/poolside/laguna-xs-2.1` | Nemotron 3 Ultra 550B → Beam Free → OpenRouter → Gemini → `ollama/planner-cpu` |
| **`explorer`** | Fast read-only codebase recon | `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Flint 40B Free → Gemini → `ollama/executor-gpu` |
| **`vision`** | Multimodal (image/video/audio) | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | Nemotron 3 Nano Omni 30B → MiMo Free → Gemini → `ollama/vision-gpu` |
| **`local-orchestrator`** | 100% offline primary (CPU/RAM) | `ollama/planner-cpu` (`qwen3.5:9b`, 32K ctx) | — |
| **`executor-gpu`** | Fast local code worker (4 GB VRAM) | `ollama/executor-gpu` (`qwen3.5:4b`, 8K ctx) | — |

### Plugin Engine (`plugins/antigravity-engine.ts`)

- **Zero-Re-Prompt Auto-Failover**: Automatically aborts stalled retries, applies split cooldowns (`70s` RPM/TPM, `60m` RPD/402, `2m` network drop), switches to the next healthy `$0` model, and resumes via `session.promptAsync` without user intervention.
- **Auto-Compaction on Cloud → Local**: Runs `session.summarize()` before dropping to local Ollama so context fits cleanly inside 32K/8K local windows.
- **Live Checklist (`todowrite`)**: Registers a flexible `todowrite` custom tool accepting both `steps` and `todos` schemas.
- **Workspace Continuity**: Injects `<workspace>/.agents/WORKSPACE_STATE.md` into system context on Turn-1 and preserves it across compactions.
- **Clean Antigravity Slash Commands (`commands/`)**: `/swarm`, `/goal`, `/grill-me`, `/audit`, `/handoff`, `/learn`, and `/compact` keep the user chat bubble to a single clean line (`[TAG] <args>`) while injecting their full protocols invisibly into the system layer (`experimental.chat.system.transform`); `/compact` also calls `session.summarize()` directly on Desktop, Web, and Mobile.
- **Safety Gates**: Blocks destructive `bash` commands, blocks reading `service.json`/`.env` credentials into chat context, and prevents accidental secret leaks (`ghp_`, `AIza`, `nvapi-`, `sk_user_`) into `SKILL.md` or `references/` files.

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
