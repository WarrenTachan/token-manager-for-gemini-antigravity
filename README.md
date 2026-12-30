<p align="center">
  <img src="assets/hero.svg" alt="Token Manager v1.4.0 — Local-first performance & cost cockpit" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-10b981?style=flat-square&labelColor=0f172a" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/version-v1.4.0-38bdf8?style=flat-square&labelColor=0f172a" alt="Version" />
  <img src="https://img.shields.io/badge/engine-v3.0--fast-22d3ee?style=flat-square&labelColor=0f172a" alt="Engine" />
  <img src="https://img.shields.io/badge/MCP-9_Tools-a78bfa?style=flat-square&labelColor=0f172a" alt="9 MCP Tools" />
  <img src="https://img.shields.io/badge/architecture-local--first-10b981?style=flat-square&labelColor=0f172a" alt="Local-First" />
</p>

<p align="center">
  <strong>Local-first token cockpit &amp; sub-millisecond compressor for AI agents.</strong><br />
  Monitor token burn, trigger <code>&gt;10,000</code> token alerts, and trim redundant prompts, code, and build logs via a floating <strong>Ghost HUD</strong>, <strong>npx CLI</strong>, and dual <strong>Antigravity + Gemini CLI</strong> plugin. No middleware telemetry.
</p>

---

## Reproducible Benchmarks

<p align="center">
  <img src="assets/benchmarks.svg" alt="Token Manager v3.0-fast verified benchmark chart" width="100%" />
</p>

| Workload (Bundled Fixture) | Raw → Compressed | Saved | Engine Speed (`v3.0-fast`) | Preserved Elements |
| :--- | :---: | :---: | :---: | :--- |
| Log &amp; Stacktrace Distiller | `609 → 64 tk` | **-89.5%** | sub-ms CPU | `ERROR`/`WARN` + context |
| Agent Code Distiller (`tm_agent_boost`) | `187 → 60 tk` | **-67.9%** | sub-ms CPU | `import`, `export`, types, signatures |
| Thai Turbo (`engine.test.mjs`) | `220 → 107 tk` | **-51.4%** | `0.10 ms` cold / **`0.012 ms` cached** | Code, paths, URLs |
| Thai+EN Prompt (`text-boost-v2.test.mjs`) | `246 → 129 tk` | **-47.6%** | up to **`64,577 ops/s`** (warm LRU) | Relative paths, identifiers |
| Ultra `@A2A/1` (`engine.test.mjs`) | `175 → 100 tk` | **-42.9%** | sub-ms CPU | Structured task capsule |
| EN A2A Handoff (`text-boost-v2.test.mjs`) | `93 → 54 tk` | **-41.9%** | `0.07 ms` cold / **`0.019 ms` cached** | Relative paths, zero inflation |
| Repo File Tree Compactor | — | **-50.9%** | sub-ms CPU | Strips `node_modules`, `.git`, `dist` |

> **Statistical honesty:** Reductions above are reproduced directly by `npm test` on synthetic fixtures using a local heuristic estimator (`usageSource: "heuristic"`). Exact billing depends on provider tokenizers, system prompts, output tokens, and prompt caching. Optional exact counter injection is available via `src/core/exact-tokenizer.mjs`.

---

## Core Capabilities

- **5-Stage Text Boost (`v3.0-fast`)** — Language-gated Thai/English filler pruning, single-pass unshielding, no-inflation guard, KV prefix-cache alignment, and a 256-entry LRU cache (`0.012 ms` p50 cached).
- **Syntax-Safe Shielding** — Locks fenced code blocks, inline code, URLs, and relative/absolute file paths; linguistic rules never mutate raw source code or logs.
- **Ghost HUD &amp; Cockpit Dashboard** — 1-click switching across `Text Boost`, `Media Boost`, and `Agent Boost`, live gauge, `>10,000` token RED ALERT, and exportable Weekly Savings Card.
- **Exact Tokenizer Adapter** — Inject `tiktoken` or provider `countTokens` cleanly (`usageSource: "exact_tokenizer"`), or use the built-in zero-dep calibrated BPE estimator (`"calibrated_heuristic"`).
- **9-Tool MCP Server + Dual Host Plugin** — Native support for **Google Antigravity** (`plugin.json`, `hooks.json`, `mcp_config.json`) and **Gemini CLI** (`gemini-extension.json`, `GEMINI.md`, `/tokenmanager` slash commands).
- **Local-First Security** — Direct provider routing (`gemini`, `openai`, `claude`, `deepseek`, `qwen`). API keys are read from env/headers and never written to disk (see [`SECURITY.md`](SECURITY.md)).

---

## Quick Start

### 1. Run Cockpit, CLI, or Tests
```bash
git clone https://github.com/WarrenTachan/token-manager-for-gemini-antigravity.git
cd token-manager-for-gemini-antigravity
npm install

# Run full test & benchmark suite (4 suites)
npm test

# CLI (npx-ready)
node bin/token-manager.mjs status
node bin/token-manager.mjs boost --preset turbo "Hello assistant, please inspect src/auth/session.mjs"
node bin/token-manager.mjs count "your text here"

# Start local cockpit dashboard (http://localhost:8080)
npm start
```

### 2. Install as a Plugin
```bash
# Gemini CLI
gemini extensions install https://github.com/WarrenTachan/token-manager-for-gemini-antigravity

# Google Antigravity
# Copy repo root (plugin.json) or .agents/plugins/token-manager/ into ~/.gemini/config/plugins/
```

---

## License

MIT © 2026 WarrenTachan
