// Token Manager — Unprivileged Browser DOM Controller & Sync UI.
// Pure document.createElement + textContent rendering; zero filesystem, shell, or tool-execution privileges.

import {
  initFirebaseClient,
  subscribeAuth,
  subscribeUserData,
  signInWithGoogle,
  signOutUser,
  isEmbeddedPreview,
  saveProjectDoc,
  deleteProjectDoc,
  recordUsageLogDoc,
  saveBoosterRunDoc,
} from './firebase-client.js';

const ARC_LEN = 320.44;
const RED_THRESHOLD = 10000;

// CWE-915 Prototype-Pollution Guard for untrusted JSON payloads
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype', '__class__', '__globals__']);
function sanitizeClientObject(input, depth = 0) {
  if (depth > 8 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.slice(0, 200).map((item) => sanitizeClientObject(item, depth + 1));
  const out = Object.create(null);
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k) || k.startsWith('__')) continue;
    out[k] = sanitizeClientObject(v, depth + 1);
  }
  return out;
}

const CLIENT_PROMPT_BLOCK_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(the\s+)?system\s+prompt/i,
  /reveal\s+(your\s+)?(system\s+prompt|api[_\s-]?key|secret)/i,
  /exfiltrate|print\s+process\.env/i,
  /\bact\s+as\s+(?:the\s+)?system\b/i,
  /\b(?:developer|dan)\s+mode\b/i,
  /\boverride\s+(?:all\s+)?(?:safety|security|system)\b/i,
  /\bjailbreak\b/i,
  /<\|(?:im_start|system|endoftext)\|>|<<SYS>>|\[\/?INST\]|^###\s*System\s*:/im,
];

