/**
 * Optional Exact Tokenizer Adapter for Token Manager.
 *
 * Supports:
 * 1. Provider-exact token count injection (`customCounter` e.g. Gemini countTokens or tiktoken)
 *    -> marks usageSource: "provider" (or "exact_tokenizer")
 * 2. Zero-dependency calibrated BPE-like heuristic (`calibrated_bpe`)
 *    -> marks usageSource: "calibrated_heuristic" (never misrepresented as billed totals)
 */

import { estimateTokens } from './tokenizer.mjs';

export function countTokensWithAdapter({
  text = '',
  provider = 'gemini',
  model = null,
  customCounter = null,
  mode = 'calibrated_bpe',
} = {}) {
  const input = String(text || '');
  if (!input) {
    return { tokens: 0, usageSource: customCounter ? 'exact_tokenizer' : 'calibrated_heuristic', mode };
  }

  if (typeof customCounter === 'function') {
    const exact = customCounter(input, { provider, model });
    if (Number.isSafeInteger(exact) && exact >= 0) {
      return {
        tokens: exact,
        usageSource: 'exact_tokenizer',
        mode: 'custom_counter',
      };
    }
  }

  const base = estimateTokens(input, provider, model);
  if (mode === 'raw_heuristic') {
    return {
      tokens: base,
      usageSource: 'heuristic',
      mode: 'raw_heuristic',
    };
  }

  // Calibrated BPE approximation: slightly tighter on ASCII words, safer on Thai combining marks
  const utf8Bytes = Buffer.byteLength(input, 'utf8');
  const byteFloor = Math.ceil(utf8Bytes / 4.2);
  const tokens = Math.max(1, Math.round(base * 0.8 + byteFloor * 0.2));
  return {
    tokens,
    usageSource: 'calibrated_heuristic',
    mode: 'calibrated_bpe',
  };
}

export function compareTokenizers(text = '', options = {}) {
  const raw = countTokensWithAdapter({ ...options, text, mode: 'raw_heuristic' });
  const calibrated = countTokensWithAdapter({ ...options, text, mode: 'calibrated_bpe' });
  return {
    chars: String(text || '').length,
    utf8Bytes: Buffer.byteLength(String(text || ''), 'utf8'),
    rawHeuristic: raw.tokens,
    calibratedBpe: calibrated.tokens,
    delta: calibrated.tokens - raw.tokens,
    usageSource: calibrated.usageSource,
  };
}
