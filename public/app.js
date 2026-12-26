// Token Manager (Local-First MIT Edition) — Unprivileged Browser DOM Controller.
// Pure document.createElement + textContent rendering; zero filesystem, shell, or tool-execution privileges.

const ARC_LEN = 320.44;
const RED_THRESHOLD = 10000;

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
};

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

const WORKLOAD_PRESETS = {
  text: {
    prompt: [
      'Hello! Could you please help me carefully analyze the checkout API latency and session expiration middleware in /src/api/auth.ts?',
      'It is very important to note that we need to review every database query, caching header, and retry loop in detail.',
      'Basically, please summarize the root cause and recommend concrete indexing and KV-cache improvements. Thank you very much!',
    ].join('\n'),
    mediaType: 'none',
    codeSnippet: '',
  },
  media: {
    prompt: 'Create a cinematic studio product launch showcase video with crisp lighting, smooth camera orbit, and clean minimalist typography.',
    mediaType: 'video',
    resolution: '1080p',
    durationSec: 8,
    codeSnippet: '',
  },
  agent: {
    prompt: [
      'Hello team! Please inspect the multi-agent service module and video preview pipeline across our workspace files.',
      'Basically, we want to understand why token usage exceeded 10,000 tokens during code review and media storyboard generation.',
      'Please summarize exported symbols, error handlers, and frame-sampling savings without losing critical paths.',
    ].join('\n'),
    mediaType: 'video',
    resolution: '1080p',
    durationSec: 12,
    codeSnippet: [SAMPLE_AGENT_CODE, SAMPLE_AGENT_CODE, SAMPLE_AGENT_CODE, SAMPLE_AGENT_CODE].join('\n\n'),
  },
};

const state = {
  view: 'console',
  ghostVisible: false,
  modes: { text: false, media: false, agent: false },
  activeAgents: 0,
  liveTokens: 0,
  rawRequestTokens: 0,
  lastReductionPct: 0,
  latencyBeforeMs: 0,
  latencyAfterMs: 0,
  connectedProvider: 'gemini',
  connectedModel: 'gemini-2.5-flash',
  connectedModelName: 'Gemini 2.5 Flash',
  isConnected: true,
  hasActiveWorkload: false,
  syncSource: 'antigravity',
  selectedWorkload: 'text',
  sessionSavedTokens: 0,
  sessionSavedCostUsd: 0,
  sessionStack: [],
  serverStack: [],
  displayPct: 0,
  animFrame: null,
  providersCatalog: {},
  projects: [],
  logs: [],
  boosterRuns: [],
  activeBoosterPreset: 'turbo',
  activeAgentAction: 'distill_code',
  lastBoostResult: null,
  pluginFiles: [],
  activePluginFileKey: 'plugin.json',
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
  setTimeout(() => toast.remove(), 3800);
}

// ===== Gauge, Multi-Mode Sync, Latency Bar & >10K RED ALERT =====

function getEnabledModeNames() {
  const out = [];
  if (state.modes.text) out.push('Text');
  if (state.modes.media) out.push('Media');
  if (state.modes.agent) out.push('Agent');
  return out;
}

function renderGauge(pctVal) {
  const clamped = Math.max(0, Math.min(100, pctVal));
  const offset = ARC_LEN * (1 - clamped / 100);
  const angle = -90 + (clamped / 100) * 180;
  $('gaugeArc').style.strokeDashoffset = offset.toFixed(2);
  $('gaugeNeedle').style.transform = `rotate(${angle.toFixed(1)}deg)`;

  const rounded = Math.round(clamped);
  const isRed = state.liveTokens > RED_THRESHOLD;
  $('gaugePct').textContent = isRed
    ? `${(state.liveTokens / 1000).toFixed(1)}K`
    : rounded > 0
      ? `-${rounded}%`
      : '0%';
  $('ghostPct').textContent = isRed ? 'RED ALERT' : rounded > 0 ? `-${rounded}%` : '0%';
}