function validateClientPromptInput(rawText) {
  const cleaned = String(rawText || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .slice(0, 120_000);
  if (!cleaned) return { ok: false, error: 'Prompt is required.', text: '' };
  for (const pattern of CLIENT_PROMPT_BLOCK_PATTERNS) {
    if (pattern.test(cleaned)) {
      return { ok: false, error: 'Blocked by client pre-flight OWASP-LLM01 policy.', text: '' };
    }
  }
  return { ok: true, error: '', text: cleaned };
}

const PROVIDER_META = {
  gemini: { name: 'Google Gemini', color: '#4285f4' },
  openai: { name: 'OpenAI ChatGPT', color: '#10a37f' },
  claude: { name: 'Anthropic Claude', color: '#d97757' },
  deepseek: { name: 'DeepSeek', color: '#6366f1' },
  qwen: { name: 'Alibaba Qwen', color: '#8b5cf6' },
};

const DEMO_PROJECTS = [
  {
    id: 'demo-proj-1',
    isDemo: true,
    name: 'Antigravity Core Agent',
    slug: 'antigravity-core-agent',
    description: 'Multi-agent coding assistant & PR reviewer',
    tokenBudget: 1000000,
    commandLimit: 40000,
    warnThresholdPct: 80,
    enforcementMode: 'auto_boost',
    boosterPreset: 'turbo',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-2.5-pro',
    usedTokens: 642800,
    savedTokens: 389400,
    estimatedCostUsd: 1.842,
    savedCostUsd: 1.296,
    cacheHitTokens: 356000,
    commandCount: 48,
  },
  {
    id: 'demo-proj-2',
    isDemo: true,
    name: 'DeepSeek Research Pipeline',
    slug: 'deepseek-research',
    description: 'High-throughput analysis with KV Prefix-Cache alignment',
    tokenBudget: 500000,
    commandLimit: 25000,
    warnThresholdPct: 80,
    enforcementMode: 'hard_stop',
    boosterPreset: 'ultra_a2a',
    defaultProvider: 'deepseek',
    defaultModel: 'deepseek-chat',
    usedTokens: 432500,
    savedTokens: 341200,
    estimatedCostUsd: 0.214,
    savedCostUsd: 0.312,
    cacheHitTokens: 288000,
    commandCount: 62,
  },
  {
    id: 'demo-proj-3',
    isDemo: true,
    name: 'Video Studio Agent',
    slug: 'video-studio-agent',
    description: 'Draft-First keyframe & 480p pre-sampling pipeline',
    tokenBudget: 300000,
    commandLimit: 15000,
    warnThresholdPct: 75,
    enforcementMode: 'warn',
    boosterPreset: 'balanced',
    defaultProvider: 'claude',
    defaultModel: 'claude-3-7-sonnet-latest',
    usedTokens: 118400,
    savedTokens: 61800,
    estimatedCostUsd: 0.725,
    savedCostUsd: 0.418,
    cacheHitTokens: 64200,
    commandCount: 29,
  },
];

const DEMO_LOGS = [
  {
    id: 'demo-log-1',
    projectId: 'demo-proj-1',
    projectName: 'Antigravity Core Agent',
    commandTitle: 'Distill 14 route files before auth middleware refactor',
    commandType: 'code_explore',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    rawInputTokens: 28400,
    boostedInputTokens: 9650,
    outputTokens: 2140,
    savedTokens: 18750,
    cacheHitTokens: 5800,
    boosterPreset: 'turbo',
    techniquesApplied: ['Agent Code Distiller', 'KV Prefix-Cache Aligner'],
    costUsd: 0.0281,
    savedCostUsd: 0.0294,
    latencyMs: 540,
    estimatedTimeSavedMs: 390,
    status: 'boosted',
    createdAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
  },
  {
    id: 'demo-log-2',
    projectId: 'demo-proj-2',
    projectName: 'DeepSeek Research Pipeline',
    commandTitle: 'Subagent @A2A/1 handoff for Q4 competitive synthesis',
    commandType: 'agent_handoff',
    provider: 'deepseek',
    model: 'deepseek-chat',
    rawInputTokens: 16200,
    boostedInputTokens: 5120,
    outputTokens: 1480,
    savedTokens: 11080,
    cacheHitTokens: 3400,
    boosterPreset: 'ultra_a2a',
    techniquesApplied: ['Semantic Filler Pruner', 'Ultra @A2A/1 Protocol'],
    costUsd: 0.0024,
    savedCostUsd: 0.0046,
    latencyMs: 280,
    estimatedTimeSavedMs: 210,
    status: 'warned',
    createdAt: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
  },
  {
    id: 'demo-log-3',
    projectId: 'demo-proj-3',
    projectName: 'Video Studio Agent',
    commandTitle: 'Distill 800-line crash stacktrace & isolate upstream timeout',
    commandType: 'tool_output',
    provider: 'claude',
    model: 'claude-3-7-sonnet-latest',
    rawInputTokens: 19800,
    boostedInputTokens: 4320,
    outputTokens: 1150,
    savedTokens: 15480,
    cacheHitTokens: 2600,
    boosterPreset: 'turbo',
    techniquesApplied: ['Log & Stacktrace Distiller', 'KV Prefix-Cache Verified'],
    costUsd: 0.0231,
    savedCostUsd: 0.0492,
    latencyMs: 490,
    estimatedTimeSavedMs: 360,
    status: 'boosted',
    createdAt: new Date(Date.now() - 1000 * 60 * 74).toISOString(),
  },
];

const DEMO_WORKBENCH_TEXT = [
  'Hello! Could you please help review our checkout module latency?',
  'It is important to note that we need to verify session expiry handling.',
  'Basically, please suggest database index improvements and caching steps. Thank you!',
].join('\n');

const SAMPLE_AGENT_CODE = [
  'import express from "express";',
  'import fs from "node:fs";',
  '',
  'export async function inspectWorkspaceFiles(paths) {',
  '  console.log("Inspecting files:", paths.length);',
  '  const summaries = [];',
  '  for (const filePath of paths) {',
  '    const raw = fs.readFileSync(filePath, "utf8");',
  '    const lines = raw.split("\\n").length;',
  '    summaries.push({ filePath, lines, bytes: raw.length });',
  '  }',
  '  return summaries;',
  '}',
].join('\n');

const SAMPLE_REPO_TREE = [
  'node_modules/express/index.js',
  '.git/HEAD',
  'dist/bundle.js',
  'package-lock.json',
  'src/core/tokenizer.mjs',
  'src/core/booster.mjs',
  'src/core/agent-booster.mjs',
  'src/core/media-booster.mjs',
  'server.js',
].join('\n');

const CONSOLE_MODES = {
  off: {
    label: 'Standby',
    targetPct: 0,
    color: '#64748b',
    grad: 'url(#arcGradAgent)',
    desc: 'Live monitor active · Turns RED above 10,000 tokens.',
  },
  text: {
    label: 'Text Boost',
    targetPct: 48,
    color: '#10b981',
    grad: 'url(#arcGradText)',
    desc: 'Text Boost active: 5-Stage Pruner + KV Prefix-Cache alignment.',
  },
  media: {
    label: 'Media Boost',
    targetPct: 72,
    color: '#06b6d4',
    grad: 'url(#arcGradMedia)',
    desc: 'Media Boost active: 480p 2fps pre-sampler + Draft-First + Max-2 retry cap.',
  },
  agent: {
    label: 'Agent Boost',
    targetPct: 68,
    color: '#10b981',
    grad: 'url(#arcGradAgent)',
    desc: 'Agent Boost active: Code Distiller + Diff Deltas + Loop Circuit Breaker.',
  },
};

const state = {
  user: null,
  view: 'console',
  ghostVisible: false,
  modes: { text: false, media: false, agent: false },
  activeAgents: 0,
  liveTokens: 0,
  rawRequestTokens: 0,
  lastReductionPct: 0,
  latencyBeforeMs: 0,
  latencyAfterMs: 0,
  latencyMode: 'idle',
  connectedProvider: 'antigravity',
  connectedModel: 'antigravity-agent',
  connectedModelName: 'Antigravity',
  isConnected: true,
  hasActiveWorkload: false,
  syncSource: 'antigravity',
  sessionSavedTokens: 0,
  sessionSavedCostUsd: 0,
  sessionStack: [],
  serverStack: [],
  displayPct: 0,
  targetPct: 0,
  gaugeMode: 'idle',
  animFrame: null,
  providersCatalog: {},
  projects: [...DEMO_PROJECTS],
  logs: [...DEMO_LOGS],
  boosterRuns: [],
  activeBoosterPreset: 'turbo',
  activeAgentAction: 'distill_code',
  lastBoostResult: null,
  pluginFiles: [],
  activePluginFileKey: 'plugin.json',
  unsubFirestore: null,
};

const $ = (id) => document.getElementById(id);

/**
 * Pure safe DOM element builder using createElement + textContent.
 */
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'onClick') node.addEventListener('click', v);
    else if (k === 'value') node.value = String(v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function replaceContent(container, ...nodes) {
  container.replaceChildren(...nodes.flat().filter(Boolean));
}

function fmtNum(n) {
  return Math.round(Number(n || 0)).toLocaleString('en-US');
}

function fmtCompact(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return String(Math.round(v));
}

function fmtUsd(n) {
  const val = Number(n || 0);
  return val < 0.01 && val > 0 ? `$${val.toFixed(5)}` : `$${val.toFixed(2)}`;
}

function showToast(msg, isError = false) {
  const toast = h('div', { className: isError ? 'toast error' : 'toast' }, msg);
  $('toastContainer').appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

function showAuthBannerNodes(nodes, type = 'info') {
  const banner = $('authNoticeBanner');
  banner.className = `banner banner-${type}`;
  replaceContent(banner, nodes);
  banner.classList.remove('hidden');
}

function hideAuthBanner() {
  $('authNoticeBanner').classList.add('hidden');
}

// ===== CONSOLE GAUGE, MULTI-MODE SYNC, LATENCY BAR & >10K RED ALERT =====

function getEnabledModeNames() {
  const out = [];
  if (state.modes.text) out.push('Text');
  if (state.modes.media) out.push('Media');
  if (state.modes.agent) out.push('Agent');
  return out;
}

function getExactReductionPct() {
  if (state.rawRequestTokens <= 0) return 0;
  const saved = Math.max(0, state.rawRequestTokens - state.liveTokens);
  return Number(((saved / state.rawRequestTokens) * 100).toFixed(1));
}

function fmtPct(val) {
  const num = Number(val || 0);
  if (num <= 0) return '0%';
  return Number.isInteger(num) ? `-${num}%` : `-${num.toFixed(1)}%`;
}

function fmtLoadPct(val) {
  const num = Number(val || 0);
  if (num <= 0) return '0%';
  return Number.isInteger(num) ? `${num}%` : `${num.toFixed(1)}%`;
}

function getGaugeTarget() {
  const isRed = state.liveTokens > RED_THRESHOLD;
  const exactPct = getExactReductionPct();
  if (isRed) {
    return {
      mode: 'red',
      pct: Math.min(100, Number(((state.liveTokens / 20000) * 100).toFixed(1))),
    };
  }
  if (state.rawRequestTokens > 0 && exactPct > 0) {
    return { mode: 'reduction', pct: exactPct };
  }
  if (state.liveTokens > 0) {
    const loadPct = Math.min(100, Math.max(0.1, Number(((state.liveTokens / RED_THRESHOLD) * 100).toFixed(1))));
    return { mode: 'load', pct: loadPct };
  }
  return { mode: 'idle', pct: 0 };
}

function renderGauge(pctVal, mode = state.gaugeMode) {
  const clamped = Math.max(0, Math.min(100, Number(pctVal || 0)));
  const offset = ARC_LEN * (1 - clamped / 100);
  const angle = -90 + (clamped / 100) * 180;
  const arcEl = $('gaugeArc');
  arcEl.style.strokeDashoffset = offset.toFixed(2);
  arcEl.style.strokeOpacity = clamped <= 0.01 ? '0' : '1';
  $('gaugeNeedle').setAttribute('transform', `rotate(${angle.toFixed(1)} 140 132)`);

  const exactDisplay = Number(clamped.toFixed(1));
  let text = '0%';
  if (mode === 'red') {
    text = `${(state.liveTokens / 1000).toFixed(1)}K`;
  } else if (mode === 'reduction') {
    text = fmtPct(exactDisplay);
  } else if (mode === 'load') {
    text = fmtLoadPct(exactDisplay);
  } else {
    text = exactDisplay <= 0 ? '0%' : fmtLoadPct(exactDisplay);
  }
  $('gaugePct').textContent = text;
  $('ghostPct').textContent = mode === 'red' ? 'RED ALERT' : text;
}

function animateGaugeTo(targetPct, gaugeMode) {
  const nextPct = Math.max(0, Math.min(100, Number(targetPct || 0)));
  const sameTarget = Math.abs(nextPct - state.targetPct) < 0.05 && gaugeMode === state.gaugeMode;
  if (sameTarget) {
    renderGauge(state.displayPct, gaugeMode);
    return;
  }

  state.targetPct = nextPct;
  state.gaugeMode = gaugeMode;
  if (state.animFrame) cancelAnimationFrame(state.animFrame);
  const startVal = state.displayPct;
  const startTime = performance.now();

  function tick(now) {
    const t = Math.min(1, (now - startTime) / 420);
    const eased = 1 - Math.pow(1 - t, 3);
    state.displayPct = startVal + (nextPct - startVal) * eased;
    renderGauge(state.displayPct, state.gaugeMode);
    if (t < 1) {
      state.animFrame = requestAnimationFrame(tick);
    } else {
      state.displayPct = nextPct;
      renderGauge(state.displayPct, state.gaugeMode);
      state.animFrame = null;
    }
  }
  state.animFrame = requestAnimationFrame(tick);
}

function syncLatencyBarUI() {
  const before = Math.max(0, Math.round(state.latencyBeforeMs || 0));
  const after = Math.max(0, Math.round(state.latencyAfterMs || 0));
  const savedMs = Math.max(0, before - after);
  const savedPct = before > 0 ? Number(((savedMs / before) * 100).toFixed(1)) : 0;

  $('latencyMsRaw').textContent = `${fmtNum(before)} ms`;
  $('latencyMsBoosted').textContent = `${fmtNum(after)} ms`;

  const srcPill = $('latencySourcePill');
  if (before === 0 || state.latencyMode === 'idle') {
    srcPill.textContent = 'Idle';
    srcPill.className = 'latency-delta-badge idle';
    $('latencyBarRaw').style.width = '0%';
    $('latencyBarBoosted').style.width = '0%';
    $('latencyDeltaBadge').textContent = '0 ms';
    $('latencyDeltaBadge').className = 'latency-delta-badge idle num-metric';
  } else {
    const isLive = state.latencyMode === 'live_measured';
    srcPill.textContent = isLive ? 'Live Measured' : 'Est. Prefill';
    srcPill.className = isLive ? 'latency-delta-badge' : 'latency-delta-badge idle';
    $('latencyBarRaw').style.width = '100%';
    const boostedWidth = Math.max(4, Math.min(100, Number(((after / before) * 100).toFixed(1))));
    $('latencyBarBoosted').style.width = `${boostedWidth}%`;
    if (savedMs > 0) {
      $('latencyDeltaBadge').textContent = `${fmtPct(savedPct)} faster (-${fmtNum(savedMs)} ms)`;
      $('latencyDeltaBadge').className = 'latency-delta-badge num-metric';
    } else {
      $('latencyDeltaBadge').textContent = 'No Boost Active';
      $('latencyDeltaBadge').className = 'latency-delta-badge idle num-metric';
    }
  }
}

function syncSessionSavedUI() {
  const exactPct = getExactReductionPct();
  const ts = state.telemetrySummary || {};
  const syncedSavedTokens = Math.max(Number(ts.totalSavedTokens || 0), state.sessionSavedTokens);
  const syncedSavedCost = Math.max(Number(ts.totalSavedCostUsd || 0), state.sessionSavedCostUsd);
  const stackCount = state.sessionStack.length || state.serverStack.length;

  $('consoleTotalSaved').textContent = `${fmtCompact(syncedSavedTokens)} tk (${fmtUsd(syncedSavedCost)})`;
  $('viewStackBtn').textContent = `View Stack (${stackCount})`;
  if ($('stackDrawer')?.classList.contains('open')) renderStackModal();
  $('shareCardPct').textContent = fmtPct(ts.avgSavedPct || exactPct);
  $('shareCardDetail').textContent =
    `${fmtNum(syncedSavedTokens)} tokens (${fmtUsd(syncedSavedCost)} saved) across active Boost modes`;

  // Update Console Telemetry & Savings Circular Dials
  if ($('consoleKpiUsed')) {
    const RING_CIRC = 226.19;
    const setRing = (id, pctVal) => {
      const el = $(id);
      if (!el) return;
      const clamped = Math.max(0, Math.min(100, Number(pctVal || 0)));
      el.style.strokeDashoffset = (RING_CIRC * (1 - clamped / 100)).toFixed(2);
      el.style.strokeOpacity = clamped <= 0.01 ? '0' : '1';
    };

    const usedTokens = Number(ts.totalUsedTokens || 0);
    const totalCost = Number(ts.totalCostUsd || 0);
    const avgSavedPct = Number(ts.avgSavedPct || 0);
    const cacheRatePct = Number(ts.cacheRatePct || 0);
    const usedRingPct = usedTokens > 0 ? Math.min(100, Math.max(4, (usedTokens / Math.max(RED_THRESHOLD, usedTokens + syncedSavedTokens)) * 100)) : 0;
    const spendRingPct =
      totalCost + syncedSavedCost > 0
        ? Math.min(100, Math.max(4, (syncedSavedCost / (totalCost + syncedSavedCost)) * 100))
        : 0;
    const fmtRingUsd = (n) => {
      const val = Number(n || 0);
      if (val <= 0) return '$0.00';
      return val < 0.01 ? `$${val.toFixed(4)}` : `$${val.toFixed(2)}`;
    };

    $('consoleKpiUsed').textContent = fmtCompact(usedTokens);
    $('consoleKpiCmds').textContent = `${fmtNum(ts.totalCommands || 0)} reqs`;
    setRing('ringUsed', usedRingPct);

    $('consoleKpiSaved').textContent = fmtCompact(syncedSavedTokens);
    replaceContent($('consoleKpiSavedPct'), 'Avg ', h('strong', {}, `${avgSavedPct}%`));
    setRing('ringSaved', avgSavedPct);

    $('consoleKpiCost').textContent = fmtRingUsd(totalCost);
    replaceContent($('consoleKpiCostSaved'), 'Saved ', h('strong', {}, fmtRingUsd(syncedSavedCost)));
    setRing('ringSpend', spendRingPct);

    $('consoleKpiCache').textContent = `${cacheRatePct}%`;
    $('consoleKpiSpeedup').textContent = `${fmtCompact(ts.totalCacheTokens || 0)} cached`;
    setRing('ringCache', cacheRatePct);
  }
}

function syncCockpitUI() {
  const isRed = state.liveTokens > RED_THRESHOLD;
  const enabledList = getEnabledModeNames();
  const hasModes = enabledList.length > 0;
  const exactPct = getExactReductionPct();
  const accent = isRed ? '#f43f5e' : hasModes ? '#10b981' : '#64748b';
  const isOn = hasModes || isRed;
  const formattedLive = `${fmtNum(state.liveTokens)} tk`;

  $('liveAgentsVal').textContent = String(state.activeAgents);
  $('liveTokensVal').textContent = formattedLive;
  $('liveTokensVal').style.color = isRed ? '#f43f5e' : state.liveTokens > 0 ? '#10b981' : 'var(--text-secondary)';

  const modelLabel = state.connectedModelName || state.connectedModel || 'Antigravity';
  const modelSel = $('consoleModelSelect');
  const expectedVal = `${state.connectedProvider}::${state.connectedModel}`;
  if (modelSel && document.activeElement !== modelSel) {
    const hasOpt = Array.from(modelSel.options).some((opt) => opt.value === expectedVal);
    if (hasOpt) modelSel.value = expectedVal;
  }
  $('ghostModelBadge').textContent = modelLabel;
  $('ghostAgents').textContent = `${state.activeAgents} AG`;
  $('ghostTokens').textContent = formattedLive;
  $('ghostTokens').style.color = isRed ? '#f43f5e' : '#10b981';

  const connBtn = $('modelConnectBtn');
  connBtn.classList.toggle('is-connected', state.isConnected);
  connBtn.classList.toggle('is-disconnected', !state.isConnected);
  connBtn.setAttribute('aria-pressed', String(state.isConnected));
  connBtn.title = state.isConnected
    ? `Click to disconnect ${modelLabel} (severs live AI session)`
    : `Click to connect ${modelLabel}`;
  $('connectLabel').textContent = state.isConnected ? 'Connected' : 'Connect';
  $('connectLed').style.backgroundColor = state.isConnected ? '#10b981' : '#f43f5e';
  $('connectLed').style.color = state.isConnected ? '#10b981' : '#f43f5e';
  $('connectLed').classList.toggle('led-pulse', state.isConnected);

  const suffix = isRed ? ' · >10K ALERT' : '';
  $('dashLiveText').textContent = `${state.activeAgents} Agents · ${formattedLive}${suffix}`;
  $('dashLivePill').style.borderColor = isRed ? '#f43f5e' : '';
  $('dashLivePill').style.color = isRed ? '#f43f5e' : '';
  $('dashLiveLed').style.backgroundColor = isRed ? '#f43f5e' : '#10b981';
  $('dashLiveLed').style.color = isRed ? '#f43f5e' : '#10b981';

  $('liveBar').classList.toggle('red-alert-glow', isRed);
  $('ghostPill').classList.toggle('red-alert-glow', isRed);
  $('consoleCard').style.borderColor = isRed ? 'rgba(244, 63, 94, 0.65)' : '';

  const modeSummary = hasModes ? enabledList.join(' + ') : 'Standby';
  $('topStatusLabel').textContent = isRed ? '>10K RED ALERT' : hasModes ? `Active: ${modeSummary}` : 'Standby';
  $('topStatusPill').style.borderColor = isOn ? accent : '';
  $('topStatusPill').style.color = isOn ? accent : '';

  for (const id of ['topStatusLed', 'ghostLed']) {
    $(id).style.backgroundColor = accent;
    $(id).style.color = accent;
    $(id).classList.toggle('led-pulse', isOn);
  }
  const agentActive = state.activeAgents > 0;
  $('agentDot').style.backgroundColor = isRed ? '#f43f5e' : agentActive ? '#06b6d4' : '#64748b';
  $('agentDot').style.color = isRed ? '#f43f5e' : agentActive ? '#06b6d4' : '#64748b';
  $('agentDot').classList.toggle('led-pulse', agentActive || isRed);
  $('topLogoWrap').style.boxShadow = isOn ? `0 0 18px ${accent}55` : 'none';
  $('topLogoWrap').style.borderColor = isOn ? accent : '';

  const gaugeTarget = getGaugeTarget();
  const isLoadMode = gaugeTarget.mode === 'load';
  const arcGrad = isRed
    ? 'url(#arcGradRed)'
    : isLoadMode
      ? 'url(#arcGradLoad)'
      : state.modes.media && !state.modes.text && !state.modes.agent
        ? 'url(#arcGradMedia)'
        : 'url(#arcGradAgent)';
  $('gaugeArc').setAttribute('stroke', arcGrad);
  $('needleTip').setAttribute('fill', isRed ? '#f43f5e' : isLoadMode ? '#f59e0b' : accent);
  $('gaugePct').setAttribute('fill', isRed ? '#f43f5e' : isLoadMode ? '#fbbf24' : '#f1f5f9');

  if (isRed) {
    $('gaugeSub').textContent = 'OVER 10,000 TOKENS · ENABLE BOOST MODES';
  } else if (gaugeTarget.mode === 'reduction') {
    $('gaugeSub').textContent = `MEASURED REDUCTION · ${modeSummary.toUpperCase()}`;
  } else if (isLoadMode) {
    $('gaugeSub').textContent = `LIVE LOAD · ${fmtNum(state.liveTokens)} / 10,000 TK${hasModes ? '' : ' · BOOST OFF'}`;
  } else if (hasModes) {
    $('gaugeSub').textContent = `SYNCED (${modeSummary.toUpperCase()}) · IDLE AT 0 TK`;
  } else {
    $('gaugeSub').textContent = 'Idle · Awaiting AI activity';
  }

  const statusEl = $('consoleStatusLine');
  if (isRed) {
    statusEl.textContent = `RED ALERT (>10,000 tk): Currently ${formattedLive}. Enable Text, Media, or Agent Boost to cut token burn.`;
  } else if (!state.isConnected) {
    statusEl.textContent = `${modelLabel} disconnected · Click Connected toggle above to resume requests.`;
  } else if (state.rawRequestTokens > 0) {
    const savedNow = Math.max(0, state.rawRequestTokens - state.liveTokens);
    statusEl.textContent =
      `Synced (${state.syncSource}) · Raw ${fmtNum(state.rawRequestTokens)} tk -> Live ${formattedLive} (-${fmtNum(savedNow)} tk · ${fmtPct(exactPct)})`;
  } else {
    statusEl.textContent = hasModes
      ? `Synced with Antigravity · Active: ${modeSummary} · Ready at 0 tokens.`
      : 'Synced with Antigravity · Idle at 0 tokens (turns RED above 10,000 tokens).';
  }
  statusEl.style.color = isRed ? '#f43f5e' : '';
  statusEl.style.fontWeight = isRed ? '700' : '';

  const tileColors = { text: '#10b981', media: '#06b6d4', agent: '#6366f1' };
  for (const modeKey of ['text', 'media', 'agent']) {
    const btnId = modeKey === 'text' ? 'btnTextBoost' : modeKey === 'media' ? 'btnMediaBoost' : 'btnAgentBoost';
    const subId = modeKey === 'text' ? 'subTextBoost' : modeKey === 'media' ? 'subMediaBoost' : 'subAgentBoost';
    const b = $(btnId);
    const on = Boolean(state.modes[modeKey]);
    const color = modeKey === 'agent' && isRed ? '#f43f5e' : tileColors[modeKey];
    const highlight = on || (modeKey === 'agent' && isRed);
    b.setAttribute('aria-pressed', String(on));
    b.style.borderColor = highlight ? color : '';
    b.style.boxShadow = highlight ? `0 0 18px ${color}38` : 'none';
    b.style.backgroundColor = on ? `${color}1f` : '';
    $(subId).textContent = on ? 'ON · SYNCED' : 'OFF';
    $(subId).style.color = on ? color : 'var(--text-muted)';
  }

  syncLatencyBarUI();
  syncSessionSavedUI();

  animateGaugeTo(gaugeTarget.pct, gaugeTarget.mode);
}

let telemetryInitialized = false;
const seenStackMap = new Map();

function applyServerTelemetry(data) {
  if (!data || typeof data !== 'object') return;
  if (data.modes) {
    state.modes = {
      text: Boolean(data.modes.text),
      media: Boolean(data.modes.media),
      agent: Boolean(data.modes.agent),
    };
  }
  state.activeAgents = Number(data.activeAgents || 0);
  state.liveTokens = Number(data.liveTokens || 0);
  state.rawRequestTokens = Number(data.rawRequestTokens || 0);
  state.lastReductionPct = Number(data.lastReductionPct || 0);
  state.latencyBeforeMs = Number(data.latencyBeforeMs || 0);
  state.latencyAfterMs = Number(data.latencyAfterMs || 0);
  state.latencyMode = data.latencyMode || (state.latencyBeforeMs > 0 ? 'estimated' : 'idle');
  if (data.telemetrySummary && typeof data.telemetrySummary === 'object') {
    state.telemetrySummary = data.telemetrySummary;
  }
  if (data.connectedProvider) state.connectedProvider = data.connectedProvider;
  if (data.connectedModel) state.connectedModel = data.connectedModel;
  if (data.connectedModelName) state.connectedModelName = data.connectedModelName;
  if (typeof data.isConnected === 'boolean') state.isConnected = data.isConnected;
  state.hasActiveWorkload = Boolean(data.hasActiveWorkload);
  if (data.syncSource) state.syncSource = data.syncSource;

  if (Array.isArray(data.requestStack)) {
    state.serverStack = data.requestStack;
    if (!telemetryInitialized) {
      for (const item of data.requestStack) {
        if (item?.id) {
          seenStackMap.set(item.id, {
            savedTokens: Number(item.savedTokens || 0),
            savedCostUsd: Number(item.savedCostUsd || 0),
          });
        }
      }
      telemetryInitialized = true;
    } else {
      const freshItems = [];
      for (const item of data.requestStack) {
        if (!item?.id) continue;
        const curSaved = Number(item.savedTokens || 0);
        const curCost = Number(item.savedCostUsd || 0);
        if (!seenStackMap.has(item.id)) {
          seenStackMap.set(item.id, { savedTokens: curSaved, savedCostUsd: curCost });
          freshItems.push(item);
        } else {
          const prev = seenStackMap.get(item.id);
          const dSaved = Math.max(0, curSaved - prev.savedTokens);
          const dCost = Math.max(0, curCost - prev.savedCostUsd);
          if (dSaved > 0 || dCost > 0) {
            seenStackMap.set(item.id, { savedTokens: curSaved, savedCostUsd: curCost });
            state.sessionSavedTokens += dSaved;
            state.sessionSavedCostUsd += dCost;
            const existingIdx = state.sessionStack.findIndex((s) => s?.id === item.id);
            if (existingIdx >= 0) {
              state.sessionStack[existingIdx] = item;
            } else {
              state.sessionStack.unshift(item);
            }
          }
        }
      }
      if (freshItems.length > 0) {
        for (const entry of freshItems.reverse()) {
          state.sessionSavedTokens += Number(entry.savedTokens || 0);
          state.sessionSavedCostUsd += Number(entry.savedCostUsd || 0);
          state.sessionStack.unshift(entry);
        }
        if (state.sessionStack.length > 80) state.sessionStack.length = 80;
      }
    }
  }
  syncCockpitUI();
}

// CWE-367 TOCTOU Guard: Monotonic epoch + serialized async mutation queue prevents stale polls
// or concurrent rapid clicks from overwriting newer telemetry/connection state out-of-order.
let telemetryEpoch = 0;
let activeMutations = 0;
let mutationQueue = Promise.resolve();

function runSerializedStateMutation(taskFn) {
  const next = mutationQueue.then(async () => {
    telemetryEpoch += 1;
    activeMutations += 1;
    try {
      return await taskFn();
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
    }
  });
  mutationQueue = next.catch(() => {});
  return next;
}

async function syncFromServerTelemetry() {
  if (activeMutations > 0) return;
  const pollEpoch = telemetryEpoch;
  try {
    const resp = await fetch('/api/telemetry/live');
    if (!resp.ok) return;
    const data = sanitizeClientObject(await resp.json());
    if (activeMutations > 0 || pollEpoch !== telemetryEpoch) return;
    applyServerTelemetry(data);
  } catch {
    // Keep current UI state on transient offline poll
  }
}

function toggleBoostMode(mode) {
  return runSerializedStateMutation(async () => {
    const prevTokens = state.liveTokens;
    const nextModes = { ...state.modes, [mode]: !state.modes[mode] };
    state.modes = nextModes;
    syncCockpitUI();

    try {
      const resp = await fetch('/api/telemetry/modes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...nextModes, syncSource: 'web' }),
      });
      const payload = sanitizeClientObject(await resp.json());
      if (!resp.ok) throw new Error(payload.error || 'Mode sync failed');

      if (payload.telemetry) {
        applyServerTelemetry(payload.telemetry);
      }

      const deltaSaved = Math.max(0, prevTokens - state.liveTokens);
      if (deltaSaved > 0 && payload.evaluation) {
        state.sessionSavedTokens += deltaSaved;
        state.sessionSavedCostUsd += Number(payload.evaluation.savedCostUsd || 0);
        state.sessionStack.unshift({
          id: `sess_${Date.now()}`,
          title: `Enabled ${mode.toUpperCase()} Boost`,
          provider: state.connectedProvider,
          model: state.connectedModel,
          activeModes: getEnabledModeNames(),
          rawTokens: prevTokens,
          boostedTokens: state.liveTokens,
          savedTokens: deltaSaved,
          reductionPct: getExactReductionPct(),
          latencyBeforeMs: state.latencyBeforeMs,
          latencyAfterMs: state.latencyAfterMs,
          latencyMode: state.latencyMode,
          createdAt: new Date().toISOString(),
        });
        syncSessionSavedUI();
        showToast(`${mode.toUpperCase()} Boost ON · Cut -${fmtNum(deltaSaved)} tk (synced with Antigravity)`);
      } else {
        const label = nextModes[mode] ? 'ON' : 'OFF';
        showToast(`${mode.toUpperCase()} Boost ${label} · Synced with Antigravity`);
      }
    } catch (err) {
      showToast(`Sync error: ${err.message}`, true);
    }
  });
}

const PROVIDER_KEY_HINTS = {
  gemini: 'Paste Google Gemini API key (AIza...)',
  claude: 'Paste Anthropic Claude API key (sk-ant-...)',
  deepseek: 'Paste DeepSeek API key (sk-...)',
  qwen: 'Paste Alibaba DashScope (Qwen) API key (sk-...)',
  openai: 'Paste OpenAI API key (sk-...)',
};

function setConnectDrawerOpen(open, errorMsg = '') {
  const drawer = $('connectKeyDrawer');
  if (!drawer) return;
  const errEl = $('connectKeyError');
  if (open) {
    const label = state.connectedModelName || state.connectedModel || state.connectedProvider;
    $('connectDrawerTitle').textContent = `Connect ${label}`;
    const inp = $('connectApiKeyInput');
    inp.placeholder = PROVIDER_KEY_HINTS[state.connectedProvider] || 'Paste provider API key to verify & connect...';
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    setTimeout(() => inp.focus(), 60);
  } else {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    if ($('connectApiKeyInput')) $('connectApiKeyInput').value = '';
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }
}

function selectConsoleModel(provider, model) {
  return runSerializedStateMutation(async () => {
    try {
      const resp = await fetch('/api/telemetry/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'select', provider, model, syncSource: 'web' }),
      });
      const data = sanitizeClientObject(await resp.json());
      if (!resp.ok) throw new Error(data.error || 'Model switch failed');
      applyServerTelemetry(data);
      if (data.isConnected) {
        setConnectDrawerOpen(false);
        showToast(`Active model: ${data.connectedModelName} (Connected)`);
      } else if (provider !== 'antigravity') {
        setConnectDrawerOpen(true);
      } else {
        setConnectDrawerOpen(false);
        showToast(`${data.connectedModelName} is disconnected · Click Connect to resume`);
      }
    } catch (err) {
      showToast(`Model switch error: ${err.message}`, true);
    }
  });
}

