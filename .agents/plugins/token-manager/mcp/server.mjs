#!/usr/bin/env node
/**
 * Antigravity Token Manager — Native Stdio MCP Server (JSON-RPC 2.0)
 *
 * Exposes 6 tools to Antigravity and any MCP-compatible AI client:
 *  - tm_get_dashboard: View token usage per project, per command, and provider totals
 *  - tm_set_budget: Set/update project token limits, warning threshold, enforcement & booster preset
 *  - tm_check_budget: Check remaining project budget before executing heavy tasks
 *  - tm_boost_context: Run the 5-Stage DeepSeek-inspired Token Booster compression engine
 *  - tm_log_usage: Record a command/task's token telemetry
 *  - tm_multi_ai_call: Call Gemini, OpenAI (ChatGPT), Claude, or DeepSeek via boosted gateway
 */

import readline from 'node:readline';
import {
  loadLocalState,
  saveLocalState,
  updateLocalState,
  ensureProject,
  appendLocalUsage,
  slugifyProject,
} from '../../../../src/core/local-store.mjs';
import { runTokenBooster } from '../../../../src/core/booster.mjs';
import {
  distillAgentCode,
  extractMinimalDiff,
  compactFileTree,
  encodeAgentHandoff,
  evaluateAgentTelemetry,
} from '../../../../src/core/agent-booster.mjs';
import { runMediaBooster } from '../../../../src/core/media-booster.mjs';
import { evaluateBudget, executeGatewayCall } from '../../../../src/core/providers.mjs';
import { PROVIDER_CATALOG } from '../../../../src/core/tokenizer.mjs';

const SERVER_INFO = {
  name: 'token-manager',
  version: '1.0.0',
};