function animateGaugeTo(targetPct) {
  if (state.animFrame) cancelAnimationFrame(state.animFrame);
  const startVal = state.displayPct;
  const startTime = performance.now();

  function tick(now) {
    const t = Math.min(1, (now - startTime) / 420);
    const eased = 1 - Math.pow(1 - t, 3);
    state.displayPct = startVal + (targetPct - startVal) * eased;
    renderGauge(state.displayPct);
    if (t < 1) {
      state.animFrame = requestAnimationFrame(tick);
    } else {
      state.displayPct = targetPct;
      renderGauge(state.displayPct);
    }
  }
  state.animFrame = requestAnimationFrame(tick);
}

function syncLatencyBarUI() {
  const before = Math.max(0, Math.round(state.latencyBeforeMs || 0));
  const after = Math.max(0, Math.round(state.latencyAfterMs || 0));
  const savedMs = Math.max(0, before - after);
  const savedPct = before > 0 ? Math.round((savedMs / before) * 100) : 0;

  $('latencyMsRaw').textContent = `${fmtNum(before)} ms`;
  $('latencyMsBoosted').textContent = `${fmtNum(after)} ms`;

  if (before === 0) {
    $('latencyBarRaw').style.width = '0%';
    $('latencyBarBoosted').style.width = '0%';
    $('latencyDeltaBadge').textContent = 'Idle · 0 ms';
    $('latencyDeltaBadge').className = 'latency-delta-badge idle num-metric';
  } else {
    $('latencyBarRaw').style.width = '100%';
    $('latencyBarBoosted').style.width = `${Math.max(12, Math.round((after / before) * 100))}%`;
    if (savedMs > 0) {
      $('latencyDeltaBadge').textContent = `-${savedPct}% faster (-${fmtNum(savedMs)} ms)`;
      $('latencyDeltaBadge').className = 'latency-delta-badge num-metric';
    } else {
      $('latencyDeltaBadge').textContent = 'No Boost Active';
      $('latencyDeltaBadge').className = 'latency-delta-badge idle num-metric';
    }
  }
}

function syncSessionSavedUI() {
  $('consoleTotalSaved').textContent = `${fmtCompact(state.sessionSavedTokens)} tk (${fmtUsd(state.sessionSavedCostUsd)})`;
  $('viewStackBtn').textContent = `View Stack (${state.sessionStack.length})`;
  $('shareCardPct').textContent = state.lastReductionPct > 0 ? `-${Math.round(state.lastReductionPct)}%` : '0%';
  $('shareCardDetail').textContent =
    `${fmtNum(state.sessionSavedTokens)} tokens (${fmtUsd(state.sessionSavedCostUsd)} saved) in this session`;
}

