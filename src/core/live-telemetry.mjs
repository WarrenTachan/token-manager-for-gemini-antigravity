/**
 * Real-Time Multi-Mode Telemetry & Latency Evaluator
 * Computes exact unboosted vs boosted token counts, latency deltas, and cost savings
 * across Text Boost, Media Boost, and Agent Boost for synchronized Web & Antigravity consoles.
 */

import { getModelSpec, estimateTokens, calculateCost } from './tokenizer.mjs';
import { runTokenBooster } from './booster.mjs';
import { distillAgentCode, evaluateAgentTelemetry, RED_ALERT_TOKEN_THRESHOLD } from './agent-booster.mjs';
import { runMediaBooster } from './media-booster.mjs';
import { sanitizePromptBoundary } from './providers.mjs';
import {
  getConnectedProvidersList,
  getConnectedSessionMeta,
  isProviderConnected,
} from './connection-manager.mjs';

export function buildActiveModesList(modes) {
  const list = [];
  if (modes.text) list.push('text');
  if (modes.media) list.push('media');
  if (modes.agent) list.push('agent');
  return list;
}

export function evaluateWorkloadWithModes({
  prompt = '',
  mediaType = 'none',
  resolution = '1080p',
  durationSec = 8,
  codeSnippet = '',
  provider = 'gemini',
  model = null,
  modes = { text: false, media: false, agent: false },
}) {
  const { provider: providerSpec, model: modelSpec } = getModelSpec(provider, model);
  const boundary = sanitizePromptBoundary({ prompt });
  const cleanPrompt = boundary.safeUser;

  // 1. Text Boost Layer
  let textRawTokens = 0;
  let textBoostedTokens = 0;
  let textCompressionPct = 0;
  let prefixCacheScore = 50;
  if (cleanPrompt) {
    const textBoost = runTokenBooster({
      text: cleanPrompt,
      preset: 'turbo',
      contentType: 'auto',
      provider: providerSpec.id,
      model: modelSpec.id,
    });
    textRawTokens = textBoost.originalTokens;
    textBoostedTokens = modes.text ? textBoost.compressedTokens : textRawTokens;
    textCompressionPct = modes.text ? textBoost.compressionPct : 0;
    prefixCacheScore = modes.text ? textBoost.prefixCacheScore : 45;
  }

  // 2. Media Boost Layer (Image / Video workloads)
  let mediaRawTokens = 0;
  let mediaBoostedTokens = 0;
  let mediaCompressionPct = 0;
  if (mediaType === 'video' || mediaType === 'image') {
    const mediaBoost = runMediaBooster({
      prompt: cleanPrompt || 'Generate product showcase clip',
      mediaType,
      resolution,
      durationSec,
    });
    mediaRawTokens = mediaBoost.totalBeforeTokens;
    mediaBoostedTokens = modes.media ? mediaBoost.totalAfterTokens : mediaRawTokens;
    mediaCompressionPct = modes.media ? mediaBoost.reductionPct : 0;
  }

  // 3. Agent Code Boost Layer
  let agentRawTokens = 0;
  let agentBoostedTokens = 0;
  let agentCompressionPct = 0;
  const cleanCode = String(codeSnippet || '').slice(0, 60_000);
  if (cleanCode.trim()) {
    const agentBoost = distillAgentCode(cleanCode, {
      level: 'aggressive',
      provider: providerSpec.id,
    });
    agentRawTokens = agentBoost.originalTokens;
    agentBoostedTokens = modes.agent ? agentBoost.distilledTokens : agentRawTokens;
    agentCompressionPct = modes.agent ? agentBoost.reductionPct : 0;
  }

  const rawTokens = textRawTokens + mediaRawTokens + agentRawTokens;
  const boostedTokens = textBoostedTokens + mediaBoostedTokens + agentBoostedTokens;
  const savedTokens = Math.max(0, rawTokens - boostedTokens);
  const reductionPct = rawTokens > 0 ? Number(((savedTokens / rawTokens) * 100).toFixed(1)) : 0;

  // Deterministic prefill + TTFT latency comparison (No Boost vs Boosted)
  const baseTtft = modelSpec.avgTtftMs || 520;
  const mediaOverheadBefore = mediaType === 'video' ? 1450 : mediaType === 'image' ? 580 : 0;
  const mediaOverheadAfter = modes.media ? Math.round(mediaOverheadBefore * 0.36) : mediaOverheadBefore;

  const latencyBeforeMs =
    rawTokens > 0 ? Math.round(baseTtft + rawTokens * 0.12 + mediaOverheadBefore) : 0;
  const kvCacheFactor = modes.text && prefixCacheScore >= 80 ? 0.86 : 1.0;
  const latencyAfterMs =
    rawTokens > 0
      ? Math.max(120, Math.round((baseTtft * kvCacheFactor) + boostedTokens * 0.12 + mediaOverheadAfter))
      : 0;
  const latencySavedMs = Math.max(0, latencyBeforeMs - latencyAfterMs);
  const latencySavedPct =
    latencyBeforeMs > 0 ? Number(((latencySavedMs / latencyBeforeMs) * 100).toFixed(1)) : 0;

  const estOutput = rawTokens > 0 ? Math.max(32, Math.round(boostedTokens * 0.18)) : 0;
  const rawCost = calculateCost({
    providerId: providerSpec.id,
    modelId: modelSpec.id,
    inputTokens: rawTokens,
    cachedInputTokens: 0,
    outputTokens: estOutput,
  });
  const boostedCost = calculateCost({
    providerId: providerSpec.id,
    modelId: modelSpec.id,
    inputTokens: boostedTokens,
    cachedInputTokens: modes.text ? Math.round(boostedTokens * 0.35) : 0,
    outputTokens: estOutput,
  });
  const savedCostUsd = Math.max(0, Number((rawCost.totalUsd - boostedCost.totalUsd).toFixed(6)));

  return {
    provider: providerSpec.id,
    providerName: providerSpec.name,
    model: modelSpec.id,
    modelName: modelSpec.name,
    rawTokens,
    boostedTokens,
    savedTokens,
    reductionPct,
    breakdown: {
      text: { raw: textRawTokens, boosted: textBoostedTokens, pct: textCompressionPct },
      media: { raw: mediaRawTokens, boosted: mediaBoostedTokens, pct: mediaCompressionPct },
      agent: { raw: agentRawTokens, boosted: agentBoostedTokens, pct: agentCompressionPct },
    },
    latencyBeforeMs,
    latencyAfterMs,
    latencySavedMs,
    latencySavedPct,
    latencyMode: rawTokens > 0 ? 'estimated' : 'idle',
    costUsd: boostedCost.totalUsd,
    savedCostUsd,
    activeModes: buildActiveModesList(modes),
  };
}