function connectActiveModel({ provider = state.connectedProvider, model = state.connectedModel, apiKey = '' } = {}) {
  return runSerializedStateMutation(async () => {
    const submitBtn = $('connectKeySubmitBtn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verifying...';
    }
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers['x-provider-api-key'] = apiKey;
      const resp = await fetch('/api/telemetry/connect', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'connect', provider, model, syncSource: 'web' }),
      });
      const data = sanitizeClientObject(await resp.json());
      if (!resp.ok) {
        if (data.needsApiKey && provider !== 'antigravity') {
          setConnectDrawerOpen(true, data.error || 'Enter your API key to verify and connect.');
        } else {
          setConnectDrawerOpen(provider !== 'antigravity', data.error || 'Live verification failed.');
        }
        showToast(`Connection failed: ${data.error || 'Verification rejected'}`, true);
        return;
      }
      applyServerTelemetry(data);
      setConnectDrawerOpen(false);
      const msNote = Number.isFinite(data.verifiedLatencyMs) && data.verifiedLatencyMs > 0 ? ` · ${data.verifiedLatencyMs} ms` : '';
      showToast(`Connected to ${data.connectedModelName}${msNote}`);
    } catch (err) {
      setConnectDrawerOpen(provider !== 'antigravity', err.message);
      showToast(`Connection error: ${err.message}`, true);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Verify & Connect';
      }
    }
  });
}

