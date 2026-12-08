/* ============================================================================
 * HỌC CÙNG PHÚC K9 — FULL LIVE 2K8 SHEET & DRIVE FOLDER CRAWLER (V81)
 * - Fetches live "Khóa 2K8" (gid=662446747) from master spreadsheet 1kV4ZfZv5...
 * - Covers ALL 65 rows (R13..R77), including R26, R41, R46, R47
 * - Decodes StudyChill (?id=<REV>studychill), multiple videos per row,
 *   public Drive folder shortcuts, recursive Drive folders & folder video expansion
 * ============================================================================ */
const fs = require('fs');
const path = require('path');

const MASTER_SHEET_ID = '1kV4ZfZv5ZgtEwuWBgh-k8fxs5OvhvzlrF7807aJCF_U';
const GID_2K8 = '662446747';
const SCRATCH_OUT = 'C:/Users/Admin/.gemini/antigravity/brain/97a6eb3b-ad3c-48ab-a848-5c4e26b20cb7/scratch';
if (!fs.existsSync(SCRATCH_OUT)) fs.mkdirSync(SCRATCH_OUT, { recursive: true });

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function cleanUrl(href) {
  href = decodeEntities(href).trim();
  const qm = href.match(/google\.com\/url\?q=([^&]+)/);
  if (qm) {
    try { return decodeURIComponent(qm[1]); } catch { return qm[1]; }
  }
  return href;
}

function extractYoutubeOrStudyChill(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // StudyChill reverse format: ?id=<11-char-reversed>studychill (or any length >=11 reversed)
  const sc = s.match(/([A-Za-z0-9_-]{11})studychill/i);
  if (sc) {
    const rev = sc[1].split('').reverse().join('');
    if (/^[A-Za-z0-9_-]{11}$/.test(rev)) {
      return { kind: 'yt', id: rev, url: `https://www.youtube.com/watch?v=${rev}` };
    }
  }
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|shorts\/|embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (m) {
    return { kind: 'yt', id: m[1], url: `https://www.youtube.com/watch?v=${m[1]}` };
  }
  return null;
}

function extractDriveFileId(url) {
  const s = String(url || '');
  const m = s.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{15,})/);
  if (m) return m[1];
  const m2 = s.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([A-Za-z0-9_-]{15,})/);
  return m2 ? m2[1] : null;
}

function extractDriveFolderId(url) {
  const m = String(url || '').match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{15,})/);
  return m ? m[1] : null;
}

function extractSheetId(url) {
  const m = String(url || '').match(/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{15,})/);
  return m ? m[1] : null;
}

function extractDocId(url) {
  const m = String(url || '').match(/docs\.google\.com\/(?:document|presentation)\/d\/([A-Za-z0-9_-]{15,})/);
  return m ? m[1] : null;
}