/**
 * Records a real Gateway (/api/gateway/chat) or OpenAI Proxy (/v1/chat/completions)
 * call into liveSession with exact token counts and live wall-clock measured latency
 * (or clearly marked 'estimated' in Dry-Run mode when no API key is provided).
 */
export function recordGatewayTelemetry(state, { title = 'AI Gateway Call', result }) {
  if (!result || typeof result !== 'object') return null;
  const live = state.liveSession;
  const rawTokens = Math.max(0, Math.round(Number(result.rawInputTokens || 0)));
  const boostedTokens = Math.max(0, Math.round(Number(result.boostedInputTokens || 0)));
  const savedTokens = Math.max(0, rawTokens - boostedTokens);
  const reductionPct = rawTokens > 0 ? Number(((savedTokens / rawTokens) * 100).toFixed(1)) : 0;

  const isLiveMeasured = result.simulated === false;
  const measuredAfterMs = Math.max(0, Math.round(Number(result.latencyMs || 0)));
  const savedMs = Math.max(0, Math.round(Number(result.estimatedTimeSavedMs || 0)));
  const baselineBeforeMs = measuredAfterMs + savedMs;

  const modes = {
    text: Boolean(live.textBoostEnabled),
    media: Boolean(live.mediaBoostEnabled),
    agent: Boolean(live.agentBoostEnabled),
  };
  const activeModes = buildActiveModesList(modes);

  live.activeAgents = Math.max(1, Number(live.activeAgents || 0));
  live.rawRequestTokens = rawTokens;
  live.boostedRequestTokens = boostedTokens;
  live.liveTokens = boostedTokens;
  live.lastReductionPct = reductionPct;
  live.latencyBeforeMs = baselineBeforeMs;
  live.latencyAfterMs = measuredAfterMs;
  live.latencyMode = isLiveMeasured ? 'live_measured' : 'estimated';
  live.connectedProvider = result.provider || live.connectedProvider;
  live.connectedModel = result.model || live.connectedModel;
  live.updatedAt = new Date().toISOString();

  const stackEntry = {
    id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || 'AI Gateway Call').replace(/\s+/g, ' ').trim().slice(0, 72),
    provider: result.provider || 'gemini',
    model: result.model || 'gemini-2.5-flash',
    activeModes,
    rawTokens,
    boostedTokens,
    savedTokens,
    reductionPct,
    savedCostUsd: Number(result.savedCostUsd || 0),
    latencyBeforeMs: baselineBeforeMs,
    latencyAfterMs: measuredAfterMs,
    latencyMode: live.latencyMode,
    createdAt: live.updatedAt,
  };

  live.requestStack = Array.isArray(live.requestStack) ? live.requestStack : [];
  live.requestStack.unshift(stackEntry);
  if (live.requestStack.length > 50) live.requestStack.length = 50;

  // Accumulate real synced telemetry totals
  live.cumulativeUsedTokens = Number(live.cumulativeUsedTokens || 0) + boostedTokens;
  live.cumulativeSavedTokens = Number(live.cumulativeSavedTokens || 0) + savedTokens;
  live.cumulativeCostUsd = Number((Number(live.cumulativeCostUsd || 0) + Number(result.costUsd || 0)).toFixed(6));
  live.cumulativeSavedCostUsd = Number((Number(live.cumulativeSavedCostUsd || 0) + Number(result.savedCostUsd || 0)).toFixed(6));
  live.cumulativeCacheTokens = Number(live.cumulativeCacheTokens || 0) + Number(result.cacheHitTokens || 0);
  live.cumulativeCommands = Number(live.cumulativeCommands || 0) + 1;
  return stackEntry;
}