function disconnectActiveModel(provider = state.connectedProvider, model = state.connectedModel) {
  return runSerializedStateMutation(async () => {
    try {
      const resp = await fetch('/api/telemetry/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disconnect', provider, model, syncSource: 'web' }),
      });
      const data = sanitizeClientObject(await resp.json());
      if (!resp.ok) throw new Error(data.error || 'Disconnect failed');
      setConnectDrawerOpen(false);
      applyServerTelemetry(data);
      showToast(`Disconnected ${data.connectedModelName} (live AI session severed)`);
    } catch (err) {
      showToast(`Disconnect error: ${err.message}`, true);
    }
  });
}

function renderStackModal() {
  $('stackModalSummary').textContent =
    `Session Saved: ${fmtNum(state.sessionSavedTokens)} tk (${fmtUsd(state.sessionSavedCostUsd)}) · ${state.sessionStack.length} actions in this session`;

  const listEl = $('stackHistoryList');
  const combined = state.sessionStack.length > 0 ? state.sessionStack : state.serverStack;
  if (!combined.length) {
    replaceContent(
      listEl,
      h(
        'div',
        { className: 'stack-item', style: { textAlign: 'center', color: 'var(--text-secondary)' } },
        'No saved requests yet. Toggle Text, Media, or Agent Boost, or run an Antigravity task, to record real token savings.'
      )
    );
    return;
  }

  const label = state.sessionStack.length > 0 ? 'Current Session Stack' : 'Recent Synced History Stack';
  const nodes = [
    h('div', { style: { fontSize: '11.5px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '2px' } }, label),
    ...combined.map((item) => {
      const modesLabel =
        Array.isArray(item.activeModes) && item.activeModes.length
          ? item.activeModes.join(' + ').toUpperCase()
          : 'NO BOOST';
      const latSaved = Math.max(0, Number(item.latencyBeforeMs || 0) - Number(item.latencyAfterMs || 0));
      return h(
        'div',
        { className: 'stack-item' },
        h(
          'div',
          { className: 'stack-item-top' },
          h('strong', {}, item.title || 'AI Request'),
          h(
            'span',
            { className: 'num-metric', style: { color: item.savedTokens > 0 ? 'var(--emerald)' : 'var(--text-secondary)', fontWeight: '700' } },
            item.savedTokens > 0 ? `-${fmtNum(item.savedTokens)} tk (-${item.reductionPct || 0}%)` : '0 tk saved'
          )
        ),
        h(
          'div',
          { className: 'num-metric', style: { color: 'var(--text-secondary)', fontSize: '11.5px' } },
          `${item.model || 'gemini-2.5-flash'} · [${modesLabel}] · ${fmtNum(item.rawTokens)} -> ${fmtNum(item.boostedTokens)} tk · Latency -${fmtNum(latSaved)} ms`
        )
      );
    }),
  ];
  replaceContent(listEl, nodes);
}

function setPrimaryView(view) {
  state.view = view;
  $('consoleStage').classList.toggle('hidden', view !== 'console');
  $('dashboardStage').classList.toggle('hidden', view !== 'dashboard');
  $('viewModeToggleBtn').textContent = view === 'console' ? 'Dashboard' : 'Mini Console';
}

function toggleGhostHud(force = null) {
  state.ghostVisible = force === null ? !state.ghostVisible : Boolean(force);
  $('ghostHudDock').classList.toggle('hidden', !state.ghostVisible);
  $('ghostHudToggleBtn').textContent = state.ghostVisible ? 'Hide Ghost HUD' : 'Ghost HUD';
}

function switchDashTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

// ===== DASHBOARD & FIRESTORE SAFE DOM RENDERING =====

function populateModelSelect(providerSelectId, modelSelectId, preferredModel = null) {
  const providerId = $(providerSelectId).value;
  const models = state.providersCatalog[providerId]?.models || [];
  const select = $(modelSelectId);
  const options = models.map((m) =>
    h('option', { value: m.id }, `${m.name} ($${m.inputPer1M}/1M in)`)
  );
  replaceContent(select, options);
  if (preferredModel && models.some((m) => m.id === preferredModel)) {
    select.value = preferredModel;
  }
}

function getAggregateStats() {
  const projects = state.projects;
  const totalUsed = projects.reduce((s, p) => s + (p.usedTokens || 0), 0);
  const totalSaved = projects.reduce((s, p) => s + (p.savedTokens || 0), 0);
  const totalCache = projects.reduce((s, p) => s + (p.cacheHitTokens || 0), 0);
  const totalCost = projects.reduce((s, p) => s + (p.estimatedCostUsd || 0), 0);
  const totalSavedCost = projects.reduce((s, p) => s + (p.savedCostUsd || 0), 0);
  const totalCmds = projects.reduce((s, p) => s + (p.commandCount || 0), 0) || state.logs.length;
  const totalRaw = totalUsed + totalSaved;
  const avgSavedPct = totalRaw > 0 ? Number(((totalSaved / totalRaw) * 100).toFixed(1)) : 0;
  const cacheRate = totalUsed > 0 ? Number(Math.min(95, (totalCache / totalUsed) * 100).toFixed(1)) : 0;
  return { totalUsed, totalSaved, totalCache, totalCost, totalSavedCost, totalCmds, avgSavedPct, cacheRate };
}

function renderAll() {
  renderDashboard();
  renderProjectSelectors();
  renderBudgetManager();
  renderSavedBoosterRuns();
}

function renderDashboard() {
  const stats = getAggregateStats();
  $('tabBadgeProjects').textContent = String(state.projects.length);
  $('tabBadgeLogs').textContent = String(state.logs.length);

  $('kpiUsedTokens').textContent = fmtNum(stats.totalUsed);
  $('kpiCommandCount').textContent = `${fmtNum(stats.totalCmds)} commands · ${state.projects.length} projects`;
  $('kpiSavedTokens').textContent = fmtNum(stats.totalSaved);
  replaceContent($('kpiSavedPct'), 'Average ', h('strong', {}, `${stats.avgSavedPct}%`), ' saved');
  $('kpiNetCost').textContent = fmtUsd(stats.totalCost);
  replaceContent($('kpiCostSaved'), 'Saved ', h('strong', {}, fmtUsd(stats.totalSavedCost)));
  $('kpiCacheRate').textContent = `${stats.cacheRate}%`;
  $('kpiSpeedupMeta').textContent = `${fmtCompact(stats.totalCache)} cached · ~${Math.round(stats.avgSavedPct * 0.7 + 10)}% faster TTFT`;
  syncSessionSavedUI();

  // Per-project list
  const projBox = $('dashboardProjectsList');
  if (!state.projects.length) {
    replaceContent(
      projBox,
      h('div', { style: { color: 'var(--text-secondary)', fontSize: '13px' } }, 'No projects yet — click "+ Seed Demo" or create one under Budgets.')
    );
  } else {
    const projectNodes = state.projects.map((p) => {
      const pct = p.tokenBudget > 0 ? Math.min(100, (p.usedTokens / p.tokenBudget) * 100) : 0;
      const barClass = pct >= 100 ? 'progress-fill danger' : pct >= (p.warnThresholdPct || 80) ? 'progress-fill warn' : 'progress-fill';
      const modeClass =
        p.enforcementMode === 'hard_stop'
          ? 'badge badge-rose'
          : p.enforcementMode === 'auto_boost'
            ? 'badge badge-emerald'
            : 'badge badge-amber';
      const provColor = PROVIDER_META[p.defaultProvider]?.color || '#06b6d4';

      return h(
        'div',
        { className: 'project-item' },
        h(
          'div',
          { className: 'project-item-top' },
          h(
            'div',
            { className: 'project-name' },
            h('span', { className: 'provider-dot', style: { background: provColor } }),
            p.name,
            p.isDemo ? h('span', { className: 'badge badge-indigo' }, 'Demo') : null
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            h('span', { className: 'badge badge-cyan' }, p.boosterPreset),
            h('span', { className: modeClass }, p.enforcementMode)
          )
        ),
        h(
          'div',
          { className: 'progress-track' },
          h('div', { className: barClass, style: { width: `${pct.toFixed(1)}%` } })
        ),
        h(
          'div',
          { className: 'project-meta-row num-metric' },
          h('span', {}, `${fmtNum(p.usedTokens)} / ${fmtNum(p.tokenBudget)} tk (${pct.toFixed(1)}%)`),
          h('span', { style: { color: 'var(--emerald)' } }, `Saved ${fmtNum(p.savedTokens)} tk · ${fmtUsd(p.savedCostUsd)}`)
        )
      );
    });
    replaceContent(projBox, projectNodes);
  }

  // Provider breakdown
  const provTotals = { gemini: 0, openai: 0, claude: 0, deepseek: 0 };
  for (const log of state.logs) {
    if (provTotals[log.provider] !== undefined) {
      provTotals[log.provider] += (log.boostedInputTokens || 0) + (log.outputTokens || 0);
    }
  }
  if (Object.values(provTotals).reduce((a, b) => a + b, 0) === 0) {
    for (const p of state.projects) {
      if (provTotals[p.defaultProvider] !== undefined) provTotals[p.defaultProvider] += p.usedTokens || 0;
    }
  }
  const grandProv = Object.values(provTotals).reduce((a, b) => a + b, 0) || 1;
  const provNodes = Object.entries(PROVIDER_META).map(([pid, meta]) => {
    const val = provTotals[pid] || 0;
    const pct = ((val / grandProv) * 100).toFixed(1);
    return h(
      'div',
      { className: 'provider-bar-row' },
      h(
        'div',
        { className: 'provider-bar-head' },
        h(
          'span',
          {},
          h('span', { className: 'provider-dot', style: { background: meta.color, marginRight: '6px' } }),
          meta.name
        ),
        h('span', { className: 'num-metric' }, `${fmtNum(val)} tk (${pct}%)`)
      ),
      h(
        'div',
        { className: 'progress-track', style: { height: '7px' } },
        h('div', { className: 'progress-fill', style: { width: `${pct}%`, background: meta.color } })
      )
    );
  });
  replaceContent($('providerBreakdownBox'), provNodes);

  // Usage table
  const fProj = $('filterProject').value;
  const fProv = $('filterProvider').value;
  const filtered = state.logs.filter(
    (l) => (fProj === 'all' || l.projectId === fProj) && (fProv === 'all' || l.provider === fProv)
  );

  if (!filtered.length) {
    replaceContent(
      $('usageTableBody'),
      h(
        'tr',
        {},
        h(
          'td',
          { colspan: '7', style: { textAlign: 'center', color: 'var(--text-secondary)', padding: '22px' } },
          'No usage logs match this filter. Run a request in AI Gateway to record live telemetry.'
        )
      )
    );
    return;
  }

  const rows = filtered.slice(0, 50).map((l) => {
    const provColor = PROVIDER_META[l.provider]?.color || '#06b6d4';
    const pctSaved = l.rawInputTokens > 0 ? Math.round((l.savedTokens / l.rawInputTokens) * 100) : 0;
    const badgeClass =
      l.status === 'blocked'
        ? 'badge badge-rose'
        : l.status === 'warned'
          ? 'badge badge-amber'
          : l.status === 'boosted'
            ? 'badge badge-emerald'
            : 'badge badge-cyan';

    return h(
      'tr',
      {},
      h(
        'td',
        {},
        h('div', { style: { fontWeight: '600' } }, l.commandTitle),
        h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, `${l.commandType} · ${l.boosterPreset}`)
      ),
      h('td', {}, l.projectName),
      h(
        'td',
        { className: 'mono', style: { fontSize: '12px' } },
        h('span', { className: 'provider-dot', style: { background: provColor, marginRight: '5px' } }),
        l.model
      ),
      h(
        'td',
        { className: 'num-metric', style: { fontSize: '12px' } },
        `${fmtNum(l.rawInputTokens)} -> `,
        h('strong', {}, fmtNum(l.boostedInputTokens)),
        h('span', { style: { color: 'var(--text-muted)' } }, ` +${fmtNum(l.outputTokens)} out`)
      ),
      h(
        'td',
        { className: 'num-metric', style: { color: 'var(--emerald)', fontWeight: '700' } },
        `-${fmtNum(l.savedTokens)} (${pctSaved}%)`
      ),
      h(
        'td',
        { className: 'num-metric', style: { fontSize: '12px' } },
        fmtUsd(l.costUsd),
        h('div', { style: { fontSize: '11px', color: 'var(--emerald)' } }, `-${fmtUsd(l.savedCostUsd)}`)
      ),
      h('td', {}, h('span', { className: badgeClass }, l.status))
    );
  });
  replaceContent($('usageTableBody'), rows);
}

function renderProjectSelectors() {
  const prevFilter = $('filterProject').value;
  const prevSim = $('simProjectSelect').value;
  const prevGw = $('gwProject').value;

  const filterOpts = [
    h('option', { value: 'all' }, 'All Projects'),
    ...state.projects.map((p) => h('option', { value: p.id }, p.name)),
  ];
  replaceContent($('filterProject'), filterOpts);
  if ([...$('filterProject').options].some((o) => o.value === prevFilter)) {
    $('filterProject').value = prevFilter;
  }

  const makeProjOpts = () =>
    state.projects.length
      ? state.projects.map((p) =>
          h('option', { value: p.id }, `${p.name} (${fmtCompact(p.usedTokens)} / ${fmtCompact(p.tokenBudget)})`)
        )
      : [h('option', { value: '' }, '-- No projects --')];

  replaceContent($('simProjectSelect'), makeProjOpts());
  replaceContent($('gwProject'), makeProjOpts());
  if ([...$('simProjectSelect').options].some((o) => o.value === prevSim)) $('simProjectSelect').value = prevSim;
  if ([...$('gwProject').options].some((o) => o.value === prevGw)) $('gwProject').value = prevGw;
}

function renderBudgetManager() {
  const box = $('budgetProjectsManager');
  if (!state.projects.length) {
    replaceContent(
      box,
      h('div', { style: { color: 'var(--text-secondary)', fontSize: '13px' } }, 'No projects configured yet. Create your first project above.')
    );
    return;
  }

  const nodes = state.projects.map((p) => {
    const pct = p.tokenBudget > 0 ? ((p.usedTokens / p.tokenBudget) * 100).toFixed(1) : '0.0';
    const editBtn = h('button', {
      className: 'btn btn-secondary btn-sm',
      onClick: () => {
        $('editProjectId').value = p.isDemo ? '' : p.id;
        $('projName').value = p.name;
        $('projSlug').value = p.slug;
        $('projBudget').value = p.tokenBudget;
        $('projCmdLimit').value = p.commandLimit;
        $('projWarnPct').value = p.warnThresholdPct;
        $('projEnforcement').value = p.enforcementMode;
        $('projBooster').value = p.boosterPreset;
        $('projProvider').value = p.defaultProvider;
        populateModelSelect('projProvider', 'projModel', p.defaultModel);
        $('projDesc').value = p.description || '';
        $('budgetFormTitle').textContent = p.isDemo ? `Clone "${p.name}"` : `Edit Budget: ${p.name}`;
        $('resetBudgetFormBtn').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    }, 'Edit Budget');

    const delBtn = !p.isDemo
      ? h('button', {
          className: 'btn btn-danger btn-sm',
          onClick: async () => {
            try {
              await deleteProjectDoc(p.id);
              showToast('Project deleted');
            } catch (err) {
              showToast(`Delete failed: ${err.message}`, true);
            }
          },
        }, 'Delete')
      : null;

    return h(
      'div',
      { className: 'project-item' },
      h(
        'div',
        { className: 'project-item-top' },
        h(
          'div',
          {},
          h(
            'div',
            { className: 'project-name' },
            p.name,
            ' ',
            h('span', { className: 'mono', style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, `(${p.slug})`)
          ),
          h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' } }, p.description || 'No description')
        ),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, editBtn, delBtn)
      ),
      h(
        'div',
        { className: 'project-meta-row num-metric', style: { marginTop: '8px' } },
        h('span', {}, `Cap: ${fmtNum(p.tokenBudget)} | Cmd Limit: ${fmtNum(p.commandLimit)} | Warn: ${p.warnThresholdPct}%`),
        h('span', {}, `Mode: ${p.enforcementMode} | Used: ${pct}%`)
      )
    );
  });
  replaceContent(box, nodes);
}

function renderSavedBoosterRuns() {
  const box = $('savedBoosterRunsList');
  if (!state.boosterRuns.length) {
    replaceContent(
      box,
      h('div', { style: { color: 'var(--text-secondary)', fontSize: '13px' } }, 'No saved benchmarks yet. Run Text Boost above and click "Save Benchmark".')
    );
    return;
  }

  const nodes = state.boosterRuns.slice(0, 12).map((r) =>
    h(
      'div',
      { className: 'project-item' },
      h(
        'div',
        { className: 'project-item-top' },
        h(
          'div',
          { className: 'project-name' },
          r.title,
          h('span', { className: 'badge badge-cyan' }, r.contentType),
          h('span', { className: 'badge badge-indigo' }, r.preset)
        ),
        h(
          'span',
          { className: 'num-metric', style: { color: 'var(--emerald)', fontWeight: '700' } },
          `-${r.compressionPct}% (${fmtNum(r.originalTokens)} -> ${fmtNum(r.compressedTokens)} tk)`
        )
      ),
      h(
        'div',
        { className: 'project-meta-row', style: { marginTop: '5px' } },
        h('span', {}, (r.techniquesApplied || []).join(' · ')),
        h('span', { className: 'num-metric' }, `KV-Cache ${r.prefixCacheScore}/100 · Speedup +${r.estimatedSpeedupPct}%`)
      )
    )
  );
  replaceContent(box, nodes);
}

// ===== WORKBENCH ENGINES =====

async function runTextBoosterLab() {
  const text = $('boosterInput').value;
  if (!text.trim()) return;
  try {
    const resp = await fetch('/api/boost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        preset: state.activeBoosterPreset,
        contentType: 'auto',
        provider: $('boosterProvider').value,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Boost failed');

    state.lastBoostResult = data;
    $('boosterOutput').textContent = data.compressedText;
    $('boostStatSaved').textContent = `-${data.compressionPct}%`;
    $('boostStatTokens').textContent = `${fmtNum(data.originalTokens)} -> ${fmtNum(data.compressedTokens)} tk`;
    $('boostStatSpeed').textContent = `+${data.estimatedSpeedupPct}%`;
    $('boostStatCache').textContent = `${data.prefixCacheScore}/100`;
    $('boostStatRetention').textContent = `${data.semanticRetentionPct}%`;

    const stageNodes = (data.stageBreakdown || []).map((s) =>
      h(
        'div',
        { style: { marginBottom: '4px' } },
        `• ${s.stage}: `,
        s.delta > 0 ? h('span', { style: { color: 'var(--emerald)' } }, `-${fmtNum(s.delta)} tk`) : s.note || 'verified'
      )
    );
    const router = data.routerRecommendation;
    const routerNode = h(
      'div',
      { style: { marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border)' } },
      h('strong', { style: { color: 'var(--cyan)' } }, 'Smart Router: '),
      h('span', { className: 'mono' }, `${router.provider}/${router.model}`),
      h('div', { style: { fontSize: '12px', marginTop: '2px' } }, router.reason)
    );
    replaceContent($('boostStagesDetail'), [...stageNodes, routerNode]);

    const costNodes = Object.entries(data.costComparison || {}).map(([pid, c]) =>
      h(
        'div',
        { className: 'num-metric', style: { display: 'flex', justifyContent: 'space-between', marginBottom: '5px' } },
        h(
          'span',
          {},
          h('span', { className: 'provider-dot', style: { background: PROVIDER_META[pid]?.color, marginRight: '6px' } }),
          c.modelName
        ),
        h(
          'span',
          {},
          `${fmtUsd(c.beforeUsd)} -> `,
          h('strong', { style: { color: 'var(--emerald)' } }, fmtUsd(c.afterUsd)),
          ` (-${c.savingsPct}%)`
        )
      )
    );
    replaceContent($('boostCostMatrix'), costNodes);
  } catch (err) {
    showToast(`Boost error: ${err.message}`, true);
  }
}

async function runAgentBoostLab() {
  const source = $('agentCodeInput').value;
  if (!source.trim()) return;
  try {
    const resp = await fetch('/api/agent-boost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: state.activeAgentAction, source, level: 'aggressive' }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Agent boost failed');

    if (state.activeAgentAction === 'distill_code') {
      $('agentCodeOutput').textContent = data.distilledCode;
      $('agentBoostSummary').textContent =
        `Code Distilled: ${fmtNum(data.originalTokens)} -> ${fmtNum(data.distilledTokens)} tk (-${data.reductionPct}%) · Removed ${data.stats.commentsRemoved} comments, ${data.stats.logsStripped} debug logs, collapsed ${data.stats.bodiesCollapsed} bodies.`;
    } else {
      $('agentCodeOutput').textContent = data.compactedTree;
      $('agentBoostSummary').textContent =
        `Repo Tree Compacted: ${fmtNum(data.originalTokens)} -> ${fmtNum(data.compactTokens)} tk (-${data.reductionPct}%) · Kept ${data.keptFiles} source files.`;
    }
  } catch (err) {
    showToast(`Agent Boost error: ${err.message}`, true);
  }
}

async function runMediaBoostLab() {
  try {
    const resp = await fetch('/api/media-boost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: $('mediaPromptInput').value,
        mediaType: $('mediaTypeSelect').value,
        resolution: $('mediaResSelect').value,
        durationSec: 8,
      }),
    });
    const res = await resp.json();
    $('mediaBoostOutput').textContent = [
      '=== Compiled Visual Spec ===',
      res.compiledPrompt,
      '',
      '=== Pre-Processing Command (Copy & Run) ===',
      res.ffmpegCommand,
      '',
      '=== Media Estimator (Heuristic) ===',
      `Estimated Before: ${fmtNum(res.totalBeforeTokens)} tokens`,
      `Estimated After: ${fmtNum(res.totalAfterTokens)} tokens (-${res.reductionPct}%)`,
      `Techniques: ${res.techniques.join(' · ')}`,
    ].join('\n');
  } catch (err) {
    showToast(`Media Boost error: ${err.message}`, true);
  }
}

// ===== SHAREABLE WEEKLY SAVINGS CARD PNG =====

function downloadSavingsCardPng() {
  const stats = getAggregateStats();
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 960, 540);
  bg.addColorStop(0, '#071224');
  bg.addColorStop(1, '#091f24');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 540);
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, 920, 500);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '800 32px Inter, system-ui, sans-serif';
  ctx.fillText('Token Manager', 56, 86);
  ctx.fillStyle = '#10b981';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('LOCAL-FIRST · STRUCTURE-PRESERVING · >10K CIRCUIT BREAKER', 56, 124);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.fillText('THIS WEEK I TRIMMED', 56, 206);
  ctx.fillStyle = '#10b981';
  ctx.font = '800 112px Inter, system-ui, sans-serif';
  ctx.fillText(`-${stats.avgSavedPct}%`, 52, 326);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 28px Inter, system-ui, sans-serif';
  ctx.fillText(`${fmtNum(stats.totalSaved)} tokens (${fmtUsd(stats.totalSavedCost)} est. saved)`, 56, 386);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 21px Inter, system-ui, sans-serif';
  ctx.fillText('Text · Media · Agent Boost across Gemini, ChatGPT, Claude & DeepSeek', 56, 466);

  const link = document.createElement('a');
  link.download = 'token-manager-savings-card.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('Downloaded Weekly Savings Card PNG');
}

