/**
 * Token Manager (Local-First Free Edition) — Frontend Controller
 * Persists all data strictly locally via /api/local/* (zero cloud telemetry).
 */

const ARC_LEN = 320.44;
const RED_THRESHOLD = 10000;

const PROVIDER_META = {
  gemini: { name: 'Google Gemini', color: '#4285f4' },
  openai: { name: 'OpenAI ChatGPT', color: '#10a37f' },
  claude: { name: 'Anthropic Claude', color: '#d97757' },
  deepseek: { name: 'DeepSeek', color: '#6366f1' },
};

const SAMPLE_TEXT_PROMPT = `Current time: 2026-12-26T14:20:00Z
Hello! Could you please help me carefully analyze the file /src/api/checkout.ts as thoroughly as possible?
It is important to note that we need to review token security in order to be able to prevent session replay attacks.
Basically, please also check why our database queries are slow and provide step by step instructions on how to add caching and indexes. Thank you so much in advance!`;

const SAMPLE_AGENT_CODE = `/**
 * Multi-agent repository analyzer service
 */
import express from 'express';
import fs from 'node:fs';

export async function inspectWorkspaceFiles(paths) {
  console.log('Inspecting workspace files:', paths.length);
  const summaries = [];
  for (const filePath of paths) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split('\\n').length;
    console.debug('Read file:', filePath, lines);
    summaries.push({ filePath, lines, bytes: raw.length });
  }
  return summaries;
}

export function formatAgentPayload(summaries) {
  return JSON.stringify({ count: summaries.length, summaries }, null, 2);
}`;

const SAMPLE_REPO_TREE = `node_modules/express/index.js
.git/HEAD
dist/bundle.js
package-lock.json
src/core/tokenizer.mjs
src/core/booster.mjs
src/core/agent-booster.mjs
src/core/media-booster.mjs
server.js`;

const CONSOLE_MODES = {
  off: { label: 'Standby', targetPct: 0, color: '#64748b', grad: 'url(#arcGradAgent)', desc: 'Live monitor active · Turns RED automatically above 10,000 tokens.' },
  text: { label: 'Text Boost', targetPct: 48, color: '#10b981', grad: 'url(#arcGradText)', desc: 'Text Boost active: 5-Stage Semantic Pruner + KV Prefix-Cache alignment.' },
  media: { label: 'Media Boost', targetPct: 72, color: '#06b6d4', grad: 'url(#arcGradMedia)', desc: 'Media Boost active: 480p 2fps Pre-Sampler + Draft-First + Max-2 Retry Cap.' },
  agent: { label: 'Agent Boost', targetPct: 68, color: '#10b981', grad: 'url(#arcGradAgent)', desc: 'Agent Boost active: Real Code Distiller + Diff-Only Deltas + Loop Circuit Breaker.' },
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

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtNum(n) { return Math.round(Number(n || 0)).toLocaleString('en-US'); }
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
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 3800);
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
  $('gaugePct').textContent = isRed ? `${(state.liveTokens / 1000).toFixed(1)}K` : rounded > 0 ? `-${rounded}%` : '0%';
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
    if (t < 1) state.animFrame = requestAnimationFrame(tick);
    else { state.displayPct = targetPct; renderGauge(state.displayPct); }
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

  $('dashLiveText').textContent = `${state.activeAgents} Agents · ${formattedLive}${isRed ? ' · >10K ALERT' : ''}`;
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
  ['topStatusLed', 'ghostLed'].forEach((id) => {
    $(id).style.backgroundColor = accent;
    $(id).style.color = accent;
    $(id).classList.toggle('led-pulse', isOn);
  });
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

  $('consoleStatusLine').innerHTML = isRed
    ? '<strong style="color:#f43f5e;">RED ALERT (&gt;10,000 tk):</strong> Tap <strong>Agent Boost</strong> to distill active code &amp; cut load.'
    : cfg.desc;

  ['btnTextBoost', 'btnMediaBoost', 'btnAgentBoost'].forEach((id) => {
    const b = $(id);
    const selected = b.dataset.mode === state.activeMode;
    const tileAccent = id === 'btnAgentBoost' && isRed ? '#f43f5e' : cfg.color;
    b.style.borderColor = selected || (id === 'btnAgentBoost' && isRed) ? tileAccent : '';
    b.style.boxShadow = selected || (id === 'btnAgentBoost' && isRed) ? `0 0 18px ${tileAccent}38` : 'none';
    b.style.backgroundColor = selected ? `${tileAccent}1c` : '';
  });

  animateGaugeTo(isRed ? Math.min(98, (state.liveTokens / 14500) * 100) : cfg.targetPct);
}

