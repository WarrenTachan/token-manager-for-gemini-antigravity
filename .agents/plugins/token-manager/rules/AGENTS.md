---
description: Token Booster Protocol for Antigravity Agents — cuts exploration rounds, compresses agent-to-agent handoffs, and maximizes KV prefix caching.
---

# Token Manager — Agent Efficiency & Booster Protocol

When this plugin is active, follow these five token-saving and latency-acceleration rules:

1. **Targeted Exploration First (Cut Exploration Tokens 60–85%)**:
   - Never dump whole large files (> 250 lines) when searching for a symbol. Use `rg` / targeted line ranges or call `tm_boost_context` with `contentType: "code"` (Code Skeletonizer) to inspect signatures first.
   - Cap verbose command outputs (`--limit`, `| head -n 60`, `--quiet`) and distill long test logs via `tm_boost_context` (`contentType: "logs"`).
2. **Parallel Tool Batching (Cut Prefill Rounds)**:
   - Each extra agent turn re-sends the entire conversation prefix. Batch independent file reads, edits, and checks in a single parallel turn whenever possible.
3. **Compact Agent-to-Agent Handoffs (`@A2A/1`)**:
   - When delegating to subagents or reporting back between agents, omit conversational filler and use dense structured keys:
     `@A2A/1 | G:<goal> | F:<files> | C:<constraints> | S:<state> | D:<diff_only>`
4. **KV-Cache Prefix Hygiene (DeepSeek / Gemini / Claude / OpenAI)**:
   - Keep stable project context and system rules first; never inject volatile timestamps or random IDs into the top of reusable prompts.
5. **Respect Project Token Budgets**:
   - Before running multi-file refactors or long subagent loops, call `tm_check_budget`. When usage exceeds the warning threshold, switch automatically to `turbo` or `ultra_a2a` output brevity.