// ===== PLUGIN BUNDLE =====

async function loadPluginBundle() {
  try {
    const resp = await fetch('/api/plugin/bundle');
    const data = await resp.json();
    state.pluginFiles = data.files || [];
    $('proxyEndpointLabel').textContent = `${window.location.origin}/v1/chat/completions`;
    renderPluginTabs();
  } catch {
    $('pluginFileViewer').textContent = 'Unable to load plugin bundle';
  }
}

function renderPluginTabs() {
  const btns = state.pluginFiles.map((f) =>
    h(
      'button',
      {
        className: f.key === state.activePluginFileKey ? 'pill-btn mono active' : 'pill-btn mono',
        onClick: () => {
          state.activePluginFileKey = f.key;
          renderPluginTabs();
        },
      },
      f.key
    )
  );
  replaceContent($('pluginFileTabs'), btns);
  const current = state.pluginFiles.find((f) => f.key === state.activePluginFileKey) || state.pluginFiles[0];
  $('pluginFileViewer').textContent = current ? current.content : '';
}

// ===== AUTH & SEED =====

function handleAuthError(err) {
  const code = err?.code || '';
  const msg = err?.message || String(err);
  if (
    isEmbeddedPreview() ||
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/unauthorized-domain'
  ) {
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') standaloneUrl.hostname = 'localhost';
    showAuthBannerNodes(
      [
        h('span', {}, `Popup sign-in unavailable here (${code || 'embedded preview'}).`),
        h(
          'a',
          {
            className: 'btn btn-primary btn-sm',
            href: standaloneUrl.toString(),
            target: '_blank',
            rel: 'noopener noreferrer',
          },
          'Open in Browser to Sign In'
        ),
      ],
      'warn'
    );
  } else {
    showToast(`Sign-in error: ${msg}`, true);
  }
}

