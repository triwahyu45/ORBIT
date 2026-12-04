# ORBIT Installer for Windows (PowerShell)
param(
    [switch]$WithOllama,
    [switch]$LinkAntigravitySkills
)

$ErrorActionPreference = "Stop"
$TargetDir = Join-Path $env:USERPROFILE ".config\opencode"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "plugins") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "modelfiles") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "commands") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "orbit-swarm\public") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "orbit-memory") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "orbit-web") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TargetDir "references") | Out-Null

# Backup existing config if present
$ExistingConfig = Join-Path $TargetDir "opencode.json"
if (Test-Path $ExistingConfig) {
    $Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    Copy-Item $ExistingConfig (Join-Path $TargetDir "opencode.json.bak.$Stamp")
    Write-Host "[ORBIT] Backed up existing opencode.json -> opencode.json.bak.$Stamp"
}

$EscTarget = $TargetDir.Replace('\', '/')
(Get-Content (Join-Path $ScriptDir "opencode.json") -Raw).Replace("__ORBIT_DIR__", $EscTarget) | Set-Content (Join-Path $TargetDir "opencode.json") -Encoding UTF8
Copy-Item (Join-Path $ScriptDir "AGENTS.md") $TargetDir -Force
Copy-Item (Join-Path $ScriptDir "package.json") $TargetDir -Force
Copy-Item (Join-Path $ScriptDir "plugins\antigravity-engine.ts") (Join-Path $TargetDir "plugins\antigravity-engine.ts") -Force
Copy-Item (Join-Path $ScriptDir "modelfiles\*") (Join-Path $TargetDir "modelfiles") -Force
Copy-Item (Join-Path $ScriptDir "commands\*") (Join-Path $TargetDir "commands") -Force
Copy-Item (Join-Path $ScriptDir "orbit-swarm\*") (Join-Path $TargetDir "orbit-swarm") -Recurse -Force
Copy-Item (Join-Path $ScriptDir "orbit-memory\*") (Join-Path $TargetDir "orbit-memory") -Recurse -Force
Copy-Item (Join-Path $ScriptDir "orbit-web\*") (Join-Path $TargetDir "orbit-web") -Recurse -Force
Copy-Item (Join-Path $ScriptDir "references\*") (Join-Path $TargetDir "references") -Recurse -Force

if (Get-Command npm -ErrorAction SilentlyContinue) {
    Push-Location $TargetDir
    npm install --no-audit --no-fund
    Pop-Location
}

if ($LinkAntigravitySkills) {
    $AgySkills = Join-Path $env:USERPROFILE ".gemini\config\skills"
    $OcSkills = Join-Path $TargetDir "skills"
    if ((Test-Path $AgySkills) -and -not (Test-Path $OcSkills)) {
        New-Item -ItemType Junction -Path $OcSkills -Target $AgySkills | Out-Null
        Write-Host "[ORBIT] Linked Antigravity skills junction -> $OcSkills"
    }
}

if ($WithOllama) {
    if (Get-Command ollama -ErrorAction SilentlyContinue) {
        ollama pull qwen3.5:9b
        ollama pull qwen3.5:4b
        ollama pull qwen3-vl:2b
        ollama create planner-cpu  -f (Join-Path $TargetDir "modelfiles\Modelfile.planner-cpu")
        ollama create executor-gpu -f (Join-Path $TargetDir "modelfiles\Modelfile.executor-gpu")
        ollama create vision-gpu   -f (Join-Path $TargetDir "modelfiles\Modelfile.vision-gpu")
        Write-Host "[ORBIT] Built local Ollama hybrid models."
    } else {
        Write-Warning "[ORBIT] Ollama not found on PATH; skipping local model build."
    }
}

Write-Host "[ORBIT] Installed cleanly to $TargetDir"
if (-not $env:NVIDIA_API_KEY) {
    Write-Host '[ORBIT] Next step: setx NVIDIA_API_KEY "your_nvidia_nim_key" and restart OpenCode.'
}
