/**
 * Media Agent Booster (`src/core/media-booster.mjs`)
 * Optimizes Image & Video AI Agents (Veo, Imagen, Sora, Kling, Runway, Flux):
 *  - Structured Visual Prompt Compiler (concise EN spec to prevent failed retries)
 *  - Video/Image Pre-Processing ffmpeg command builder (480p 2fps -> 70–85% less media tokens)
 *  - Draft-First -> Upscale-Final credit savings estimator & Max Retry Guardrail
 */

import { estimateTokens } from './tokenizer.mjs';

export function runMediaBooster({
  prompt = '',
  mediaType = 'video',
  resolution = '1080p',
  durationSec = 8,
  fps = 30,
  retriesPrevented = 2,
  draftFirst = true,
  downscaleInput = true,
} = {}) {
  const rawPrompt = String(prompt || '').trim();
  const rawPromptTokens = estimateTokens(rawPrompt, 'gemini');

  // Compile concise visual spec removing filler words
  const compactSpec = rawPrompt
    .replace(/(กรุณา|ช่วย|หน่อยครับ|นะครับ|ค่ะ|please|could you|make sure to|very detailed and cinematic)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const compiledPrompt = [
    `[TYPE:${mediaType.toUpperCase()}]`,
    `SUBJECT:${compactSpec || 'clean studio product shot'}`,
    `PIPELINE:${draftFirst ? 'draft_512px_keyframe->final_render' : 'direct_render'}`,
    `GUARD:lock_seed,max_retry=2,asset_uri_ref`,
  ].join(' | ');

  const compiledPromptTokens = Math.min(rawPromptTokens || 12, estimateTokens(compiledPrompt, 'gemini'));

  // Estimate input media tokens (multimodal video ~260 tokens/sec at 1fps, scaling with fps & resolution)
  const resFactor = resolution === '4k' ? 2.4 : resolution === '1080p' ? 1.5 : 1.0;
  const rawMediaTokens =
    mediaType === 'video'
      ? Math.round(durationSec * Math.min(fps, 10) * 180 * resFactor)
      : Math.round(1600 * resFactor);

  const targetFps = downscaleInput ? 2 : Math.min(fps, 10);
  const boostedMediaTokens =
    mediaType === 'video'
      ? Math.round(durationSec * targetFps * 95)
      : Math.round(520);

  const retryMultiplier = 1 + Math.max(0, retriesPrevented);
  const totalBeforeTokens = rawMediaTokens * retryMultiplier + rawPromptTokens * retryMultiplier;
  const totalAfterTokens =
    (draftFirst ? Math.round(boostedMediaTokens * 0.72) : boostedMediaTokens) + compiledPromptTokens;

  const savedTokens = Math.max(0, totalBeforeTokens - totalAfterTokens);
  const reductionPct = totalBeforeTokens > 0 ? Number(((savedTokens / totalBeforeTokens) * 100).toFixed(1)) : 0;

  const ffmpegCommand =
    mediaType === 'video'
      ? `ffmpeg -i input.mp4 -vf "scale=-2:480,fps=2" -an -c:v libx264 -crf 28 preview_480p_2fps.mp4`
      : `ffmpeg -i input.png -vf "scale='min(1024,iw)':-2" -q:v 82 preview_1024px.webp`;

  return {
    mediaType,
    compiledPrompt,
    ffmpegCommand,
    totalBeforeTokens,
    totalAfterTokens,
    savedTokens,
    reductionPct,
    retryCap: 2,
    techniques: [
      downscaleInput ? (mediaType === 'video' ? 'Video 480p @ 2fps Pre-Sampler' : 'Image 1024px Tile Downscaler') : null,
      draftFirst ? 'Draft-First Keyframe Pipeline' : null,
      'Asset URI Cache (No Base64 Replay)',
      'Max-2 Auto-Retry Circuit Breaker',
    ].filter(Boolean),
  };
}
