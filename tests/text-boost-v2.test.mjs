import assert from 'node:assert/strict';
import { runTokenBooster } from '../src/core/booster.mjs';

console.log('Testing Text Boost v2 upgrades...');

const thaiPrompt = `สวัสดีครับ ช่วยกรุณาตรวจสอบและอธิบายปัญหาในไฟล์ src/core/booster.mjs ให้หน่อยครับ พอดีว่าผมอยากจะลดจำนวน token ที่ส่งเข้าไปในระบบ AI Agent ทั้งหมดให้มากที่สุดเท่าที่จะเป็นไปได้ โดยเฉพาะเวลาที่เราต้องส่ง prompt ภาษาไทยผสมภาษาอังกฤษยาวๆ และมีโค้ดตัวอย่างหรือ log error ต่างๆ ปะปนอยู่ด้วยครับ รบกวนช่วยตรวจสอบว่าฟังก์ชันหลักทำงานถูกต้องไหม และช่วยแนะนำวิธีปรับปรุงให้เร็วขึ้น ประหยัดขึ้น และยังคงความถูกต้องของโครงสร้างโค้ดไว้ครบถ้วนด้วยนะครับ ขอบคุณมากครับ`;

const enA2A = `Hello assistant, could you please carefully inspect the authentication handler inside src/auth/session.mjs and let me know if there are any potential bugs with expired tokens? After you finish checking, please summarize only the minimal diff required to fix the issue without modifying unrelated comments or documentation.`;

const rThai = runTokenBooster({ text: thaiPrompt, preset: 'turbo', provider: 'gemini' });
assert.equal(rThai.engineVersion, '3.1-multilingual');
assert.ok(rThai.compressedText.includes('src/core/booster.mjs'), 'Relative path must be preserved verbatim');
assert.ok(rThai.compressionPct >= 28, `Expected Thai+EN turbo compression >= 28%, got ${rThai.compressionPct}%`);
console.log(`   OK (Thai+EN turbo v2: ${rThai.originalTokens} -> ${rThai.compressedTokens} tk, -${rThai.compressionPct}%)`);

const rEn = runTokenBooster({ text: enA2A, preset: 'ultra_a2a', contentType: 'a2a_handoff', provider: 'gemini' });
assert.equal(rEn.engineVersion, '3.1-multilingual');
assert.ok(rEn.compressedText.includes('src/auth/session.mjs'), 'Relative path must be preserved verbatim');
assert.ok(rEn.compressionPct >= 30, `Expected EN ultra_a2a compression >= 30%, got ${rEn.compressionPct}%`);
console.log(`   OK (EN ultra_a2a v2: ${rEn.originalTokens} -> ${rEn.compressedTokens} tk, -${rEn.compressionPct}%)`);

const protectedSample = 'Please check `config.request.message` at https://example.com/api/config and src/core/request-handler.mjs inside ```js\nconst message = "implementation configuration";\n```';
const rProtected = runTokenBooster({ text: protectedSample, preset: 'turbo', provider: 'gemini' });
assert.ok(rProtected.compressedText.includes('`config.request.message`'), 'Inline code must stay verbatim');
assert.ok(rProtected.compressedText.includes('https://example.com/api/config'), 'URL must stay verbatim');
assert.ok(rProtected.compressedText.includes('src/core/request-handler.mjs'), 'Relative path must stay verbatim');
assert.ok(rProtected.compressedText.includes('const message = "implementation configuration";'), 'Fenced code must stay verbatim');
console.log('   OK (Protected spans preserved verbatim)');

const shortPrompt = 'Fix bug in src/app.js';
const rShort = runTokenBooster({ text: shortPrompt, preset: 'ultra_a2a', provider: 'gemini' });
assert.ok(rShort.compressedTokens <= rShort.originalTokens, 'Short prompt must never inflate');
console.log(`   OK (No-inflation guard: ${rShort.originalTokens} -> ${rShort.compressedTokens} tk)`);

console.log('ALL TEXT BOOST V2 TESTS PASSED!');
