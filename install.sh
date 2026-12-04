#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="${HOME}/.config/opencode"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

mkdir -p "${TARGET_DIR}/plugins" "${TARGET_DIR}/modelfiles" "${TARGET_DIR}/commands"

if [ -f "${TARGET_DIR}/opencode.json" ]; then
  STAMP="$(date +%Y%m%d-%H%M%S)"
  cp "${TARGET_DIR}/opencode.json" "${TARGET_DIR}/opencode.json.bak.${STAMP}"
  echo "[ORBIT] Backed up existing opencode.json -> opencode.json.bak.${STAMP}"
fi

cp "${SCRIPT_DIR}/opencode.json" "${TARGET_DIR}/opencode.json"
cp "${SCRIPT_DIR}/AGENTS.md" "${TARGET_DIR}/AGENTS.md"
cp "${SCRIPT_DIR}/package.json" "${TARGET_DIR}/package.json"
cp "${SCRIPT_DIR}/plugins/antigravity-engine.ts" "${TARGET_DIR}/plugins/antigravity-engine.ts"
cp "${SCRIPT_DIR}/modelfiles/"* "${TARGET_DIR}/modelfiles/"
cp "${SCRIPT_DIR}/commands/"* "${TARGET_DIR}/commands/"

if command -v npm >/dev/null 2>&1; then
  (cd "${TARGET_DIR}" && npm install --no-audit --no-fund)
fi

if [[ "${1:-}" == "--link-skills" ]]; then
  AGY_SKILLS="${HOME}/.gemini/config/skills"
  OC_SKILLS="${TARGET_DIR}/skills"
  if [ -d "${AGY_SKILLS}" ] && [ ! -e "${OC_SKILLS}" ]; then
    ln -s "${AGY_SKILLS}" "${OC_SKILLS}"
    echo "[ORBIT] Linked Antigravity skills -> ${OC_SKILLS}"
  fi
fi

echo "[ORBIT] Installed cleanly to ${TARGET_DIR}"
if [ -z "${NVIDIA_API_KEY:-}" ]; then
  echo '[ORBIT] Next step: export NVIDIA_API_KEY="your_nvidia_nim_key" and restart OpenCode.'
fi
