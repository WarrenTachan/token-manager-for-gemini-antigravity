/**
 * Multilingual Token-Tax Detector, Core Pack & Dynamic Language Sector Loader
 * (Zero-GPU, Pure JS).
 *
 * Architecture:
 * - Core Pack (`./lang-packs/`): eager-loaded lightweight default (`th.mjs`).
 * - Dynamic Language Sectors (`./lang-sectors/`): `zh.mjs`, `ja.mjs`, `ko.mjs`,
 *   `vi.mjs`, `id.mjs` are grouped by sector (`east-asia`, `sea-latin`) and loaded
 *   lazily on demand via dynamic `import()` so unused languages cost zero startup
 *   memory and zero parse time.
 *
 * Missing/pruned packs or sectors are silently skipped with zero errors.
 * Token counts remain heuristic estimates; never auto-translates user prose.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const PACKS_DIR = join(THIS_DIR, 'lang-packs');
const SECTORS_DIR = join(THIS_DIR, 'lang-sectors');

export const CORE_PACK_CODES = ['th'];
export const DYNAMIC_SECTOR_CODES = ['zh', 'ja', 'ko', 'vi', 'id'];
export const AVAILABLE_PACK_CODES = [...CORE_PACK_CODES, ...DYNAMIC_SECTOR_CODES];

export const LANGUAGE_SECTORS = {
  'thai': ['th'],
  'east-asia': ['zh', 'ja', 'ko'],
  'sea-latin': ['vi', 'id'],
  'other-high-tax': ['ar', 'hi'],
  'cyrillic': ['ru'],
  'baseline-latin': ['en'],
};

const LANG_TO_SECTOR = new Map();
for (const [sector, codes] of Object.entries(LANGUAGE_SECTORS)) {
  for (const code of codes) {
    LANG_TO_SECTOR.set(code, sector);
  }
}

export function getLanguageSector(code = 'en') {
  return LANG_TO_SECTOR.get(code) || 'baseline-latin';
}

// 1. Eager-load only core pack(s) present in ./lang-packs/
const INSTALLED_PACKS = new Map();
for (const code of CORE_PACK_CODES) {
  const packPath = join(PACKS_DIR, `${code}.mjs`);
  if (!existsSync(packPath)) continue;
  try {
    const mod = await import(pathToFileURL(packPath).href);
    INSTALLED_PACKS.set(code, {
      code,
      source: 'pack',
      sector: getLanguageSector(code),
      name: mod.PACK_NAME || code,
      fillerRules: Array.isArray(mod.FILLER_RULES) ? mod.FILLER_RULES : [],
      turboShorthand: Array.isArray(mod.TURBO_SHORTHAND) ? mod.TURBO_SHORTHAND : [],
    });
  } catch {
    // Ignore corrupted/removed optional pack to keep startup resilient
  }
}

// 2. Dynamic sector registry & lazy cache (./lang-sectors/*.mjs — 0 eager imports!)
const LOADED_SECTORS = new Map();
const INFLIGHT_SECTORS = new Map();

export function getInstalledLanguagePacks() {
  return [...INSTALLED_PACKS.keys()];
}

export function getAvailableLanguageSectors() {
  const available = {};
  for (const [sector, codes] of Object.entries(LANGUAGE_SECTORS)) {
    const present = codes.filter((c) => {
      if (CORE_PACK_CODES.includes(c)) return INSTALLED_PACKS.has(c);
      if (DYNAMIC_SECTOR_CODES.includes(c)) return existsSync(join(SECTORS_DIR, `${c}.mjs`));
      return false;
    });
    if (present.length > 0) available[sector] = present;
  }
  return available;
}

export function getLoadedLanguageSectors() {
  return [...LOADED_SECTORS.keys()];
}

/**
 * Dynamically load a single language sector module (`zh`, `ja`, `ko`, `vi`, `id`)
 * on demand. Caches loaded modules in memory and deduplicates concurrent loads.
 */