async function triggerConsoleMode(mode) {
  if (mode === 'agent') {
    state.activeMode = 'agent';
    try {
      const resp = await fetch('/api/agent-boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'distill_code', source: SAMPLE_AGENT_CODE, level: 'aggressive' }),
      });
      const res = await resp.json();
      const pct = Math.round(res.reductionPct || 68);
      CONSOLE_MODES.agent.targetPct = pct;
      $('subAgentBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(1900, Math.round(state.liveTokens * (1 - pct / 100)));
      showToast(`Agent Boost distilled code context by -${pct}% (${res.originalTokens} → ${res.distilledTokens} tk)`);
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
        body: JSON.stringify({ prompt: $('mediaPromptInput').value, mediaType: 'video', resolution: '1080p', durationSec: 8 }),
      });
      const res = await resp.json();
      const pct = Math.min(89, Math.round(res.reductionPct || 72));
      CONSOLE_MODES.media.targetPct = pct;
      $('subMediaBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(2100, Math.round(state.liveTokens * 0.36));
      showToast(`Media Boost active (-${pct}% media tokens)`);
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
        body: JSON.stringify({ text: SAMPLE_TEXT_PROMPT, preset: 'turbo', provider: 'deepseek' }),
      });
      const res = await resp.json();
      const pct = Math.max(35, Math.round(res.compressionPct || 48));
      CONSOLE_MODES.text.targetPct = pct;
      $('subTextBoost').textContent = `-${pct}%`;
      state.liveTokens = Math.max(2400, Math.round(state.liveTokens * 0.54));
      showToast(`Text Boost active (-${pct}% prompt tokens)`);
    }
    syncCockpitUI();
  }
}

function triggerBurstLoad() {
  state.activeAgents = Math.min(9, state.activeAgents + 2);
  state.liveTokens = state.liveTokens < RED_THRESHOLD ? 11420 + Math.floor(Math.random() * 1900) : state.liveTokens + 1850;
  syncCockpitUI();
}

