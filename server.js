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
  sanitizePromptBoundary,
} from './src/core/providers.mjs';
import {
  loadLocalState,
  updateLocalState,
  ensureProject,
  appendLocalUsage,
  slugifyProject,
} from './src/core/local-store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MODES = new Set(['warn', 'auto_boost', 'hard_stop']);
const ALLOWED_PRESETS = new Set(['off', 'balanced', 'turbo', 'ultra_a2a']);
const ALLOWED_PROVIDERS = new Set(['gemini', 'openai', 'claude', 'deepseek']);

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
  res.json({ ok: true, edition: 'free-local-first', version: '1.0.1' });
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
  const state = loadLocalState();
  const live = state.liveSession || { activeAgents: 1, liveTokens: 0, recentToolFingerprints: [] };
  res.json({
    ...evaluateAgentTelemetry({
      activeAgents: live.activeAgents,
      liveTokens: live.liveTokens,
      recentToolFingerprints: live.recentToolFingerprints,
      threshold: live.redAlertThreshold || RED_ALERT_TOKEN_THRESHOLD,
    }),
    codeTokensSaved: live.codeTokensSaved || 0,
    agentBoostEnabled: live.agentBoostEnabled !== false,
    updatedAt: live.updatedAt || new Date().toISOString(),
  });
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

app.post('/api/gateway/chat', async (req, res) => {
  try {
    const body = req.body || {};
    const projectSlug = slugifyProject(body.projectSlug || 'default-workspace');
    const provider = ALLOWED_PROVIDERS.has(body.provider) ? body.provider : 'gemini';
    const model = body.model ? String(body.model).slice(0, 80) : null;
    const rawUserInput = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 120_000) : '';
    const boosterPreset = ALLOWED_PRESETS.has(body.boosterPreset) ? body.boosterPreset : 'turbo';
    const contentType = typeof body.contentType === 'string' ? body.contentType : 'auto';
    const commandType = Object.hasOwn(SYSTEM_PROFILES, body.commandType) ? body.commandType : 'chat';
    const serverSystemInstruction = SYSTEM_PROFILES[commandType];

    // Load authoritative budget from local server store (never trust client-submitted budget caps)
    const currentState = loadLocalState();
    const serverBudget = currentState.projects?.[projectSlug] || null;

    if (!rawUserInput) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    // OWASP-LLM01 guard: reject indirect prompt-injection & role-spoofing attempts before dispatch
    const boundary = sanitizePromptBoundary({
      prompt: rawUserInput,
      systemPrompt: serverSystemInstruction,
    });
    if (boundary.securityFlags.length > 0) {
      return res.status(400).json({
        error: 'Blocked by OWASP-LLM01 prompt boundary policy.',
        securityFlags: boundary.securityFlags,
      });
    }

    const apiKey = String(req.headers['x-provider-api-key'] || '').trim();
    const result = await executeGatewayCall({
      provider,
      model,
      prompt: boundary.safeUser,
      systemPrompt: serverSystemInstruction,
      apiKey,
      boosterPreset,
      contentType,
      budget: serverBudget,
      simulateIfNoKey: true,
    });

    if (result.blocked) {
      return res.status(429).json(result);
    }

    appendLocalUsage({
      projectSlug,
      commandTitle: boundary.safeUser.replace(/\s+/g, ' ').slice(0, 110),
      commandType,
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

    res.json(result);
  } catch (err) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

// OpenAI-Compatible Multi-AI Proxy
app.post('/v1/chat/completions', async (req, res) => {
  try {
    const body = req.body || {};
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const rawModel = String(body.model || 'gemini/gemini-2.5-flash');

    let provider = 'gemini';
    let model = rawModel;
    if (rawModel.includes('/')) {
      const [p, ...rest] = rawModel.split('/');
      provider = p.toLowerCase();
      model = rest.join('/');
    } else if (/^gpt-|^o[134]/i.test(rawModel)) {
      provider = 'openai';
    } else if (/^claude-/i.test(rawModel)) {
      provider = 'claude';
    } else if (/^deepseek-/i.test(rawModel)) {
      provider = 'deepseek';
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
    const apiKey =
      String(req.headers['x-provider-api-key'] || '').trim() ||
      (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');
    const boosterPreset = String(req.headers['x-tm-booster'] || 'turbo');

    const result = await executeGatewayCall({
      provider,
      model,
      prompt: boundary.safeUser,
      systemPrompt: rawSystemText,
      apiKey: apiKey === 'demo' ? '' : apiKey,
      boosterPreset,
      simulateIfNoKey: true,
    });

    if (result.blocked) {
      return res.status(429).json({ error: { message: result.reason, type: 'token_budget_exceeded' } });
    }

    res.json({
      id: `tm-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: `${result.provider}/${result.model}`,
      choices: [{ index: 0, message: { role: 'assistant', content: result.reply }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: result.boostedInputTokens,
        completion_tokens: result.outputTokens,
        total_tokens: result.boostedInputTokens + result.outputTokens,
        prompt_tokens_details: { cached_tokens: result.cacheHitTokens },
      },
      token_manager: {
        simulated: result.simulated,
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