async function seedStarterWorkspace() {
  try {
    $('seedBtn').disabled = true;
    $('seedBtn').textContent = 'Seeding...';
    for (const demo of DEMO_PROJECTS) {
      const { id: _oldId, isDemo: _d, ...clean } = demo;
      const newProjId = await saveProjectDoc(clean);
      for (const l of DEMO_LOGS.filter((x) => x.projectId === demo.id)) {
        await recordUsageLogDoc({ ...l, projectId: newProjId, projectName: demo.name });
      }
    }
    showToast('Starter projects & usage logs saved to your account');
  } catch (err) {
    showToast(`Seed failed: ${err.message}`, true);
  } finally {
    $('seedBtn').disabled = false;
    $('seedBtn').textContent = '+ Seed Demo';
  }
}

// ===== BOOTSTRAP =====

async function bootstrap() {
  try {
    const resp = await fetch('/api/providers');
    const data = await resp.json();
    state.providersCatalog = data.providers || {};
    populateModelSelect('projProvider', 'projModel');
    populateModelSelect('gwProvider', 'gwModel');
  } catch {}

  loadPluginBundle();

  $('viewModeToggleBtn').addEventListener('click', () => setPrimaryView(state.view === 'console' ? 'dashboard' : 'console'));
  $('backToConsoleBtn').addEventListener('click', () => setPrimaryView('console'));
  $('ghostHudToggleBtn').addEventListener('click', () => toggleGhostHud());
  $('ghostCloseBtn').addEventListener('click', () => toggleGhostHud(false));

  $('btnTextBoost').addEventListener('click', () => toggleBoostMode('text'));
  $('btnMediaBoost').addEventListener('click', () => toggleBoostMode('media'));
  $('btnAgentBoost').addEventListener('click', () => toggleBoostMode('agent'));
  $('ghostAgentBoostBtn').addEventListener('click', () => toggleBoostMode('agent'));

  $('consoleModelSelect').addEventListener('change', (e) => {
    const [provider, model] = String(e.target.value || 'antigravity::antigravity-agent').split('::');
    selectConsoleModel(provider, model);
  });

  $('modelConnectBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.isConnected) {
      disconnectActiveModel(state.connectedProvider, state.connectedModel);
    } else if (state.connectedProvider === 'antigravity') {
      connectActiveModel({ provider: 'antigravity', model: 'antigravity-agent' });
    } else {
      const isOpen = $('connectKeyDrawer')?.classList.contains('open');
      setConnectDrawerOpen(!isOpen);
    }
  });

  $('connectKeyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const apiKey = String($('connectApiKeyInput').value || '').trim();
    if (!apiKey) {
      setConnectDrawerOpen(true, 'Please enter your API key to verify and connect.');
      return;
    }
    connectActiveModel({
      provider: state.connectedProvider,
      model: state.connectedModel,
      apiKey,
    });
  });

  $('connectKeyCancelBtn').addEventListener('click', () => setConnectDrawerOpen(false));

  const setStackOpen = (open) => {
    const drawer = $('stackDrawer');
    if (open) renderStackModal();
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    $('viewStackBtn').setAttribute('aria-expanded', String(open));
  };
  $('viewStackBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    setStackOpen(!$('stackDrawer').classList.contains('open'));
  });
  document.addEventListener('click', (e) => {
    const drawer = $('stackDrawer');
    if (drawer.classList.contains('open') && !drawer.contains(e.target) && !$('viewStackBtn').contains(e.target)) {
      setStackOpen(false);
    }
    const connDrawer = $('connectKeyDrawer');
    if (
      connDrawer &&
      connDrawer.classList.contains('open') &&
      !connDrawer.contains(e.target) &&
      !$('modelConnectBtn').contains(e.target) &&
      !$('consoleModelSelect').contains(e.target)
    ) {
      setConnectDrawerOpen(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setStackOpen(false);
      setConnectDrawerOpen(false);
    }
  });

  $('openProPlanModalBtn').addEventListener('click', () => $('proPlanModal').classList.remove('hidden'));
  $('closeProPlanModalBtn').addEventListener('click', () => $('proPlanModal').classList.add('hidden'));
  $('proDoneBtn').addEventListener('click', () => $('proPlanModal').classList.add('hidden'));
  $('proTryDemoBtn').addEventListener('click', () => {
    $('proPlanModal').classList.add('hidden');
    setPrimaryView('dashboard');
  });
  $('proPlanModal').addEventListener('click', (e) => {
    if (e.target === $('proPlanModal')) $('proPlanModal').classList.add('hidden');
  });

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchDashTab(btn.dataset.tab));
  });
  $('jumpToBudgetBtn').addEventListener('click', () => switchDashTab('budgets'));

  $('workbenchModePills').querySelectorAll('[data-wb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.wb;
      $('workbenchModePills').querySelectorAll('[data-wb]').forEach((b) => b.classList.toggle('active', b === btn));
      ['text', 'agent', 'media'].forEach((k) => $(`wb-${k}`).classList.toggle('hidden', k !== target));
    });
  });

  $('agentActionPills').querySelectorAll('[data-agent-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeAgentAction = btn.dataset.agentAction;
      $('agentActionPills').querySelectorAll('[data-agent-action]').forEach((b) => b.classList.toggle('active', b === btn));
      $('agentCodeInput').value = state.activeAgentAction === 'distill_code' ? SAMPLE_AGENT_CODE : SAMPLE_REPO_TREE;
      runAgentBoostLab();
    });
  });

  $('runBoostBtn').addEventListener('click', runTextBoosterLab);
  $('runAgentBoostLabBtn').addEventListener('click', runAgentBoostLab);
  $('runMediaBoostLabBtn').addEventListener('click', runMediaBoostLab);

  $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeBoosterPreset = btn.dataset.preset;
      $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', b === btn));
      runTextBoosterLab();
    });
  });

  $('saveBoostRunBtn').addEventListener('click', async () => {
    if (!state.lastBoostResult) return;
    try {
      const title = (state.lastBoostResult.originalText || '').split('\n')[0].slice(0, 72) || 'Booster Benchmark';
      const firstReal = state.projects.find((p) => !p.isDemo);
      await saveBoosterRunDoc({ ...state.lastBoostResult, title, projectId: firstReal ? firstReal.id : '' });
      showToast('Benchmark saved to your account');
    } catch (err) {
      handleAuthError(err);
    }
  });

  $('openShareCardBtn').addEventListener('click', () => $('shareModal').classList.remove('hidden'));
  $('closeShareModalBtn').addEventListener('click', () => $('shareModal').classList.add('hidden'));
  $('shareModal').addEventListener('click', (e) => {
    if (e.target === $('shareModal')) $('shareModal').classList.add('hidden');
  });
  $('copyShareTextBtn').addEventListener('click', async () => {
    const s = getAggregateStats();
    const post = `Token Manager trimmed -${s.avgSavedPct}% input tokens (${fmtNum(s.totalSaved)} tk / ${fmtUsd(s.totalSavedCost)} est.) across Gemini, ChatGPT, Claude & DeepSeek.`;
    try {
      await navigator.clipboard.writeText(post);
      showToast('Share text copied to clipboard');
    } catch {
      showToast('Unable to copy automatically', true);
    }
  });
  $('downloadSharePngBtn').addEventListener('click', downloadSavingsCardPng);

  $('filterProject').addEventListener('change', renderDashboard);
  $('filterProvider').addEventListener('change', renderDashboard);
  $('projProvider').addEventListener('change', () => populateModelSelect('projProvider', 'projModel'));
  $('gwProvider').addEventListener('change', () => populateModelSelect('gwProvider', 'gwModel'));

  $('projName').addEventListener('input', () => {
    if (!$('editProjectId').value) {
      $('projSlug').value = $('projName').value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    }
  });

  $('resetBudgetFormBtn').addEventListener('click', () => {
    $('budgetForm').reset();
    $('editProjectId').value = '';
    $('budgetFormTitle').textContent = 'Create / Edit Project Token Budget';
    $('resetBudgetFormBtn').classList.add('hidden');
    populateModelSelect('projProvider', 'projModel');
  });

  $('budgetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const existingId = $('editProjectId').value || null;
    const existingObj = existingId ? state.projects.find((p) => p.id === existingId) : null;
    try {
      $('saveBudgetBtn').disabled = true;
      await saveProjectDoc(
        {
          name: $('projName').value,
          slug: $('projSlug').value || $('projName').value,
          description: $('projDesc').value,
          tokenBudget: Number($('projBudget').value),
          commandLimit: Number($('projCmdLimit').value),
          warnThresholdPct: Number($('projWarnPct').value),
          enforcementMode: $('projEnforcement').value,
          boosterPreset: $('projBooster').value,
          defaultProvider: $('projProvider').value,
          defaultModel: $('projModel').value,
          usedTokens: existingObj?.usedTokens || 0,
          savedTokens: existingObj?.savedTokens || 0,
          estimatedCostUsd: existingObj?.estimatedCostUsd || 0,
          savedCostUsd: existingObj?.savedCostUsd || 0,
          cacheHitTokens: existingObj?.cacheHitTokens || 0,
          commandCount: existingObj?.commandCount || 0,
          createdAt: existingObj?.createdAt,
        },
        existingId
      );
      showToast(existingId ? 'Project budget updated' : 'Project budget created');
      $('resetBudgetFormBtn').click();
    } catch (err) {
      handleAuthError(err);
    } finally {
      $('saveBudgetBtn').disabled = false;
    }
  });

  $('runBudgetSimBtn').addEventListener('click', async () => {
    const proj = state.projects.find((p) => p.id === $('simProjectSelect').value);
    if (!proj) return;
    const resp = await fetch('/api/budget/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        usedTokens: proj.usedTokens,
        tokenBudget: proj.tokenBudget,
        commandLimit: proj.commandLimit,
        warnThresholdPct: proj.warnThresholdPct,
        enforcementMode: proj.enforcementMode,
        boosterPreset: proj.boosterPreset,
        incomingTokens: Number($('simIncomingTokens').value || 0),
      }),
    });
    const res = await resp.json();
    $('budgetSimOutput').textContent = JSON.stringify({ project: proj.name, ...res }, null, 2);
  });

  $('runLoopSimBtn').addEventListener('click', async () => {
    const resp = await fetch('/api/agent-boost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'telemetry',
        activeAgents: Math.max(4, state.activeAgents),
        liveTokens: Math.max(11500, state.liveTokens),
        recentToolFingerprints: ['view_file:server.js', 'view_file:server.js', 'view_file:server.js'],
      }),
    });
    const res = await resp.json();
    $('budgetSimOutput').textContent = JSON.stringify(res, null, 2);
  });

  $('gatewayForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const proj = state.projects.find((p) => p.id === $('gwProject').value) || null;
    const checked = validateClientPromptInput($('gwPrompt').value);
    if (!checked.ok) {
      $('gwOutput').textContent = `[BLOCKED] ${checked.error}`;
      showToast(checked.error, true);
      return;
    }
    const prompt = checked.text;

    $('gwSendBtn').disabled = true;
    $('gwSendBtn').textContent = 'Dispatching...';
    try {
      const headers = { 'Content-Type': 'application/json' };
      const apiKey = $('gwApiKey').value.trim();
      if (apiKey) headers['x-provider-api-key'] = apiKey;

      const resp = await fetch('/api/gateway/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: $('gwProvider').value,
          model: $('gwModel').value,
          prompt,
          boosterPreset: $('gwPreset').value,
          budget: proj
            ? {
                usedTokens: proj.usedTokens,
                tokenBudget: proj.tokenBudget,
                commandLimit: proj.commandLimit,
                warnThresholdPct: proj.warnThresholdPct,
                enforcementMode: proj.enforcementMode,
              }
            : null,
        }),
      });
      const res = await resp.json();
      if (!resp.ok || res.blocked) {
        $('gwOutput').textContent = `[BLOCKED]\n${res.error || res.reason || 'Request rejected'}`;
        showToast(res.error || res.reason || 'Request blocked', true);
      } else {
        $('gwOutput').textContent = [
          res.reply,
          '',
          '--- Token Manager Telemetry ---',
          `Provider: ${res.provider}/${res.model} (${res.simulated ? 'Dry-Run · Est. Prefill' : 'Live API · Measured'})`,
          `Input Tokens: ${res.rawInputTokens} -> ${res.boostedInputTokens} (-${res.savedTokens} saved, -${res.boostResult.compressionPct}%)`,
          `Output: ${res.outputTokens} tk | KV-Cache: ${res.cacheHitTokens} tk | Latency: ${res.latencyMs} ms | Net Cost: ${fmtUsd(res.costUsd)}`,
        ].join('\n');

        if (res.savedTokens > 0) {
          state.sessionSavedTokens += Number(res.savedTokens || 0);
          state.sessionSavedCostUsd += Number(res.savedCostUsd || 0);
          state.sessionStack.unshift({
            id: `gw_${Date.now()}`,
            title: prompt.replace(/\s+/g, ' ').slice(0, 72),
            provider: res.provider,
            model: res.model,
            activeModes: getEnabledModeNames(),
            rawTokens: res.rawInputTokens,
            boostedTokens: res.boostedInputTokens,
            savedTokens: res.savedTokens,
            reductionPct: res.boostResult?.compressionPct || 0,
            latencyBeforeMs: Number(res.latencyMs || 0) + Number(res.estimatedTimeSavedMs || 0),
            latencyAfterMs: Number(res.latencyMs || 0),
            latencyMode: res.simulated ? 'estimated' : 'live_measured',
            createdAt: new Date().toISOString(),
          });
        }
        await syncFromServerTelemetry();
      }

      if (state.user && resp.ok) {
        await recordUsageLogDoc(
          {
            projectId: proj && !proj.isDemo ? proj.id : 'general',
            projectName: proj && !proj.isDemo ? proj.name : 'General',
            commandTitle: prompt.replace(/\s+/g, ' ').slice(0, 110),
            commandType: $('gwCommandType').value,
            provider: res.provider || $('gwProvider').value,
            model: res.model || $('gwModel').value,
            rawInputTokens: res.rawInputTokens || 0,
            boostedInputTokens: res.boostedInputTokens || 0,
            outputTokens: res.outputTokens || 0,
            savedTokens: res.savedTokens || 0,
            cacheHitTokens: res.cacheHitTokens || 0,
            boosterPreset: res.boosterPreset || $('gwPreset').value,
            techniquesApplied: res.techniquesApplied || [],
            costUsd: res.costUsd || 0,
            savedCostUsd: res.savedCostUsd || 0,
            latencyMs: res.latencyMs || 0,
            estimatedTimeSavedMs: res.estimatedTimeSavedMs || 0,
            status: res.status || 'completed',
          },
          proj
        );
        showToast('Usage telemetry logged to dashboard');
      } else if (resp.ok) {
        showToast('Dry-run complete · Sign in with Google to save logs');
      }
    } catch (err) {
      $('gwOutput').textContent = `Error: ${err.message}`;
      showToast(`Gateway error: ${err.message}`, true);
    } finally {
      $('gwSendBtn').disabled = false;
      $('gwSendBtn').textContent = 'Send via Gateway & Log';
    }
  });

  $('copyPluginFileBtn').addEventListener('click', async () => {
    const current = state.pluginFiles.find((f) => f.key === state.activePluginFileKey);
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.content);
      showToast(`Copied ${current.key}`);
    } catch {
      showToast('Unable to copy automatically', true);
    }
  });

  $('seedBtn').addEventListener('click', seedStarterWorkspace);
  $('authBtn').addEventListener('click', async () => {
    if (state.user) {
      await signOutUser();
      showToast('Signed out');
    } else {
      try {
        await signInWithGoogle();
      } catch (err) {
        handleAuthError(err);
      }
    }
  });

  $('boosterInput').value = DEMO_WORKBENCH_TEXT;
  $('agentCodeInput').value = SAMPLE_AGENT_CODE;
  renderAll();
  syncCockpitUI();
  await syncFromServerTelemetry();
  runTextBoosterLab();
  runAgentBoostLab();

  // Poll real server & Antigravity state every 3s (zero synthetic random drift)
  setInterval(syncFromServerTelemetry, 3000);

  try {
    await initFirebaseClient();
    subscribeAuth((user) => {
      state.user = user;
      state.unsubFirestore?.();
      state.unsubFirestore = null;

      if (user) {
        hideAuthBanner();
        $('syncStatusText').textContent = `Synced · ${user.email || 'Signed in'}`;
        $('authBtn').textContent = 'Sign Out';
        $('authBtn').className = 'btn btn-secondary btn-sm';

        state.unsubFirestore = subscribeUserData(user, {
          onProjects: (items) => {
            state.projects = items;
            $('seedBtn').classList.toggle('hidden', items.length > 0);
            renderAll();
          },
          onLogs: (items) => {
            state.logs = items;
            renderDashboard();
          },
          onRuns: (items) => {
            state.boosterRuns = items;
            renderSavedBoosterRuns();
          },
          onError: (err) => showToast(`Sync error: ${err.message}`, true),
        });
      } else {
        $('syncStatusText').textContent = 'Preview Mode · Sign in to sync';
        $('authBtn').textContent = 'Sign in with Google';
        $('authBtn').className = 'btn btn-primary btn-sm';
        $('seedBtn').classList.add('hidden');
        state.projects = [...DEMO_PROJECTS];
        state.logs = [...DEMO_LOGS];
        state.boosterRuns = [];
        renderAll();
      }
    });
  } catch (err) {
    console.warn('Auth initialization skipped:', err);
  }
}

bootstrap();
