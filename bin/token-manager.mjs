#!/usr/bin/env node
/**
 * Token Manager npx CLI entrypoint (zero external deps).
 * Usage:
 *   token-manager status
 *   token-manager boost --preset turbo "text..."
 *   token-manager count "text..."
 */

import { runTokenBooster } from '../src/core/booster.mjs';
import { compareTokenizers } from '../src/core/exact-tokenizer.mjs';
import { loadLocalState } from '../src/core/local-store.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'status';

if (cmd === 'status') {
  const state = loadLocalState();
  const projects = Object.values(state.projects || {});
  console.log(JSON.stringify({
    name: 'token-manager',
    version: '1.4.0',
    engineVersion: '3.0-fast',
    projects: projects.map((p) => ({
      slug: p.slug,
      usedTokens: p.usedTokens || 0,
      tokenBudget: p.tokenBudget || 0,
      savedTokens: p.savedTokens || 0,
      enforcementMode: p.enforcementMode,
      boosterPreset: p.boosterPreset,
    })),
  }, null, 2));
} else if (cmd === 'boost') {
  let preset = 'turbo';
  const rest = [];
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--preset' && args[i + 1]) {
      preset = args[++i];
    } else {
      rest.push(args[i]);
    }
  }
  const text = rest.join(' ');
  const res = runTokenBooster({ text, preset, provider: 'gemini' });
  console.log(JSON.stringify({
    engineVersion: res.engineVersion,
    preset: res.preset,
    originalTokens: res.originalTokens,
    compressedTokens: res.compressedTokens,
    savedTokens: res.savedTokens,
    compressionPct: res.compressionPct,
    compressedText: res.compressedText,
    usageSource: 'heuristic',
  }, null, 2));
} else if (cmd === 'count') {
  const text = args.slice(1).join(' ');
  console.log(JSON.stringify(compareTokenizers(text), null, 2));
} else {
  console.error(`Unknown command: ${cmd}. Use: status | boost [--preset turbo|balanced|ultra_a2a] <text> | count <text>`);
  process.exit(1);
}