function syncCockpitUI() {
  const isRed = state.liveTokens > RED_THRESHOLD;
  const enabledList = getEnabledModeNames();
  const hasModes = enabledList.length > 0;
  const accent = isRed ? '#f43f5e' : hasModes ? '#10b981' : '#64748b';
  const isOn = hasModes || isRed;
  const formattedLive = `${fmtNum(state.liveTokens)} tk`;

  $('liveAgentsVal').textContent = String(state.activeAgents);
  $('liveTokensVal').textContent = formattedLive;
  $('liveTokensVal').style.color = isRed ? '#f43f5e' : state.liveTokens > 0 ? '#10b981' : 'var(--text-secondary)';

  $('ghostModelBadge').textContent = state.connectedModelName || state.connectedModel;
  $('ghostAgents').textContent = `${state.activeAgents} AG`;
  $('ghostTokens').textContent = formattedLive;
  $('ghostTokens').style.color = isRed ? '#f43f5e' : '#10b981';

  const selectVal = `${state.connectedProvider}|${state.connectedModel}`;
  const modelSel = $('consoleModelSelect');
  if ([...modelSel.options].some((o) => o.value === selectVal)) {
    modelSel.value = selectVal;
  }

  const connBtn = $('modelConnectBtn');
  connBtn.classList.toggle('is-connected', state.isConnected);
  connBtn.setAttribute('aria-pressed', String(state.isConnected));
  $('connectLabel').textContent = state.isConnected ? 'Connected' : 'Disconnected';
  $('connectLed').style.backgroundColor = state.isConnected ? '#10b981' : '#64748b';
  $('connectLed').style.color = state.isConnected ? '#10b981' : '#64748b';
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

  const arcGrad = isRed
    ? 'url(#arcGradRed)'
    : state.modes.media && !state.modes.text && !state.modes.agent
      ? 'url(#arcGradMedia)'
      : 'url(#arcGradAgent)';
  $('gaugeArc').setAttribute('stroke', arcGrad);
  $('needleTip').setAttribute('fill', accent);
  $('gaugePct').setAttribute('fill', isRed ? '#f43f5e' : '#f1f5f9');

  if (isRed) {
    $('gaugeSub').textContent = 'OVER 10,000 TOKENS · ENABLE BOOST MODES';
  } else if (state.hasActiveWorkload && state.lastReductionPct > 0) {
    $('gaugeSub').textContent = `MEASURED REDUCTION · ${modeSummary.toUpperCase()}`;
  } else if (state.hasActiveWorkload) {
    $('gaugeSub').textContent = 'UNBOOSTED LOAD · TOGGLE MODES TO CUT TOKENS';
  } else if (hasModes) {
    $('gaugeSub').textContent = `SYNCED (${modeSummary.toUpperCase()}) · IDLE AT 0 TK`;
  } else {
    $('gaugeSub').textContent = 'Idle · Generate a request to measure';
  }

  const statusEl = $('consoleStatusLine');
  if (isRed) {
    statusEl.textContent = `RED ALERT (>10,000 tk): Currently ${formattedLive}. Enable Text, Media, or Agent Boost to cut token burn.`;
  } else if (!state.isConnected) {
    statusEl.textContent = `${state.connectedModelName} disconnected · Click Connected toggle above to resume requests.`;
  } else if (state.hasActiveWorkload) {
    const savedNow = Math.max(0, state.rawRequestTokens - state.liveTokens);
    statusEl.textContent =
      `Synced (${state.syncSource}) · Raw ${fmtNum(state.rawRequestTokens)} tk -> Live ${formattedLive} (-${fmtNum(savedNow)} tk saved)`;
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

  const targetAngle = isRed
    ? Math.min(98, (state.liveTokens / 14500) * 100)
    : state.hasActiveWorkload
      ? state.lastReductionPct
      : 0;
  animateGaugeTo(targetAngle);
}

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
  if (data.connectedProvider) state.connectedProvider = data.connectedProvider;
  if (data.connectedModel) state.connectedModel = data.connectedModel;
  if (data.connectedModelName) state.connectedModelName = data.connectedModelName;
  if (typeof data.isConnected === 'boolean') state.isConnected = data.isConnected;
  state.hasActiveWorkload = Boolean(data.hasActiveWorkload);
  if (data.syncSource) state.syncSource = data.syncSource;
  if (Array.isArray(data.requestStack)) state.serverStack = data.requestStack;
  syncCockpitUI();
}

async function syncFromServerTelemetry() {
  try {
    const resp = await fetch('/api/telemetry/live');
    if (!resp.ok) return;
    const data = await resp.json();
    applyServerTelemetry(data);
  } catch {}
}

async function toggleBoostMode(mode) {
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
    const payload = await resp.json();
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
        reductionPct: state.lastReductionPct,
        latencyBeforeMs: state.latencyBeforeMs,
        latencyAfterMs: state.latencyAfterMs,
        createdAt: new Date().toISOString(),
      });
      syncSessionSavedUI();
      showToast(`${mode.toUpperCase()} Boost ON · Cut -${fmtNum(deltaSaved)} tk (synced)`);
    } else {
      showToast(`${mode.toUpperCase()} Boost ${nextModes[mode] ? 'ON' : 'OFF'} · Synced`);
    }
  } catch (err) {
    showToast(`Sync error: ${err.message}`, true);
  }
}

async function syncModelConnection(isConnected, provider = state.connectedProvider, model = state.connectedModel) {
  try {
    const resp = await fetch('/api/telemetry/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isConnected, provider, model, syncSource: 'web' }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Connection update failed');
    applyServerTelemetry(data);
    showToast(
      data.isConnected
        ? `Connected to ${data.connectedModelName} (synced)`
        : `Disconnected ${data.connectedModelName}`
    );
  } catch (err) {
    showToast(`Connection error: ${err.message}`, true);
  }
}