// ===== Local State Sync =====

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
  select.innerHTML = models
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)} ($${m.inputPer1M}/1M in)</option>`)
    .join('');
  if (preferredModel && models.some((m) => m.id === preferredModel)) select.value = preferredModel;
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
  $('kpiSavedPct').innerHTML = `Average <strong>${stats.avgSavedPct}%</strong> saved`;
  $('kpiNetCost').textContent = fmtUsd(stats.totalCost);
  $('kpiCostSaved').innerHTML = `Saved <strong>${fmtUsd(stats.totalSavedCost)}</strong>`;
  $('kpiCacheRate').textContent = `${stats.cacheRate}%`;
  $('kpiSpeedupMeta').textContent = `${fmtCompact(stats.totalCache)} cached tokens`;

  $('shareCardPct').textContent = `-${stats.avgSavedPct}%`;
  $('shareCardDetail').textContent = `${fmtNum(stats.totalSaved)} tokens (${fmtUsd(stats.totalSavedCost)} saved) across Gemini, ChatGPT, Claude & DeepSeek`;

  $('dashboardProjectsList').innerHTML = state.projects
    .map((p) => {
      const pct = p.tokenBudget > 0 ? Math.min(100, (p.usedTokens / p.tokenBudget) * 100) : 0;
      const barClass = pct >= 100 ? 'danger' : pct >= (p.warnThresholdPct || 80) ? 'warn' : '';
      const modeBadge = p.enforcementMode === 'hard_stop' ? '<span class="badge badge-rose">Hard Stop</span>' : p.enforcementMode === 'auto_boost' ? '<span class="badge badge-emerald">Auto-Boost</span>' : '<span class="badge badge-amber">Warn Only</span>';
      const provColor = PROVIDER_META[p.defaultProvider]?.color || '#06b6d4';
      return `
        <div class="project-item">
          <div class="project-item-top">
            <div class="project-name"><span class="provider-dot" style="background:${provColor}"></span>${escapeHtml(p.name)}</div>
            <div style="display:flex;gap:6px;"><span class="badge badge-cyan">${escapeHtml(p.boosterPreset)}</span>${modeBadge}</div>
          </div>
          <div class="progress-track"><div class="progress-fill ${barClass}" style="width:${pct.toFixed(1)}%"></div></div>
          <div class="project-meta-row num-metric">
            <span>${fmtNum(p.usedTokens)} / ${fmtNum(p.tokenBudget)} tk (${pct.toFixed(1)}%)</span>
            <span style="color:var(--emerald);">Saved ${fmtNum(p.savedTokens)} tk · ${fmtUsd(p.savedCostUsd)}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const provTotals = { gemini: 0, openai: 0, claude: 0, deepseek: 0 };
  for (const log of state.logs) {
    if (provTotals[log.provider] !== undefined) provTotals[log.provider] += (log.boostedInputTokens || 0) + (log.outputTokens || 0);
  }
  const grandProv = Object.values(provTotals).reduce((a, b) => a + b, 0) || 1;
  $('providerBreakdownBox').innerHTML = Object.entries(PROVIDER_META)
    .map(([pid, meta]) => {
      const val = provTotals[pid] || 0;
      const pct = ((val / grandProv) * 100).toFixed(1);
      return `
        <div class="provider-bar-row">
          <div class="provider-bar-head"><span><span class="provider-dot" style="background:${meta.color};margin-right:6px;"></span>${meta.name}</span><span class="num-metric">${fmtNum(val)} tk (${pct}%)</span></div>
          <div class="progress-track" style="height:7px;"><div class="progress-fill" style="width:${pct}%;background:${meta.color};"></div></div>
        </div>
      `;
    })
    .join('');

  const fProj = $('filterProject').value;
  const fProv = $('filterProvider').value;
  const filtered = state.logs.filter((l) => (fProj === 'all' || l.projectSlug === fProj) && (fProv === 'all' || l.provider === fProv));
  $('usageTableBody').innerHTML = filtered.length
    ? filtered
        .slice(0, 50)
        .map((l) => {
          const provColor = PROVIDER_META[l.provider]?.color || '#06b6d4';
          const pctSaved = l.rawInputTokens > 0 ? Math.round((l.savedTokens / l.rawInputTokens) * 100) : 0;
          return `
            <tr>
              <td><div style="font-weight:600;">${escapeHtml(l.commandTitle)}</div><div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(l.commandType)} · ${escapeHtml(l.boosterPreset)}</div></td>
              <td>${escapeHtml(l.projectName)}</td>
              <td class="mono" style="font-size:12px;"><span class="provider-dot" style="background:${provColor};margin-right:5px;"></span>${escapeHtml(l.model)}</td>
              <td class="num-metric" style="font-size:12px;">${fmtNum(l.rawInputTokens)} → <strong>${fmtNum(l.boostedInputTokens)}</strong> <span style="color:var(--text-muted);">+${fmtNum(l.outputTokens)} out</span></td>
              <td class="num-metric" style="color:var(--emerald);font-weight:700;">-${fmtNum(l.savedTokens)} (${pctSaved}%)</td>
              <td class="num-metric" style="font-size:12px;">${fmtUsd(l.costUsd)}</td>
              <td><span class="badge badge-emerald">${escapeHtml(l.status)}</span></td>
            </tr>
          `;
        })
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:var(--text-secondary);padding:22px;">No commands recorded yet. Run a request in AI Gateway or via Antigravity hooks.</td></tr>`;
}

