#!/usr/bin/env node
/**
 * Antigravity PostInvocation Hook — Token Manager Telemetry Recorder
 * Tracks per-invocation token usage and estimates booster savings.
 */
import fs from 'node:fs';
import { appendLocalUsage, loadLocalState, ensureProject, slugifyProject } from '../../../../src/core/local-store.mjs';
import { estimateTokens, calculateCost } from '../../../../src/core/tokenizer.mjs';
import { runTokenBooster } from '../../../../src/core/booster.mjs';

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

const userText = String(payload.lastUserInput || '');
if (userText && Number(payload.invocationNum || 0) === 0) {
  const boost = runTokenBooster({
    text: userText,
    preset: project.boosterPreset,
    provider: project.defaultProvider,
    model: project.defaultModel,
  });
  const estOutput = Math.max(80, Math.round(boost.compressedTokens * 0.45));
  const netCost = calculateCost({
    providerId: project.defaultProvider,
    modelId: project.defaultModel,
    inputTokens: boost.compressedTokens,
    cachedInputTokens: Math.round(boost.compressedTokens * 0.4),
    outputTokens: estOutput,
  });
  const rawCost = calculateCost({
    providerId: project.defaultProvider,
    modelId: project.defaultModel,
    inputTokens: boost.originalTokens,
    cachedInputTokens: 0,
    outputTokens: Math.round(estOutput * 1.15),
  });

  appendLocalUsage({
    projectSlug: slug,
    projectName: project.name,
    commandTitle: userText.replace(/\s+/g, ' ').slice(0, 100) || 'Agent Turn',
    commandType: 'chat',
    provider: 'antigravity',
    model: 'antigravity-agent',
    rawInputTokens: boost.originalTokens,
    boostedInputTokens: boost.compressedTokens,
    outputTokens: estOutput,
    savedTokens: boost.savedTokens,
    cacheHitTokens: Math.round(boost.compressedTokens * 0.4),
    boosterPreset: project.boosterPreset,
    costUsd: netCost.totalUsd,
    savedCostUsd: Math.max(0, Number((rawCost.totalUsd - netCost.totalUsd).toFixed(6))),
    status: boost.savedTokens > 0 ? 'boosted' : 'completed',
  });

  const syncUrl = String(process.env.TOKEN_MANAGER_SYNC_URL || state.liveSession?.syncUrl || '').trim();
  if (syncUrl && /^https?:\/\//i.test(syncUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      await fetch(`${syncUrl.replace(/\/$/, '')}/api/telemetry/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          agentId: `antigravity-${String(payload.conversationId || 'session').slice(-8)}`,
          title: userText.replace(/\s+/g, ' ').slice(0, 64) || 'Antigravity Agent Turn',
          prompt: userText.slice(0, 20_000),
          status: 'running',
          provider: 'antigravity',
          model: 'antigravity-agent',
        }),
      });
      clearTimeout(timer);
    } catch {
      // Fail open so hook never delays or blocks Antigravity
    }
  }
}

process.stdout.write(JSON.stringify({ injectSteps: [], terminationBehavior: '' }));
