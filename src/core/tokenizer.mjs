/**
 * Multi-script Token Estimator & Provider Pricing Catalog
 * Accurately models English BPE, Thai Unicode clusters, CJK, and Code/JSON tokens
 * across Gemini, OpenAI (ChatGPT), Anthropic (Claude), and DeepSeek.
 */

export const PROVIDER_CATALOG = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    badge: 'Gemini',
    accent: '#4285F4',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    cacheDiscountNote: 'Context Caching up to 75% off cached input tokens',
    models: [
      {
        id: 'gemini-2.5-pro',
        name: 'Gemini 2.5 Pro',
        tier: 'flagship',
        contextWindow: 1048576,
        inputPer1M: 1.25,
        cachedInputPer1M: 0.31,
        outputPer1M: 10.0,
        thaiMultiplier: 1.05,
        avgTtftMs: 780,
      },
      {
        id: 'gemini-2.5-flash',
        name: 'Gemini 2.5 Flash',
        tier: 'fast',
        contextWindow: 1048576,
        inputPer1M: 0.15,
        cachedInputPer1M: 0.0375,
        outputPer1M: 0.6,
        thaiMultiplier: 1.05,
        avgTtftMs: 320,
      },
    ],
  },
  openai: {
    id: 'openai',
    name: 'OpenAI ChatGPT',
    badge: 'ChatGPT',
    accent: '#10A37F',
    baseUrl: 'https://api.openai.com/v1',
    cacheDiscountNote: 'Prompt Caching 50% off repeated static prefixes >= 1024 tokens',
    models: [
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        tier: 'flagship',
        contextWindow: 128000,
        inputPer1M: 2.5,
        cachedInputPer1M: 1.25,
        outputPer1M: 10.0,
        thaiMultiplier: 1.25,
        avgTtftMs: 650,
      },
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o mini',
        tier: 'fast',
        contextWindow: 128000,
        inputPer1M: 0.15,
        cachedInputPer1M: 0.075,
        outputPer1M: 0.6,
        thaiMultiplier: 1.25,
        avgTtftMs: 290,
      },
    ],
  },
  claude: {
    id: 'claude',
    name: 'Anthropic Claude',
    badge: 'Claude',
    accent: '#D97757',
    baseUrl: 'https://api.anthropic.com/v1',
    cacheDiscountNote: 'Prompt Caching up to 90% off cached prefix reads',
    models: [
      {
        id: 'claude-3-7-sonnet-latest',
        name: 'Claude 3.7 Sonnet',
        tier: 'flagship',
        contextWindow: 200000,
        inputPer1M: 3.0,
        cachedInputPer1M: 0.3,
        outputPer1M: 15.0,
        thaiMultiplier: 1.32,
        avgTtftMs: 740,
      },
      {
        id: 'claude-3-5-haiku-latest',
        name: 'Claude 3.5 Haiku',
        tier: 'fast',
        contextWindow: 200000,
        inputPer1M: 0.8,
        cachedInputPer1M: 0.08,
        outputPer1M: 4.0,
        thaiMultiplier: 1.32,
        avgTtftMs: 360,
      },
    ],
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    badge: 'DeepSeek',
    accent: '#6366F1',
    baseUrl: 'https://api.deepseek.com',
    cacheDiscountNote: 'Automatic Disk KV-Cache up to 74-90% off prefix cache hits',
    models: [
      {
        id: 'deepseek-chat',
        name: 'DeepSeek-V3 (Chat)',
        tier: 'fast',
        contextWindow: 128000,
        inputPer1M: 0.27,
        cachedInputPer1M: 0.07,
        outputPer1M: 1.1,
        thaiMultiplier: 1.38,
        avgTtftMs: 420,
      },
      {
        id: 'deepseek-reasoner',
        name: 'DeepSeek-R1 (Reasoner)',
        tier: 'flagship',
        contextWindow: 128000,
        inputPer1M: 0.55,
        cachedInputPer1M: 0.14,
        outputPer1M: 2.19,
        thaiMultiplier: 1.38,
        avgTtftMs: 920,
      },
    ],
  },
  qwen: {
    id: 'qwen',
    name: 'Alibaba Qwen',
    badge: 'Qwen',
    accent: '#8B5CF6',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    cacheDiscountNote: 'Explicit & implicit DashScope prefix caching up to 80% off cached tokens',
    models: [
      {
        id: 'qwen3-max',
        name: 'Qwen3 Max',
        tier: 'flagship',
        contextWindow: 262144,
        inputPer1M: 1.6,
        cachedInputPer1M: 0.32,
        outputPer1M: 6.4,
        thaiMultiplier: 1.22,
        avgTtftMs: 540,
      },
      {
        id: 'qwen-plus',
        name: 'Qwen Plus',
        tier: 'balanced',
        contextWindow: 131072,
        inputPer1M: 0.4,
        cachedInputPer1M: 0.08,
        outputPer1M: 1.2,
        thaiMultiplier: 1.22,
        avgTtftMs: 380,
      },
      {
        id: 'qwen3-coder-plus',
        name: 'Qwen3 Coder Plus',
        tier: 'fast',
        contextWindow: 262144,
        inputPer1M: 1.0,
        cachedInputPer1M: 0.2,
        outputPer1M: 5.0,
        thaiMultiplier: 1.2,
        avgTtftMs: 420,
      },
    ],
  },
};