async function runConsoleWorkload(e) {
  if (e) e.preventDefault();
  if (!state.isConnected) {
    showToast('Connect an AI model first to generate a request.', true);
    return;
  }

  const preset = WORKLOAD_PRESETS[state.selectedWorkload] || WORKLOAD_PRESETS.text;
  const userText = $('consolePromptInput').value.trim();
  const promptText = userText || preset.prompt;
  const checked = validateClientPromptInput(promptText);
  if (!checked.ok) {
    showToast(checked.error, true);
    return;
  }

  $('consoleGenerateBtn').disabled = true;
  $('consoleGenerateBtn').textContent = 'Running...';
  try {
    const resp = await fetch('/api/telemetry/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: checked.text,
        mediaType: preset.mediaType || 'none',
        resolution: preset.resolution || '1080p',
        durationSec: preset.durationSec || 8,
        codeSnippet: preset.codeSnippet || '',
        provider: state.connectedProvider,
        model: state.connectedModel,
      }),
    });
    const payload = await resp.json();
    if (!resp.ok) throw new Error(payload.error || 'Request failed');

    if (payload.telemetry) {
      applyServerTelemetry(payload.telemetry);
    }

    if (payload.stackEntry) {
      const entry = payload.stackEntry;
      state.sessionSavedTokens += Number(entry.savedTokens || 0);
      state.sessionSavedCostUsd += Number(entry.savedCostUsd || 0);
      state.sessionStack.unshift(entry);
      syncSessionSavedUI();
      showToast(
        entry.savedTokens > 0
          ? `Generated: ${fmtNum(entry.rawTokens)} -> ${fmtNum(entry.boostedTokens)} tk (-${fmtNum(entry.savedTokens)} tk saved)`
          : `Generated ${fmtNum(entry.boostedTokens)} tk (toggle boost modes to cut tokens)`
      );
    }
  } catch (err) {
    showToast(`Generate error: ${err.message}`, true);
  } finally {
    $('consoleGenerateBtn').disabled = false;
    $('consoleGenerateBtn').textContent = 'Generate';
  }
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
        'No saved requests yet. Click Generate and toggle Text, Media, or Agent Boost to record real token savings.'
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

// ===== Local State Rendering (100% Pure DOM) =====

async function refreshLocalState() {
  try {
    const resp = await fetch('/api/local/state');
    const data = await resp.json();
    state.projects = data.projects || [];
    state.logs = data.logs || [];
    state.boosterRuns = data.boosterRuns || [];
    renderAll();
  } catch {}
}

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
  const totalUsed = state.projects.reduce((s, p) => s + (p.usedTokens || 0), 0);
  const totalSaved = state.projects.reduce((s, p) => s + (p.savedTokens || 0), 0);
  const totalCache = state.projects.reduce((s, p) => s + (p.cacheHitTokens || 0), 0);
  const totalCost = state.projects.reduce((s, p) => s + (p.estimatedCostUsd || 0), 0);
  const totalSavedCost = state.projects.reduce((s, p) => s + (p.savedCostUsd || 0), 0);
  const totalCmds = state.projects.reduce((s, p) => s + (p.commandCount || 0), 0) || state.logs.length;
  const totalRaw = totalUsed + totalSaved;
  const avgSavedPct = totalRaw > 0 ? Number(((totalSaved / totalRaw) * 100).toFixed(1)) : 67.9;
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
  syncSessionSavedUI();

  $('kpiUsedTokens').textContent = fmtNum(stats.totalUsed);
  $('kpiCommandCount').textContent = `${fmtNum(stats.totalCmds)} commands · ${state.projects.length} projects`;
  $('kpiSavedTokens').textContent = fmtNum(stats.totalSaved);
  replaceContent($('kpiSavedPct'), 'Average ', h('strong', {}, `${stats.avgSavedPct}%`), ' saved');
  $('kpiNetCost').textContent = fmtUsd(stats.totalCost);
  replaceContent($('kpiCostSaved'), 'Saved ', h('strong', {}, fmtUsd(stats.totalSavedCost)));
  $('kpiCacheRate').textContent = `${stats.cacheRate}%`;
  $('kpiSpeedupMeta').textContent = `${fmtCompact(stats.totalCache)} cached tokens`;

  $('shareCardPct').textContent = `-${stats.avgSavedPct}%`;
  $('shareCardDetail').textContent =
    `${fmtNum(stats.totalSaved)} tokens (${fmtUsd(stats.totalSavedCost)} saved) across Gemini, ChatGPT, Claude & DeepSeek`;

  // Projects list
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
          p.name
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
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
  replaceContent($('dashboardProjectsList'), projectNodes);

  // Provider breakdown
  const provTotals = { gemini: 0, openai: 0, claude: 0, deepseek: 0 };
  for (const log of state.logs) {
    if (provTotals[log.provider] !== undefined) {
      provTotals[log.provider] += (log.boostedInputTokens || 0) + (log.outputTokens || 0);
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

  // Per-command table
  const fProj = $('filterProject').value;
  const fProv = $('filterProvider').value;
  const filtered = state.logs.filter(
    (l) => (fProj === 'all' || l.projectSlug === fProj) && (fProv === 'all' || l.provider === fProv)
  );

  if (!filtered.length) {
    const emptyRow = h(
      'tr',
      {},
      h(
        'td',
        { colspan: '7', style: { textAlign: 'center', color: 'var(--text-secondary)', padding: '22px' } },
        'No commands recorded yet. Run a request in AI Gateway or via Antigravity hooks.'
      )
    );
    replaceContent($('usageTableBody'), emptyRow);
    return;
  }

  const rows = filtered.slice(0, 50).map((l) => {
    const provColor = PROVIDER_META[l.provider]?.color || '#06b6d4';
    const pctSaved = l.rawInputTokens > 0 ? Math.round((l.savedTokens / l.rawInputTokens) * 100) : 0;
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
      h('td', { className: 'num-metric', style: { fontSize: '12px' } }, fmtUsd(l.costUsd)),
      h('td', {}, h('span', { className: 'badge badge-emerald' }, l.status))
    );
  });
  replaceContent($('usageTableBody'), rows);
}

