#!/usr/bin/env node
/**
 * Antigravity PreToolUse Hook — Real Agent Boost Code Distiller & >10,000 Token Red Alert Guard
 *
 * When Agent Boost is active:
 *  1. Detects runaway identical tool loops (>= 3 repeated calls) and blocks/warns.
 *  2. Auto-bounds oversized `view_file` reads (> 30KB) to save raw code tokens.
 *  3. Tracks live running tokens & active agent count; flags RED ALERT above 10,000 tokens.
 *  4. Enforces hard_stop project token limits.
 */
import fs from 'node:fs';
import { loadLocalState, saveLocalState, ensureProject, slugifyProject } from '../../../../src/core/local-store.mjs';
import { estimateTokens } from '../../../../src/core/tokenizer.mjs';
import { syncAgent } from './_sync.mjs';
import { evaluateAgentTelemetry, RED_ALERT_TOKEN_THRESHOLD } from '../../../../src/core/agent-booster.mjs';

function readStdin() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

const payload = readStdin();
const wsPath = payload.workspacePaths?.[0] || payload.cwd || 'default-workspace';
const slug = slugifyProject(wsPath);
const state = loadLocalState();
const project = ensureProject(state, slug, { name: slug });

const toolName = payload.toolCall?.name || '';
const args = payload.toolCall?.args || {};

// Update live session telemetry (active agents + running tokens + tool fingerprints)
state.liveSession = state.liveSession || {
  activeAgents: 1,
  liveTokens: 0,
  agentBoostEnabled: true,
  redAlertThreshold: RED_ALERT_TOKEN_THRESHOLD,
  recentToolFingerprints: [],
  codeTokensSaved: 0,
};

const fingerprint = `${toolName}:${JSON.stringify(args).slice(0, 120)}`;
state.liveSession.recentToolFingerprints = [
  ...(state.liveSession.recentToolFingerprints || []).slice(-11),
  fingerprint,
];

if (toolName === 'invoke_subagent') {
  const count = Array.isArray(args.Subagents) ? args.Subagents.length : 1;
  state.liveSession.activeAgents = Math.min(20, (state.liveSession.activeAgents || 1) + count);
}

const callTokens = estimateTokens(JSON.stringify(args), project.defaultProvider, project.defaultModel);
state.liveSession.liveTokens = (state.liveSession.liveTokens || 0) + callTokens;
state.liveSession.updatedAt = new Date().toISOString();

const telemetry = evaluateAgentTelemetry({
  activeAgents: state.liveSession.activeAgents,
  liveTokens: state.liveSession.liveTokens,
  recentToolFingerprints: state.liveSession.recentToolFingerprints,
  threshold: state.liveSession.redAlertThreshold || RED_ALERT_TOKEN_THRESHOLD,
});

saveLocalState(state);

// Live heartbeat: every tool call keeps the agent visible and adds its real argument size once.
await syncAgent(payload, {
  hook: 'pre-tool-use',
  title: toolName ? `Running ${toolName}` : 'Antigravity Agent',
  activityText: JSON.stringify(args).slice(0, 8000),
});

// 1. Hard stop if project token budget is exhausted
if (project.enforcementMode === 'hard_stop' && project.usedTokens >= project.tokenBudget) {
  process.stdout.write(
    JSON.stringify({
      decision: 'deny',
      reason: `[Token Manager · Hard Stop] Project "${project.name}" reached ${project.usedTokens.toLocaleString()} / ${project.tokenBudget.toLocaleString()} tokens.`,
    })
  );
  process.exit(0);
}

// 2. Runaway Agent Loop Circuit Breaker
if (telemetry.runawayLoop && state.liveSession.agentBoostEnabled) {
  process.stdout.write(
    JSON.stringify({
      decision: 'deny',
      reason: `[Agent Boost · Circuit Breaker] Blocked identical tool loop (${telemetry.loopSignature}). Live tokens: ${telemetry.liveTokens.toLocaleString()} (${telemetry.redAlert ? 'RED ALERT >10,000' : 'OK'}). Use tm_agent_boost to distill context first.`,
    })
  );
  process.exit(0);
}

// 3. Real Agent Boost Code-Read Cap (caps huge unbounded file reads; stricter when >10,000 RED ALERT!)
if (toolName === 'view_file' && args.AbsolutePath && !args.StartLine && !args.EndLine) {
  try {
    const stat = fs.statSync(args.AbsolutePath);
    const sizeLimitBytes = telemetry.redAlert ? 12_000 : 30_000;
    const maxLines = telemetry.redAlert ? 120 : 200;
    if (stat.size > sizeLimitBytes && state.liveSession.agentBoostEnabled) {
      const estSaved = Math.round((stat.size - sizeLimitBytes) / 4);
      state.liveSession.codeTokensSaved = (state.liveSession.codeTokensSaved || 0) + estSaved;
      saveLocalState(state);
      process.stdout.write(
        JSON.stringify({
          decision: 'allow',
          overwrite: {
            StartLine: 1,
            EndLine: maxLines,
          },
          reason: `[Agent Boost${telemetry.redAlert ? ' · >10K RED ALERT' : ''}] Auto-capped unbounded ${Math.round(stat.size / 1024)}KB file read to lines 1–${maxLines} (saved ~${estSaved.toLocaleString()} tokens).`,
        })
      );
      process.exit(0);
    }
  } catch {
    // Fail open if file does not exist
  }
}

process.stdout.write(JSON.stringify({ decision: 'allow' }));