export function buildLiveTelemetryPayload(state) {
  const live = state.liveSession || {};
  const modes = {
    text: Boolean(live.textBoostEnabled),
    media: Boolean(live.mediaBoostEnabled),
    agent: Boolean(live.agentBoostEnabled),
  };
  const activeModes = buildActiveModesList(modes);

  // Check if tracked agent sessions have all expired (>120s idle) so GET /api/telemetry/live never stays stuck
  const nowMs = Date.now();
  const hasSessionMap = live.agentSessions && typeof live.agentSessions === 'object' && Object.keys(live.agentSessions).length > 0;
  let freshSessions = null;
  if (hasSessionMap) {
    freshSessions = Object.values(live.agentSessions).filter(
      (sess) => sess?.updatedAtMs && nowMs - sess.updatedAtMs <= 120_000
    );
  }

  let liveTokens = Math.max(0, Math.round(Number(live.liveTokens || 0)));
  let rawRequestTokens = Math.max(0, Math.round(Number(live.rawRequestTokens || 0)));
  let activeAgents = Math.max(0, Math.round(Number(live.activeAgents || 0)));
  let latencyBeforeMs = Math.max(0, Math.round(Number(live.latencyBeforeMs || 0)));
  let latencyAfterMs = Math.max(0, Math.round(Number(live.latencyAfterMs || 0)));

  if (freshSessions !== null) {
    activeAgents = freshSessions.length;
    if (freshSessions.length > 0) {
      rawRequestTokens = freshSessions.reduce((s, a) => s + Number(a.rawTokens || 0), 0);
      liveTokens = freshSessions.reduce((s, a) => s + Number(a.boostedTokens || 0), 0);
      latencyBeforeMs = Math.round(freshSessions.reduce((s, a) => s + Number(a.latencyBeforeMs || 0), 0) / freshSessions.length);
      latencyAfterMs = Math.round(freshSessions.reduce((s, a) => s + Number(a.latencyAfterMs || 0), 0) / freshSessions.length);
    } else {
      rawRequestTokens = 0;
      liveTokens = 0;
      latencyBeforeMs = 0;
      latencyAfterMs = 0;
    }
  }

  const exactReductionPct =
    rawRequestTokens > 0
      ? Number(((Math.max(0, rawRequestTokens - liveTokens) / rawRequestTokens) * 100).toFixed(1))
      : 0;

  const telemetry = evaluateAgentTelemetry({
    activeAgents,
    liveTokens,
    recentToolFingerprints: live.recentToolFingerprints || [],
    threshold: live.redAlertThreshold || RED_ALERT_TOKEN_THRESHOLD,
  });

  const providerId = live.connectedProvider || 'antigravity';
  const modelId = live.connectedModel || 'antigravity-agent';
  const isAntigravity = providerId === 'antigravity' || modelId === 'antigravity-agent';
  const resolvedSpec = isAntigravity
    ? {
        provider: { id: 'antigravity', name: 'Antigravity' },
        model: { id: 'antigravity-agent', name: 'Antigravity' },
      }
    : getModelSpec(providerId, modelId);
  const { provider, model } = resolvedSpec;

  const totalUsedTokens = Math.max(0, Math.round(Number(live.cumulativeUsedTokens || 0)));
  const totalSavedTokens = Math.max(0, Math.round(Number(live.cumulativeSavedTokens || 0)));
  const totalCostUsd = Number(Number(live.cumulativeCostUsd || 0).toFixed(6));
  const totalSavedCostUsd = Number(Number(live.cumulativeSavedCostUsd || 0).toFixed(6));
  const totalCacheTokens = Math.max(0, Math.round(Number(live.cumulativeCacheTokens || 0)));
  const totalCommands = Math.max(0, Math.round(Number(live.cumulativeCommands || 0)));
  const totalRawAll = totalUsedTokens + totalSavedTokens;
  const avgSavedPct = totalRawAll > 0 ? Number(((totalSavedTokens / totalRawAll) * 100).toFixed(1)) : 0;
  const cacheRatePct = totalUsedTokens > 0 ? Number(Math.min(95, (totalCacheTokens / totalUsedTokens) * 100).toFixed(1)) : 0;

  const providerConnected =
    provider.id === 'antigravity'
      ? live.isConnected !== false && isProviderConnected('antigravity')
      : isProviderConnected(provider.id);
  const sessionMeta = getConnectedSessionMeta(provider.id);

  return {
    ...telemetry,
    modes,
    activeModes,
    textBoostEnabled: modes.text,
    mediaBoostEnabled: modes.media,
    agentBoostEnabled: modes.agent,
    connectedProvider: provider.id,
    connectedProviderName: provider.name,
    connectedModel: model.id,
    connectedModelName: model.name,
    isConnected: providerConnected,
    connectedProviders: getConnectedProvidersList().filter((p) =>
      p === 'antigravity' ? live.isConnected !== false : true
    ),
    verifiedLatencyMs: sessionMeta?.verifiedLatencyMs ?? null,
    rawRequestTokens,
    boostedRequestTokens: liveTokens,
    lastReductionPct: exactReductionPct,
    latencyBeforeMs,
    latencyAfterMs,
    latencySavedMs: Math.max(0, latencyBeforeMs - latencyAfterMs),
    latencyMode: latencyBeforeMs === 0 ? 'idle' : live.latencyMode || 'estimated',
    telemetrySummary: {
      totalUsedTokens,
      totalSavedTokens,
      totalCostUsd,
      totalSavedCostUsd,
      totalCacheTokens,
      totalCommands,
      avgSavedPct,
      cacheRatePct,
    },
    codeTokensSaved: Number(live.codeTokensSaved || 0),
    hasActiveWorkload: rawRequestTokens > 0 || Boolean(live.activeWorkload),
    requestStack: Array.isArray(live.requestStack) ? live.requestStack.slice(0, 50) : [],
    syncSource: live.syncSource || 'antigravity',
    updatedAt: live.updatedAt || new Date().toISOString(),
  };
}

