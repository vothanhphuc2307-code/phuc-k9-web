const FEED_URL = 'https://khoahocthanhphuc2306.blogspot.com/feeds/posts/default?alt=atom&max-results=500';

function stripHtml(input = '') {
  return String(input)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeXml(value = '') {
  return String(value)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function firstTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXml(m[1]) : '';
}

function attr(tag, name) {
  const re = new RegExp(`${name}=["']([^"']+)["']`, 'i');
  const m = String(tag).match(re);
  return m ? decodeXml(m[1]) : '';
}

function classify(text) {
  const s = String(text || '').toLowerCase();
  let grade = '';
  if (/2k9|lớp\s*12|toán\s*12|vật\s*l[ií]\s*12|hóa\s*học\s*12|tiếng\s*anh\s*12/.test(s)) grade = '2K9';
  else if (/2k11|lớp\s*10|toán\s*10|vật\s*l[ií]\s*10|hóa\s*học\s*10|sinh\s*học\s*10|tiếng\s*anh\s*10/.test(s)) grade = '2K11';
  else if (/2k12|lớp\s*9|toán\s*9|vật\s*l[ií]\s*9|hóa\s*học\s*9|tiếng\s*anh\s*9/.test(s)) grade = '2K12';

  let subject = '';
  if (/toán/.test(s)) subject = `Toán ${grade === '2K9' ? '12' : grade === '2K11' ? '10' : grade === '2K12' ? '9' : ''}`.trim();
  else if (/vật\s*l[ií]|vật lý|vật li/.test(s)) subject = `Vật lí ${grade === '2K9' ? '12' : grade === '2K11' ? '10' : grade === '2K12' ? '9' : ''}`.trim();
  else if (/hóa\s*học|hoá\s*học/.test(s)) subject = `Hóa học ${grade === '2K9' ? '12' : grade === '2K11' ? '10' : grade === '2K12' ? '9' : ''}`.trim();
  else if (/sinh\s*học|sinh hoc/.test(s)) subject = `Sinh học ${grade === '2K11' ? '10' : grade === '2K12' ? '9' : grade === '2K9' ? '12' : ''}`.trim();
  else if (/tiếng\s*anh|tieng anh|english/.test(s)) subject = `Tiếng Anh ${grade === '2K9' ? '12' : grade === '2K11' ? '10' : grade === '2K12' ? '9' : ''}`.trim();
  return { grade: grade || 'Khác', subject: subject || 'Khác' };
}

function extractUrls(html = '') {
  const urls = [];
  const re = /<(?:a|iframe|embed|object)[^>]+(?:href|src|data)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) urls.push(decodeXml(m[1]));
  const textUrls = html.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  urls.push(...textUrls.map(decodeXml));
  return [...new Set(urls)];
}

function normalizePdfUrl(raw) {
  if (!raw) return '';
  let url = raw.replace(/&amp;/g, '&').trim();
  if (/\.pdf(?:[?#]|$)/i.test(url)) return url;
  const drive = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([A-Za-z0-9_-]+)/i);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  return '';
}

const MUSIC_SEARCH_CACHE = new Map();
const MUSIC_CACHE_TTL_MS = 10 * 60 * 1000;

function extractYtInitialData(html) {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  for (const marker of markers) {
    const start = html.indexOf(marker);
    if (start === -1) continue;
    const from = start + marker.length;
    const end = html.indexOf(';</script>', from);
    if (end === -1) continue;
    try {
      return JSON.parse(html.slice(from, end));
    } catch (_) {}
  }
  return null;
}

function collectVideoRenderers(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out);
      if (out.length >= 24) break;
    }
    return out;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    out.push(node.videoRenderer);
    if (out.length >= 24) return out;
  }
  for (const key of Object.keys(node)) {
    collectVideoRenderers(node[key], out);
    if (out.length >= 24) break;
  }
  return out;
}

function ytText(runsObj) {
  if (!runsObj) return '';
  if (typeof runsObj.simpleText === 'string') return runsObj.simpleText;
  if (Array.isArray(runsObj.runs)) return runsObj.runs.map((r) => r.text || '').join('');
  return '';
}

