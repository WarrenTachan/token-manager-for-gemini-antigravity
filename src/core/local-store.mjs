/**
 * Local persistent JSON ledger for the Antigravity Plugin (Hooks & MCP Server).
 * Stored in $PLUGIN_DATA or ~/.token-manager/state.json so hooks and MCP tools
 * share real-time per-project budgets, usage logs, and booster stats across sessions.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getStorePath() {
  const baseDir = process.env.PLUGIN_DATA || process.env.TOKEN_MANAGER_DATA_DIR || path.join(os.homedir(), '.token-manager');
  fs.mkdirSync(baseDir, { recursive: true });
  return path.join(baseDir, 'state.json');
}

function defaultState() {
  const now = new Date().toISOString();
  return {
    version: 1,
    activeProjectSlug: 'default-workspace',
    projects: {
      'default-workspace': {
        slug: 'default-workspace',
        name: 'Default Workspace',
        tokenBudget: 500000,
        commandLimit: 35000,
        warnThresholdPct: 80,
        enforcementMode: 'auto_boost',
        boosterPreset: 'turbo',
        defaultProvider: 'gemini',
        defaultModel: 'gemini-2.5-flash',
        usedTokens: 0,
        savedTokens: 0,
        estimatedCostUsd: 0,
        savedCostUsd: 0,
        cacheHitTokens: 0,
        commandCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    },
    logs: [],
    debouncedAlerts: {},
    liveSession: {
      activeAgents: 1,
      liveTokens: 0,
      agentBoostEnabled: true,
      redAlertThreshold: 10000,
      recentToolFingerprints: [],
      codeTokensSaved: 0,
      updatedAt: now,
    },
  };
}

export function loadLocalState() {
  const filePath = getStorePath();
  try {
    if (!fs.existsSync(filePath)) {
      const init = defaultState();
      fs.writeFileSync(filePath, JSON.stringify(init, null, 2));
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...defaultState(), ...parsed };
  } catch {
    return defaultState();
  }
}

export function saveLocalState(state) {
  const filePath = getStorePath();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2));
  fs.renameSync(tmpPath, filePath);
}

export function slugifyProject(nameOrPath) {
  const base = path.basename(String(nameOrPath || 'default-workspace'));
  return (
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'default-workspace'
  );
}

export function ensureProject(state, slug, overrides = {}) {
  const cleanSlug = slugifyProject(slug);
  if (!state.projects[cleanSlug]) {
    const now = new Date().toISOString();
    state.projects[cleanSlug] = {
      slug: cleanSlug,
      name: overrides.name || cleanSlug,
      tokenBudget: overrides.tokenBudget ?? 500000,
      commandLimit: overrides.commandLimit ?? 35000,
      warnThresholdPct: overrides.warnThresholdPct ?? 80,
      enforcementMode: overrides.enforcementMode || 'auto_boost',
      boosterPreset: overrides.boosterPreset || 'turbo',
      defaultProvider: overrides.defaultProvider || 'gemini',
      defaultModel: overrides.defaultModel || 'gemini-2.5-flash',
      usedTokens: 0,
      savedTokens: 0,
      estimatedCostUsd: 0,
      savedCostUsd: 0,
      cacheHitTokens: 0,
      commandCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }
  return state.projects[cleanSlug];
}

export function appendLocalUsage(entry) {
  const state = loadLocalState();
  const slug = slugifyProject(entry.projectSlug || state.activeProjectSlug);
  const project = ensureProject(state, slug, { name: entry.projectName || slug });

  const totalNet = (entry.boostedInputTokens || 0) + (entry.outputTokens || 0);
  project.usedTokens += totalNet;
  project.savedTokens += entry.savedTokens || 0;
  project.cacheHitTokens += entry.cacheHitTokens || 0;
  project.estimatedCostUsd = Number((project.estimatedCostUsd + (entry.costUsd || 0)).toFixed(6));
  project.savedCostUsd = Number((project.savedCostUsd + (entry.savedCostUsd || 0)).toFixed(6));
  project.commandCount += 1;
  project.updatedAt = new Date().toISOString();

  const logRecord = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    projectSlug: slug,
    projectName: project.name,
    commandTitle: String(entry.commandTitle || 'Agent command').slice(0, 160),
    commandType: entry.commandType || 'chat',
    provider: entry.provider || project.defaultProvider,
    model: entry.model || project.defaultModel,
    rawInputTokens: entry.rawInputTokens || totalNet,
    boostedInputTokens: entry.boostedInputTokens || totalNet,
    outputTokens: entry.outputTokens || 0,
    savedTokens: entry.savedTokens || 0,
    cacheHitTokens: entry.cacheHitTokens || 0,
    boosterPreset: entry.boosterPreset || project.boosterPreset,
    costUsd: entry.costUsd || 0,
    savedCostUsd: entry.savedCostUsd || 0,
    status: entry.status || 'completed',
    createdAt: new Date().toISOString(),
  };

  state.logs.unshift(logRecord);
  if (state.logs.length > 500) state.logs.length = 500;

  saveLocalState(state);
  return { project, log: logRecord };
}
