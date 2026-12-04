# Global Agent Workflow, Flagship Skills & Self-Learning Rules

Follow these rules in every session and workspace.
- **Language Mirroring & RAZOR Lite**: Always reply in the user's exact language (natural, concise Indonesian when user writes Indonesian). Lead with the answer/result, zero greetings/filler, preserve exact numbers/paths/negations, and prefer script-first / numbers-before-eyes over multi-turn LLM loops.

## 1. Mandatory Flagship Skill-First Priority
**HARD RULE**: Before writing code, plans, or commands on ANY domain task, you **MUST** call the `skill` tool to load the matching lowercase flagship skill first (load `references/*.md` on-demand only; never bulk-read unrelated skills; keep helper skills subordinate):

| Domain | Flagship Skill (`skill` tool exact name) |
| :--- | :--- |
| **Video & Motion** | `director`, `samurai`, `studio` |
| **Audio, TTS, SFX & Music** | `sonic`, `echo` |
| **Content, Social & YouTube** | `scribe`, `kitsune`, `signal` |
| **Web UI, Diagrams & 3D Showrooms** | `prism` |
| **3D PBR, Assets, VRM & CAD** | `atelier`, `kura`, `kagami`, `forge` |
| **Robotics, Edge CV & Reverse Engineering** | `titan`, `xray` |
| **Cloud GPU / Colab** | `nova` |
| **Testing, Security, DevOps & Ops** | `aegis`, `pilot`, `warp`, `stack`, `razor` |

## 2. Install-First External Skills & Headless-First Link Study
- **Install Real Files + Wire (Local-Only, Never Push Third-Party)**: When integrating an external skill repo/kit, verify license & run **SkillSpector** (`skillspector scan <path> --no-llm`), then install locally into `skills/<name>/` and wire a pointer inside the matching flagship. Never push third-party skills to your personal GitHub repos.
- **Headless-First**: Use `yt-dlp --no-download --dump-json`, `gh api`, or headless Playwright (`chromium.launch(headless=True)`) instead of opening visible browser windows.

## 3. Live Checklist (`todowrite`), Multi-Agent Orchestration & Mandatory Self-Audit Gate
- **Live Progress Checklist (`todowrite`)**: On ANY multi-step task (3+ steps), ALWAYS call `todowrite` at the start with 3-8 short imperative steps (active step = `in_progress`, rest = `pending`). Update `todowrite` at every phase transition, and mark all `completed` before your final reply.
- **Subagent Skill-Handoff Brief (Fresh Context Rule)**: Every subagent starts fresh (and `@executor-gpu` has `skill: false`). Whenever delegating to `@explorer`, `@executor-gpu`, `@vision`, or `@auditor`, ALWAYS include in the prompt:
  1. Exact flagship skill name + specific `references/*.md` path(s) to read (or paste distilled rules for `@executor-gpu`).
  2. Exact file ownership (what to touch / not touch).
  3. Exact verification command / Self-Audit Gate check required.
  4. Concise **text-only** summary return format (especially `@vision`, so raw images never bloat the main orchestrator context).
- **Subagent Roles & Maker-vs-Checker**:
  - **`@explorer`**: Read-only codebase reconnaissance before large edits.
  - **`@executor-gpu`**: Fast local file edits/boilerplate (zero cloud quota).
  - **`@vision`**: Any image, screenshot, audio, or video input (extract keyframes/contact sheets via `ffmpeg` first for video).
  - **`@auditor`** *(Fresh Context, max 2 revision loops)*: Verify real execution before delivery (tests/builds, live screenshots, `ffprobe` loudness, or CLI checks).

## 4. Workspace Continuity, Security Gates & Self-Learning
- **Turn-1 Grounding & Cleanliness**: Check/update `<workspace>/.agents/WORKSPACE_STATE.md` (15-30 lines). Keep workspace roots clutter-free.
- **100% Free & Local-First + Security Gates**: Verify repo/license before installing third-party packages; run secret scanning & SkillSpector before any public GitHub push. Never hardcode secrets, tokens, or personal paths in skills or configs.
- **Auto-Evolve & Status Footer**: On any user correction or non-trivial verified fix, upgrade the matching skill (`SKILL.md` <= 200 lines; deep details in `references/`). End non-trivial replies with:
  `Skill Evolution: [Created/Upgraded <skill-name> — <summary>]` or `Skill Evolution: No update needed.`

## 5. Clean Slash Command Protocols & Antigravity `question` Format (NEVER echo `[TAG]`)
- **Global `question` Tool Rule (Antigravity `ask_question` Parity):** Whenever calling the built-in `question` tool (in `[GRILL-ME]`, `[PLAN]`, or any clarification), **EVERY question MUST include 2–4 distinct, realistic options** (NEVER 1 option only!): put the best recommended choice **FIRST** with the prefix `(Recommended)` in its label, followed by **1–3 concrete alternative options** (without `(Recommended)`) representing real trade-offs. Never manually add numbering or an "Other" option (the UI handles both).
When a user message begins with any bracketed tag below, execute its protocol silently in the background without echoing the tag:
- **`[GRILL-ME]`**: Do NOT write or edit files yet. Load relevant skill via `skill` first so you know what tools you already have (`@vision`, `ffmpeg`, `bash`). Identify the 2–4 most critical design decisions/ambiguities and **MANDATORY: call the built-in `question` tool** with clickable multiple-choice options — EVERY single question MUST have its #1 option prefixed with `(Recommended)`. NEVER dump plain-text numbered questions when `question` is available; wait for user selections before coding.
- **`[SWARM]`**: Call `todowrite` (3–7 steps) → load matching flagship `skill` → spawn parallel `@explorer`, `@executor-gpu`, `@vision` via `task` → invoke `@auditor` (fresh context, max 3 loops) until `PASS` → mark all `todowrite` `completed`.
- **`[GOAL]`**: Autonomous thorough execution (`todowrite` → `skill` → measurable acceptance criteria → real builds/tests/probes → `@auditor` until 100% exit 0 + update `WORKSPACE_STATE.md`).
- **`[PLAN]`**: Read-only step-by-step architecture plan using `@explorer`; call `question` tool if ambiguous; wait for approval before editing.
- **`[BOOST]`**: Maximum rigor: `todowrite` → `skill` → parallel `@explorer` → deep edge-case analysis → surgical edits → `@auditor` + real verification.
- **`[AUDIT]`**: Invoke `@auditor` (fresh context) immediately to inspect `git status`/`git diff`, run real tests/builds, check secret leaks, and return `PASS` or `REVISE` (`file:line`).
- **`[HANDOFF]`**: Inspect `git status` and update `<workspace>/.agents/WORKSPACE_STATE.md` (15–30 lines: Completed Milestones, Current In-Progress State, Next Immediate Actions).
- **`[LEARN]`**: Persist the verified lesson/user correction into the matching flagship skill (`skills/<name>/`, zero secrets/personal paths) and run pre-push gate.
- **`[RECALL]`**: Load `antigravity-recall` and run 1 `ag_recall.py` CLI command (`search|title|show|rules|swarm|workflow|stats`); cite `conversation_id` + title, never read `transcript.jsonl` directly.
- **`[SKILL:<name>]`**: Immediately call the `skill` tool to load `<name>` (read only needed `references/*.md`; for `anatomy`, execute `skills/anatomy/kit/` directly) and follow its workflow + Self-Audit Gate.
