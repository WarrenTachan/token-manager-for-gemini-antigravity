/**
 * Real AI Model Connection Manager (RAM-only session registry)
 *
 * - External AI providers (Gemini, Claude, DeepSeek, Qwen, OpenAI) are verified
 *   live against their official API endpoints before marking Connected.
 * - API keys live strictly in process RAM and are NEVER written to state.json or
 *   returned in any HTTP response.
 * - Disconnecting a model wipes its RAM key, aborts any in-flight upstream HTTP
 *   requests for that provider, and blocks further gateway/agent calls until reconnected.
 */

import { verifyProviderConnection } from './providers.mjs';

const connectedSessions = new Map();
const disconnectedProviders = new Set();
const activeControllers = new Map();

export function isProviderExplicitlyDisconnected(provider) {
  return disconnectedProviders.has(String(provider || ''));
}

export function isProviderConnected(provider) {
  const id = String(provider || 'antigravity');
  if (disconnectedProviders.has(id)) return false;
  if (id === 'antigravity') return true;
  return connectedSessions.has(id);
}

export function getConnectedProvidersList() {
  const out = [];
  if (!disconnectedProviders.has('antigravity')) out.push('antigravity');
  for (const provider of connectedSessions.keys()) {
    if (!disconnectedProviders.has(provider)) out.push(provider);
  }
  return out;
}

export function getConnectedSessionMeta(provider) {
  const sess = connectedSessions.get(String(provider || ''));
  if (!sess) return null;
  return {
    model: sess.model,
    connectedAt: sess.connectedAt,
    verifiedLatencyMs: sess.verifiedLatencyMs,
  };
}

export function getProviderApiKey(provider) {
  const id = String(provider || '');
  if (disconnectedProviders.has(id)) return '';
  return connectedSessions.get(id)?.apiKey || '';
}

export async function connectProviderSession({ provider = 'antigravity', model = null, apiKey = '' } = {}) {
  const id = String(provider || 'antigravity');
  if (id === 'antigravity') {
    disconnectedProviders.delete('antigravity');
    return {
      ok: true,
      status: 200,
      provider: 'antigravity',
      providerName: 'Antigravity',
      model: 'antigravity-agent',
      modelName: 'Antigravity',
      latencyMs: 0,
      verifiedAt: new Date().toISOString(),
    };
  }

  const candidateKey = String(apiKey || connectedSessions.get(id)?.apiKey || '').trim();
  if (!candidateKey) {
    return {
      ok: false,
      status: 400,
      needsApiKey: true,
      error: `Enter an API key to verify and connect ${id}.`,
    };
  }

  const verified = await verifyProviderConnection({ provider: id, model, apiKey: candidateKey });
  if (!verified.ok) {
    return verified;
  }

  disconnectedProviders.delete(id);
  connectedSessions.set(id, {
    apiKey: candidateKey,
    model: verified.model,
    connectedAt: verified.verifiedAt,
    verifiedLatencyMs: verified.latencyMs,
  });
  return verified;
}

export function disconnectProviderSession(provider = 'antigravity') {
  const id = String(provider || 'antigravity');
  disconnectedProviders.add(id);
  connectedSessions.delete(id);

  let abortedRequests = 0;
  const set = activeControllers.get(id);
  if (set && set.size > 0) {
    for (const ctrl of set) {
      try {
        ctrl.abort(new Error(`Provider ${id} disconnected by user`));
        abortedRequests++;
      } catch {
        // ignore already-settled controller
      }
    }
    set.clear();
  }
  return { provider: id, disconnected: true, abortedRequests };
}

export function trackProviderRequest(provider) {
  const id = String(provider || 'gemini');
  const controller = new AbortController();
  let set = activeControllers.get(id);
  if (!set) {
    set = new Set();
    activeControllers.set(id, set);
  }
  set.add(controller);
  return {
    controller,
    release() {
      set.delete(controller);
    },
  };
}