export const USD_TO_THB = 34.5;

export function getModelSpec(providerId, modelId) {
  const provider = Object.hasOwn(PROVIDER_CATALOG, providerId)
    ? PROVIDER_CATALOG[providerId]
    : PROVIDER_CATALOG.gemini;
  const model =
    provider.models.find((m) => m.id === modelId) || provider.models[0];
  return { provider, model };
}

/**
 * Multi-script heuristic BPE token counter.
 * Separates Thai script, CJK, ASCII words, digits, punctuation/code symbols, and whitespace.
 */
export function estimateTokens(text, providerId = 'gemini', modelId = null) {
  if (!text || typeof text !== 'string') return 0;
  const { model } = getModelSpec(providerId, modelId);
  const thaiMult = model?.thaiMultiplier ?? 1.15;

  let tokens = 0;

  // Count Thai characters (Thai BPE typically yields ~0.55-0.75 tokens per character depending on tokenizer)
  const thaiMatches = text.match(/[\u0E00-\u0E7F]+/g);
  if (thaiMatches) {
    for (const seg of thaiMatches) {
      tokens += Math.ceil((seg.length / 1.85) * thaiMult);
    }
  }

  // Count CJK characters (~1.1 tokens per char)
  const cjkMatches = text.match(/[\u3000-\u9FFF\uAC00-\uD7AF]+/g);
  if (cjkMatches) {
    for (const seg of cjkMatches) {
      tokens += Math.ceil(seg.length * 1.1);
    }
  }

  // Strip Thai and CJK to measure Latin/code/JSON accurately
  const remainder = text.replace(/[\u0E00-\u0E7F\u3000-\u9FFF\uAC00-\uD7AF]+/g, ' ');

  // Match English/identifier words, numbers, punctuation operators, and newlines
  const chunks = remainder.match(/[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[^\sA-Za-z0-9_]+|\n+/g);
  if (chunks) {
    for (const chunk of chunks) {
      if (chunk.startsWith('\n')) {
        tokens += Math.ceil(chunk.length / 2);
      } else if (/^[0-9]+$/.test(chunk)) {
        tokens += Math.ceil(chunk.length / 3);
      } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(chunk)) {
        // CamelCase / snake_case identifiers split into extra subword tokens
        const subparts = chunk.split(/_|(?=[A-Z])/).filter(Boolean);
        for (const sub of subparts) {
          tokens += sub.length <= 4 ? 1 : Math.ceil(sub.length / 4.1);
        }
      } else {
        // Symbols/JSON/code brackets
        tokens += Math.ceil(chunk.length / 1.6);
      }
    }
  }

  return Math.max(1, Math.round(tokens));
}

export function estimateMessagesTokens(messages, providerId = 'gemini', modelId = null) {
  if (!Array.isArray(messages)) return estimateTokens(String(messages || ''), providerId, modelId);
  let total = 3; // framing overhead
  for (const msg of messages) {
    total += 4; // role + delimiters
    const content = typeof msg?.content === 'string'
      ? msg.content
      : JSON.stringify(msg?.content ?? '');
    total += estimateTokens(content, providerId, modelId);
  }
  return total;
}

export function calculateCost({
  providerId,
  modelId,
  inputTokens = 0,
  cachedInputTokens = 0,
  outputTokens = 0,
}) {
  const { model } = getModelSpec(providerId, modelId);
  const safeCached = Math.min(Math.max(0, cachedInputTokens), Math.max(0, inputTokens));
  const uncachedInput = Math.max(0, inputTokens - safeCached);

  const inputCost =
    (uncachedInput / 1_000_000) * model.inputPer1M +
    (safeCached / 1_000_000) * model.cachedInputPer1M;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * model.outputPer1M;
  const totalUsd = Number((inputCost + outputCost).toFixed(6));

  return {
    totalUsd,
    totalThb: Number((totalUsd * USD_TO_THB).toFixed(4)),
    inputCostUsd: Number(inputCost.toFixed(6)),
    outputCostUsd: Number(outputCost.toFixed(6)),
    model,
  };
}
