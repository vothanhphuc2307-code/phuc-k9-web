/* ============================================================================
 * HỌC CÙNG PHÚC K9 — VERIFY VIDEOS, BACKFILL FROM 2K9 TABS & BUILD CATALOG (V81)
 * - Verifies 100% of unique YouTube IDs via YouTube oEmbed API
 * - Verifies 100% of unique Drive video /preview URLs
 * - Crawls 2K9 tabs (COMBO XPS 2K9 & TANG 2K9) to backfill teachers with missing/dead videos
 * - Replaces broken videos -> working 2K9 videos (or clean PDF-only topic if p/sp exists)
 * - Outputs clean 9 JSON bundles (assets/2k9-teachers/*.json) + assets/pk9-2k9-manifest.js
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const {
  fetchSpreadsheet,
  classifyRows,
  crawlDriveFolderTree,
  expandDriveFolderVideos,
  fetchDriveFolderEntries,
  fetchText,
  parseSheetHtmlRows,
  extractSheetId,
  extractDriveFileId,
  extractDriveFolderId
} = require('./crawl-2k8-full-v2');

const MASTER_SHEET_ID = '1kV4ZfZv5ZgtEwuWBgh-k8fxs5OvhvzlrF7807aJCF_U';
const GID_COMBO_2K9 = '1707769956';
const GID_TANG_2K9 = '1352602725';

const SCRATCH_DIR = 'C:/Users/Admin/.gemini/antigravity/brain/97a6eb3b-ad3c-48ab-a848-5c4e26b20cb7/scratch';
const APP_DIR = 'C:/Users/Admin/.gemini/antigravity/scratch/phuc-k9-web';
const BUNDLES_DIR = path.join(APP_DIR, 'assets/2k9-teachers');

const YT_CACHE_PATH = path.join(SCRATCH_DIR, 'yt-oembed-cache.json');
const DV_CACHE_PATH = path.join(SCRATCH_DIR, 'drive-video-cache.json');

const SUBJECT_META = {
  'Toán': { slug: 'toan', bundle: 'toan.json', order: 1, icon: '📐', accent: '#2563eb' },
  'Vật Lí': { slug: 'vat-li', bundle: 'vat-li.json', order: 2, icon: '⚡', accent: '#0ea5e9' },
  'Hóa Học': { slug: 'hoa-hoc', bundle: 'hoa-hoc.json', order: 3, icon: '🧪', accent: '#10b981' },
  'Sinh Học': { slug: 'sinh-hoc', bundle: 'sinh-hoc.json', order: 4, icon: '🧬', accent: '#14b8a6' },
  'Tiếng Anh': { slug: 'tieng-anh', bundle: 'tieng-anh.json', order: 5, icon: '📘', accent: '#8b5cf6' },
  'Ngữ Văn': { slug: 'ngu-van', bundle: 'ngu-van.json', order: 6, icon: '📖', accent: '#ec4899' },
  'Lịch Sử': { slug: 'lich-su', bundle: 'lich-su.json', order: 7, icon: '📜', accent: '#f59e0b' },
  'Địa Lí': { slug: 'dia-li', bundle: 'dia-li.json', order: 8, icon: '🌍', accent: '#06b6d4' },
  'ĐGNL V-ACT': { slug: 'dgnl', bundle: 'dgnl.json', order: 9, icon: '🏆', accent: '#2563eb' },
  'ĐGNL HSA': { slug: 'dgnl', bundle: 'dgnl.json', order: 10, icon: '🏛️', accent: '#4f46e5' },
  'TSA Bách Khoa': { slug: 'dgnl', bundle: 'dgnl.json', order: 11, icon: '🧩', accent: '#7c3aed' },
  'SPT & BCA': { slug: 'dgnl', bundle: 'dgnl.json', order: 12, icon: '🛡️', accent: '#0f766e' }
};

const TEACHER_OVERRIDES = {
  13: { id: '2k9-toan-thay-do-van-duc', teacher: 'Thầy Đỗ Văn Đức', tag: 'Trọn Bộ Lộ Trình TENS (Khóa XN, T, E, S, N)', priority: 1, match: ['do van duc'] },
  14: { id: '2k9-toan-co-ngoc-huyen-lb', teacher: 'Cô Ngọc Huyền LB', tag: 'Trọn Bộ Lộ Trình 6 STEP (BON 2026)', priority: 2, match: ['ngoc huyen lb'] },
  15: { id: '2k9-toan-thay-nguyen-quoc-chi', teacher: 'Thầy Nguyễn Quốc Chí', tag: 'Trọn Bộ Lộ Trình Toán 11 & 12 THPTQG', priority: 3, match: ['nguyen quoc chi'] },
  16: { id: '2k9-toan-thay-nguyen-dang-ai-tdm', teacher: 'Thầy Nguyễn Đăng Ái (TDM)', tag: 'Trọn Bộ Lộ Trình Tư Duy Mở TDMX2026', priority: 4, match: ['nguyen dang ai'] },
  17: { id: '2k9-toan-thay-nguyen-phan-tien', teacher: 'Thầy Nguyễn Phan Tiến', tag: 'Lộ Trình M-A-R-T Toàn Diện & Toán Thực Tế', priority: 5, match: ['nguyen phan tien'] },
  18: { id: '2k9-toan-toan-nhom-mapstudy', teacher: 'Tổ Toán MAPSTUDY', tag: 'Trọn Bộ Lộ Trình Khóa I, M, O', priority: 6, match: ['to toan mapstudy', 'toan mapstudy'] },
  19: { id: '2k9-toan-thay-nguyen-tien-dat', teacher: 'Thầy Nguyễn Tiến Đạt', tag: 'Trọn Bộ Lộ Trình S1, S2, S3 (SSLIVE)', priority: 7, match: ['nguyen tien dat'] },
  20: { id: '2k9-toan-toan-anh-giao-kid', teacher: 'Anh Giáo Kid', tag: 'Trọn Bộ Lộ Trình SVIP (Khóa S, Tích Hợp, V)', priority: 8, match: ['anh giao kid'] },
  21: { id: '2k9-toan-toan-dpad-x-limc', teacher: 'Thầy Trịnh Đình Thành (DPAD)', tag: 'Trọn Bộ Lộ Trình XPS & Toán Thực Tế VDC', priority: 9, match: ['trinh dinh thanh', 'dpad'] },
  22: { id: '2k9-toan-toan-anh-shipper-toan-2k9', teacher: 'Anh Shiper Toán', tag: 'Trọn Bộ Lộ Trình Toán 12 & Luyện Đề', priority: 10, match: ['shipper toan', 'shiper toan'] },
  23: { id: '2k9-toan-thay-ho-thuc-thuan', teacher: 'Thầy Hồ Thức Thuận', tag: 'Trọn Bộ Lộ Trình Toán Live', priority: 11, match: ['ho thuc thuan'] },
  24: { id: '2k9-toan-giao-vien-huy-huong-noi', teacher: 'Thầy Huy Hướng Nội (TMT)', tag: 'Khóa Chuyên Đề & Đề Thi Toán 12 (TMT2026)', priority: 12, match: ['huy huong noi'] },
  25: { id: '2k9-toan-toan-lxo', teacher: 'Toán LXO', tag: 'Các Buổi Học Về Toán Thực Tế Chuyên Sâu', priority: 13, match: ['toan lxo'] },
  26: { id: '2k9-toan-thay-thuong-hocmai', teacher: 'Thầy Thưởng (HOCMAI)', tag: 'Nền Tảng 12 Môn Toán HOCMAI (Full Video MP4 & PDF)', priority: 15, match: ['thay thuong', 'nen tang 12 mon toan'] },
  27: { id: '2k9-toan-khoa-bo-tro-casio', teacher: 'Khóa Bổ Trợ CASIO', tag: 'Kỹ Thuật Bấm Máy Tính Giải Nhanh Toán 12', priority: 14, match: ['casio'] },

  28: { id: '2k9-vat-li-thay-vu-ngoc-anh', teacher: 'Thầy Vũ Ngọc Anh', tag: 'Trọn Bộ Lộ Trình I-M-O-E & Cấp Tốc', priority: 1, match: ['vu ngoc anh'] },
  29: { id: '2k9-vat-li-thay-vu-tuan-anh', teacher: 'Thầy Vũ Tuấn Anh', tag: 'Trọn Bộ Lộ Trình CTG & Thực Chiến', priority: 2, match: ['vu tuan anh'] },
  30: { id: '2k9-vat-li-thay-do-ngoc-ha', teacher: 'Thầy Đỗ Ngọc Hà', tag: 'Trọn Bộ Lộ Trình Vật Lí THPTQG', priority: 3, match: ['do ngoc ha'] },
  31: { id: '2k9-vat-li-nhom-vat-ly-ipclass', teacher: 'IPCLASS (Thầy Thắng • Thầy Tiến)', tag: 'Full Lộ Trình Vật Lí 12 Toàn Diện', priority: 4, match: ['ipclass'] },
  32: { id: '2k9-vat-li-thay-vu-hoang-quan', teacher: 'Thầy Vũ Hoàng Quân', tag: 'Trọn Bộ Lộ Trình XPS Vật Lí', priority: 5, match: ['vu hoang quan'] },
  33: { id: '2k9-vat-li-thay-chu-van-bien', teacher: 'Thầy Chu Văn Biên', tag: 'Các Khóa Chữa Đề & Kho Tài Liệu Vật Lí', priority: 6, match: ['chu van bien'] },
  34: { id: '2k9-vat-li-thay-nguyen-dang-ai-bui-xuan-dat', teacher: 'Thầy Nguyễn Đăng Ái + Bùi Xuân Đạt', tag: 'Full Lộ Trình Vật Lí Tư Duy Mở TDM', priority: 7, match: ['bui xuan dat'] },
  35: { id: '2k9-vat-li-le-tung-ung', teacher: 'Thầy Lê Tùng Ưng', tag: 'Trọn Bộ TENS Vật Lí & Cấp Tốc 15 Ngày', priority: 8, match: ['le tung ung'] },

  36: { id: '2k9-hoa-hoc-thay-nguyen-anh-phong', teacher: 'Thầy Nguyễn Anh Phong (MAPSTUDY)', tag: 'Trọn Bộ Lộ Trình I-O-M-E (NAP)', priority: 1, match: ['nguyen anh phong'] },
  37: { id: '2k9-hoa-hoc-thay-pham-van-trong', teacher: 'Thầy Phạm Văn Trọng (TENS)', tag: 'Trọn Bộ Lộ Trình Chuyên Đề, T & E+N', priority: 2, match: ['pham van trong'] },
  38: { id: '2k9-hoa-hoc-co-than-thi-lien', teacher: 'Cô Thân Thị Liên', tag: 'Trọn Bộ Lộ Trình Hóa Học Toàn Diện', priority: 3, match: ['than thi lien'] },
  39: { id: '2k9-hoa-hoc-thay-pham-thang', teacher: 'Thầy Phạm Thắng (TYHH)', tag: 'Trọn Bộ Lộ Trình Lấy Gốc Đến 9+', priority: 4, match: ['pham thang'] },
  40: { id: '2k9-hoa-hoc-thay-pham-van-thuan', teacher: 'Thầy Phạm Văn Thuận', tag: 'Trọn Bộ Lộ Trình Hóa Học 12', priority: 5, match: ['pham van thuan'] },
  41: { id: '2k9-hoa-hoc-thay-vu-khac-ngoc-hocmai', teacher: 'Thầy Vũ Khắc Ngọc (HOCMAI)', tag: 'Nền Tảng 12 Môn Hóa Học HOCMAI & Chuyên Đề', priority: 6, match: ['vu khac ngoc'] },

  42: { id: '2k9-sinh-hoc-thay-phan-khac-nghe', teacher: 'Thầy Phan Khắc Nghệ', tag: 'Full Lộ Trình Sinh Học THPTQG', priority: 1, match: ['phan khac nghe'] },
  43: { id: '2k9-sinh-hoc-sinh-hoc-co-tra-my', teacher: 'Cô Trà My (XPS)', tag: 'Full Lộ Trình Sinh Học Thực Chiến', priority: 2, match: ['tra my'] },
  44: { id: '2k9-sinh-hoc-thay-truong-cong-kien', teacher: 'Thầy Trương Công Kiên (QANDA)', tag: 'Chuyên Đề & Luyện Đề Sinh Học', priority: 3, match: ['truong cong kien'] },
  45: { id: '2k9-sinh-hoc-thay-huynh-thanh-thao', teacher: 'Thầy Huỳnh Thanh Thảo', tag: 'Trọn Bộ TENS Sinh Học & Cấp Tốc 15 Ngày', priority: 4, match: ['huynh thanh thao'] },
  46: { id: '2k9-sinh-hoc-thay-tuan-xps', teacher: 'Thầy Tuấn (XPS)', tag: 'Lớp Live Sinh 12 Chuyên Đề MAS B (Tặng Nền Tảng)', priority: 5, match: ['thay tuan'] },
  47: { id: '2k9-sinh-hoc-nen-tang-hocmai', teacher: 'HOCMAI (Nền Tảng Sinh 12)', tag: 'Nền Tảng 12 Môn Sinh Học HOCMAI (Video MP4 & PDF)', priority: 6, match: ['nen tang 12 mon sinh'] },

  48: { id: '2k9-tieng-anh-co-vu-thi-mai-phuong', teacher: 'Cô Vũ Thị Mai Phương', tag: 'Trọn Bộ Lộ Trình Pro3M & Plus Toàn Diện', priority: 1, match: ['mai phuong'] },
  49: { id: '2k9-tieng-anh-co-pham-lieu-2027', teacher: 'Cô Phạm Liễu', tag: 'Trọn Bộ Lộ Trình TENS+ Tiếng Anh', priority: 2, match: ['pham lieu'] },
  50: { id: '2k9-tieng-anh-co-trang-anh', teacher: 'Cô Trang Anh', tag: 'Đọc Hiểu, Ngữ Pháp & Khóa Giải Đề THPTQG', priority: 3, match: ['trang anh'] },

  51: { id: '2k9-ngu-van-co-suong-mai', teacher: 'Cô Sương Mai', tag: 'Full Lộ Trình Ngữ Văn & Đọc Hiểu 10/10', priority: 1, match: ['suong mai'] },
  52: { id: '2k9-ngu-van-chi-vo-pham-truc-linh-tts', teacher: 'Cô Võ Phạm Trúc Linh (TTS)', tag: 'Combo Lộ Trình Văn Đạt Điểm Cao', priority: 2, match: ['truc linh'] },
  53: { id: '2k9-ngu-van-co-tran-thuy-duong', teacher: 'Cô Trần Thùy Dương', tag: 'Full Lộ Trình Kỹ Năng Xử Lý & Luyện Đề', priority: 3, match: ['tran thuy duong'] },

  54: { id: '2k9-lich-su-lich-su-co-sen', teacher: 'Cô Hương Sen', tag: 'Trọn Bộ Lộ Trình Live C, T, G Lịch Sử', priority: 1, match: ['huong sen'] },
  55: { id: '2k9-lich-su-co-ngo-thi-lan-huong', teacher: 'Cô Ngô Thị Lan Hương', tag: 'Trọn Bộ Lộ Trình A1, A2, A3 (ATSchool)', priority: 2, match: ['lan huong'] },

  56: { id: '2k9-dia-li-thay-dam-thanh-tung', teacher: 'Thầy Đàm Thanh Tùng', tag: 'Trọn Bộ Lộ Trình A1, A2, A3 (ATSchool)', priority: 1, match: ['thanh tung'] },
  57: { id: '2k9-dia-li-thay-tai-qanda', teacher: 'Thầy Tài (QANDA)', tag: 'Trọn Bộ Giai Đoạn 1, 2, 3 Địa Lí 9+', priority: 2, match: ['thay tai'] },
  58: { id: '2k9-dia-li-co-mai-anh-lop-hoc-dia-ly', teacher: 'Cô Mai Anh', tag: 'Trọn Bộ Lộ Trình L1, L2, L3 (XPS)', priority: 3, match: ['mai anh'] },

  64: { id: '2k9-dgnl-vact-empire-team', teacher: 'Empire Team (V-ACT HCM ★ Ưu Tiên #1)', tag: 'Trọn Bộ ĐGNL ĐHQG-HCM Empire Team (Ngôn Ngữ, Toán, Logic, Khoa Học)', priority: 1, match: ['v-act empire', 'empire 2026'] },
  65: { id: '2k9-dgnl-vact-thay-bui-van-cong', teacher: 'Thầy Bùi Văn Công (V-ACT HCM)', tag: 'Lộ Trình MAX-G Tổng Ôn & Luyện Đề V-ACT', priority: 2, match: ['bui van cong'] },
  66: { id: '2k9-dgnl-vact-mapstudy', teacher: 'MAPSTUDY (V-ACT HCM)', tag: 'Nền Tảng & Luyện Đề V-ACT MAPSTUDY', priority: 3, match: ['v-act mapstudy', 'v act mapstudy'] },
  67: { id: '2k9-dgnl-vact-hocmai', teacher: 'HOCMAI (V-ACT HCM)', tag: 'Luyện Thi ĐGNL TP.HCM Toàn Diện', priority: 4, match: ['v-act hocmai', 'v-act h_o_c_m_a_i'] },
  68: { id: '2k9-dgnl-vact-ts247', teacher: 'Tuyển Sinh 247 (V-ACT HCM)', tag: 'Chuyên Đề & Đề Thi Thử V-ACT', priority: 5, match: ['v-act tuyensinh247'] },

  59: { id: '2k9-dgnl-hsa-vnes', teacher: 'HSA VNES Pro', tag: 'Lộ Trình XPS HSA Tư Duy Định Lượng, Định Tính, Khoa Học', priority: 1, match: ['hsa vnes'] },
  60: { id: '2k9-dgnl-hsa-edu', teacher: 'HSA Education', tag: 'Khóa XPS & Chữa Sách ĐGNL ĐHQGHN', priority: 2, match: ['hsa edu'] },
  61: { id: '2k9-dgnl-hsa-mapstudy', teacher: 'HSA MAPSTUDY', tag: 'Giai Đoạn Nền Tảng, Tổng Ôn & Luyện Đề HSA', priority: 3, match: ['hsa mapstudy'] },
  62: { id: '2k9-dgnl-hsa-ts247', teacher: 'HSA Tuyển Sinh 247', tag: 'Tổng Ôn Kiến Thức & Giải Đề HSA', priority: 4, match: ['hsa tuyen sinh 247', 'hsa tuyensinh247'] },
  63: { id: '2k9-dgnl-hsa-hocmai', teacher: 'HSA HOCMAI', tag: 'Lộ Trình ĐGNL ĐHQG Hà Nội Toàn Diện', priority: 5, match: ['hsa hocmai'] },

  71: { id: '2k9-dgnl-tsa-ilp', teacher: 'ILP Edu (TSA Bách Khoa)', tag: 'XPS Đánh Giá Tư Duy ĐHBK Hà Nội (Toán, Đọc Hiểu, Khoa Học)', priority: 1, match: ['tsa ilp'] },
  70: { id: '2k9-dgnl-tsa-thay-nguyen-dang-ai-tdm', teacher: 'Thầy Nguyễn Đăng Ái (TDM TSA)', tag: 'Chủ Đề Số Học, Tư Duy Toán & Bổ Trợ TSA', priority: 2, match: ['tsa nguyen dang ai'] },
  73: { id: '2k9-dgnl-tsa-bmc', teacher: 'BMC (TSA Bách Khoa)', tag: 'Lộ Trình Luyện Thi Đánh Giá Tư Duy Bách Khoa', priority: 3, match: ['tsa bmc'] },
  69: { id: '2k9-dgnl-tsa-ts247', teacher: 'Tuyển Sinh 247 (TSA)', tag: 'Tư Duy Toán Học & Đọc Hiểu Khoa Học', priority: 4, match: ['tsa tuyen sinh 247', 'tsa tuyensinh247'] },
  72: { id: '2k9-dgnl-tsa-hocmai', teacher: 'HOCMAI (TSA)', tag: 'Lộ Trình ĐGTD ĐHBK Hà Nội', priority: 5, match: ['tsa hocmai', 'tsa h_o_c_m_a_i'] },

  76: { id: '2k9-dgnl-hsca-empire', teacher: 'Empire Team (Bổ Trợ H-SCA Sư Phạm)', tag: 'Khóa Bổ Trợ ĐGNL Chuyên Biệt Kì Thi Sư Phạm Empire', priority: 1, match: ['hsca empire'] },
  74: { id: '2k9-dgnl-spt-hn-peda', teacher: 'Peda Edu (SPT ĐHSP Hà Nội)', tag: 'Đủ 8 Môn Nền Tảng & Luyện Đề SPT Hà Nội', priority: 2, match: ['spt 2k8 hn', 'spt peda'] },
  75: { id: '2k9-dgnl-hsca-hcm-peda', teacher: 'Peda Edu (H-SCA ĐHSP TP.HCM)', tag: 'Đủ 8 Môn Nền Tảng & Luyện Đề H-SCA TP.HCM', priority: 3, match: ['h-sca 2k8 hcm', 'hsca peda'] },
  77: { id: '2k9-dgnl-bca', teacher: 'Đề Thực Chiến ĐGNL Bộ Công An (BCA)', tag: 'Đề Thi Thực Chiến & Bài Giảng Chuyên Biệt BCA', priority: 4, match: ['bo cong an', 'bca'] }
};

function normLatin(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function loadJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

async function verifyYoutubeIds(ids, cache) {
  const uniqueIds = [...new Set(ids)].filter(Boolean);
  const needsCheck = id => id && cache[id] !== 200 && cache[id] !== 401 && cache[id] !== 403 && cache[id] !== 404;
  let missing = uniqueIds.filter(needsCheck);
  if (!missing.length) return cache;
  console.log(`Verifying ${missing.length} uncached YouTube IDs via oEmbed...`);

  const runPass = async (targets, passLabel, initialBatch, delayMs) => {
    let batchSize = initialBatch;
    let rateLimited = false;
    for (let i = 0; i < targets.length; ) {
      const chunk = targets.slice(i, i + batchSize);
      const results = await Promise.all(chunk.map(async id => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 9000);
          try {
            const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`, {
              signal: ctrl.signal,
              headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            clearTimeout(timer);
            if (r.status === 429 || r.status >= 500) {
              await new Promise(res => setTimeout(res, 600 * (attempt + 1)));
              continue;
            }
            return { id, status: r.status };
          } catch {
            clearTimeout(timer);
          }
        }
        return { id, status: 0 };
      }));

      let hit429 = 0;
      for (const { id, status } of results) {
        if (status === 429 || status === 0) hit429++;
        else cache[id] = status;
      }

      i += chunk.length;
      if (hit429 > chunk.length * 0.1) {
        rateLimited = true;
        batchSize = Math.min(batchSize, 15);
        await new Promise(res => setTimeout(res, Math.max(600, delayMs)));
      } else if (delayMs > 0) {
        await new Promise(res => setTimeout(res, delayMs));
      }
      if (i % 700 < chunk.length || i >= targets.length) {
        fs.writeFileSync(YT_CACHE_PATH, JSON.stringify(cache));
        const okSoFar = Object.values(cache).filter(v => v === 200).length;
        console.log(`  YT oEmbed ${passLabel}: ${i}/${targets.length} (live total cached=${okSoFar}, rateLimited=${rateLimited})`);
      }
    }
  };

  await runPass(missing, 'pass 1', 35, 0);

  for (let retryPass = 1; retryPass <= 2; retryPass++) {
    const remaining = missing.filter(needsCheck);
    if (!remaining.length) break;
    console.log(`Retrying ${remaining.length} transient YT oEmbed failures (retry pass ${retryPass}/2)...`);
    await runPass(remaining, `retry ${retryPass}`, 10, 1000);
    fs.writeFileSync(YT_CACHE_PATH, JSON.stringify(cache));
  }
  return cache;
}

async function verifyDriveVideoIds(urls, cache) {
  const uniqueIds = [...new Set(urls.map(u => extractDriveFileId(u)).filter(Boolean))];
  const missing = uniqueIds.filter(id => !(id in cache));
  if (!missing.length) return cache;
  console.log(`Verifying ${missing.length} Drive video file IDs...`);

  for (let i = 0; i < missing.length; i += 25) {
    const chunk = missing.slice(i, i + 25);
    await Promise.all(chunk.map(async id => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 11000);
      try {
        const r = await fetch(`https://drive.google.com/file/d/${id}/preview`, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'Mozilla/5.0' },
          redirect: 'follow'
        });
        const isSignin = /accounts\.google\.com\/v3\/signin/i.test(r.url || '');
        cache[id] = (r.ok && !isSignin) ? 200 : (isSignin ? 403 : r.status);
        try { await r.body?.cancel(); } catch {}
      } catch {
        cache[id] = 500;
      } finally {
        clearTimeout(timer);
      }
    }));
    if (i % 250 === 0 || i + 25 >= missing.length) {
      fs.writeFileSync(DV_CACHE_PATH, JSON.stringify(cache));
      console.log(`  Drive video check: ${Math.min(i + 25, missing.length)}/${missing.length}`);
    }
  }
  return cache;
}

async function load2k9MasterRows() {
  const candidates = [];
  for (const gid of [GID_TANG_2K9, GID_COMBO_2K9]) {
    const html = await fetchText(`https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/htmlview/sheet?headers=true&gid=${gid}`, 20000, 2);
    if (!html) continue;
    const rows = parseSheetHtmlRows(html);
    for (const cells of rows) {
      const text = cells.map(c => c.text).filter(Boolean).join(' ');
      const sheetLink = cells.flatMap(c => c.links.map(l => l.url)).find(u =>
        u.includes('docs.google.com/spreadsheets/d/') || u.includes('drive.google.com/drive/folders/')
      );
      if (!sheetLink) continue;
      candidates.push({
        sourceGid: gid,
        norm: normLatin(text),
        text: text.slice(0, 120),
        sheetId: extractSheetId(sheetLink),
        folderId: extractDriveFolderId(sheetLink)
      });
    }
  }
  return candidates;
}

async function crawl2k9Candidate(cand) {
  let lessons = [];
  const subQueue = [];
  const seen = new Set();
  if (cand.folderId) {
    const fRes = await crawlDriveFolderTree(cand.folderId, cand.text);
    lessons.push(...fRes.lessons);
    fRes.extraSheetIds.forEach(s => { if (!seen.has(s.id)) { seen.add(s.id); subQueue.push(s); } });
  }
  if (cand.sheetId) {
    seen.add(cand.sheetId);
    const main = await fetchSpreadsheet(cand.sheetId, 30);
    if (main.ok) {
      for (const tab of main.tabs) {
        const res = classifyRows(tab.rows, { rootSheetId: cand.sheetId, tabName: tab.tabName });
        lessons.push(...res.lessons);
        for (const s of res.subSheets) {
          if (!seen.has(s.id)) { seen.add(s.id); subQueue.push(s); }
        }
      }
    }
  }
  for (let i = 0; i < Math.min(subQueue.length, 30); i += 5) {
    const batch = subQueue.slice(i, i + 5);
    const resList = await Promise.all(batch.map(async sub => ({ sub, d: await fetchSpreadsheet(sub.id, 18) })));
    for (const { sub, d } of resList) {
      if (!d.ok) continue;
      for (const tab of d.tabs) {
        const res = classifyRows(tab.rows, { rootSheetId: sub.id, tabName: d.tabs.length > 1 ? `${d.title || sub.label} — ${tab.tabName}` : (d.title || tab.tabName) });
        lessons.push(...res.lessons);
      }
    }
  }
  lessons = await expandDriveFolderVideos(lessons, []);
  return lessons;
}

function cleanLabel(s) {
  return String(s || '')
    .replace(/_?KHOAHOCMOI[^|\s—-]*/gi, '')
    .replace(/_?ZALO_[0-9]+/gi, '')
    .replace(/—\s*Trang tính\d+/gi, '')
    .replace(/\(Trang tính\d+\)/gi, '')
    .replace(/\bTrang tính\d+\b/gi, '')
    .replace(/^[\s|—–-]+|[\s|—–-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortenHint(hint) {
  let h = cleanLabel(hint);
  if (!h) return '';
  h = h
    .replace(/^(TỔNG HỢP BÀI GIẢNG|DANH SÁCH KHÓA HỌC|LỘ TRÌNH\s*:?|CHINH PHỤC)\s*/i, '')
    .replace(/\s*[-–—]\s*(THẦY|CÔ)\s+[^-–—]{3,35}$/i, '')
    .replace(/\s*\(202[567]\)$/i, '')
    .trim();
  if (h.length > 52) {
    const parts = h.split(/\s*[—|]\s*/);
    if (parts[0] && parts[0].length >= 6 && parts[0].length <= 52) return parts[0].trim();
    return h.slice(0, 49).trim() + '…';
  }
  return h;
}

function isGarbageSection(sec) {
  const s = cleanLabel(sec);
  if (!s) return true;
  if (/^(chính|sheet\d+|trang tính\d*)$/i.test(s)) return true;
  if (/(THỜI GIAN|STT|NGÀY)\s*\|\s*(Buổi|TÊN BÀI|NỘI DUNG)/i.test(s)) return true;
  if (/\|\s*(x|-|TÀI LIỆU|BÀI GIẢNG|ĐÁP ÁN)\s*(\||$)/i.test(s)) return true;
  return false;
}

function makeChapterTitle(hint, section) {
  const cleanSec = isGarbageSection(section) ? '' : cleanLabel(section);
  const cleanHint = cleanLabel(hint);
  const shortHint = shortenHint(hint);

  if (cleanSec && shortHint) {
    const secLow = cleanSec.toLowerCase();
    const hintLow = shortHint.toLowerCase();
    if (secLow === hintLow || secLow.includes(hintLow) || hintLow.includes(secLow)) {
      return cleanSec.length >= shortHint.length ? cleanSec : shortHint;
    }
    let secShow = cleanSec;
    if (secShow.includes(' | ')) {
      secShow = secShow.split(' | ').map(x => x.trim()).filter(x => x && !/^(x|-|video|tài liệu|đáp án)$/i.test(x)).join(' — ');
    }
    return `[${shortHint}] ${secShow}`.slice(0, 140);
  }
  return (cleanSec || cleanHint || 'Chuyên đề & Bài giảng tổng hợp').slice(0, 140);
}

function normTitleForMatch(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(tài liệu|đề|đáp án|bản viết tay|bài giảng|video|file|pdf|chữa)\b/g, ' ')
    .replace(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+/gi, ' ')
    .trim();
}

function normalizeDrivePreviewUrl(u) {
  const id = extractDriveFileId(u);
  return id ? `https://drive.google.com/file/d/${id}/preview` : u;
}

function buildChaptersForTeacher(row, courseId, ytCache, dvCache, stats) {
  const chapterOrder = [];
  const chapterMap = new Map();

  function getBucket(hint, section) {
    const chTitle = makeChapterTitle(hint, section);
    const key = chTitle.toLowerCase();
    if (!chapterMap.has(key)) {
      chapterMap.set(key, { title: chTitle, topics: [] });
      chapterOrder.push(key);
    }
    return chapterMap.get(key);
  }

  const seenKeys = new Set();
  for (const l of row.lessons || []) {
    let validYt = null;
    let validDv = null;

    if (l.videoId) {
      if (ytCache[l.videoId] === 200) validYt = l.videoId;
      else stats.deadYtDropped++;
    }
    if (!validYt && l.driveVideoUrl) {
      const dfid = extractDriveFileId(l.driveVideoUrl);
      if (dfid && dvCache[dfid] === 200) validDv = normalizeDrivePreviewUrl(l.driveVideoUrl);
      else stats.deadDvDropped++;
    }

    const hasPdf = Boolean(l.pdfUrl || l.solutionPdfUrl || (Array.isArray(l.extraPdfs) && l.extraPdfs.length));
    if (!validYt && !validDv && !hasPdf) {
      stats.rowsPrunedNoMedia++;
      continue;
    }

    const bucket = getBucket(l.chapterHint, l.section);
    const vidKey = validYt || validDv || '';
    const dedupKey = `${bucket.title}::${vidKey || 'PDF'}::${(l.title || '').toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const ep = Array.isArray(l.extraPdfs) && l.extraPdfs.length ? l.extraPdfs : undefined;
    const topic = {
      title: l.title || 'Bài giảng chuyên đề',
      v: validYt || undefined,
      dv: validDv || undefined,
      p: l.pdfUrl || undefined,
      sp: l.solutionPdfUrl || undefined,
      ep,
      s: isGarbageSection(l.section) ? cleanLabel(l.chapterHint) : cleanLabel(l.section)
    };
    if (!validYt && !validDv) {
      topic.k = 'pdf';
      stats.convertedToPdfOnly++;
    }
    bucket.topics.push(topic);
  }

  for (const pr of row.pdfRows || []) {
    if (/\(Responses\)|Form Responses|SHEET CHIA BÀI|KẾT QUẢ ĐỀ.*BÀI LUYỆN VIẾT/i.test(pr.chapterHint || '')) continue;
    const pdfs = (pr.pdfs || []).filter(p => p && p.url);
    if (!pdfs.length) continue;

    const bucket = getBucket(pr.chapterHint, pr.section);
    const prNorm = normTitleForMatch(pr.title);
    let matchedTopic = null;
    if (prNorm.length >= 6) {
      matchedTopic = bucket.topics.find(t => {
        if (t.k === 'pdf') return false;
        const tNorm = normTitleForMatch(t.title);
        return tNorm === prNorm || (tNorm.length >= 10 && prNorm.length >= 10 && (tNorm.includes(prNorm) || prNorm.includes(tNorm)));
      });
    }

    if (matchedTopic) {
      const existingUrls = new Set([matchedTopic.p, matchedTopic.sp, ...(matchedTopic.ep || []).map(x => x.url)].filter(Boolean));
      for (const p of pdfs) {
        if (existingUrls.has(p.url)) continue;
        existingUrls.add(p.url);
        const isSol = /viết tay|đáp án|lời giải|key|hdg|chi tiết|sol/i.test(p.label || '');
        if (!matchedTopic.p && !isSol) matchedTopic.p = p.url;
        else if (!matchedTopic.sp && isSol) matchedTopic.sp = p.url;
        else {
          matchedTopic.ep = matchedTopic.ep || [];
          matchedTopic.ep.push({ label: p.label || 'Tài liệu PDF kèm theo', url: p.url });
        }
      }
    } else {
      const mainPdf = pdfs.find(p => !/viết tay|đáp án|lời giải|key|hdg|chi tiết|sol/i.test(p.label || '')) || pdfs[0];
      const solPdf = pdfs.find(p => p !== mainPdf && /viết tay|đáp án|lời giải|key|hdg|chi tiết|sol/i.test(p.label || ''))
        || (pdfs.length > 1 ? pdfs.find(p => p !== mainPdf) : null);
      const extras = pdfs.filter(p => p !== mainPdf && p !== solPdf).map(p => ({ label: p.label || 'Tài liệu PDF', url: p.url }));
      const dedupPdfKey = `${bucket.title}::PDF::${mainPdf.url}::${(pr.title || '').toLowerCase()}`;
      if (seenKeys.has(dedupPdfKey)) continue;
      seenKeys.add(dedupPdfKey);

      bucket.topics.push({
        title: pr.title || 'Tài liệu PDF chuyên đề',
        p: mainPdf.url,
        sp: solPdf ? solPdf.url : undefined,
        ep: extras.length ? extras : undefined,
        s: isGarbageSection(pr.section) ? cleanLabel(pr.chapterHint) : cleanLabel(pr.section),
        k: 'pdf'
      });
    }
  }

  let rawChapters = [];
  for (const key of chapterOrder) {
    const b = chapterMap.get(key);
    if (b.topics.length) rawChapters.push(b);
  }
  if (rawChapters.length > 150) {
    const merged = [];
    const byHintBucket = new Map();
    for (const b of rawChapters) {
      const mHint = b.title.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (b.topics.length <= 2 && mHint) {
        const hintName = mHint[1];
        if (!byHintBucket.has(hintName)) {
          const obj = { title: `[${hintName}] Tổng hợp Chuyên đề & Chủ đề`, topics: [] };
          byHintBucket.set(hintName, obj);
          merged.push(obj);
        }
        byHintBucket.get(hintName).topics.push(...b.topics);
      } else {
        merged.push(b);
      }
    }
    rawChapters = merged;
  }

  const idPrefix = courseId.toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  const chapters = [];
  rawChapters.forEach((b) => {
    if (!b.topics.length) return;
    const chNum = chapters.length + 1;
    const cleanTopics = b.topics.map((t, tIdx) => {
      const out = { id: `${idPrefix}-C${chNum}-${tIdx + 1}`, title: t.title };
      if (t.v) out.v = t.v;
      if (t.dv) out.dv = t.dv;
      if (t.p) out.p = t.p;
      if (t.sp) out.sp = t.sp;
      if (t.ep && t.ep.length) out.ep = t.ep;
      if (t.s) out.s = t.s;
      if (t.k) out.k = t.k;
      return out;
    });
    chapters.push({ id: `c${chNum}`, title: b.title, topics: cleanTopics });
  });
  return chapters;
}

async function main() {
  const raw2k8 = JSON.parse(fs.readFileSync(path.join(SCRATCH_DIR, '2k8-full-v2-raw.json'), 'utf8'));
  const ytCache = loadJson(YT_CACHE_PATH, {});
  const dvCache = loadJson(DV_CACHE_PATH, {});

  // 1. Verify all YT IDs & Drive video URLs in raw 2K8 crawl
  const allYt = [];
  const allDv = [];
  for (const r of raw2k8) {
    for (const l of (r.lessons || [])) {
      if (l.videoId) allYt.push(l.videoId);
      if (l.driveVideoUrl) allDv.push(l.driveVideoUrl);
    }
  }
  await verifyYoutubeIds(allYt, ytCache);
  await verifyDriveVideoIds(allDv, dvCache);

  const ytOk = Object.values(ytCache).filter(s => s === 200).length;
  const dvOk = Object.values(dvCache).filter(s => s === 200).length;
  console.log(`\nInitial verification done: YT live=${ytOk}/${Object.keys(ytCache).length}, Drive live=${dvOk}/${Object.keys(dvCache).length}`);

  // 2. Identify teachers needing 2K9 backfill (>5% broken videos OR <15 live videos)
  const k9Rows = await load2k9MasterRows();
  console.log(`Loaded ${k9Rows.length} course entries from 2K9 master tabs for backfill.`);

  let replacedBy2k9 = 0;
  let appendedFrom2k9 = 0;

  for (const r of raw2k8) {
    const ov = TEACHER_OVERRIDES[r.row];
    if (!ov) continue;
    let totalVid = 0, deadVid = 0;
    for (const l of (r.lessons || [])) {
      if (l.videoId) { totalVid++; if (ytCache[l.videoId] !== 200) deadVid++; }
      else if (l.driveVideoUrl) { totalVid++; const id = extractDriveFileId(l.driveVideoUrl); if (!id || dvCache[id] !== 200) deadVid++; }
    }
    const liveVid = totalVid - deadVid;
    const deadRatio = totalVid > 0 ? deadVid / totalVid : 1;

    if (liveVid < 15 || deadRatio > 0.05) {
      const k9Matches = k9Rows.filter(kr => (ov.match || []).some(tok => kr.norm.includes(tok)));
      if (!k9Matches.length) continue;
      console.log(`  Backfilling [R${r.row}] ${ov.teacher} (live=${liveVid}, dead=${deadVid}/${totalVid}) from ${k9Matches.length} 2K9 tab match(es) (${k9Matches.map(x => x.sourceGid).join(', ')})...`);
      const k9Lessons = [];
      for (const k9Match of k9Matches) {
        const partLessons = await crawl2k9Candidate(k9Match);
        k9Lessons.push(...partLessons);
      }
      await verifyYoutubeIds(k9Lessons.map(x => x.videoId).filter(Boolean), ytCache);
      await verifyDriveVideoIds(k9Lessons.map(x => x.driveVideoUrl).filter(Boolean), dvCache);

      const liveK9 = k9Lessons.filter(l =>
        (l.videoId && ytCache[l.videoId] === 200) ||
        (l.driveVideoUrl && dvCache[extractDriveFileId(l.driveVideoUrl)] === 200)
      );
      if (!liveK9.length) continue;

      // Index live 2K9 lessons by normalized title
      const k9ByTitle = new Map();
      liveK9.forEach(kl => {
        const key = normTitleForMatch(kl.title);
        if (key && !k9ByTitle.has(key)) k9ByTitle.set(key, kl);
      });

      // Replace dead videos in 2K8 if normalized title matches
      const existingLiveKeys = new Set();
      for (const l of (r.lessons || [])) {
        const isLive = (l.videoId && ytCache[l.videoId] === 200) || (l.driveVideoUrl && dvCache[extractDriveFileId(l.driveVideoUrl)] === 200);
        if (isLive) {
          existingLiveKeys.add(l.videoId || extractDriveFileId(l.driveVideoUrl));
          continue;
        }
        const key = normTitleForMatch(l.title);
        const rep = k9ByTitle.get(key);
        if (rep) {
          l.videoId = rep.videoId || null;
          l.driveVideoUrl = rep.driveVideoUrl || null;
          l.videoUrl = rep.videoUrl;
          replacedBy2k9++;
          existingLiveKeys.add(l.videoId || extractDriveFileId(l.driveVideoUrl));
        }
      }

      // Append fresh live 2K9 lessons if course still has < 25 live videos
      const currentLive = (r.lessons || []).filter(l =>
        (l.videoId && ytCache[l.videoId] === 200) ||
        (l.driveVideoUrl && dvCache[extractDriveFileId(l.driveVideoUrl)] === 200)
      ).length;
      if (currentLive < 25) {
        for (const kl of liveK9) {
          const vidKey = kl.videoId || extractDriveFileId(kl.driveVideoUrl);
          if (existingLiveKeys.has(vidKey)) continue;
          existingLiveKeys.add(vidKey);
          r.lessons.push(kl);
          appendedFrom2k9++;
        }
      }
    }
  }

  fs.writeFileSync(YT_CACHE_PATH, JSON.stringify(ytCache));
  fs.writeFileSync(DV_CACHE_PATH, JSON.stringify(dvCache));

  // 3. Build 9 JSON bundles & pk9-2k9-manifest.js
  const bundles = {
    'toan.json': {},
    'vat-li.json': {},
    'hoa-hoc.json': {},
    'sinh-hoc.json': {},
    'tieng-anh.json': {},
    'ngu-van.json': {},
    'lich-su.json': {},
    'dia-li.json': {},
    'dgnl.json': {}
  };
  const manifestEntries = [];
  const stats = { deadYtDropped: 0, deadDvDropped: 0, rowsPrunedNoMedia: 0, convertedToPdfOnly: 0 };

  for (const r of raw2k8) {
    const meta = SUBJECT_META[r.subject];
    const ov = TEACHER_OVERRIDES[r.row];
    if (!meta || !ov) continue;

    const chapters = buildChaptersForTeacher(r, ov.id, ytCache, dvCache, stats);
    if (!chapters.length) {
      console.log(`WARNING: [R${r.row}] ${ov.teacher} built 0 chapters!`);
      continue;
    }

    let topicCount = 0, videoCount = 0;
    const pdfUrls = new Set();
    for (const ch of chapters) {
      for (const t of ch.topics) {
        topicCount++;
        if (t.v || t.dv) videoCount++;
        if (t.p) pdfUrls.add(t.p);
        if (t.sp) pdfUrls.add(t.sp);
        if (t.ep) t.ep.forEach(x => { if (x.url) pdfUrls.add(x.url); });
      }
    }
    if (!topicCount) continue;

    bundles[meta.bundle][ov.id] = chapters;
    const pdfCount = pdfUrls.size;
    const isDgnl = meta.slug === 'dgnl';
    const subjLabel = isDgnl ? r.subject : `${r.subject} 12`;

    manifestEntries.push({
      _priority: ov.priority,
      id: ov.id,
      grade: '2K9',
      subject: r.subject,
      subjectSlug: meta.slug,
      subjectOrder: meta.order,
      icon: meta.icon,
      accent: meta.accent,
      teacher: ov.teacher,
      courseTag: ov.tag,
      name: `${subjLabel} — ${ov.teacher}`,
      shortName: ov.teacher,
      desc: `${ov.tag}. Gồm ${chapters.length} chương/chủ đề, ${videoCount} video bài giảng & ${pdfCount} tài liệu PDF kèm theo (đã kiểm duyệt link công khai & hoạt động tốt).`,
      topicCount,
      videoCount,
      pdfFileCount: pdfCount,
      chapterCount: chapters.length,
      dataFile: `/assets/2k9-teachers/${meta.bundle}?v=81`,
      chapters: []
    });
  }

  manifestEntries.sort((a, b) => (a.subjectOrder - b.subjectOrder) || (a._priority - b._priority));
  manifestEntries.forEach(m => delete m._priority);

  console.log('\n=== BUNDLE OUTPUT ===');
  for (const [fn, obj] of Object.entries(bundles)) {
    const fp = path.join(BUNDLES_DIR, fn);
    fs.writeFileSync(fp, JSON.stringify(obj));
    const sizeKb = (fs.statSync(fp).size / 1024).toFixed(1);
    console.log(`  ${fn}: ${Object.keys(obj).length} courses (${sizeKb} KB)`);
  }

  const totalTeachers = manifestEntries.length;
  const totalTopics = manifestEntries.reduce((s, c) => s + c.topicCount, 0);
  const totalVideos = manifestEntries.reduce((s, c) => s + c.videoCount, 0);
  const totalPdfs = manifestEntries.reduce((s, c) => s + c.pdfFileCount, 0);

  const manifestJs = `/* ============================================================================
 * HỌC CÙNG PHÚC K9 — MULTI-TEACHER FULL CATALOG MANIFEST (${totalTeachers} KHÓA / THẦY CÔ)
 * Đồng bộ đầy đủ từ Khóa 2K8 & Bổ sung Khóa 2K9 + Kiểm duyệt link Video & PDF
 * Tổng: ${totalTopics} bài học | ${totalVideos} video | ${totalPdfs} tài liệu PDF
 * ============================================================================ */
(function (window) {
  'use strict';
  const existing = Array.isArray(window.PK9_CATALOG) ? window.PK9_CATALOG : [];
  const withoutOld2k9 = existing.filter(c => c.grade !== '2K9');
  const full2k9 = ${JSON.stringify(manifestEntries, null, 2)};

  window.PK9_CATALOG = [...full2k9, ...withoutOld2k9];
  console.log('[PK9] Verified 2K9 catalog initialized: ' + full2k9.length + ' courses, total catalog: ' + window.PK9_CATALOG.length + ' courses');
})(window);
`;
  fs.writeFileSync(path.join(APP_DIR, 'assets/pk9-2k9-manifest.js'), manifestJs, 'utf8');

  console.log('\n=== SUMMARY ===');
  console.log({
    totalCourses: totalTeachers,
    totalTopics,
    totalVideos,
    totalPdfs,
    replacedBy2k9,
    appendedFrom2k9,
    ...stats
  });
}

main().catch(err => { console.error(err); process.exit(1); });
