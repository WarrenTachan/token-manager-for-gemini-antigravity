# ⚡ Token Manager — Open-Source AI Token Cockpit & Antigravity Plugin

[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Local-First](https://img.shields.io/badge/Privacy-100%25_Local--First-06b6d4.svg)](SECURITY.md)
[![MCP Tools](https://img.shields.io/badge/MCP_Server-8_Tools-6366f1.svg)](.agents/plugins/token-manager/mcp/server.mjs)
[![Providers](https://img.shields.io/badge/AI_Providers-Gemini_%7C_ChatGPT_%7C_Claude_%7C_DeepSeek-f59e0b.svg)](#supported-ai-providers)

> **The 1-Click Performance & Cost Cockpit for AI Agents.**  
> Cut Text, Code & Media AI spend by up to **70%** with real-time `>10,000` Token Red Alerts, a floating transparent **Ghost HUD**, and a native **Antigravity Plugin + 8-Tool MCP Server**. **100% Local-First. Zero Telemetry. Zero Quality Loss.**

---

## 🔒 Zero-Knowledge Trust Guarantee

Developers never have to trust a black box with their codebase or API keys:
- **100% Local Execution** — Every booster engine (`src/core/`), hook, and MCP tool runs locally in Node.js on your machine.
- **Zero Data Collection** — Your prompts, source files, and API keys **never** leave your machine (see [`SECURITY.md`](SECURITY.md)).
- **Protected Code Shield** — Fenced code blocks, inline code, URLs, and file paths are locked before compression so technical identifiers are never altered.
- **Fail-Open Hooks** — Lifecycle hooks never crash or lock up your IDE/agent workflow.

---

## ✨ What's Inside (Free Forever Open-Core)

1. **Phone-Cleaner Style Mini Console + Transparent Ghost HUD**:
   - Clean 3-button cockpit: **`Text Boost`**, **`Media Boost`**, and **`Agent Boost`**
   - Live animated car-speedometer gauge + always-on **Active Agents** & **Running Tokens** counters
   - Automatic **`>10,000` Token RED ALERT** visual trigger + 1-click cooldown
   - Translucent floating **Ghost HUD** overlay + **Shareable Weekly Savings Card (PNG)**
2. **Real Agent Boost Engine (`src/core/agent-booster.mjs`)**:
   - **Code Distiller**: strips comments/debug logs and collapses verbose bodies into clean signatures while keeping imports, exports, and types
   - **Minimal Unified Delta (`@DELTA/1`)**: sends ±2-line changed hunks instead of full files
   - **Repo File Tree Compactor**: filters `node_modules`, `.git`, `dist`, and lockfiles
   - **Runaway Agent Loop Circuit Breaker**: automatically blocks identical tool loops (`>= 3` repeats)
3. **5-Stage DeepSeek-Inspired Text Booster (`src/core/booster.mjs`)**:
   - Protected Span Shielding → Thai/EN Semantic Filler Pruner → Telegraphic / `@A2A/1` Compaction → Code/Log/Conversation Distillers → **KV Prefix-Cache Aligner** + Smart Model Router
4. **Media Agent Booster (`src/core/media-booster.mjs`)**:
   - Structured visual prompt compiler, `ffmpeg` 480p 2fps pre-sampler command generator, Draft-First savings estimator, and Max-2 auto-retry cap
5. **Native Antigravity Plugin + 8-Tool MCP Server (`.agents/plugins/token-manager/`)**:
   - `hooks.json` (`SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `Stop`)
   - `mcp/server.mjs` (`tm_get_dashboard`, `tm_set_budget`, `tm_check_budget`, `tm_boost_context`, `tm_agent_boost`, `tm_media_boost`, `tm_log_usage`, `tm_multi_ai_call`)

---

## 📊 Reproducible Benchmarks

Verify every single number on your own machine in 1 second with `npm run benchmark`:

| Workload | Engine | Measured Reduction | Preserved Guarantees |
| :--- | :--- | :---: | :--- |
| Verbose Prompts (EN / TH) | 5-Stage Text Boost (`turbo`) | **-51.4%** | Code blocks, paths, URLs, flags |
| Agent Source Exploration | Agent Code Distiller (`tm_agent_boost`) | **-67.9%** | `import`, `export`, types, signatures |
| Multi-Agent File Edits | Minimal Unified Delta (`@DELTA/1`) | **-53.5%** | Exact changed lines + ±2 context |
| Crash / Build Logs | Log & Stacktrace Distiller | **-89.5%** | Every `ERROR`/`WARN` + context |
| Repo Directory Discovery | Compact File Tree | **-50.9%** | Strips `node_modules`, `.git`, `dist` |
| Image / Video AI Agents | Media Boost (480p 2fps + Draft-First) | **-72% to -98%** | Max-2 retry cap + Asset URI cache |

---

## 🚀 Quick Start (60 Seconds)

### 1. Run the Local Mini Console, Dashboard & Multi-AI Proxy
```bash
git clone https://github.com/WarrenTachan/token-manager-plugin.git
cd token-manager-plugin
npm install
npm start
# Open http://localhost:8080
```

### 2. Verify Benchmarks & MCP Server Locally
```bash
npm run benchmark
```

### 3. Install as an Antigravity Plugin
Copy `.agents/plugins/token-manager/` into your workspace `.agents/plugins/` folder (or `~/.gemini/config/plugins/`). Antigravity automatically discovers `plugin.json`, `hooks.json`, `mcp_config.json`, `rules/AGENTS.md`, and `skills/token-boost/SKILL.md`.

### 4. Use as an OpenAI-Compatible Multi-AI Proxy
Point any SDK (`OPENAI_BASE_URL=http://localhost:8080/v1`) and pass:
- `model`: `"gemini/gemini-2.5-flash"`, `"deepseek/deepseek-chat"`, `"claude/claude-3-7-sonnet-latest"`, or `"openai/gpt-4o"`
- Optional header: `X-TM-Booster: turbo` (or `ultra_a2a`)
- Optional header: `x-provider-api-key: <YOUR_KEY>` (never stored)

---

## Supported AI Providers

- **Google Gemini** (`gemini-2.5-pro`, `gemini-2.5-flash`)
- **OpenAI ChatGPT** (`gpt-4o`, `gpt-4o-mini`)
- **Anthropic Claude** (`claude-3-7-sonnet-latest`, `claude-3-5-haiku-latest` with `cache_control: ephemeral`)
- **DeepSeek** (`deepseek-chat`, `deepseek-reasoner` with KV Prefix-Cache alignment)

---

## License

MIT © 2026 WarrenTachan — Free Forever for local developers.
