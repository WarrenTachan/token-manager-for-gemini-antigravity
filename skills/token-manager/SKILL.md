---
name: token-manager
description: >-
  Manage tokens for Antigravity and Gemini CLI (/token-manager): inspect
  per-project usage dashboards and cost savings, enforce token budgets and
  hard-stop guardrails, compress Thai/English prompts, code, logs, and @A2A/1
  handoffs with the 5-Stage Token Booster, distill source files/trees with
  Agent Boost, optimize media specs, and sync Ghost HUD boost modes.
---

# Token Manager (`/token-manager`)

Local-first token management and optimization plugin for **Google Antigravity** and **Gemini CLI**, pulled from `WarrenTachan/token-manager-plugin`.

## Command Dispatch

1. **`/token-manager` or `/token-manager:status`**:
   - Call `tm_get_dashboard` (optionally filtered by `projectSlug`).
   - Report active project utilization, total tokens used, cumulative Boost tokens saved, estimated cost savings, and recent command logs.
2. **`/token-manager:boost <text|code|logs>`**:
   - Call `tm_boost_context` with `preset: "turbo"` (or `"balanced"` / `"ultra_a2a"`) and `contentType: "auto"`.
   - For source code skeletons, minimal `@DELTA/1` diffs, or directory tree compaction, call `tm_agent_boost`.
   - For image/video prompt compaction and `ffmpeg` pre-sampling commands, call `tm_media_boost`.
   - Return compressed output, before/after token estimates, and `%` saved. Never overwrite original files with lossy previews.
3. **`/token-manager:budget [projectSlug] [limit]`**:
   - If inspecting only, call `tm_check_budget`.
   - If updating, call `tm_set_budget` (`tokenBudget`, `commandLimit`, `warnThresholdPct`, `enforcementMode`: `warn` | `auto_boost` | `hard_stop`, `boosterPreset`: `off` | `balanced` | `turbo` | `ultra_a2a`).
4. **`/token-manager:sync`**:
   - Call `tm_sync_modes` to inspect or update active boost modes (`textBoost`, `mediaBoost`, `agentBoost`).

## Guardrails

- Runs locally with zero middleware telemetry.
- Never print, log, or pass raw provider API keys in chat or tool args.
- Always label local heuristic token counts as estimates rather than provider-billed totals.
