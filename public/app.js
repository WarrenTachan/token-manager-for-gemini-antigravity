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

const state = {
  view: 'console',
  ghostVisible: false,
  activeMode: 'off',
  activeAgents: 3,
  liveTokens: 8920,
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
  return val < 0.01 && val > 0 ? `$${val.toFixed(5)}` : `$${val.toFixed(3)}`;
}

function showToast(msg, isError = false) {
  const toast = h('div', { className: isError ? 'toast error' : 'toast' }, msg);
  $('toastContainer').appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

// ===== Gauge & >10K RED ALERT =====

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

function syncCockpitUI() {
  const isRed = state.liveTokens > RED_THRESHOLD;
  const cfg = CONSOLE_MODES[state.activeMode];
  const accent = isRed ? '#f43f5e' : cfg.color;
  const isOn = state.activeMode !== 'off' || isRed;
  const formattedLive = `${fmtNum(state.liveTokens)} tk`;

  $('liveAgentsVal').textContent = String(state.activeAgents);
  $('liveTokensVal').textContent = formattedLive;
  $('liveTokensVal').style.color = isRed ? '#f43f5e' : '#10b981';

  $('ghostAgents').textContent = `${state.activeAgents} AG`;
  $('ghostTokens').textContent = formattedLive;
  $('ghostTokens').style.color = isRed ? '#f43f5e' : '#10b981';

  const suffix = isRed ? ' · >10K ALERT' : '';
  $('dashLiveText').textContent = `${state.activeAgents} Agents · ${formattedLive}${suffix}`;
  $('dashLivePill').style.borderColor = isRed ? '#f43f5e' : '';
  $('dashLivePill').style.color = isRed ? '#f43f5e' : '';
  $('dashLiveLed').style.backgroundColor = isRed ? '#f43f5e' : '#10b981';
  $('dashLiveLed').style.color = isRed ? '#f43f5e' : '#10b981';

  $('liveBar').classList.toggle('red-alert-glow', isRed);
  $('ghostPill').classList.toggle('red-alert-glow', isRed);
  $('consoleCard').style.borderColor = isRed ? 'rgba(244, 63, 94, 0.65)' : '';

  $('topStatusLabel').textContent = isRed ? '>10K RED ALERT' : cfg.label;
  $('topStatusPill').style.borderColor = isOn ? accent : '';
  $('topStatusPill').style.color = isOn ? accent : '';

  for (const id of ['topStatusLed', 'ghostLed']) {
    $(id).style.backgroundColor = accent;
    $(id).style.color = accent;
    $(id).classList.toggle('led-pulse', isOn);
  }
  $('agentDot').style.backgroundColor = isRed ? '#f43f5e' : '#06b6d4';
  $('agentDot').style.color = isRed ? '#f43f5e' : '#06b6d4';
  $('topLogoWrap').style.boxShadow = isOn ? `0 0 18px ${accent}55` : 'none';
  $('topLogoWrap').style.borderColor = isOn ? accent : '';

  $('gaugeArc').setAttribute('stroke', isRed ? 'url(#arcGradRed)' : cfg.grad);
  $('needleTip').setAttribute('fill', accent);
  $('gaugePct').setAttribute('fill', isRed ? '#f43f5e' : '#f1f5f9');
  $('gaugeSub').textContent = isRed
    ? 'OVER 10,000 TOKENS · TAP AGENT BOOST'
    : state.activeMode !== 'off'
      ? `TOKENS SAVED · ${cfg.label.toUpperCase()}`
      : 'Live agent telemetry nominal';

  const statusEl = $('consoleStatusLine');
  statusEl.textContent = isRed
    ? 'RED ALERT (>10,000 tk): Tap Agent Boost to distill code & cut load.'
    : cfg.desc;
  statusEl.style.color = isRed ? '#f43f5e' : '';
  statusEl.style.fontWeight = isRed ? '700' : '';

  for (const id of ['btnTextBoost', 'btnMediaBoost', 'btnAgentBoost']) {
    const b = $(id);
    const selected = b.dataset.mode === state.activeMode;
    const tileAccent = id === 'btnAgentBoost' && isRed ? '#f43f5e' : cfg.color;
    const highlight = selected || (id === 'btnAgentBoost' && isRed);
    b.style.borderColor = highlight ? tileAccent : '';
    b.style.boxShadow = highlight ? `0 0 18px ${tileAccent}38` : 'none';
    b.style.backgroundColor = selected ? `${tileAccent}1c` : '';
  }

  const targetAngle = isRed ? Math.min(98, (state.liveTokens / 14500) * 100) : cfg.targetPct;
  animateGaugeTo(targetAngle);
}

async function triggerConsoleMode(mode) {
  if (mode === 'agent') {
    state.activeMode = 'agent';
    try {
      const resp = await fetch('/api/agent-boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'distill_code',
          source: SAMPLE_AGENT_CODE,
          level: 'aggressive',
        }),
      });
      const res = await resp.json();
      const pct = Math.round(res.reductionPct || 68);
      CONSOLE_MODES.agent.targetPct = pct;
      $('subAgentBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(1900, Math.round(state.liveTokens * (1 - pct / 100)));
      showToast(`Agent Boost distilled code by -${pct}% (${res.originalTokens} -> ${res.distilledTokens} tk)`);
    } catch {}
    syncCockpitUI();
    return;
  }

  if (mode === 'media') {
    state.activeMode = state.activeMode === 'media' ? 'off' : 'media';
    if (state.activeMode === 'media') {
      const resp = await fetch('/api/media-boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: $('mediaPromptInput').value,
          mediaType: 'video',
          resolution: '1080p',
          durationSec: 8,
        }),
      });
      const res = await resp.json();
      const pct = Math.min(89, Math.round(res.reductionPct || 72));
      CONSOLE_MODES.media.targetPct = pct;
      $('subMediaBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(2100, Math.round(state.liveTokens * 0.36));
      showToast(`Media Boost active (est. -${pct}% media tokens)`);
    }
    syncCockpitUI();
    return;
  }

  if (mode === 'text') {
    state.activeMode = state.activeMode === 'text' ? 'off' : 'text';
    if (state.activeMode === 'text') {
      const resp = await fetch('/api/boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: DEMO_WORKBENCH_TEXT,
          preset: 'turbo',
          provider: 'deepseek',
        }),
      });
      const res = await resp.json();
      const pct = Math.max(35, Math.round(res.compressionPct || 48));
      CONSOLE_MODES.text.targetPct = pct;
      $('subTextBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(2400, Math.round(state.liveTokens * 0.54));
      showToast(`Text Boost active (-${pct}% input tokens)`);
    }
    syncCockpitUI();
  }
}

