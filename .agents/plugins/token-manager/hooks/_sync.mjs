/**
 * Shared Antigravity hook helper: fail-open live-sync heartbeat to the Token Manager console.
 *
 * Every hook (session start, pre/post invocation, pre tool use, stop) calls `syncAgent()` so the
 * Mini Console shows live activity for as long as Antigravity is working, not only at turn start.
 * It never throws and never delays the agent by more than `timeoutMs`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLocalState } from '../../../../src/core/local-store.mjs';

const TRACE_FILE = path.join(os.homedir(), '.token-manager', 'hook-trace.log');

function trace(line) {
  let fd = null;
  try {
    fs.mkdirSync(path.dirname(TRACE_FILE), { recursive: true });
    fd = fs.openSync(TRACE_FILE, 'a+');
    const st = fs.fstatSync(fd);
    if (st.size > 256_000) {
      fs.ftruncateSync(fd, 0);
    }
    fs.writeSync(fd, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // tracing is best effort only
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export function resolveSyncUrl() {
  let url = String(process.env.TOKEN_MANAGER_SYNC_URL || '').trim();
  if (!url) {
    try {
      url = String(loadLocalState().liveSession?.syncUrl || '').trim();
    } catch {
      url = '';
    }
  }
  if (!url) url = 'http://127.0.0.1:8080';
  return /^https?:\/\//i.test(url) ? url.replace(/\/$/, '') : '';
}

export function isLocalAntigravityDisconnected() {
  try {
    const live = loadLocalState().liveSession;
    return live?.connectedProvider === 'antigravity' && live?.isConnected === false;
  } catch {
    return false;
  }
}

export function agentIdFor(payload) {
  return `antigravity-${String(payload?.conversationId || 'session').replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'session'}`;
}

/**
 * @param {object} payload hook stdin payload
 * @param {object} opts { hook, status, title, prompt, activityText, heartbeat, timeoutMs }
 */
export async function syncAgent(payload, opts = {}) {
  const { hook = 'hook', status = 'running', title = '', prompt = '', activityText = '', heartbeat = true, timeoutMs = 3500 } = opts;
  if (isLocalAntigravityDisconnected()) {
    trace(`${hook} skipped:disconnected`);
    return false;
  }
  const base = resolveSyncUrl();
  if (!base) {
    trace(`${hook} skipped:no-sync-url`);
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/telemetry/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        agentId: agentIdFor(payload),
        title: String(title || 'Antigravity Agent').replace(/\s+/g, ' ').slice(0, 64),
        prompt: String(prompt).slice(0, 20_000),
        activityText: String(activityText).slice(0, 20_000),
        heartbeat,
        status,
        provider: 'antigravity',
        model: 'antigravity-agent',
      }),
    });
    trace(`${hook} ${status} -> ${res.status}`);
    return res.ok;
  } catch (err) {
    trace(`${hook} ${status} failed:${String(err?.name || err)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
