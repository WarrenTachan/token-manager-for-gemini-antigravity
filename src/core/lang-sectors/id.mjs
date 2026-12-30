/**
 * Indonesian (id) modular language pack for Token Manager Multilingual Boost.
 */
export const PACK_CODE = 'id';
export const PACK_NAME = 'Indonesian';

export const FILLER_RULES = [
  [/\b(?:halo|hai|selamat\s+pagi|selamat\s+siang|selamat\s+sore|selamat\s+malam)(?:\s+(?:asisten|ai|tim))?[,!.\s]*/gi, ''],
  [/\b(?:terima\s+kasih\s+banyak\s+sebelumnya|terima\s+kasih\s+banyak|terima\s+kasih|makasih)[!.\s]*/gi, ''],
  [/\b(?:bisakah\s+anda\s+membantu\s+saya\s+untuk|bisakah\s+anda\s+tolong|mohon\s+bantu\s+saya\s+untuk|tolong\s+bantu\s+saya|silakan\s+tolong|tolong|mohon)\s+/gi, ''],
  [/\b(?:saya\s+ingin\s+anda\s+untuk|saya\s+ingin\s+anda)\s+/gi, ''],
  [/\b(?:dengan\s+sangat\s+teliti|secara\s+teliti|secara\s+mendetail|sedetail\s+mungkin)\b/gi, 'detail'],
  [/\b(?:untuk\s+dapat|agar\s+dapat)\b/gi, 'utk'],
  [/\b(?:dan\s+beri\s+tahu\s+saya\s+apakah\s+ada|dan\s+beritahu\s+apakah\s+ada|cek\s+apakah\s+ada)\b/gi, 'cek'],
  [/\b(?:tanpa\s+mengubah\s+bagian\s+lain\s+yang\s+tidak\s+terkait|tanpa\s+mengubah)\b/gi, 'pertahankan'],
  [/\b(?:yang\s+tidak\s+terkait|tidak\s+relevan)\b/gi, 'lain'],
  [/\b(?:ya|dong|deh|nih|sih)(?=[,.;:!?\s]|$)/gi, ''],
];

export const TURBO_SHORTHAND = [
  [/\bfile\s+konfigurasi\b/gi, 'cfg'],
  [/\bkonfigurasi\b/gi, 'cfg'],
  [/\baplikasi\b/gi, 'app'],
  [/\bbasis\s+data\b/gi, 'DB'],
  [/\bvariabel\s+lingkungan\b/gi, 'env'],
  [/\brepositori\b/gi, 'repo'],
  [/\bperforma\b/gi, 'perf'],
  [/\bautentikasi\b/gi, 'auth'],
  [/\bdokumentasi\b/gi, 'docs'],
  [/\bperiksa\b/gi, 'cek'],
  [/\bkesalahan\s+potensial\b/gi, 'bug'],
  [/\bpesan\s+kesalahan\b/gi, 'err'],
  [/\bkomentar\b/gi, 'cmt'],
  [/\buntuk\b/gi, 'utk'],
  [/\bdengan\b/gi, 'dgn'],
];