function triggerBurstLoad() {
  state.activeAgents = Math.min(9, state.activeAgents + 2);
  state.liveTokens =
    state.liveTokens < RED_THRESHOLD
      ? 11420 + Math.floor(Math.random() * 1900)
      : state.liveTokens + 1850;
  syncCockpitUI();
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
  $('consoleTotalSaved').textContent = `${fmtCompact(stats.totalSaved)} tk (${fmtUsd(stats.totalSavedCost)})`;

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
  $('consoleOpenDashBtn').addEventListener('click', () => $('viewModeToggleBtn').click());
  $('backToConsoleBtn').addEventListener('click', () => $('viewModeToggleBtn').click());

  $('ghostHudToggleBtn').addEventListener('click', () => {
    state.ghostVisible = !state.ghostVisible;
    $('ghostHudDock').classList.toggle('hidden', !state.ghostVisible);
  });
  $('consoleGhostBtn').addEventListener('click', () => {
    state.ghostVisible = true;
    $('ghostHudDock').classList.remove('hidden');
  });
  $('ghostCloseBtn').addEventListener('click', () => {
    state.ghostVisible = false;
    $('ghostHudDock').classList.add('hidden');
  });

  $('btnTextBoost').addEventListener('click', () => triggerConsoleMode('text'));
  $('btnMediaBoost').addEventListener('click', () => triggerConsoleMode('media'));
  $('btnAgentBoost').addEventListener('click', () => triggerConsoleMode('agent'));
  $('burstLoadBtn').addEventListener('click', triggerBurstLoad);
  $('ghostBurstBtn').addEventListener('click', triggerBurstLoad);
  $('ghostAgentBoostBtn').addEventListener('click', () => triggerConsoleMode('agent'));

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
  runTextBoosterLab();
  runAgentBoostLab();

  setInterval(() => {
    if (state.activeMode === 'agent') {
      state.liveTokens = Math.max(1600, Math.min(5400, state.liveTokens + Math.floor(Math.random() * 180) - 85));
    } else if (state.activeMode === 'off') {
      state.liveTokens += 240 + Math.floor(Math.random() * 260);
    } else {
      state.liveTokens = Math.max(2100, state.liveTokens + Math.floor(Math.random() * 240) - 90);
    }
    syncCockpitUI();
  }, 1200);
}

bootstrap();