function renderProjectSelectors() {
  const prevF = $('filterProject').value;
  const filterOpts = [
    h('option', { value: 'all' }, 'All Projects'),
    ...state.projects.map((p) => h('option', { value: p.slug }, p.name)),
  ];
  replaceContent($('filterProject'), filterOpts);
  if ([...$('filterProject').options].some((o) => o.value === prevF)) {
    $('filterProject').value = prevF;
  }

  const makeProjOpts = () =>
    state.projects.map((p) =>
      h('option', { value: p.slug }, `${p.name} (${fmtCompact(p.usedTokens)} / ${fmtCompact(p.tokenBudget)})`)
    );
  replaceContent($('simProjectSelect'), makeProjOpts());
  replaceContent($('gwProject'), makeProjOpts());
}

function renderBudgetManager() {
  const nodes = state.projects.map((p) => {
    const editBtn = h('button', {
      className: 'btn btn-secondary btn-sm',
      onClick: () => {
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
      },
    }, 'Edit');

    const delBtn =
      p.slug !== 'default-workspace'
        ? h('button', {
            className: 'btn btn-danger btn-sm',
            onClick: async () => {
              await fetch(`/api/local/projects/${encodeURIComponent(p.slug)}`, { method: 'DELETE' });
              showToast('Project deleted');
              refreshLocalState();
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
          { className: 'project-name' },
          p.name,
          ' ',
          h('span', { className: 'mono', style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, `(${p.slug})`)
        ),
        h('div', { style: { display: 'flex', gap: '8px' } }, editBtn, delBtn)
      ),
      h(
        'div',
        { className: 'project-meta-row num-metric', style: { marginTop: '8px' } },
        h('span', {}, `Cap: ${fmtNum(p.tokenBudget)} | Cmd: ${fmtNum(p.commandLimit)} | Warn: ${p.warnThresholdPct}%`),
        h('span', {}, `Mode: ${p.enforcementMode}`)
      )
    );
  });
  replaceContent($('budgetProjectsManager'), nodes);
}

function renderSavedBoosterRuns() {
  if (!state.boosterRuns.length) {
    replaceContent(
      $('savedBoosterRunsList'),
      h('div', { style: { color: 'var(--text-secondary)', fontSize: '13px' } }, 'No saved local benchmarks yet.')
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
      )
    )
  );
  replaceContent($('savedBoosterRunsList'), nodes);
}

// ===== Workbench =====

