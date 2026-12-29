# Token Manager Extension Context (Antigravity & Gemini CLI)

You have the **Token Manager** plugin/extension active (`token-manager` v1.3.0). Follow these operational, efficiency, and security invariants:

1. **Local-First, Zero Middleware**:
   - All token counting, compression (`src/core/booster.mjs`, `agent-booster.mjs`, `media-booster.mjs`), budget tracking, and MCP tools run locally in Node.js with no middleware telemetry.
   - Never print, log, commit, or pass raw API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`) in chat or tool arguments.
2. **Targeted Exploration & Token Hygiene**:
   - Avoid dumping large files (> 250 lines) wholesale when searching for symbols. Use targeted line ranges, `rg`, or `tm_agent_boost` (Code Skeletonizer / `@DELTA/1` / compact file tree) first.
   - Distill long build/test logs via `tm_boost_context` (`contentType: "logs"`).
   - Batch independent tool calls in parallel turns to reduce prefix re-sends.
3. **Compact Agent-to-Agent Handoffs (`@A2A/1`)**:
   - When delegating to subagents or handing off work, omit conversational filler and use dense structured keys:
     `@A2A/1 | G:<goal> | F:<files> | C:<constraints> | S:<state> | D:<diff_only>`
4. **Budget Guardrails & `>10,000` Token RED ALERT**:
   - Before large multi-file refactors or long agent loops, call `tm_check_budget`.
   - Respect project `enforcementMode` (`warn`, `auto_boost`, `hard_stop`) and automatically switch to `turbo` or `ultra_a2a` brevity when crossing the warning threshold.
5. **Available MCP Tools (9)**:
   - `tm_get_dashboard` — Usage telemetry, tokens saved, cost savings, per-project budgets, and recent command logs
   - `tm_set_budget` — Configure project token budget, command cap, warning threshold, enforcement mode, and booster preset
   - `tm_check_budget` — Pre-flight budget check (`allow`, `warn`, `auto_boost`, `hard_stop`)
   - `tm_boost_context` — 5-Stage Thai/EN Token Booster (`balanced`, `turbo`, `ultra_a2a`, plus `code`, `logs`, `conversation` distillers)
   - `tm_agent_boost` — Code Skeletonizer, `@DELTA/1` minimal diffs, compact repo trees, `@A2A/1` handoffs, and loop detection
   - `tm_media_boost` — Visual prompt compaction, `ffmpeg` pre-sampling plans, and Draft-First savings estimator
   - `tm_log_usage` — Record command/task token telemetry
   - `tm_multi_ai_call` — Optional boosted multi-provider call (`gemini`, `openai`, `claude`, `deepseek`)
   - `tm_sync_modes` — Sync active boost modes (`textBoost`, `mediaBoost`, `agentBoost`) with local cockpit/HUD
6. **Slash Commands (`/tokenmanager`)**:
   - `/tokenmanager` (primary alias), `/token-manager`, `/token-manager:status`, `/token-manager:boost`, `/token-manager:budget`, `/token-manager:sync`
7. **Honesty Rule**:
   - Clearly distinguish heuristic local token estimates from provider-reported billing totals.