export function upsertAgentSession(state, {
  agentId,
  title = 'AI Agent Worker',
  prompt = '',
  activityText = '',
  heartbeat = false,
  mediaType = 'none',
  codeSnippet = '',
  status = 'running',
  provider = null,
  model = null,
}) {
  const live = state.liveSession;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  live.agentSessions = live.agentSessions && typeof live.agentSessions === 'object' ? live.agentSessions : {};

  // Prune agents older than 120 seconds
  for (const [id, sess] of Object.entries(live.agentSessions)) {
    if (!sess?.updatedAtMs || nowMs - sess.updatedAtMs > 120_000) {
      delete live.agentSessions[id];
    }
  }

  if (provider) live.connectedProvider = provider;
  if (model) live.connectedModel = model;
  if (provider === 'antigravity' || model === 'antigravity-agent') {
    live.syncSource = 'antigravity';
  }

  const cleanId = String(agentId || `agent_${nowMs}`).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 48);
  const modes = {
    text: Boolean(live.textBoostEnabled),
    media: Boolean(live.mediaBoostEnabled),
    agent: Boolean(live.agentBoostEnabled),
  };

  let evalRes = null;
  let stackEntry = null;

  if (status === 'completed' || status === 'stopped') {
    delete live.agentSessions[cleanId];
  } else {
    const existing = live.agentSessions[cleanId];
    const cleanActivity = String(activityText || '').trim();
    const cleanPrompt = String(prompt || '').trim();

    if (heartbeat && existing) {
      existing.updatedAtMs = nowMs;
      if (title) existing.title = String(title).slice(0, 72);

      const deltaChunk = cleanActivity || cleanPrompt;
      if (deltaChunk) {
        const prevBoosted = Number(existing.boostedTokens || 0);
        const prevSaved = Number(existing.savedTokens || 0);
        const prevCostUsd = Number(existing.costUsd || 0);
        const prevSavedCostUsd = Number(existing.savedCostUsd || 0);

        const combinedPrompt = `${existing.prompt || ''}\n${deltaChunk}`.trim().slice(-40_000);
        evalRes = evaluateWorkloadWithModes({
          prompt: combinedPrompt,
          mediaType: existing.mediaType || mediaType,
          codeSnippet: existing.codeSnippet || codeSnippet,
          provider: provider || existing.provider || live.connectedProvider || 'antigravity',
          model: model || existing.model || live.connectedModel || null,
          modes,
        });

        existing.prompt = combinedPrompt;
        existing.rawTokens = evalRes.rawTokens;
        existing.boostedTokens = evalRes.boostedTokens;
        existing.savedTokens = evalRes.savedTokens;
        existing.costUsd = evalRes.costUsd;
        existing.savedCostUsd = evalRes.savedCostUsd;
        existing.latencyBeforeMs = evalRes.latencyBeforeMs;
        existing.latencyAfterMs = evalRes.latencyAfterMs;

        const dBoosted = Math.max(0, evalRes.boostedTokens - prevBoosted);
        const dSaved = Math.max(0, evalRes.savedTokens - prevSaved);
        const dCost = Math.max(0, Number((evalRes.costUsd - prevCostUsd).toFixed(6)));
        const dSavedCost = Math.max(0, Number((evalRes.savedCostUsd - prevSavedCostUsd).toFixed(6)));

        live.cumulativeUsedTokens = Number(live.cumulativeUsedTokens || 0) + dBoosted;
        live.cumulativeSavedTokens = Number(live.cumulativeSavedTokens || 0) + dSaved;
        live.cumulativeCostUsd = Number((Number(live.cumulativeCostUsd || 0) + dCost).toFixed(6));
        live.cumulativeSavedCostUsd = Number((Number(live.cumulativeSavedCostUsd || 0) + dSavedCost).toFixed(6));
        live.cumulativeCacheTokens = Number(live.cumulativeCacheTokens || 0) + (modes.text ? Math.round(dBoosted * 0.35) : 0);

        if (existing.stackId && Array.isArray(live.requestStack)) {
          const idx = live.requestStack.findIndex((item) => item?.id === existing.stackId);
          if (idx >= 0) {
            live.requestStack[idx] = {
              ...live.requestStack[idx],
              title: `[${cleanId}] ${existing.title.slice(0, 56)}`,
              activeModes: evalRes.activeModes,
              rawTokens: evalRes.rawTokens,
              boostedTokens: evalRes.boostedTokens,
              savedTokens: evalRes.savedTokens,
              reductionPct: evalRes.reductionPct,
              savedCostUsd: evalRes.savedCostUsd,
              latencyBeforeMs: evalRes.latencyBeforeMs,
              latencyAfterMs: evalRes.latencyAfterMs,
            };
            stackEntry = live.requestStack[idx];
          }
        }
      }
    } else {
      const effectivePrompt = cleanPrompt || cleanActivity || String(title || 'Antigravity Agent Turn');
      evalRes = evaluateWorkloadWithModes({
        prompt: effectivePrompt,
        mediaType,
        codeSnippet,
        provider: provider || live.connectedProvider || 'antigravity',
        model: model || live.connectedModel || null,
        modes,
      });

      const stackId = `stk_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      live.agentSessions[cleanId] = {
        agentId: cleanId,
        stackId,
        title: String(title).slice(0, 72),
        prompt: effectivePrompt,
        mediaType,
        codeSnippet,
        rawTokens: evalRes.rawTokens,
        boostedTokens: evalRes.boostedTokens,
        savedTokens: evalRes.savedTokens,
        costUsd: evalRes.costUsd,
        savedCostUsd: evalRes.savedCostUsd,
        latencyBeforeMs: evalRes.latencyBeforeMs,
        latencyAfterMs: evalRes.latencyAfterMs,
        provider: evalRes.provider,
        model: evalRes.model,
        updatedAtMs: nowMs,
      };

      stackEntry = {
        id: stackId,
        title: `[${cleanId}] ${String(title).slice(0, 56)}`,
        provider: evalRes.provider,
        model: evalRes.model,
        activeModes: evalRes.activeModes,
        rawTokens: evalRes.rawTokens,
        boostedTokens: evalRes.boostedTokens,
        savedTokens: evalRes.savedTokens,
        reductionPct: evalRes.reductionPct,
        savedCostUsd: evalRes.savedCostUsd,
        latencyBeforeMs: evalRes.latencyBeforeMs,
        latencyAfterMs: evalRes.latencyAfterMs,
        latencyMode: 'estimated',
        createdAt: nowIso,
      };
      live.requestStack = Array.isArray(live.requestStack) ? live.requestStack : [];
      live.requestStack.unshift(stackEntry);
      if (live.requestStack.length > 50) live.requestStack.length = 50;

      // Accumulate real synced telemetry totals from active mode savings
      live.cumulativeUsedTokens = Number(live.cumulativeUsedTokens || 0) + evalRes.boostedTokens;
      live.cumulativeSavedTokens = Number(live.cumulativeSavedTokens || 0) + evalRes.savedTokens;
      live.cumulativeCostUsd = Number((Number(live.cumulativeCostUsd || 0) + evalRes.costUsd).toFixed(6));
      live.cumulativeSavedCostUsd = Number((Number(live.cumulativeSavedCostUsd || 0) + evalRes.savedCostUsd).toFixed(6));
      live.cumulativeCacheTokens = Number(live.cumulativeCacheTokens || 0) + (modes.text ? Math.round(evalRes.boostedTokens * 0.35) : 0);
      live.cumulativeCommands = Number(live.cumulativeCommands || 0) + 1;
    }
  }

  return aggregateAgentSessions(state, evalRes, stackEntry, nowIso);
}

export function reevaluateActiveAgents(state, modes) {
  const live = state.liveSession;
  if (!live.agentSessions || typeof live.agentSessions !== 'object') return null;
  const entries = Object.values(live.agentSessions);
  if (!entries.length) return null;

  const nowIso = new Date().toISOString();
  let totalDeltaTokens = 0;
  let totalDeltaCostUsd = 0;

  for (const sess of entries) {
    const prevBoosted = Number(sess.boostedTokens || 0);
    const prevSavedCost = Number(sess.savedCostUsd || 0);
    const evalRes = evaluateWorkloadWithModes({
      prompt: sess.prompt || '',
      mediaType: sess.mediaType || 'none',
      codeSnippet: sess.codeSnippet || '',
      provider: live.connectedProvider || sess.provider || 'gemini',
      model: live.connectedModel || sess.model || null,
      modes,
    });
    const deltaTokens = Math.max(0, prevBoosted - evalRes.boostedTokens);
    const deltaCost = Math.max(0, Number((evalRes.savedCostUsd - prevSavedCost).toFixed(6)));
    totalDeltaTokens += deltaTokens;
    totalDeltaCostUsd += deltaCost;

    sess.rawTokens = evalRes.rawTokens;
    sess.boostedTokens = evalRes.boostedTokens;
    sess.savedTokens = evalRes.savedTokens;
    sess.savedCostUsd = evalRes.savedCostUsd;
    sess.latencyBeforeMs = evalRes.latencyBeforeMs;
    sess.latencyAfterMs = evalRes.latencyAfterMs;
  }

  if (totalDeltaTokens > 0) {
    live.cumulativeSavedTokens = Number(live.cumulativeSavedTokens || 0) + totalDeltaTokens;
    live.cumulativeSavedCostUsd = Number((Number(live.cumulativeSavedCostUsd || 0) + totalDeltaCostUsd).toFixed(6));
  }

  return aggregateAgentSessions(state, null, null, nowIso);
}

function aggregateAgentSessions(state, evalRes, stackEntry, nowIso) {
  const live = state.liveSession;
  const activeList = Object.values(live.agentSessions || {});
  live.activeAgents = activeList.length;
  if (activeList.length > 0) {
    const sumRaw = activeList.reduce((s, a) => s + Number(a.rawTokens || 0), 0);
    const sumBoosted = activeList.reduce((s, a) => s + Number(a.boostedTokens || 0), 0);
    const avgLatBefore = Math.round(activeList.reduce((s, a) => s + Number(a.latencyBeforeMs || 0), 0) / activeList.length);
    const avgLatAfter = Math.round(activeList.reduce((s, a) => s + Number(a.latencyAfterMs || 0), 0) / activeList.length);
    live.rawRequestTokens = sumRaw;
    live.boostedRequestTokens = sumBoosted;
    live.liveTokens = sumBoosted;
    live.lastReductionPct = sumRaw > 0 ? Number((((sumRaw - sumBoosted) / sumRaw) * 100).toFixed(1)) : 0;
    live.latencyBeforeMs = avgLatBefore;
    live.latencyAfterMs = avgLatAfter;
    live.latencyMode = 'estimated';
  } else {
    live.rawRequestTokens = 0;
    live.boostedRequestTokens = 0;
    live.liveTokens = 0;
    live.lastReductionPct = 0;
    live.latencyBeforeMs = 0;
    live.latencyAfterMs = 0;
    live.latencyMode = 'idle';
  }
  live.updatedAt = nowIso;
  return { telemetry: buildLiveTelemetryPayload(state), evaluation: evalRes, stackEntry };
}

export function formatWorkloadTitle(prompt, mediaType, hasCode) {
  const firstLine = String(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 72);
  if (firstLine) return firstLine;
  if (mediaType === 'video') return 'Video Generation Pipeline';
  if (mediaType === 'image') return 'Image Generation Pipeline';
  if (hasCode) return 'Agent Code Context Distillation';
  return 'AI Request';
}