async function runTextBoosterLab() {
  const resp = await fetch('/api/boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: $('boosterInput').value,
      preset: state.activeBoosterPreset,
      provider: $('boosterProvider').value,
    }),
  });
  const data = await resp.json();
  state.lastBoostResult = data;

  $('boosterOutput').textContent = data.compressedText;
  $('boostStatSaved').textContent = `-${data.compressionPct}%`;
  $('boostStatTokens').textContent = `${fmtNum(data.originalTokens)} -> ${fmtNum(data.compressedTokens)} tk`;
  $('boostStatSpeed').textContent = `+${data.estimatedSpeedupPct}%`;
  $('boostStatCache').textContent = `${data.prefixCacheScore}/100`;
  $('boostStatRetention').textContent = `${data.semanticRetentionPct}%`;

  const stageNodes = (data.stageBreakdown || []).map((s) =>
    h('div', {}, `• ${s.stage}: -${fmtNum(s.delta)} tk`)
  );
  replaceContent($('boostStagesDetail'), stageNodes);

  const costNodes = Object.values(data.costComparison || {}).map((c) =>
    h(
      'div',
      { className: 'num-metric', style: { display: 'flex', justifyContent: 'space-between', marginBottom: '4px' } },
      h('span', {}, c.modelName),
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
}

async function runAgentBoostLab() {
  const resp = await fetch('/api/agent-boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: state.activeAgentAction,
      source: $('agentCodeInput').value,
      level: 'aggressive',
    }),
  });
  const data = await resp.json();
  if (state.activeAgentAction === 'distill_code') {
    $('agentCodeOutput').textContent = data.distilledCode;
    $('agentBoostSummary').textContent =
      `Code Distilled: ${fmtNum(data.originalTokens)} -> ${fmtNum(data.distilledTokens)} tk (-${data.reductionPct}%)`;
  } else {
    $('agentCodeOutput').textContent = data.compactedTree;
    $('agentBoostSummary').textContent =
      `Repo Tree Compacted: ${fmtNum(data.originalTokens)} -> ${fmtNum(data.compactTokens)} tk (-${data.reductionPct}%)`;
  }
}

async function runMediaBoostLab() {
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
    res.compiledPrompt,
    '',
    '# Pre-Process:',
    res.ffmpegCommand,
    '',
    `Estimated Savings: -${res.reductionPct}% (${fmtNum(res.totalBeforeTokens)} -> ${fmtNum(res.totalAfterTokens)} tk)`,
  ].join('\n');
}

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
  ctx.fillText('Token Manager (MIT Open-Source)', 56, 86);
  ctx.fillStyle = '#10b981';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('LOCAL-FIRST · NO MIDDLEWARE · >10K CIRCUIT BREAKER', 56, 124);
  ctx.fillStyle = '#10b981';
  ctx.font = '800 112px Inter, system-ui, sans-serif';
  ctx.fillText(`-${stats.avgSavedPct}%`, 52, 316);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 26px Inter, system-ui, sans-serif';
  ctx.fillText(`${fmtNum(stats.totalSaved)} tokens (${fmtUsd(stats.totalSavedCost)} est. saved)`, 56, 382);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 20px Inter, system-ui, sans-serif';
  ctx.fillText('github.com/WarrenTachan/token-manager-plugin', 56, 466);
  const link = document.createElement('a');
  link.download = 'token-manager-savings-card.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

