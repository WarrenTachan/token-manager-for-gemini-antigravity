import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLocalLanguage,
  getInstalledLanguagePacks,
  getAvailableLanguageSectors,
  getLoadedLanguageSectors,
  clearDynamicSectorCache,
} from '../src/core/lang-boost.mjs';
import { runTokenBooster, runTokenBoosterAsync } from '../src/core/booster.mjs';

test('core pack (th) is eager while zh/ja/ko/vi/id live in dynamic language sectors', () => {
  const corePacks = getInstalledLanguagePacks();
  assert.deepEqual(corePacks, ['th']);

  // Nothing in dynamic sectors should be eagerly imported at startup
  assert.deepEqual(getLoadedLanguageSectors(), []);

  const sectors = getAvailableLanguageSectors();
  assert.deepEqual(sectors['thai'], ['th']);
  assert.deepEqual(sectors['east-asia'], ['zh', 'ja', 'ko']);
  assert.deepEqual(sectors['sea-latin'], ['vi', 'id']);
});

test('detectLocalLanguage identifies 10 languages and assigns sectors', () => {
  assert.equal(detectLocalLanguage('สวัสดีครับ ช่วยตรวจไฟล์ src/app.js').sector, 'thai');
  assert.equal(detectLocalLanguage('你好，请帮我检查一下配置文件和数据库').sector, 'east-asia');
  assert.equal(detectLocalLanguage('您好，請幫我檢查設定檔和資料庫').primary, 'zh');
  assert.equal(detectLocalLanguage('お世話になっております。設定ファイルをご確認いただけますでしょうか。').sector, 'east-asia');
  assert.equal(detectLocalLanguage('안녕하세요, 설정 파일 확인 부탁드립니다 감사합니다').sector, 'east-asia');
  assert.equal(detectLocalLanguage('Xin chào, vui lòng kiểm tra tệp cấu hình src/app.js nhé!').sector, 'sea-latin');
  assert.equal(detectLocalLanguage('Halo, tolong periksa file konfigurasi dan basis data dengan teliti terima kasih.').sector, 'sea-latin');
  assert.equal(detectLocalLanguage('مرحبا كيف يمكنني مساعدتك').sector, 'other-high-tax');
  assert.equal(detectLocalLanguage('नमस्ते कृपया इस फ़ाइल की जांच करें').sector, 'other-high-tax');
  assert.equal(detectLocalLanguage('Привет, проверь пожалуйста файл').sector, 'cyrillic');
  assert.equal(detectLocalLanguage('Hello please check this file').sector, 'baseline-latin');
});

test('runTokenBoosterAsync dynamically loads only the detected sector on demand', async () => {
  clearDynamicSectorCache();
  assert.deepEqual(getLoadedLanguageSectors(), []);

  const viPrompt = 'Xin chào, bạn có thể giúp tôi kiểm tra một cách cẩn thận tệp cấu hình và cơ sở dữ liệu trong src/auth/session.mjs và cho tôi biết liệu có lỗi tiềm ẩn nào không nhé? Cảm ơn rất nhiều!';
  const rVi = await runTokenBoosterAsync({ text: viPrompt, preset: 'turbo' });
  assert.equal(rVi.languageProfile.primary, 'vi');
  assert.equal(rVi.languageProfile.sector, 'sea-latin');
  assert.deepEqual(getLoadedLanguageSectors(), ['vi']);
  assert.ok(rVi.compressedText.includes('src/auth/session.mjs'));
  assert.ok(rVi.compressionPct >= 30, `expected vi compression >=30%, got ${rVi.compressionPct}%`);

  const idPrompt = 'Halo asisten, bisakah anda membantu saya untuk memeriksa file konfigurasi dan basis data di src/auth/session.mjs dengan sangat teliti dan beri tahu saya apakah ada kesalahan potensial tanpa mengubah dokumentasi yang tidak terkait? Terima kasih banyak!';
  const rId = await runTokenBoosterAsync({ text: idPrompt, preset: 'turbo' });
  assert.equal(rId.languageProfile.primary, 'id');
  assert.equal(rId.languageProfile.sector, 'sea-latin');
  assert.deepEqual(getLoadedLanguageSectors().sort(), ['id', 'vi']);
  assert.ok(rId.compressedText.includes('src/auth/session.mjs'));
  assert.ok(rId.compressionPct >= 30, `expected id compression >=30%, got ${rId.compressionPct}%`);

  const zhSimp = '您好！请问能不能帮我非常仔细地检查一下 src/auth/session.mjs 的身份验证代码仓库和配置文件，然后告诉我是否有任何潜在的错误？如果方便的话，不需要修改任何无关的文档说明，非常感谢您的帮助！';
  const rZh = await runTokenBoosterAsync({ text: zhSimp, preset: 'turbo' });
  assert.equal(rZh.languageProfile.primary, 'zh');
  assert.equal(rZh.languageProfile.sector, 'east-asia');
  assert.ok(rZh.compressedText.includes('src/auth/session.mjs'));
  assert.ok(rZh.compressionPct >= 30, `expected zh compression >=30%, got ${rZh.compressionPct}%`);

  const jaPrompt = 'お世話になっております。お手数ですが、src/core/booster.mjs の設定ファイルとパフォーマンスをご確認いただけますでしょうか。よろしくお願いいたします。';
  const rJa = await runTokenBoosterAsync({ text: jaPrompt, preset: 'turbo' });
  assert.equal(rJa.languageProfile.primary, 'ja');
  assert.equal(rJa.languageProfile.sector, 'east-asia');
  assert.ok(rJa.compressedText.includes('src/core/booster.mjs'));
  assert.ok(rJa.compressionPct >= 25, `expected ja compression >=25%, got ${rJa.compressionPct}%`);

  const koPrompt = '안녕하세요, 혹시 src/core/booster.mjs 의 설정 파일과 데이터베이스 연결을 확인해 주실 수 있나요? 부탁드립니다 감사합니다.';
  const rKo = await runTokenBoosterAsync({ text: koPrompt, preset: 'turbo' });
  assert.equal(rKo.languageProfile.primary, 'ko');
  assert.equal(rKo.languageProfile.sector, 'east-asia');
  assert.ok(rKo.compressedText.includes('src/core/booster.mjs'));
  assert.ok(rKo.compressionPct >= 25, `expected ko compression >=25%, got ${rKo.compressionPct}%`);

  assert.deepEqual(getLoadedLanguageSectors().sort(), ['id', 'ja', 'ko', 'vi', 'zh']);

  // Core Thai pack runs synchronously with zero dynamic sector loads needed
  clearDynamicSectorCache();
  const thPrompt = 'สวัสดีครับ รบกวนช่วยตรวจสอบไฟล์ src/auth/session.mjs อย่างละเอียดที่สุดเท่าที่จะเป็นไปได้ด้วยนะครับ ขอบคุณมากๆ ครับ';
  const rTh = runTokenBooster({ text: thPrompt, preset: 'turbo' });
  assert.equal(rTh.languageProfile.primary, 'th');
  assert.equal(rTh.languageProfile.sector, 'thai');
  assert.deepEqual(getLoadedLanguageSectors(), []);
  assert.ok(rTh.compressedText.includes('src/auth/session.mjs'));
  assert.ok(rTh.compressionPct >= 25, `expected th compression >=25%, got ${rTh.compressionPct}%`);
});
