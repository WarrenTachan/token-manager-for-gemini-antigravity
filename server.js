/**
 * Token Manager (Free Local-First Edition)
 * Local Mini Console, Ghost HUD, 4-Tab Dashboard & Unified Multi-AI Proxy.
 * Zero external telemetry — all state stays strictly on your machine (~/.token-manager/state.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { PROVIDER_CATALOG, USD_TO_THB, estimateTokens } from './src/core/tokenizer.mjs';
import { runTokenBooster } from './src/core/booster.mjs';
import {
  distillAgentCode,
  extractMinimalDiff,
  compactFileTree,
  encodeAgentHandoff,
  evaluateAgentTelemetry,
  RED_ALERT_TOKEN_THRESHOLD,
} from './src/core/agent-booster.mjs';
import { runMediaBooster } from './src/core/media-booster.mjs';
import {
  evaluateBudget,
  executeGatewayCall,
  redactSensitiveOutput,
  sanitizePlainObject,
  sanitizePromptBoundary,
  validateUntrustedGatewayInput,
  validateUntrustedTelemetryInput,
} from './src/core/providers.mjs';
import {
  connectProviderSession,
  disconnectProviderSession,
  getProviderApiKey,
  isProviderConnected,
  isProviderExplicitlyDisconnected,
  trackProviderRequest,
} from './src/core/connection-manager.mjs';
import {
  loadLocalState,
  updateLocalState,
  ensureProject,
  appendLocalUsage,
  slugifyProject,
} from './src/core/local-store.mjs';
import {
  buildActiveModesList,
  buildLiveTelemetryPayload,
  evaluateWorkloadWithModes,
  formatWorkloadTitle,
  recordGatewayTelemetry,
  reevaluateActiveAgents,
  upsertAgentSession,
} from './src/core/live-telemetry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MODES = new Set(['warn', 'auto_boost', 'hard_stop']);
const ALLOWED_PRESETS = new Set(['off', 'balanced', 'turbo', 'ultra_a2a']);
const ALLOWED_PROVIDERS = new Set(['gemini', 'openai', 'claude', 'deepseek', 'qwen']);

function clampInt(raw, min, max) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  return Math.min(max, Math.max(min, rounded));
}

function isLocalOrigin(originHeader) {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// CWE-915 Defense-in-Depth: Strip prototype-pollution keys on all incoming JSON bodies
app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizePlainObject(req.body);
  }
  next();
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');

  // Guard mutating local endpoints against cross-site browser CSRF / DNS rebinding
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    if (origin && !isLocalOrigin(String(origin))) {
      return res.status(403).json({ error: 'Cross-origin mutation blocked by Local-First policy.' });
    }
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, edition: 'free-local-first', version: '1.2.0' });
});

app.get('/api/providers', (_req, res) => {
  res.json({ usdToThb: USD_TO_THB, providers: PROVIDER_CATALOG });
});

// ===== Local-First Persistent State Endpoints (Atomic Lockfile Protected) =====

app.get('/api/local/state', (_req, res) => {
  const state = loadLocalState();
  res.json({
    projects: Object.values(state.projects || {}),
    logs: state.logs || [],
    boosterRuns: state.boosterRuns || [],
    liveSession: state.liveSession || { activeAgents: 1, liveTokens: 0 },
  });
});

app.post('/api/local/projects', (req, res) => {
  const body = req.body || {};
  const project = updateLocalState((state) => {
    const slug = slugifyProject(body.slug || body.name || 'workspace');
    const item = ensureProject(state, slug, { name: body.name || slug });

    if (body.name) {
      item.name = String(body.name).trim().slice(0, 80);
    }
    if (body.description !== undefined) {
      item.description = String(body.description).trim().slice(0, 300);
    }

    const budgetVal = clampInt(body.tokenBudget, 1000, 1_000_000_000);
    if (budgetVal !== null) item.tokenBudget = budgetVal;

    const cmdLimitVal = clampInt(body.commandLimit, 100, 10_000_000);
    if (cmdLimitVal !== null) item.commandLimit = cmdLimitVal;

    const warnPctVal = clampInt(body.warnThresholdPct, 10, 99);
    if (warnPctVal !== null) item.warnThresholdPct = warnPctVal;

    if (ALLOWED_MODES.has(body.enforcementMode)) {
      item.enforcementMode = body.enforcementMode;
    }
    if (ALLOWED_PRESETS.has(body.boosterPreset)) {
      item.boosterPreset = body.boosterPreset;
    }
    if (ALLOWED_PROVIDERS.has(body.defaultProvider)) {
      item.defaultProvider = body.defaultProvider;
    }
    if (body.defaultModel) {
      item.defaultModel = String(body.defaultModel).slice(0, 80);
    }

    item.updatedAt = new Date().toISOString();
    state.activeProjectSlug = slug;
    return item;
  });
  res.json({ project });
});

app.delete('/api/local/projects/:slug', (req, res) => {
  const slug = slugifyProject(req.params.slug);
  updateLocalState((state) => {
    delete state.projects[slug];
  });
  res.json({ deleted: slug });
});

app.post('/api/local/runs', (req, res) => {
  const body = req.body || {};
  const run = updateLocalState((state) => {
    state.boosterRuns = state.boosterRuns || [];
    const entry = {
      id: `run_${Date.now()}`,
      title: String(body.title || 'Booster Benchmark').slice(0, 120),
      contentType: body.contentType || 'prompt',
      preset: body.preset || 'turbo',
      originalTokens: Number(body.originalTokens || 0),
      compressedTokens: Number(body.compressedTokens || 0),
      savedTokens: Number(body.savedTokens || 0),
      compressionPct: Number(body.compressionPct || 0),
      prefixCacheScore: Number(body.prefixCacheScore || 0),
      estimatedSpeedupPct: Number(body.estimatedSpeedupPct || 0),
      techniquesApplied: Array.isArray(body.techniquesApplied) ? body.techniquesApplied.slice(0, 10) : [],
      createdAt: new Date().toISOString(),
    };
    state.boosterRuns.unshift(entry);
    if (state.boosterRuns.length > 100) state.boosterRuns.length = 100;
    return entry;
  });
  res.json({ run });
});

// ===== Booster & Telemetry Endpoints =====

app.post('/api/boost', (req, res) => {
  try {
    const { text = '', preset = 'turbo', contentType = 'auto', provider = 'gemini', model = null, options = {} } = req.body || {};
    if (typeof text !== 'string' || text.length > 200_000) {
      return res.status(400).json({ error: 'Input text must be a string up to 200,000 characters.' });
    }
    res.json(runTokenBooster({ text, preset, contentType, provider, model, options }));
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/agent-boost', (req, res) => {
  try {
    const body = req.body || {};
    const action = body.action || 'distill_code';
    if (action === 'distill_code') {
      return res.json(distillAgentCode(body.source || '', { level: body.level || 'aggressive', provider: body.provider || 'gemini' }));
    }
    if (action === 'minimal_diff') {
      return res.json(extractMinimalDiff(body.before || '', body.after || '', Number(body.contextLines ?? 2), body.provider || 'gemini'));
    }
    if (action === 'compact_tree') {
      return res.json(compactFileTree(body.source || '', body.provider || 'gemini'));
    }
    if (action === 'encode_handoff') {
      return res.json({ handoff: encodeAgentHandoff(body) });
    }
    if (action === 'telemetry') {
      return res.json(evaluateAgentTelemetry(body));
    }
    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/media-boost', (req, res) => {
  try {
    res.json(runMediaBooster(req.body || {}));
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.get('/api/telemetry/live', (_req, res) => {
  try {
    const state = loadLocalState();
    res.json(buildLiveTelemetryPayload(state));
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/telemetry/modes', (req, res) => {
  try {
    const body = req.body || {};
    const payload = updateLocalState((state) => {
      const live = state.liveSession;
      if (typeof body.text === 'boolean') live.textBoostEnabled = body.text;
      if (typeof body.media === 'boolean') live.mediaBoostEnabled = body.media;
      if (typeof body.agent === 'boolean') live.agentBoostEnabled = body.agent;

      const modes = {
        text: Boolean(live.textBoostEnabled),
        media: Boolean(live.mediaBoostEnabled),
        agent: Boolean(live.agentBoostEnabled),
      };
      live.activeModes = buildActiveModesList(modes);
      live.syncSource = body.syncSource === 'antigravity' ? 'antigravity' : 'web';
      live.updatedAt = new Date().toISOString();

      let latestEval = null;
      if (live.agentSessions && Object.keys(live.agentSessions).length > 0) {
        reevaluateActiveAgents(state, modes);
      } else if (live.activeWorkload) {
        const prevBoosted = Number(live.boostedRequestTokens || live.liveTokens || 0);
        latestEval = evaluateWorkloadWithModes({
          ...live.activeWorkload,
          provider: live.connectedProvider || 'gemini',
          model: live.connectedModel || null,
          modes,
        });
        live.rawRequestTokens = latestEval.rawTokens;
        live.boostedRequestTokens = latestEval.boostedTokens;
        live.liveTokens = latestEval.boostedTokens;
        live.lastReductionPct = latestEval.reductionPct;
        live.latencyBeforeMs = latestEval.latencyBeforeMs;
        live.latencyAfterMs = latestEval.latencyAfterMs;

        const deltaSaved = Math.max(0, prevBoosted - latestEval.boostedTokens);
        if (deltaSaved > 0) {
          live.requestStack = Array.isArray(live.requestStack) ? live.requestStack : [];
          live.requestStack.unshift({
            id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: `Mode Re-Optimize · ${live.activeModes.join(' + ').toUpperCase()}`,
            provider: latestEval.provider,
            model: latestEval.model,
            activeModes: [...live.activeModes],
            rawTokens: prevBoosted,
            boostedTokens: latestEval.boostedTokens,
            savedTokens: deltaSaved,
            reductionPct: latestEval.reductionPct,
            savedCostUsd: latestEval.savedCostUsd,
            latencyBeforeMs: latestEval.latencyBeforeMs,
            latencyAfterMs: latestEval.latencyAfterMs,
            createdAt: live.updatedAt,
          });
          if (live.requestStack.length > 50) live.requestStack.length = 50;
        }
      }

      return { telemetry: buildLiveTelemetryPayload(state), evaluation: latestEval };
    });

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/telemetry/connect', async (req, res) => {
  try {
    const body = req.body || {};
    const requestedProvider =
      typeof body.provider === 'string' &&
      (body.provider === 'antigravity' || ALLOWED_PROVIDERS.has(body.provider))
        ? body.provider
        : null;
    const requestedModel =
      typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 80) : null;
    const action =
      typeof body.action === 'string'
        ? body.action
        : body.isConnected === false
          ? 'disconnect'
          : body.isConnected === true
            ? 'connect'
            : 'select';

    const current = loadLocalState().liveSession || {};
    const targetProvider = requestedProvider || current.connectedProvider || 'antigravity';
    const targetModel = requestedModel || (targetProvider === 'antigravity' ? 'antigravity-agent' : current.connectedModel || null);

    if (action === 'disconnect') {
      const disc = disconnectProviderSession(targetProvider);
      const payload = updateLocalState((state) => {
        const live = state.liveSession;
        live.connectedProvider = targetProvider;
        if (targetModel) live.connectedModel = targetModel;
        live.isConnected = false;
        live.agentSessions = {};
        live.activeAgents = 0;
        live.liveTokens = 0;
        live.rawRequestTokens = 0;
        live.boostedRequestTokens = 0;
        live.lastReductionPct = 0;
        live.latencyBeforeMs = 0;
        live.latencyAfterMs = 0;
        live.latencyMode = 'idle';
        live.syncSource = body.syncSource === 'antigravity' ? 'antigravity' : 'web';
        live.updatedAt = new Date().toISOString();
        return buildLiveTelemetryPayload(state);
      });
      return res.json({ ...payload, abortedRequests: disc.abortedRequests });
    }

    if (action === 'connect') {
      const headerKey = String(req.headers['x-provider-api-key'] || '').trim();
      const bodyKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const verified = await connectProviderSession({
        provider: targetProvider,
        model: targetModel,
        apiKey: headerKey || bodyKey,
      });
      if (!verified.ok) {
        return res.status(verified.status || 400).json({
          ok: false,
          error: verified.error,
          needsApiKey: Boolean(verified.needsApiKey),
          provider: targetProvider,
          model: targetModel,
        });
      }
      const payload = updateLocalState((state) => {
        const live = state.liveSession;
        live.connectedProvider = verified.provider;
        live.connectedModel = verified.model;
        live.isConnected = true;
        live.syncSource = body.syncSource === 'antigravity' ? 'antigravity' : 'web';
        live.updatedAt = new Date().toISOString();
        return buildLiveTelemetryPayload(state);
      });
      return res.json({ ...payload, verifiedLatencyMs: verified.latencyMs });
    }

    const payload = updateLocalState((state) => {
      const live = state.liveSession;
      live.connectedProvider = targetProvider;
      if (targetModel) live.connectedModel = targetModel;
      const connectedNow =
        targetProvider === 'antigravity'
          ? isProviderConnected('antigravity') && live.isConnected !== false
          : isProviderConnected(targetProvider);
      live.isConnected = connectedNow;
      if (!connectedNow) {
        live.agentSessions = {};
        live.activeAgents = 0;
        live.liveTokens = 0;
        live.rawRequestTokens = 0;
        live.boostedRequestTokens = 0;
        live.lastReductionPct = 0;
        live.latencyBeforeMs = 0;
        live.latencyAfterMs = 0;
        live.latencyMode = 'idle';
      }
      live.syncSource = body.syncSource === 'antigravity' ? 'antigravity' : 'web';
      live.updatedAt = new Date().toISOString();
      return buildLiveTelemetryPayload(state);
    });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/telemetry/agents', (req, res) => {
  try {
    const body = req.body || {};
    if (body.action === 'clear') {
      const cleared = updateLocalState((state) => {
        state.liveSession.agentSessions = {};
        state.liveSession.activeAgents = 0;
        state.liveSession.liveTokens = 0;
        state.liveSession.rawRequestTokens = 0;
        state.liveSession.boostedRequestTokens = 0;
        state.liveSession.lastReductionPct = 0;
        state.liveSession.latencyBeforeMs = 0;
        state.liveSession.latencyAfterMs = 0;
        state.liveSession.latencyMode = 'idle';
        state.liveSession.updatedAt = new Date().toISOString();
        return buildLiveTelemetryPayload(state);
      });
      return res.json({ telemetry: cleared });
    }

    const validated = validateUntrustedTelemetryInput({
      rawBody: body,
      allowedProviders: ALLOWED_PROVIDERS,
    });
    if (!validated.ok) {
      return res.status(validated.status).json({
        error: validated.error,
        securityFlags: validated.securityFlags,
      });
    }

    const incomingProvider = validated.provider || 'antigravity';
    if (isProviderExplicitlyDisconnected(incomingProvider)) {
      return res.status(409).json({
        disconnected: true,
        error: `${incomingProvider} is disconnected in Token Manager. Click Connect to resume.`,
      });
    }

    const payload = updateLocalState((state) =>
      upsertAgentSession(state, {
        agentId: validated.agentId,
        title: validated.title,
        prompt: validated.safePrompt,
        activityText: validated.safeActivityText,
        heartbeat: validated.heartbeat,
        mediaType: validated.mediaType,
        codeSnippet: validated.codeSnippet,
        status: validated.status,
        provider: validated.provider,
        model: validated.model,
      })
    );

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/telemetry/request', (req, res) => {
  try {
    const body = req.body || {};
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 80_000) : '';
    const mediaType = ['none', 'image', 'video'].includes(body.mediaType) ? body.mediaType : 'none';
    const resolution = ['720p', '1080p', '4k'].includes(body.resolution) ? body.resolution : '1080p';
    const durationSec = Math.min(30, Math.max(2, Math.round(Number(body.durationSec) || 8)));
    const codeSnippet = typeof body.codeSnippet === 'string' ? body.codeSnippet.slice(0, 60_000) : '';

    if (!prompt && mediaType === 'none' && !codeSnippet.trim()) {
      return res.status(400).json({ error: 'Provide a prompt, media job, or code snippet to measure.' });
    }

    const boundary = sanitizePromptBoundary({ prompt });
    if (boundary.securityFlags.length > 0) {
      return res.status(400).json({
        error: 'Blocked by OWASP-LLM01 prompt boundary policy.',
        securityFlags: boundary.securityFlags,
      });
    }

    const payload = updateLocalState((state) => {
      const live = state.liveSession;
      if (live.isConnected === false) {
        return { error: 'AI model is disconnected. Click Connect first.', status: 400 };
      }

      const modes = {
        text: Boolean(live.textBoostEnabled),
        media: Boolean(live.mediaBoostEnabled),
        agent: Boolean(live.agentBoostEnabled),
      };
      const provider =
        typeof body.provider === 'string' && ALLOWED_PROVIDERS.has(body.provider)
          ? body.provider
          : live.connectedProvider || 'gemini';
      const model =
        typeof body.model === 'string' && body.model.trim()
          ? body.model.trim().slice(0, 80)
          : live.connectedModel || null;

      const workload = {
        prompt: boundary.safeUser,
        mediaType,
        resolution,
        durationSec,
        codeSnippet,
      };

      const evalRes = evaluateWorkloadWithModes({
        ...workload,
        provider,
        model,
        modes,
      });

      const agentCount = codeSnippet.trim() ? 3 : mediaType !== 'none' ? 2 : 1;
      live.activeWorkload = workload;
      live.activeAgents = agentCount;
      live.rawRequestTokens = evalRes.rawTokens;
      live.boostedRequestTokens = evalRes.boostedTokens;
      live.liveTokens = evalRes.boostedTokens;
      live.lastReductionPct = evalRes.reductionPct;
      live.latencyBeforeMs = evalRes.latencyBeforeMs;
      live.latencyAfterMs = evalRes.latencyAfterMs;
      live.updatedAt = new Date().toISOString();

      const stackEntry = {
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: formatWorkloadTitle(boundary.safeUser, mediaType, Boolean(codeSnippet.trim())),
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
        createdAt: live.updatedAt,
      };

      live.requestStack = Array.isArray(live.requestStack) ? live.requestStack : [];
      live.requestStack.unshift(stackEntry);
      if (live.requestStack.length > 50) live.requestStack.length = 50;

      return {
        telemetry: buildLiveTelemetryPayload(state),
        evaluation: evalRes,
        stackEntry,
      };
    });

    if (payload?.status === 400) {
      return res.status(400).json({ error: payload.error });
    }
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/budget/evaluate', (req, res) => {
  try {
    const body = req.body || {};
    const incomingTokens =
      Number.isFinite(body.incomingTokens) && body.incomingTokens >= 0
        ? Math.round(body.incomingTokens)
        : estimateTokens(String(body.prompt || ''), body.provider || 'gemini', body.model || null);
    res.json({
      incomingTokens,
      ...evaluateBudget({
        usedTokens: Number(body.usedTokens || 0),
        tokenBudget: Number(body.tokenBudget || 500000),
        commandLimit: Number(body.commandLimit || 25000),
        warnThresholdPct: Number(body.warnThresholdPct || 80),
        enforcementMode: body.enforcementMode || 'auto_boost',
        incomingTokens,
        requestedPreset: body.boosterPreset || 'balanced',
      }),
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// Immutable server-owned system profiles (prevents untrusted systemPrompt injection)
const SYSTEM_PROFILES = Object.freeze({
  chat: 'You are a concise, accurate AI engineering assistant.',
  code_explore: 'Analyze code structure and return concise, exact technical findings.',
  agent_handoff: 'Process compact @A2A/1 handoff payloads and reply with minimal delta specs.',
  tool_output: 'Diagnose distilled build or runtime logs and identify root causes concisely.',
  completion: 'Provide concise, verified code completions without conversational filler.',
});

// Data-only text completion gateway (non-privileged: zero tool/shell/filesystem execution)
app.post('/api/gateway/chat', async (req, res) => {
  try {
    const validated = validateUntrustedGatewayInput({
      rawBody: req.body,
      allowedProviders: ALLOWED_PROVIDERS,
      allowedPresets: ALLOWED_PRESETS,
      systemProfiles: SYSTEM_PROFILES,
    });
    if (!validated.ok) {
      return res.status(validated.status).json({
        error: validated.error,
        securityFlags: validated.securityFlags,
      });
    }

    const projectSlug = slugifyProject(req.body?.projectSlug || 'default-workspace');
    // Load authoritative budget from local server store (never trust client-submitted budget caps)
    const currentState = loadLocalState();
    const serverBudget = currentState.projects?.[projectSlug] || null;

    if (isProviderExplicitlyDisconnected(validated.provider)) {
      return res.status(503).json({
        disconnected: true,
        error: `${validated.provider} is disconnected in Token Manager. Click Connect to resume.`,
      });
    }

    const apiKey =
      String(req.headers['x-provider-api-key'] || '').trim() ||
      getProviderApiKey(validated.provider);
    const tracked = trackProviderRequest(validated.provider);
    let result;
    try {
      result = await executeGatewayCall({
        provider: validated.provider,
        model: validated.model,
        prompt: validated.safeUser,
        systemPrompt: validated.serverSystemInstruction,
        apiKey,
        boosterPreset: validated.boosterPreset,
        contentType: validated.contentType,
        budget: serverBudget,
        simulateIfNoKey: true,
        privilegedToolsEnabled: false,
        signal: tracked.controller.signal,
      });
    } finally {
      tracked.release();
    }

    if (result.blocked) {
      return res.status(429).json(result);
    }

    const safeReply = redactSensitiveOutput(result.reply);
    appendLocalUsage({
      projectSlug,
      commandTitle: validated.safeUser.replace(/\s+/g, ' ').slice(0, 110),
      commandType: validated.commandType,
      provider: result.provider,
      model: result.model,
      rawInputTokens: result.rawInputTokens,
      boostedInputTokens: result.boostedInputTokens,
      outputTokens: result.outputTokens,
      savedTokens: result.savedTokens,
      cacheHitTokens: result.cacheHitTokens,
      boosterPreset: result.boosterPreset,
      costUsd: result.costUsd,
      savedCostUsd: result.savedCostUsd,
      status: result.status,
    });

    updateLocalState((st) => {
      recordGatewayTelemetry(st, {
        title: validated.safeUser.slice(0, 72),
        result,
      });
    });

    res.json({ ...result, reply: safeReply });
  } catch (err) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

// OpenAI-Compatible Multi-AI Proxy (data-only completion mode; client tool/function schemas ignored)
app.post('/v1/chat/completions', async (req, res) => {
  try {
    const body = req.body || {};
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const rawModel = String(body.model || 'gemini/gemini-2.5-flash');

    let provider = 'gemini';
    let model = rawModel;
    if (rawModel.includes('/')) {
      const [p, ...rest] = rawModel.split('/');
      provider = ALLOWED_PROVIDERS.has(p.toLowerCase()) ? p.toLowerCase() : 'gemini';
      model = rest.join('/').slice(0, 80);
    } else if (/^gpt-|^o[134]/i.test(rawModel)) {
      provider = 'openai';
    } else if (/^claude-/i.test(rawModel)) {
      provider = 'claude';
    } else if (/^deepseek-/i.test(rawModel)) {
      provider = 'deepseek';
    } else if (/^qwen/i.test(rawModel)) {
      provider = 'qwen';
    }

    if (isProviderExplicitlyDisconnected(provider)) {
      return res.status(503).json({
        error: {
          message: `${provider} is disconnected in Token Manager. Click Connect to resume.`,
          type: 'model_disconnected',
        },
      });
    }

    const rawSystemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
      .join('\n');
    const rawUserText = messages
      .filter((m) => m.role !== 'system')
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`)
      .join('\n\n');

    const boundary = sanitizePromptBoundary({
      prompt: rawUserText,
      systemPrompt: rawSystemText,
    });
    if (boundary.securityFlags.length > 0) {
      return res.status(400).json({
        error: {
          message: 'Blocked by OWASP-LLM01 prompt boundary policy.',
          type: 'prompt_injection_blocked',
        },
      });
    }

    const authHeader = String(req.headers.authorization || '');
    const reqKey =
      String(req.headers['x-provider-api-key'] || '').trim() ||
      (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');
    const apiKey = (reqKey === 'demo' ? '' : reqKey) || getProviderApiKey(provider);
    const reqPreset = String(req.headers['x-tm-booster'] || 'turbo');
    const boosterPreset = ALLOWED_PRESETS.has(reqPreset) ? reqPreset : 'turbo';

    const tracked = trackProviderRequest(provider);
    let result;
    try {
      result = await executeGatewayCall({
        provider,
        model,
        prompt: boundary.safeUser,
        systemPrompt: rawSystemText,
        apiKey,
        boosterPreset,
        simulateIfNoKey: true,
        privilegedToolsEnabled: false,
        signal: tracked.controller.signal,
      });
    } finally {
      tracked.release();
    }

    if (result.blocked) {
      return res.status(429).json({ error: { message: result.reason, type: 'token_budget_exceeded' } });
    }

    updateLocalState((st) => {
      recordGatewayTelemetry(st, {
        title: boundary.safeUser.slice(0, 72) || 'Proxy Completion',
        result,
      });
    });

    const safeReply = redactSensitiveOutput(result.reply);
    res.json({
      id: `tm-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: `${result.provider}/${result.model}`,
      choices: [{ index: 0, message: { role: 'assistant', content: safeReply }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: result.boostedInputTokens,
        completion_tokens: result.outputTokens,
        total_tokens: result.boostedInputTokens + result.outputTokens,
        prompt_tokens_details: { cached_tokens: result.cacheHitTokens },
      },
      token_manager: {
        simulated: result.simulated,
        execution_mode: result.executionMode,
        raw_input_tokens: result.rawInputTokens,
        saved_tokens: result.savedTokens,
        compression_pct: result.boostResult.compressionPct,
        booster_preset: result.boosterPreset,
        estimated_cost_usd: result.costUsd,
        saved_cost_usd: result.savedCostUsd,
      },
    });
  } catch (err) {
    res.status(502).json({ error: { message: String(err?.message || err), type: 'gateway_error' } });
  }
});

// Pre-resolved read-only static plugin bundle manifest (strict CWE-22 containment)
const PLUGIN_ROOT_DIR = path.resolve(__dirname, '.agents', 'plugins', 'token-manager');
const PLUGIN_BUNDLE_SPECS = Object.freeze([
  { key: 'plugin.json', filePath: path.resolve(PLUGIN_ROOT_DIR, 'plugin.json'), label: 'Manifest (plugin.json)' },
  { key: 'hooks.json', filePath: path.resolve(PLUGIN_ROOT_DIR, 'hooks.json'), label: 'Lifecycle Hooks (hooks.json)' },
  { key: 'mcp_config.json', filePath: path.resolve(PLUGIN_ROOT_DIR, 'mcp_config.json'), label: 'MCP Server (mcp_config.json)' },
  { key: 'rules/AGENTS.md', filePath: path.resolve(PLUGIN_ROOT_DIR, 'rules', 'AGENTS.md'), label: 'Agent Booster Rules (AGENTS.md)' },
  { key: 'skills/token-boost/SKILL.md', filePath: path.resolve(PLUGIN_ROOT_DIR, 'skills', 'token-boost', 'SKILL.md'), label: 'Skill (SKILL.md)' },
]);

function readStaticPluginFile(absFilePath) {
  const normalized = path.resolve(absFilePath);
  if (!normalized.startsWith(`${PLUGIN_ROOT_DIR}${path.sep}`)) {
    return '// Access denied';
  }
  try {
    return fs.readFileSync(normalized, 'utf8');
  } catch {
    return '// File unavailable';
  }
}

app.get('/api/plugin/bundle', (_req, res) => {
  const files = PLUGIN_BUNDLE_SPECS.map((bundleSpec) => ({
    key: bundleSpec.key,
    label: bundleSpec.label,
    content: readStaticPluginFile(bundleSpec.filePath),
  }));
  res.json({ pluginPath: '.agents/plugins/token-manager/', files });
});

app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const port = Number(process.env.PORT || 8080);
const host = '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Token Manager (Local-First Free Edition) running at http://localhost:${port}`);
});
