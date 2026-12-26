# ⚡ Token Manager — Local-First Token Cockpit & Antigravity Plugin

[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Local-First](https://img.shields.io/badge/Architecture-Local--First-06b6d4.svg)](SECURITY.md)
[![MCP Tools](https://img.shields.io/badge/MCP_Server-8_Tools-6366f1.svg)](.agents/plugins/token-manager/mcp/server.mjs)
[![Providers](https://img.shields.io/badge/AI_Providers-Gemini_%7C_ChatGPT_%7C_Claude_%7C_DeepSeek-f59e0b.svg)](#supported-ai-providers)

> **A local-first token cockpit & optimization plugin for AI agents.**
>
> Monitor token usage, trigger `>10,000` token alerts, and trim redundant prompts, code context, and build logs via a floating **Ghost HUD** and an **Antigravity Plugin + 8-Tool MCP Server**. **Runs locally. No middleware telemetry. Designed to preserve code structure and identifiers.**

---

## 🔒 Local-First & No Middleware Telemetry

Token Manager runs directly on your machine so you can inspect every line of code before connecting any provider:

- **Local Execution**: The compression engines (`src/core/`), Antigravity lifecycle hooks, and stdio MCP server run locally in Node.js with no Token Manager cloud middleware.
- **Direct Provider Routing**: When you use the optional Multi-AI Proxy or `tm_multi_ai_call`, requests go directly from your machine to your chosen AI provider (Gemini, OpenAI, Anthropic, or DeepSeek). API keys are read from your environment or per-request headers and are not stored on disk (see [`SECURITY.md`](SECURITY.md)).
- **Structure-Preserving Compression**: Fenced code blocks, inline code, URLs, and file paths are locked before compression to help avoid altering technical identifiers.
- **Fail-Open Hook Design**: Lifecycle hooks catch runtime errors and fail open to avoid blocking your editor or agent workflow.

---

## ✨ What's Inside (Open-Source · MIT)

1. **1-Click Boost Mode Cockpit + Transparent Ghost HUD**:
   - Quick switching between **`Text Boost`**, **`Media Boost`**, and **`Agent Boost`**
   - Live animated gauge + continuous **Active Agents** and **Running Tokens** counters
   - Automatic **`>10,000` Token RED ALERT** indicator + quick code-distill cooldown
   - Translucent floating **Ghost HUD** overlay + exportable **Weekly Savings Card (PNG)**
2. **Agent Boost Engine (`src/core/agent-booster.mjs`)**:
   - **Code Distiller**: removes comments/debug logs and collapses long function bodies into compact signatures while preserving `import`, `export`, types, and interfaces
   - **Minimal Unified Delta (`@DELTA/1`)**: emits changed hunks with ±2 context lines instead of resending full files
   - **Repo File Tree Compactor**: filters `node_modules`, `.git`, `dist`, and lockfiles
   - **Runaway Agent Loop Circuit Breaker**: flags or blocks identical repeated tool calls (`>= 3` repeats in a rolling window)
3. **5-Stage Text Booster (`src/core/booster.mjs`) — with KV Prefix-Cache Alignment**:
   - Protected Span Shielding → English/Thai Filler Pruner → Telegraphic / `@A2A/1` Compaction → Code/Log/Conversation Distillers → **KV Prefix-Cache Alignment** (moves volatile metadata like timestamps out of static prefixes to improve provider cache hit rates) + Smart Model Router hints
4. **Media Booster & Estimator (`src/core/media-booster.mjs`)**:
   - Compiles concise visual prompt specs, generates `ffmpeg` pre-sampling commands (`480p @ 2fps` for video / `1024px WebP` for images), and provides a Draft-First & Max-2 retry savings estimator
5. **Native Antigravity Plugin + 8-Tool MCP Server (`.agents/plugins/token-manager/`)**:
   - `hooks.json` (`SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `Stop`)
   - `mcp/server.mjs` (`tm_get_dashboard`, `tm_set_budget`, `tm_check_budget`, `tm_boost_context`, `tm_agent_boost`, `tm_media_boost`, `tm_log_usage`, `tm_multi_ai_call`)

---

## 📊 Reproducible Benchmarks (`npm run benchmark`)

### 1. Measured Input Payload Reductions (Bundled Synthetic Fixtures)

Run `npm run benchmark` locally to reproduce these measurements on the test fixtures in [`tests/engine.test.mjs`](tests/engine.test.mjs):

| Workload (Synthetic Fixture) | Engine | Input Token Reduction | Preserved Elements |
| :--- | :--- | :---: | :--- |
| Verbose Prompts (EN / TH) | 5-Stage Text Boost (`turbo`) | **-51.4%** | Fenced code blocks, inline code, paths, URLs |
| Agent Source Exploration | Agent Code Distiller (`tm_agent_boost`) | **-67.9%** | `import`, `export`, types, function signatures |
| Multi-Agent File Edits | Minimal Unified Delta (`@DELTA/1`) | **-53.5%** | Exact changed lines + ±2 context lines |
| Crash / Build Logs | Log & Stacktrace Distiller | **-89.5%** | All `ERROR`/`WARN` lines + surrounding context |
| Repo Directory Discovery | Compact File Tree | **-50.9%** | Source paths (strips `node_modules`, `.git`, `dist`) |

> **Benchmark Note:** These numbers measure **input payload token reduction** on synthetic fixtures bundled in `tests/engine.test.mjs`. Real-world savings vary depending on payload density, language, and structure, and total monthly API spend also depends on system prompts, tool schemas, output tokens, and provider caching behavior.

### 2. Media Pipeline Estimator (`src/core/media-booster.mjs`)

- **Image / Video Agents (`tm_media_boost`)**: Uses a **heuristic estimator** (not live video/image provider billing) comparing repeated unguarded `1080p` multi-retry runs against a `480p @ 2fps` pre-sampled Draft-First workflow with a Max-2 retry cap. It also outputs concrete `ffmpeg` pre-processing commands you can run locally before passing media to multimodal models.

---

## 🚀 Quick Start

### 1. Run the Local Cockpit, Dashboard & Multi-AI Proxy
```bash
git clone https://github.com/WarrenTachan/token-manager-plugin.git
cd token-manager-plugin
npm install
npm start
# Open http://localhost:8080
```

### 2. Run the Local Test & Benchmark Suite
```bash
npm run benchmark
```

### 3. Install as an Antigravity Plugin
Copy `.agents/plugins/token-manager/` into your workspace `.agents/plugins/` folder (or `~/.gemini/config/plugins/`). Antigravity discovers `plugin.json`, `hooks.json`, `mcp_config.json`, `rules/AGENTS.md`, and `skills/token-boost/SKILL.md`.

### 4. Use as an OpenAI-Compatible Multi-AI Proxy (Optional)
Point any OpenAI-compatible SDK to `OPENAI_BASE_URL=http://localhost:8080/v1` and pass:
- `model`: `"gemini/gemini-2.5-flash"`, `"deepseek/deepseek-chat"`, `"claude/claude-3-7-sonnet-latest"`, or `"openai/gpt-4o"`
- Optional header: `X-TM-Booster: turbo` (or `ultra_a2a`)
- Optional header: `x-provider-api-key: <YOUR_KEY>` (forwarded directly to the selected provider; not saved to disk)

---

## Supported AI Providers

- **Google Gemini** (`gemini-2.5-pro`, `gemini-2.5-flash`)
- **OpenAI ChatGPT** (`gpt-4o`, `gpt-4o-mini`)
- **Anthropic Claude** (`claude-3-7-sonnet-latest`, `claude-3-5-haiku-latest` with `cache_control: ephemeral`)
- **DeepSeek** (`deepseek-chat`, `deepseek-reasoner` with KV Prefix-Cache alignment)

---

## License

MIT © 2026 WarrenTachan