export async function loadLanguageSector(code) {
  if (!DYNAMIC_SECTOR_CODES.includes(code)) return null;
  if (LOADED_SECTORS.has(code)) return LOADED_SECTORS.get(code);
  if (INFLIGHT_SECTORS.has(code)) return INFLIGHT_SECTORS.get(code);

  const sectorPath = join(SECTORS_DIR, `${code}.mjs`);
  if (!existsSync(sectorPath)) return null;

  const loadPromise = (async () => {
    try {
      const mod = await import(pathToFileURL(sectorPath).href);
      const entry = {
        code,
        source: 'sector-dynamic',
        sector: getLanguageSector(code),
        name: mod.PACK_NAME || code,
        fillerRules: Array.isArray(mod.FILLER_RULES) ? mod.FILLER_RULES : [],
        turboShorthand: Array.isArray(mod.TURBO_SHORTHAND) ? mod.TURBO_SHORTHAND : [],
      };
      LOADED_SECTORS.set(code, entry);
      return entry;
    } catch {
      return null;
    } finally {
      INFLIGHT_SECTORS.delete(code);
    }
  })();

  INFLIGHT_SECTORS.set(code, loadPromise);
  return loadPromise;
}

/**
 * Dynamically load multiple language sector codes (or a whole sector name such as 'east-asia').
 */
export async function preloadLanguageSectors(codesOrSectors = []) {
  const targetCodes = new Set();
  for (const item of codesOrSectors) {
    if (LANGUAGE_SECTORS[item]) {
      for (const c of LANGUAGE_SECTORS[item]) {
        if (DYNAMIC_SECTOR_CODES.includes(c)) targetCodes.add(c);
      }
    } else if (DYNAMIC_SECTOR_CODES.includes(item)) {
      targetCodes.add(item);
    }
  }
  const results = await Promise.all([...targetCodes].map((c) => loadLanguageSector(c)));
  return results.filter(Boolean).map((entry) => entry.code);
}

/**
 * Clear dynamic sector cache (useful for tests or memory pressure relief).
 */
export function clearDynamicSectorCache() {
  LOADED_SECTORS.clear();
}

const HIGH_TAX_LANGS = new Set(['th', 'ar', 'hi', 'ko', 'ja', 'vi']);
const MEDIUM_TAX_LANGS = new Set(['zh', 'ru', 'id']);

const VI_DIACRITIC_RE = /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0-\u01B0\u1EA0-\u1EF9]/;
const ID_STOPWORD_RE = /\b(?:tolong|mohon|silakan|terima\s+kasih|bisakah|apakah|bagaimana|periksa|konfigurasi|aplikasi|basis\s+data|variabel|kesalahan|dokumentasi|dengan|untuk|tanpa|mengubah|tidak|yang|saya|anda)\b/gi;

/**
 * Single-pass Unicode script detector with Vietnamese & Indonesian disambiguation.
 */
export function detectLocalLanguage(text = '') {
  const s = String(text || '');
  const counts = {
    th: 0,
    ja: 0,
    zh: 0,
    ko: 0,
    ar: 0,
    hi: 0,
    ru: 0,
    vi: 0,
    id: 0,
    en: 0,
  };

  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0e00 && c <= 0x0e7f) counts.th++;
    else if ((c >= 0x3040 && c <= 0x309f) || (c >= 0x30a0 && c <= 0x30ff)) counts.ja++;
    else if (c >= 0x4e00 && c <= 0x9fff) counts.zh++;
    else if ((c >= 0xac00 && c <= 0xd7af) || (c >= 0x1100 && c <= 0x11ff)) counts.ko++;
    else if (c >= 0x0600 && c <= 0x06ff) counts.ar++;
    else if (c >= 0x0900 && c <= 0x097f) counts.hi++;
    else if (c >= 0x0400 && c <= 0x04ff) counts.ru++;
    else if (
      c === 0x0102 || c === 0x0103 || c === 0x0110 || c === 0x0111 ||
      c === 0x0128 || c === 0x0129 || c === 0x0168 || c === 0x0169 ||
      (c >= 0x01a0 && c <= 0x01b0) || (c >= 0x1ea0 && c <= 0x1ef9)
    ) {
      counts.vi++;
    } else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) {
      counts.en++;
    }
  }

  // Disambiguate Japanese (Kanji + Kana) vs Chinese (CJK without Kana)
  const effectiveCounts = { ...counts };
  if (effectiveCounts.ja >= 2 && effectiveCounts.zh > 0) {
    effectiveCounts.ja += effectiveCounts.zh;
    effectiveCounts.zh = 0;
  }

  // Disambiguate Vietnamese (Latin with Vietnamese diacritics) vs English
  if (effectiveCounts.vi >= 2 || (effectiveCounts.vi >= 1 && VI_DIACRITIC_RE.test(s))) {
    effectiveCounts.vi = Math.max(effectiveCounts.vi, effectiveCounts.en);
    effectiveCounts.en = 0;
  } else if (effectiveCounts.en >= 8) {
    // Disambiguate Indonesian (Latin without Vietnamese diacritics) via lexical markers
    const idHits = s.match(ID_STOPWORD_RE);
    if (idHits && idHits.length >= 2) {
      effectiveCounts.id = effectiveCounts.en;
      effectiveCounts.en = 0;
    }
  }

  const detected = Object.entries(effectiveCounts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);

  const primary = detected[0] || 'en';
  const sector = getLanguageSector(primary);
  const isMixed = detected.length > 1;
  const tokenizerTaxTier = HIGH_TAX_LANGS.has(primary)
    ? 'high'
    : MEDIUM_TAX_LANGS.has(primary)
      ? 'medium'
      : 'baseline';

  return {
    primary,
    sector,
    detected: detected.length ? detected : ['en'],
    scriptCounts: effectiveCounts,
    isMixed,
    tokenizerTaxTier,
  };
}

