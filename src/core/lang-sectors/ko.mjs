/**
 * Korean (ko) modular language pack.
 */
export const PACK_CODE = 'ko';
export const PACK_NAME = 'Korean';

export const FILLER_RULES = [
  [/안녕하세요[.,!\s]*|수고하십니다[.,!\s]*|감사합니다[.,!\s]*|고맙습니다[.,!\s]*/g, ''],
  [/부탁드립니다[.,!\s]*|확인해\s*주실\s*수\s*있나요|확인\s*부탁드립니다|알려주실\s*수\s*있나요/g, '확인'],
  [/혹시\s*|가능하시다면\s*|죄송하지만\s*|번거로우시겠지만\s*/g, ''],
  [/최대한\s*자세히|상세하게\s*설명해\s*주세요/g, '상세히'],
];

export const TURBO_SHORTHAND = [
  [/설정\s*파일/g, 'cfg'],
  [/애플리케이션/g, 'app'],
  [/데이터베이스/g, 'DB'],
  [/환경\s*변수/g, 'env'],
  [/리포지토리/g, 'repo'],
  [/문서화/g, 'docs'],
];