async function loadPluginBundle() {
  const resp = await fetch('/api/plugin/bundle');
  const data = await resp.json();
  state.pluginFiles = data.files || [];
  $('proxyEndpointLabel').textContent = `${window.location.origin}/v1/chat/completions`;
  renderPluginTabs();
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

async function bootstrap() {
  const pResp = await fetch('/api/providers');
  state.providersCatalog = (await pResp.json()).providers || {};
  populateModelSelect('projProvider', 'projModel');
  populateModelSelect('gwProvider', 'gwModel');

  await Promise.all([refreshLocalState(), loadPluginBundle()]);

  $('viewModeToggleBtn').addEventListener('click', () => {
    state.view = state.view === 'console' ? 'dashboard' : 'console';
    $('consoleStage').classList.toggle('hidden', state.view !== 'console');
    $('dashboardStage').classList.toggle('hidden', state.view !== 'dashboard');
    $('viewModeToggleBtn').textContent = state.view === 'console' ? 'Dashboard' : 'Mini Console';
  });
  $('backToConsoleBtn').addEventListener('click', () => $('viewModeToggleBtn').click());

  $('ghostHudToggleBtn').addEventListener('click', () => {
    state.ghostVisible = !state.ghostVisible;
    $('ghostHudDock').classList.toggle('hidden', !state.ghostVisible);
  });
  $('ghostCloseBtn').addEventListener('click', () => {
    state.ghostVisible = false;
    $('ghostHudDock').classList.add('hidden');
  });

  $('btnTextBoost').addEventListener('click', () => toggleBoostMode('text'));
  $('btnMediaBoost').addEventListener('click', () => toggleBoostMode('media'));
  $('btnAgentBoost').addEventListener('click', () => toggleBoostMode('agent'));
  $('ghostAgentBoostBtn').addEventListener('click', () => toggleBoostMode('agent'));

  $('modelConnectBtn').addEventListener('click', () => {
    syncModelConnection(!state.isConnected, state.connectedProvider, state.connectedModel);
  });
  $('consoleModelSelect').addEventListener('change', (e) => {
    const [prov, mod] = String(e.target.value || 'gemini|gemini-2.5-flash').split('|');
    syncModelConnection(true, prov, mod);
  });

  $('consoleRequestForm').addEventListener('submit', runConsoleWorkload);
  $('runnerWorkloadChips').querySelectorAll('[data-workload]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.selectedWorkload = chip.dataset.workload;
      $('runnerWorkloadChips').querySelectorAll('[data-workload]').forEach((c) => {
        c.classList.toggle('active', c === chip);
      });
      const preset = WORKLOAD_PRESETS[state.selectedWorkload];
      if (preset) {
        $('consolePromptInput').value = preset.prompt.split('\n')[0];
      }
    });
  });

  $('viewStackBtn').addEventListener('click', () => {
    renderStackModal();
    $('stackModal').classList.remove('hidden');
  });
  $('closeStackModalBtn').addEventListener('click', () => $('stackModal').classList.add('hidden'));
  $('stackModal').addEventListener('click', (e) => {
    if (e.target === $('stackModal')) $('stackModal').classList.add('hidden');
  });

  $('openProPlanModalBtn').addEventListener('click', () => $('proPlanModal').classList.remove('hidden'));
  $('closeProPlanModalBtn').addEventListener('click', () => $('proPlanModal').classList.add('hidden'));
  $('proDoneBtn').addEventListener('click', () => $('proPlanModal').classList.add('hidden'));
  $('proTryDemoBtn').addEventListener('click', () => {
    $('proPlanModal').classList.add('hidden');
    $('viewModeToggleBtn').click();
  });
  $('proPlanModal').addEventListener('click', (e) => {
    if (e.target === $('proPlanModal')) $('proPlanModal').classList.add('hidden');
  });

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;
      document.querySelectorAll('.nav-tab').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('active', p.id === `tab-${targetTab}`);
      });
    });
  });
  $('jumpToBudgetBtn').addEventListener('click', () => {
    document.querySelector('[data-tab="budgets"]').click();
  });

  $('workbenchModePills').querySelectorAll('[data-wb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetWb = btn.dataset.wb;
      $('workbenchModePills').querySelectorAll('[data-wb]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      for (const k of ['text', 'agent', 'media']) {
        $(`wb-${k}`).classList.toggle('hidden', k !== targetWb);
      }
    });
  });

  $('agentActionPills').querySelectorAll('[data-agent-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeAgentAction = btn.dataset.agentAction;
      $('agentActionPills').querySelectorAll('[data-agent-action]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      const sample = state.activeAgentAction === 'distill_code' ? SAMPLE_AGENT_CODE : SAMPLE_REPO_TREE;
      $('agentCodeInput').value = sample;
      runAgentBoostLab();
    });
  });

  $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeBoosterPreset = btn.dataset.preset;
      $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      runTextBoosterLab();
    });
  });

  $('runBoostBtn').addEventListener('click', runTextBoosterLab);
  $('runAgentBoostLabBtn').addEventListener('click', runAgentBoostLab);
  $('runMediaBoostLabBtn').addEventListener('click', runMediaBoostLab);

  $('saveBoostRunBtn').addEventListener('click', async () => {
    if (!state.lastBoostResult) return;
    await fetch('/api/local/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...state.lastBoostResult,
        title: $('boosterInput').value.split('\n')[0].slice(0, 72),
      }),
    });
    showToast('Saved benchmark locally');
    refreshLocalState();
  });

  $('openShareCardBtn').addEventListener('click', () => $('shareModal').classList.remove('hidden'));
  $('closeShareModalBtn').addEventListener('click', () => $('shareModal').classList.add('hidden'));
  $('copyShareTextBtn').addEventListener('click', async () => {
    const s = getAggregateStats();
    const repoUrl = 'https://github.com/WarrenTachan/token-manager-plugin';
    const shareMsg = `Token Manager trimmed -${s.avgSavedPct}% input tokens (${fmtNum(s.totalSaved)} tk) locally · MIT: ${repoUrl}`;
    await navigator.clipboard.writeText(shareMsg);
    showToast('Copied post text');
  });
  $('downloadSharePngBtn').addEventListener('click', downloadSavingsCardPng);

  $('filterProject').addEventListener('change', renderDashboard);
  $('filterProvider').addEventListener('change', renderDashboard);
  $('projProvider').addEventListener('change', () => populateModelSelect('projProvider', 'projModel'));
  $('gwProvider').addEventListener('change', () => populateModelSelect('gwProvider', 'gwModel'));

  $('budgetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await fetch('/api/local/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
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
      }),
    });
    showToast('Saved local project budget');
    refreshLocalState();
  });

  $('runBudgetSimBtn').addEventListener('click', async () => {
    const p = state.projects.find((x) => x.slug === $('simProjectSelect').value) || state.projects[0];
    if (!p) return;
    const resp = await fetch('/api/budget/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...p, incomingTokens: Number($('simIncomingTokens').value || 0) }),
    });
    $('budgetSimOutput').textContent = JSON.stringify(await resp.json(), null, 2);
  });

  $('runLoopSimBtn').addEventListener('click', async () => {
    const resp = await fetch('/api/agent-boost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'telemetry',
        activeAgents: 4,
        liveTokens: 11850,
        recentToolFingerprints: ['view_file:a', 'view_file:a', 'view_file:a'],
      }),
    });
    $('budgetSimOutput').textContent = JSON.stringify(await resp.json(), null, 2);
  });

  $('gatewayForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const selectedSlug = $('gwProject').value || 'default-workspace';
    const checked = validateClientPromptInput($('gwPrompt').value);
    if (!checked.ok) {
      $('gwOutput').textContent = `[BLOCKED] ${checked.error}`;
      showToast(checked.error, true);
      return;
    }

    const headers = { 'Content-Type': 'application/json' };
    const key = $('gwApiKey').value.trim();
    if (key) headers['x-provider-api-key'] = key;

    const resp = await fetch('/api/gateway/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        projectSlug: selectedSlug,
        provider: $('gwProvider').value,
        model: $('gwModel').value,
        prompt: checked.text,
        commandType: $('gwCommandType').value,
        boosterPreset: $('gwPreset').value,
      }),
    });
    const res = await resp.json();
    if (!resp.ok) {
      $('gwOutput').textContent = `[BLOCKED] ${res.error || res.reason || 'Request rejected'}`;
      showToast(res.error || 'Request blocked', true);
    } else {
      const summary = `Input: ${res.rawInputTokens} -> ${res.boostedInputTokens} (-${res.savedTokens} tk)`;
      $('gwOutput').textContent = `${res.reply}\n\n${summary}`;
    }
    refreshLocalState();
  });

  $('copyPluginFileBtn').addEventListener('click', async () => {
    const cur = state.pluginFiles.find((f) => f.key === state.activePluginFileKey);
    if (cur) {
      await navigator.clipboard.writeText(cur.content);
      showToast(`Copied ${cur.key}`);
    }
  });

  $('boosterInput').value = DEMO_WORKBENCH_TEXT;
  $('agentCodeInput').value = SAMPLE_AGENT_CODE;
  syncCockpitUI();
  await syncFromServerTelemetry();
  runTextBoosterLab();
  runAgentBoostLab();

  // Poll real server & Antigravity state every 3s (zero synthetic random drift)
  setInterval(syncFromServerTelemetry, 3000);
}

bootstrap();
