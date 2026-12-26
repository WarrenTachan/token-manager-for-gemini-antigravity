#!/usr/bin/env node
/**
 * Antigravity PreInvocation Hook — Token Manager Budget Gate & Auto-Booster
 * Runs before every model invocation; debounces turn-level alerts on invocationNum === 0.
 * Enforces hard_stop termination if project budget is exhausted.
 */
import fs from 'node:fs';
import { loadLocalState, saveLocalState, ensureProject, slugifyProject } from '../../../../src/core/local-store.mjs';
import { estimateTokens } from '../../../../src/core/tokenizer.mjs';
import { evaluateBudget } from '../../../../src/core/providers.mjs';
import { syncAgent } from './_sync.mjs';

function readStdin() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

const payload = readStdin();
const wsPath = payload.workspacePaths?.[0] || payload.cwd || 'default-workspace';
const slug = slugifyProject(wsPath);
const invocationNum = Number(payload.invocationNum || 0);
const convId = String(payload.conversationId || 'default');

const state = loadLocalState();
const project = ensureProject(state, slug, { name: slug });
const incomingTokens = estimateTokens(payload.lastUserInput || '', project.defaultProvider, project.defaultModel);

// Show the agent in the console the moment the user sends a task (turn start), then heartbeat each model call.
const userInput = String(payload.lastUserInput || '');
await syncAgent(payload, {
  hook: 'pre-invocation',
  title: userInput || 'Antigravity Agent Turn',
  prompt: invocationNum === 0 ? userInput : '',
  heartbeat: invocationNum !== 0,
});

const decision = evaluateBudget({
  usedTokens: project.usedTokens,
  tokenBudget: project.tokenBudget,
  commandLimit: project.commandLimit,
  warnThresholdPct: project.warnThresholdPct,
  enforcementMode: project.enforcementMode,
  incomingTokens,
  requestedPreset: project.boosterPreset,
});

// Hard stop blocks execution immediately before calling the model
if (decision.action === 'block') {
  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          errorMessage: {
            userMessage: `[Token Manager · Hard Stop] ${decision.reason} ปรับงบ Token ได้ที่แดชบอร์ดหรือคำสั่ง tm_set_budget`,
          },
        },
      ],
      terminationBehavior: 'terminate',
    })
  );
  process.exit(0);
}

// Debounce warning / auto-boost notices so they inject once per threshold bucket per conversation
const bucketKey = `${convId}:${slug}:${decision.action}:${Math.floor(decision.utilizationPct / 10)}`;
if (invocationNum === 0 && (decision.action === 'warn' || decision.action === 'auto_boost')) {
  state.debouncedAlerts = state.debouncedAlerts || {};
  if (!state.debouncedAlerts[bucketKey]) {
    state.debouncedAlerts[bucketKey] = new Date().toISOString();
    saveLocalState(state);

    process.stdout.write(
      JSON.stringify({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: `[Token Manager] ${decision.reason} Switch to Ultra @A2A concise responses and minimize tool output volume.`,
            },
          },
        ],
        terminationBehavior: '',
      })
    );
    process.exit(0);
  }
}

process.stdout.write(JSON.stringify({ injectSteps: [], terminationBehavior: '' }));
