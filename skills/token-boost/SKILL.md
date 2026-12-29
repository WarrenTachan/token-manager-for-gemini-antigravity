---
name: token-boost
description: Use Token Manager to inspect per-project and per-command token consumption, enforce project token budgets, compress prompts/code/logs/A2A handoffs with the 5-Stage DeepSeek-inspired Token Booster, and route requests across Gemini, ChatGPT, Claude, and DeepSeek.
---

# Token Manager Skill (`token-boost`)

## Capabilities
1. **Usage Telemetry (`tm_get_dashboard`)**: Inspect token consumption per command, per project, and per AI provider, along with cumulative Booster token savings and cost reductions.
2. **Budget Guardrails (`tm_set_budget` / `tm_check_budget`)**: Configure hard token limits, per-command caps, soft warning thresholds (default 80%), and `auto_boost` escalation.
3. **5-Stage Token Booster (`tm_boost_context`)**:
   - `balanced`: Thai/English filler pruning with protected code/path spans (15–35% saved).
   - `turbo`: Telegraphic spec compaction + KV prefix-cache alignment (35–55% saved).
   - `ultra_a2a`: Symbolic `@A2A/1` protocol for ultra-dense agent-to-agent communication (50–70% saved).
   - Auto-distillers: `code` (Code Skeletonizer), `logs` (Log/Stacktrace Deduplicator), `conversation` (Sliding-Window Memory Folding).
4. **Agent Boost (`tm_agent_boost`)**: Code distillation, minimal `@DELTA/1` diffs, compact file trees, `@A2A/1` handoffs, and runaway loop detection.
5. **Media Boost (`tm_media_boost`)**: Visual prompt compaction, `ffmpeg` pre-sampling commands, and Draft-First savings estimation.
6. **Multi-AI Gateway (`tm_multi_ai_call`)**: Send boosted, budget-checked prompts to `gemini`, `openai`, `claude`, or `deepseek`.
7. **Mode Sync (`tm_sync_modes`)**: Toggle/sync `textBoost`, `mediaBoost`, and `agentBoost` modes.

## Recommended Workflow
1. Call `tm_check_budget` at the start of large tasks.
2. Compress verbose logs, multi-turn histories, or codebase slices with `tm_boost_context` or `tm_agent_boost` before passing them to downstream models or subagents.
3. Review savings and adjust limits with `tm_get_dashboard` and `tm_set_budget`.
