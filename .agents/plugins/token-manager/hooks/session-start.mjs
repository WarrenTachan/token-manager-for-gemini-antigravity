#!/usr/bin/env node
/**
 * Antigravity SessionStart Hook — Token Manager
 * Initializes project budget state and injects concise Token Booster guidance once per session.
 */
import fs from 'node:fs';
import { loadLocalState, saveLocalState, ensureProject, slugifyProject } from '../../../../src/core/local-store.mjs';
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

const state = loadLocalState();
const project = ensureProject(state, slug, { name: slug });
state.activeProjectSlug = slug;
saveLocalState(state);

await syncAgent(payload, { hook: 'session-start', title: 'Antigravity session started' });

const pct = project.tokenBudget > 0
  ? ((project.usedTokens / project.tokenBudget) * 100).toFixed(1)
  : '0.0';

const msg = [
  `[Token Manager Active | Project: ${project.name}]`,
  `Budget: ${project.usedTokens.toLocaleString()} / ${project.tokenBudget.toLocaleString()} tokens (${pct}%) | Mode: ${project.enforcementMode} | Booster: ${project.boosterPreset}.`,
  `Efficiency Directive: Batch parallel tool calls, use line ranges on large files, cap verbose command outputs, and use compact @A2A handoffs between agents.`,
].join(' ');

process.stdout.write(
  JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: msg,
        },
      },
    ],
  })
);