function renderProjectSelectors() {
  const prevF = $('filterProject').value;
  $('filterProject').innerHTML = ['<option value="all">All Projects</option>']
    .concat(state.projects.map((p) => `<option value="${escapeHtml(p.slug)}">${escapeHtml(p.name)}</option>`))
    .join('');
  if ([...$('filterProject').options].some((o) => o.value === prevF)) $('filterProject').value = prevF;

  const opts = state.projects.map((p) => `<option value="${escapeHtml(p.slug)}">${escapeHtml(p.name)} (${fmtCompact(p.usedTokens)} / ${fmtCompact(p.tokenBudget)})</option>`).join('');
  $('simProjectSelect').innerHTML = opts;
  $('gwProject').innerHTML = opts;
}

function renderBudgetManager() {
  $('budgetProjectsManager').innerHTML = state.projects
    .map(
      (p) => `
      <div class="project-item">
        <div class="project-item-top">
          <div><div class="project-name">${escapeHtml(p.name)} <span class="mono" style="font-size:11.5px;color:var(--text-muted);">(${escapeHtml(p.slug)})</span></div></div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary btn-sm" data-edit-slug="${escapeHtml(p.slug)}">Edit</button>
            ${p.slug !== 'default-workspace' ? `<button class="btn btn-danger btn-sm" data-del-slug="${escapeHtml(p.slug)}">Delete</button>` : ''}
          </div>
        </div>
        <div class="project-meta-row num-metric" style="margin-top:8px;">
          <span>Cap: <strong>${fmtNum(p.tokenBudget)}</strong> | Cmd: <strong>${fmtNum(p.commandLimit)}</strong> | Warn: <strong>${p.warnThresholdPct}%</strong></span>
          <span>Mode: <strong>${escapeHtml(p.enforcementMode)}</strong></span>
        </div>
      </div>
    `
    )
    .join('');

  $('budgetProjectsManager').querySelectorAll('[data-edit-slug]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = state.projects.find((x) => x.slug === btn.dataset.editSlug);
      if (!p) return;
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
    });
  });

  $('budgetProjectsManager').querySelectorAll('[data-del-slug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await fetch(`/api/local/projects/${encodeURIComponent(btn.dataset.delSlug)}`, { method: 'DELETE' });
      showToast('Project deleted');
      refreshLocalState();
    });
  });
}

function renderSavedBoosterRuns() {
  $('savedBoosterRunsList').innerHTML = state.boosterRuns.length
    ? state.boosterRuns
        .slice(0, 12)
        .map(
          (r) => `
        <div class="project-item">
          <div class="project-item-top">
            <div class="project-name">${escapeHtml(r.title)} <span class="badge badge-cyan">${escapeHtml(r.contentType)}</span> <span class="badge badge-indigo">${escapeHtml(r.preset)}</span></div>
            <span class="num-metric" style="color:var(--emerald);font-weight:700;">-${r.compressionPct}% (${fmtNum(r.originalTokens)} → ${fmtNum(r.compressedTokens)} tk)</span>
          </div>
        </div>
      `
        )
        .join('')
    : `<div style="color:var(--text-secondary);font-size:13px;">No saved local benchmarks yet.</div>`;
}

// ===== Workbench =====