/**
 * Sync fast path: apply already-loaded core packs & any already-cached dynamic sectors.
 * Missing or not-yet-loaded dynamic sectors are skipped gracefully.
 */
export function applyLocalLanguagePack(text = '', langProfile = null, preset = 'turbo', options = {}) {
  const detected = langProfile?.detected || detectLocalLanguage(text).detected;
  const targetCodes = options.packs || DYNAMIC_SECTOR_CODES;
  let working = String(text || '');
  const packsApplied = [];
  const sectorsApplied = [];
  const isTurbo = preset === 'turbo' || preset === 'ultra_a2a';

  for (const code of targetCodes) {
    if (!detected.includes(code)) continue;
    const entry = INSTALLED_PACKS.get(code) || LOADED_SECTORS.get(code);
    if (!entry) continue;
    const before = working.length;
    for (const [re, rep] of entry.fillerRules) working = working.replace(re, rep);
    if (isTurbo) {
      for (const [re, rep] of entry.turboShorthand) working = working.replace(re, rep);
    }
    if (working.length < before) {
      packsApplied.push(code);
      if (entry.source === 'sector-dynamic') sectorsApplied.push(code);
    }
  }

  return { text: working, packsApplied, sectorsApplied };
}

/**
 * Async dynamic path: lazy-load only the detected language sector(s) on demand,
 * then apply deterministic filler pruning & shorthand.
 */
export async function applyLocalLanguagePackDynamic(text = '', langProfile = null, preset = 'turbo', options = {}) {
  const profile = langProfile || detectLocalLanguage(text);
  const toLoad = profile.detected.filter((c) => DYNAMIC_SECTOR_CODES.includes(c));
  if (toLoad.length > 0) {
    await preloadLanguageSectors(toLoad);
  }
  return applyLocalLanguagePack(text, profile, preset, options);
}

/**
 * Language-aware model hint accounting for multilingual tokenizer tax.
 */
export function recommendLanguageModel(langProfile, complexityTier = 'balanced') {
  const primary = langProfile?.primary || 'en';
  if (complexityTier === 'reasoning') {
    if (primary === 'zh') {
      return {
        tier: 'reasoning',
        recommendedModelHint: 'deepseek-reasoner / gemini-2.5-pro',
        taxNote: 'Chinese CJK task — DeepSeek/Gemini reasoning tiers offer strong token efficiency.',
      };
    }
    return {
      tier: 'reasoning',
      recommendedModelHint: 'gemini-2.5-pro / deepseek-reasoner',
      taxNote:
        langProfile?.tokenizerTaxTier === 'high'
          ? `High tokenizer-tax language (${primary}) — verify exact provider countTokens before large runs.`
          : 'High-complexity reasoning task — escalate tier to protect accuracy.',
    };
  }

  if (primary === 'zh') {
    return {
      tier: complexityTier,
      recommendedModelHint: 'deepseek-chat / qwen3-max / gemini-2.5-flash',
      taxNote: 'Chinese CJK detected — DeepSeek/Qwen/Gemini typically provide strong CJK token fertility.',
    };
  }

  if (primary === 'th' || primary === 'ja' || primary === 'ko' || primary === 'vi' || primary === 'id') {
    return {
      tier: complexityTier,
      recommendedModelHint: 'gemini-2.5-flash / gpt-4o-mini',
      taxNote: `Local SEA/East Asia language (${primary}) — deterministic local pruning saves tokens without extra rewrite calls.`,
    };
  }

  return {
    tier: complexityTier,
    recommendedModelHint: 'gemini-2.5-flash / gpt-4o-mini',
    taxNote: 'Baseline Latin tokenization efficiency.',
  };
}
