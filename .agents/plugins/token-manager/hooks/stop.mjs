#!/usr/bin/env node
/**
 * Antigravity Stop Hook — Token Manager Turn Finalizer
 * Updates workspace timestamp cleanly without blocking agent stop.
 */
import fs from 'node:fs';
import { loadLocalState, saveLocalState, ensureProject, slugifyProject } from '../../../../src/core/local-store.mjs';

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
project.updatedAt = new Date().toISOString();
saveLocalState(state);

process.stdout.write(JSON.stringify({ decision: 'allow' }));
