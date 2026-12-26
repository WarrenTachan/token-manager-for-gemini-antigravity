/**
 * Local persistent JSON ledger for Token Manager (Hooks, MCP Server & Local Dashboard).
 * Uses exclusive lockfile (`wx`) + atomic PID-scoped temp rename (`updateLocalState`)
 * to prevent CWE-367 TOCTOU race conditions across concurrent HTTP & Hook writers.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getStorePath() {
  const baseDir =
    process.env.PLUGIN_DATA ||
    process.env.TOKEN_MANAGER_DATA_DIR ||
    path.join(os.homedir(), '.token-manager');
  fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });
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
    boosterRuns: [],
    debouncedAlerts: {},
    liveSession: {
      activeAgents: 0,
      liveTokens: 0,
      rawRequestTokens: 0,
      boostedRequestTokens: 0,
      lastReductionPct: 0,
      latencyBeforeMs: 0,
      latencyAfterMs: 0,
      latencyMode: 'idle',
      textBoostEnabled: true,
      mediaBoostEnabled: true,
      agentBoostEnabled: true,
      activeModes: ['text', 'media', 'agent'],
      connectedProvider: 'antigravity',
      connectedModel: 'antigravity-agent',
      isConnected: true,
      redAlertThreshold: 10000,
      recentToolFingerprints: [],
      codeTokensSaved: 0,
      cumulativeUsedTokens: 0,
      cumulativeSavedTokens: 0,
      cumulativeCostUsd: 0,
      cumulativeSavedCostUsd: 0,
      cumulativeCacheTokens: 0,
      cumulativeCommands: 0,
      activeWorkload: null,
      requestStack: [],
      syncUrl: '',
      syncSource: 'antigravity',
      updatedAt: now,
    },
  };
}

function readStateUnlocked(filePath) {
  const base = defaultState();
  try {
    if (!fs.existsSync(filePath)) {
      return base;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      ...base,
      ...parsed,
      liveSession: {
        ...base.liveSession,
        ...(parsed.liveSession || {}),
      },
    };
  } catch {
    return base;
  }
}

function writeStateAtomic(filePath, state) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function acquireLock(lockPath, maxWaitMs = 1500) {
  const start = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeSync(fd, `${process.pid}\n`);
      fs.closeSync(fd);
      return true;
    } catch (err) {
      if (err?.code !== 'EEXIST') return false;
      // Recover stale lock older than 5 seconds
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > 5000) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - start > maxWaitMs) return false;
      // Short synchronous backoff using Atomics.wait on a local buffer
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
}

function releaseLock(lockPath) {
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // Lock already released
  }
}

export function loadLocalState() {
  const filePath = getStorePath();
  if (!fs.existsSync(filePath)) {
    return updateLocalState((state) => state);
  }
  return readStateUnlocked(filePath);
}

export function saveLocalState(state) {
  const filePath = getStorePath();
  const lockPath = `${filePath}.lock`;
  const locked = acquireLock(lockPath);
  try {
    writeStateAtomic(filePath, state);
  } finally {
    if (locked) releaseLock(lockPath);
  }
}

/**
 * Atomic Read-Modify-Write transaction protected by exclusive lockfile (eliminates CWE-367 TOCTOU).
 */
export function updateLocalState(mutator) {
  const filePath = getStorePath();
  const lockPath = `${filePath}.lock`;
  const locked = acquireLock(lockPath);
  try {
    const state = readStateUnlocked(filePath);
    const result = mutator(state);
    writeStateAtomic(filePath, state);
    return result !== undefined ? result : state;
  } finally {
    if (locked) releaseLock(lockPath);
  }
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
  return updateLocalState((state) => {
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

    return { project, log: logRecord };
  });
}
