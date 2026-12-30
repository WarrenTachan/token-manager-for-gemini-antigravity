import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countTokensWithAdapter, compareTokenizers } from '../src/core/exact-tokenizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

console.log('Testing exact-tokenizer adapter and npx CLI...');

// 1. Custom exact counter injection
const exact = countTokensWithAdapter({
  text: 'Hello world',
  customCounter: () => 2,
});
assert.equal(exact.tokens, 2);
assert.equal(exact.usageSource, 'exact_tokenizer');

// 2. Calibrated BPE mode
const cmp = compareTokenizers('สวัสดีครับ ช่วยตรวจไฟล์ src/core/booster.mjs');
assert.ok(cmp.rawHeuristic > 0);
assert.ok(cmp.calibratedBpe > 0);
assert.equal(cmp.usageSource, 'calibrated_heuristic');

// 3. CLI smoke tests (status, boost, count)
const statusOut = JSON.parse(execFileSync(process.execPath, [path.join(root, 'bin/token-manager.mjs'), 'status'], { encoding: 'utf8' }));
assert.equal(statusOut.name, 'token-manager');
assert.equal(statusOut.engineVersion, '3.1-multilingual');

const boostOut = JSON.parse(execFileSync(process.execPath, [path.join(root, 'bin/token-manager.mjs'), 'boost', '--preset', 'turbo', 'Hello assistant, could you please carefully inspect src/auth/session.mjs?'], { encoding: 'utf8' }));
assert.equal(boostOut.engineVersion, '3.1-multilingual');
assert.ok(boostOut.compressedText.includes('src/auth/session.mjs'));
assert.ok(boostOut.savedTokens > 0);

const countOut = JSON.parse(execFileSync(process.execPath, [path.join(root, 'bin/token-manager.mjs'), 'count', 'test payload'], { encoding: 'utf8' }));
assert.equal(countOut.usageSource, 'calibrated_heuristic');

console.log(`ALL EXACT TOKENIZER & CLI TESTS PASSED! (boost saved ${boostOut.compressionPct}%)`);