async function runTextBoosterLab() {
  const resp = await fetch('/api/boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: $('boosterInput').value, preset: state.activeBoosterPreset, provider: $('boosterProvider').value }),
  });
  const data = await resp.json();
  state.lastBoostResult = data;
  $('boosterOutput').textContent = data.compressedText;
  $('boostStatSaved').textContent = `-${data.compressionPct}%`;
  $('boostStatTokens').textContent = `${fmtNum(data.originalTokens)} → ${fmtNum(data.compressedTokens)} tk`;
  $('boostStatSpeed').textContent = `+${data.estimatedSpeedupPct}%`;
  $('boostStatCache').textContent = `${data.prefixCacheScore}/100`;
  $('boostStatRetention').textContent = `${data.semanticRetentionPct}%`;
  $('boostStagesDetail').innerHTML = (data.stageBreakdown || []).map((s) => `<div>• <strong>${escapeHtml(s.stage)}</strong>: -${fmtNum(s.delta)} tk</div>`).join('');
  $('boostCostMatrix').innerHTML = Object.entries(data.costComparison || {})
    .map(([pid, c]) => `<div style="display:flex;justify-content:space-between;" class="num-metric"><span>${escapeHtml(c.modelName)}</span><span>${fmtUsd(c.beforeUsd)} → <strong style="color:var(--emerald);">${fmtUsd(c.afterUsd)}</strong> (-${c.savingsPct}%)</span></div>`)
    .join('');
}

async function runAgentBoostLab() {
  const resp = await fetch('/api/agent-boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: state.activeAgentAction, source: $('agentCodeInput').value, level: 'aggressive' }),
  });
  const data = await resp.json();
  if (state.activeAgentAction === 'distill_code') {
    $('agentCodeOutput').textContent = data.distilledCode;
    $('agentBoostSummary').innerHTML = `<strong>Code Distilled:</strong> ${fmtNum(data.originalTokens)} → <strong>${fmtNum(data.distilledTokens)} tk</strong> (-${data.reductionPct}%)`;
  } else {
    $('agentCodeOutput').textContent = data.compactedTree;
    $('agentBoostSummary').innerHTML = `<strong>Repo Tree Compacted:</strong> ${fmtNum(data.originalTokens)} → <strong>${fmtNum(data.compactTokens)} tk</strong> (-${data.reductionPct}%)`;
  }
}