const TOOLS = [
  {
    name: 'tm_get_dashboard',
    description:
      'Get Token Manager dashboard telemetry: total tokens used, tokens saved by Booster, estimated cost savings, per-project budget utilization, and recent per-command logs.',
    inputSchema: {
      type: 'object',
      properties: {
        projectSlug: { type: 'string', description: 'Optional project slug to filter by.' },
        limit: { type: 'integer', description: 'Max recent command logs to return (default 15).' },
      },
    },
  },
  {
    name: 'tm_set_budget',
    description:
      'Configure a project token budget, per-command cap, warning threshold percentage, enforcement mode (warn | auto_boost | hard_stop), and Token Booster preset (off | balanced | turbo | ultra_a2a).',
    inputSchema: {
      type: 'object',
      required: ['projectSlug'],
      properties: {
        projectSlug: { type: 'string', description: 'Project identifier or name.' },
        name: { type: 'string', description: 'Display name of the project.' },
        tokenBudget: { type: 'integer', description: 'Max total tokens allowed for the project.' },
        commandLimit: { type: 'integer', description: 'Max tokens per single command.' },
        warnThresholdPct: { type: 'integer', description: 'Warning threshold percentage (10-99).' },
        enforcementMode: { type: 'string', enum: ['warn', 'auto_boost', 'hard_stop'] },
        boosterPreset: { type: 'string', enum: ['off', 'balanced', 'turbo', 'ultra_a2a'] },
        defaultProvider: { type: 'string', enum: ['gemini', 'openai', 'claude', 'deepseek'] },
        defaultModel: { type: 'string' },
      },
    },
  },
  {
    name: 'tm_check_budget',
    description: 'Check remaining token budget and whether an upcoming command is allowed, auto-boosted, warned, or hard-blocked.',
    inputSchema: {
      type: 'object',
      properties: {
        projectSlug: { type: 'string' },
        estimatedIncomingTokens: { type: 'integer' },
      },
    },
  },
  {
    name: 'tm_boost_context',
    description:
      'Run the 5-Stage DeepSeek-inspired Token Booster on a prompt, multi-turn conversation, code file, terminal log, or agent-to-agent handoff to save tokens and accelerate prefill latency while preserving semantics.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string', description: 'Raw text, code, logs, or conversation to compress.' },
        preset: { type: 'string', enum: ['balanced', 'turbo', 'ultra_a2a'], default: 'turbo' },
        contentType: {
          type: 'string',
          enum: ['auto', 'prompt', 'conversation', 'code', 'logs', 'a2a_handoff'],
          default: 'auto',
        },
        provider: { type: 'string', enum: ['gemini', 'openai', 'claude', 'deepseek'], default: 'gemini' },
      },
    },
  },
  {
    name: 'tm_log_usage',
    description: 'Record a completed AI command or agent step into the Token Manager ledger.',
    inputSchema: {
      type: 'object',
      required: ['commandTitle', 'boostedInputTokens'],
      properties: {
        projectSlug: { type: 'string' },
        commandTitle: { type: 'string' },
        commandType: { type: 'string', enum: ['chat', 'code_explore', 'agent_handoff', 'tool_output', 'completion'] },
        provider: { type: 'string', enum: ['gemini', 'openai', 'claude', 'deepseek'] },
        model: { type: 'string' },
        rawInputTokens: { type: 'integer' },
        boostedInputTokens: { type: 'integer' },
        outputTokens: { type: 'integer' },
        savedTokens: { type: 'integer' },
      },
    },
  },
  {
    name: 'tm_multi_ai_call',
    description:
      'Route a prompt through Token Manager to Google Gemini, OpenAI ChatGPT, Anthropic Claude, or DeepSeek with automatic Token Booster compression and project budget guardrails.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        projectSlug: { type: 'string' },
        provider: { type: 'string', enum: ['gemini', 'openai', 'claude', 'deepseek'] },
        model: { type: 'string' },
        prompt: { type: 'string' },
        systemPrompt: { type: 'string' },
        boosterPreset: { type: 'string', enum: ['off', 'balanced', 'turbo', 'ultra_a2a'] },
      },
    },
  },
  {
    name: 'tm_agent_boost',
    description:
      'Real AI Agent code & context reducer: distill source code (collapse bodies, strip comments/logs), extract minimal unified diffs, compact file trees, encode @A2A/1 handoffs, and evaluate live active agent / >10,000 token RED ALERT telemetry.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['distill_code', 'minimal_diff', 'compact_tree', 'encode_handoff', 'telemetry'] },
        source: { type: 'string', description: 'Source code or file listing to compress.' },
        before: { type: 'string', description: 'Original file content for minimal_diff.' },
        after: { type: 'string', description: 'Modified file content for minimal_diff.' },
        level: { type: 'string', enum: ['light', 'aggressive'], default: 'aggressive' },
        goal: { type: 'string' },
        files: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'tm_media_boost',
    description:
      'Optimize Image/Video AI Agents with structured visual prompt compilation, ffmpeg 480p 2fps downscale command generation, Draft-First savings, and Max-2 retry guardrails.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { type: 'string' },
        mediaType: { type: 'string', enum: ['video', 'image'], default: 'video' },
        resolution: { type: 'string', enum: ['720p', '1080p', '4k'], default: '1080p' },
        durationSec: { type: 'integer', default: 8 },
      },
    },
  },
  {
    name: 'tm_sync_modes',
    description:
      'Read or update active Boost modes (Text Boost, Media Boost, Agent Boost) and connected AI model state, syncing between Antigravity and the Token Manager Web Console.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'boolean', description: 'Enable or disable Text Boost mode.' },
        media: { type: 'boolean', description: 'Enable or disable Media Boost mode.' },
        agent: { type: 'boolean', description: 'Enable or disable Agent Boost mode.' },
        provider: { type: 'string', enum: ['gemini', 'openai', 'claude', 'deepseek'] },
        model: { type: 'string' },
        isConnected: { type: 'boolean' },
      },
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === 'tm_get_dashboard') {
    const state = loadLocalState();
    const projects = Object.values(state.projects);
    const filteredProjects = args.projectSlug
      ? projects.filter((p) => p.slug === slugifyProject(args.projectSlug))
      : projects;
    const limit = Math.min(100, Math.max(1, Number(args.limit || 15)));
    const logs = (args.projectSlug
      ? state.logs.filter((l) => l.projectSlug === slugifyProject(args.projectSlug))
      : state.logs
    ).slice(0, limit);

    const totals = filteredProjects.reduce(
      (acc, p) => {
        acc.usedTokens += p.usedTokens;
        acc.savedTokens += p.savedTokens;
        acc.cacheHitTokens += p.cacheHitTokens;
        acc.estimatedCostUsd += p.estimatedCostUsd;
        acc.savedCostUsd += p.savedCostUsd;
        acc.commandCount += p.commandCount;
        return acc;
      },
      { usedTokens: 0, savedTokens: 0, cacheHitTokens: 0, estimatedCostUsd: 0, savedCostUsd: 0, commandCount: 0 }
    );

    return {
      totals,
      projects: filteredProjects,
      recentCommands: logs,
      supportedProviders: Object.keys(PROVIDER_CATALOG),
    };
  }

  if (name === 'tm_set_budget') {
    const state = loadLocalState();
    const slug = slugifyProject(args.projectSlug);
    const project = ensureProject(state, slug, { name: args.name || args.projectSlug });
    if (args.name) project.name = String(args.name).slice(0, 80);
    if (Number.isFinite(args.tokenBudget) && args.tokenBudget >= 1000) project.tokenBudget = Math.round(args.tokenBudget);
    if (Number.isFinite(args.commandLimit) && args.commandLimit >= 100) project.commandLimit = Math.round(args.commandLimit);
    if (Number.isFinite(args.warnThresholdPct)) {
      project.warnThresholdPct = Math.min(99, Math.max(10, Math.round(args.warnThresholdPct)));
    }
    if (args.enforcementMode) project.enforcementMode = args.enforcementMode;
    if (args.boosterPreset) project.boosterPreset = args.boosterPreset;
    if (args.defaultProvider) project.defaultProvider = args.defaultProvider;
    if (args.defaultModel) project.defaultModel = args.defaultModel;
    project.updatedAt = new Date().toISOString();
    state.activeProjectSlug = slug;
    saveLocalState(state);
    return { updated: true, project };
  }

  if (name === 'tm_check_budget') {
    const state = loadLocalState();
    const slug = slugifyProject(args.projectSlug || state.activeProjectSlug);
    const project = ensureProject(state, slug);
    const decision = evaluateBudget({
      usedTokens: project.usedTokens,
      tokenBudget: project.tokenBudget,
      commandLimit: project.commandLimit,
      warnThresholdPct: project.warnThresholdPct,
      enforcementMode: project.enforcementMode,
      incomingTokens: Number(args.estimatedIncomingTokens || 0),
      requestedPreset: project.boosterPreset,
    });
    return { project: project.name, slug, ...decision };
  }

  if (name === 'tm_boost_context') {
    return runTokenBooster({
      text: args.text || '',
      preset: args.preset || 'turbo',
      contentType: args.contentType || 'auto',
      provider: args.provider || 'gemini',
    });
  }

  if (name === 'tm_log_usage') {
    return appendLocalUsage({
      projectSlug: args.projectSlug,
      commandTitle: args.commandTitle,
      commandType: args.commandType || 'chat',
      provider: args.provider,
      model: args.model,
      rawInputTokens: args.rawInputTokens ?? args.boostedInputTokens,
      boostedInputTokens: args.boostedInputTokens,
      outputTokens: args.outputTokens || 0,
      savedTokens: args.savedTokens || Math.max(0, (args.rawInputTokens || 0) - args.boostedInputTokens),
    });
  }

  if (name === 'tm_multi_ai_call') {
    const state = loadLocalState();
    const slug = slugifyProject(args.projectSlug || state.activeProjectSlug);
    const project = ensureProject(state, slug);
    const res = await executeGatewayCall({
      provider: args.provider || project.defaultProvider,
      model: args.model || project.defaultModel,
      prompt: args.prompt || '',
      systemPrompt: args.systemPrompt || '',
      boosterPreset: args.boosterPreset || project.boosterPreset,
      budget: project,
      simulateIfNoKey: true,
    });
    if (!res.blocked) {
      appendLocalUsage({
        projectSlug: slug,
        projectName: project.name,
        commandTitle: String(args.prompt || '').slice(0, 100) || 'Gateway Call',
        commandType: 'chat',
        provider: res.provider,
        model: res.model,
        rawInputTokens: res.rawInputTokens,
        boostedInputTokens: res.boostedInputTokens,
        outputTokens: res.outputTokens,
        savedTokens: res.savedTokens,
        cacheHitTokens: res.cacheHitTokens,
        boosterPreset: res.boosterPreset,
        costUsd: res.costUsd,
        savedCostUsd: res.savedCostUsd,
        status: res.status,
      });
    }
    return res;
  }

  if (name === 'tm_agent_boost') {
    const action = args.action || 'distill_code';
    if (action === 'distill_code') {
      const out = distillAgentCode(args.source || '', { level: args.level || 'aggressive' });
      const state = loadLocalState();
      state.liveSession = state.liveSession || { activeAgents: 1, liveTokens: 0, codeTokensSaved: 0 };
      state.liveSession.codeTokensSaved = (state.liveSession.codeTokensSaved || 0) + out.savedTokens;
      state.liveSession.liveTokens = Math.max(0, (state.liveSession.liveTokens || 0) - out.savedTokens);
      saveLocalState(state);
      return out;
    }
    if (action === 'minimal_diff') {
      return extractMinimalDiff(args.before || '', args.after || '');
    }
    if (action === 'compact_tree') {
      return compactFileTree(args.source || '');
    }
    if (action === 'encode_handoff') {
      const state = loadLocalState();
      const live = state.liveSession || { activeAgents: 1, liveTokens: 0 };
      return {
        handoff: encodeAgentHandoff({
          goal: args.goal || '',
          files: args.files || [],
          activeAgents: live.activeAgents,
          liveTokens: live.liveTokens,
        }),
      };
    }
    if (action === 'telemetry') {
      const state = loadLocalState();
      const live = state.liveSession || { activeAgents: 1, liveTokens: 0, recentToolFingerprints: [] };
      return evaluateAgentTelemetry({
        activeAgents: live.activeAgents,
        liveTokens: live.liveTokens,
        recentToolFingerprints: live.recentToolFingerprints,
      });
    }
    throw new Error(`Unsupported tm_agent_boost action: ${action}`);
  }

  if (name === 'tm_media_boost') {
    return runMediaBooster({
      prompt: args.prompt || '',
      mediaType: args.mediaType || 'video',
      resolution: args.resolution || '1080p',
      durationSec: Number(args.durationSec || 8),
    });
  }

  if (name === 'tm_sync_modes') {
    const updated = updateLocalState((state) => {
      const live = state.liveSession || {};
      if (typeof args.text === 'boolean') live.textBoostEnabled = args.text;
      if (typeof args.media === 'boolean') live.mediaBoostEnabled = args.media;
      if (typeof args.agent === 'boolean') live.agentBoostEnabled = args.agent;
      if (typeof args.isConnected === 'boolean') live.isConnected = args.isConnected;
      if (typeof args.provider === 'string' && PROVIDER_CATALOG[args.provider]) {
        live.connectedProvider = args.provider;
      }
      if (typeof args.model === 'string' && args.model.trim()) {
        live.connectedModel = args.model.trim().slice(0, 80);
      }
      live.activeModes = [
        ...(live.textBoostEnabled ? ['text'] : []),
        ...(live.mediaBoostEnabled ? ['media'] : []),
        ...(live.agentBoostEnabled ? ['agent'] : []),
      ];
      live.syncSource = 'antigravity';
      live.updatedAt = new Date().toISOString();
      state.liveSession = live;
      return live;
    });

    const syncUrl = String(process.env.TOKEN_MANAGER_SYNC_URL || updated.syncUrl || '').trim();
    if (syncUrl && /^https?:\/\//i.test(syncUrl)) {
      try {
        await fetch(`${syncUrl.replace(/\/$/, '')}/api/telemetry/modes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: updated.textBoostEnabled,
            media: updated.mediaBoostEnabled,
            agent: updated.agentBoostEnabled,
            syncSource: 'antigravity',
          }),
        });
      } catch {
        // Fail open if remote console is offline
      }
    }

    return {
      synced: true,
      modes: {
        text: updated.textBoostEnabled,
        media: updated.mediaBoostEnabled,
        agent: updated.agentBoostEnabled,
      },
      activeModes: updated.activeModes,
      connectedProvider: updated.connectedProvider,
      connectedModel: updated.connectedModel,
      isConnected: updated.isConnected,
      updatedAt: updated.updatedAt,
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = req;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === 'notifications/initialized') {
    return;
  }

  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    try {
      const data = await handleToolCall(params?.name, params?.arguments || {});
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
    } catch (err) {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: String(err?.message || err) }],
        },
      });
    }
    return;
  }

  if (id !== undefined) {
    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
});
