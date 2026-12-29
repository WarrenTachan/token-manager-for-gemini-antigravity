---
name: tokenmanager
description: >-
  Invoke with /tokenmanager to manage tokens for Antigravity and Gemini CLI:
  inspect per-project usage dashboards and cost savings, enforce token budgets
  and hard-stop guardrails, compress Thai/English prompts, code, logs, and
  @A2A/1 handoffs with the 5-Stage Token Booster, distill source files/trees
  with Agent Boost, optimize media specs, and sync Ghost HUD boost modes.
---

# Token Manager (`/tokenmanager`)

Primary slash command alias for `token-manager` (Token Manager for Gemini@antigravity).

## Command Dispatch

1. **`/tokenmanager` or `/tokenmanager status`**:
   - Call `tm_get_dashboard` (optionally filtered by `projectSlug`).
   - Report active project utilization, total tokens used, cumulative Boost tokens saved, estimated cost savings, and recent command logs.
2. **`/tokenmanager boost <text|code|logs>`**:
   - Call `tm_boost_context` with `preset: "turbo"` (or `"balanced"` / `"ultra_a2a"`) and `contentType: "auto"`.
   - Use `tm_agent_boost` for code skeletonizing, `@DELTA/1` minimal diffs, or directory tree compaction.
   - Use `tm_media_boost` for image/video prompt compaction and `ffmpeg` pre-sampling commands.
   - Return compressed output, before/after token estimates, and `%` saved. Never overwrite original files with lossy previews.
3. **`/tokenmanager budget [projectSlug] [limit]`**:
   - Use `tm_check_budget` to inspect or `tm_set_budget` to update limits, warning thresholds, enforcement mode (`warn` | `auto_boost` | `hard_stop`), and booster preset.
4. **`/tokenmanager sync`**:
   - Call `tm_sync_modes` to inspect or update active boost modes (`textBoost`, `mediaBoost`, `agentBoost`).

## Guardrails

- Local-first with zero middleware telemetry.
- Never print, log, or pass raw provider API keys in chat or tool arguments.
- Always label local heuristic token counts as estimates rather than provider-billed totals.