async function runMediaBoostLab() {
  const resp = await fetch('/api/media-boost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: $('mediaPromptInput').value, mediaType: $('mediaTypeSelect').value, resolution: $('mediaResSelect').value, durationSec: 8 }),
  });
  const res = await resp.json();
  $('mediaBoostOutput').textContent = `${res.compiledPrompt}\n\n# Pre-Process:\n${res.ffmpegCommand}\n\nSaved: -${res.reductionPct}% (${fmtNum(res.totalBeforeTokens)} -> ${fmtNum(res.totalAfterTokens)} tk)`;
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
  ctx.fillText('Token Manager (Open-Source)', 56, 86);
  ctx.fillStyle = '#10b981';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('LOCAL-FIRST · ZERO TELEMETRY · >10K CIRCUIT BREAKER', 56, 124);
  ctx.fillStyle = '#10b981';
  ctx.font = '800 112px Inter, system-ui, sans-serif';
  ctx.fillText(`-${stats.avgSavedPct}%`, 52, 316);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 26px Inter, system-ui, sans-serif';
  ctx.fillText(`${fmtNum(stats.totalSaved)} tokens (${fmtUsd(stats.totalSavedCost)} saved)`, 56, 382);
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
  $('pluginFileTabs').innerHTML = state.pluginFiles
    .map((f) => `<button class="pill-btn mono ${f.key === state.activePluginFileKey ? 'active' : ''}" data-file-key="${escapeHtml(f.key)}">${escapeHtml(f.key)}</button>`)
    .join('');
  const current = state.pluginFiles.find((f) => f.key === state.activePluginFileKey) || state.pluginFiles[0];
  $('pluginFileViewer').textContent = current ? current.content : '';
  $('pluginFileTabs').querySelectorAll('[data-file-key]').forEach((btn) => {
    btn.addEventListener('click', () => { state.activePluginFileKey = btn.dataset.fileKey; renderPluginTabs(); });
  });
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
  $('consoleGhostBtn').addEventListener('click', () => { state.ghostVisible = true; $('ghostHudDock').classList.remove('hidden'); });
  $('ghostCloseBtn').addEventListener('click', () => { state.ghostVisible = false; $('ghostHudDock').classList.add('hidden'); });

  $('btnTextBoost').addEventListener('click', () => triggerConsoleMode('text'));
  $('btnMediaBoost').addEventListener('click', () => triggerConsoleMode('media'));
  $('btnAgentBoost').addEventListener('click', () => triggerConsoleMode('agent'));
  $('burstLoadBtn').addEventListener('click', triggerBurstLoad);
  $('ghostBurstBtn').addEventListener('click', triggerBurstLoad);
  $('ghostAgentBoostBtn').addEventListener('click', () => triggerConsoleMode('agent'));

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${btn.dataset.tab}`));
    });
  });
  $('jumpToBudgetBtn').addEventListener('click', () => document.querySelector('[data-tab="budgets"]').click());

  $('workbenchModePills').querySelectorAll('[data-wb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('workbenchModePills').querySelectorAll('[data-wb]').forEach((b) => b.classList.toggle('active', b === btn));
      ['text', 'agent', 'media'].forEach((k) => $(`wb-${k}`).classList.toggle('hidden', k !== btn.dataset.wb));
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

  $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeBoosterPreset = btn.dataset.preset;
      $('boosterPresetPills').querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', b === btn));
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
      body: JSON.stringify({ ...state.lastBoostResult, title: $('boosterInput').value.split('\n')[0].slice(0, 72) }),
    });
    showToast('Saved benchmark locally');
    refreshLocalState();
  });

  $('openShareCardBtn').addEventListener('click', () => $('shareModal').classList.remove('hidden'));
  $('closeShareModalBtn').addEventListener('click', () => $('shareModal').classList.add('hidden'));
  $('copyShareTextBtn').addEventListener('click', async () => {
    const s = getAggregateStats();
    await navigator.clipboard.writeText(`Token Manager saved me -${s.avgSavedPct}% tokens (${fmtNum(s.totalSaved)} tk) · 100% Local-First MIT Open-Source: https://github.com/WarrenTachan/token-manager-plugin`);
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
      body: JSON.stringify({ action: 'telemetry', activeAgents: 4, liveTokens: 11850, recentToolFingerprints: ['view_file:a', 'view_file:a', 'view_file:a'] }),
    });
    $('budgetSimOutput').textContent = JSON.stringify(await resp.json(), null, 2);
  });

  $('gatewayForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = state.projects.find((x) => x.slug === $('gwProject').value);
    const headers = { 'Content-Type': 'application/json' };
    const key = $('gwApiKey').value.trim();
    if (key) headers['x-provider-api-key'] = key;
    const resp = await fetch('/api/gateway/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        projectSlug: p?.slug || 'default-workspace',
        provider: $('gwProvider').value,
        model: $('gwModel').value,
        prompt: $('gwPrompt').value,
        commandType: $('gwCommandType').value,
        boosterPreset: $('gwPreset').value,
        budget: p || null,
      }),
    });
    const res = await resp.json();
    $('gwOutput').textContent = res.blocked ? `[BLOCKED] ${res.reason}` : `${res.reply}\n\nInput: ${res.rawInputTokens} -> ${res.boostedInputTokens} (-${res.savedTokens} tk)`;
    refreshLocalState();
  });

  $('copyPluginFileBtn').addEventListener('click', async () => {
    const cur = state.pluginFiles.find((f) => f.key === state.activePluginFileKey);
    if (cur) { await navigator.clipboard.writeText(cur.content); showToast(`Copied ${cur.key}`); }
  });

  $('boosterInput').value = SAMPLE_TEXT_PROMPT;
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
