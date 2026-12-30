/**
 * Vietnamese (vi) modular language pack for Token Manager Multilingual Boost.
 */
export const PACK_CODE = 'vi';
export const PACK_NAME = 'Vietnamese';

export const FILLER_RULES = [
  [/\b(?:xin\s+chào|chào\s+bạn|chào\s+anh|chào\s+chị|chào\s+trợ\s+lý)[,!.\s]*/gi, ''],
  [/\b(?:cảm\s+ơn\s+rất\s+nhiều|xin\s+cảm\s+ơn|cảm\s+ơn\s+bạn|cảm\s+ơn)[!.\s]*/gi, ''],
  [/\b(?:vui\s+lòng\s+giúp\s+tôi|làm\s+ơn\s+giúp\s+tôi|bạn\s+có\s+thể\s+giúp\s+tôi|hãy\s+giúp\s+tôi|vui\s+lòng|làm\s+ơn|giúp\s+tôi)\s*/gi, ''],
  [/\b(?:nhé|nha|ạ|với\s+ạ|giúp\s+mình\s+nhé|giúp\s+mình|được\s+không)(?=[,.;:!?\s]|$)/gi, ''],
  [/\b(?:tôi\s+muốn\s+bạn|mình\s+muốn\s+bạn|bạn\s+hãy)\s+/gi, ''],
  [/\b(?:một\s+cách\s+cẩn\s+thận|thật\s+cẩn\s+thận|một\s+cách\s+chi\s+tiết|chi\s+tiết\s+nhất\s+có\s+thể)\b/gi, 'chi tiết'],
  [/\b(?:để\s+có\s+thể)\b/gi, 'để'],
  [/\b(?:và\s+cho\s+tôi\s+biết\s+liệu\s+có|và\s+cho\s+biết\s+có|xem\s+có)\b/gi, 'check'],
  [/\b(?:không\s+cần\s+chỉnh\s+sửa\s+các|không\s+sửa\s+các)\b/gi, 'giữ nguyên'],
];

export const TURBO_SHORTHAND = [
  [/\btệp\s+cấu\s+hình\b/gi, 'cfg'],
  [/\bcấu\s+hình\b/gi, 'cfg'],
  [/\bứng\s+dụng\b/gi, 'app'],
  [/\bcơ\s+sở\s+dữ\s+liệu\b/gi, 'DB'],
  [/\bbiến\s+môi\s+trường\b/gi, 'env'],
  [/\bkho\s+mã\s+nguồn\b/gi, 'repo'],
  [/\bhiệu\s+năng\b/gi, 'perf'],
  [/\bxác\s+thực\b/gi, 'auth'],
  [/\btài\s+liệu\b/gi, 'docs'],
  [/\bkiểm\s+tra\b/gi, 'check'],
  [/\blỗi\s+tiềm\s+ẩn\b/gi, 'bug'],
  [/\bthông\s+báo\s+lỗi\b/gi, 'err'],
  [/\bchú\s+thích\b/gi, 'cmt'],
  [/\bliên\s+quan\b/gi, 'rel'],
];