async function fetchText(url, timeoutMs = 18000, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        redirect: 'follow'
      });
      if (!res.ok) {
        if (attempt < retries && res.status >= 500) continue;
        return null;
      }
      return await res.text();
    } catch {
      if (attempt >= retries) return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function parseSheetHtmlRows(html) {
  if (!html) return [];
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const out = [];
  for (const r of rows) {
    const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => {
      const links = [...c[1].matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].map(a => ({
        url: cleanUrl(a[1]),
        label: decodeEntities(a[2].replace(/<[^>]+>/g, '').trim())
      }));
      const text = decodeEntities(c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      return { text, links };
    }).filter(c => c.text || c.links.length);
    if (cells.length) out.push(cells);
  }
  return out;
}

const sheetCache = new Map();
async function fetchSpreadsheet(sheetId, maxTabs = 40) {
  if (sheetCache.has(sheetId)) return sheetCache.get(sheetId);
  const outer = await fetchText(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, 18000, 1);
  if (!outer || /accounts\.google\.com\/v3\/signin/i.test(outer)) {
    const res = { ok: false, title: '', tabs: [] };
    sheetCache.set(sheetId, res);
    return res;
  }
  const titleMatch = outer.match(/<title>([\s\S]*?)<\/title>/i);
  const title = decodeEntities((titleMatch ? titleMatch[1] : '').replace(/\s*-\s*Google (Drive|Sheets|Trang tính).*$/i, '').trim());
  let tabs = [...outer.matchAll(/items\.push\(\{name:\s*"([^"]+)"[^}]*gid:\s*"([^"]+)"/g)].map(m => ({
    name: decodeEntities(m[1].replace(/\\x26/g, '&').replace(/\\u0026/g, '&')),
    gid: m[2]
  }));
  if (!tabs.length) tabs = [{ name: 'Chính', gid: '0' }];

  const tabSlice = tabs.slice(0, maxTabs);
  const tabResults = [];
  for (let i = 0; i < tabSlice.length; i += 6) {
    const chunk = tabSlice.slice(i, i + 6);
    const fetched = await Promise.all(chunk.map(async tab => {
      const dataHtml = await fetchText(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview/sheet?headers=true&gid=${tab.gid}`, 18000, 1);
      return { tabName: tab.name, gid: tab.gid, rows: parseSheetHtmlRows(dataHtml) };
    }));
    tabResults.push(...fetched);
  }
  const res = { ok: true, title, totalTabs: tabs.length, tabs: tabResults };
  sheetCache.set(sheetId, res);
  return res;
}

const folderCache = new Map();
async function fetchDriveFolderEntries(folderId) {
  if (!folderId) return [];
  if (folderCache.has(folderId)) return folderCache.get(folderId);
  const html = await fetchText(`https://drive.google.com/embeddedfolderview?id=${folderId}#list`, 16000, 1);
  if (!html || /accounts\.google\.com\/v3\/signin/i.test(html)) {
    folderCache.set(folderId, []);
    return [];
  }
  const entries = [...html.matchAll(/id="entry-([^"]+)"[\s\S]*?<a[^>]+href="([^"]+)"[\s\S]*?flip-entry-title">([^<]+)</g)]
    .map(m => ({
      id: m[1],
      url: cleanUrl(m[2]),
      name: decodeEntities(m[3]).trim()
    }));
  folderCache.set(folderId, entries);
  return entries;
}

async function resolveDriveShortcutTarget(fileId) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const r = await fetch(`https://drive.google.com/file/d/${fileId}/view`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
      redirect: 'follow'
    });
    const mF = (r.url || '').match(/folders\/([A-Za-z0-9_-]{15,})/);
    if (mF) return mF[1];
    const mD = (r.url || '').match(/\/file\/d\/([A-Za-z0-9_-]{15,})/);
    return mD ? mD[1] : fileId;
  } catch {
    return fileId;
  } finally {
    clearTimeout(timer);
  }
}

function isVideoFileName(name) {
  return /\.(mp4|mkv|mov|webm|avi|m4v|ts)$/i.test(String(name || '').trim());
}

function isDocFileName(name) {
  return /\.(pdf|docx?|pptx?|xlsx?|txt|zip|rar)$/i.test(String(name || '').trim());
}

function normMatchKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/\[[^\]]+\]|\([^)]*\)/g, ' ')
    .replace(/\b(file đề|đề|tài liệu|đáp án|viết tay|bản viết tay|lời giải|video|bài giảng|full|record|pdf|mp4)\b/g, ' ')
    .replace(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+/gi, ' ')
    .trim();
}

function isNoiseOrMetaCell(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return true;
  if (/^\d{1,4}$/.test(s)) return true;
  if (/^[-–—xX?.•*]+$/.test(s)) return true;
  if (/^\d{1,2}[\/.-]\d{1,2}([\/.-]\d{2,4})?$/.test(s)) return true;
  if (/^\d{1,2}\s*[hH:]\s*\d{0,2}(\s*[-–]\s*\d{1,2}\s*[hH:]\s*\d{0,2})?$/.test(s)) return true;
  if (/^(ca\s*\d+\s*[:：]?\s*)?[\[\(]?\d{1,2}\s*[hH:]\s*\d{0,2}[\]\)]?$/i.test(s)) return true;
  if (/^(thứ\s+)?(hai|ba|tư|năm|sáu|bảy|[2-7])$/i.test(s)) return true;
  if (/^(chủ\s+nhật|cn|t2|t3|t4|t5|t6|t7)$/i.test(s)) return true;
  if (/^(đã hoàn thành|đã xong|hoàn thành|chưa cập nhật|đang cập nhật|đang update|sắp có|chưa có|free|vip)$/i.test(s)) return true;
  if (/^học\s*liv[e]?stream\s*cùng\s+/i.test(s)) return true;
  if (/^tự học theo hướng dẫn/i.test(s)) return true;
  if (/^(vào học|xem ngay|tại đây|click|nhấn vào|link tải|tải về|download|làm bài)$/i.test(s)) return true;
  if (/^(link|link đề|video|video\s*\d+|video chữa|bài giảng|bài giảng\s*\d+|record|full|tài liệu|file đề|đề|đáp án|bản viết tay|viết tay|btvn|giải btvn|lời giải|key|slide|pdf|bổ sung|ghi chú|link\s*(p\d+|phần\d+))$/i.test(s)) return true;
  if (/^link\s*\(p\d+\)$/i.test(s)) return true;
  return false;
}

function isContinuationLabel(s) {
  return /^(bài giảng\s*\d+|video\s*\d+|video chữa\s*\d+|phần\s*\d+|p\d+|link\s*\(p\d+\)|ca\s*\d+|tiết\s*\d+|chữa\s*btvn(\s*p?\d+)?|đáp án(\s*p?\d+)?)$/i.test(String(s || '').trim());
}

function isTableHeaderRow(cells) {
  const texts = cells.map(c => c.text.trim()).filter(Boolean);
  if (!texts.length) return false;
  const joined = texts.join(' | ').toLowerCase();
  if (/khoahocmoi|khóa học mới|zalo|facebook|đồng hành cùng em|liên hệ|mua khóa/i.test(joined) && texts.length <= 2) return true;
  const headerKeywordHits = texts.filter(t =>
    /^(stt|tt|no|ngày|thời gian|buổi|ca học|thứ|chương|chủ đề|tên bài(\s*học)?|nội dung(\s*học)?|tài liệu(\s*in)?|bài giảng|video(\s*bài giảng)?|chữa\s*(bài tập|btvn)?|đáp án(\s*viết tay)?|bản viết tay.*|btvn|bổ sung|ghi chú|trạng thái|tiến độ|update|khóa học)$/i.test(t)
  ).length;
  if (headerKeywordHits >= 2) return true;
  if (texts.length >= 4 && headerKeywordHits >= 1 && /tên bài|nội dung|tài liệu|bài giảng|video|đáp án/i.test(joined)) return true;
  return false;
}

function pickSectionHeading(cells) {
  const texts = cells.map(c => c.text.trim()).filter(Boolean);
  if (!texts.length || isTableHeaderRow(cells)) return '';
  if (texts.some(t => /ĐÃ HOÀN THÀNH|ĐÃ XONG KHÓA|ZALO|FACEBOOK|LIÊN HỆ|KHOAHOCMOI|TỰ ĐỘNG CẬP NHẬT|LƯU Ý\s*:/i.test(t))) return '';
  const firstMeaningful = texts.find(t => !isNoiseOrMetaCell(t));
  if (!firstMeaningful) return '';
  if (texts.length <= 2) {
    const combined = texts.join(' — ');
    if (combined.length >= 4 && combined.length <= 150) return combined;
  }
  const hasPlaceholderCol = texts.some(t => /^(x|-|–|bài giảng|video|tài liệu|đáp án|phần này giống.*)$/i.test(t));
  if (!hasPlaceholderCol) {
    const chapCell = texts.find(t => /^(chương|chủ đề|cđ\s*\d|chuyên đề|phần|mục|giai đoạn|step|unit)\b/i.test(t));
    if (chapCell && chapCell.length <= 140) return chapCell;
  }
  return '';
}

function scoreTitleCandidate(text) {
  const s = text.trim();
  if (!s || /^https?:\/\//i.test(s) || isNoiseOrMetaCell(s)) return -100;
  let score = Math.min(s.length, 90);
  if (/^(chương|chủ đề|bài|buổi|đề|câu|phần|tiết|unit|dạng|tổng ôn|chữa|lý thuyết|thực chiến|kiểm tra|tx\d+|ta\d+|ya\d+|kha[io]\s*giảng|mở đầu)/i.test(s)) {
    score += 40;
  }
  if (/^[\[\(\{].*[\]\)\}]/.test(s)) score += 10;
  return score;
}

function pickBestTitle(cells, allLinks, lastMainTitle) {
  const nonLinkCandidates = cells
    .filter(c => c.links.length === 0)
    .map(c => c.text.trim())
    .map(t => ({ t, sc: scoreTitleCandidate(t) }))
    .filter(x => x.sc > 0)
    .sort((a, b) => b.sc - a.sc);
  if (nonLinkCandidates.length) return { title: nonLinkCandidates[0].t, isContinuation: false };

  const linkedCandidates = cells
    .filter(c => c.links.length > 0)
    .map(c => c.text.trim())
    .map(t => ({ t, sc: scoreTitleCandidate(t) }))
    .filter(x => x.sc >= 12)
    .sort((a, b) => b.sc - a.sc);
  if (linkedCandidates.length) return { title: linkedCandidates[0].t, isContinuation: false };

  const rawShort = cells.map(c => c.text.trim()).find(t => t && !/^\d+$/.test(t) && !/^[-x]+$/i.test(t))
    || (allLinks[0] && allLinks[0].label)
    || '';
  if (lastMainTitle && rawShort && (isContinuationLabel(rawShort) || rawShort.length <= 24)) {
    return { title: `${lastMainTitle} — ${rawShort}`, isContinuation: true };
  }

  const fallback = cells.find(c => !/^\d+$/.test(c.text) && c.text.length > 2 && !/^https?:\/\//i.test(c.text))?.text
    || allLinks.find(l => l.label && l.label.length > 2)?.label
    || 'Bài giảng chuyên đề';
  return { title: fallback, isContinuation: false };
}

function classifyRows(rows, meta) {
  const lessons = [];
  const subSheets = [];
  const subFolders = [];
  const pdfRows = [];
  let currentSection = '';
  let lastMainTitle = '';

  for (const cells of rows) {
    const allLinks = cells.flatMap(c => c.links);
    // Also detect bare StudyChill or YouTube URLs written in plain cell text
    for (const c of cells) {
      const m = String(c.text || '').match(/https?:\/\/[^\s<>"']+/g) || [];
      for (const u of m) {
        if (!allLinks.some(x => x.url === u)) allLinks.push({ url: u, label: c.text });
      }
    }

    if (!allLinks.length) {
      if (isTableHeaderRow(cells)) continue;
      const sec = pickSectionHeading(cells);
      if (sec) { currentSection = sec; lastMainTitle = ''; }
      continue;
    }

    const rowVideos = [];
    const seenVideoIds = new Set();
    const pdfCandidates = [];
    const seenUrls = new Set();

    for (const lk of allLinks) {
      const url = (lk.url || '').trim();
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);
      const lbl = (lk.label || '').toLowerCase();

      const yt = extractYoutubeOrStudyChill(url);
      if (yt) {
        if (!seenVideoIds.has(yt.id)) {
          seenVideoIds.add(yt.id);
          rowVideos.push({ ...yt, label: lk.label || '' });
        }
        continue;
      }

      const sid = extractSheetId(url);
      if (sid && sid !== meta.rootSheetId) {
        const subTitle = cells.map(c => c.text).filter(t => !isNoiseOrMetaCell(t)).join(' • ');
        subSheets.push({ id: sid, title: subTitle || lk.label, label: lk.label });
        continue;
      }

      const dfid = extractDriveFileId(url);
      const dfol = extractDriveFolderId(url);
      const docid = extractDocId(url);

      if (dfid && dfid.length >= 40) {
        subSheets.push({ id: dfid, title: lk.label || cells[0]?.text || '', label: lk.label });
        continue;
      }

      if (dfid || dfol || docid) {
        const isSol = /viết tay|đáp án|lời giải|key|hdg|chi tiết|sol|chữa/i.test(lbl);
        const isPdfWord = /tài liệu|đề|pdf|file|slide|lý thuyết|bài tập|sách|btvn|bản viết tay|đáp án|lời giải|key/i.test(lbl);
        const isVidWord = (/video|bài giảng|record|full|xem bài|chữa đề|xem video/i.test(lbl) || /^video\b/i.test(lbl)) && !isPdfWord;
        const isExplicitChuaVid = /^video\s*chữa/i.test(lbl);

        if ((isVidWord || isExplicitChuaVid) && (dfid || dfol)) {
          if (dfid) {
            const pUrl = `https://drive.google.com/file/d/${dfid}/preview`;
            if (!seenVideoIds.has(dfid)) {
              seenVideoIds.add(dfid);
              rowVideos.push({ kind: 'dv', id: dfid, url: pUrl, label: lk.label || '' });
            }
          } else if (dfol) {
            // Defer folder resolution: could be video folder (.mp4) or PDF folder
            if (!seenVideoIds.has('fol:' + dfol)) {
              seenVideoIds.add('fol:' + dfol);
              rowVideos.push({ kind: 'drive-folder', id: dfol, url: `https://drive.google.com/drive/folders/${dfol}`, label: lk.label || '' });
            }
          }
        } else {
          pdfCandidates.push({
            url,
            label: lk.label || (isSol ? 'Đáp án / Bản viết tay PDF' : (dfol ? 'Thư mục tài liệu PDF' : 'Tài liệu PDF')),
            isSol
          });
        }
      }
    }

    if (!rowVideos.length && !pdfCandidates.length) continue;

    const picked = pickBestTitle(cells, allLinks, lastMainTitle);
    const title = picked.title.replace(/\s+/g, ' ').trim();
    if (!picked.isContinuation && !isContinuationLabel(title)) {
      lastMainTitle = title;
    }

    if (rowVideos.length) {
      const mainPdf = pdfCandidates.find(p => !p.isSol) || pdfCandidates[0] || null;
      const solPdf = pdfCandidates.find(p => p.isSol && p !== mainPdf) || (pdfCandidates.length > 1 ? pdfCandidates[1] : null);
      const extraPdfs = pdfCandidates.filter(p => p !== mainPdf && p !== solPdf).map(p => ({ label: p.label, url: p.url }));

      rowVideos.forEach((rv, vIdx) => {
        let partTitle = title.slice(0, 150);
        if (vIdx > 0) {
          const cleanLbl = String(rv.label || '').trim();
          const suffix = cleanLbl && cleanLbl.length <= 28 && cleanLbl.toLowerCase() !== title.toLowerCase()
            ? cleanLbl
            : `Phần ${vIdx + 1}`;
          partTitle = `${title.slice(0, 125)} (${suffix})`;
        }
        lessons.push({
          chapterHint: meta.tabName || '',
          section: currentSection,
          title: partTitle,
          videoId: rv.kind === 'yt' ? rv.id : null,
          videoUrl: rv.url,
          driveVideoUrl: rv.kind === 'dv' ? rv.url : null,
          driveFolderVideoId: rv.kind === 'drive-folder' ? rv.id : null,
          pdfUrl: vIdx === 0 && mainPdf ? mainPdf.url : null,
          solutionPdfUrl: vIdx === 0 && solPdf ? solPdf.url : null,
          extraPdfs: vIdx === 0 && extraPdfs.length ? extraPdfs : undefined
        });
      });
    } else if (pdfCandidates.length && title && title.length >= 4 && !/^(stt|note|no|link)\b/i.test(title)) {
      pdfRows.push({
        chapterHint: meta.tabName || '',
        section: currentSection,
        title: title.slice(0, 160),
        pdfs: pdfCandidates.map(p => ({ label: p.label, url: p.url }))
      });
    }
  }

  return { lessons, subSheets, subFolders, pdfRows };
}

async function crawlDriveFolderTree(rootFolderId, rootChapterTitle) {
  const lessons = [];
  const pdfRows = [];
  const extraSheetIds = [];
  const visitedFolders = new Set();

  async function walk(folderId, chapTitle, depth) {
    if (!folderId || visitedFolders.has(folderId) || depth > 3) return;
    visitedFolders.add(folderId);
    const entries = await fetchDriveFolderEntries(folderId);
    if (!entries.length) return;

    const videos = [];
    const docs = [];
    const subFols = [];

    for (const e of entries) {
      const fidFol = extractDriveFolderId(e.url);
      const sheetId = extractSheetId(e.url);
      if (sheetId) {
        extraSheetIds.push({ id: sheetId, title: e.name, label: e.name });
      } else if (fidFol || /\/folders\//.test(e.url)) {
        subFols.push({ id: fidFol || e.id, name: e.name });
      } else if (isVideoFileName(e.name)) {
        videos.push(e);
      } else if (isDocFileName(e.name) || /pdf|tài liệu|đề|đáp án/i.test(e.name)) {
        docs.push(e);
      } else if (/docs\.google\.com\/spreadsheets/i.test(e.url)) {
        extraSheetIds.push({ id: e.id, title: e.name, label: e.name });
      } else {
        // Default file inside video folder: treat unknown extension if it has mp4/buoi/bai hints or doc
        if (/buổi|bài|video|chữa|luyện/i.test(e.name) && !docs.length) videos.push(e);
        else docs.push(e);
      }
    }

    const usedDocs = new Set();
    for (const v of videos) {
      const vFileId = extractDriveFileId(v.url) || v.id;
      const vKey = normMatchKey(v.name);
      let mainPdf = null, solPdf = null;
      for (const d of docs) {
        const dKey = normMatchKey(d.name);
        if (vKey && dKey && (vKey === dKey || (vKey.length >= 6 && dKey.includes(vKey)) || (dKey.length >= 6 && vKey.includes(dKey)))) {
          const isSol = /viết tay|đáp án|lời giải|key|hdg|chi tiết|sol/i.test(d.name);
          const dView = `https://drive.google.com/file/d/${extractDriveFileId(d.url) || d.id}/view`;
          if (isSol && !solPdf) { solPdf = dView; usedDocs.add(d); }
          else if (!mainPdf) { mainPdf = dView; usedDocs.add(d); }
        }
      }
      const cleanName = v.name.replace(/\.[a-z0-9]{2,4}$/i, '').trim();
      lessons.push({
        chapterHint: chapTitle,
        section: chapTitle,
        title: cleanName,
        videoId: null,
        videoUrl: `https://drive.google.com/file/d/${vFileId}/preview`,
        driveVideoUrl: `https://drive.google.com/file/d/${vFileId}/preview`,
        pdfUrl: mainPdf,
        solutionPdfUrl: solPdf
      });
    }

    for (const d of docs) {
      if (usedDocs.has(d)) continue;
      const dFileId = extractDriveFileId(d.url) || d.id;
      pdfRows.push({
        chapterHint: chapTitle,
        section: chapTitle,
        title: d.name.replace(/\.[a-z0-9]{2,4}$/i, '').trim(),
        pdfs: [{ label: d.name, url: `https://drive.google.com/file/d/${dFileId}/view` }]
      });
    }

    // Recurse into subfolders concurrently in small batches
    for (let i = 0; i < subFols.length; i += 5) {
      const chunk = subFols.slice(i, i + 5);
      await Promise.all(chunk.map(sf => walk(sf.id, sf.name || chapTitle, depth + 1)));
    }
  }

  await walk(rootFolderId, rootChapterTitle || 'Kho Bài Giảng Video', 0);
  return { lessons, pdfRows, extraSheetIds };
}

function parse2k8RowsFromHtml(html) {
  const rows = parseSheetHtmlRows(html);
  const out = [];
  let curSubj = 'Toán';
  for (let idx = 0; idx < rows.length; idx++) {
    const cells = rows[idx];
    const texts = cells.map(c => c.text).filter(Boolean);
    const first = texts[0] || '';
    if (/^📐\s*Toán$/i.test(first)) curSubj = 'Toán';
    else if (/^[⚡🧲]?\s*Vật lý$/i.test(first)) curSubj = 'Vật Lí';
    else if (/^🧪\s*Hóa$/i.test(first)) curSubj = 'Hóa Học';
    else if (/^🧬\s*Sinh$/i.test(first)) curSubj = 'Sinh Học';
    else if (/^📘\s*ANH$/i.test(first)) curSubj = 'Tiếng Anh';
    else if (/^📖\s*Ngữ văn$/i.test(first)) curSubj = 'Ngữ Văn';
    else if (/^📜\s*Sử$/i.test(first)) curSubj = 'Lịch Sử';
    else if (/^🌍\s*Địa$/i.test(first)) curSubj = 'Địa Lí';
    else if (/ĐGNL ĐHQGHN HSA/i.test(first)) curSubj = 'ĐGNL HSA';
    else if (/ĐGNL ĐHQGHCM V\s*-\s*ACT/i.test(first)) curSubj = 'ĐGNL V-ACT';
    else if (/ĐGTD BK TSA/i.test(first)) curSubj = 'TSA Bách Khoa';
    else if (/ĐGNL SƯ PHẠM/i.test(first) || /KÌ THI BỘ CÔNG AN/i.test(first)) curSubj = 'SPT & BCA';

    const link = cells.flatMap(c => c.links.map(l => l.url)).find(u =>
      u.includes('docs.google.com/spreadsheets/d/') ||
      u.includes('drive.google.com/file/d/') ||
      u.includes('drive.google.com/drive/folders/')
    );
    if (!link) continue;

    // Filter out intro/help/zalo rows before R13
    const joined = texts.join(' ');
    if (/Cách vào học cho người mới|Xem qua trước khi học|Nhóm zalo|ZALO:/i.test(joined)) continue;

    const sheetId = extractSheetId(link) || extractDriveFileId(link);
    const folderId = extractDriveFolderId(link);
    if (!sheetId && !folderId) continue;

    let rawLabel = texts.find(t =>
      !/^[📐⚡🧪🧬📘📖📜🌍🏛️🎯📊🧠\s]*(Toán|Vật lý|Hóa|Sinh|ANH|Ngữ văn|Sử|Địa|ĐGNL ĐHQGHN HSA|ĐGNL ĐHQGHCM V\s*-\s*ACT|ĐGTD BK TSA|ĐGNL SƯ PHẠM HÀ NỘI VÀ TP HCM, BỘ CÔNG AN)$/i.test(t)
      && !/^ĐÃ HOÀN THÀNH$/i.test(t)
    ) || texts[0];
    const displayName = rawLabel.replace(/^📚\s*Môn\s*/i, '').replace(/\s+/g, ' ').trim();

    out.push({
      seqRow: 13 + out.length,
      subject: curSubj,
      rawName: displayName,
      link,
      sheetId: sheetId || null,
      folderId: folderId || null
    });
  }
  return out;
}

async function expandDriveFolderVideos(lessons, pdfRows) {
  const folderIds = [...new Set(lessons.map(l => l.driveFolderVideoId).filter(Boolean))];
  for (let i = 0; i < folderIds.length; i += 6) {
    await Promise.all(folderIds.slice(i, i + 6).map(fid => fetchDriveFolderEntries(fid)));
  }

  const expandedLessons = [];
  for (const l of lessons) {
    if (!l.driveFolderVideoId) {
      expandedLessons.push(l);
      continue;
    }
    const entries = await fetchDriveFolderEntries(l.driveFolderVideoId);
    const vidEntries = entries.filter(e => isVideoFileName(e.name));
    const docEntries = entries.filter(e => isDocFileName(e.name));

    if (vidEntries.length) {
      vidEntries.forEach((ve, idx) => {
        const fid = extractDriveFileId(ve.url) || ve.id;
        const cleanVName = ve.name.replace(/\.[a-z0-9]{2,4}$/i, '').trim();
        expandedLessons.push({
          ...l,
          title: vidEntries.length === 1 ? l.title : `${l.title} — ${cleanVName}`,
          driveFolderVideoId: null,
          driveVideoUrl: `https://drive.google.com/file/d/${fid}/preview`,
          videoUrl: `https://drive.google.com/file/d/${fid}/preview`,
          pdfUrl: idx === 0 ? (l.pdfUrl || (docEntries[0] ? `https://drive.google.com/file/d/${extractDriveFileId(docEntries[0].url) || docEntries[0].id}/view` : null)) : null
        });
      });
    } else if (docEntries.length) {
      pdfRows.push({
        chapterHint: l.chapterHint,
        section: l.section,
        title: l.title,
        pdfs: docEntries.map(d => ({
          label: d.name,
          url: `https://drive.google.com/file/d/${extractDriveFileId(d.url) || d.id}/view`
        }))
      });
    } else if (entries.length) {
      // Unknown files inside video folder -> preview first entry if not obviously doc
      const e = entries[0];
      const fid = extractDriveFileId(e.url) || e.id;
      expandedLessons.push({
        ...l,
        driveFolderVideoId: null,
        driveVideoUrl: `https://drive.google.com/file/d/${fid}/preview`,
        videoUrl: `https://drive.google.com/file/d/${fid}/preview`
      });
    } else if (l.pdfUrl || l.solutionPdfUrl) {
      pdfRows.push({
        chapterHint: l.chapterHint,
        section: l.section,
        title: l.title,
        pdfs: [
          ...(l.pdfUrl ? [{ label: 'Tài liệu PDF', url: l.pdfUrl }] : []),
          ...(l.solutionPdfUrl ? [{ label: 'Đáp án / Viết tay PDF', url: l.solutionPdfUrl }] : [])
        ]
      });
    }
  }
  return expandedLessons;
}

async function crawlOneTeacher(t) {
  let allLessons = [];
  let allPdfRows = [];
  const subQueue = [];
  const seenSheetIds = new Set();

  // Case A: Course points to a Drive folder directly OR short Drive file shortcut (33 chars)
  let rootFolderId = t.folderId;
  let rootSheetId = t.sheetId && t.sheetId.length >= 40 ? t.sheetId : null;
  let shortcutTargetId = null;

  if (!rootSheetId && !rootFolderId && t.sheetId) {
    shortcutTargetId = await resolveDriveShortcutTarget(t.sheetId);
    const probeEntries = await fetchDriveFolderEntries(shortcutTargetId);
    if (probeEntries.length) {
      rootFolderId = shortcutTargetId;
    } else {
      rootSheetId = shortcutTargetId;
    }
  }

  let tabsCount = 0;
  let subCount = 0;
  let sheetTitle = t.rawName;
  let ok = false;

  if (rootFolderId) {
    const fRes = await crawlDriveFolderTree(rootFolderId, t.rawName);
    allLessons.push(...fRes.lessons);
    allPdfRows.push(...fRes.pdfRows);
    for (const es of fRes.extraSheetIds) {
      if (!seenSheetIds.has(es.id)) {
        seenSheetIds.add(es.id);
        subQueue.push(es);
      }
    }
    if (fRes.lessons.length || fRes.pdfRows.length || fRes.extraSheetIds.length) ok = true;
  }

  if (rootSheetId) {
    seenSheetIds.add(rootSheetId);
    const main = await fetchSpreadsheet(rootSheetId, 40);
    if (main.ok) {
      ok = true;
      sheetTitle = main.title || sheetTitle;
      tabsCount = main.tabs.length;
      for (const tab of main.tabs) {
        const res = classifyRows(tab.rows, { rootSheetId, tabName: tab.tabName });
        allLessons.push(...res.lessons);
        allPdfRows.push(...res.pdfRows);
        for (const s of res.subSheets) {
          if (!seenSheetIds.has(s.id)) { seenSheetIds.add(s.id); subQueue.push(s); }
        }
      }
    }
  }

  const subsToFetch = subQueue.slice(0, 60);
  const depth2Queue = [];
  for (let i = 0; i < subsToFetch.length; i += 6) {
    const batch = subsToFetch.slice(i, i + 6);
    const results = await Promise.all(batch.map(async sub => ({ sub, d: await fetchSpreadsheet(sub.id, 24) })));
    for (const { sub, d } of results) {
      if (!d.ok) continue;
      ok = true;
      subCount++;
      for (const tab of d.tabs) {
        const res = classifyRows(tab.rows, {
          rootSheetId: sub.id,
          tabName: d.tabs.length > 1 ? `${d.title || sub.label} — ${tab.tabName}` : (d.title || sub.title || tab.tabName)
        });
        allLessons.push(...res.lessons);
        allPdfRows.push(...res.pdfRows);
        for (const s2 of res.subSheets) {
          if (!seenSheetIds.has(s2.id) && depth2Queue.length < 40) {
            seenSheetIds.add(s2.id);
            depth2Queue.push(s2);
          }
        }
      }
    }
  }

  for (let i = 0; i < depth2Queue.length; i += 6) {
    const batch = depth2Queue.slice(i, i + 6);
    const results = await Promise.all(batch.map(async sub => ({ sub, d: await fetchSpreadsheet(sub.id, 18) })));
    for (const { sub, d } of results) {
      if (!d.ok) continue;
      subCount++;
      for (const tab of d.tabs) {
        const res = classifyRows(tab.rows, {
          rootSheetId: sub.id,
          tabName: d.tabs.length > 1 ? `${d.title || sub.label} — ${tab.tabName}` : (d.title || sub.title || tab.tabName)
        });
        allLessons.push(...res.lessons);
        allPdfRows.push(...res.pdfRows);
      }
    }
  }

  allLessons = await expandDriveFolderVideos(allLessons, allPdfRows);

  return {
    row: t.seqRow,
    subject: t.subject,
    rawName: t.rawName,
    sheetId: t.sheetId || t.folderId,
    ok,
    sheetTitle,
    tabsCount,
    subCount,
    lessons: allLessons,
    pdfRows: allPdfRows
  };
}

async function main() {
  console.log(`Fetching live Khóa 2K8 index from ${MASTER_SHEET_ID} (gid=${GID_2K8})...`);
  const html = await fetchText(`https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/htmlview/sheet?headers=true&gid=${GID_2K8}`, 20000, 2);
  if (!html) throw new Error('Failed to fetch Khóa 2K8 master tab');

  const teachers = parse2k8RowsFromHtml(html);
  console.log(`Found ${teachers.length} courses in live Khóa 2K8 tab!`);
  fs.writeFileSync(path.join(SCRATCH_OUT, 'sheet-2k8-live.json'), JSON.stringify(teachers, null, 2));

  const out = [];
  for (let i = 0; i < teachers.length; i += 4) {
    const batch = teachers.slice(i, i + 4);
    const res = await Promise.all(batch.map(crawlOneTeacher));
    for (const r of res) {
      const ytCnt = r.lessons.filter(l => l.videoId).length;
      const dvCnt = r.lessons.filter(l => l.driveVideoUrl).length;
      console.log(`[R${r.row}] ${r.subject} | ${(r.sheetTitle || r.rawName).slice(0, 42)} | ok:${r.ok} | L:${r.lessons.length} (YT:${ytCnt}, DV:${dvCnt}) | PR:${r.pdfRows.length}`);
      out.push(r);
    }
  }

  const dest = path.join(SCRATCH_OUT, '2k8-full-v2-raw.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  const totL = out.reduce((s, r) => s + r.lessons.length, 0);
  const totPR = out.reduce((s, r) => s + r.pdfRows.length, 0);
  const zeroVid = out.filter(r => r.lessons.length === 0).map(r => `R${r.row}:${r.rawName}`);
  console.log(`\nSAVED ${dest}! Courses=${out.length}, Lessons=${totL}, PdfRows=${totPR}`);
  console.log(`Zero-video courses (${zeroVid.length}):`, zeroVid);
}

if (require.main === module) {
  main().catch(err => { console.error(err); process.exit(1); });
}

module.exports = { fetchSpreadsheet, classifyRows, crawlDriveFolderTree, expandDriveFolderVideos, fetchDriveFolderEntries, fetchText, parseSheetHtmlRows, extractSheetId, extractDriveFileId, extractDriveFolderId, normMatchKey };