async function checkYtEmbeddable(videoId) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`, {
      headers: { accept: 'application/json' },
    });
    return r.ok;
  } catch (_) {
    return false;
  }
}

async function searchYouTubeMusic(query) {
  const cleanQ = String(query || '').trim().slice(0, 80);
  if (!cleanQ) return [];
  const cacheKey = cleanQ.toLowerCase();
  const cached = MUSIC_SEARCH_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < MUSIC_CACHE_TTL_MS) {
    return cached.items;
  }

  let items = [];
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ + ' music')}&hl=vi&gl=VN`;
    const ytRes = await fetch(searchUrl, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'accept-language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    if (ytRes.ok) {
      const html = await ytRes.text();
      const data = extractYtInitialData(html);
      const renderers = collectVideoRenderers(data);
      const seen = new Set();
      const candidates = [];
      for (const vr of renderers) {
        const id = vr.videoId;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const title = ytText(vr.title);
        const artist = ytText(vr.ownerText || vr.longBylineText || vr.shortBylineText) || 'YouTube Music';
        const duration = ytText(vr.lengthText) || 'LIVE';
        if (!title) continue;
        candidates.push({
          id: `yt-${id}`,
          title,
          artist: artist.replace(/\s*-\s*Topic$/i, '').trim(),
          cat: 'search',
          type: 'yt',
          ytId: id,
          duration,
          thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          tag: 'YouTube',
        });
        if (candidates.length >= 16) break;
      }

      if (candidates.length) {
        const checks = await Promise.all(candidates.map((c) => checkYtEmbeddable(c.ytId)));
        items = candidates.filter((_, idx) => checks[idx]).slice(0, 12);
      }
    }
  } catch (_) {}

  if (!items.length) {
    try {
      const archUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(cleanQ)}+AND+mediatype:audio&fl[]=identifier,title,creator&rows=8&page=1&output=json`;
      const archRes = await fetch(archUrl, { headers: { accept: 'application/json' } });
      if (archRes.ok) {
        const json = await archRes.json();
        const docs = (json && json.response && json.response.docs) || [];
        const resolved = await Promise.all(
          docs.slice(0, 6).map(async (d) => {
            try {
              const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}/files`, {
                headers: { accept: 'application/json' },
              });
              if (!metaRes.ok) return null;
              const meta = await metaRes.json();
              const mp3 = (meta.result || []).find((f) => /\.mp3$/i.test(f.name || ''));
              if (!mp3) return null;
              return {
                id: `arch-${d.identifier}`,
                title: d.title || d.identifier,
                artist: Array.isArray(d.creator) ? d.creator[0] : (d.creator || 'Archive Audio'),
                cat: 'search',
                type: 'mp3',
                src: `https://archive.org/download/${encodeURIComponent(d.identifier)}/${encodeURIComponent(mp3.name)}`,
                duration: mp3.length || 'Audio',
                tag: 'Archive MP3',
              };
            } catch (_) {
              return null;
            }
          })
        );
        items = resolved.filter(Boolean);
      }
    } catch (_) {}
  }

  MUSIC_SEARCH_CACHE.set(cacheKey, { ts: Date.now(), items });
  if (MUSIC_SEARCH_CACHE.size > 80) {
    const oldestKey = MUSIC_SEARCH_CACHE.keys().next().value;
    if (oldestKey) MUSIC_SEARCH_CACHE.delete(oldestKey);
  }
  return items;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ ok: false, message: 'GET only' }));
  }
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const action = (req.query && req.query.action) || parsedUrl.searchParams.get('action') || '';
    if (action === 'music-search') {
      const q = (req.query && req.query.q) || parsedUrl.searchParams.get('q') || '';
      const items = await searchYouTubeMusic(q);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=300');
      return res.end(JSON.stringify({ ok: true, query: q, items }));
    }

    const response = await fetch(FEED_URL, { headers: { accept: 'application/atom+xml,text/xml;q=0.9,*/*;q=0.8' } });
    if (!response.ok) throw new Error(`Nguồn tài liệu trả HTTP ${response.status}`);
    const xml = await response.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
    const docs = [];
    const seen = new Set();

    for (const entry of entries) {
      const title = stripHtml(firstTag(entry, 'title'));
      const published = firstTag(entry, 'published') || firstTag(entry, 'updated');
      const content = firstTag(entry, 'content');
      const summary = firstTag(entry, 'summary');
      const links = [...entry.matchAll(/<link([^>]+?)\/>/gi)].map(m => m[1]).map(attrs => attr(attrs, 'href')).filter(Boolean);
      const postUrl = links.find(u => /blogspot\.com\//i.test(u) && !/feeds\//i.test(u)) || '';
      const labels = [...entry.matchAll(/<category([^>]+?)\/>/gi)].map(m => attr(m[1], 'term')).filter(Boolean);
      const allText = `${title} ${summary} ${content} ${labels.join(' ')}`;
      const cls = classify(allText);
      const candidates = extractUrls(content).concat(extractUrls(summary));
      for (const candidate of candidates) {
        const pdfUrl = normalizePdfUrl(candidate);
        if (!pdfUrl || seen.has(pdfUrl)) continue;
        seen.add(pdfUrl);
        docs.push({
          grade: cls.grade,
          subject: cls.subject,
          title: title || 'Tài liệu FlashStudy/Thanh Phúc',
          kind: /đáp án|lời giải/i.test(allText) ? 'Đáp án / lời giải' : /đề|kiểm tra|thi/i.test(allText) ? 'Đề / bài tập' : 'Tài liệu PDF',
          source: 'Kho tổng hợp Thanh Phúc',
          url: pdfUrl,
          postUrl,
          published: published || '',
          labels
        });
      }
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=900, s-maxage=900, stale-while-revalidate=3600');
    return res.end(JSON.stringify({ ok: true, source: FEED_URL, count: docs.length, docs }));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, message: err.message }));
  }
};
