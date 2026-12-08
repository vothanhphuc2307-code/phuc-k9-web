/* ============================================================================
 * HỌC CÙNG PHÚC K9 — FULL 11-SUBJECT GDPT 2018 EXAM BANK ENGINE (220+ EXAMS)
 * Shared UMD module: works identically in Node.js (/api/exams) & Browser UI.
 * Every exam is 100% deterministic, passes validateExamStructure(), uses 3-part
 * GDPT 2018 scoring (MCQ + Progressive True/False + Short Answer), isolates
 * chapter/topic exams strictly by chapter, and provides step-by-step solutions.
 * ============================================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.PK9_EXAM_BANK = api;
    try {
      const existing = Array.isArray(window.PK9_SEED_EXAMS) ? window.PK9_SEED_EXAMS : [];
      const seen = new Set(existing.map(x => x && x.id));
      const extras = api.getCatalogSummaries().filter(x => !seen.has(x.id));
      window.PK9_SEED_EXAMS = existing.concat(extras);
    } catch {}
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // --------------------------------------------------------------------------
  // DETERMINISTIC SEEDED PRNG & HELPERS
  // --------------------------------------------------------------------------
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || 'pk9');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRng(seedStr) {
    let a = hashSeed(seedStr) || 1337;
    return function rng() {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, min, max) {
    return Math.floor(rng() * (max - min + 1)) + min;
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function shuffle(rng, arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function roundN(val, digits = 2) {
    const f = Math.pow(10, digits);
    return Math.round((Number(val) + Number.EPSILON) * f) / f;
  }

  function fmtNum(val, digits = 2) {
    const r = roundN(val, digits);
    return Object.is(r, -0) ? '0' : String(r);
  }

  function buildShortAccepted(val, digits = 2) {
    const r = roundN(val, digits);
    const s = fmtNum(r, digits);
    const set = new Set([s]);
    if (s.includes('.')) set.add(s.replace('.', ','));
    if (Number.isInteger(r)) set.add(String(r));
    return Array.from(set);
  }

  function makeMcqFromValues(rng, id, num, topic, text, correctStr, distractors, explanation, chapter) {
    const cleanCorrect = String(correctStr).trim();
    const pool = [cleanCorrect];
    const seen = new Set([cleanCorrect]);
    for (const d of distractors) {
      const ds = String(d).trim();
      if (ds && !seen.has(ds)) {
        seen.add(ds);
        pool.push(ds);
      }
      if (pool.length === 4) break;
    }
    let fallbackIdx = 1;
    while (pool.length < 4) {
      const cand = `${cleanCorrect} (${fallbackIdx++})`;
      if (!seen.has(cand)) {
        seen.add(cand);
        pool.push(cand);
      }
    }
    const opts = shuffle(rng, pool);
    const ansIdx = opts.indexOf(cleanCorrect);
    const letter = String.fromCharCode(65 + Math.max(0, ansIdx));
    return {
      id,
      section: 'I',
      type: 'mcq',
      number: num,
      chapter: chapter || '',
      topic,
      text,
      options: opts,
      answer: letter,
      explanation,
      reviewRequired: false
    };
  }

  function makeTfQ(id, num, topic, text, statements, explanation, chapter) {
    return {
      id,
      section: 'II',
      type: 'truefalse',
      number: num,
      chapter: chapter || '',
      topic,
      text,
      statements,
      explanation,
      reviewRequired: false
    };
  }

  function makeShortQ(id, num, topic, text, ans, accepted, explanation, chapter) {
    const ansStr = String(ans);
    const acc = Array.isArray(accepted) && accepted.length ? accepted.map(String) : [ansStr];
    if (!acc.includes(ansStr)) acc.unshift(ansStr);
    if (ansStr.includes('.') && !acc.includes(ansStr.replace('.', ','))) acc.push(ansStr.replace('.', ','));
    return {
      id,
      section: 'III',
      type: 'short',
      number: num,
      chapter: chapter || '',
      topic,
      text,
      answer: ansStr,
      acceptedAnswers: acc,
      explanation,
      reviewRequired: false
    };
  }

  function makeCuratedMcq(rng, id, num, item) {
    const correctText = item.o[item.a];
    const distractors = item.o.filter((_, idx) => idx !== item.a);
    return makeMcqFromValues(rng, id, num, item.tp, item.q, correctText, distractors, item.e, item.ch);
  }

  function makeCuratedTf(id, num, item) {
    return makeTfQ(
      id, num, item.tp, item.q,
      item.s.map(st => ({ text: st[0], answer: Boolean(st[1]) })),
      item.e, item.ch
    );
  }

  function makeCuratedShort(id, num, item) {
    return makeShortQ(id, num, item.tp, item.q, item.a, item.acc, item.e, item.ch);
  }

  function g(ch, fn) {
    return {
      ch,
      fn: (rng, id, n) => {
        const q = fn(rng, id, n, ch);
        if (q && !q.chapter) q.chapter = ch;
        return q;
      }
    };
  }

  function filterByChapters(list, focusSet) {
    if (!focusSet) return list;
    return list.filter(x => focusSet.has(x.ch));
  }

  function pickUniqueFromGenerators(rng, gens, count, idPrefix, startNum, seenTexts, chapterOverride) {
    const out = [];
    if (!gens.length || count <= 0) return out;
    const pool = shuffle(rng, gens);
    const maxAttempts = Math.max(count * 10, pool.length * 6);
    let idx = 0;
    for (let attempt = 0; attempt < maxAttempts && out.length < count; attempt++) {
      const gen = pool[idx % pool.length];
      idx++;
      const q = gen.fn(rng, `${idPrefix}-q${out.length + 1}`, startNum + out.length);
      const normKey = String(q.text || '').trim().toLowerCase();
      if (seenTexts.has(normKey)) continue;
      seenTexts.add(normKey);
      if (chapterOverride) q.chapter = chapterOverride;
      out.push(q);
    }
    return out;
  }

  function pickUniqueCurated(rng, items, count, maker, idPrefix, startNum, seenTexts, chapterOverride) {
    const out = [];
    if (!items.length || count <= 0) return out;
    const shuffled = shuffle(rng, items);
    for (const item of shuffled) {
      if (out.length >= count) break;
      const normKey = String(item.q || '').trim().toLowerCase();
      if (seenTexts.has(normKey)) continue;
      seenTexts.add(normKey);
      const q = maker(`${idPrefix}-c${out.length + 1}`, startNum + out.length, item);
      if (chapterOverride) q.chapter = chapterOverride;
      out.push(q);
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // MATH PARAMETRIC GENERATORS (7 CHAPTERS — STRICT CHAPTER TAGGING)
  // --------------------------------------------------------------------------
  const MATH_MCQ_GEN = [
    // hamso
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 1, 6), b = randInt(rng, 1, 7), d = randInt(rng, 1, 4);
      return makeMcqFromValues(
        rng, id, n, 'Khảo sát hàm số',
        `Tiệm cận ngang của đồ thị hàm số $y=\\frac{${a * d}x+${b}}{${d}x-${a + 1}}$ là đường thẳng`,
        `$y=${a}$`, [`$y=${b}$`, `$x=${a + 1}$`, `$y=${a + 1}$`],
        `Ta có $\\lim_{x\\to\\pm\\infty}\\frac{${a * d}x+${b}}{${d}x-${a + 1}}=\\frac{${a * d}}{${d}}=${a}$, nên tiệm cận ngang là $y=${a}$.`, 'hamso'
      );
    }),
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 1, 4), c = randInt(rng, -5, 7), x2 = 2 * a;
      const y2 = Math.pow(x2, 3) - 3 * a * Math.pow(x2, 2) + c;
      return makeMcqFromValues(
        rng, id, n, 'Khảo sát hàm số',
        `Giá trị cực tiểu của hàm số $y=x^3-${3 * a}x^2${c >= 0 ? `+${c}` : c}$ là`,
        `$y_{\\text{CT}}=${y2}$`, [`$y_{\\text{CT}}=${c}$`, `$y_{\\text{CT}}=${x2}$`, `$y_{\\text{CT}}=${y2 + 4}$`],
        `$y'=3x^2-${6 * a}x=0 \\Leftrightarrow x=0$ hoặc $x=${x2}$. Vì $a=1>0$ nên hàm đạt cực tiểu tại $x=${x2}$, $y_{\\text{CT}}=${y2}$.`, 'hamso'
      );
    }),
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 1, 4), c = randInt(rng, 1, 9), x2 = 2 * a;
      const yMax = Math.pow(x2, 3) * (-1) + 3 * a * Math.pow(x2, 2) + c;
      return makeMcqFromValues(
        rng, id, n, 'Khảo sát hàm số',
        `Điểm cực đại của đồ thị hàm số $y=-x^3+${3 * a}x^2+${c}$ có tọa độ là`,
        `$(${x2};${yMax})$`, [`$(0;${c})$`, `$(${a};${yMax - 1})$`, `$(${x2};${c})$`],
        `$y'=-3x^2+${6 * a}x=0 \\Leftrightarrow x=0$ hoặc $x=${x2}$. Vì hệ số bậc 3 âm ($-1<0$) nên hàm đạt cực đại tại $x=${x2}$, tung độ $y=${yMax}$.`, 'hamso'
      );
    }),
    g('hamso', (rng, id, n) => {
      const m = randInt(rng, 2, 9), b = randInt(rng, 2, 6);
      return makeMcqFromValues(
        rng, id, n, 'GTLN - GTNN hàm số',
        `Giá trị lớn nhất của hàm số $y=\\frac{x+${m}}{x+1}$ trên đoạn $[0;${b}]$ bằng`,
        `${m}`, [`${fmtNum((b + m) / (b + 1), 2)}`, `${m + 1}`, `${m - 1}`],
        `Trên $[0;${b}]$, $y'=\\frac{1-${m}}{(x+1)^2}<0$ nên hàm nghịch biến. Do đó $\\max_{[0;${b}]} y = y(0) = ${m}$.`, 'hamso'
      );
    }),
    // mulog
    g('mulog', (rng, id, n) => {
      const base = pick(rng, [2, 3, 5]), p = randInt(rng, 2, 4), b = randInt(rng, 1, 7);
      const ans = p - b, rhs = Math.pow(base, p);
      return makeMcqFromValues(
        rng, id, n, 'Mũ & Logarit',
        `Nghiệm của phương trình $${base}^{x+${b}}=${rhs}$ là`,
        `$x=${ans}$`, [`$x=${p + b}$`, `$x=${ans + 1}$`, `$x=${-ans === ans ? ans - 2 : -ans}$`],
        `Ta có $${rhs}=${base}^{${p}}$, suy ra $x+${b}=${p} \\Rightarrow x=${ans}$.`, 'mulog'
      );
    }),
    g('mulog', (rng, id, n) => {
      const base = pick(rng, [2, 3, 4]), k = randInt(rng, 2, 3), c = randInt(rng, 1, 6);
      const ans = Math.pow(base, k) + c;
      return makeMcqFromValues(
        rng, id, n, 'Mũ & Logarit',
        `Nghiệm của phương trình $\\log_{${base}}(x-${c})=${k}$ là`,
        `$x=${ans}$`, [`$x=${Math.pow(base, k) - c}$`, `$x=${base * k + c}$`, `$x=${ans + 2}$`],
        `Điều kiện $x>${c}$. Phương trình cho $x-${c}=${base}^{${k}}=${Math.pow(base, k)} \\Rightarrow x=${ans}$.`, 'mulog'
      );
    }),
    g('mulog', (rng, id, n) => {
      const base = pick(rng, [2, 3, 5]), m = randInt(rng, 2, 6), k = randInt(rng, 1, 5);
      const val = m + k;
      return makeMcqFromValues(
        rng, id, n, 'Mũ & Logarit',
        `Với $a>0, a\\ne 1$, giá trị của biểu thức $P=\\log_a(a^{${m}})+\\log_a(a^{${k}})$ bằng`,
        `${val}`, [`${m * k}`, `${Math.abs(m - k) || val + 1}`, `${val + 2}`],
        `Áp dụng $\\log_a(a^\\alpha)=\\alpha$, ta được $P=${m}+${k}=${val}$.`, 'mulog'
      );
    }),
    g('mulog', (rng, id, n) => {
      const k = randInt(rng, 1, 9);
      return makeMcqFromValues(
        rng, id, n, 'Mũ & Logarit',
        `Tập xác định của hàm số $y=\\log_2(x-${k})$ là`,
        `$(${k};+\\infty)$`, [`$[ ${k};+\\infty)$`, `$(-\\infty;${k})$`, `$\\mathbb{R}\\setminus\\{${k}\\}$`],
        `Hàm logarit xác định khi biểu thức bên trong dương: $x-${k}>0 \\Leftrightarrow x>${k}$.`, 'mulog'
      );
    }),
    // tichphan
    g('tichphan', (rng, id, n) => {
      const p = randInt(rng, 1, 4), q = randInt(rng, 1, 5), b = randInt(rng, 1, 4);
      const val = p * Math.pow(b, 3) + q * Math.pow(b, 2);
      return makeMcqFromValues(
        rng, id, n, 'Nguyên hàm - Tích phân',
        `Giá trị của tích phân $I=\\int_0^{${b}}(${3 * p}x^2+${2 * q}x)\\,dx$ bằng`,
        `${val}`, [`${val + p}`, `${Math.max(1, val - q)}`, `${val * 2}`],
        `Nguyên hàm là $F(x)=${p}x^3+${q}x^2$, suy ra $I=F(${b})-F(0)=${val}$.`, 'tichphan'
      );
    }),
    g('tichphan', (rng, id, n) => {
      const i1 = randInt(rng, 2, 8), i2 = randInt(rng, 1, 6), a = randInt(rng, 2, 4);
      const ans = a * i1 + i2;
      return makeMcqFromValues(
        rng, id, n, 'Nguyên hàm - Tích phân',
        `Biết $\\int_0^2 f(x)\\,dx=${i1}$ và $\\int_0^2 g(x)\\,dx=${i2}$. Giá trị của $\\int_0^2 [${a}f(x)+g(x)]\\,dx$ là`,
        `${ans}`, [`${i1 + i2}`, `${a * i1 - i2}`, `${ans + a}`],
        `Theo tính chất tuyến tính: $\\int_0^2[${a}f(x)+g(x)]dx=${a}\\cdot${i1}+${i2}=${ans}$.`, 'tichphan'
      );
    }),
    g('tichphan', (rng, id, n) => {
      const k = randInt(rng, 2, 5), d = randInt(rng, 1, 7), val = 1 + k + d;
      return makeMcqFromValues(
        rng, id, n, 'Nguyên hàm - Tích phân',
        `Gọi $F(x)$ là một nguyên hàm của $f(x)=3x^2+${k}$ thỏa mãn $F(0)=${d}$. Giá trị $F(1)$ bằng`,
        `${val}`, [`${val - d}`, `${3 + k + d}`, `${val + 2}`],
        `Ta có $F(x)=x^3+${k}x+C$. Từ $F(0)=${d} \\Rightarrow C=${d}$, vậy $F(1)=1+${k}+${d}=${val}$.`, 'tichphan'
      );
    }),
    g('tichphan', (rng, id, n) => {
      const k = pick(rng, [2, 4, 6]), b = randInt(rng, 2, 4);
      const coef = (k * b * b) / 2;
      return makeMcqFromValues(
        rng, id, n, 'Ứng dụng Tích phân',
        `Quay hình phẳng giới hạn bởi $y=\\sqrt{${k}x}$, $y=0$, $x=0$, $x=${b}$ quanh trục $Ox$ tạo thành khối tròn xoay có thể tích bằng`,
        `$${coef}\\pi$`, [`$${coef * 2}\\pi$`, `$${coef}`, `$${coef + b}\\pi$`],
        `Thể tích $V=\\pi\\int_0^{${b}}(\\sqrt{${k}x})^2\\,dx=\\pi\\left.${k / 2}x^2\\right|_0^{${b}}=${coef}\\pi$.`, 'tichphan'
      );
    }),
    // oxyz
    g('oxyz', (rng, id, n) => {
      const a = randInt(rng, -4, 5), b = randInt(rng, -5, 4), c = randInt(rng, -4, 5), r = randInt(rng, 2, 8);
      const sx = a >= 0 ? `x-${a}` : `x+${-a}`, sy = b >= 0 ? `y-${b}` : `y+${-b}`, sz = c >= 0 ? `z-${c}` : `z+${-c}`;
      return makeMcqFromValues(
        rng, id, n, 'Hình học Oxyz',
        `Trong không gian $Oxyz$, mặt cầu $(S):(${sx})^2+(${sy})^2+(${sz})^2=${r * r}$ có tâm $I$ và bán kính $R$ là`,
        `$I(${a};${b};${c}),\\, R=${r}$`,
        [`$I(${-a};${-b};${-c}),\\, R=${r}$`, `$I(${a};${b};${c}),\\, R=${r * r}$`, `$I(${a};${-b};${c}),\\, R=${r}$`],
        `Phương trình $(x-x_0)^2+(y-y_0)^2+(z-z_0)^2=R^2$ cho tâm $I(${a};${b};${c})$ và $R=${r}$.`, 'oxyz'
      );
    }),
    g('oxyz', (rng, id, n) => {
      const [A, B, C, norm] = pick(rng, [[1, 2, 2, 3], [2, 3, 6, 7], [1, 4, 8, 9], [2, 1, 2, 3]]);
      const x0 = randInt(rng, 1, 4), y0 = randInt(rng, -2, 3), z0 = randInt(rng, 0, 3), k = randInt(rng, 1, 6);
      const D = -(A * x0 + B * y0 + C * z0) + k * norm;
      const dSign = D >= 0 ? `+${D}` : `${D}`;
      return makeMcqFromValues(
        rng, id, n, 'Hình học Oxyz',
        `Trong không gian $Oxyz$, khoảng cách từ điểm $M(${x0};${y0};${z0})$ đến mặt phẳng $(P):${A}x+${B}y+${C}z${dSign}=0$ bằng`,
        `${k}`, [`${k * norm}`, `${k + 1}`, `${Math.max(1, k - 1) === k ? k + 2 : Math.max(1, k - 1)}`],
        `$d(M,(P))=\\frac{|${A}(${x0})+${B}(${y0})+${C}(${z0})${dSign}|}{\\sqrt{${A}^2+${B}^2+${C}^2}}=\\frac{${k * norm}}{${norm}}=${k}$.`, 'oxyz'
      );
    }),
    g('oxyz', (rng, id, n) => {
      const xA = randInt(rng, -3, 4), yA = randInt(rng, -3, 4), zA = randInt(rng, -2, 4);
      const dx = randInt(rng, 1, 4), dy = randInt(rng, -3, 3), dz = randInt(rng, -2, 3);
      const xB = xA + 2 * dx, yB = yA + 2 * dy, zB = zA + 2 * dz;
      const mx = xA + dx, my = yA + dy, mz = zA + dz;
      return makeMcqFromValues(
        rng, id, n, 'Hình học Oxyz',
        `Trong không gian $Oxyz$, cho $A(${xA};${yA};${zA})$ và $B(${xB};${yB};${zB})$. Trung điểm $M$ của $AB$ có tọa độ`,
        `$M(${mx};${my};${mz})$`,
        [`$M(${2 * dx};${2 * dy};${2 * dz})$`, `$M(${mx + 1};${my};${mz})$`, `$M(${xA + xB};${yA + yB};${zA + zB})$`],
        `Trung điểm $M=\\left(\\frac{${xA}+${xB}}{2};\\frac{${yA}+${yB}}{2};\\frac{${zA}+${zB}}{2}\\right)=(${mx};${my};${mz})$.`, 'oxyz'
      );
    }),
    g('oxyz', (rng, id, n) => {
      const a = randInt(rng, 2, 6), b = randInt(rng, 1, 5), c = randInt(rng, 1, 4);
      const dot = a * b + (-b) * c + c * a;
      return makeMcqFromValues(
        rng, id, n, 'Vectơ trong Oxyz',
        `Trong không gian $Oxyz$, tích vô hướng của $\\vec{u}=(${a};${-b};${c})$ và $\\vec{v}=(${b};${c};${a})$ bằng`,
        `${dot}`, [`${dot + 2 * b * c}`, `${dot - a}`, `${a + b + c}`],
        `$\\vec{u}\\cdot\\vec{v}=${a}\\cdot${b}+(${-b})\\cdot${c}+${c}\\cdot${a}=${dot}$.`, 'oxyz'
      );
    }),
    // xacsuat
    g('xacsuat', (rng, id, n) => {
      const pA = pick(rng, [0.4, 0.5, 0.6, 0.8]), pB = pick(rng, [0.5, 0.4, 0.25]);
      const pAB = roundN(pA * pB, 2), ans = fmtNum(pAB / pB, 2);
      return makeMcqFromValues(
        rng, id, n, 'Xác suất có điều kiện',
        `Cho hai biến cố $A, B$ có $P(B)=${pB}$ và $P(A\\cap B)=${pAB}$. Xác suất có điều kiện $P(A|B)$ bằng`,
        `${ans}`, [`${fmtNum(pAB, 2)}`, `${fmtNum(roundN(1 - Number(ans), 2), 2)}`, `${fmtNum(roundN(Number(ans) / 2, 2), 2)}`],
        `$P(A|B)=\\frac{P(A\\cap B)}{P(B)}=\\frac{${pAB}}{${pB}}=${ans}$.`, 'xacsuat'
      );
    }),
    g('xacsuat', (rng, id, n) => {
      const pB = pick(rng, [0.3, 0.5, 0.6]), pAgB = pick(rng, [0.4, 0.6, 0.8]);
      const pAB = roundN(pB * pAgB, 2);
      return makeMcqFromValues(
        rng, id, n, 'Công thức nhân xác suất',
        `Cho $P(B)=${pB}$ và $P(A|B)=${pAgB}$. Xác suất của biến cố giao $P(A\\cap B)$ bằng`,
        `${fmtNum(pAB, 2)}`, [`${fmtNum(roundN(pB + pAgB, 2), 2)}`, `${fmtNum(roundN(pAgB - pB, 2), 2)}`, `${fmtNum(roundN(1 - pAB, 2), 2)}`],
        `Theo công thức nhân xác suất: $P(A\\cap B)=P(B)\\cdot P(A|B)=${pB}\\cdot${pAgB}=${fmtNum(pAB, 2)}$.`, 'xacsuat'
      );
    }),
    g('xacsuat', (rng, id, n) => {
      const p1 = pick(rng, [0.4, 0.5, 0.6]), p2 = roundN(1 - p1, 2);
      const a1 = pick(rng, [0.8, 0.9]), a2 = pick(rng, [0.5, 0.6]);
      const pTot = roundN(p1 * a1 + p2 * a2, 2);
      return makeMcqFromValues(
        rng, id, n, 'Xác suất toàn phần',
        `Hai máy I và II lần lượt đóng góp $${Math.round(p1 * 100)}\\%$ và $${Math.round(p2 * 100)}\\%$ sản lượng. Tỉ lệ sản phẩm đạt chuẩn của máy I là $${a1}$, máy II là $${a2}$. Xác suất lấy ngẫu nhiên 1 sản phẩm đạt chuẩn bằng`,
        `${fmtNum(pTot, 2)}`, [`${fmtNum(roundN((a1 + a2) / 2, 2), 2)}`, `${fmtNum(roundN(1 - pTot, 2), 2)}`, `${fmtNum(roundN(p1 * a1, 2), 2)}`],
        `Theo công thức xác suất toàn phần: $P=${p1}\\cdot${a1}+${p2}\\cdot${a2}=${fmtNum(pTot, 2)}$.`, 'xacsuat'
      );
    }),
    g('xacsuat', (rng, id, n) => {
      const p = pick(rng, [0.3, 0.4, 0.7]), q = roundN(1 - p, 2), both = roundN(p * q, 2);
      return makeMcqFromValues(
        rng, id, n, 'Biến cố độc lập',
        `Hai xạ thủ bắn độc lập vào bia. Xác suất bắn trúng của xạ thủ A là $${p}$, của xạ thủ B là $${q}$. Xác suất cả hai cùng bắn trúng là`,
        `${fmtNum(both, 2)}`, [`${fmtNum(roundN(p + q, 2), 2)}`, `${fmtNum(roundN(1 - both, 2), 2)}`, `${fmtNum(roundN(p * p, 2), 2)}`],
        `Vì hai biến cố độc lập: $P(A\\cap B)=P(A)\\cdot P(B)=${p}\\cdot${q}=${fmtNum(both, 2)}$.`, 'xacsuat'
      );
    }),
    // thongke
    g('thongke', (rng, id, n) => {
      const x1 = randInt(rng, 10, 20), w = pick(rng, [5, 10]), k = randInt(rng, 4, 7), xMax = x1 + k * w, range = xMax - x1;
      return makeMcqFromValues(
        rng, id, n, 'Thống kê ghép nhóm',
        `Mẫu số liệu ghép nhóm có nhóm đầu $[${x1};${x1 + w})$ và nhóm cuối $[${xMax - w};${xMax})$ (tần số khác 0). Khoảng biến thiên $R$ bằng`,
        `${range}`, [`${range - w}`, `${range + w}`, `${Math.round(range / 2)}`],
        `Khoảng biến thiên $R = x_{\\max} - x_{\\min} = ${xMax} - ${x1} = ${range}$.`, 'thongke'
      );
    }),
    g('thongke', (rng, id, n) => {
      const a = randInt(rng, 10, 30), w = pick(rng, [4, 6, 8, 10]), mid = a + w / 2;
      return makeMcqFromValues(
        rng, id, n, 'Thống kê ghép nhóm',
        `Trong bảng mẫu số liệu ghép nhóm, giá trị đại diện của nhóm $[${a};${a + w})$ bằng`,
        `${mid}`, [`${a + w}`, `${w}`, `${a + 1}`],
        `Giá trị đại diện của nhóm $[a;b)$ là trung bình cộng hai đầu mút: $\\frac{${a}+${a + w}}{2}=${mid}$.`, 'thongke'
      );
    }),
    g('thongke', (rng, id, n) => {
      const n1 = randInt(rng, 3, 6), n2 = randInt(rng, 12, 18), n3 = randInt(rng, 5, 9), n4 = randInt(rng, 2, 4);
      const tot = n1 + n2 + n3 + n4;
      return makeMcqFromValues(
        rng, id, n, 'Thống kê ghép nhóm',
        `Bảng chiều cao học sinh gồm 4 nhóm với tần số lần lượt là $[155;160): ${n1}$, $[160;165): ${n2}$, $[165;170): ${n3}$, $[170;175): ${n4}$ (cỡ mẫu ${tot}). Nhóm chứa mốt là`,
        `$[160;165)$`, [`$[155;160)$`, `$[165;170)$`, `$[170;175)$`],
        `Nhóm chứa mốt là nhóm có tần số lớn nhất. Vì ${n2} lớn nhất nên nhóm chứa mốt là $[160;165)$.`, 'thongke'
      );
    }),
    g('thongke', (rng, id, n) => {
      const f1 = randInt(rng, 2, 6), f2 = 10 - f1;
      const mean = roundN((5 * f1 + 15 * f2) / 10, 1);
      return makeMcqFromValues(
        rng, id, n, 'Số trung bình mẫu ghép nhóm',
        `Mẫu ghép nhóm gồm $[0;10)$ (tần số ${f1}) và $[10;20)$ (tần số ${f2}). Số trung bình $\\bar{x}$ bằng`,
        `${fmtNum(mean, 1)}`, [`${fmtNum(mean + 2, 1)}`, `10`, `${fmtNum(Math.max(1, mean - 2), 1)}`],
        `Giá trị đại diện lần lượt là 5 và 15. $\\bar{x}=\\frac{5\\cdot${f1}+15\\cdot${f2}}{10}=${fmtNum(mean, 1)}$.`, 'thongke'
      );
    }),
    // capso_hkg
    g('capso_hkg', (rng, id, n) => {
      const u1 = randInt(rng, 2, 8), d = randInt(rng, 2, 6), k = randInt(rng, 5, 11), uk = u1 + (k - 1) * d;
      return makeMcqFromValues(
        rng, id, n, 'Cấp số cộng',
        `Cho cấp số cộng $(u_n)$ có $u_1=${u1}$ và công sai $d=${d}$. Số hạng $u_{${k}}$ bằng`,
        `${uk}`, [`${uk + d}`, `${uk - d}`, `${u1 + k * d + 1}`],
        `$u_{${k}}=u_1+(${k - 1})d=${u1}+${k - 1}\\cdot${d}=${uk}$.`, 'capso_hkg'
      );
    }),
    g('capso_hkg', (rng, id, n) => {
      const u1 = randInt(rng, 2, 5), q = pick(rng, [2, 3]), k = randInt(rng, 3, 5), uk = u1 * Math.pow(q, k - 1);
      return makeMcqFromValues(
        rng, id, n, 'Cấp số nhân',
        `Cho cấp số nhân $(u_n)$ có $u_1=${u1}$ và công bội $q=${q}$. Số hạng $u_{${k}}$ bằng`,
        `${uk}`, [`${u1 * Math.pow(q, k)}`, `${u1 + (k - 1) * q}`, `${uk + q}`],
        `$u_{${k}}=u_1\\cdot q^{${k - 1}}=${u1}\\cdot ${q}^{${k - 1}}=${uk}$.`, 'capso_hkg'
      );
    }),
    g('capso_hkg', (rng, id, n) => {
      const B = randInt(rng, 3, 12) * 3, h = randInt(rng, 4, 10), V = (B * h) / 3;
      return makeMcqFromValues(
        rng, id, n, 'Thể tích khối đa diện',
        `Khối chóp có diện tích đáy $B=${B}$ và chiều cao $h=${h}$ có thể tích bằng`,
        `${V}`, [`${B * h}`, `${Math.round(V / 2)}`, `${V + h}`],
        `$V=\\frac{1}{3}B\\cdot h=\\frac{1}{3}\\cdot${B}\\cdot${h}=${V}$.`, 'capso_hkg'
      );
    }),
    g('capso_hkg', (rng, id, n) => {
      const r = randInt(rng, 2, 6), h = randInt(rng, 3, 9), coef = r * r * h;
      return makeMcqFromValues(
        rng, id, n, 'Khối tròn xoay',
        `Thể tích khối trụ có bán kính đáy $r=${r}$ và chiều cao $h=${h}$ là`,
        `$${coef}\\pi$`, [`$${Math.round(coef / 3)}\\pi$`, `$${2 * r * h}\\pi$`, `$${coef + r}\\pi$`],
        `$V=\\pi r^2 h=${r * r * h}\\pi$.`, 'capso_hkg'
      );
    })
  ];

  const MATH_TF_GEN = [
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 1, 3), c = randInt(rng, 1, 6), xct = 2 * a;
      const yct = Math.pow(xct, 3) - 3 * a * Math.pow(xct, 2) + c;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Khảo sát hàm số', `Cho hàm số $f(x)=x^3-${3 * a}x^2+${c}$. Xét tính đúng sai:`, [
        { text: `Đạo hàm là $f'(x)=3x^2-${s1 ? 6 * a : 3 * a}x$.`, answer: s1 },
        { text: `Hàm số đồng biến trên $(${s2 ? xct : 0};${s2 ? '+\\infty' : xct})$.`, answer: s2 },
        { text: `Giá trị cực đại bằng $${s3 ? c : yct}$.`, answer: s3 },
        { text: `Giá trị nhỏ nhất trên $[0;${xct + 1}]$ bằng $${s4 ? yct : c}$.`, answer: s4 }
      ], `$f'(x)=3x^2-${6 * a}x=0 \\Leftrightarrow x=0$ (CĐ=${c}) hoặc $x=${xct}$ (CT=${yct}).`, 'hamso');
    }),
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 2, 5), c = randInt(rng, 1, 4), b = randInt(rng, 1, 3);
      const numVal = a * (c + 1) + b;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Hàm phân thức', `Cho hàm số $y=\\frac{${a}x+${b}}{x-${c}}$. Xét các mệnh đề:`, [
        { text: `Tiệm cận đứng là đường thẳng $x=${s1 ? c : a}$.`, answer: s1 },
        { text: `Tiệm cận ngang là đường thẳng $y=${s2 ? a : c}$.`, answer: s2 },
        { text: `Hàm số ${s3 ? 'nghịch biến' : 'đồng biến'} trên từng khoảng xác định.`, answer: s3 },
        { text: `Giá trị $y(${c + 1})=${s4 ? numVal : numVal + 1}$.`, answer: s4 }
      ], `TCĐ $x=${c}$, TCN $y=${a}$, $y'=\\frac{-${a * c + b}}{(x-${c})^2}<0$ nên nghịch biến trên từng khoảng xác định, $y(${c + 1})=${numVal}$.`, 'hamso');
    }),
    g('mulog', (rng, id, n) => {
      const b = pick(rng, [2, 3]), k = randInt(rng, 2, 3), c = randInt(rng, 1, 4), xAns = Math.pow(b, k) + c;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Hàm số Mũ - Logarit', `Xét hàm số $g(x)=\\log_{${b}}(x-${c})$ trên khoảng $(${c};+\\infty)$.`, [
        { text: `Hàm số ${s1 ? 'đồng biến' : 'nghịch biến'} trên khoảng $(${c};+\\infty)$.`, answer: s1 },
        { text: `Đồ thị đi qua điểm $(${s2 ? c + 1 : c};0)$.`, answer: s2 },
        { text: `Nghiệm của phương trình $g(x)=${k}$ là $x=${s3 ? xAns : xAns - c}$.`, answer: s3 },
        { text: `Giá trị $g(${b + c})=${s4 ? 1 : 0}$.`, answer: s4 }
      ], `Cơ số $${b}>1$ nên đồng biến; $\\log_{${b}}(1)=0$ tại $x=${c + 1}$; $g(x)=${k} \\Leftrightarrow x=${xAns}$; $g(${b + c})=\\log_{${b}}(${b})=1$.`, 'mulog');
    }),
    g('mulog', (rng, id, n) => {
      const a = pick(rng, [2, 3, 5]), m = randInt(rng, 2, 3);
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Phương trình & Hàm mũ', `Xét hàm số mũ $f(x)=${a}^x$ với $x\\in\\mathbb{R}$.`, [
        { text: `Tập giá trị của hàm số là $${s1 ? '(0;+\\infty)' : '\\mathbb{R}'}$.`, answer: s1 },
        { text: `Đạo hàm của $f(x)$ là $${s2 ? `${a}^x\\ln ${a}` : `x\\cdot ${a}^{x-1}`}$.`, answer: s2 },
        { text: `Phương trình $f(x)=${Math.pow(a, m)}$ có nghiệm $x=${s3 ? m : m + 1}$.`, answer: s3 },
        { text: `Bất phương trình $f(x)>1$ có tập nghiệm là $${s4 ? '(0;+\\infty)' : '(-\\infty;0)'}$.`, answer: s4 }
      ], `Hàm số $${a}^x$ luôn dương, đạo hàm $${a}^x\\ln ${a}$, $f(x)=${Math.pow(a, m)} \\Leftrightarrow x=${m}$, và $${a}^x>1 \\Leftrightarrow x>0$.`, 'mulog');
    }),
    g('tichphan', (rng, id, n) => {
      const v0 = randInt(rng, 4, 12), a = randInt(rng, 2, 6), t1 = randInt(rng, 2, 5);
      const v1 = v0 + a * t1, sDist = v0 * t1 + 0.5 * a * t1 * t1;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Ứng dụng Tích phân', `Chất điểm chuyển động thẳng với vận tốc $v(t)=${a}t+${v0}$ (m/s), $t\\ge 0$.`, [
        { text: `Tại $t=0$, vận tốc bằng $${s1 ? v0 : a}$ m/s.`, answer: s1 },
        { text: `Gia tốc $a(t)=v'(t)=${s2 ? a : v0}\\text{ m/s}^2$.`, answer: s2 },
        { text: `Vận tốc tại $t=${t1}$ s bằng $${s3 ? v1 : v1 + a}$ m/s.`, answer: s3 },
        { text: `Quãng đường trong ${t1} giây đầu bằng $${s4 ? fmtNum(sDist, 1) : fmtNum(sDist + v0, 1)}$ m.`, answer: s4 }
      ], `$v(0)=${v0}, a=${a}, v(${t1})=${v1}, S=\\int_0^{${t1}}(${a}t+${v0})dt=${fmtNum(sDist, 1)}$ m.`, 'tichphan');
    }),
    g('tichphan', (rng, id, n) => {
      const a = randInt(rng, 1, 3), b = randInt(rng, 2, 5), c = randInt(rng, 1, 6);
      const F1 = a + b + c, I1 = a + b;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Nguyên hàm & Tích phân', `Cho $f(x)=${3 * a}x^2+${2 * b}x$ và $F(x)$ là nguyên hàm thỏa mãn $F(0)=${c}$.`, [
        { text: `$F'(x)=${s1 ? `${3 * a}x^2+${2 * b}x` : `${6 * a}x+${2 * b}`}$ với mọi $x\\in\\mathbb{R}$.`, answer: s1 },
        { text: `Công thức $F(x)=${a}x^3+${b}x^2+${s2 ? c : 0}$.`, answer: s2 },
        { text: `Giá trị $F(1)=${s3 ? F1 : F1 - c}$.`, answer: s3 },
        { text: `Tích phân $\\int_0^1 f(x)\\,dx = ${s4 ? I1 : F1}$.`, answer: s4 }
      ], `$F(x)=${a}x^3+${b}x^2+${c}$, $F(1)=${F1}$, $\\int_0^1 f(x)dx = F(1)-F(0)=${I1}$.`, 'tichphan');
    }),
    g('oxyz', (rng, id, n) => {
      const A = randInt(rng, 1, 3), B = randInt(rng, 1, 3), C = randInt(rng, 1, 3), D = -(A + 2 * B + C);
      const dStr = D >= 0 ? `+${D}` : `${D}`, normSq = A * A + B * B + C * C;
      const s1 = rng() > 0.4, s2 = rng() > 0.45, s3 = rng() > 0.5, s4 = rng() > 0.45;
      return makeTfQ(id, n, 'Hình học Oxyz', `Trong không gian $Oxyz$, cho $(P):${A}x+${B}y+${C}z${dStr}=0$ và điểm $M(1;2;1)$.`, [
        { text: `Một VTPT của $(P)$ là $\\vec{n}=(${A};${s1 ? B : -B};${C})$.`, answer: s1 },
        { text: `Điểm $M(1;2;1)$ ${s2 ? 'thuộc' : 'không thuộc'} $(P)$.`, answer: s2 },
        { text: `Độ dài $|\\vec{n}|=\\sqrt{${s3 ? normSq : normSq + 2}}$.`, answer: s3 },
        { text: `Đường thẳng qua $M$ vuông góc $(P)$ có VTCP $(${A};${B};${s4 ? C : 0})$.`, answer: s4 }
      ], `VTPT $\\vec{n}=(${A};${B};${C})$, $|\\vec{n}|=\\sqrt{${normSq}}$, thay $M(1;2;1)$ thỏa mãn $(P)$.`, 'oxyz');
    }),
    g('oxyz', (rng, id, n) => {
      const a = randInt(rng, 1, 4), b = randInt(rng, -3, 3), c = randInt(rng, 1, 4), R = randInt(rng, 3, 6);
      const xM = a + R;
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Mặt cầu Oxyz', `Trong $Oxyz$, cho mặt cầu $(S):(x-${a})^2+(y${b >= 0 ? `-${b}` : `+${-b}`})^2+(z-${c})^2=${R * R}$.`, [
        { text: `Tâm mặt cầu là $I(${a};${s1 ? b : -b};${c})$.`, answer: s1 },
        { text: `Bán kính mặt cầu bằng $${s2 ? R : R * R}$.`, answer: s2 },
        { text: `Điểm $M(${xM};${b};${c})$ ${s3 ? 'nằm trên' : 'nằm ngoài'} mặt cầu $(S)$.`, answer: s3 },
        { text: `Đường kính của mặt cầu $(S)$ bằng $${s4 ? 2 * R : R}$.`, answer: s4 }
      ], `Tâm $I(${a};${b};${c})$, $R=${R}$, đường kính $2R=${2 * R}$, $IM=${R}$ nên $M\\in(S)$.`, 'oxyz');
    }),
    g('xacsuat', (rng, id, n) => {
      const p1 = pick(rng, [0.4, 0.5, 0.6]), p2 = roundN(1 - p1, 2);
      const r1 = pick(rng, [0.9, 0.95]), r2 = pick(rng, [0.8, 0.85]);
      const pGood = roundN(p1 * r1 + p2 * r2, 4), pBad = roundN(1 - pGood, 4);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Xác suất toàn phần & Bayes', `Dây chuyền I chiếm ${Math.round(p1 * 100)}% sản lượng (đạt chuẩn ${Math.round(r1 * 100)}%), dây chuyền II chiếm ${Math.round(p2 * 100)}% (đạt chuẩn ${Math.round(r2 * 100)}%). Chọn 1 sản phẩm.`, [
        { text: `Xác suất sản phẩm thuộc dây chuyền II là $${s1 ? p2 : p1}$.`, answer: s1 },
        { text: `Xác suất không đạt chuẩn biết thuộc dây chuyền I là $${s2 ? roundN(1 - r1, 2) : r1}$.`, answer: s2 },
        { text: `Xác suất sản phẩm chọn ra đạt chuẩn là $${s3 ? fmtNum(pGood, 4) : fmtNum(roundN(pGood - 0.05, 4), 4)}$.`, answer: s3 },
        { text: `Xác suất sản phẩm bị lỗi là $${s4 ? fmtNum(pBad, 4) : fmtNum(pGood, 4)}$.`, answer: s4 }
      ], `$P(\\text{Đạt})=${p1}\\cdot${r1}+${p2}\\cdot${r2}=${fmtNum(pGood, 4)}$; $P(\\text{Lỗi})=1-P(\\text{Đạt})=${fmtNum(pBad, 4)}$.`, 'xacsuat');
    }),
    g('xacsuat', (rng, id, n) => {
      const rA = randInt(rng, 3, 5), bA = 10 - rA, rB = randInt(rng, 2, 4), bB = 10 - rB;
      const pRed = roundN((0.5 * rA + 0.5 * rB) / 10, 2);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Xác suất có điều kiện', `Hộp I có ${rA} bi đỏ, ${bA} bi xanh; hộp II có ${rB} bi đỏ, ${bB} bi xanh. Chọn ngẫu nhiên 1 hộp rồi rút 1 viên bi.`, [
        { text: `Xác suất chọn được hộp I là $${s1 ? '0.5' : '0.25'}$.`, answer: s1 },
        { text: `Nếu đã chọn hộp I, xác suất rút được bi đỏ là $${s2 ? fmtNum(rA / 10, 1) : fmtNum(bA / 10, 1)}$.`, answer: s2 },
        { text: `Xác suất rút được viên bi màu đỏ bằng $${s3 ? fmtNum(pRed, 2) : fmtNum(roundN(1 - pRed, 2), 2)}$.`, answer: s3 },
        { text: `Hai biến cố "chọn hộp I" và "chọn hộp II" là ${s4 ? 'xung khắc' : 'độc lập'}.`, answer: s4 }
      ], `Chọn đều 1 trong 2 hộp ($0,5$), $P(\\text{Đỏ})=0,5\\cdot\\frac{${rA}}{10}+0,5\\cdot\\frac{${rB}}{10}=${fmtNum(pRed, 2)}$.`, 'xacsuat');
    }),
    g('thongke', (rng, id, n) => {
      const f1 = randInt(rng, 2, 4), f2 = randInt(rng, 7, 9), f3 = randInt(rng, 5, 7), f4 = 20 - f1 - f2 - f3;
      const mean = roundN((5 * f1 + 15 * f2 + 25 * f3 + 35 * f4) / 20, 2);
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Thống kê mẫu ghép nhóm', `Khảo sát thời gian tự học (phút) của học sinh: $[0;10): ${f1}$, $[10;20): ${f2}$, $[20;30): ${f3}$, $[30;40): ${f4}$.`, [
        { text: `Cỡ mẫu của khảo sát là $n=${s1 ? 20 : 40}$.`, answer: s1 },
        { text: `Khoảng biến thiên của mẫu số liệu ghép nhóm bằng $${s2 ? 40 : 10}$.`, answer: s2 },
        { text: `Nhóm có giá trị đại diện bằng 15 là $[10;20)$ với tần số $${s3 ? f2 : f3}$.`, answer: s3 },
        { text: `Số trung bình cộng của mẫu bằng $${s4 ? fmtNum(mean, 2) : fmtNum(mean + 5, 2)}$.`, answer: s4 }
      ], `$n=20, R=40-0=40$, giá trị đại diện $5,15,25,35$ cho $\\bar{x}=${fmtNum(mean, 2)}$.`, 'thongke');
    }),
    g('thongke', (rng, id, n) => {
      const f1 = 4, f2 = randInt(rng, 8, 10), f3 = 20 - f1 - f2 - 2, f4 = 2;
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Phân bố tần số ghép nhóm', `Bảng điểm kiểm tra: $[4;6): ${f1}$, $[6;8): ${f2}$, $[8;10): ${f3}$, $[10;12): ${f4}$ (tổng 20 học sinh).`, [
        { text: `Độ dài mỗi nhóm đều bằng $${s1 ? 2 : 4}$.`, answer: s1 },
        { text: `Giá trị đại diện của nhóm $[6;8)$ bằng $${s2 ? 7 : 6}$.`, answer: s2 },
        { text: `Tần số tích lũy đến hết nhóm $[6;8)$ là $${s3 ? f1 + f2 : f2}$.`, answer: s3 },
        { text: `Nhóm chứa trung vị là nhóm $${s4 ? '[6;8)' : '[10;12)'}$.`, answer: s4 }
      ], `Độ dài nhóm là 2, tần số tích lũy đến $[6;8)$ là $${f1 + f2}\\ge 10$ nên $[6;8)$ chứa trung vị.`, 'thongke');
    }),
    g('capso_hkg', (rng, id, n) => {
      const u1 = randInt(rng, 2, 6), d = randInt(rng, 2, 5), u5 = u1 + 4 * d, S5 = 5 * (u1 + 2 * d);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Cấp số cộng', `Cho cấp số cộng $(u_n)$ có $u_1=${u1}$ và $u_2=${u1 + d}$.`, [
        { text: `Công sai của cấp số cộng là $d=${s1 ? d : d + 1}$.`, answer: s1 },
        { text: `Số hạng thứ năm là $u_5=${s2 ? u5 : u5 + d}$.`, answer: s2 },
        { text: `Tổng 5 số hạng đầu tiên bằng $S_5=${s3 ? S5 : S5 - u1}$.`, answer: s3 },
        { text: `Mỗi số hạng (từ $u_2$) bằng trung bình cộng hai số hạng đứng kề nó (${s4 ? 'đúng' : 'sai'}).`, answer: s4 }
      ], `Công sai $d=${d}$, $u_5=${u5}$, $S_5=\\frac{5(u_1+u_5)}{2}=${S5}$.`, 'capso_hkg');
    }),
    g('capso_hkg', (rng, id, n) => {
      const u1 = randInt(rng, 2, 4), q = pick(rng, [2, 3]), u3 = u1 * q * q, S3 = u1 * (1 + q + q * q);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Cấp số nhân', `Cho cấp số nhân $(u_n)$ với các số hạng dương có $u_1=${u1}$ và công bội $q=${q}$.`, [
        { text: `Số hạng thứ hai là $u_2=${s1 ? u1 * q : u1 + q}$.`, answer: s1 },
        { text: `Số hạng thứ ba là $u_3=${s2 ? u3 : u1 * q * 3}$.`, answer: s2 },
        { text: `Tổng 3 số hạng đầu bằng $S_3=${s3 ? S3 : S3 + q}$.`, answer: s3 },
        { text: `Với $q>1$ và $u_1>0$, dãy $(u_n)$ là dãy số ${s4 ? 'tăng' : 'giảm'}.`, answer: s4 }
      ], `Ta có $u_2=${u1 * q}, u_3=${u3}, S_3=${u1}+${u1 * q}+${u3}=${S3}$.`, 'capso_hkg');
    })
  ];

  const MATH_SHORT_GEN = [
    g('hamso', (rng, id, n) => {
      const P = randInt(rng, 10, 30) * 4, side = P / 4, maxArea = side * side;
      return makeShortQ(id, n, 'Ứng dụng đạo hàm tối ưu',
        `Một bác nông dân có $${P}\\text{ m}$ lưới rào quây một mảnh vườn hình chữ nhật có diện tích lớn nhất. Tính diện tích lớn nhất đó ($\\text{m}^2$).`,
        String(maxArea), buildShortAccepted(maxArea, 2),
        `Nửa chu vi $${P / 2} \\Rightarrow S=x(${P / 2}-x)$ đạt cực đại tại $x=${side} \\Rightarrow S_{\\max}=${maxArea}\\text{ m}^2$.`, 'hamso');
    }),
    g('hamso', (rng, id, n) => {
      const a = randInt(rng, 1, 6), c = randInt(rng, 1, 8), xcd = 2 * a;
      return makeShortQ(id, n, 'Cực trị hàm số',
        `Tìm hoành độ điểm cực đại của đồ thị hàm số $y=-x^3+${3 * a}x^2+${c}$.`,
        String(xcd), buildShortAccepted(xcd, 2),
        `$y'=-3x^2+${6 * a}x=0 \\Leftrightarrow x=0$ (CT) hoặc $x=${xcd}$ (CĐ).`, 'hamso');
    }),
    g('mulog', (rng, id, n) => {
      const a = randInt(rng, 2, 5), k = randInt(rng, 2, 4), ans = Math.pow(a, k) - 1;
      return makeShortQ(id, n, 'Mũ & Logarit',
        `Tìm nghiệm $x$ của phương trình $\\log_{${a}}(x+1)=${k}$.`,
        String(ans), buildShortAccepted(ans, 2),
        `Điều kiện $x>-1$. $x+1=${a}^{${k}}=${Math.pow(a, k)} \\Rightarrow x=${ans}$.`, 'mulog');
    }),
    g('mulog', (rng, id, n) => {
      const b = pick(rng, [2, 3, 5]), x = randInt(rng, 2, 6), p = 2 * x - 1;
      return makeShortQ(id, n, 'Phương trình mũ',
        `Tìm nghiệm $x$ của phương trình $${b}^{2x-1}=${b}^{${p}}$.`,
        String(x), buildShortAccepted(x, 2),
        `Cùng cơ số $${b}$ nên $2x-1=${p} \\Rightarrow x=${x}$.`, 'mulog');
    }),
    g('tichphan', (rng, id, n) => {
      const a = randInt(rng, 2, 6), b = randInt(rng, 1, 4), val = a * b * b;
      return makeShortQ(id, n, 'Nguyên hàm - Tích phân',
        `Tính diện tích hình phẳng giới hạn bởi $y=${2 * a}x$, trục hoành và $x=0, x=${b}$.`,
        String(val), buildShortAccepted(val, 2),
        `$S=\\int_0^{${b}}${2 * a}x\\,dx=\\left.${a}x^2\\right|_0^{${b}}=${val}$.`, 'tichphan');
    }),
    g('tichphan', (rng, id, n) => {
      const a = randInt(rng, 1, 4), b = randInt(rng, 1, 5), val = 15 * a + 3 * b;
      return makeShortQ(id, n, 'Tính tích phân',
        `Tính tích phân $I=\\int_1^2 (${4 * a}x^3+${2 * b}x)\\,dx$.`,
        String(val), buildShortAccepted(val, 2),
        `$I=\\left.(${a}x^4+${b}x^2)\\right|_1^2=(${16 * a + 4 * b})-(${a + b})=${val}$.`, 'tichphan');
    }),
    g('oxyz', (rng, id, n) => {
      const x1 = randInt(rng, 1, 5), y1 = randInt(rng, -2, 3), z1 = randInt(rng, 0, 4);
      const dx = pick(rng, [3, 6]), dy = pick(rng, [4, 8]), dist = Math.hypot(dx, dy, 0);
      return makeShortQ(id, n, 'Hình học Oxyz',
        `Trong không gian $Oxyz$, tính độ dài đoạn thẳng $AB$ biết $A(${x1};${y1};${z1})$ và $B(${x1 + dx};${y1 + dy};${z1})$.`,
        fmtNum(dist, 2), buildShortAccepted(dist, 2),
        `$\\overrightarrow{AB}=(${dx};${dy};0) \\Rightarrow AB=\\sqrt{${dx}^2+${dy}^2}=${fmtNum(dist, 2)}$.`, 'oxyz');
    }),
    g('oxyz', (rng, id, n) => {
      const [A, B, C, norm] = pick(rng, [[1, 2, 2, 3], [2, 3, 6, 7], [1, 4, 8, 9]]);
      const k = randInt(rng, 2, 7), D = k * norm;
      return makeShortQ(id, n, 'Khoảng cách Oxyz',
        `Tính khoảng cách từ gốc tọa độ $O(0;0;0)$ đến mặt phẳng $(P):${A}x+${B}y+${C}z-${D}=0$.`,
        String(k), buildShortAccepted(k, 2),
        `$d(O,(P))=\\frac{|-${D}|}{\\sqrt{${A}^2+${B}^2+${C}^2}}=\\frac{${D}}{${norm}}=${k}$.`, 'oxyz');
    }),
    g('xacsuat', (rng, id, n) => {
      const n1 = randInt(rng, 3, 6), n2 = randInt(rng, 4, 8), total = n1 + n2, p = roundN(n1 / total, 2);
      return makeShortQ(id, n, 'Xác suất',
        `Một hộp có ${n1} bi đỏ và ${n2} bi xanh. Lấy ngẫu nhiên 1 viên bi. Tính xác suất lấy được bi đỏ (làm tròn 2 chữ số thập phân).`,
        fmtNum(p, 2), buildShortAccepted(p, 2),
        `$P=\\frac{${n1}}{${n1}+${n2}}\\approx ${fmtNum(p, 2)}$.`, 'xacsuat');
    }),
    g('xacsuat', (rng, id, n) => {
      const p1 = pick(rng, [0.4, 0.5, 0.6]), p2 = pick(rng, [0.25, 0.5, 0.8]), prod = roundN(p1 * p2, 2);
      return makeShortQ(id, n, 'Xác suất có điều kiện',
        `Biết $P(B)=${p1}$ và $P(A|B)=${p2}$. Tính xác suất $P(A\\cap B)$.`,
        fmtNum(prod, 2), buildShortAccepted(prod, 2),
        `$P(A\\cap B)=P(B)\\cdot P(A|B)=${p1}\\cdot${p2}=${fmtNum(prod, 2)}$.`, 'xacsuat');
    }),
    g('thongke', (rng, id, n) => {
      const f1 = randInt(rng, 2, 7), f2 = 10 - f1, mean = roundN((5 * f1 + 15 * f2) / 10, 1);
      return makeShortQ(id, n, 'Thống kê ghép nhóm',
        `Mẫu số liệu gồm nhóm $[0;10)$ có tần số ${f1} và $[10;20)$ có tần số ${f2}. Tính số trung bình cộng $\\bar{x}$.`,
        fmtNum(mean, 1), buildShortAccepted(mean, 1),
        `$\\bar{x}=\\frac{5\\cdot${f1}+15\\cdot${f2}}{10}=${fmtNum(mean, 1)}$.`, 'thongke');
    }),
    g('thongke', (rng, id, n) => {
      const x1 = randInt(rng, 5, 25), k = randInt(rng, 3, 6), w = 10, R = k * w;
      return makeShortQ(id, n, 'Khoảng biến thiên',
        `Mẫu ghép nhóm có nhóm đầu $[${x1};${x1 + w})$ và nhóm cuối $[${x1 + R - w};${x1 + R})$ (tần số khác 0). Tính khoảng biến thiên $R$.`,
        String(R), buildShortAccepted(R, 2),
        `$R=${x1 + R}-${x1}=${R}$.`, 'thongke');
    }),
    g('capso_hkg', (rng, id, n) => {
      const a = randInt(rng, 2, 7), h = randInt(rng, 3, 9) * 3, V = (a * a * h) / 3;
      return makeShortQ(id, n, 'Hình học không gian',
        `Tính thể tích khối chóp tứ giác đều cạnh đáy $${a}$ và chiều cao $${h}$.`,
        String(V), buildShortAccepted(V, 2),
        `$V=\\frac{1}{3}\\cdot${a}^2\\cdot${h}=${V}$.`, 'capso_hkg');
    }),
    g('capso_hkg', (rng, id, n) => {
      const u1 = randInt(rng, 2, 7), d = randInt(rng, 2, 5), S5 = 5 * (u1 + 2 * d);
      return makeShortQ(id, n, 'Cấp số cộng',
        `Cho cấp số cộng $(u_n)$ có $u_1=${u1}$ và công sai $d=${d}$. Tính tổng 5 số hạng đầu $S_5$.`,
        String(S5), buildShortAccepted(S5, 2),
        `$S_5=\\frac{5}{2}(2\\cdot${u1}+4\\cdot${d})=${S5}$.`, 'capso_hkg');
    })
  ];

  // --------------------------------------------------------------------------
  // PHYSICS PARAMETRIC GENERATORS (6 CHAPTERS — STRICT CHAPTER TAGGING)
  // --------------------------------------------------------------------------
  const PHYS_MCQ_GEN = [
    // ch1_nhiet
    g('ch1_nhiet', (rng, id, n) => {
      const m = pick(rng, [0.5, 1, 1.5, 2, 2.5]), dt = randInt(rng, 20, 60), Q = roundN((m * 4200 * dt) / 1000, 1);
      return makeMcqFromValues(rng, id, n, 'Vật lí nhiệt',
        `Nhiệt lượng cần cung cấp để đun nóng $${m}\\text{ kg}$ nước ($c=4200\\text{ J/(kg.K)}$) tăng thêm $${dt}^\\circ\\text{C}$ là`,
        `$${Q}\\text{ kJ}$`, [`$${roundN(Q * 2, 1)}\\text{ kJ}$`, `$${roundN(Q / 2, 1)}\\text{ kJ}$`, `$${roundN(Q + 42, 1)}\\text{ kJ}$`],
        `$Q=mc\\Delta t=${m}\\cdot 4200\\cdot ${dt}=${Q}\\text{ kJ}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const Q = randInt(rng, 40, 120), A = randInt(rng, 15, 35), dU = Q - A;
      return makeMcqFromValues(rng, id, n, 'Nguyên lí I Nhiệt động lực học',
        `Truyền cho khối khí trong xi-lanh nhiệt lượng $${Q}\\text{ J}$, khí nở ra thực hiện công $${A}\\text{ J}$. Độ biến thiên nội năng $\\Delta U$ là`,
        `$${dU}\\text{ J}$`, [`$${Q + A}\\text{ J}$`, `$${-dU}\\text{ J}$`, `$${A}\\text{ J}$`],
        `Khí nhận nhiệt ($Q=+${Q}\\text{ J}$) và sinh công ($A=-${A}\\text{ J}$). $\\Delta U=Q+A=${dU}\\text{ J}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const tC = randInt(rng, 17, 87), T = tC + 273;
      return makeMcqFromValues(rng, id, n, 'Thang nhiệt độ Kelvin',
        `Nhiệt độ $${tC}^\\circ\\text{C}$ trong thang Celsius tương ứng với giá trị nào trong thang Kelvin?`,
        `$${T}\\text{ K}$`, [`$${273 - tC}\\text{ K}$`, `$${tC + 100}\\text{ K}$`, `$${T + 27}\\text{ K}$`],
        `$T(\\text{K})=t(^\\circ\\text{C})+273=${tC}+273=${T}\\text{ K}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const m = pick(rng, [0.5, 1, 1.5, 2, 3]), Q = roundN(m * 334, 1);
      return makeMcqFromValues(rng, id, n, 'Chuyển thể - Nhiệt nóng chảy',
        `Nhiệt nóng chảy riêng của nước đá là $334\\text{ kJ/kg}$. Nhiệt lượng cần để làm nóng chảy hoàn toàn $${m}\\text{ kg}$ nước đá ở $0^\\circ\\text{C}$ là`,
        `$${Q}\\text{ kJ}$`, [`$${roundN(Q * 2, 1)}\\text{ kJ}$`, `$${roundN(Q + 100, 1)}\\text{ kJ}$`, `$${roundN(Q / 2, 1)}\\text{ kJ}$`],
        `$Q=\\lambda m=334\\cdot ${m}=${Q}\\text{ kJ}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const m = pick(rng, [0.2, 0.5, 1, 2]), Q = roundN(m * 2260, 1);
      return makeMcqFromValues(rng, id, n, 'Chuyển thể - Nhiệt hóa hơi',
        `Nhiệt hóa hơi riêng của nước ở $100^\\circ\\text{C}$ là $2260\\text{ kJ/kg}$. Nhiệt lượng cần để hóa hơi hoàn toàn $${m}\\text{ kg}$ nước ở $100^\\circ\\text{C}$ là`,
        `$${Q}\\text{ kJ}$`, [`$${roundN(Q / 2, 1)}\\text{ kJ}$`, `$${roundN(Q * 2, 1)}\\text{ kJ}$`, `$${roundN(m * 334, 1)}\\text{ kJ}$`],
        `$Q=L\\cdot m=2260\\cdot ${m}=${Q}\\text{ kJ}$.`, 'ch1_nhiet');
    }),
    // ch2_khi
    g('ch2_khi', (rng, id, n) => {
      const p1 = randInt(rng, 1, 4), V1 = randInt(rng, 4, 12), k = pick(rng, [2, 3, 4]), p2 = p1 * k, V2 = roundN(V1 / k, 2);
      return makeMcqFromValues(rng, id, n, 'Khí lí tưởng - Định luật Boyle',
        `Nén đẳng nhiệt một lượng khí lí tưởng từ thể tích $${V1}\\text{ lít}$, áp suất $${p1}\\text{ atm}$ đến áp suất $${p2}\\text{ atm}$. Thể tích sau khi nén là`,
        `$${fmtNum(V2, 2)}\\text{ lít}$`, [`$${fmtNum(V1 * k, 2)}\\text{ lít}$`, `$${fmtNum(V2 + 1, 2)}\\text{ lít}$`, `$${fmtNum(roundN(V2 * 2, 2), 2)}\\text{ lít}$`],
        `$p_1V_1=p_2V_2 \\Rightarrow V_2=\\frac{${p1}\\cdot${V1}}{${p2}}=${fmtNum(V2, 2)}\\text{ lít}$.`, 'ch2_khi');
    }),
    g('ch2_khi', (rng, id, n) => {
      const V1 = randInt(rng, 3, 8), T1 = 300, T2 = pick(rng, [450, 600, 750]), V2 = roundN((V1 * T2) / T1, 1);
      return makeMcqFromValues(rng, id, n, 'Khí lí tưởng - Định luật Charles',
        `Đun nóng đẳng áp lượng khí có thể tích ban đầu $V_1=${V1}\\text{ lít}$ ở $27^\\circ\\text{C}$ đến $T_2=${T2}\\text{ K}$. Thể tích lúc sau bằng`,
        `$${fmtNum(V2, 1)}\\text{ lít}$`, [`$${fmtNum(V1 * 2 + 1, 1)}\\text{ lít}$`, `$${fmtNum(roundN(V2 / 2, 1), 1)}\\text{ lít}$`, `$${V1}\\text{ lít}$`],
        `$T_1=27+273=300\\text{ K}$. Theo Charles: $V_2=V_1\\frac{T_2}{T_1}=${V1}\\cdot\\frac{${T2}}{300}=${fmtNum(V2, 1)}\\text{ lít}$.`, 'ch2_khi');
    }),
    g('ch2_khi', (rng, id, n) => {
      const p1 = randInt(rng, 2, 5), T1 = 300, T2 = pick(rng, [450, 600]), p2 = roundN((p1 * T2) / T1, 1);
      return makeMcqFromValues(rng, id, n, 'Khí lí tưởng - Đẳng tích',
        `Bình kín chứa khí lí tưởng ở $27^\\circ\\text{C}$ có áp suất $${p1}\\text{ atm}$. Nung nóng đẳng tích tới $T_2=${T2}\\text{ K}$ thì áp suất khí bằng`,
        `$${fmtNum(p2, 1)}\\text{ atm}$`, [`$${fmtNum(p1, 1)}\\text{ atm}$`, `$${fmtNum(p2 * 2, 1)}\\text{ atm}$`, `$${fmtNum(roundN(p1 / 2, 1), 1)}\\text{ atm}$`],
        `Quá trình đẳng tích $\\frac{p_1}{T_1}=\\frac{p_2}{T_2} \\Rightarrow p_2=${p1}\\cdot\\frac{${T2}}{300}=${fmtNum(p2, 1)}\\text{ atm}$.`, 'ch2_khi');
    }),
    // ch3_tu
    g('ch3_tu', (rng, id, n) => {
      const B = pick(rng, [0.2, 0.4, 0.5, 0.8]), I = randInt(rng, 2, 10), L = pick(rng, [0.2, 0.5, 1]), F = roundN(B * I * L, 2);
      return makeMcqFromValues(rng, id, n, 'Từ trường - Lực từ',
        `Đoạn dây dẫn thẳng dài $${L}\\text{ m}$ mang dòng điện $${I}\\text{ A}$ đặt vuông góc từ trường đều $B=${B}\\text{ T}$. Lực từ tác dụng lên dây là`,
        `$${fmtNum(F, 2)}\\text{ N}$`, [`$${fmtNum(roundN(F * 2, 2), 2)}\\text{ N}$`, `$${fmtNum(roundN(F / 2, 2), 2)}\\text{ N}$`, `$${fmtNum(roundN(B * I + 0.5, 2), 2)}\\text{ N}$`],
        `$F=BIL\\sin 90^\\circ=${B}\\cdot${I}\\cdot${L}=${fmtNum(F, 2)}\\text{ N}$.`, 'ch3_tu');
    }),
    g('ch3_tu', (rng, id, n) => {
      const N = pick(rng, [50, 100, 200, 400]), dPhi = pick(rng, [0.02, 0.04, 0.05]), dt = pick(rng, [0.1, 0.2, 0.5]), ec = roundN((N * dPhi) / dt, 1);
      return makeMcqFromValues(rng, id, n, 'Cảm ứng điện từ',
        `Khung dây $${N}$ vòng, trong $${dt}\\text{ s}$ từ thông qua mỗi vòng biến thiên $${dPhi}\\text{ Wb}$. Độ lớn suất điện động cảm ứng là`,
        `$${fmtNum(ec, 1)}\\text{ V}$`, [`$${fmtNum(roundN(ec / N, 2), 2)}\\text{ V}$`, `$${fmtNum(roundN(ec * 2, 1), 1)}\\text{ V}$`, `$${fmtNum(roundN(ec / 2, 1), 1)}\\text{ V}$`],
        `$|e_c|=N\\left|\\frac{\\Delta\\Phi}{\\Delta t}\\right|=${N}\\cdot\\frac{${dPhi}}{${dt}}=${fmtNum(ec, 1)}\\text{ V}$.`, 'ch3_tu');
    }),
    g('ch3_tu', (rng, id, n) => {
      const N = pick(rng, [100, 200, 500]), B = pick(rng, [0.2, 0.5]), S = pick(rng, [0.01, 0.02]), phi = roundN(N * B * S, 2);
      return makeMcqFromValues(rng, id, n, 'Từ thông',
        `Khung dây $${N}$ vòng diện tích $S=${S}\\text{ m}^2$ đặt vuông góc với cảm ứng từ $B=${B}\\text{ T}$. Từ thông qua khung là`,
        `$${fmtNum(phi, 2)}\\text{ Wb}$`, [`$0\\text{ Wb}$`, `$${fmtNum(roundN(phi * 2, 2), 2)}\\text{ Wb}$`, `$${fmtNum(roundN(phi / N, 4), 4)}\\text{ Wb}$`],
        `Đặt vuông góc $\\vec{B}$ nên $\\alpha=0^\\circ, \\Phi=NBS=${N}\\cdot${B}\\cdot${S}=${fmtNum(phi, 2)}\\text{ Wb}$.`, 'ch3_tu');
    }),
    // ch3_ac
    g('ch3_ac', (rng, id, n) => {
      const U0 = pick(rng, [100, 120, 200, 220]), f = pick(rng, [50, 60]);
      return makeMcqFromValues(rng, id, n, 'Dòng điện xoay chiều',
        `Điện áp xoay chiều $u=${U0}\\sqrt{2}\\cos(${2 * f}\\pi t)\\text{ (V)}$ có giá trị hiệu dụng $U$ và tần số $f$ lần lượt là`,
        `$U=${U0}\\text{ V};\\, f=${f}\\text{ Hz}$`,
        [`$U=${U0}\\sqrt{2}\\text{ V};\\, f=${f}\\text{ Hz}$`, `$U=${U0}\\text{ V};\\, f=${2 * f}\\text{ Hz}$`, `$U=${U0 / 2}\\text{ V};\\, f=${f}\\text{ Hz}$`],
        `$U=U_0/\\sqrt{2}=${U0}\\text{ V}$, $f=\\omega/(2\\pi)=${f}\\text{ Hz}$.`, 'ch3_ac');
    }),
    g('ch3_ac', (rng, id, n) => {
      const N1 = pick(rng, [200, 400, 500]), k = pick(rng, [2, 4, 5]), N2 = N1 * k, U1 = pick(rng, [110, 220]), U2 = U1 * k;
      return makeMcqFromValues(rng, id, n, 'Máy biến áp lí tưởng',
        `Máy biến áp lí tưởng có cuộn sơ cấp $${N1}$ vòng, thứ cấp $${N2}$ vòng. Đặt $U_1=${U1}\\text{ V}$ vào sơ cấp thì $U_2$ để hở bằng`,
        `$${U2}\\text{ V}$`, [`$${roundN(U1 / k, 1)}\\text{ V}$`, `$${U1 + N2}\\text{ V}$`, `$${U2 / 2}\\text{ V}$`],
        `$\\frac{U_2}{U_1}=\\frac{N_2}{N_1} \\Rightarrow U_2=${U1}\\cdot${k}=${U2}\\text{ V}$.`, 'ch3_ac');
    }),
    g('ch3_ac', (rng, id, n) => {
      const R = pick(rng, [20, 40, 50]), I = pick(rng, [2, 3, 4]), P = R * I * I;
      return makeMcqFromValues(rng, id, n, 'Công suất dòng xoay chiều',
        `Dòng điện xoay chiều có cường độ hiệu dụng $I=${I}\\text{ A}$ chạy qua điện trở thuần $R=${R}\\,\\Omega$. Công suất tỏa nhiệt trên $R$ là`,
        `$${P}\\text{ W}$`, [`$${P * 2}\\text{ W}$`, `$${R * I}\\text{ W}$`, `$${P / 2}\\text{ W}$`],
        `Công suất tỏa nhiệt $P=I^2 R=${I}^2\\cdot${R}=${P}\\text{ W}$.`, 'ch3_ac');
    }),
    // ch4_hatnhan
    g('ch4_hatnhan', (rng, id, n) => {
      const iso = pick(rng, [
        { sym: '^{235}_{92}\\text{U}', Z: 92, A: 235 }, { sym: '^{238}_{92}\\text{U}', Z: 92, A: 238 },
        { sym: '^{14}_{6}\\text{C}', Z: 6, A: 14 }, { sym: '^{60}_{27}\\text{Co}', Z: 27, A: 60 },
        { sym: '^{210}_{84}\\text{Po}', Z: 84, A: 210 }, { sym: '^{226}_{88}\\text{Ra}', Z: 88, A: 226 }
      ]);
      const neutrons = iso.A - iso.Z;
      return makeMcqFromValues(rng, id, n, 'Cấu tạo hạt nhân',
        `Hạt nhân $${iso.sym}$ có số neutron bằng`,
        `${neutrons}`, [`${iso.Z}`, `${iso.A}`, `${iso.A + iso.Z}`],
        `Số neutron $N=A-Z=${iso.A}-${iso.Z}=${neutrons}$.`, 'ch4_hatnhan');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const m0 = pick(rng, [16, 32, 40, 64, 80]), k = pick(rng, [2, 3, 4]), rem = roundN(m0 / Math.pow(2, k), 2);
      const T = pick(rng, [3.8, 5, 8, 10]), t = roundN(T * k, 1);
      return makeMcqFromValues(rng, id, n, 'Hiện tượng phóng xạ',
        `Chất phóng xạ có chu kì bán rã $T=${T}$ ngày, khối lượng ban đầu $${m0}\\text{ g}$. Sau $t=${t}$ ngày, khối lượng còn lại là`,
        `$${fmtNum(rem, 2)}\\text{ g}$`, [`$${fmtNum(roundN(m0 - rem, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(m0 / k, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(rem * 2, 2), 2)}\\text{ g}$`],
        `$k=t/T=${k} \\Rightarrow m=m_0\\cdot 2^{-${k}}=${fmtNum(rem, 2)}\\text{ g}$.`, 'ch4_hatnhan');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const A = pick(rng, [210, 226, 234, 238]), Z = pick(rng, [84, 88, 90, 92]);
      return makeMcqFromValues(rng, id, n, 'Phóng xạ alpha',
        `Một hạt nhân có số khối $A=${A}$ và điện tích $Z=${Z}$ thực hiện phân rã $\\alpha$ ($^4_2\\text{He}$). Hạt nhân con tạo thành có`,
        `$A'=${A - 4},\\, Z'=${Z - 2}$`,
        [`$A'=${A - 2},\\, Z'=${Z - 4}$`, `$A'=${A},\\, Z'=${Z + 1}$`, `$A'=${A - 4},\\, Z'=${Z + 2}$`],
        `Bảo toàn số khối $A=${A - 4}+4$ và điện tích $Z=${Z - 2}+2$.`, 'ch4_hatnhan');
    }),
    // ch0_song
    g('ch0_song', (rng, id, n) => {
      const f = pick(rng, [2, 4, 5, 10, 20]), lam = pick(rng, [0.4, 0.5, 0.8, 1.2, 2]), v = roundN(lam * f, 2);
      return makeMcqFromValues(rng, id, n, 'Sóng cơ & Giao thoa',
        `Sóng cơ lan truyền với tần số $f=${f}\\text{ Hz}$ và bước sóng $\\lambda=${lam}\\text{ m}$. Tốc độ truyền sóng bằng`,
        `$${fmtNum(v, 2)}\\text{ m/s}$`, [`$${fmtNum(roundN(f / lam, 2), 2)}\\text{ m/s}$`, `$${fmtNum(roundN(v * 2, 2), 2)}\\text{ m/s}$`, `$${fmtNum(roundN(v / 2, 2), 2)}\\text{ m/s}$`],
        `$v=\\lambda\\cdot f=${lam}\\cdot${f}=${fmtNum(v, 2)}\\text{ m/s}$.`, 'ch0_song');
    }),
    g('ch0_song', (rng, id, n) => {
      const A = randInt(rng, 3, 10), L = 2 * A;
      return makeMcqFromValues(rng, id, n, 'Dao động điều hòa',
        `Vật dao động điều hòa với biên độ $A=${A}\\text{ cm}$. Chiều dài quỹ đạo chuyển động của vật là`,
        `$${L}\\text{ cm}$`, [`$${A}\\text{ cm}$`, `$${4 * A}\\text{ cm}$`, `$${A / 2}\\text{ cm}$`],
        `Chiều dài quỹ đạo $L=2A=2\\cdot${A}=${L}\\text{ cm}$.`, 'ch0_song');
    }),
    g('ch0_song', (rng, id, n) => {
      const w = pick(rng, [5, 10, 20]), A = randInt(rng, 2, 6), vmax = w * A;
      return makeMcqFromValues(rng, id, n, 'Dao động điều hòa',
        `Vật dao động điều hòa với tần số góc $\\omega=${w}\\text{ rad/s}$ và biên độ $A=${A}\\text{ cm}$. Tốc độ cực đại là`,
        `$${vmax}\\text{ cm/s}$`, [`$${w * w * A}\\text{ cm/s}$`, `$${vmax / 2}\\text{ cm/s}$`, `$${vmax * 2}\\text{ cm/s}$`],
        `Tốc độ cực đại $v_{\\max}=\\omega A=${w}\\cdot${A}=${vmax}\\text{ cm/s}$.`, 'ch0_song');
    })
  ];

  const PHYS_TF_GEN = [
    g('ch1_nhiet', (rng, id, n) => {
      const m = pick(rng, [1, 2]), t1 = 20, dt = pick(rng, [40, 80]), t2 = t1 + dt;
      const QkJ = roundN((m * 4200 * dt) / 1000, 1);
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Vật lí nhiệt - Đun nóng nước', `Đun nóng $${m}\\text{ kg}$ nước ($c=4200\\text{ J/(kg.K)}$) từ $${t1}^\\circ\\text{C}$ lên $${t2}^\\circ\\text{C}$ ở áp suất tiêu chuẩn.`, [
        { text: `Nhiệt độ ban đầu theo thang Kelvin là $T_1=${s1 ? 293 : 20}\\text{ K}$.`, answer: s1 },
        { text: `Độ biến thiên nhiệt độ trong thang Kelvin ${s2 ? `cũng bằng ${dt} K` : `bằng ${dt + 273} K`}.`, answer: s2 },
        { text: `Nhiệt lượng nước thu vào bằng $Q=${s3 ? fmtNum(QkJ, 1) : fmtNum(QkJ * 2, 1)}\\text{ kJ}$.`, answer: s3 },
        { text: `Khi tăng nhiệt độ, động năng chuyển động nhiệt trung bình của các phân tử nước ${s4 ? 'tăng lên' : 'giảm đi'}.`, answer: s4 }
      ], `$T_1=20+273=293\\text{ K}$, $\\Delta T=\\Delta t=${dt}$, $Q=mc\\Delta t=${fmtNum(QkJ, 1)}\\text{ kJ}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const Q = pick(rng, [80, 100, 150]), A = pick(rng, [30, 40, 50]), dU = Q - A;
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Nguyên lí I Nhiệt động lực học', `Cung cấp cho một khối khí trong xi-lanh nhiệt lượng $${Q}\\text{ J}$, khối khí dãn nở đẩy pít-tông thực hiện công $${A}\\text{ J}$.`, [
        { text: `Vì khối khí nhận nhiệt lượng nên theo quy ước dấu $Q=${s1 ? `+${Q}` : `-${Q}`}\\text{ J}$.`, answer: s1 },
        { text: `Vì khối khí thực hiện công lên pít-tông nên theo quy ước dấu $A=${s2 ? `-${A}` : `+${A}`}\\text{ J}$.`, answer: s2 },
        { text: `Độ biến thiên nội năng của khối khí bằng $\\Delta U=${s3 ? dU : Q + A}\\text{ J}$.`, answer: s3 },
        { text: `Nội năng của khối khí trong quá trình trên đã ${s4 ? 'tăng thêm' : 'giảm đi'}.`, answer: s4 }
      ], `Theo Nguyên lí I: $Q>0$ khi nhận nhiệt, $A<0$ khi sinh công. $\\Delta U=Q+A=${Q}-${A}=${dU}\\text{ J}>0$ nên nội năng tăng.`, 'ch1_nhiet');
    }),
    g('ch2_khi', (rng, id, n) => {
      const V1 = randInt(rng, 4, 10), T1 = 300, T2 = pick(rng, [450, 600]), V2 = roundN((V1 * T2) / T1, 2);
      const s1 = rng() > 0.4, s2 = rng() > 0.5, s3 = rng() > 0.45, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Khí lí tưởng - Quá trình đẳng áp', `Khối khí lí tưởng có $V_1=${V1}\\text{ lít}$ ở $t_1=27^\\circ\\text{C}$. Nung nóng đẳng áp đến $T_2=${T2}\\text{ K}$.`, [
        { text: `Nhiệt độ tuyệt đối $T_1=${s1 ? 300 : 27}\\text{ K}$.`, answer: s1 },
        { text: `Trong quá trình đẳng áp, $V$ tỉ lệ ${s2 ? 'thuận' : 'nghịch'} với $T$.`, answer: s2 },
        { text: `Thể tích lúc sau $V_2=${s3 ? fmtNum(V2, 2) : fmtNum(V1, 2)}\\text{ lít}$.`, answer: s3 },
        { text: `Trong quá trình này, khối khí ${s4 ? 'dãn nở và thực hiện công' : 'bị nén lại'}.`, answer: s4 }
      ], `$T_1=300\\text{ K}, V_2=${V1}\\cdot\\frac{${T2}}{300}=${fmtNum(V2, 2)}\\text{ lít}$.`, 'ch2_khi');
    }),
    g('ch2_khi', (rng, id, n) => {
      const p1 = randInt(rng, 2, 4), V1 = randInt(rng, 6, 12), p2 = 2 * p1, V2 = roundN(V1 / 2, 1);
      const s1 = rng() > 0.45, s2 = rng() > 0.45, s3 = rng() > 0.5, s4 = rng() > 0.45;
      return makeTfQ(id, n, 'Khí lí tưởng - Định luật Boyle', `Nén đẳng nhiệt một lượng khí lí tưởng xác định từ $(p_1=${p1}\\text{ atm}, V_1=${V1}\\text{ lít})$ tới áp suất $p_2=${p2}\\text{ atm}$.`, [
        { text: `Quá trình đẳng nhiệt là quá trình nhiệt độ được giữ không đổi (${s1 ? 'đúng' : 'sai'}).`, answer: s1 },
        { text: `Đồ thị $(p, V)$ trong quá trình đẳng nhiệt là đường ${s2 ? 'hyperbol' : 'thẳng qua gốc O'}.`, answer: s2 },
        { text: `Thể tích sau khi nén là $V_2=${s3 ? fmtNum(V2, 1) : fmtNum(V1 * 2, 1)}\\text{ lít}$.`, answer: s3 },
        { text: `Khi thể tích giảm 2 lần thì áp suất khí ${s4 ? 'tăng 2 lần' : 'giảm 2 lần'}.`, answer: s4 }
      ], `Theo định luật Boyle ($p_1V_1=p_2V_2$): $V_2=${fmtNum(V2, 1)}\\text{ lít}$, áp suất tăng 2 lần.`, 'ch2_khi');
    }),
    g('ch3_tu', (rng, id, n) => {
      const B = pick(rng, [0.2, 0.5]), S = pick(rng, [0.02, 0.04]), N = pick(rng, [100, 200]), phiMax = roundN(N * B * S, 2);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Từ trường & Cảm ứng điện từ', `Khung dây kín $${N}$ vòng, diện tích $S=${S}\\text{ m}^2$ đặt trong từ trường đều $B=${B}\\text{ T}$.`, [
        { text: `Đơn vị từ thông trong SI là ${s1 ? 'Vêbe (Wb)' : 'Tesla (T)'}.`, answer: s1 },
        { text: `Khi $\\vec{n}\\parallel\\vec{B}$, từ thông bằng $${s2 ? fmtNum(phiMax, 2) : '0'}\\text{ Wb}$.`, answer: s2 },
        { text: `Khi mặt phẳng khung song song $\\vec{B}$, từ thông bằng $${s3 ? '0' : fmtNum(phiMax, 2)}\\text{ Wb}$.`, answer: s3 },
        { text: `Từ thông qua khung kín biến thiên thì ${s4 ? 'xuất hiện dòng điện cảm ứng' : 'không có dòng điện nào'}.`, answer: s4 }
      ], `$\\Phi=NBS\\cos\\alpha$. Khi $\\alpha=0^\\circ \\Rightarrow ${fmtNum(phiMax, 2)}\\text{ Wb}$; khi $\\alpha=90^\\circ \\Rightarrow 0$.`, 'ch3_tu');
    }),
    g('ch3_tu', (rng, id, n) => {
      const B = pick(rng, [0.2, 0.4, 0.5]), I = randInt(rng, 2, 5), L = pick(rng, [0.5, 1]), F = roundN(B * I * L, 2);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Lực từ', `Đoạn dây dài $L=${L}\\text{ m}$ mang dòng điện $I=${I}\\text{ A}$ đặt trong từ trường đều $B=${B}\\text{ T}$.`, [
        { text: `Chiều lực từ xác định theo quy tắc ${s1 ? 'bàn tay trái' : 'tam giác vuông'}.`, answer: s1 },
        { text: `Khi dây đặt vuông góc đường sức từ, độ lớn lực từ bằng $${s2 ? fmtNum(F, 2) : '0'}\\text{ N}$.`, answer: s2 },
        { text: `Khi dây đặt song song với đường sức từ, lực từ bằng $${s3 ? '0' : fmtNum(F, 2)}\\text{ N}$.`, answer: s3 },
        { text: `Vectơ lực từ luôn vuông góc với cả dòng điện và đường sức từ (${s4 ? 'đúng' : 'sai'}).`, answer: s4 }
      ], `$F=BIL\\sin\\alpha$: $\\alpha=90^\\circ \\Rightarrow F=${fmtNum(F, 2)}\\text{ N}$; $\\alpha=0^\\circ \\Rightarrow F=0$.`, 'ch3_tu');
    }),
    g('ch3_ac', (rng, id, n) => {
      const U0 = pick(rng, [100, 200, 220]), I0 = pick(rng, [2, 4, 5]), R = roundN(U0 / I0, 1), P = roundN((U0 * I0) / 2, 1);
      const s1 = rng() > 0.4, s2 = rng() > 0.45, s3 = rng() > 0.5, s4 = rng() > 0.45;
      return makeTfQ(id, n, 'Dòng điện xoay chiều', `Đặt $u=${U0}\\cos(100\\pi t)\\text{ (V)}$ vào điện trở thuần $R$, dòng điện là $i=${I0}\\cos(100\\pi t)\\text{ (A)}$.`, [
        { text: `Tần số dòng điện $f=${s1 ? 50 : 100}\\text{ Hz}$.`, answer: s1 },
        { text: `Điện áp và dòng điện qua $R$ ${s2 ? 'cùng pha' : 'vuông pha'}.`, answer: s2 },
        { text: `Giá trị điện trở $R=${s3 ? fmtNum(R, 1) : fmtNum(R * 2, 1)}\\,\\Omega$.`, answer: s3 },
        { text: `Công suất tỏa nhiệt $P=${s4 ? fmtNum(P, 1) : fmtNum(U0 * I0, 1)}\\text{ W}$.`, answer: s4 }
      ], `$f=50\\text{ Hz}$, cùng pha, $R=U_0/I_0=${fmtNum(R, 1)}\\,\\Omega$, $P=U_0 I_0/2=${fmtNum(P, 1)}\\text{ W}$.`, 'ch3_ac');
    }),
    g('ch3_ac', (rng, id, n) => {
      const N1 = pick(rng, [200, 400]), N2 = N1 * 2, U1 = pick(rng, [110, 220]), U2 = U1 * 2;
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Máy biến áp', `Một máy biến áp lí tưởng có cuộn sơ cấp $N_1=${N1}$ vòng, thứ cấp $N_2=${N2}$ vòng, đặt $U_1=${U1}\\text{ V}$ (tần số $50\\text{ Hz}$).`, [
        { text: `Máy biến áp này là máy ${s1 ? 'tăng áp' : 'hạ áp'}.`, answer: s1 },
        { text: `Điện áp hiệu dụng hai đầu cuộn thứ cấp để hở là $U_2=${s2 ? U2 : U1 / 2}\\text{ V}$.`, answer: s2 },
        { text: `Tần số dòng điện ở cuộn thứ cấp bằng $${s3 ? 50 : 100}\\text{ Hz}$.`, answer: s3 },
        { text: `Máy biến áp hoạt động được với dòng điện không đổi của pin (${s4 ? 'sai' : 'đúng'}).`, answer: !s4 }
      ], `$N_2>N_1$ nên là máy tăng áp ($U_2=${U2}\\text{ V}$); máy biến áp giữ nguyên tần số $50\\text{ Hz}$ và chỉ hoạt động với dòng xoay chiều.`, 'ch3_ac');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const dm = pick(rng, [0.095, 0.098, 0.1]), Elk = roundN(dm * 931.5, 2), Elkr = roundN(Elk / 12, 2);
      const s1 = rng() > 0.45, s2 = rng() > 0.4, s3 = rng() > 0.5, s4 = rng() > 0.45;
      return makeTfQ(id, n, 'Năng lượng liên kết hạt nhân', `Xét hạt nhân $^{12}_{6}\\text{C}$ có độ hụt khối $\\Delta m=${dm}\\text{ amu}$ ($1\\text{ amu}\\cdot c^2=931,5\\text{ MeV}$).`, [
        { text: `Hạt nhân gồm 6 proton và $${s1 ? 6 : 12}$ neutron.`, answer: s1 },
        { text: `Năng lượng liên kết $E_{\\text{lk}}=${s2 ? fmtNum(Elk, 2) : fmtNum(Elk + 10, 2)}\\text{ MeV}$.`, answer: s2 },
        { text: `Năng lượng liên kết riêng xấp xỉ $${s3 ? fmtNum(Elkr, 2) : fmtNum(Elk, 2)}\\text{ MeV/nucleon}$.`, answer: s3 },
        { text: `Hạt nhân có $E_{\\text{lkr}}$ càng ${s4 ? 'lớn' : 'nhỏ'} thì càng bền vững.`, answer: s4 }
      ], `Số neutron $6$, $E_{\\text{lk}}=${fmtNum(Elk, 2)}\\text{ MeV}$, $E_{\\text{lkr}}=${fmtNum(Elkr, 2)}\\text{ MeV/nucleon}$.`, 'ch4_hatnhan');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const m0 = pick(rng, [40, 80, 120]), T = pick(rng, [5, 10]);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Định luật phóng xạ', `Một mẫu chất phóng xạ có khối lượng ban đầu $m_0=${m0}\\text{ g}$ và chu kì bán rã $T=${T}$ ngày.`, [
        { text: `Sau thời gian $t=${T}$ ngày, khối lượng còn lại bằng $${s1 ? m0 / 2 : m0 / 4}\\text{ g}$.`, answer: s1 },
        { text: `Sau thời gian $t=${2 * T}$ ngày, khối lượng bị phân rã bằng $${s2 ? (3 * m0) / 4 : m0 / 4}\\text{ g}$.`, answer: s2 },
        { text: `Quá trình phóng xạ ${s3 ? 'có tính tự phát, không phụ thuộc nhiệt độ, áp suất ngoài' : 'dừng lại hoàn toàn nếu làm lạnh'}.`, answer: s3 },
        { text: `Số hạt nhân còn lại giảm theo quy luật hàm số mũ $N(t)=N_0\\cdot 2^{-t/T}$ (${s4 ? 'đúng' : 'sai'}).`, answer: s4 }
      ], `Sau $1T$ còn $m_0/2=${m0 / 2}\\text{ g}$; sau $2T$ còn $m_0/4$, tức đã phân rã $\\frac{3}{4}m_0=${(3 * m0) / 4}\\text{ g}$.`, 'ch4_hatnhan');
    }),
    g('ch0_song', (rng, id, n) => {
      const A = pick(rng, [4, 6, 8]), f = pick(rng, [2, 5]);
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Dao động điều hòa', `Một vật dao động điều hòa theo phương trình $x=${A}\\cos(${2 * f}\\pi t)\\text{ (cm)}$ ($t$ tính bằng giây).`, [
        { text: `Biên độ dao động là $A=${s1 ? A : 2 * A}\\text{ cm}$.`, answer: s1 },
        { text: `Tần số dao động của vật là $f=${s2 ? f : 2 * f}\\text{ Hz}$.`, answer: s2 },
        { text: `Tại thời điểm $t=0$, li độ của vật bằng $${s3 ? A : 0}\\text{ cm}$.`, answer: s3 },
        { text: `Vận tốc của vật đạt độ lớn cực đại khi qua ${s4 ? 'vị trí cân bằng' : 'hai vị trí biên'}.`, answer: s4 }
      ], `Ta có $A=${A}\\text{ cm}$, $\\omega=${2 * f}\\pi \\Rightarrow f=${f}\\text{ Hz}$, $x(0)=${A}\\cos 0=${A}\\text{ cm}$, $v_{\\max}$ tại VTCB.`, 'ch0_song');
    }),
    g('ch0_song', (rng, id, n) => {
      const lam = pick(rng, [2, 4]), f = pick(rng, [5, 10]), v = lam * f;
      const s1 = rng() > 0.45, s2 = rng() > 0.5, s3 = rng() > 0.4, s4 = rng() > 0.5;
      return makeTfQ(id, n, 'Sóng cơ & Giao thoa', `Một sóng cơ hình sin lan truyền trên mặt nước với bước sóng $\\lambda=${lam}\\text{ cm}$ và tần số $f=${f}\\text{ Hz}$.`, [
        { text: `Tốc độ truyền sóng bằng $v=${s1 ? v : v * 2}\\text{ cm/s}$.`, answer: s1 },
        { text: `Chu kì của sóng bằng $T=${s2 ? fmtNum(1 / f, 2) : fmtNum(f, 1)}\\text{ s}$.`, answer: s2 },
        { text: `Hai điểm gần nhau nhất trên cùng phương truyền dao động cùng pha cách nhau $${s3 ? lam : lam / 2}\\text{ cm}$.`, answer: s3 },
        { text: `Sóng âm truyền trong không khí là sóng ${s4 ? 'dọc' : 'ngang'}.`, answer: s4 }
      ], `$v=\\lambda f=${v}\\text{ cm/s}$, $T=1/f=${fmtNum(1 / f, 2)}\\text{ s}$, bước sóng $\\lambda=${lam}\\text{ cm}$.`, 'ch0_song');
    })
  ];

  const PHYS_SHORT_GEN = [
    // ch1_nhiet
    g('ch1_nhiet', (rng, id, n) => {
      const m = pick(rng, [1, 2, 3]), dt = randInt(rng, 25, 60), QkJ = roundN((m * 4200 * dt) / 1000, 1);
      return makeShortQ(id, n, 'Vật lí nhiệt',
        `Tính nhiệt lượng (theo kJ) cần để đun nóng $${m}\\text{ kg}$ nước ($c=4200\\text{ J/(kg.K)}$) tăng thêm $${dt}^\\circ\\text{C}$.`,
        fmtNum(QkJ, 1), buildShortAccepted(QkJ, 1),
        `$Q=mc\\Delta t=${m}\\cdot 4200\\cdot ${dt}=${fmtNum(QkJ, 1)}\\text{ kJ}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const m1 = pick(rng, [1, 2]), t1 = randInt(rng, 20, 30), t2 = t1 + pick(rng, [20, 40, 60]);
      const tEq = (t1 + t2) / 2;
      return makeShortQ(id, n, 'Cân bằng nhiệt',
        `Pha $${m1}\\text{ kg}$ nước ở $${t1}^\\circ\\text{C}$ với $${m1}\\text{ kg}$ nước ở $${t2}^\\circ\\text{C}$ (bỏ qua trao đổi nhiệt với bình). Tính nhiệt độ cân bằng ($^\\circ\\text{C}$).`,
        String(tEq), buildShortAccepted(tEq, 1),
        `Hai khối lượng nước bằng nhau nên $t=\\frac{t_1+t_2}{2}=\\frac{${t1}+${t2}}{2}=${tEq}^\\circ\\text{C}$.`, 'ch1_nhiet');
    }),
    g('ch1_nhiet', (rng, id, n) => {
      const Q = randInt(rng, 60, 150), A = randInt(rng, 20, 50), dU = Q - A;
      return makeShortQ(id, n, 'Nguyên lí I Nhiệt động lực học',
        `Truyền nhiệt lượng $${Q}\\text{ J}$ cho khối khí, khí nở ra thực hiện công $${A}\\text{ J}$. Tính độ biến thiên nội năng $\\Delta U$ (đơn vị J).`,
        String(dU), buildShortAccepted(dU, 1),
        `$\\Delta U=Q+A=${Q}-${A}=${dU}\\text{ J}$.`, 'ch1_nhiet');
    }),
    // ch2_khi
    g('ch2_khi', (rng, id, n) => {
      const p1 = randInt(rng, 2, 5), V1 = randInt(rng, 3, 8), V2 = randInt(rng, 1, 2), p2 = roundN((p1 * V1) / V2, 2);
      return makeShortQ(id, n, 'Khí lí tưởng - Boyle',
        `Nén đẳng nhiệt khối khí từ thể tích $${V1}\\text{ lít}$ (áp suất $${p1}\\text{ atm}$) xuống còn $${V2}\\text{ lít}$. Tính áp suất lúc sau (atm).`,
        fmtNum(p2, 2), buildShortAccepted(p2, 2),
        `$p_2=\\frac{p_1V_1}{V_2}=\\frac{${p1}\\cdot${V1}}{${V2}}=${fmtNum(p2, 2)}\\text{ atm}$.`, 'ch2_khi');
    }),
    g('ch2_khi', (rng, id, n) => {
      const V1 = randInt(rng, 2, 6), T1 = 300, T2 = pick(rng, [450, 600]), V2 = roundN((V1 * T2) / T1, 1);
      return makeShortQ(id, n, 'Khí lí tưởng - Charles',
        `Nung đẳng áp lượng khí có thể tích $${V1}\\text{ lít}$ ở $300\\text{ K}$ đến $T_2=${T2}\\text{ K}$. Tính thể tích sau (lít).`,
        fmtNum(V2, 1), buildShortAccepted(V2, 1),
        `$V_2=V_1\\frac{T_2}{T_1}=${V1}\\cdot\\frac{${T2}}{300}=${fmtNum(V2, 1)}\\text{ lít}$.`, 'ch2_khi');
    }),
    g('ch2_khi', (rng, id, n) => {
      const p1 = randInt(rng, 2, 5), T1 = 300, T2 = 600, p2 = p1 * 2;
      return makeShortQ(id, n, 'Khí lí tưởng - Đẳng tích',
        `Bình kín chứa khí ở $27^\\circ\\text{C}$, áp suất $${p1}\\text{ atm}$. Nung đẳng tích lên $327^\\circ\\text{C}$ thì áp suất khí bằng bao nhiêu atm?`,
        String(p2), buildShortAccepted(p2, 1),
        `$T_1=300\\text{ K}, T_2=600\\text{ K} \\Rightarrow p_2=2p_1=${p2}\\text{ atm}$.`, 'ch2_khi');
    }),
    // ch3_tu
    g('ch3_tu', (rng, id, n) => {
      const B = pick(rng, [0.25, 0.5, 0.8]), I = randInt(rng, 2, 8), L = pick(rng, [0.4, 0.5, 1]), F = roundN(B * I * L, 2);
      return makeShortQ(id, n, 'Từ trường - Lực từ',
        `Đoạn dây dài $${L}\\text{ m}$ mang dòng $${I}\\text{ A}$ đặt vuông góc từ trường đều $B=${B}\\text{ T}$. Tính độ lớn lực từ (N).`,
        fmtNum(F, 2), buildShortAccepted(F, 2),
        `$F=BIL=${B}\\cdot${I}\\cdot${L}=${fmtNum(F, 2)}\\text{ N}$.`, 'ch3_tu');
    }),
    g('ch3_tu', (rng, id, n) => {
      const N = pick(rng, [100, 200]), dPhi = pick(rng, [0.02, 0.03, 0.05]), dt = pick(rng, [0.1, 0.2]), ec = roundN((N * dPhi) / dt, 1);
      return makeShortQ(id, n, 'Cảm ứng điện từ',
        `Khung dây $${N}$ vòng có từ thông qua mỗi vòng giảm đều một lượng $${dPhi}\\text{ Wb}$ trong $${dt}\\text{ s}$. Tính độ lớn suất điện động cảm ứng (V).`,
        fmtNum(ec, 1), buildShortAccepted(ec, 1),
        `$|e_c|=N\\frac{\\Delta\\Phi}{\\Delta t}=${N}\\cdot\\frac{${dPhi}}{${dt}}=${fmtNum(ec, 1)}\\text{ V}$.`, 'ch3_tu');
    }),
    g('ch3_tu', (rng, id, n) => {
      const N = pick(rng, [50, 100]), B = pick(rng, [0.4, 0.5]), S = pick(rng, [0.02, 0.04]), phi = roundN(N * B * S, 2);
      return makeShortQ(id, n, 'Từ thông',
        `Khung dây $${N}$ vòng diện tích $S=${S}\\text{ m}^2$ đặt vuông góc cảm ứng từ $B=${B}\\text{ T}$. Tính từ thông tổng qua khung (Wb).`,
        fmtNum(phi, 2), buildShortAccepted(phi, 2),
        `$\\Phi=NBS=${N}\\cdot${B}\\cdot${S}=${fmtNum(phi, 2)}\\text{ Wb}$.`, 'ch3_tu');
    }),
    // ch3_ac
    g('ch3_ac', (rng, id, n) => {
      const N1 = pick(rng, [100, 200]), k = pick(rng, [2, 3, 4]), N2 = N1 * k, U1 = pick(rng, [110, 220]), U2 = U1 * k;
      return makeShortQ(id, n, 'Máy biến áp',
        `Máy biến áp lí tưởng có $N_1=${N1}$ vòng, $N_2=${N2}$ vòng, đặt $U_1=${U1}\\text{ V}$. Tính điện áp hiệu dụng $U_2$ để hở (V).`,
        String(U2), buildShortAccepted(U2, 1),
        `$U_2=U_1\\frac{N_2}{N_1}=${U1}\\cdot${k}=${U2}\\text{ V}$.`, 'ch3_ac');
    }),
    g('ch3_ac', (rng, id, n) => {
      const I = pick(rng, [2, 3, 4]), R = pick(rng, [10, 25, 50]), P = I * I * R;
      return makeShortQ(id, n, 'Công suất xoay chiều',
        `Cho dòng điện xoay chiều có giá trị hiệu dụng $I=${I}\\text{ A}$ qua điện trở $R=${R}\\,\\Omega$. Tính công suất tỏa nhiệt (W).`,
        String(P), buildShortAccepted(P, 1),
        `$P=I^2R=${I}^2\\cdot${R}=${P}\\text{ W}$.`, 'ch3_ac');
    }),
    g('ch3_ac', (rng, id, n) => {
      const f = pick(rng, [25, 50, 100]), Tms = 1000 / f;
      return makeShortQ(id, n, 'Dòng điện xoay chiều',
        `Một dòng điện xoay chiều có tần số $f=${f}\\text{ Hz}$. Tính chu kì $T$ của dòng điện theo đơn vị mili-giây (ms).`,
        String(Tms), buildShortAccepted(Tms, 1),
        `$T=\\frac{1}{f}=\\frac{1000}{${f}}=${Tms}\\text{ ms}$.`, 'ch3_ac');
    }),
    // ch4_hatnhan
    g('ch4_hatnhan', (rng, id, n) => {
      const m0 = pick(rng, [24, 48, 64, 96]), k = pick(rng, [2, 3]), rem = roundN(m0 / Math.pow(2, k), 2);
      return makeShortQ(id, n, 'Vật lí hạt nhân',
        `Ban đầu có $${m0}\\text{ g}$ đồng vị phóng xạ. Sau $${k}$ chu kì bán rã, khối lượng còn lại bao nhiêu gam?`,
        fmtNum(rem, 2), buildShortAccepted(rem, 2),
        `$m=\\frac{m_0}{2^{${k}}}=\\frac{${m0}}{${Math.pow(2, k)}}=${fmtNum(rem, 2)}\\text{ g}$.`, 'ch4_hatnhan');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const dm = pick(rng, [0.1, 0.2, 0.4]), Elk = roundN(dm * 931.5, 1);
      return makeShortQ(id, n, 'Năng lượng liên kết',
        `Một hạt nhân có độ hụt khối $\\Delta m=${dm}\\text{ amu}$ ($1\\text{ amu}\\cdot c^2=931,5\\text{ MeV}$). Tính năng lượng liên kết của hạt nhân (MeV).`,
        fmtNum(Elk, 1), buildShortAccepted(Elk, 1),
        `$E_{\\text{lk}}=\\Delta m\\cdot 931,5=${dm}\\cdot 931,5=${fmtNum(Elk, 1)}\\text{ MeV}$.`, 'ch4_hatnhan');
    }),
    g('ch4_hatnhan', (rng, id, n) => {
      const Z = pick(rng, [11, 13, 19, 27, 92]), A = Z * 2 + pick(rng, [1, 2, 5]), neut = A - Z;
      return makeShortQ(id, n, 'Cấu tạo hạt nhân',
        `Một hạt nhân nguyên tử có kí hiệu $^{${A}}_{${Z}}X$. Hạt nhân này chứa bao nhiêu hạt neutron?`,
        String(neut), [String(neut)],
        `Số neutron $N=A-Z=${A}-${Z}=${neut}$.`, 'ch4_hatnhan');
    }),
    // ch0_song
    g('ch0_song', (rng, id, n) => {
      const v = pick(rng, [120, 160, 200, 240]), f = pick(rng, [10, 20, 40]), lam = v / f;
      return makeShortQ(id, n, 'Sóng cơ',
        `Một sóng cơ truyền với tốc độ $v=${v}\\text{ cm/s}$ và tần số $f=${f}\\text{ Hz}$. Tính bước sóng $\\lambda$ (cm).`,
        fmtNum(lam, 1), buildShortAccepted(lam, 1),
        `$\\lambda=\\frac{v}{f}=\\frac{${v}}{${f}}=${fmtNum(lam, 1)}\\text{ cm}$.`, 'ch0_song');
    }),
    g('ch0_song', (rng, id, n) => {
      const w = pick(rng, [5, 10, 20]), A = randInt(rng, 2, 6), vmax = w * A;
      return makeShortQ(id, n, 'Dao động điều hòa',
        `Vật dao động điều hòa với $\\omega=${w}\\text{ rad/s}$ và biên độ $A=${A}\\text{ cm}$. Tính tốc độ cực đại (cm/s).`,
        String(vmax), buildShortAccepted(vmax, 1),
        `$v_{\\max}=\\omega A=${w}\\cdot${A}=${vmax}\\text{ cm/s}$.`, 'ch0_song');
    }),
    g('ch0_song', (rng, id, n) => {
      const A = randInt(rng, 3, 9), k = randInt(rng, 2, 4), S = 4 * A * k;
      return makeShortQ(id, n, 'Quãng đường dao động',
        `Vật dao động điều hòa với biên độ $A=${A}\\text{ cm}$. Tính quãng đường vật đi được trong $${k}$ chu kì (cm).`,
        String(S), buildShortAccepted(S, 1),
        `Mỗi chu kì vật đi được $4A$, vậy trong $${k}$ chu kì đi được $S=${k}\\cdot 4\\cdot${A}=${S}\\text{ cm}$.`, 'ch0_song');
    })
  ];

  // --------------------------------------------------------------------------
  // CHEMISTRY PARAMETRIC GENERATORS (9 CHAPTERS)
  // --------------------------------------------------------------------------
  const CHEM_MCQ_GEN = [
    g('ester', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.15, 0.2, 0.25, 0.3]), mEster = roundN(mol * 88, 2), mSalt = roundN(mol * 82, 2);
      return makeMcqFromValues(rng, id, n, 'Ester - Lipid',
        `Xà phòng hóa hoàn toàn $${fmtNum(mEster, 2)}\\text{ g}$ ethyl acetate ($M=88$) bằng $\\text{NaOH}$ dư, thu được khối lượng muối $\\text{CH}_3\\text{COONa}$ ($M=82$) là`,
        `$${fmtNum(mSalt, 2)}\\text{ g}$`, [`$${fmtNum(roundN(mol * 46, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mSalt * 2, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mol * 68, 2), 2)}\\text{ g}$`],
        `$n_{\\text{ester}}=${mol}\\text{ mol} \\Rightarrow m_{\\text{CH}_3\\text{COONa}}=${mol}\\cdot 82=${fmtNum(mSalt, 2)}\\text{ g}$.`, 'ester');
    }),
    g('carbo', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.2, 0.25, 0.5]), mGlu = roundN(mol * 180, 1), mAg = roundN(mol * 2 * 108, 1);
      return makeMcqFromValues(rng, id, n, 'Carbohydrate',
        `Cho $${fmtNum(mGlu, 1)}\\text{ g}$ glucose ($M=180$) tác dụng hết với thuốc thử Tollens dư. Khối lượng $\\text{Ag}=108$ kết tủa là`,
        `$${fmtNum(mAg, 1)}\\text{ g}$`, [`$${fmtNum(roundN(mAg / 2, 1), 1)}\\text{ g}$`, `$${fmtNum(roundN(mAg * 2, 1), 1)}\\text{ g}$`, `$${fmtNum(roundN(mAg + 10.8, 1), 1)}\\text{ g}$`],
        `1 mol glucose tạo 2 mol Ag $\\Rightarrow m_{\\text{Ag}}=${roundN(2 * mol, 2)}\\cdot 108=${fmtNum(mAg, 1)}\\text{ g}$.`, 'carbo');
    }),
    g('carbo', (rng, id, n) => {
      const mol = pick(rng, [0.2, 0.4, 0.5, 1]), H = pick(rng, [50, 60, 80]), mEth = roundN(mol * 2 * (H / 100) * 46, 2), mGlu = roundN(mol * 180, 1);
      return makeMcqFromValues(rng, id, n, 'Carbohydrate - Lên men',
        `Lên men $${fmtNum(mGlu, 1)}\\text{ g}$ glucose ($M=180$) thành ethanol ($M=46$) hiệu suất $${H}\\%$. Khối lượng ethanol thu được là`,
        `$${fmtNum(mEth, 2)}\\text{ g}$`, [`$${fmtNum(roundN(mol * 2 * 46, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mEth / 2, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mEth * 1.25, 2), 2)}\\text{ g}$`],
        `$n_{\\text{ethanol}}=2\\cdot${mol}\\cdot${H / 100}=${roundN(2 * mol * H / 100, 3)}\\text{ mol} \\Rightarrow m=${fmtNum(mEth, 2)}\\text{ g}$.`, 'carbo');
    }),
    g('amine', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.2, 0.3, 0.4]), mGly = roundN(mol * 75, 2), mSalt = roundN(mol * 111.5, 2);
      return makeMcqFromValues(rng, id, n, 'Amino acid - Peptide',
        `Cho $${fmtNum(mGly, 2)}\\text{ g}$ glycine ($M=75$) tác dụng hết với $\\text{HCl}$ dư. Khối lượng muối ($M=111,5$) thu được là`,
        `$${fmtNum(mSalt, 2)}\\text{ g}$`, [`$${fmtNum(roundN(mol * 97, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mSalt + 3.65, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mol * 125.5, 2), 2)}\\text{ g}$`],
        `$n_{\\text{Gly}}=${mol}\\text{ mol} \\Rightarrow m_{\\text{muối}}=${mol}\\cdot 111,5=${fmtNum(mSalt, 2)}\\text{ g}$.`, 'amine');
    }),
    g('pin', (rng, id, n) => {
      const pair = pick(rng, [
        { a: 'Zn^{2+}/Zn', ea: -0.76, c: 'Cu^{2+}/Cu', ec: 0.34, name: 'Zn-Cu' },
        { a: 'Fe^{2+}/Fe', ea: -0.44, c: 'Cu^{2+}/Cu', ec: 0.34, name: 'Fe-Cu' },
        { a: 'Zn^{2+}/Zn', ea: -0.76, c: 'Ag^{+}/Ag', ec: 0.80, name: 'Zn-Ag' },
        { a: 'Cu^{2+}/Cu', ea: 0.34, c: 'Ag^{+}/Ag', ec: 0.80, name: 'Cu-Ag' },
        { a: 'Mg^{2+}/Mg', ea: -2.37, c: 'Cu^{2+}/Cu', ec: 0.34, name: 'Mg-Cu' }
      ]);
      const Epin = roundN(pair.ec - pair.ea, 2);
      return makeMcqFromValues(rng, id, n, 'Pin điện hóa',
        `Cho $E^\\circ(${pair.a})=${pair.ea}\\text{ V}$ và $E^\\circ(${pair.c})=${pair.ec}\\text{ V}$. Sức điện động chuẩn pin Galvani ${pair.name} là`,
        `$${fmtNum(Epin, 2)}\\text{ V}$`,
        [`$${fmtNum(roundN(Math.abs(pair.ec + pair.ea), 2), 2)}\\text{ V}$`, `$${fmtNum(roundN(Epin / 2, 2), 2)}\\text{ V}$`, `$${fmtNum(roundN(Epin + 0.4, 2), 2)}\\text{ V}$`],
        `$E^\\circ_{\\text{pin}}=E^\\circ_{\\text{cathode}}-E^\\circ_{\\text{anode}}=${pair.ec}-(${pair.ea})=${fmtNum(Epin, 2)}\\text{ V}$.`, 'pin');
    }),
    g('dienphan', (rng, id, n) => {
      const I = pick(rng, [2, 5, 10]), t = pick(rng, [965, 1930, 3860]), ne = roundN((I * t) / 96500, 3), mCu = roundN((ne / 2) * 64, 2);
      return makeMcqFromValues(rng, id, n, 'Điện phân',
        `Điện phân dung dịch $\\text{CuSO}_4$ dư (điện cực trơ), $I=${I}\\text{ A}$ trong $t=${t}\\text{ s}$ ($F=96500, \\text{Cu}=64$). Khối lượng đồng bám cathode là`,
        `$${fmtNum(mCu, 2)}\\text{ g}$`, [`$${fmtNum(roundN(mCu * 2, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mCu / 2, 2), 2)}\\text{ g}$`, `$${fmtNum(roundN(mCu + 1.6, 2), 2)}\\text{ g}$`],
        `$n_e=It/F=${ne}\\text{ mol} \\Rightarrow m_{\\text{Cu}}=\\frac{${ne}}{2}\\cdot 64=${fmtNum(mCu, 2)}\\text{ g}$.`, 'dienphan');
    }),
    g('kimloai', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.2, 0.3, 0.5]), mFe = roundN(mol * 56, 1), V = roundN(mol * 24.79, 2);
      return makeMcqFromValues(rng, id, n, 'Đại cương Kim loại',
        `Hòa tan hết $${fmtNum(mFe, 1)}\\text{ g}$ sắt ($\\text{Fe}=56$) vào dung dịch $\\text{HCl}$ dư thu được bao nhiêu lít $\\text{H}_2$ (đkc, $V_m=24,79\\text{ L/mol}$)?`,
        `$${fmtNum(V, 2)}\\text{ lít}$`, [`$${fmtNum(roundN(V * 1.5, 2), 2)}\\text{ lít}$`, `$${fmtNum(roundN(V / 2, 2), 2)}\\text{ lít}$`, `$${fmtNum(roundN(mol * 22.4, 2), 2)}\\text{ lít}$`],
        `$n_{\\text{H}_2}=n_{\\text{Fe}}=${mol}\\text{ mol} \\Rightarrow V=${mol}\\cdot 24,79=${fmtNum(V, 2)}\\text{ lít}$.`, 'kimloai');
    })
  ];

  const CHEM_SHORT_GEN = [
    g('ester', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.2, 0.25, 0.5]), mEster = roundN(mol * 74, 2), mSalt = roundN(mol * 68, 2);
      return makeShortQ(id, n, 'Ester - Lipid',
        `Thủy phân hoàn toàn $${fmtNum(mEster, 2)}\\text{ g}$ ethyl formate ($\\text{HCOOC}_2\\text{H}_5$, $M=74$) trong $\\text{NaOH}$ dư. Tính khối lượng muối $\\text{HCOONa}$ ($M=68$) thu được (gam).`,
        fmtNum(mSalt, 2), buildShortAccepted(mSalt, 2),
        `$n_{\\text{ester}}=${mol}\\text{ mol} \\Rightarrow m_{\\text{HCOONa}}=${mol}\\cdot 68=${fmtNum(mSalt, 2)}\\text{ g}$.`, 'ester');
    }),
    g('ester', (rng, id, n) => {
      const c = pick(rng, [{ f: 'C_3H_6O_2', cnt: 2 }, { f: 'C_4H_8O_2', cnt: 4 }]);
      return makeShortQ(id, n, 'Đồng phân Ester',
        `Có bao nhiêu đồng phân cấu tạo ester đơn chức ứng với công thức phân tử $\\text{${c.f}}$?`,
        String(c.cnt), [String(c.cnt)],
        c.cnt === 2
          ? `Ester $\\text{C}_3\\text{H}_6\\text{O}_2$ gồm $\\text{HCOOC}_2\\text{H}_5$ và $\\text{CH}_3\\text{COOCH}_3$ (2 đồng phân).`
          : `Ester $\\text{C}_4\\text{H}_8\\text{O}_2$ có 4 đồng phân: $\\text{HCOOC}_3\\text{H}_7$ (2 đp), $\\text{CH}_3\\text{COOC}_2\\text{H}_5$, $\\text{C}_2\\text{H}_5\\text{COOCH}_3$.`, 'ester');
    }),
    g('pin', (rng, id, n) => {
      const pair = pick(rng, [
        { a: 'Zn', ea: -0.76, c: 'Cu', ec: 0.34 },
        { a: 'Fe', ea: -0.44, c: 'Ag', ec: 0.80 },
        { a: 'Ni', ea: -0.26, c: 'Cu', ec: 0.34 },
        { a: 'Mg', ea: -2.37, c: 'Zn', ec: -0.76 }
      ]);
      const Epin = roundN(pair.ec - pair.ea, 2);
      return makeShortQ(id, n, 'Pin điện hóa',
        `Cho $E^\\circ(${pair.a}^{2+}/${pair.a})=${pair.ea}\\text{ V}$ và $E^\\circ(${pair.c})=${pair.ec}\\text{ V}$. Tính sức điện động chuẩn pin ${pair.a}–${pair.c} (V).`,
        fmtNum(Epin, 2), buildShortAccepted(Epin, 2),
        `$E^\\circ_{\\text{pin}}=${pair.ec}-(${pair.ea})=${fmtNum(Epin, 2)}\\text{ V}$.`, 'pin');
    }),
    g('amine', (rng, id, n) => {
      const mol = pick(rng, [0.1, 0.2, 0.3]), mAla = roundN(mol * 89, 2), mSalt = roundN(mol * 111, 2);
      return makeShortQ(id, n, 'Amino acid',
        `Cho $${fmtNum(mAla, 2)}\\text{ g}$ alanine ($M=89$) tác dụng vừa đủ $\\text{NaOH}$. Tính khối lượng muối ($M=111$) thu được (gam).`,
        fmtNum(mSalt, 2), buildShortAccepted(mSalt, 2),
        `$n_{\\text{Ala}}=${mol}\\text{ mol} \\Rightarrow m_{\\text{muối}}=${mol}\\cdot 111=${fmtNum(mSalt, 2)}\\text{ g}$.`, 'amine');
    }),
    g('dienphan', (rng, id, n) => {
      const ne = pick(rng, [0.2, 0.4, 0.6]), mAg = roundN(ne * 108, 1);
      return makeShortQ(id, n, 'Điện phân',
        `Điện phân dung dịch $\\text{AgNO}_3$ với lượng điện tích trao đổi $n_e=${ne}\\text{ mol}$ ($\\text{Ag}=108$). Tính khối lượng bạc bám vào cathode (gam).`,
        fmtNum(mAg, 1), buildShortAccepted(mAg, 1),
        `$\\text{Ag}^++e\\to\\text{Ag} \\Rightarrow m_{\\text{Ag}}=${ne}\\cdot 108=${fmtNum(mAg, 1)}\\text{ g}$.`, 'dienphan');
    }),
    g('carbo', (rng, id, n) => {
      const mol = pick(rng, [0.5, 1, 2]), mGlu = mol * 180, mEth = mol * 92;
      return makeShortQ(id, n, 'Carbohydrate',
        `Lên men $${mGlu}\\text{ g}$ glucose ($M=180$) hiệu suất $100\\%$ thu được bao nhiêu gam ethanol ($\\text{C}_2\\text{H}_5\\text{OH}, M=46$)?`,
        String(mEth), buildShortAccepted(mEth, 1),
        `$n_{\\text{glucose}}=${mol} \\Rightarrow n_{\\text{ethanol}}=2\\cdot${mol}=${2 * mol}\\text{ mol} \\Rightarrow m=${mEth}\\text{ g}$.`, 'carbo');
    })
  ];

  // --------------------------------------------------------------------------
  // BIOLOGY PARAMETRIC GENERATORS
  // --------------------------------------------------------------------------
  const BIO_MCQ_GEN = [
    g('dtpt', (rng, id, n) => {
      const N = pick(rng, [1200, 1800, 2400, 3000]), pctA = pick(rng, [20, 25, 30]);
      const A = Math.round((N * pctA) / 100), G = N / 2 - A, H = 2 * A + 3 * G;
      return makeMcqFromValues(rng, id, n, 'Di truyền phân tử',
        `Đoạn DNA mạch kép có $${N}$ nucleotide, loại A chiếm $${pctA}\\%$. Số liên kết hydro của đoạn DNA là`,
        `${H}`, [`${2 * G + 3 * A}`, `${N + A}`, `${H + 120}`],
        `$A=${A}, G=${G} \\Rightarrow H=2A+3G=${H}$.`, 'dtpt');
    }),
    g('dtpt', (rng, id, n) => {
      const N = pick(rng, [1200, 1800, 2400, 3000]), L = (N / 2) * 3.4;
      return makeMcqFromValues(rng, id, n, 'Cấu trúc DNA',
        `Một gene có tổng số $${N}$ nucleotide. Chiều dài của gene bằng bao nhiêu $\\text{\\AA}$?`,
        `$${L}\\,\\text{\\AA}$`, [`$${L * 2}\\,\\text{\\AA}$`, `$${L / 2}\\,\\text{\\AA}$`, `$${N * 3}\\,\\text{\\AA}$`],
        `$L=\\frac{N}{2}\\cdot 3,4=${L}\\,\\text{\\AA}$.`, 'dtpt');
    }),
    g('dtpt', (rng, id, n) => {
      const k = randInt(rng, 2, 5), cnt = Math.pow(2, k);
      return makeMcqFromValues(rng, id, n, 'Nhân đôi DNA',
        `Một phân tử DNA mẹ nhân đôi $${k}$ lần liên tiếp tạo ra tổng số bao nhiêu phân tử DNA con?`,
        `${cnt}`, [`${2 * k}`, `${cnt - 2}`, `${cnt * 2}`],
        `Sau $k$ lần nhân đôi tạo $2^k=2^{${k}}=${cnt}$ DNA con.`, 'dtpt');
    }),
    g('mendel', (rng, id, n) => {
      const nHet = randInt(rng, 2, 5), gam = Math.pow(2, nHet);
      return makeMcqFromValues(rng, id, n, 'Quy luật phân li độc lập',
        `Cá thể dị hợp về $${nHet}$ cặp gene nằm trên $${nHet}$ cặp NST tương đồng khác nhau khi giảm phân tạo tối đa bao nhiêu loại giao tử?`,
        `${gam}`, [`${2 * nHet}`, `${gam * 2}`, `${Math.pow(3, nHet)}`],
        `Số loại giao tử tối đa $=2^n=2^{${nHet}}=${gam}$.`, 'mendel');
    }),
    g('quanthe', (rng, id, n) => {
      const p = pick(rng, [0.2, 0.3, 0.4, 0.6, 0.7, 0.8]), q = roundN(1 - p, 2), het = roundN(2 * p * q, 2);
      return makeMcqFromValues(rng, id, n, 'Di truyền quần thể',
        `Quần thể cân bằng Hardy-Weinberg có tần số allele $A$ là $p=${p}$. Tần số kiểu gene dị hợp $Aa$ là`,
        `${fmtNum(het, 2)}`, [`${fmtNum(roundN(p * p, 2), 2)}`, `${fmtNum(roundN(q * q, 2), 2)}`, `${fmtNum(roundN(p * q, 2), 2)}`],
        `$q=1-${p}=${q} \\Rightarrow Aa=2pq=${fmtNum(het, 2)}$.`, 'quanthe');
    })
  ];

  const BIO_SHORT_GEN = [
    g('dtpt', (rng, id, n) => {
      const N = pick(rng, [900, 1200, 1500, 1800, 2400]), aa = N / 6 - 2;
      return makeShortQ(id, n, 'Dịch mã - Protein',
        `Một gene nhân sơ có $${N}$ nucleotide phiên mã và dịch mã. Số amino acid trong chuỗi polypeptide hoàn chỉnh (đã cắt mở đầu) là bao nhiêu?`,
        String(aa), [String(aa)],
        `$\\frac{N}{6}-2=\\frac{${N}}{6}-2=${aa}$.`, 'dtpt');
    }),
    g('quanthe', (rng, id, n) => {
      const p = pick(rng, [0.3, 0.4, 0.6, 0.7]), q = roundN(1 - p, 2), aa = roundN(q * q, 2);
      return makeShortQ(id, n, 'Di truyền quần thể',
        `Quần thể cân bằng có tần số allele trội $p(A)=${p}$. Tính tần số kiểu gene $aa$.`,
        fmtNum(aa, 2), buildShortAccepted(aa, 2),
        `$q=1-${p}=${q} \\Rightarrow aa=q^2=${fmtNum(aa, 2)}$.`, 'quanthe');
    }),
    g('hesinhthai', (rng, id, n) => {
      const e1 = pick(rng, [10000, 20000, 50000]), eff = 10, e2 = (e1 * eff) / 100;
      return makeShortQ(id, n, 'Hệ sinh thái',
        `Sinh vật sản xuất tích lũy $${e1}\\text{ kcal}$. Hiệu suất sinh thái sang tiêu thụ bậc 1 là $${eff}\\%$. Tính năng lượng ở tiêu thụ bậc 1 (kcal).`,
        String(e2), [String(e2)],
        `$10\\%\\cdot ${e1}=${e2}\\text{ kcal}$.`, 'hesinhthai');
    })
  ];

  // --------------------------------------------------------------------------
  // GEOGRAPHY & INFORMATICS PARAMETRIC GENERATORS
  // --------------------------------------------------------------------------
  const GEO_SHORT_GEN = [
    g('dancu', (rng, id, n) => {
      const pop = pick(rng, [98.5, 100.3, 101.2]), area = 331.3, dens = Math.round((pop * 1e6) / (area * 1e3));
      return makeShortQ(id, n, 'Địa lí Dân cư',
        `Dân số Việt Nam một năm là $${pop}$ triệu người, diện tích $${area}$ nghìn $\\text{km}^2$. Tính mật độ dân số (người/$\\text{km}^2$, làm tròn hàng đơn vị).`,
        String(dens), [String(dens)],
        `$D=\\frac{${pop}\\cdot 10^6}{${area}\\cdot 10^3}\\approx ${dens}\\text{ người/km}^2$.`, 'dancu');
    }),
    g('nonglamngu', (rng, id, n) => {
      const sl = pick(rng, [42.6, 43.5, 44.1]), dt = pick(rng, [7.1, 7.2, 7.3]), ns = roundN((sl * 10) / dt, 1);
      return makeShortQ(id, n, 'Địa lí Nông nghiệp',
        `Sản lượng lúa đạt $${sl}$ triệu tấn trên diện tích $${dt}$ triệu ha. Tính năng suất lúa (tạ/ha, làm tròn 1 chữ số thập phân).`,
        fmtNum(ns, 1), buildShortAccepted(ns, 1),
        `Năng suất $=\\frac{${sl}\\cdot 10}{${dt}}\\approx ${fmtNum(ns, 1)}\\text{ tạ/ha}$.`, 'nonglamngu');
    }),
    g('dichvu', (rng, id, n) => {
      const xk = randInt(rng, 340, 410), nk = randInt(rng, 310, xk - 12), cc = xk - nk;
      return makeShortQ(id, n, 'Thương mại & Xuất nhập khẩu',
        `Trị giá xuất khẩu đạt $${xk}$ tỉ USD, nhập khẩu đạt $${nk}$ tỉ USD. Tính cán cân xuất nhập khẩu (tỉ USD).`,
        String(cc), [String(cc)],
        `$\\text{Cán cân}=${xk}-${nk}=${cc}$ tỉ USD.`, 'dichvu');
    }),
    g('vitri_tn', (rng, id, n) => {
      const tMax = pick(rng, [29.4, 29.8, 30.2]), tMin = pick(rng, [16.4, 17.2, 18.6]), amp = roundN(tMax - tMin, 1);
      return makeShortQ(id, n, 'Khí hậu nhiệt đới ẩm gió mùa',
        `Một trạm khí tượng có nhiệt độ tháng nóng nhất $${tMax}^\\circ\\text{C}$ và tháng lạnh nhất $${tMin}^\\circ\\text{C}$. Tính biên độ nhiệt năm ($^\\circ\\text{C}$).`,
        fmtNum(amp, 1), buildShortAccepted(amp, 1),
        `Biên độ nhiệt năm $=T_{\\max}-T_{\\min}=${tMax}-${tMin}=${fmtNum(amp, 1)}^\\circ\\text{C}$.`, 'vitri_tn');
    })
  ];

  const INFO_SHORT_GEN = [
    g('thuattoan', (rng, id, n) => {
      const val = randInt(rng, 19, 61), bin = val.toString(2);
      return makeShortQ(id, n, 'Hệ nhị phân',
        `Giá trị hệ thập phân của số nhị phân $${bin}_2$ là bao nhiêu?`,
        String(val), [String(val)],
        `Đổi $${bin}_2$ sang hệ thập phân được ${val}.`, 'thuattoan');
    }),
    g('python', (rng, id, n) => {
      const nVal = randInt(rng, 4, 9), s = (nVal * (nVal + 1)) / 2;
      return makeShortQ(id, n, 'Thuật toán & Python',
        `Cho đoạn Python: \`s = 0; for i in range(1, ${nVal + 1}): s += i; print(s)\`. Kết quả in ra là bao nhiêu?`,
        String(s), [String(s)],
        `Tổng $1+2+\\dots+${nVal}=${s}$.`, 'python');
    }),
    g('python', (rng, id, n) => {
      const a = randInt(rng, 3, 9), b = randInt(rng, 2, 5), res = a * b + (a % b);
      return makeShortQ(id, n, 'Biểu thức Python',
        `Trong Python, biểu thức \`${a} * ${b} + (${a} % ${b})\` trả về giá trị bằng bao nhiêu?`,
        String(res), [String(res)],
        `${a} * ${b} = ${a * b}, chia lấy dư ${a} % ${b} = ${a % b}, tổng là ${res}.`, 'python');
    })
  ];

  // --------------------------------------------------------------------------
  // CURATED GDPT 2018 KNOWLEDGE POOLS — PART A (SCIENCES, ENGLISH, LIT, HIST)
  // --------------------------------------------------------------------------
  const CURATED_BANKS = {
    physics: {
      mcq: [
        // ch1_nhiet (6 curated MCQs + 5 param = rich Chương 1 Vật lí nhiệt pool)
        { ch: 'ch1_nhiet', tp: 'Vật lí nhiệt', q: 'Cách làm thay đổi nội năng của một vật không cần sự trao đổi nhiệt lượng với môi trường xung quanh là', o: ['Thực hiện công', 'Truyền nhiệt bằng bức xạ', 'Dẫn nhiệt qua thành bình', 'Đối lưu không khí'], a: 0, e: 'Hai cách làm thay đổi nội năng là thực hiện công và truyền nhiệt; thực hiện công không cần trao đổi nhiệt lượng.' },
        { ch: 'ch1_nhiet', tp: 'Mô hình động học phân tử', q: 'Ở thể nào của chất mà các phân tử dao động quanh vị trí cân bằng cố định nên vật có thể tích và hình dạng riêng xác định?', o: ['Thể rắn kết tinh', 'Thể lỏng', 'Thể khí lí tưởng', 'Plasma loãng'], a: 0, e: 'Trong chất rắn kết tinh, lực tương tác phân tử rất mạnh giữ các phân tử dao động quanh VTCB xác định.' },
        { ch: 'ch1_nhiet', tp: 'Thang nhiệt độ', q: 'Giá trị độ không tuyệt đối ($0\\text{ K}$) tương ứng gần đúng với nhiệt độ nào trên thang Celsius?', o: ['$-273{,}15^\\circ\\text{C}$', '$0^\\circ\\text{C}$', '$-100^\\circ\\text{C}$', '$273{,}15^\\circ\\text{C}$'], a: 0, e: '$T(\\text{K})=t(^\\circ\\text{C})+273{,}15$, nên $0\\text{ K} = -273{,}15^\\circ\\text{C}$.' },
        { ch: 'ch1_nhiet', tp: 'Chuyển thể', q: 'Trong suốt thời gian một chất rắn kết tinh đang nóng chảy ở áp suất không đổi, đại lượng nào của nó không đổi?', o: ['Nhiệt độ', 'Nội năng', 'Thế năng tương tác phân tử', 'Khối lượng chất lỏng tạo thành'], a: 0, e: 'Khi chất rắn kết tinh nóng chảy, nhiệt lượng cung cấp dùng để phá vỡ mạng tinh thể (tăng thế năng/nội năng) còn nhiệt độ giữ nguyên tại điểm nóng chảy.' },
        { ch: 'ch1_nhiet', tp: 'Sự bay hơi & Sự sôi', q: 'Sự khác biệt cơ bản giữa sự sôi và sự bay hơi của chất lỏng là sự sôi xảy ra', o: ['Ở một nhiệt độ xác định, cả bên trong lòng chất lỏng và trên mặt thoáng', 'Ở mọi nhiệt độ bất kì', 'Chỉ trên bề mặt thoáng của chất lỏng', 'Không cần cung cấp năng lượng nhiệt'], a: 0, e: 'Sự bay hơi xảy ra ở nhiệt độ bất kì trên mặt thoáng, còn sự sôi xảy ra tại nhiệt độ sôi xác định cả trong lòng và mặt thoáng.' },
        { ch: 'ch1_nhiet', tp: 'Nguyên lí I Nhiệt động lực học', q: 'Theo Nguyên lí I nhiệt động lực học $\\Delta U = Q + A$, khi vật tỏa nhiệt ra môi trường và bị ngoại lực thực hiện công lên nó thì', o: ['$Q < 0$ và $A > 0$', '$Q > 0$ và $A < 0$', '$Q > 0$ và $A > 0$', '$Q < 0$ và $A < 0$'], a: 0, e: 'Quy ước dấu: tỏa nhiệt $Q<0$, nhận nhiệt $Q>0$; nhận công $A>0$, thực hiện công $A<0$.' },

        // ch2_khi (4 curated MCQs)
        { ch: 'ch2_khi', tp: 'Khí lí tưởng', q: 'Trong quá trình đẳng tích của một lượng khí lí tưởng xác định, đại lượng nào sau đây không đổi?', o: ['Thể tích của khối khí', 'Áp suất của khối khí', 'Nhiệt độ tuyệt đối', 'Động năng trung bình phân tử'], a: 0, e: 'Quá trình đẳng tích giữ nguyên thể tích ($V = \\text{hằng số}$).' },
        { ch: 'ch2_khi', tp: 'Khí lí tưởng', q: 'Phương trình trạng thái của $n$ mol khí lí tưởng có dạng đúng là', o: ['$pV=nRT$', '$pT=nRV$', '$pV=nR/T$', '$VT=nRp$'], a: 0, e: 'Phương trình Clapeyron – Mendeleev cho $n$ mol khí lí tưởng là $pV=nRT$.' },
        { ch: 'ch2_khi', tp: 'Động học phân tử chất khí', q: 'Động năng tịnh tiến trung bình của phân tử khí lí tưởng tỉ lệ thuận trực tiếp với đại lượng nào?', o: ['Nhiệt độ tuyệt đối $T$ (Kelvin)', 'Thể tích bình chứa $V$', 'Khối lượng bình chứa', 'Bình phương áp suất'], a: 0, e: 'Theo thuyết động học phân tử, $\\overline{W_{\\text{đ}}}=\\frac{3}{2}kT$ tỉ lệ thuận với nhiệt độ tuyệt đối $T$.' },
        { ch: 'ch2_khi', tp: 'Khí lí tưởng', q: 'Theo mô hình khí lí tưởng, va chạm giữa các phân tử khí với nhau và với thành bình được coi là', o: ['Va chạm hoàn toàn đàn hồi', 'Va chạm mềm mất toàn bộ động năng', 'Phản ứng hóa học tạo chất mới', 'Chuyển động dính chặt vào nhau'], a: 0, e: 'Các phân tử khí lí tưởng coi như chất điểm, tương tác chỉ khi va chạm hoàn toàn đàn hồi.' },

        // ch3_tu (4 curated MCQs)
        { ch: 'ch3_tu', tp: 'Từ trường', q: 'Quy tắc dùng để xác định chiều của lực từ tác dụng lên đoạn dây dẫn mang dòng điện đặt trong từ trường đều là', o: ['Quy tắc bàn tay trái', 'Quy tắc bàn tay phải', 'Định luật Ohm', 'Định luật Pascal'], a: 0, e: 'Chiều lực từ xác định theo quy tắc bàn tay trái.' },
        { ch: 'ch3_tu', tp: 'Cảm ứng điện từ', q: 'Định luật Lenz cho phép xác định yếu tố nào của dòng điện cảm ứng?', o: ['Chiều dòng điện cảm ứng', 'Cường độ cực đại', 'Tần số góc', 'Điện trở cuộn dây'], a: 0, e: 'Định luật Lenz xác định chiều dòng điện cảm ứng chống lại nguyên nhân sinh ra nó.' },
        { ch: 'ch3_tu', tp: 'Điện từ trường', q: 'Sóng điện từ truyền trong chân không có tốc độ bằng', o: ['$3\\cdot 10^8\\text{ m/s}$', '$340\\text{ m/s}$', '$3\\cdot 10^5\\text{ m/s}$', '$1,5\\cdot 10^8\\text{ m/s}$'], a: 0, e: 'Sóng điện từ truyền trong chân không với tốc độ ánh sáng $c\\approx 3\\cdot 10^8\\text{ m/s}$.' },
        { ch: 'ch3_tu', tp: 'Đường sức từ', q: 'Đặc điểm nào sau đây ĐÚNG với đường sức từ của từ trường?', o: ['Là những đường cong khép kín, chiều đi ra từ cực Bắc và đi vào cực Nam của nam châm', 'Có thể cắt nhau tại một điểm bất kì', 'Bắt đầu từ điện tích dương và kết thúc ở điện tích âm', 'Luôn thẳng song song nhau ở mọi nơi'], a: 0, e: 'Từ trường là trường xoáy nên đường sức từ luôn khép kín và không cắt nhau.' },

        // ch3_ac (4 curated MCQs)
        { ch: 'ch3_ac', tp: 'Dòng điện xoay chiều', q: 'Nguyên tắc tạo ra dòng điện xoay chiều trong máy phát điện dựa trên hiện tượng vật lí nào?', o: ['Hiện tượng cảm ứng điện từ', 'Hiện tượng phóng xạ hạt nhân', 'Sự dẫn nhiệt của kim loại', 'Hiệu ứng nhà kính'], a: 0, e: 'Khi khung dây quay đều trong từ trường, từ thông biến thiên điều hòa tạo ra suất điện động xoay chiều.' },
        { ch: 'ch3_ac', tp: 'Giá trị hiệu dụng', q: 'Cường độ hiệu dụng $I$ của dòng điện xoay chiều được định nghĩa dựa trên tác dụng nào của nó so với dòng không đổi?', o: ['Tác dụng tỏa nhiệt trên cùng điện trở', 'Tác dụng điện phân muối nóng chảy', 'Tác dụng nâng nam châm vĩnh cửu', 'Khả năng làm lệch kim la bàn một phía'], a: 0, e: 'Giá trị hiệu dụng bằng cường độ dòng không đổi tỏa ra cùng nhiệt lượng trên một điện trở trong cùng thời gian.' },
        { ch: 'ch3_ac', tp: 'Truyền tải điện năng', q: 'Để giảm công suất hao phí do tỏa nhiệt trên đường dây truyền tải điện đi xa, biện pháp hiệu quả nhất là', o: ['Tăng điện áp nơi phát bằng máy biến áp trước khi truyền tải', 'Giảm điện áp xuống gần bằng 0 V', 'Dùng dây dẫn có điện trở suất thật lớn', 'Ngắt toàn bộ phụ tải tiêu thụ'], a: 0, e: 'Công suất hao phí $\\Delta P=\\frac{P^2 R}{U^2}$ tỉ lệ nghịch với $U^2$ nên tăng áp giúp giảm mạnh hao phí.' },
        { ch: 'ch3_ac', tp: 'Máy biến áp', q: 'Lõi thép của máy biến áp được ghép từ nhiều lá thép kĩ thuật điện mỏng cách điện nhau nhằm mục đích gì?', o: ['Giảm tổn hao năng lượng do dòng điện xoáy (Foucault)', 'Tăng khối lượng cho máy biến áp', 'Cho phép hoạt động với dòng điện một chiều', 'Thay đổi tần số dòng điện'], a: 0, e: 'Lá thép mỏng sơn cách điện làm giảm đáng kể dòng điện Foucault gây nóng lõi máy.' },

        // ch4_hatnhan (4 curated MCQs)
        { ch: 'ch4_hatnhan', tp: 'Vật lí hạt nhân', q: 'Tia phóng xạ nào có bản chất là dòng hạt nhân nguyên tử $^4_2\\text{He}$?', o: ['Tia alpha ($\\alpha$)', 'Tia beta trừ ($\\beta^-$)', 'Tia gamma ($\\gamma$)', 'Tia X'], a: 0, e: 'Tia $\\alpha$ là chùm hạt nhân $^4_2\\text{He}$ mang điện tích $+2e$.' },
        { ch: 'ch4_hatnhan', tp: 'Vật lí hạt nhân', q: 'Phản ứng tổng hợp hai hạt nhân rất nhẹ thành hạt nhân nặng hơn ở nhiệt độ rất cao gọi là', o: ['Phản ứng nhiệt hạch', 'Phản ứng phân hạch', 'Phóng xạ beta', 'Hiệu ứng quang điện'], a: 0, e: 'Phản ứng nhiệt hạch kết hợp các hạt nhân nhẹ và tỏa năng lượng rất lớn.' },
        { ch: 'ch4_hatnhan', tp: 'Tia phóng xạ', q: 'Trong ba tia phóng xạ $\\alpha, \\beta, \\gamma$, tia nào không bị lệch trong điện trường và từ trường và có khả năng đâm xuyên mạnh nhất?', o: ['Tia gamma ($\\gamma$)', 'Tia alpha ($\\alpha$)', 'Tia beta trừ ($\\beta^-$)', 'Tia beta cộng ($\\beta^+$)'], a: 0, e: 'Tia $\\gamma$ là sóng điện từ bước sóng rất ngắn không mang điện nên không lệch và đâm xuyên mạnh nhất.' },
        { ch: 'ch4_hatnhan', tp: 'Lực hạt nhân', q: 'Lực hạt nhân giữ các nucleon liên kết bền vững trong hạt nhân là loại tương tác nào?', o: ['Lực tương tác mạnh, bán kính tác dụng rất ngắn cỡ $10^{-15}\\text{ m}$', 'Lực hấp dẫn giữa các proton', 'Lực tĩnh điện đẩy giữa các proton', 'Lực từ do electron gây ra'], a: 0, e: 'Lực hạt nhân là lực tương tác mạnh, chỉ tác dụng ở khoảng cách cỡ kích thước hạt nhân ($\\sim 10^{-15}\\text{ m}$).' },

        // ch0_song (4 curated MCQs)
        { ch: 'ch0_song', tp: 'Sóng cơ', q: 'Sóng ngang là sóng cơ trong đó các phần tử của môi trường dao động theo phương', o: ['Vuông góc với phương truyền sóng', 'Trùng với phương truyền sóng', 'Xoáy tròn quanh trục thẳng đứng', 'Không dao động quanh VTCB'], a: 0, e: 'Sóng ngang có phương dao động phần tử vuông góc phương truyền sóng (truyền trong chất rắn và mặt thoáng chất lỏng).' },
        { ch: 'ch0_song', tp: 'Giao thoa sóng', q: 'Để hai sóng gặp nhau trên mặt chất lỏng giao thoa được với nhau, hai nguồn sóng phải là hai nguồn kết hợp tức là', o: ['Cùng tần số và có hiệu số pha không đổi theo thời gian', 'Khác tần số gấp đôi nhau', 'Chỉ cần cùng biên độ khác tần số', 'Truyền ngược hướng trong chân không'], a: 0, e: 'Hai nguồn kết hợp dao động cùng phương, cùng tần số và có độ lệch pha không đổi theo thời gian.' },
        { ch: 'ch0_song', tp: 'Bước sóng', q: 'Bước sóng $\\lambda$ được định nghĩa là khoảng cách mà sóng truyền đi được trong thời gian bằng', o: ['Một chu kì sóng', 'Nửa chu kì sóng', 'Một phần tư chu kì sóng', 'Một giây cố định'], a: 0, e: 'Bước sóng $\\lambda = vT$: quãng đường sóng truyền trong đúng 1 chu kì.' },
        { ch: 'ch0_song', tp: 'Sóng dừng', q: 'Trên một sợi dây dài $L$ có hai đầu cố định đang có sóng dừng ổn định, điều kiện chiều dài dây là', o: ['Bằng một số nguyên lần nửa bước sóng ($L = k\\frac{\\lambda}{2}$)', 'Bằng một số lẻ lần phần tư bước sóng', 'Không phụ thuộc vào bước sóng', 'Luôn bằng đúng một phần tư bước sóng'], a: 0, e: 'Sóng dừng hai đầu cố định có điều kiện $L=k\\frac{\\lambda}{2}$ ($k=1,2,3\\dots$).' }
      ],
      tf: [
        { ch: 'ch1_nhiet', tp: 'Thí nghiệm Nhiệt nóng chảy nước đá', q: 'Một học sinh đun nóng đều đặn một lượng nước đá từ $-10^\\circ\\text{C}$ cho đến khi tan chảy hoàn toàn và tiếp tục tăng nhiệt độ.', s: [['Trong giai đoạn nước đá tăng từ $-10^\\circ\\text{C}$ lên $0^\\circ\\text{C}$, nhiệt độ tăng dần theo thời gian.', true], ['Khi đang nóng chảy ở $0^\\circ\\text{C}$ (áp suất 1 atm), nhiệt độ hỗn hợp nước và đá không đổi dù vẫn nhận nhiệt.', true], ['Nhiệt lượng cung cấp trong giai đoạn nóng chảy làm tăng thế năng tương tác giữa các phân tử nước.', true], ['Ngay sau khi đá tan hết hết hoàn toàn, nội năng của nước giảm về 0 J.', false]], e: 'Nhiệt nóng chảy phá vỡ liên kết mạng tinh thể ở $0^\\circ\\text{C}$ không đổi nhiệt độ; sau khi tan hết nội năng tiếp tục tăng.' }
      ],
      short: []
    },

    chemistry: {
      mcq: [
        // ester
        { ch: 'ester', tp: 'Ester - Lipid', q: 'Chất nào sau đây thuộc loại ester no, đơn chức, mạch hở?', o: ['$\\text{CH}_3\\text{COOC}_2\\text{H}_5$', '$\\text{CH}_2=\\text{CH-COOCH}_3$', '$\\text{CH}_3\\text{COOH}$', '$\\text{C}_2\\text{H}_5\\text{OH}$'], a: 0, e: 'Ethyl acetate ($\\text{CH}_3\\text{COOC}_2\\text{H}_5$) có CTTQ $\\text{C}_n\\text{H}_{2n}\\text{O}_2$ ($n\\ge 2$).' },
        { ch: 'ester', tp: 'Ester - Lipid', q: 'Thủy phân triolein trong dung dịch NaOH đun nóng thu được glycerol và muối nào?', o: ['Sodium oleate ($\\text{C}_{17}\\text{H}_{33}\\text{COONa}$)', 'Sodium stearate ($\\text{C}_{17}\\text{H}_{35}\\text{COONa}$)', 'Sodium palmitate', 'Sodium acetate'], a: 0, e: 'Triolein $(C_{17}H_{33}COO)_3C_3H_5$ xà phòng hóa tạo glycerol và muối sodium oleate.' },
        { ch: 'ester', tp: 'Chất giặt rửa', q: 'Vì sao chất béo có nhiệt độ sôi thấp hơn nhiều so với carboxylic acid có cùng phân tử khối?', o: ['Ester không có liên kết hydrogen giữa các phân tử với nhau', 'Ester chứa nguyên tử kim loại nặng', 'Ester có phân tử khối bằng không', 'Ester tan vô hạn trong nước đá'], a: 0, e: 'Carboxylic acid có liên kết hydrogen bền giữa nhóm $-\\text{COOH}$, còn ester không có liên kết H liên phân tử.' },
        // carbo
        { ch: 'carbo', tp: 'Carbohydrate', q: 'Carbohydrate nào sau đây thuộc loại disaccharide?', o: ['Saccharose', 'Glucose', 'Fructose', 'Tinh bột'], a: 0, e: 'Saccharose ($\\text{C}_{12}\\text{H}_{22}\\text{O}_{11}$) là disaccharide cấu tạo từ $\\alpha$-glucose và $\\beta$-fructose.' },
        { ch: 'carbo', tp: 'Carbohydrate', q: 'Thuốc thử dùng để nhận biết trực tiếp hồ tinh bột là dung dịch nào sau đây (cho màu xanh tím)?', o: ['Dung dịch iodine ($\\text{I}_2$)', 'Dung dịch NaCl', 'Dung dịch HCl loãng', 'Quỳ tím khô'], a: 0, e: 'Amylose trong tinh bột hấp phụ phân tử $I_2$ tạo phức hợp chất màu xanh tím đặc trưng.' },
        // amine
        { ch: 'amine', tp: 'Amine', q: 'Dung dịch chất nào sau đây làm quỳ tím chuyển sang màu xanh?', o: ['Methylamine ($\\text{CH}_3\\text{NH}_2$)', 'Aniline ($\\text{C}_6\\text{H}_5\\text{NH}_2$)', 'Glycine', 'Ethanol'], a: 0, e: 'Methylamine là amine béo có tính base mạnh hơn $\\text{NH}_3$; aniline có tính base rất yếu không đổi màu quỳ.' },
        { ch: 'amine', tp: 'Aniline & Phản ứng thế', q: 'Nhỏ vài giọt nước bromine vào dung dịch aniline thu được hiện tượng gì?', o: ['Xuất hiện kết tủa trắng 2,4,6-tribromoaniline', 'Tạo dung dịch xanh lam thẫm', 'Giải phóng khí hydrogen', 'Không có hiện tượng gì'], a: 0, e: 'Nhóm $-\\text{NH}_2$ hoạt hóa mạnh vòng benzene tạo kết tủa trắng 2,4,6-tribromoaniline với nước bromine.' },
        { ch: 'amine', tp: 'Protein', q: 'Hiện tượng lòng trắng trứng đông tụ khi đun nóng là tính chất đặc trưng của', o: ['Sự đông tụ protein', 'Phản ứng tráng gương', 'Phản ứng este hóa', 'Sự xà phòng hóa chất béo'], a: 0, e: 'Protein bị biến tính và đông tụ khi đun nóng hoặc gặp acid/base/muối kim loại nặng.' },
        // polymer
        { ch: 'polymer', tp: 'Polymer', q: 'Polymer nào sau đây được điều chế bằng phản ứng trùng hợp?', o: ['Polyethylene (PE)', 'Nylon-6,6', 'Poly(ethylene terephthalate)', 'Tơ lapsan'], a: 0, e: 'PE trùng hợp từ ethylene; nylon-6,6 và PET tổng hợp bằng phản ứng trùng ngưng.' },
        { ch: 'polymer', tp: 'Chất dẻo & Tơ', q: 'Monomer dùng để trùng hợp tạo ra poly(vinyl chloride) (PVC) là', o: ['$\\text{CH}_2=\\text{CH-Cl}$', '$\\text{CH}_2=\\text{CH}_2$', '$\\text{CF}_2=\\text{CF}_2$', '$\\text{CH}_2=\\text{CH-CN}$'], a: 0, e: 'Trùng hợp vinyl chloride ($\\text{CH}_2=\\text{CH-Cl}$) tạo ra nhựa PVC.' },
        { ch: 'polymer', tp: 'Cao su', q: 'Quá trình lưu hóa cao su thiên nhiên tạo nên các cầu nối disunfide ($-\\text{S}-\\text{S}-$) thuộc loại phản ứng', o: ['Tăng mạch polymer (tạo mạng không gian)', 'Cắt mạch polymer thành monomer', 'Thủy phân cắt đứt mạch', 'Trùng ngưng amino acid'], a: 0, e: 'Lưu hóa tạo cầu nối $-\\text{S}-\\text{S}-$ giữa các mạch cao su giúp tăng độ bền cơ học và đàn hồi.' },
        { ch: 'polymer', tp: 'Tơ sợi', q: 'Loại tơ nào sau đây thuộc nhóm tơ tổng hợp (do con người tổng hợp từ nguyên liệu dầu mỏ)?', o: ['Tơ capron (nylon-6)', 'Tơ tằm tự nhiên', 'Sợi bông cellulose', 'Sợi len lông cừu'], a: 0, e: 'Tơ capron, nylon-6,6, tơ nitron là tơ tổng hợp; tơ tằm, bông, len là tơ tự nhiên.' },
        // pin
        { ch: 'pin', tp: 'Pin điện hóa', q: 'Trong pin điện hóa Galvani Zn–Cu, ở cực âm (anode) xảy ra quá trình nào?', o: ['Oxi hóa kim loại Zn thành $\\text{Zn}^{2+}$', 'Khử ion $\\text{Cu}^{2+}$ thành Cu', 'Khử ion $\\text{Zn}^{2+}$ thành Zn', 'Oxi hóa Cu thành $\\text{Cu}^{2+}$'], a: 0, e: 'Tại anode pin Zn–Cu: $\\text{Zn} \\to \\text{Zn}^{2+} + 2e$ (quá trình oxi hóa).' },
        { ch: 'pin', tp: 'Thế điện cực chuẩn', q: 'Cho cặp oxi hóa – khử có thế điện cực chuẩn $E^\\circ$ càng LỚN thì dạng oxi hóa của cặp đó có tính oxi hóa càng', o: ['Mạnh, còn dạng khử có tính khử càng yếu', 'Yếu, còn dạng khử có tính khử càng mạnh', 'Không tham gia phản ứng oxi hóa – khử', 'Luôn tác dụng với nước ở nhiệt độ thường'], a: 0, e: '$E^\\circ$ càng lớn thì tính oxi hóa dạng Ox tăng và tính khử dạng Kh giảm.' },
        { ch: 'pin', tp: 'Pin điện hóa', q: 'Vai trò chính của cầu muối trong pin điện hóa Galvani là', o: ['Dẫn ion trung hòa điện tích hai dung dịch điện li và khép kín mạch', 'Ngăn không cho electron chạy ở dây dẫn ngoài', 'Đun nóng hai điện cực kim loại', 'Tạo ra khí hydrogen tinh khiết'], a: 0, e: 'Cầu muối cho phép ion di chuyển giữa hai bán pin để khép kín mạch điện và giữ cân bằng điện tích.' },
        // dienphan
        { ch: 'dienphan', tp: 'Điện phân', q: 'Trong bình điện phân, các ion dương (cation) luôn di chuyển về điện cực nào để nhận electron?', o: ['Cực âm (cathode)', 'Cực dương (anode)', 'Ra ngoài không khí', 'Không di chuyển trong điện trường'], a: 0, e: 'Cation mang điện dương hút về cực âm (cathode) và xảy ra quá trình khử.' },
        { ch: 'dienphan', tp: 'Điện phân công nghiệp', q: 'Trong công nghiệp, kim loại nhôm (Al) được sản xuất duy nhất bằng phương pháp nào?', o: ['Điện phân nóng chảy $\\text{Al}_2\\text{O}_3$ (hòa tan trong cryolite)', 'Dùng khí CO khử $\\text{Al}_2\\text{O}_3$ ở lò cao', 'Thủy luyện dùng Zn đẩy Al ra khỏi muối', 'Điện phân dung dịch $\\text{AlCl}_3$ có màng ngăn'], a: 0, e: 'Al hoạt động mạnh nên chỉ điều chế bằng điện phân nóng chảy $\\text{Al}_2\\text{O}_3$ có cryolite hạ nhiệt độ nóng chảy.' },
        { ch: 'dienphan', tp: 'Điện phân dung dịch', q: 'Điện phân dung dịch NaCl bão hòa có màng ngăn xốp thu được khí gì ở anode và dung dịch gì ở cathode?', o: ['Khí $\\text{Cl}_2$ ở anode và dung dịch $\\text{NaOH}$ + khí $\\text{H}_2$ ở cathode', 'Kim loại Na ở cathode và $\\text{O}_2$ ở anode', 'Chỉ có hơi nước tinh khiết', 'Khí $\\text{H}_2$ ở anode và $\\text{Na}$ ở cathode'], a: 0, e: 'Cathode: $2\\text{H}_2\\text{O}+2e\\to \\text{H}_2+2\\text{OH}^-$; Anode: $2\\text{Cl}^-\\to \\text{Cl}_2+2e$.' },
        // kimloai
        { ch: 'kimloai', tp: 'Ăn mòn kim loại', q: 'Phương pháp gắn tấm kẽm (Zn) vào vỏ tàu biển bằng thép là phương pháp bảo vệ kim loại nào?', o: ['Phương pháp điện hóa (anode hy sinh)', 'Phương pháp phủ bề mặt', 'Phương pháp nhiệt luyện', 'Phương pháp điện phân nóng chảy'], a: 0, e: 'Zn tính khử mạnh hơn Fe đóng vai trò anode bị oxi hóa thay cho vỏ tàu thép.' },
        { ch: 'kimloai', tp: 'Tính chất vật lí kim loại', q: 'Tính chất vật lí chung của kim loại (tính dẻo, dẫn điện, dẫn nhiệt, ánh kim) gây ra chủ yếu bởi yếu tố nào?', o: ['Các electron tự do trong mạng tinh thể kim loại', 'Khối lượng riêng của hạt nhân', 'Cấu trúc mạch polymer thẳng', 'Sự phân cực của liên kết cộng hóa trị'], a: 0, e: 'Mạng tinh thể kim loại chứa các electron hóa trị tự do chuyển động tạo nên 4 tính chất vật lí chung.' },
        { ch: 'kimloai', tp: 'Điều chế kim loại', q: 'Phương pháp thủy luyện thích hợp nhất để điều chế các kim loại có đặc điểm nào?', o: ['Kim loại hoạt động hóa học yếu đứng sau Al (như Cu, Ag)', 'Kim loại kiềm (Na, K)', 'Kim loại kiềm thổ (Ca, Mg)', 'Kim loại nhôm (Al)'], a: 0, e: 'Thủy luyện dùng kim loại mạnh hơn đẩy kim loại yếu (Cu, Ag) ra khỏi dung dịch muối của chúng.' },
        // ia_iia
        { ch: 'ia_iia', tp: 'Kim loại IA - IIA', q: 'Nước cứng tạm thời chứa các ion $\\text{Ca}^{2+}, \\text{Mg}^{2+}$ và anion nào sau đây?', o: ['$\\text{HCO}_3^-$', '$\\text{Cl}^-$', '$\\text{SO}_4^{2-}$', '$\\text{NO}_3^-$'], a: 0, e: 'Nước cứng tạm thời do muối hydrocarbonate $\\text{Ca(HCO}_3)_2, \\text{Mg(HCO}_3)_2$ gây ra.' },
        { ch: 'ia_iia', tp: 'Kim loại kiềm', q: 'Kim loại nào sau đây phản ứng mãnh liệt với nước ngay ở điều kiện thường tạo dung dịch kiềm và khí $\\text{H}_2$?', o: ['Natri (Na)', 'Đồng (Cu)', 'Sắt (Fe)', 'Bạc (Ag)'], a: 0, e: 'Kim loại nhóm IA (Li, Na, K...) có tính khử rất mạnh, khử nước giải phóng $\\text{H}_2$ ở nhiệt độ thường.' },
        { ch: 'ia_iia', tp: 'Hợp chất nhóm IA', q: 'Trong công nghiệp sản xuất thủy tinh và làm mềm nước cứng, muối nào hay được gọi là "sođa" (soda)?', o: ['$\\text{Na}_2\\text{CO}_3$ (sodium carbonate)', '$\\text{NaCl}$ (muối ăn)', '$\\text{CaSO}_4$ (thạch cao)', '$\\text{KNO}_3$ (diêm tiêu)'], a: 0, e: 'Sodium carbonate ($\\text{Na}_2\\text{CO}_3$) gọi là sođa, dùng sản xuất thủy tinh và kết tủa ion $\\text{Ca}^{2+}, \\text{Mg}^{2+}$.' },
        { ch: 'ia_iia', tp: 'Kim loại kiềm thổ', q: 'Đốt nóng một mẫu hợp chất của kim loại kiềm hoặc kiềm thổ trên ngọn lửa không màu để nhận biết bằng màu ngọn lửa; hợp chất của Na cho ngọn lửa màu gì?', o: ['Màu vàng tươi', 'Màu tím nhạt (của K)', 'Màu đỏ gạch (của Ca)', 'Không có màu sắc'], a: 0, e: 'Ion $\\text{Na}^+$ đốt trên ngọn lửa đèn khí cho màu vàng đặc trưng.' },
        // phucchat
        { ch: 'phucchat', tp: 'Phức chất', q: 'Số phối tử trong phức chất $[\\text{Cu(NH}_3)_4(\\text{H}_2\\text{O})_2]^{2+}$ là', o: ['6', '4', '2', '8'], a: 0, e: 'Có 4 phối tử $\\text{NH}_3$ và 2 phối tử $\\text{H}_2\\text{O}$ → tổng cộng 6 phối tử.' },
        { ch: 'phucchat', tp: 'Kim loại chuyển tiếp dãy 1', q: 'Vì sao các kim loại chuyển tiếp dãy thứ nhất (từ Sc đến Cu) thường tạo hợp chất có màu sắc phong phú và nhiều số oxi hóa?', o: ['Do sự có mặt của các electron phân lớp $d$ chưa bão hòa ($3d$)', 'Do chỉ có duy nhất 1 electron lớp ngoài cùng', 'Do có khối lượng phân tử rất nhỏ như khí hiếm', 'Do không thể tạo liên kết phối trí'], a: 0, e: 'Sự chuyển mức năng lượng của electron phân lớp $3d$ hấp thụ ánh sáng nhìn thấy tạo màu sắc đặc trưng.' },
        { ch: 'phucchat', tp: 'Phức chất', q: 'Trong phức chất $[\\text{Fe(CN)}_6]^{3-}$, nguyên tử/ion trung tâm và phối tử lần lượt là', o: ['Ion $\\text{Fe}^{3+}$ và phối tử $\\text{CN}^-$', 'Nguyên tử $\\text{C}$ và phối tử $\\text{Fe}$', 'Ion $\\text{Fe}^{2+}$ và phối tử $\\text{NH}_3$', 'Chỉ có phối tử $\\text{CN}^-$ không có tâm'], a: 0, e: 'Tổng điện tích phức là $-3$, 6 phối tử $\\text{CN}^-$ mang $-6$, nên sắt là $\\text{Fe}^{3+}$.' },
        { ch: 'phucchat', tp: 'Nhận biết phức chất', q: 'Nhỏ từ từ đến dư dung dịch $\\text{NH}_3$ vào ống nghiệm chứa $\\text{Cu(OH)}_2$ kết tủa xanh lam sẽ thu được hiện tượng nào?', o: ['Kết tủa tan tạo dung dịch phức chất $[\\text{Cu(NH}_3)_4(\\text{H}_2\\text{O})_2]^{2+}$ màu xanh lam thẫm', 'Xuất hiện kết tủa màu đỏ gạch', 'Giải phóng khí $\\text{CO}_2$', 'Không tan và chuyển màu đen'], a: 0, e: 'Phản ứng tạo phức đồng-ammonia màu xanh thẫm đặc trưng dễ tan.' },
        { ch: 'phucchat', tp: 'Ứng dụng kim loại chuyển tiếp', q: 'Kim loại chuyển tiếp nào có độ bền kéo rất cao, tạo nhiều hợp kim làm thép và là thành phần thiết yếu trong hemoglobin vận chuyển oxygen?', o: ['Sắt (Fe)', 'Chì (Pb)', 'Natri (Na)', 'Thủy ngân (Hg)'], a: 0, e: 'Ion $\\text{Fe}^{2+}$ nằm ở tâm phức chất nhân hem của hemoglobin vận chuyển $O_2$ trong máu.' }
      ],
      tf: [
        { ch: 'ester', tp: 'Ester - Phản ứng ester hóa', q: 'Thí nghiệm điều chế ethyl acetate từ acetic acid, ethanol và xúc tác $\\text{H}_2\\text{SO}_4$ đặc.', s: [['Phản ứng ester hóa là phản ứng thuận nghịch.', true], ['Vai trò của $\\text{H}_2\\text{SO}_4$ đặc chỉ là chất tạo muối.', false], ['Ethyl acetate ít tan và nhẹ hơn nước nên nổi lên lớp trên.', true], ['Thêm NaCl bão hòa giúp tách lớp ester rõ hơn.', true]], e: '$\\text{H}_2\\text{SO}_4$ đặc vừa xúc tác vừa hút nước chuyển dịch cân bằng sang phải.' },
        { ch: 'ester', tp: 'Chất béo - Lipid', q: 'Xét tính chất và ứng dụng của chất béo (triglyceride) trong đời sống:', s: [['Chất béo là triester của glycerol với các acid béo.', true], ['Chất béo không tan trong nước nhưng tan tốt trong dung môi hữu cơ không phân cực.', true], ['Phản ứng hydrogen hóa chuyển chất béo lỏng (không no) thành bơ nhân tạo rắn.', true], ['Khi đun chất béo với dung dịch kiềm, thu được glycerol và glucose.', false]], e: 'Xà phòng hóa chất béo tạo glycerol và muối của acid béo (xà phòng), không tạo glucose.' },
        { ch: 'carbo', tp: 'Monosaccharide & Disaccharide', q: 'Xét cấu tạo và tính chất hóa học của glucose và fructose:', s: [['Cả glucose và fructose đều có công thức phân tử $\\text{C}_6\\text{H}_{12}\\text{O}_6$.', true], ['Cả glucose và fructose đều hòa tan $\\text{Cu(OH)}_2$ tạo dung dịch xanh lam nhờ có nhiều nhóm $-\\text{OH}$ kề nhau.', true], ['Chỉ có glucose tham gia phản ứng tráng bạc với thuốc thử Tollens, còn fructose thì không.', false], ['Glucose được sử dụng truyền tĩnh mạch bổ sung năng lượng nhanh trong y tế.', true]], e: 'Trong môi trường kiềm của Tollens, fructose chuyển hóa thuận nghịch thành glucose nên cả hai đều tráng bạc.' },
        { ch: 'carbo', tp: 'Polysaccharide', q: 'Xét tinh bột và cellulose trong chương trình Hóa học 12:', s: [['Cả tinh bột và cellulose đều có công thức phân tử dạng $(\\text{C}_6\\text{H}_{10}\\text{O}_5)_n$.', true], ['Thủy phân hoàn toàn tinh bột hoặc cellulose đến cùng đều thu được glucose.', true], ['Cellulose có cấu trúc mạch phân nhánh giống hệt amylopectin của tinh bột.', false], ['Cellulose là thành phần chính tạo nên thành tế bào thực vật, gỗ và sợi bông.', true]], e: 'Cellulose gồm các đơn vị $\\beta$-glucose liên kết tạo mạch KHÔNG phân nhánh rất bền.' },
        { ch: 'amine', tp: 'Amino acid - Peptide', q: 'Xét amino acid và peptide:', s: [['Amino acid là hợp chất hữu cơ tạp chức chứa đồng thời $-\\text{NH}_2$ và $-\\text{COOH}$.', true], ['Glycine có tính lưỡng tính, tác dụng cả với HCl và NaOH.', true], ['Dipeptide Gly-Ala có phản ứng màu biuret tạo màu tím với $\\text{Cu(OH)}_2$.', false], ['Thủy phân hoàn toàn protein thu được các $\\alpha$-amino acid.', true]], e: 'Phản ứng biuret chỉ xảy ra từ tripeptide trở lên (ít nhất 2 liên kết peptide).' },
        { ch: 'amine', tp: 'Amine & Tính base', q: 'Xét cấu trúc và tính chất hóa học của các amine đơn giản:', s: [['Nguyên tử nitrogen trong phân tử amine còn cặp electron chưa liên kết nên thể hiện tính base.', true], ['Dung dịch methylamine và ethylamine làm đổi màu phenolphthalein sang hồng.', true], ['Aniline tan vô hạn trong nước lạnh và có tính base mạnh hơn cả NaOH.', false], ['Có thể rửa sạch ống nghiệm dính aniline bằng dung dịch HCl loãng tạo muối tan.', true]], e: 'Aniline ít tan trong nước và tính base rất yếu (yếu hơn $\\text{NH}_3$), tác dụng HCl tạo phenylammonium chloride dễ tan.' },
        { ch: 'polymer', tp: 'Đại cương Polymer', q: 'Xét cấu trúc, phân loại và phương pháp tổng hợp polymer:', s: [['Polymer được cấu tạo bởi nhiều mắt xích lặp đi lặp lại liên kết với nhau.', true], ['Phản ứng trùng hợp ghép trực tiếp các monomer có liên kết bội hoặc vòng kém bền mà không giải phóng phân tử nhỏ.', true], ['Phản ứng trùng ngưng tổng hợp nylon-6,6 giải phóng thêm các phân tử nhỏ như $\\text{H}_2\\text{O}$.', true], ['Tất cả chất dẻo thải ra môi trường đều tự phân hủy hoàn toàn trong vài ngày.', false]], e: 'Nhiều chất dẻo tổng hợp (PE, PVC, PP) cực kì khó phân hủy sinh học nên cần tái chế và giảm rác thải nhựa.' },
        { ch: 'polymer', tp: 'Vật liệu Polymer', q: 'Xét 4 loại vật liệu polymer thông dụng trong thực tiễn:', s: [['Chất dẻo PE, PP, PVC có tính dẻo, cách điện tốt và bền với hóa chất thông thường.', true], ['Tơ nylon-6,6 bền với nhiệt nhưng kém bền trong môi trường acid hoặc kiềm mạnh vì có nhóm amide $-\\text{CO-NH}-$.', true], ['Cao su buna-S được đồng trùng hợp từ buta-1,3-diene và styrene.', true], ['Keo dán tổng hợp không thuộc nhóm vật liệu polymer.', false]], e: 'Keo dán tổng hợp (như keo epoxy, urea-formaldehyde) là một trong 4 nhóm vật liệu polymer chính.' },
        { ch: 'pin', tp: 'Pin Galvani & Thế điện cực', q: 'Xét pin điện hóa chuẩn Zn–Cu (biết $E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}}=-0,76\\text{ V};\\, E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}}=+0,34\\text{ V}$):', s: [['Pin Galvani chuyển hóa năng lượng hóa học trực tiếp thành điện năng.', true], ['Thanh kẽm đóng vai trò cực âm (anode) và bị ăn mòn dần trong quá trình pin hoạt động.', true], ['Sức điện động chuẩn của pin Zn–Cu là $1,10\\text{ V}$.', true], ['Electron ở mạch ngoài di chuyển từ cực Cu sang cực Zn.', false]], e: 'Electron ở mạch ngoài chạy từ anode (Zn) sang cathode (Cu).' },
        { ch: 'dienphan', tp: 'Điện phân dung dịch & Nóng chảy', q: 'Xét các quá trình xảy ra trong bình điện phân:', s: [['Trong bình điện phân, quá trình oxi hóa xảy ra tại anode và quá trình khử xảy ra tại cathode.', true], ['Khi điện phân dung dịch $\\text{CuSO}_4$ với điện cực trơ, ở cathode thu được kim loại đồng.', true], ['Theo định luật Faraday, khối lượng chất giải phóng tỉ lệ thuận với cường độ dòng điện và thời gian.', true], ['Điện phân dung dịch $\\text{NaCl}$ luôn thu được kim loại Na bám trực tiếp lên cathode nước.', false]], e: 'Trong dung dịch nước, ion $\\text{Na}^+$ không bị khử ở cathode mà nước bị khử tạo khí $\\text{H}_2$ và $\\text{OH}^-$.' },
        { ch: 'kimloai', tp: 'Ăn mòn & Bảo vệ kim loại', q: 'Xét hiện tượng gỉ sét và bảo vệ các công trình kim loại ngoài trời:', s: [['Gỉ sắt trong không khí ẩm là kết quả chủ yếu của quá trình ăn mòn điện hóa học.', true], ['Điều kiện để xảy ra ăn mòn điện hóa là hai điện cực khác bản chất tiếp xúc nhau và cùng nhúng vào dung dịch chất điện li.', true], ['Sơn tĩnh điện, mạ kẽm hoặc bôi dầu mỡ giúp ngăn kim loại tiếp xúc môi trường ẩm.', true], ['Kim loại tinh khiết tuyệt đối dễ bị ăn mòn điện hóa nhanh hơn hợp kim chứa tạp chất carbon.', false]], e: 'Hợp kim thép chứa Fe và C tạo vô số pin điện hóa nhỏ nên bị gỉ nhanh hơn sắt nguyên chất.' },
        { ch: 'kimloai', tp: 'Hợp kim & Tái chế kim loại', q: 'Xét tính chất của hợp kim và quy trình điều chế kim loại:', s: [['Hợp kim thường có độ cứng cao hơn và nhiệt độ nóng chảy có thể khác kim loại nguyên chất thành phần.', true], ['Inox (thép không gỉ) là hợp kim của sắt với chromium, nickel có khả năng chống ăn mòn cao.', true], ['Trong phương pháp nhiệt luyện, khí $\\text{CO}$ hoặc $\\text{H}_2$ có thể khử được oxit sắt ($\\text{Fe}_2\\text{O}_3$) ở nhiệt độ cao.', true], ['Có thể dùng CO khử trực tiếp $\\text{MgO}$ thành kim loại Mg trong lò cao ở $800^\\circ\\text{C}$.', false]], e: 'Nhiệt luyện chỉ khử được oxit của các kim loại trung bình và yếu đứng sau Al (Zn, Fe, Cu, Pb...).' },
        { ch: 'ia_iia', tp: 'Kim loại kiềm & Kiềm thổ', q: 'Xét tính chất nguyên tố nhóm IA và IIA:', s: [['Kim loại nhóm IA có 1 electron hóa trị ngoài cùng và tính khử rất mạnh.', true], ['$\\text{NaHCO}_3$ được dùng làm bột nở và thuốc giảm đau dạ dày thừa acid.', true], ['Nước cứng vĩnh cửu làm mềm hoàn toàn chỉ bằng cách đun sôi.', false], ['$\text{Na}_2\\text{CO}_3$ làm mềm được cả nước cứng tạm thời và nước cứng vĩnh cửu.', true]], e: 'Đun sôi chỉ làm mềm nước cứng tạm thời.' },
        { ch: 'ia_iia', tp: 'Muối Calcium & Nước cứng', q: 'Xét hợp chất quan trọng của Calcium ($\\text{CaCO}_3, \\text{Ca(OH)}_2, \\text{CaSO}_4$):', s: [['Đá vôi ($\\text{CaCO}_3$) nung ở nhiệt độ cao tạo vôi sống ($\\text{CaO}$) và khí $\\text{CO}_2$.', true], ['Thạch cao nung ($\\text{CaSO}_4\\cdot 0,5\\text{H}_2\\text{O}$ hoặc $\\text{CaSO}_4\\cdot \\text{H}_2\\text{O}$) dùng bó bột y tế và đúc tượng.', true], ['Dùng nhiều nước cứng nấu ăn gây đóng cặn nồi hơi và giảm tác dụng tẩy rửa của xà phòng.', true], ['Dung dịch $\\text{NaCl}$ tinh khiết có thể kết tủa hết toàn bộ ion $\\text{Ca}^{2+}$ khỏi nước cứng.', false]], e: 'Muối $\\text{NaCl}$ không phản ứng tạo kết tủa với $\\text{Ca}^{2+}$ nên không có tác dụng làm mềm nước cứng.' },
        { ch: 'phucchat', tp: 'Phức chất & Kim loại chuyển tiếp', q: 'Xét cấu tạo và tính chất phức chất của kim loại chuyển tiếp:', s: [['Một phức chất gồm nguyên tử/ion kim loại trung tâm liên kết cho–nhận với các phối tử xung quanh.', true], ['Trong phản ứng tạo phức $[\\text{Cu(NH}_3)_4(\\text{H}_2\\text{O})_2]^{2+}$, phân tử $\\text{NH}_3$ đóng vai trò là phối tử cung cấp cặp electron.', true], ['Phức chất hình tứ diện có số phối trí là 4, phức chất hình bát diện có số phối trí là 6.', true], ['Tất cả mọi kim loại chuyển tiếp đều có khối lượng riêng nhẹ hơn nước và nổi trên mặt nước.', false]], e: 'Các kim loại chuyển tiếp (Fe, Cu, Cr, Au...) đều là kim loại nặng có khối lượng riêng lớn hơn nước nhiều lần.' },
        { ch: 'phucchat', tp: 'Nhận biết ion kim loại chuyển tiếp', q: 'Xét phản ứng đặc trưng trong phòng thí nghiệm của ion $\\text{Fe}^{2+}, \\text{Fe}^{3+}, \\text{Cu}^{2+}$:', s: [['Nhỏ dung dịch $\\text{NaOH}$ vào muối $\\text{FeCl}_3$ tạo kết tủa $\\text{Fe(OH)}_3$ màu nâu đỏ.', true], ['Dung dịch $\\text{CuSO}_4$ khan màu trắng chuyển sang màu xanh lam đặc trưng khi ngậm nước tạo phức $[\\text{Cu(H}_2\\text{O})_6]^{2+}$.', true], ['Dung dịch thuốc tím $\\text{KMnO}_4$ trong $\\text{H}_2\\text{SO}_4$ loãng có thể bị mất màu bởi muối $\\text{Fe}^{2+}$.', true], ['Ion $\\text{Fe}^{3+}$ có màu xanh lá chuối đậm và không thể bị khử bởi kim loại Fe.', false]], e: 'Ion $\\text{Fe}^{3+}$ màu vàng nâu và phản ứng $\\text{Fe} + 2\\text{Fe}^{3+} \\to 3\\text{Fe}^{2+}$.' }
      ],
      short: [
        { ch: 'polymer', tp: 'Polymer', q: 'Phân tử khối một mắt xích của polyethylene $(-\text{CH}_2-\text{CH}_2-)_n$ bằng bao nhiêu?', a: '28', acc: ['28'], e: '$M_{\\text{mắt xích}} = 2\\cdot 12 + 4\\cdot 1 = 28$.' },
        { ch: 'polymer', tp: 'Polymer', q: 'Phân tử khối một mắt xích của poly(vinyl chloride) $(-\text{CH}_2-\text{CHCl}-)_n$ bằng bao nhiêu ($\\text{Cl}=35,5$)?', a: '62.5', acc: ['62.5', '62,5'], e: '$M=2\\cdot 12+3\\cdot 1+35,5=62,5$.' },
        { ch: 'kimloai', tp: 'Kim loại - Định luật bảo toàn electron', q: 'Hòa tan hết $5,4\\text{ g}$ nhôm ($\text{Al}=27$) trong dung dịch $\\text{HCl}$ dư thu được bao nhiêu mol khí $\\text{H}_2$?', a: '0.3', acc: ['0.3', '0,3'], e: '$n_{\\text{Al}}=0,2\\text{ mol} \\Rightarrow 2n_{\\text{H}_2}=3n_{\\text{Al}}=0,6 \\Rightarrow n_{\\text{H}_2}=0,3\\text{ mol}$.' },
        { ch: 'kimloai', tp: 'Điều chế kim loại', q: 'Dùng khí $\\text{CO}$ dư khử hoàn toàn $16\\text{ g}$ $\\text{Fe}_2\\text{O}_3$ ($M=160$) nung nóng. Tính khối lượng sắt ($\text{Fe}=56$) thu được (gam).', a: '11.2', acc: ['11.2', '11,2'], e: '$n_{\\text{Fe}_2\\text{O}_3}=0,1\\text{ mol} \\Rightarrow n_{\\text{Fe}}=0,2\\text{ mol} \\Rightarrow m_{\\text{Fe}}=11,2\\text{ g}$.' },
        { ch: 'ia_iia', tp: 'Kim loại kiềm', q: 'Cho $2,3\\text{ g}$ natri ($\text{Na}=23$) tác dụng hết với nước dư thu được bao nhiêu mol khí $\\text{H}_2$?', a: '0.05', acc: ['0.05', '0,05'], e: '$n_{\\text{Na}}=0,1\\text{ mol} \\Rightarrow n_{\\text{H}_2}=0,5\\cdot 0,1=0,05\\text{ mol}$.' },
        { ch: 'ia_iia', tp: 'Nung đá vôi', q: 'Nung hoàn toàn $10\\text{ g}$ đá vôi $\\text{CaCO}_3$ ($M=100$). Tính khối lượng vôi sống $\\text{CaO}$ ($M=56$) thu được (gam).', a: '5.6', acc: ['5.6', '5,6'], e: '$n_{\\text{CaCO}_3}=0,1\\text{ mol} \\Rightarrow m_{\\text{CaO}}=0,1\\cdot 56=5,6\\text{ g}$.' },
        { ch: 'phucchat', tp: 'Phức chất', q: 'Tổng số phối tử có trong phức chất vuông phẳng $[\\text{Pt(NH}_3)_2\\text{Cl}_2]$ là bao nhiêu?', a: '4', acc: ['4'], e: 'Gồm 2 phối tử $\\text{NH}_3$ và 2 phối tử $\\text{Cl}^-$, tổng số phối trí là 4.' },
        { ch: 'phucchat', tp: 'Phức chất', q: 'Số oxi hóa của nguyên tử trung tâm Chromium trong phức chất $[\\text{Cr(H}_2\\text{O})_6]\\text{Cl}_3$ là bao nhiêu?', a: '3', acc: ['3', '+3'], e: 'Phối tử $\\text{H}_2\\text{O}$ trung hòa điện, ion phức $[\\text{Cr(H}_2\\text{O})_6]^{3+}$ nên $\\text{Cr}$ có số oxi hóa $+3$.' }
      ]
    },

    biology: {
      mcq: [
        // dtpt
        { ch: 'dtpt', tp: 'Di truyền phân tử', q: 'Loại phân tử nào mang bộ ba đối mã (anticodon) vận chuyển amino acid đến ribosome dịch mã?', o: ['tRNA', 'mRNA', 'rRNA', 'DNA'], a: 0, e: 'tRNA mang anticodon bổ sung codon trên mRNA và vận chuyển amino acid.' },
        { ch: 'dtpt', tp: 'Mã di truyền', q: 'Trên mạch mRNA, bộ ba mở đầu dịch mã ở sinh vật nhân thực mã hóa amino acid methionine là', o: ['5\'AUG3\'', '5\'UAA3\'', '5\'UAG3\'', '5\'UGA3\''], a: 0, e: '5\'AUG3\' là codon mở đầu; UAA, UAG, UGA là 3 codon kết thúc.' },
        { ch: 'dtpt', tp: 'Điều hòa hoạt động gene', q: 'Trong mô hình Operon Lac ở vi khuẩn E. coli, vùng nào là nơi protein ức chế gắn vào để ngăn cản phiên mã?', o: ['Vùng vận hành (Operator - O)', 'Vùng khởi động (Promoter - P)', 'Nhóm gene cấu trúc Z, Y, A', 'Màng tế bào chất'], a: 0, e: 'Protein ức chế do gene điều hòa tổng hợp bám vào vùng Operator (O) khi không có lactose.' },
        // dotbien
        { ch: 'dotbien', tp: 'Đột biến NST', q: 'Hội chứng Down ở người là hậu quả của dạng đột biến số lượng NST nào?', o: ['Thể ba ($2n+1$) ở cặp NST số 21', 'Thể một ($2n-1$) ở cặp giới tính', 'Mất đoạn NST số 5', 'Đa bội $3n$'], a: 0, e: 'Người bệnh Down có 3 chiếc NST số 21 ($2n+1=47$).' },
        { ch: 'dotbien', tp: 'Đột biến gene', q: 'Dạng đột biến điểm nào sau đây làm thay đổi ít nhất trình tự amino acid khi chỉ xảy ra ở giữa vùng mã hóa (không tạo mã kết thúc sớm)?', o: ['Thay thế 1 cặp nucleotide', 'Mất 1 cặp nucleotide', 'Thêm 1 cặp nucleotide', 'Mất 2 cặp nucleotide'], a: 0, e: 'Thay thế 1 cặp nu chỉ ảnh hưởng tối đa 1 bộ ba, không gây dịch khung đọc toàn bộ đoạn sau.' },
        { ch: 'dotbien', tp: 'Đột biến cấu trúc NST', q: 'Dạng đột biến cấu trúc NST nào thường được ứng dụng để loại bỏ những gene có hại không mong muốn trên NST cây trồng?', o: ['Mất đoạn nhỏ', 'Lặp đoạn lớn', 'Chuyển đoạn tương hỗ', 'Đảo đoạn chứa tâm động'], a: 0, e: 'Mất đoạn nhỏ làm mất bớt gene có hại nếu không ảnh hưởng nhiều tới sức sống.' },
        { ch: 'dotbien', tp: 'Đa bội hóa', q: 'Thể đa bội lẻ ($3n, 5n$) thường được ứng dụng tạo giống cây ăn quả không hạt nào sau đây?', o: ['Dưa hấu tam bội $3n$ không hạt', 'Lúa mì thuần chủng tự thụ', 'Ngô đơn bội $1n$', 'Vi khuẩn phân đôi vô tính'], a: 0, e: 'Thể $3n$ giảm phân bị rối loạn phân li NST nên tạo giao tử bất thụ, sinh quả không hạt.' },
        // mendel
        { ch: 'mendel', tp: 'Quy luật di truyền', q: 'Cơ sở tế bào học của quy luật phân li độc lập của Mendel là sự phân li độc lập và tổ hợp tự do của', o: ['Các cặp NST tương đồng trong giảm phân', 'Các gene trên cùng một NST', 'Ty thể trong tế bào chất', 'Các chuỗi polypeptide'], a: 0, e: 'Các cặp gene nằm trên các cặp NST tương đồng khác nhau phân li độc lập ở kì sau I.' },
        { ch: 'mendel', tp: 'Quy luật phân li', q: 'Khi cho cây đậu Hà Lan thân cao thuần chủng ($AA$) lai với cây thân thấp ($aa$), kết quả thế hệ $F_1$ thu được', o: ['100% cây thân cao ($Aa$)', '3 cao : 1 thấp', '1 cao : 1 thấp', '100% thân thấp'], a: 0, e: '$P: AA \\times aa \\to F_1: 100\\% Aa$ (kiểu hình trội thân cao).' },
        { ch: 'mendel', tp: 'Phép lai phân tích', q: 'Phép lai nào giúp kiểm tra xem một cá thể mang tính trạng trội có kiểu gene đồng hợp ($AA$) hay dị hợp ($Aa$)?', o: ['Lai phân tích với cá thể mang kiểu gene đồng hợp lặn ($aa$)', 'Cho tự thụ phấn ngẫu nhiên qua 10 đời', 'Lai với cá thể trội đồng hợp $AA$', 'Chỉ quan sát chiều cao hạt giống'], a: 0, e: 'Nếu đời con đồng tính trội là $AA$, nếu phân tính 1:1 là $Aa$.' },
        // lienket
        { ch: 'lienket', tp: 'Hoán vị gene', q: 'Cơ sở tế bào học trực tiếp dẫn đến hiện tượng hoán vị gene ở sinh vật nhân thực là', o: ['Sự trao đổi chéo giữa các chromatid khác nguồn trong cặp NST kép tương đồng ở kì đầu giảm phân I', 'Sự tự nhân đôi DNA ở pha S', 'Sự phân bào nguyên phân ở rễ cây', 'Sự thụ tinh giữa hai loài khác nhau'], a: 0, e: 'Trao đổi chéo ở kì đầu I giảm phân tạo các giao tử mang tổ hợp allele mới (tần số hoán vị $\\le 50\\%$).' },
        { ch: 'lienket', tp: 'Liên kết giới tính', q: 'Bệnh mù màu đỏ – lục ở người do allele lặn nằm trên vùng không tương đồng của NST giới tính X quy định nên thường biểu hiện ở giới nào nhiều hơn?', o: ['Nam giới ($X^mY$ chỉ cần 1 allele lặn)', 'Nữ giới nhiều hơn nam gấp 10 lần', 'Chỉ gặp ở trẻ sơ sinh gái', 'Không bao giờ di truyền cho con trai'], a: 0, e: 'Nam giới có 1 NST X nên chỉ cần mang 1 allele lặn đã biểu hiện bệnh ($X^mY$).' },
        { ch: 'lienket', tp: 'Di truyền liên kết', q: 'Các gene cùng nằm trên một NST tạo thành một nhóm gene liên kết có xu hướng di truyền như thế nào?', o: ['Di truyền cùng nhau, làm hạn chế xuất hiện biến dị tổ hợp', 'Luôn phân li độc lập 9:3:3:1 ở $F_2$', 'Chỉ di truyền theo dòng mẹ qua ti thể', 'Tự biến mất sau mỗi thế hệ'], a: 0, e: 'Liên kết hoàn toàn giúp duy trì ổn định nhóm tính trạng quý và hạn chế biến dị tổ hợp.' },
        { ch: 'lienket', tp: 'Bản đồ di truyền', q: 'Trong lập bản đồ di truyền, đơn vị khoảng cách $1\\text{ cM}$ (centimorgan) giữa hai gene trên cùng một NST tương ứng với tần số hoán vị gene bằng', o: ['1%', '10%', '50%', '0,1%'], a: 0, e: 'Khoảng cách di truyền tính theo tần số trao đổi chéo: $1\\%$ hoán vị $= 1\\text{ cM}$.' },
        // quanthe
        { ch: 'quanthe', tp: 'Di truyền quần thể', q: 'Quần thể tự thụ phấn qua nhiều thế hệ có đặc điểm cấu trúc di truyền thay đổi như thế nào?', o: ['Tỉ lệ kiểu gene dị hợp giảm dần, tỉ lệ đồng hợp tăng dần nhưng tần số allele không đổi', 'Tần số allele trội tăng lên 100%', 'Tỉ lệ dị hợp luôn tăng lên 100%', 'Quần thể biến thành loài mới ngay lập tức'], a: 0, e: 'Tự thụ phấn qua $n$ thế hệ giảm dị hợp còn $(1/2)^n$ lần ban đầu và giữ nguyên tần số allele.' },
        { ch: 'quanthe', tp: 'Hardy-Weinberg', q: 'Điều kiện nào sau đây KHÔNG phải điều kiện nghiệm đúng của định luật Hardy-Weinberg?', o: ['Phải có chọn lọc tự nhiên mạnh theo một hướng', 'Quần thể có kích thước lớn', 'Các cá thể giao phối ngẫu nhiên', 'Không có đột biến mới và di nhập gene'], a: 0, e: 'Cân bằng Hardy-Weinberg chỉ duy trì khi KHÔNG có tác động của chọn lọc tự nhiên, đột biến hay di nhập gene.' },
        { ch: 'quanthe', tp: 'Vốn gene quần thể', q: 'Đặc trưng vốn gene của một quần thể giao phối được thể hiện qua hai thông số cốt lõi nào?', o: ['Tần số các allele và tần số các loại kiểu gene', 'Chiều cao cây và màu hoa đơn lẻ', 'Số lượng loài kí sinh trên quần thể', 'Lượng mưa trung bình hằng năm'], a: 0, e: 'Vốn gene là tập hợp tất cả các allele có trong quần thể tại một thời điểm, đặc trưng bởi tần số allele và tần số kiểu gene.' },
        // tienhoa
        { ch: 'tienhoa', tp: 'Tiến hóa', q: 'Nhân tố tiến hóa nào vừa làm thay đổi tần số allele vừa làm thay đổi thành phần kiểu gene theo một hướng xác định?', o: ['Chọn lọc tự nhiên', 'Phiêu bạt di truyền', 'Giao phối không ngẫu nhiên', 'Đột biến'], a: 0, e: 'Chọn lọc tự nhiên quy định chiều hướng thích nghi của tiến hóa.' },
        { ch: 'tienhoa', tp: 'Tiến hóa', q: 'Cánh dơi và tay người có cấu trúc xương tương tự do bắt nguồn từ cùng một cơ quan ở tổ tiên chung gọi là', o: ['Cơ quan tương đồng', 'Cơ quan tương tự', 'Cơ quan thoái hóa', 'Biến dị tổ hợp'], a: 0, e: 'Cơ quan tương đồng phản ánh tiến hóa phân li từ tổ tiên chung.' },
        { ch: 'tienhoa', tp: 'Cách li sinh sản', q: 'Nhân tố nào đóng vai trò đánh dấu sự hình thành một loài sinh học mới độc lập về mặt di truyền?', o: ['Cách li sinh sản giữa quần thể mới với quần thể gốc', 'Cách li tạm thời vài giờ trong ngày', 'Sự thay đổi màu sắc nhất thời theo mùa', 'Nuôi nhốt hai cá thể khác chuồng'], a: 0, e: 'Khi xuất hiện cách li sinh sản (không giao phối hoặc tạo con bất thụ), loài mới chính thức hình thành.' },
        { ch: 'tienhoa', tp: 'Bằng chứng tiến hóa phân tử', q: 'Tất cả mọi loài sinh vật từ vi khuẩn đến con người đều dùng chung một bộ mã di truyền và 20 loại amino acid, điều này chứng tỏ', o: ['Mọi sinh vật hiện nay đều bắt nguồn từ một tổ tiên chung', 'Các loài phát sinh hoàn toàn độc lập không liên quan gì', 'Mã di truyền thay đổi mỗi năm', 'Vi khuẩn không có DNA'], a: 0, e: 'Tính thống nhất trong cấu tạo DNA và mã di truyền là bằng chứng sinh học phân tử về nguồn gốc chung.' },
        { ch: 'tienhoa', tp: 'Quá trình hình thành loài', q: 'Con đường hình thành loài mới diễn ra nhanh chóng nhất trong một thế hệ (thường gặp ở thực vật có hoa) là', o: ['Lai xa kết hợp đa bội hóa (tạo thể song nhị bội)', 'Cách li địa lí kéo dài hàng triệu năm', 'Giao phối cận huyết đơn thuần', 'Chọn lọc ổn định kéo dài'], a: 0, e: 'Lai xa kèm đa bội hóa tạo ngay thể song nhị bội cách li sinh sản với cả hai loài bố mẹ.' },
        { ch: 'tienhoa', tp: 'Học thuyết Darwin', q: 'Theo Darwin, nguồn nguyên liệu chủ yếu làm cơ sở cho quá trình chọn lọc tự nhiên và chọn lọc nhân tạo là', o: ['Các biến dị cá thể xuất hiện vô hướng qua sinh sản', 'Các đặc điểm chỉ xuất hiện khi sinh vật chết', 'Thiên tai núi lửa thuần túy', 'Hóa chất tổng hợp công nghiệp'], a: 0, e: 'Darwin nhận thấy các biến dị cá thể di truyền được giúp sinh vật có ưu thế sinh tồn và sinh sản cao hơn.' },
        // sinhthai
        { ch: 'sinhthai', tp: 'Sinh thái học', q: 'Mối quan hệ giữa vi khuẩn nốt sần Rhizobium và cây họ Đậu thuộc kiểu quan hệ nào?', o: ['Cộng sinh', 'Kí sinh', 'Cạnh tranh', 'Ức chế - cảm nhiễm'], a: 0, e: 'Cả hai loài đều có lợi và gắn bó bắt buộc với nhau.' },
        { ch: 'sinhthai', tp: 'Quần thể sinh vật', q: 'Kiểu phân bố cá thể phổ biến nhất trong tự nhiên khi điều kiện sống không đồng đều và các cá thể hỗ trợ nhau là', o: ['Phân bố theo nhóm', 'Phân bố đồng đều tuyệt đối', 'Phân bố ngẫu nhiên hoàn toàn', 'Phân bố thẳng hàng'], a: 0, e: 'Phân bố theo nhóm giúp sinh vật tận dụng nguồn sống tốt và chống chọi điều kiện bất lợi.' },
        { ch: 'sinhthai', tp: 'Quần xã sinh vật', q: 'Loài có số lượng ít hoặc sinh khối không lớn nhưng hoạt động mạnh, kiểm soát cấu trúc và sự ổn định của cả quần xã gọi là', o: ['Loài chủ chốt (keystone species)', 'Loài ngoại lai xâm hại', 'Loài ngẫu nhiên thoáng qua', 'Loài thứ yếu'], a: 0, e: 'Loài chủ chốt kiểm soát trực tiếp sự phát triển các loài khác và giữ ổn định mạng lưới quần xã.' },
        { ch: 'sinhthai', tp: 'Giới hạn sinh thái', q: 'Khoảng giá trị của một nhân tố sinh thái mà ở đó sinh vật có thể tồn tại và phát triển ổn định theo thời gian gọi là', o: ['Giới hạn sinh thái', 'Điểm gây chết giới hạn dưới', 'Ổ sinh thái thực vật hóa', 'Tháp tuổi dân số'], a: 0, e: 'Ngoài giới hạn sinh thái (dưới điểm cực tiểu hoặc trên cực đại), sinh vật sẽ chết.' },
        // hesinhthai
        { ch: 'hesinhthai', tp: 'Chuỗi thức ăn', q: 'Trong hệ sinh thái rừng nhiệt đới, nhóm sinh vật nào đóng vai trò mở đầu chuỗi thức ăn bắt đầu bằng sinh vật sản xuất?', o: ['Thực vật xanh tự dưỡng quang hợp', 'Động vật ăn thịt đỉnh', 'Vi khuẩn phân giải mùn bã', 'Động vật ăn thực vật'], a: 0, e: 'Sinh vật sản xuất tự tổng hợp chất hữu cơ từ chất vô cơ nhờ năng lượng ánh sáng.' },
        { ch: 'hesinhthai', tp: 'Chu trình sinh địa hóa', q: 'Trong chu trình carbon của sinh quyển, quá trình nào đưa khí $\\text{CO}_2$ từ khí quyển đi vào tạo sinh khối hữu cơ?', o: ['Quá trình quang hợp của sinh vật tự dưỡng', 'Quá trình đốt cháy nhiên liệu hóa thạch', 'Hô hấp hiếu khí của động vật', 'Hoạt động núi lửa phun trào'], a: 0, e: 'Quang hợp cố định $\\text{CO}_2$ tạo glucose và vật chất hữu cơ.' },
        { ch: 'hesinhthai', tp: 'Sinh quyển & Diễn thế', q: 'Quá trình biến đổi tuần tự của quần xã sinh vật qua các giai đoạn tương ứng với sự biến đổi của môi trường gọi là', o: ['Diễn thế sinh thái', 'Cách li địa lí', 'Chọn lọc nhân tạo', 'Di truyền phân tử'], a: 0, e: 'Diễn thế nguyên sinh hoặc thứ sinh biến đổi tuần tự quần xã qua thời gian.' },
        // nguoi
        { ch: 'nguoi', tp: 'Di truyền học người', q: 'Phương pháp nghiên cứu giúp theo dõi sự di truyền một tính trạng qua nhiều thế hệ trong một dòng họ là', o: ['Nghiên cứu phả hệ', 'Lai thuận nghịch', 'Gây đột biến nhân tạo', 'Nuôi cấy hạt phấn'], a: 0, e: 'Phả hệ giúp xác định tính trạng trội/lặn và gene trên NST thường hay NST giới tính.' },
        { ch: 'nguoi', tp: 'Di truyền học người', q: 'Nghiên cứu cặp trẻ đồng sinh cùng trứng (cùng kiểu gene) nuôi trong hai môi trường khác nhau giúp đánh giá điều gì?', o: ['Mức độ ảnh hưởng của môi trường đối với sự biểu hiện kiểu hình của cùng một kiểu gene', 'Tỉ lệ đột biến chuyển đoạn giữa hai loài', 'Tốc độ tiến hóa của khủng long', 'Cách tạo ra virus mới'], a: 0, e: 'Đồng sinh cùng trứng có bộ gene giống hệt nhau nên sự khác biệt kiểu hình là do môi trường.' },
        { ch: 'nguoi', tp: 'Tư vấn di truyền & Y học', q: 'Liệu pháp gene hiện đại trong y học hướng tới mục tiêu nào sau đây?', o: ['Đưa gene lành thay thế hoặc phục hồi chức năng cho gene bệnh trong tế bào người bệnh', 'Xóa sạch toàn bộ hệ gene người', 'Lai giữa người với thực vật', 'Ngăn cản hoàn toàn phiên mã'], a: 0, e: 'Liệu pháp gene sửa chữa/bổ sung gene lành để điều trị tận gốc các bệnh di truyền.' },
        { ch: 'nguoi', tp: 'Phả hệ & Bệnh di truyền', q: 'Nếu bố và mẹ đều bình thường nhưng sinh ra con gái bị một bệnh di truyền hiếm gặp, quy luật chi phối bệnh này nhiều khả năng là', o: ['Gene lặn nằm trên nhiễm sắc thể thường', 'Gene trội nằm trên NST Y', 'Gene lặn trên NST X (vì nếu bố bình thường thì con gái không thể nhận 2 $X^a$)', 'Đột biến thể một Y'], a: 0, e: 'Bố mẹ bình thường sinh con bệnh → bệnh do allele lặn; con gái bệnh nên không thể chỉ ở X vì bố bình thường mang $X^A$.' }
      ],
      tf: [
        { ch: 'dtpt', tp: 'Cơ chế di truyền phân tử', q: 'Xét cơ chế nhân đôi DNA, phiên mã và dịch mã ở tế bào nhân thực:', s: [['Nhân đôi DNA theo nguyên tắc bổ sung và bán bảo toàn.', true], ['Enzyme RNA polymerase tổng hợp mRNA theo chiều 5\' → 3\'.', true], ['Quá trình dịch mã ở tế bào nhân thực diễn ra trong nhân tế bào.', false], ['Polyribosome giúp tăng hiệu suất tổng hợp chuỗi polypeptide.', true]], e: 'Dịch mã diễn ra ngoài tế bào chất trên ribosome.' },
        { ch: 'dtpt', tp: 'Operon Lac', q: 'Xét cơ chế điều hòa hoạt động gene của Operon Lac ở vi khuẩn E. coli:', s: [['Cấu trúc Operon Lac gồm vùng P, vùng O và ba gene cấu trúc lacZ, lacY, lacA.', true], ['Khi môi trường không có lactose, protein ức chế bám vào vùng O làm Operon đóng.', true], ['Khi có lactose, chất cảm ứng bất hoạt protein ức chế giúp RNA polymerase phiên mã các gene Z, Y, A.', true], ['Gene điều hòa lacI nằm ngay bên trong vùng vận hành Operator.', false]], e: 'Gene điều hòa lacI nằm phía trước và tách biệt khỏi cụm cấu trúc Operon Lac.' },
        { ch: 'dotbien', tp: 'Đột biến gene & NST', q: 'Xét đặc điểm đột biến gene và đột biến nhiễm sắc thể:', s: [['Đột biến thay thế 1 cặp nu có thể không làm thay đổi amino acid do tính thoái hóa mã di truyền.', true], ['Mọi đột biến gene đều gây hại cho sinh vật.', false], ['Đảo đoạn NST không làm thay đổi số lượng gene nhưng có thể thay đổi mức độ biểu hiện.', true], ['Thể song nhị bội hữu thụ bình thường.', true]], e: 'Đột biến gene có thể có lợi, trung tính hoặc có hại tùy môi trường và tổ hợp gene.' },
        { ch: 'dotbien', tp: 'Đột biến số lượng NST', q: 'Xét các dạng lệch bội và đa bội ở sinh vật:', s: [['Lệch bội làm thay đổi số lượng NST ở một hoặc một vài cặp tương đồng.', true], ['Hội chứng Down ($2n+1=47$) là ví dụ điển hình của thể ba nhiễm cặp 21 ở người.', true], ['Thể tự đa bội chẵn ($4n$) ở thực vật thường sinh trưởng khỏe, lá to quả lớn và có thể sinh sản hữu tính.', true], ['Thể đa bội cực kì phổ biến ở các loài động vật bậc cao và con người.', false]], e: 'Đa bội hiếm gặp ở động vật bậc cao vì thường gây rối loạn cơ chế xác định giới tính và chết sớm.' },
        { ch: 'mendel', tp: 'Quy luật Mendel', q: 'Ở đậu Hà Lan, allele A (hạt vàng) trội hoàn toàn so với a (hạt xanh); B (vỏ trơn) trội hoàn toàn so với b (nhăn), hai cặp phân li độc lập. Xét phép lai $AaBb \\times AaBb$:', s: [['Đời $F_1$ tạo ra tối đa 4 loại kiểu hình khác nhau.', true], ['Tỉ lệ phân li kiểu hình ở đời con $F_1$ là $9:3:3:1$.', true], ['Xác suất thu được cá thể hạt xanh, vỏ nhăn ($aabb$) ở đời $F_1$ là $1/16$.', true], ['Số loại kiểu gene tối đa thu được ở $F_1$ chỉ là 4 loại.', false]], e: 'Hai cặp phân li độc lập $AaBb\\times AaBb$ cho $3\\times 3 = 9$ loại kiểu gene.' },
        { ch: 'mendel', tp: 'Tương tác & Tỉ lệ Mendel', q: 'Xét một phép lai phân tích cá thể có kiểu gene dị hợp $AaBb$ ($AaBb \\times aabb$, phân li độc lập):', s: [['Cá thể $AaBb$ tạo 4 loại giao tử với tỉ lệ bằng nhau $1:1:1:1$.', true], ['Đời con thu được tỉ lệ kiểu hình $1:1:1:1$.', true], ['Tỉ lệ kiểu gene đồng hợp lặn $aabb$ chiếm $25\\%$.', true], ['Đời con thu được tỉ lệ phân li $9:3:3:1$.', false]], e: 'Lai phân tích $AaBb\\times aabb$ cho tỉ lệ $1:1:1:1$, còn $F_1\\times F_1$ mới cho $9:3:3:1$.' },
        { ch: 'lienket', tp: 'Hoán vị gene & Giới tính', q: 'Xét di truyền liên kết gene, hoán vị gene và liên kết giới tính:', s: [['Tần số hoán vị gene phản ánh khoảng cách tương đối giữa hai gene trên cùng NST và không vượt quá $50\\%$.', true], ['Ở người, con trai nhận NST Y từ bố và NST X từ mẹ.', true], ['Hiện tượng hoán vị gene chỉ làm tăng biến dị tổ hợp nhưng không làm xuất hiện đột biến cấu trúc mới.', true], ['Các gene trên vùng không tương đồng của NST X ở người luôn di truyền thẳng 100% từ bố sang con trai.', false]], e: 'Bố chỉ truyền NST Y cho con trai (di truyền thẳng theo Y), còn gene trên X ở bố sẽ truyền cho con gái.' },
        { ch: 'lienket', tp: 'Di truyền ngoài nhân', q: 'Xét hiện tượng di truyền ngoài nhân (di truyền qua tế bào chất ở ti thể và lục lạp):', s: [['Kết quả phép lai thuận và phép lai nghịch khác nhau, đời con mang tính trạng theo dòng mẹ.', true], ['DNA trong ti thể và lục lạp có dạng vòng trần giống vi khuẩn.', true], ['Mọi phép lai trong di truyền tế bào chất luôn cho đời con phân li đúng tỉ lệ 3:1.', false], ['Thụ tinh ở thực vật có hoa và động vật, hợp tử nhận phần lớn tế bào chất từ trứng của mẹ.', true]], e: 'Di truyền tế bào chất theo dòng mẹ không tuân theo quy luật phân li 3:1 của Mendel.' },
        { ch: 'quanthe', tp: 'Cân bằng Hardy-Weinberg', q: 'Xét quần thể ngẫu phối đạt cân bằng di truyền với $0,49AA : 0,42Aa : 0,09aa$:', s: [['Tần số allele $A$ trong quần thể là $p=0,7$.', true], ['Tần số allele $a$ trong quần thể là $q=0,3$.', true], ['Nếu ngẫu phối tiếp qua thế hệ sau (không nhân tố tiến hóa), thành phần kiểu gene vẫn giữ nguyên $0,49:0,42:0,09$.', true], ['Nếu quần thể chuyển sang tự thụ phấn bắt buộc qua 2 thế hệ, tỉ lệ dị hợp $Aa$ sẽ tăng lên $0,84$.', false]], e: 'Tự thụ phấn làm tỉ lệ dị hợp $Aa$ GIẢM một nửa sau mỗi thế hệ ($0,42 \\to 0,21 \\to 0,105$).' },
        { ch: 'quanthe', tp: 'Cấu trúc di truyền quần thể', q: 'So sánh quần thể tự thụ phấn và quần thể giao phối ngẫu nhiên (ngẫu phối):', s: [['Quần thể ngẫu phối duy trì sự đa dạng di truyền với tỉ lệ dị hợp cao.', true], ['Quần thể tự thụ phấn dần tạo ra các dòng thuần chủng có kiểu gene đồng hợp.', true], ['Trong một thế hệ ngẫu phối ở trạng thái lí tưởng, quần thể nhanh chóng thiết lập cân bằng Hardy-Weinberg ($p^2 : 2pq : q^2$).', true], ['Tự thụ phấn làm thay đổi tần số các allele ngay từ thế hệ đầu tiên.', false]], e: 'Tự thụ phấn chỉ làm giảm dị hợp và tăng đồng hợp chứ KHÔNG làm thay đổi tần số allele.' },
        { ch: 'tienhoa', tp: 'Tiến hóa hiện đại', q: 'Xét học thuyết tiến hóa tổng hợp hiện đại:', s: [['Đơn vị tiến hóa cơ bản là quần thể.', true], ['Đột biến là nguồn nguyên liệu sơ cấp của tiến hóa.', true], ['Giao phối không ngẫu nhiên làm thay đổi tần số allele.', false], ['Cách li địa lí duy trì sự khác biệt vốn gene dẫn tới hình thành loài mới.', true]], e: 'Giao phối không ngẫu nhiên không làm đổi tần số allele.' },
        { ch: 'tienhoa', tp: 'Các nhân tố tiến hóa', q: 'Xét vai trò của phiêu bạt di truyền (yếu tố ngẫu nhiên) và dòng gene (di – nhập gene):', s: [['Phiêu bạt di truyền tác động mạnh nhất đối với các quần thể có kích thước nhỏ.', true], ['Thiên tai đột ngột có thể làm mất hẳn một allele nào đó một cách ngẫu nhiên bất kể allele có lợi hay hại.', true], ['Dòng gene (di nhập gene) có thể mang đến các allele mới hoặc làm thay đổi tần số allele quần thể.', true], ['Yếu tố ngẫu nhiên luôn giúp quần thể thích nghi hoàn hảo với mọi biến đổi khí hậu.', false]], e: 'Phiêu bạt di truyền thay đổi tần số allele một cách vô hướng, có thể đào thải cả allele có lợi.' },
        { ch: 'sinhthai', tp: 'Quần thể & Quần xã', q: 'Xét các đặc trưng cơ bản của quần thể và quần xã sinh vật:', s: [['Kích thước quần thể dao động giữa mức tối thiểu và mức tối đa nhờ cơ chế tự điều chỉnh mật độ.', true], ['Cạnh tranh cùng loài góp phần loại bỏ cá thể yếu và điều chỉnh mật độ phù hợp nguồn sống.', true], ['Độ đa dạng quần xã biểu thị qua số lượng loài (độ giàu loài) và độ đồng đều cá thể giữa các loài.', true], ['Hai loài có ổ sinh thái trùng khít hoàn toàn sẽ chung sống hòa bình mãi mãi không cạnh tranh.', false]], e: 'Nguyên tắc loại trừ cạnh tranh: hai loài có ổ sinh thái trùng hoàn toàn sẽ cạnh tranh loại trừ lẫn nhau.' },
        { ch: 'sinhthai', tp: 'Quan hệ sinh học trong quần xã', q: 'Xét các mối quan hệ hỗ trợ và đối kháng giữa các loài trong quần xã:', s: [['Quan hệ cộng sinh đem lại lợi ích cho cả hai loài tham gia và gắn bó mật thiết.', true], ['Chim sáo đậu trên lưng trâu rừng ăn ve bét thuộc quan hệ hợp tác (cả hai cùng có lợi).', true], ['Cây tỏi tiết ra chất gây ức chế vi sinh vật xung quanh là ví dụ về ức chế – cảm nhiễm.', true], ['Mối quan hệ giữa sư tử và linh dương trên thảo nguyên là cộng sinh bắt buộc.', false]], e: 'Sư tử ăn linh dương là quan hệ vật ăn thịt – con mồi (đối kháng).' },
        { ch: 'hesinhthai', tp: 'Hệ sinh thái', q: 'Xét cấu trúc hệ sinh thái và dòng năng lượng:', s: [['Sinh vật sản xuất chuyển quang năng thành hóa năng.', true], ['Chuỗi thức ăn tự nhiên thường có tối đa 4–6 bậc dinh dưỡng do thất thoát năng lượng.', true], ['Sinh vật phân giải khép kín vòng tuần hoàn vật chất.', true], ['Năng lượng được tuần hoàn tái sử dụng 100% giống vật chất.', false]], e: 'Vật chất tuần hoàn còn dòng năng lượng đi theo một chiều và thất thoát dần.' },
        { ch: 'hesinhthai', tp: 'Sinh quyển & Bảo vệ môi trường', q: 'Xét cân bằng sinh học và phát triển bền vững tài nguyên thiên nhiên:', s: [['Đa dạng sinh học cao giúp hệ sinh thái có khả năng chống chịu và phục hồi tốt hơn trước biến động.', true], ['Phá rừng đầu nguồn làm tăng xói mòn đất, lũ lụt và làm giảm khả năng giữ nước ngầm.', true], ['Sử dụng thiên địch thay thế thuốc trừ sâu hóa học là ứng dụng khống chế sinh học thân thiện môi trường.', true], ['Xả thải rác nhựa và nước thải chưa xử lí ra sông biển không ảnh hưởng tới chuỗi thức ăn.', false]], e: 'Ô nhiễm tích lũy sinh học qua các bậc dinh dưỡng gây hại nghiêm trọng tới sức khỏe hệ sinh thái và con người.' },
        { ch: 'nguoi', tp: 'Di truyền học người & Y học', q: 'Xét các phương pháp nghiên cứu và tư vấn di truyền y học ở người:', s: [['Chọc dò dịch ối hoặc sinh thiết tua nhau thai giúp phát hiện sớm một số dị tật nhiễm sắc thể ở thai nhi.', true], ['Kết hôn gần (cận huyết) làm tăng tỉ lệ đồng hợp tử lặn gây hại biểu hiện thành bệnh di truyền ở đời con.', true], ['Bệnh máu khó đông (hemophilia) do allele lặn nằm trên NST X truyền chủ yếu biểu hiện ở nam giới.', true], ['Mọi bệnh truyền nhiễm do vi khuẩn cúm đều di truyền thẳng từ đời ông sang đời cháu qua tinh trùng.', false]], e: 'Cúm là bệnh truyền nhiễm do tác nhân sinh học (virus/vi khuẩn), không phải bệnh di truyền qua tế bào sinh dục.' },
        { ch: 'nguoi', tp: 'Phả hệ gia đình', q: 'Khi phân tích một sơ đồ phả hệ về tính trạng nhóm máu hoặc bệnh di truyền ở người:', s: [['Phả hệ dùng kí hiệu hình vuông cho nam, hình tròn cho nữ và tô đen cho người mang tính trạng đang xét.', true], ['Nếu tính trạng xuất hiện ở mọi thế hệ liên tục và truyền trực tiếp từ người bệnh sang con thì gợi ý allele trội.', true], ['Nếu bố và mẹ bình thường nhưng sinh con mắc bệnh thì nhiều khả năng bệnh do allele lặn quy định.', true], ['Nhóm máu hệ ABO ở người chỉ do 1 loại allele duy nhất chi phối nên toàn nhân loại chỉ có 1 nhóm máu.', false]], e: 'Hệ nhóm máu ABO do một gene gồm 3 allele ($I^A, I^B, I^O$) chi phối tạo 4 loại nhóm máu (A, B, AB, O).' }
      ],
      short: [
        { ch: 'dtpt', tp: 'Phiên mã mRNA', q: 'Một gene có tổng số $1200$ nucleotide. Phân tử mRNA trưởng thành được tổng hợp trực tiếp từ đoạn gene này có bao nhiêu nucleotide?', a: '600', acc: ['600'], e: 'mRNA chỉ tổng hợp từ 1 mạch khuôn nên có số nu bằng $N/2 = 600$.' },
        { ch: 'dotbien', tp: 'Đột biến số lượng NST', q: 'Một loài thực vật có bộ nhiễm sắc thể lưỡng bội $2n = 24$. Thể tam bội ($3n$) của loài này có bao nhiêu NST trong tế bào sinh dưỡng?', a: '36', acc: ['36'], e: '$3n = 3\\cdot 12 = 36$ nhiễm sắc thể.' },
        { ch: 'dotbien', tp: 'Thể ba nhiễm', q: 'Ở người bình thường có $2n = 46$ NST. Trong tế bào sinh dưỡng của người mắc hội chứng Down (thể ba NST 21) có bao nhiêu NST?', a: '47', acc: ['47'], e: '$2n+1 = 46+1 = 47$ nhiễm sắc thể.' },
        { ch: 'mendel', tp: 'Quy luật Mendel', q: 'Khi lai hai cơ thể dị hợp một cặp gene $Aa \\times Aa$ (trội hoàn toàn), tỉ lệ kiểu hình trội ở đời con chiếm bao nhiêu phần trăm (%)?', a: '75', acc: ['75', '75%'], e: '$Aa \\times Aa \\to 1AA:2Aa:1aa$, kiểu hình trội chiếm $3/4 = 75\\%$.' },
        { ch: 'mendel', tp: 'Phân li độc lập', q: 'Xét phép lai $AaBb \\times AaBb$ (phân li độc lập). Đời con $F_1$ có tối đa bao nhiêu loại kiểu gene khác nhau?', a: '9', acc: ['9'], e: 'Số loại kiểu gene $= 3 \\times 3 = 9$.' },
        { ch: 'lienket', tp: 'Hoán vị gene', q: 'Hai gene $A$ và $B$ nằm cách nhau $20\\text{ cM}$ trên cùng một nhiễm sắc thể. Tần số hoán vị gene giữa hai gene này là bao nhiêu phần trăm (%)?', a: '20', acc: ['20', '20%'], e: 'Khoảng cách di truyền $1\\text{ cM} = 1\\%$ hoán vị $\\Rightarrow f = 20\\%$.' },
        { ch: 'lienket', tp: 'Nhóm gene liên kết', q: 'Ở ruồi giấm có bộ NST lưỡng bội $2n = 8$. Có bao nhiêu nhóm gene liên kết ở ruồi giấm?', a: '4', acc: ['4'], e: 'Số nhóm gene liên kết bằng bộ đơn bội $n = 4$.' },
        { ch: 'tienhoa', tp: 'Tiến hóa', q: 'Thuyết tiến hóa hiện đại xác định đơn vị tiến hóa cơ bản nhỏ nhất có thể tiến hóa được là quần thể; trong tự nhiên có bao nhiêu nhân tố tiến hóa chính (Đột biến, Dòng gene, Chọn lọc tự nhiên, Phiêu bạt di truyền, Giao phối không ngẫu nhiên)?', a: '5', acc: ['5'], e: 'Có 5 nhân tố tiến hóa cơ bản trong thuyết tiến hóa tổng hợp hiện đại.' },
        { ch: 'tienhoa', tp: 'Bằng chứng tiến hóa', q: 'Trong sinh học phân tử, mã di truyền sử dụng bao nhiêu loại đơn phân nucleotide (A, U, G, C) trên phân tử mRNA để mã hóa cho toàn bộ sinh giới?', a: '4', acc: ['4'], e: '4 loại nucleotide A, U, G, C tổ hợp tạo 64 bộ ba mã hóa dùng chung cho mọi sinh vật.' },
        { ch: 'sinhthai', tp: 'Mật độ quần thể', q: 'Một khu rừng diện tích $5\\text{ ha}$ có tổng cộng $250$ cây lim xanh. Mật độ trung bình của quần thể cây lim này là bao nhiêu cây/ha?', a: '50', acc: ['50'], e: 'Mật độ $= 250 / 5 = 50$ cây/ha.' },
        { ch: 'sinhthai', tp: 'Tháp sinh thái', q: 'Trong một quần thể cân bằng có $120$ cá thể đực và $120$ cá thể cái. Tỉ lệ giới tính của quần thể là $1 : ?$ (nhập số nguyên thay dấu hỏi).', a: '1', acc: ['1'], e: '$120 : 120 = 1 : 1$.' },
        { ch: 'hesinhthai', tp: 'Chuỗi thức ăn', q: 'Cho chuỗi thức ăn: Lúa $\\to$ Châu chấu $\\to$ Ếch đồng $\\to$ Rắn hổ mang $\\to$ Đại bàng. Chuỗi thức ăn này gồm bao nhiêu bậc dinh dưỡng?', a: '5', acc: ['5'], e: 'Đếm từ sinh vật sản xuất (Lúa = bậc 1) tới Đại bàng (= bậc 5) có 5 bậc dinh dưỡng.' },
        { ch: 'nguoi', tp: 'Di truyền học người', q: 'Trong bộ nhiễm sắc thể bình thường của người nam giới ($2n=46$), có bao nhiêu cặp nhiễm sắc thể thường?', a: '22', acc: ['22'], e: 'Gồm 22 cặp NST thường (44 chiếc) và 1 cặp NST giới tính XY.' },
        { ch: 'nguoi', tp: 'Nhóm máu ABO', q: 'Hệ nhóm máu ABO ở người có tổng cộng bao nhiêu loại nhóm máu khác nhau (A, B, AB, O)?', a: '4', acc: ['4'], e: 'Có 4 nhóm máu chính trong hệ ABO: A, B, AB, O.' }
      ]
    },

    english: {
      mcq: [
        // grammar_tpc (Tenses, Passive & Conditionals)
        { ch: 'grammar_tpc', tp: 'Verb Tenses', q: 'By the time the teacher arrived in the classroom, the students ______ all the exercises.', o: ['had finished', 'have finished', 'finish', 'were finishing'], a: 0, e: 'By the time + QKĐ, QKHT (had + V3/ed).' },
        { ch: 'grammar_tpc', tp: 'Conditional Sentences', q: 'If she ______ harder last semester, she would have won the national scholarship.', o: ['had studied', 'studied', 'studies', 'would study'], a: 0, e: 'Câu điều kiện loại 3 (trái quá khứ): had + V3/ed.' },
        { ch: 'grammar_tpc', tp: 'Passive Voice', q: 'A new solar power station ______ in the coastal province next year.', o: ['will be built', 'will build', 'is building', 'built'], a: 0, e: 'Bị động tương lai đơn: will be + V3/ed.' },
        { ch: 'grammar_tpc', tp: 'Subject-Verb Agreement', q: 'Neither the coach nor the players ______ satisfied with yesterday\'s final score.', o: ['were', 'was', 'is', 'has been'], a: 0, e: 'Neither S1 nor S2 chia theo S2 (the players) số nhiều và thì quá khứ.' },
        { ch: 'grammar_tpc', tp: 'Passive Infinitive', q: 'The historic pagoda needs ______ before the upcoming rainy season.', o: ['to be restored', 'restoring to', 'restore', 'be restored'], a: 0, e: 'Bị động với need: need + to be V3/ed.' },
        { ch: 'grammar_tpc', tp: 'Conditionals', q: 'Had the team checked the server logs earlier, they ______ the outage immediately.', o: ['would have prevented', 'will prevent', 'prevented', 'have prevented'], a: 0, e: 'Đảo ngữ câu điều kiện loại 3: Had + S + V3/ed, S + would have + V3/ed.' },
        // grammar_ric (Relative Clauses, Inversion & Comparisons)
        { ch: 'grammar_ric', tp: 'Relative Clauses', q: 'The scientist ______ discovered this eco-friendly battery received an international award.', o: ['who', 'which', 'whose', 'where'], a: 0, e: '"who" thay danh từ chỉ người làm chủ ngữ.' },
        { ch: 'grammar_ric', tp: 'Comparisons', q: 'The more you practice solving mock exams, ______ you will become under time pressure.', o: ['the more confident', 'more confident', 'the most confident', 'confident'], a: 0, e: 'So sánh kép: The more..., the more...' },
        { ch: 'grammar_ric', tp: 'Reduced Relative Clause', q: 'The scholarship program ______ by the Ministry supports thousands of rural students.', o: ['launched', 'launching', 'which launching', 'to launch'], a: 0, e: 'Rút gọn mệnh đề quan hệ bị động bằng V3/ed ("launched").' },
        { ch: 'grammar_ric', tp: 'Inversion', q: 'Not only ______ the math competition, but she also earned a top score in physics.', o: ['did she win', 'she won', 'she did win', 'won she'], a: 0, e: 'Đảo ngữ với Not only đứng đầu câu: Not only + trợ động từ + S + V.' },
        { ch: 'grammar_ric', tp: 'Inversion', q: 'Hardly ______ at the library when the fire alarm unexpectedly went off.', o: ['had he arrived', 'he arrived', 'did he arrived', 'he had arrived'], a: 0, e: 'Cấu trúc đảo ngữ "Hardly + had + S + V3/ed + when + S + V2/ed".' },
        { ch: 'grammar_ric', tp: 'Relative Clauses', q: 'That is the remote village ______ my grandfather spent his childhood years.', o: ['where', 'which', 'whom', 'whose'], a: 0, e: '"where" (= in which) dùng cho trạng từ quan hệ chỉ nơi chốn.' },
        // vocab (Vocabulary, Collocations & Phrasal Verbs)
        { ch: 'vocab', tp: 'Collocations', q: 'Students should ______ full advantage of digital libraries to broaden their knowledge.', o: ['take', 'do', 'make', 'give'], a: 0, e: 'Collocation: take advantage of something.' },
        { ch: 'vocab', tp: 'Phrasal Verbs', q: 'The outdoor music festival had to be ______ because of the heavy thunderstorm.', o: ['called off', 'taken after', 'looked up', 'turned on'], a: 0, e: '"call off" = hủy bỏ.' },
        { ch: 'vocab', tp: 'Prepositions', q: 'Young people are increasingly concerned ______ the impact of plastic waste on marine life.', o: ['about', 'of', 'at', 'between'], a: 0, e: '"be concerned about" = quan tâm/lo lắng về.' },
        { ch: 'vocab', tp: 'Word Form', q: 'Regular physical exercise makes a significant ______ to both mental and physical health.', o: ['contribution', 'contribute', 'contributory', 'contributing'], a: 0, e: 'Sau tính từ cần danh từ → contribution.' },
        { ch: 'vocab', tp: 'Idioms', q: 'After months of intense revision, Minh passed the entrance exam with flying ______.', o: ['colors', 'clouds', 'birds', 'wings'], a: 0, e: 'Thành ngữ "with flying colors" = đạt thành tích xuất sắc.' },
        { ch: 'vocab', tp: 'Vocabulary - Careers', q: 'Adaptability and lifelong learning are vital skills in today\'s rapidly changing job ______.', o: ['market', 'gallery', 'station', 'harbor'], a: 0, e: '"job market" = thị trường lao động.' },
        // read_tech (AI & Technology)
        { ch: 'read_tech', tp: 'Tech Vocabulary', q: 'Wearable health trackers can ______ users\' heart rates in real time and alert doctors early.', o: ['monitor', 'ignore', 'erase', 'postpone'], a: 0, e: '"monitor" = theo dõi, giám sát liên tục.' },
        { ch: 'read_tech', tp: 'Reading — AI', q: 'Modern generative AI systems rely on massive neural networks trained on vast ______ of text and code.', o: ['datasets', 'backpacks', 'sidewalks', 'curtains'], a: 0, e: '"datasets" = bộ dữ liệu lớn dùng huấn luyện mô hình AI.' },
        { ch: 'read_tech', tp: 'Reading — Cybersecurity', q: 'Enabling two-factor authentication adds an essential ______ of security to your cloud account.', o: ['layer', 'flavor', 'pillow', 'feather'], a: 0, e: '"a layer of security" = lớp bảo mật bổ sung.' },
        { ch: 'read_tech', tp: 'Reading — EdTech', q: 'Virtual laboratories allow high school students to safely conduct dangerous chemistry ______ online.', o: ['experiments', 'vacations', 'recipes', 'receipts'], a: 0, e: '"conduct experiments" = tiến hành thí nghiệm.' },
        { ch: 'read_tech', tp: 'Reading — Automation', q: 'Rather than replacing human creativity completely, automation frees engineers from ______ tasks.', o: ['repetitive', 'musical', 'fragile', 'ancient'], a: 0, e: '"repetitive tasks" = các tác vụ lặp đi lặp lại.' },
        { ch: 'read_tech', tp: 'Reading — Cloud Computing', q: 'Cloud storage enables teammates across continents to collaborate on shared documents ______.', o: ['seamlessly', 'heavily', 'narrowly', 'rarely'], a: 0, e: '"collaborate seamlessly" = cộng tác liền mạch, không gián đoạn.' },
        // read_env (Green Living & Environment)
        { ch: 'read_env', tp: 'Vocabulary - Environment', q: 'Switching to ______ energy sources such as wind and solar helps reduce carbon emissions.', o: ['renewable', 'disposable', 'fragile', 'temporary'], a: 0, e: '"renewable energy" = năng lượng tái tạo.' },
        { ch: 'read_env', tp: 'Green Living', q: 'Bringing reusable cloth bags to the supermarket is a simple way to cut down on single-use ______.', o: ['plastics', 'oxygen', 'mountains', 'electricity'], a: 0, e: '"single-use plastics" = đồ nhựa dùng một lần.' },
        { ch: 'read_env', tp: 'Biodiversity', q: 'Protecting mangrove forests along tropical coastlines helps safeguard coastal communities against severe ______.', o: ['storms', 'deserts', 'glaciers', 'laptops'], a: 0, e: 'Rừng ngập mặn chắn sóng và giảm tác động bão lớn.' },
        { ch: 'read_env', tp: 'Eco-Transport', q: 'Electric buses produce zero tailpipe emissions, improving urban ______ quality significantly.', o: ['air', 'soil', 'sand', 'iron'], a: 0, e: '"air quality" = chất lượng không khí đô thị.' },
        { ch: 'read_env', tp: 'Circular Economy', q: 'A circular economy focuses on repairing, refurbishing, and ______ materials instead of throwing them away.', o: ['recycling', 'burning', 'burying', 'wasting'], a: 0, e: '"recycling" = tái chế để kéo dài vòng đời vật liệu.' },
        { ch: 'read_env', tp: 'Climate Action', q: 'Planting native trees in urban parks creates natural shade and mitigates the urban heat ______ effect.', o: ['island', 'river', 'cloud', 'valley'], a: 0, e: '"urban heat island effect" = hiệu ứng đảo nhiệt đô thị.' },
        // notice_ad (Advertisement & Notice Form)
        { ch: 'notice_ad', tp: 'Announcement Cloze', q: 'In a school notice: "Students interested in the robotics club ______ encouraged to register before Friday."', o: ['are', 'is', 'was', 'be'], a: 0, e: '"Students ... are encouraged to..." chia số nhiều với "are".' },
        { ch: 'notice_ad', tp: 'Leaflet Language', q: 'Advertisement: "Sign up today to enjoy a 25% discount ______ all annual science magazine subscriptions."', o: ['on', 'at', 'by', 'into'], a: 0, e: 'Giới từ đi với danh từ discount: "a discount on something".' },
        { ch: 'notice_ad', tp: 'Notice Sign', q: 'Museum sign: "For your safety and preservation of artworks, flash photography is strictly ______ inside the gallery."', o: ['prohibited', 'invited', 'celebrated', 'welcomed'], a: 0, e: '"strictly prohibited" = nghiêm cấm hoàn toàn (chuẩn biển báo).' },
        { ch: 'notice_ad', tp: 'Event Flyer', q: 'Event notice: "Should you require any further assistance, please do not hesitate ______ our student office."', o: ['to contact', 'contacting', 'contact', 'contacted'], a: 0, e: 'Cấu trúc lịch sự trong thông báo: "do not hesitate to V".' },
        { ch: 'notice_ad', tp: 'Job Advertisement', q: 'Recruitment ad: "Applicants must ______ fluency in English and strong teamwork skills."', o: ['possess', 'possessing', 'to possess', 'possessed'], a: 0, e: 'Sau modal verb "must" dùng động từ nguyên mẫu không "to".' },
        { ch: 'notice_ad', tp: 'Course Brochure', q: 'Brochure: "Our intensive bootcamp provides hands-on training ______ aspiring young software developers."', o: ['for', 'within', 'from', 'under'], a: 0, e: '"provide training for someone" = cung cấp đào tạo cho ai.' }
      ],
      tf: [
        { ch: 'grammar_tpc', tp: 'Grammar — Tenses & Conditionals', q: 'Analyze these four English sentences focusing on verb tenses and conditional structures:', s: [['"She has lived in Da Nang since 2018" uses present perfect to show an action continuing to the present.', true], ['"If I were you, I would revise regularly" is a second conditional giving advice.', true], ['"The letter was write yesterday" is grammatically accurate passive voice.', false], ['"By next June, we will have graduated from high school" expresses future completion.', true]], e: 'Passive voice of "write" requires past participle "was written", not "was write".' },
        { ch: 'grammar_tpc', tp: 'Grammar — Reported Speech & Passives', q: 'Check the accuracy of these transformations in English grammar:', s: [['Direct "I am studying now" reports to "He said he was studying then."', true], ['Passive of "Engineers tested the rocket" is "The rocket was tested by engineers."', true], ['Conditional type 1 uses "If + past perfect, would + V".', false], ['In "Neither the principal nor the teachers are absent", the verb "are" agrees with "teachers".', true]], e: 'Conditional type 1 uses Present Simple + will + V.' },
        { ch: 'grammar_ric', tp: 'Grammar — Relative Clauses & Inversion', q: 'Evaluate the following relative clause and inversion sentences:', s: [['"The book which I borrowed from the library is very informative" uses a defining relative clause.', true], ['Inversion "Never have I seen such a brilliant solution" correctly places "have" before "I".', true], ['"The boy whose won the prize is my classmate" uses "whose" properly as a subject pronoun.', false], ['In double comparatives, we say "The harder we work, the luckier we get."', true]], e: '"whose" shows possession before a noun; subject pronoun for a person must be "who".' },
        { ch: 'grammar_ric', tp: 'Grammar — Comparisons & Reduction', q: 'Assess these sentences containing comparisons and reduced clauses:', s: [['"Standing at the gate, Minh waved goodbye" reduces "While Minh was standing at the gate".', true], ['"Hanoi is far more crowded than my hometown" uses "far" to emphasize a comparative adjective.', true], ['"Only after finished the test did they leave" is valid grammar.', false], ['"Mr. Nam, who teaches physics, is retiring soon" is a non-defining relative clause.', true]], e: 'After "Only after" + V-ing/clause needs "finishing" or "they finished".' },
        { ch: 'vocab', tp: 'Vocabulary — Collocations & Phrasal Verbs', q: 'Evaluate the vocabulary and phrasal verb usage in these sentences:', s: [['"Look up a new word in the dictionary" means searching for information.', true], ['"Carry out a scientific survey" is a natural academic collocation.', true], ['"Put off the meeting" means bringing the meeting forward to an earlier date.', false], ['"Turn down an invitation" means politely refusing it.', true]], e: '"put off" means postpone (hoãn lại về sau), not bring forward.' },
        { ch: 'vocab', tp: 'Vocabulary — Academic Word Choice', q: 'Examine these sentences for common word-form and preposition usage:', s: [['"We should raise public awareness of mental health" uses a standard collocation.', true], ['"She made an impressive presentation yesterday" correctly pairs "make" with "presentation".', true], ['"They are fond of play chess after school" correctly uses an infinitive after "of".', false], ['"Take responsibility for your own choices" uses the right preposition "for".', true]], e: 'Preposition "of" must be followed by V-ing ("playing chess"), not bare V.' },
        { ch: 'read_tech', tp: 'Reading Comprehension — AI in Education', q: 'Read: "Artificial intelligence tools help students receive instant feedback on essays and math problems. However, educators emphasize that AI cannot replace human mentorship, critical thinking, or genuine teamwork in the classroom."', s: [['AI tools provide rapid feedback on assignments.', true], ['Educators believe AI will completely replace human teachers soon.', false], ['Critical thinking and teamwork remain essential classroom skills.', true], ['The passage discusses both benefits and limitations of AI.', true]], e: 'Bài đọc nhấn mạnh AI không thể thay thế sự dẫn dắt của giáo viên.' },
        { ch: 'read_tech', tp: 'Reading — Digital Detox', q: 'Read: "Teenagers who turn off smartphone notifications an hour before bedtime fall asleep faster and wake up feeling more refreshed. Experts recommend placing phones outside the bedroom overnight."', s: [['Turning off alerts before sleep helps teens fall asleep faster.', true], ['Experts suggest keeping smartphones right under the pillow at night.', false], ['Better sleep quality helps teens feel refreshed in the morning.', true], ['The passage gives practical advice for healthier sleep habits.', true]], e: 'Chuyên gia khuyên đặt điện thoại NGOÀI phòng ngủ.' },
        { ch: 'read_env', tp: 'Reading — Green Urban Living', q: 'Read: "Many cities are expanding bicycle lanes and rooftop gardens to lower summer temperatures and cut air pollution. Citizens who commute by bike at least three times a week report lower stress levels and better fitness."', s: [['Rooftop gardens help reduce urban heat in summer.', true], ['Cycling to work is linked to higher stress among residents.', false], ['Bicycle lanes help reduce air pollution in cities.', true], ['Regular bike commuters report improved fitness.', true]], e: 'Người đi xe đạp báo cáo căng thẳng THẤP hơn (lower stress).' },
        { ch: 'read_env', tp: 'Reading — Ocean Conservation', q: 'Read: "Coastal cleanup campaigns removed over 40 tons of fishing nets and plastic bottles from coral reefs last year. Marine biologists warn that rising sea temperatures still threaten reef ecosystems worldwide."', s: [['Cleanup volunteers removed tons of plastic debris from coral reefs.', true], ['Coral reefs face zero threats from climate change today.', false], ['Over 40 tons of waste were cleared during the campaigns.', true], ['Warming ocean waters pose risks to reef ecosystems.', true]], e: 'Marine biologists warn rising temperatures threaten coral reefs.' },
        { ch: 'notice_ad', tp: 'Notice / Leaflet Reading', q: 'Read the notice: "Green Campus Day takes place this Saturday from 7:30 AM to 11:00 AM. Volunteers should bring reusable water bottles. Gloves and recycling bags will be provided free at the main gate."', s: [['The event is scheduled for Saturday morning.', true], ['Volunteers must buy their own gloves at the main gate.', false], ['Participants are asked to bring reusable water bottles.', true], ['The activity lasts for three and a half hours.', true]], e: 'Găng tay được phát MIỄN PHÍ (provided free).' },
        { ch: 'notice_ad', tp: 'Advertisement — Library Extension', q: 'Read the announcement: "Starting Monday, the Central Study Hall will stay open until 10:30 PM on weekdays to support Grade 12 exam candidates. Quiet zones on Floor 3 require silent mode on all devices."', s: [['The extended opening hours begin on Monday.', true], ['Weekdays allow students to study until 10:30 PM.', true], ['Floor 3 permits loud group karaoke sessions during study hours.', false], ['Exam candidates must switch phones to silent mode in Floor 3 quiet zones.', true]], e: 'Quiet zones require silent mode, disallowing noise.' }
      ],
      short: [
        { ch: 'grammar_tpc', tp: 'Irregular Verb (V3)', q: 'Write the past participle (V3) of "WRITE" to complete: "This novel was ______ in 2024."', a: 'written', acc: ['written', 'Written'], e: 'write – wrote – written.' },
        { ch: 'grammar_tpc', tp: 'Irregular Verb (V3)', q: 'Write the past participle (V3) of "SPEAK" to complete: "English is ______ worldwide."', a: 'spoken', acc: ['spoken', 'Spoken'], e: 'speak – spoke – spoken.' },
        { ch: 'grammar_ric', tp: 'Relative Pronoun', q: 'Fill ONE relative pronoun for possession: "The girl ______ essay won first prize is from Class 12A1."', a: 'whose', acc: ['whose', 'Whose'], e: '"whose" thay thế cho tính từ sở hữu trước danh từ "essay".' },
        { ch: 'grammar_ric', tp: 'Double Comparison', q: 'Fill ONE word: "The faster we drive, ______ more fuel the car consumes."', a: 'the', acc: ['the', 'The'], e: 'So sánh kép: The + adj-er..., the + more...' },
        { ch: 'vocab', tp: 'Word Formation', q: 'Give the adjective form of "SUCCESS" to complete: "Her project was extremely ______."', a: 'successful', acc: ['successful', 'Successful'], e: 'Sau "extremely" cần tính từ → successful.' },
        { ch: 'vocab', tp: 'Preposition Cloze', q: 'Fill ONE preposition: "She is very good ______ solving complex geometry problems."', a: 'at', acc: ['at', 'At'], e: 'Cấu trúc "be good at + V-ing".' },
        { ch: 'read_tech', tp: 'Word Formation', q: 'Give the noun form of "INNOVATE" to complete: "Technological ______ transforms modern medicine."', a: 'innovation', acc: ['innovation', 'Innovation'], e: 'Danh từ sau tính từ Technological → innovation.' },
        { ch: 'read_tech', tp: 'Tech Acronym', q: 'Write the common 2-letter English abbreviation for "Artificial Intelligence".', a: 'AI', acc: ['AI', 'ai'], e: 'AI = Artificial Intelligence.' },
        { ch: 'read_env', tp: 'Word Formation', q: 'Give the noun form of "PROTECT" to complete: "Environmental ______ is everyone\'s responsibility."', a: 'protection', acc: ['protection', 'Protection'], e: 'Environmental protection = bảo vệ môi trường.' },
        { ch: 'read_env', tp: 'Word Formation', q: 'Give the noun form of "DEVELOP" to complete: "Sustainable ______ balances economy and nature."', a: 'development', acc: ['development', 'Development'], e: 'Sustainable development = phát triển bền vững.' },
        { ch: 'notice_ad', tp: 'Notice Preposition', q: 'Fill ONE preposition in the flyer: "Free admission is available ______ all high school students with valid ID cards."', a: 'for', acc: ['for', 'to'], e: 'Available for/to + đối tượng.' },
        { ch: 'notice_ad', tp: 'Notice Modal Verb', q: 'Fill ONE modal verb indicating prohibition on a lab sign: "Students ______ not bring food or drinks into the chemistry lab."', a: 'must', acc: ['must', 'should'], e: '"must not" diễn tả sự nghiêm cấm trong quy định phòng thí nghiệm.' }
      ]
    },

    literature: {
      mcq: [
        // tho
        { ch: 'tho', tp: 'Biện pháp tu từ', q: 'Trong câu "Mặt trời của bắp thì nằm trên đồi / Mặt trời của mẹ, em nằm trên lưng", hình ảnh "Mặt trời của mẹ" dùng biện pháp nào?', o: ['Ẩn dụ', 'Hoán dụ', 'Nói giảm nói tránh', 'Đảo ngữ'], a: 0, e: '"Mặt trời của mẹ" là ẩn dụ chỉ em bé.' },
        { ch: 'tho', tp: 'Thơ hiện đại', q: 'Yếu tố "nhân vật trữ tình" trong thơ là', o: ['Hình tượng người trực tiếp bộc lộ cảm xúc, suy tư trong bài thơ', 'Nhân vật phản diện cổ tích', 'Tên nhà xuất bản', 'Người bình luận ngoài đời'], a: 0, e: 'Chủ thể trữ tình phát ngôn cảm xúc trong bài thơ.' },
        { ch: 'tho', tp: 'Thể thơ tiếng Việt', q: 'Thể thơ tự do có đặc điểm nổi bật là', o: ['Không bị ràng buộc cố định số tiếng mỗi dòng, số dòng mỗi khổ và vần', 'Bắt buộc đúng 8 dòng 7 tiếng', 'Luôn xen 6 tiếng và 8 tiếng', 'Chỉ dùng thanh bằng'], a: 0, e: 'Thơ tự do phóng khoáng nhịp điệu để biểu đạt cảm xúc hiện đại.' },
        { ch: 'tho', tp: 'Thơ ca', q: 'Nhịp thơ (ngắt nhịp) trong một bài thơ có tác dụng chính là', o: ['Tạo nhạc tính, tiết tấu và biểu đạt sắc thái cảm xúc', 'Thay thế nghĩa từ ngữ', 'Đếm số trang in ấn', 'Xóa bỏ biện pháp tu từ'], a: 0, e: 'Ngắt nhịp tạo nhạc điệu và truyền tải nhịp cảm xúc.' },
        { ch: 'tho', tp: 'Biện pháp tu từ', q: 'Biện pháp lấy bộ phận để gọi toàn thể (ví dụ: "Áo nâu liền với áo xanh") gọi là', o: ['Hoán dụ', 'So sánh', 'Nhân hóa', 'Điệp thanh'], a: 0, e: 'Hoán dụ dựa trên quan hệ gần gũi thực tế (trang phục chỉ giai cấp).' },
        { ch: 'tho', tp: 'Biện pháp tu từ', q: 'Việc lặp lại một từ ngữ hoặc cấu trúc câu ở đầu nhiều dòng thơ để nhấn mạnh cảm xúc gọi là', o: ['Điệp ngữ / Điệp cấu trúc', 'Chơi chữ', 'Nói quá', 'Tương phản'], a: 0, e: 'Điệp ngữ/điệp cấu trúc tạo âm hưởng vang vọng và nhấn mạnh ý.' },
        // truyen
        { ch: 'truyen', tp: 'Ngữ văn 12 - Truyện', q: 'Điểm nhìn trần thuật ngôi thứ ba toàn tri có đặc điểm nào?', o: ['Người kể đứng ngoài câu chuyện, biết rõ hành động và nội tâm nhiều nhân vật', 'Người kể xưng "tôi" tham gia mọi việc', 'Chỉ chép lời thoại không miêu tả', 'Chỉ có trong thơ Đường luật'], a: 0, e: 'Ngôi thứ ba toàn tri bao quát rộng và thâm nhập sâu tâm lí nhân vật.' },
        { ch: 'truyen', tp: 'Nghệ thuật truyện ngắn', q: 'Khi phân tích nghệ thuật một tác phẩm truyện ngắn, yếu tố nào KHÔNG thể bỏ qua?', o: ['Tình huống truyện, cốt truyện, điểm nhìn trần thuật và nghệ thuật xây dựng nhân vật', 'Giá bán sách ngoài hiệu', 'Số chữ cái trong tên nhà in', 'Màu mực bút người đọc'], a: 0, e: 'Tình huống truyện, điểm nhìn và khắc họa nhân vật là cốt lõi nghệ thuật tự sự.' },
        { ch: 'truyen', tp: 'Ngôi kể', q: 'Điểm nhìn ngôi thứ nhất (xưng "tôi") trong truyện ngắn đem lại ưu thế nổi bật nào?', o: ['Tăng tính chân thực, gần gũi và bộc lộ trực tiếp cảm nhận chủ quan của nhân vật', 'Đoán trước toàn bộ tương lai vũ trụ', 'Biến truyện thành văn bản hành chính', 'Loại bỏ hoàn toàn cốt truyện'], a: 0, e: 'Ngôi thứ nhất gắn chặt với trải nghiệm cá nhân, tạo sự tin cậy và chiều sâu tâm trạng.' },
        { ch: 'truyen', tp: 'Chi tiết nghệ thuật', q: 'Chi tiết nghệ thuật tiêu biểu trong truyện ngắn hiện đại được ví như "hạt bụi vàng" bởi vì', o: ['Có dung lượng nhỏ gọn nhưng cô đúc chủ đề, tính cách và số phận nhân vật', 'Có kích thước dài hàng trăm trang', 'Chỉ để trang trí hình bìa sách', 'Không liên quan gì tới nhân vật'], a: 0, e: 'Chi tiết đắt giá mở ra chiều sâu tư tưởng và tính cách nhân vật.' },
        { ch: 'truyen', tp: 'Văn học hiện thực', q: 'Tác phẩm truyện hiện đại hướng vào khắc họa đời sống thường nhật bình dị với góc nhìn đa thanh thường thuộc phong cách nào?', o: ['Phong cách hiện thực', 'Phong cách thần thoại cổ sơ', 'Phong cách sử thi anh hùng ca', 'Văn biền ngẫu cung đình'], a: 0, e: 'Phong cách hiện thực tôn trọng sự thật đời sống khách quan và số phận con người.' },
        { ch: 'truyen', tp: 'Văn học dân gian', q: 'Thể loại tự sự dân gian kể về người anh hùng mang tầm vóc cộng đồng thời cổ đại với giọng trang nghiêm kì vĩ là', o: ['Sử thi (anh hùng ca)', 'Truyện cười', 'Ca dao hài hước', 'Vè châm biếm'], a: 0, e: 'Sử thi như Đăm Săn ca ngợi người anh hùng bộ tộc.' },
        // nghiluan
        { ch: 'nghiluan', tp: 'Văn bản Nghị luận', q: 'Văn bản trình bày hệ thống luận điểm, lí lẽ và bằng chứng thuyết phục người đọc về một vấn đề xã hội là', o: ['Văn bản nghị luận', 'Văn bản hành chính', 'Thơ trữ tình', 'Truyện truyền kì'], a: 0, e: 'Văn bản nghị luận lấy luận điểm, lí lẽ sắc bén và dẫn chứng xác thực làm nòng cốt.' },
        { ch: 'nghiluan', tp: 'Thao tác lập luận', q: 'Thao tác chia tách đối tượng thành nhiều khía cạnh để làm rõ bản chất vấn đề gọi là', o: ['Phân tích', 'Bác bỏ', 'So sánh', 'Bình luận'], a: 0, e: 'Phân tích là chia tách các phương diện để xem xét sâu sắc đối tượng.' },
        { ch: 'nghiluan', tp: 'Thao tác lập luận', q: 'Thao tác dùng lí lẽ và dẫn chứng chỉ ra chỗ sai trái, phiến diện của một ý kiến khác gọi là', o: ['Bác bỏ', 'Giải thích', 'Miêu tả phong cảnh', 'Tự sự kể chuyện'], a: 0, e: 'Bác bỏ giúp khẳng định quan điểm đúng bằng cách phủ định lập luận sai.' },
        { ch: 'nghiluan', tp: 'Nghị luận xã hội', q: 'Trong bài văn nghị luận xã hội, bằng chứng (dẫn chứng) đưa vào cần đảm bảo yêu cầu nào?', o: ['Chân thực, tiêu biểu, xác đáng và gắn chặt với luận điểm', 'Bịa đặt hoàn toàn cho kịch tính', 'Dài lan man không liên quan vấn đề', 'Chỉ trích một câu thơ vô nghĩa'], a: 0, e: 'Dẫn chứng chính xác, chọn lọc giúp tăng sức thuyết phục cho lập luận.' },
        { ch: 'nghiluan', tp: 'Tư tưởng Hồ Chí Minh', q: '"Tuyên ngôn Độc lập" (1945) mở đầu bằng việc trích dẫn hai bản tuyên ngôn nổi tiếng của hai nước nào?', o: ['Mỹ (1776) và Pháp (1791)', 'Anh và Nga', 'Trung Quốc và Nhật Bản', 'Đức và Tây Ban Nha'], a: 0, e: 'Chủ tịch Hồ Chí Minh trích Tuyên ngôn Mỹ 1776 và Pháp 1791 khẳng định quyền bình đẳng dân tộc.' },
        { ch: 'nghiluan', tp: 'Lập luận nghị luận', q: 'Yếu tố kết nối logic giữa luận điểm với bằng chứng thực tế để người đọc hiểu rõ tính tất yếu gọi là', o: ['Lí lẽ', 'Chú thích trang', 'Mục lục sách', 'Phụ lục bản đồ'], a: 0, e: 'Lí lẽ đóng vai trò cầu nối phân tích lí giải vì sao bằng chứng chứng minh được luận điểm.' },
        // ky
        { ch: 'ky', tp: 'Ký văn học', q: 'Thể loại phóng sự và hồi ký có điểm chung cốt lõi nào?', o: ['Đề cao tính xác thực của sự kiện, con người gắn với trải nghiệm thực tế', 'Hoàn toàn hư cấu thế giới thần tiên', 'Chỉ viết bằng lục bát', 'Không có yếu tố tự sự'], a: 0, e: 'Tính xác thực (phi hư cấu) kết hợp cái tôi tác giả là linh hồn của thể loại ký.' },
        { ch: 'ky', tp: 'Hồi ký', q: 'Đặc trưng riêng biệt nhất của thể loại hồi ký so với phóng sự báo chí là gì?', o: ['Tác giả hồi tưởng và kể lại những sự kiện, kỉ niệm bản thân từng trải qua trong quá khứ', 'Chỉ tường thuật trận bóng đá đang diễn ra', 'Không được nhắc tới nhân vật "tôi"', 'Chỉ ghi các công thức hóa học'], a: 0, e: 'Hồi ký tập trung kí ức cá nhân gắn với bối cảnh lịch sử xã hội tác giả trực tiếp chứng kiến.' },
        { ch: 'ky', tp: 'Phóng sự', q: 'Sự kết hợp giữa tính thời sự chân thực của báo chí với cảm xúc thẩm mĩ văn chương tạo nên nét đặc sắc của', o: ['Phóng sự văn học', 'Thơ thất ngôn bát cú', 'Truyện cổ tích thần kì', 'Từ điển bách khoa'], a: 0, e: 'Phóng sự điều tra sự thật đời sống nóng hổi bằng bút pháp giàu chất văn học.' },
        { ch: 'ky', tp: 'Tùy bút & Tản văn', q: 'Trong tùy bút, mạch văn được dẫn dắt chủ yếu bởi yếu tố nào?', o: ['Mạch cảm xúc, suy tưởng phóng khoáng của cái tôi trữ tình tác giả', 'Quy trình lắp ráp phần cứng', 'Thứ tự bảng chữ cái A-Z', 'Các định luật vật lí hạt nhân'], a: 0, e: 'Tùy bút đậm chất trữ tình, ngòi bút đi theo dòng cảm xúc và liên tưởng phong phú.' },
        { ch: 'ky', tp: 'Phi hư cấu trong ký', q: 'Trong tác phẩm ký, "tính phi hư cấu" yêu cầu người viết phải làm gì?', o: ['Tôn trọng sự thật lịch sử, con người thật, sự việc thời gian địa điểm chính xác', 'Tự bịa ra nhân vật siêu anh hùng', 'Viết lại toàn bộ lịch sử theo ý muốn cá nhân', 'Xóa bỏ mọi con số ngày tháng'], a: 0, e: 'Phi hư cấu cam kết thông tin sự kiện có thật chứ không phải sản phẩm tưởng tượng thuần túy.' },
        { ch: 'ky', tp: 'Nhật ký', q: 'Nhật ký (như Nhật kí Đặng Thùy Trâm) có giá trị to lớn về cả lịch sử lẫn văn học nhờ', o: ['Ghi chép tức thời, chân thành những suy tư thầm kín và hiện thực khắc nghiệt từng ngày', 'Được biên soạn lại bởi trí tuệ nhân tạo sau 100 năm', 'Chỉ gồm danh sách mua sắm', 'Không thể hiện tâm hồn tác giả'], a: 0, e: 'Nhật ký phản ánh trung thực nhất tâm trạng con người trong khoảnh khắc lịch sử đang diễn ra.' },
        // kich
        { ch: 'kich', tp: 'Thể loại Kịch', q: 'Đặc trưng nổi bật nhất của thể loại kịch (đặc biệt là bi kịch) là gì?', o: ['Xung đột kịch căng thẳng thể hiện qua đối thoại và hành động nhân vật', 'Miêu tả thiên nhiên thuần túy không có nhân vật', 'Dùng vần điệu lục bát xuyên suốt', 'Liệt kê số liệu khoa học'], a: 0, e: 'Xung đột kịch và lời thoại trực tiếp tạo hành động kịch.' },
        { ch: 'kich', tp: 'Bi kịch', q: 'Nhân vật chính trong bi kịch cổ điển và hiện đại thường rơi vào kết cục bi thương nhưng vẫn ngời sáng vẻ đẹp nhờ', o: ['Khát vọng cao cả, phẩm giá kiên cường đấu tranh với hoàn cảnh nghiệt ngã hoặc định mệnh', 'Tính tham lam nhỏ nhen tầm thường', 'Sự lười biếng né tránh hành động', 'Không có bất kì lí tưởng nào'], a: 0, e: 'Cái bi khơi dậy cảm xúc thanh lọc (catharsis) trước vẻ đẹp nhân cách đối đầu nghịch cảnh.' },
        { ch: 'kich', tp: 'Hài kịch', q: 'Tiếng cười trong hài kịch thường hướng tới mục đích xã hội nào?', o: ['Phê phán, châm biếm những thói hư tật xấu, sự giả tạo kệch cỡm để hướng con người tới chân thiện mĩ', 'Ca ngợi thói tham ô lừa lọc', 'Không có bất kì mâu thuẫn nào', 'Chỉ dùng cho tang lễ trang nghiêm'], a: 0, e: 'Hài kịch dùng tiếng cười châm biếm cái xấu, cái lố bịch trái với chuẩn mực xã hội.' },
        { ch: 'kich', tp: 'Chỉ dẫn sân khấu', q: 'Phần chữ viết in nghiêng nằm trong ngoặc đơn của kịch bản văn học (mô tả động tác, bối cảnh, sắc thái giọng nói) gọi là', o: ['Chỉ dẫn sân khấu', 'Lời đối thoại chính thức', 'Tựa đề phụ lục', 'Lời bình của khán giả'], a: 0, e: 'Chỉ dẫn sân khấu giúp đạo diễn, diễn viên và người đọc hình dung không gian, hành động kịch.' },
        { ch: 'kich', tp: 'Ngôn ngữ kịch', q: 'Ba dạng ngôn ngữ nhân vật thường gặp trong tác phẩm kịch gồm', o: ['Đối thoại, độc thoại và bàng thoại', 'Thơ ca, công thức và biểu đồ', 'Tiếng lóng mạng xã hội thuần túy', 'Phụ chú và mục lục'], a: 0, e: 'Đối thoại giữa các nhân vật, độc thoại nội tâm và bàng thoại (nói riêng với khán giả) bộc lộ xung đột kịch.' },
        { ch: 'kich', tp: 'Hồi & Cảnh kịch', q: 'Đơn vị cấu trúc chia kịch bản theo sự thay đổi thời gian, không gian sân khấu gọi là', o: ['Hồi và Cảnh (Màn)', 'Khổ thơ và Câu thơ', 'Chương toán học', 'Khái niệm hóa học'], a: 0, e: 'Kịch bản chia thành các hồi/màn và cảnh để tổ chức diễn biến hành động sân khấu.' },
        // thongtin
        { ch: 'thongtin', tp: 'Văn bản Thông tin', q: 'Văn bản thông tin tổng hợp trong chương trình GDPT 2018 có mục đích chính là gì?', o: ['Cung cấp tri thức khách quan, chính xác, đáng tin cậy về tự nhiên – xã hội – khoa học', 'Hư cấu thế giới phép thuật kì ảo', 'Gây cười giải trí đơn thuần không cần đúng sai', 'Diễn đạt tâm sự riêng tư bằng vần thơ'], a: 0, e: 'Văn bản thông tin hướng tới truyền đạt tri thức xác thực và hữu ích.' },
        { ch: 'thongtin', tp: 'Phương tiện phi ngôn ngữ', q: 'Biểu đồ, số liệu, bản đồ, hình ảnh (infographic) xuất hiện trong văn bản thông tin giữ vai trò gì?', o: ['Trực quan hóa dữ liệu, giúp người đọc tiếp nhận nhanh và đối chiếu thông tin chính xác', 'Làm rối mắt và che giấu nội dung', 'Thay thế hoàn toàn ngôn ngữ viết mọi lúc', 'Chứng tỏ văn bản là truyện cổ tích'], a: 0, e: 'Kênh hình kết hợp kênh chữ giúp tóm lược và trực quan hóa số liệu phức tạp.' },
        { ch: 'thongtin', tp: 'Cấu trúc văn bản thông tin', q: 'Đoạn văn ngắn nằm ngay dưới nhan đề bài báo/văn bản thông tin nhằm tóm tắt nội dung cốt lõi thu hút người đọc gọi là', o: ['Sa-pô (Sapo)', 'Kết luận cuối sách', 'Chỉ dẫn sân khấu', 'Thủ pháp tả cảnh ngụ tình'], a: 0, e: 'Sapo nêu tóm tắt trọng tâm bài viết để định hướng nhanh cho độc giả.' },
        { ch: 'thongtin', tp: 'Kiểu trình bày thông tin', q: 'Trình bày các sự kiện theo đúng thứ tự diễn ra trước – sau trên dòng thời gian thuộc cách tổ chức thông tin theo', o: ['Trật tự thời gian', 'Quan hệ nhân quả đối lập', 'So sánh tương đồng', 'Cấu trúc không gian trên dưới'], a: 0, e: 'Mốc năm, tháng, ngày giúp người đọc theo dõi tiến trình biến đổi theo trật tự thời gian.' },
        { ch: 'thongtin', tp: 'Độ tin cậy thông tin', q: 'Khi đánh giá một văn bản thông tin khoa học trên Internet, tiêu chí quan trọng nhất cần kiểm tra là', o: ['Nguồn trích dẫn uy tín, dữ liệu kiểm chứng được và tính khách quan không thiên vị', 'Số lượng biểu tượng cảm xúc sặc sỡ', 'Độ dài ngắn của tiêu đề giật gân', 'Màu nền trang web'], a: 0, e: 'Nguồn gốc uy tín và dữ liệu kiểm chứng được quyết định giá trị của văn bản thông tin.' },
        { ch: 'thongtin', tp: 'Chú thích & Tài liệu tham khảo', q: 'Mục "Tài liệu tham khảo" cuối bài nghiên cứu/văn bản thông tin thể hiện điều gì?', o: ['Sự minh bạch nguồn tri thức, tôn trọng bản quyền tác giả gốc và tăng độ tin cậy', 'Lời cảm ơn người bán giấy in', 'Mục quảng cáo sản phẩm', 'Danh sách nhân vật phản diện'], a: 0, e: 'Trích nguồn chuẩn giúp người đọc kiểm tra lại tư liệu và thể hiện đạo đức học thuật.' },
        // tiengviet
        { ch: 'tiengviet', tp: 'Liên kết văn bản', q: 'Phép liên kết dùng "Tuy nhiên", "Do đó", "Mặt khác" nối các câu gọi là', o: ['Phép nối', 'Phép lặp', 'Phép thế', 'Phép liên tưởng'], a: 0, e: 'Phép nối dùng quan hệ từ/chuyển tiếp biểu thị quan hệ logic.' },
        { ch: 'tiengviet', tp: 'Tiếng Việt thực hành', q: 'Lỗi diễn đạt trong câu "Qua tác phẩm đã cho thấy tấm lòng nhân ái của tác giả" là lỗi gì?', o: ['Thiếu chủ ngữ do dùng thừa quan hệ từ "Qua"', 'Sai chính tả', 'Dùng sai dấu hỏi', 'Lặp từ quá nhiều'], a: 0, e: 'Bỏ "Qua" để "Tác phẩm" làm chủ ngữ, hoặc thêm chủ ngữ chính sau dấu phẩy.' },
        { ch: 'tiengviet', tp: 'Tiếng Việt', q: 'Từ nào sau đây là từ Hán Việt?', o: ['Giang sơn', 'Đất nước', 'Núi sông', 'Cây cỏ'], a: 0, e: '"Giang sơn" (giang = sông, sơn = núi) là từ Hán Việt.' },
        { ch: 'tiengviet', tp: 'Phép thế', q: 'Trong hai câu: "Chủ tịch Hồ Chí Minh đã viết Di chúc. Người để lại muôn vàn tình thương yêu cho toàn dân", từ "Người" dùng phép liên kết nào?', o: ['Phép thế (dùng đại từ/từ ngữ đồng nghĩa thay thế)', 'Phép nối đối lập', 'Phép tỉnh lược động từ', 'Phép điệp thanh'], a: 0, e: 'Từ "Người" thay thế cho "Chủ tịch Hồ Chí Minh" giúp tránh lặp từ.' },
        { ch: 'tiengviet', tp: 'Sửa lỗi logic câu', q: 'Câu "Anh ấy bị thương ở hai chỗ: một ở cánh tay và một ở công viên" mắc lỗi gì?', o: ['Lỗi kết hợp sai logic ngữ nghĩa (đặt vị trí cơ thể ngang hàng với địa điểm)', 'Lỗi thiếu vị ngữ', 'Lỗi viết hoa tên riêng', 'Không có lỗi gì'], a: 0, e: '"Cánh tay" là bộ phận cơ thể còn "công viên" là địa điểm xảy ra sự việc, không cùng phạm trù.' },
        { ch: 'tiengviet', tp: 'Biện pháp tu từ cú pháp', q: 'Thủ pháp sắp xếp các cụm từ, câu văn có cấu trúc tương đồng đứng cạnh nhau nhằm tạo nhịp điệu cân xứng và nhấn mạnh ý gọi là', o: ['Phép đối / Liệt kê đẳng lập', 'Nói giảm nói tránh', 'Chơi chữ đồng âm', 'Đảo ngữ bất quy tắc'], a: 0, e: 'Song hành cú pháp tạo vẻ đẹp cân đối và sức nặng biểu cảm.' },
        // tacgia
        { ch: 'tacgia', tp: 'Tác giả - Tác phẩm', q: 'Tác phẩm văn học trung đại đồ sộ nhất bằng chữ Nôm của đại thi hào Nguyễn Du (3254 câu lục bát) là', o: ['Truyện Kiều', 'Chinh phụ ngâm', 'Bình Ngô đại cáo', 'Lục Vân Tiên'], a: 0, e: 'Truyện Kiều (Đoạn trường tân thanh) là đỉnh cao thơ Nôm lục bát của Nguyễn Du.' },
        { ch: 'tacgia', tp: 'Tác giả Hồ Chí Minh', q: 'Quan điểm sáng tác nghệ thuật nhất quán của Chủ tịch Hồ Chí Minh coi "Ngòi bút cũng là vũ khí chiến đấu" thuộc bài thơ/văn bản nào?', o: ['Cảm tưởng đọc Thiên gia thi ("Nay ở trong thơ nên có thép / Nhà thơ cũng phải biết xung phong")', 'Vợ nhặt', 'Chiếc thuyền ngoài xa', 'Số đỏ'], a: 0, e: 'Hồ Chí Minh đề cao sự kết hợp giữa chất tình trữ tình và chất thép cách mạng.' },
        { ch: 'tacgia', tp: 'Văn học hiện đại VN', q: 'Tác phẩm châm biếm bậc thầy phê phán xã hội tư sản thành thị rởm đời trước 1945 của Vũ Trọng Phụng (với nhân vật Xuân Tóc Đỏ) là', o: ['Số đỏ', 'Tắt đèn', 'Chí Phèo', 'Đất rừng phương Nam'], a: 0, e: 'Tiểu thuyết "Số đỏ" (1936) của Vũ Trọng Phụng là kiệt tác trào phúng hiện đại.' },
        { ch: 'tacgia', tp: 'Ngữ văn 12 - Truyện', q: 'Truyện ngắn "Chiếc thuyền ngoài xa" đặt ra bài học sâu sắc về cái nhìn đa chiều với cuộc sống và nghệ thuật là sáng tác của nhà văn nào?', o: ['Nguyễn Minh Châu', 'Nam Cao', 'Tô Hoài', 'Thạch Lam'], a: 0, e: 'Nguyễn Minh Châu — "người mở đường tinh anh và tài năng nhất" của văn học thời Đổi mới.' },
        { ch: 'tacgia', tp: 'Văn học trung đại', q: 'Giá trị nhân đạo trong văn học trung đại Việt Nam thể hiện rõ nhất ở nội dung nào?', o: ['Cảm thương số phận bất hạnh, trân trọng vẻ đẹp phẩm chất và khát vọng hạnh phúc con người', 'Chỉ tả cảnh núi sông', 'Mô tả kĩ thuật công nghiệp', 'Khuyến khích ích kỉ cá nhân'], a: 0, e: 'Chủ nghĩa nhân đạo luôn hướng về quyền sống và phẩm giá con người.' },
        { ch: 'tacgia', tp: 'Phong cách văn học', q: 'Phong cách cổ điển và phong cách lãng mạn khác nhau chủ yếu ở điểm nào?', o: ['Phong cách lãng mạn đề cao cái tôi cá nhân, cảm xúc phóng khoáng và trí tưởng tượng', 'Phong cách lãng mạn chỉ viết văn hành chính', 'Phong cách cổ điển không có quy phạm', 'Cả hai cấm hình ảnh thiên nhiên'], a: 0, e: 'Cổ điển chuộng chuẩn mực quy phạm; lãng mạn đề cao cái tôi và cảm xúc tự do.' }
      ],
      tf: [
        { ch: 'tho', tp: 'Đọc hiểu Thơ trữ tình', q: 'Đọc đoạn thơ: "Đất nước bắt đầu với miếng trầu bây giờ bà ăn / Đất nước lớn lên khi dân mình biết trồng tre mà đánh giặc." (Nguyễn Khoa Điềm)', s: [['Đoạn thơ dùng thể thơ tự do giàu chất suy tưởng.', true], ['Hình ảnh miếng trầu, trồng tre gợi truyền thống văn hóa – giữ nước.', true], ['Điệp ngữ "Đất nước" nhấn mạnh sự gần gũi thiêng liêng.', true], ['Đoạn thơ khẳng định Đất nước chỉ gắn với các triều đại phong kiến xa hoa.', false]], e: 'Đất nước được cảm nhận bình dị từ đời sống nhân dân.' },
        { ch: 'tho', tp: 'Nghệ thuật Thơ hiện đại', q: 'Xét đặc trưng ngôn ngữ và hình ảnh trong thơ trữ tình hiện đại:', s: [['Ngôn ngữ thơ cô đọng, giàu nhạc tính và sức gợi cảm đa nghĩa.', true], ['Các biện pháp ẩn dụ, hoán dụ, nhân hóa giúp cụ thể hóa cảm xúc trừu tượng.', true], ['Thơ tự do bắt buộc mỗi câu đều có đúng 7 chữ nghiêm ngặt như thơ Đường luật.', false], ['Cảm hứng và tứ thơ đóng vai trò sợi chỉ đỏ liên kết toàn bài.', true]], e: 'Thơ tự do linh hoạt số tiếng mỗi dòng theo nhịp điệu cảm xúc.' },
        { ch: 'truyen', tp: 'Đọc hiểu Truyện hiện đại', q: 'Xét vai trò của chi tiết nghệ thuật tiêu biểu trong truyện ngắn:', s: [['Chi tiết đắt giá khắc họa sâu sắc tính cách và số phận nhân vật.', true], ['Một chi tiết nhỏ giàu sức gợi có thể thể hiện chủ đề tư tưởng.', true], ['Truyện ngắn càng nhiều nhân vật thừa thãi không liên quan càng hay.', false], ['Lời người kể kết hợp lời nhân vật tạo tính đa thanh.', true]], e: 'Truyện ngắn đề cao tính cô đọng hàm súc.' },
        { ch: 'truyen', tp: 'Điểm nhìn & Tình huống truyện', q: 'Xét cấu trúc nghệ thuật của tác phẩm tự sự hiện đại:', s: [['Tình huống truyện là hoàn cảnh đặc biệt đẩy nhân vật bộc lộ rõ bản chất và thúc đẩy cốt truyện.', true], ['Dịch chuyển điểm nhìn giúp nhìn nhận cùng một sự việc từ nhiều góc độ tâm lí khác nhau.', true], ['Nhân vật phản diện hoàn toàn không có vai trò gì trong việc tạo xung đột truyện.', false], ['Nghệ thuật miêu tả tâm lí nhân vật là điểm mạnh nổi bật của truyện hiện đại.', true]], e: 'Nhân vật đối lập góp phần tạo mâu thuẫn làm sáng tỏ thông điệp tác phẩm.' },
        { ch: 'nghiluan', tp: 'Đọc hiểu Nghị luận xã hội', q: 'Đọc đoạn trích: "Thất bại không phải điểm kết thúc của hành trình trưởng thành, mà là tấm gương phản chiếu những lỗ hổng cần hoàn thiện. Người dám nhìn thẳng vào sai lầm sẽ rút ngắn con đường tới thành công."', s: [['Phương thức biểu đạt chính là nghị luận.', true], ['Hình ảnh "tấm gương phản chiếu" kết hợp so sánh và ẩn dụ.', true], ['Tác giả khuyên người trẻ nên sợ hãi né tránh mọi thử thách.', false], ['Thông điệp cốt lõi là dám nhìn nhận sai lầm để tiến bộ.', true]], e: 'Đoạn trích cổ vũ tinh thần học hỏi từ thất bại.' },
        { ch: 'nghiluan', tp: 'Viết bài văn Nghị luận', q: 'Xét quy chuẩn viết bài văn nghị luận xã hội hoặc nghị luận văn học:', s: [['Mở bài cần nêu trúng vấn đề nghị luận một cách mạch lạc, tự nhiên.', true], ['Thân bài triển khai thành hệ thống luận điểm rõ ràng kèm lí lẽ và dẫn chứng.', true], ['Nghị luận văn học chỉ cần kể lại tóm tắt cốt truyện từ đầu tới cuối là đủ điểm tối đa.', false], ['Kết bài khái quát lại vấn đề và mở rộng ý nghĩa nhận thức, hành động.', true]], e: 'Nghị luận văn học cần phân tích đánh giá giá trị nội dung và nghệ thuật chứ không chỉ kể lại chuyện.' },
        { ch: 'ky', tp: 'Đặc trưng thể loại Ký', q: 'Xét đặc điểm chung của các tiểu loại ký (phóng sự, hồi ký, tùy bút, nhật ký):', s: [['Ký coi trọng tính xác thực của người thật việc thật và thời gian địa điểm cụ thể.', true], ['Phóng sự kết hợp thông tin báo chí điều tra với nghệ thuật miêu tả giàu hình ảnh.', true], ['Hồi ký cho phép tác giả hoàn toàn bịa đặt những nhân vật không có thật như truyện thần thoại.', false], ['Cái tôi của người viết hiện lên trực tiếp qua góc nhìn, suy ngẫm và đánh giá.', true]], e: 'Hồi ký dựa trên kí ức thực tế của chính tác giả.' },
        { ch: 'ky', tp: 'Đọc hiểu Văn bản Ký', q: 'Khi đọc hiểu một văn bản phóng sự hoặc hồi ký lịch sử, người đọc cần chú ý:', s: [['Xác định rõ sự kiện, con người thực tế được ghi chép trong văn bản.', true], ['Phân biệt phần thông tin sự thật khách quan và phần cảm xúc, bình luận chủ quan của người viết.', true], ['Đặt văn bản vào bối cảnh lịch sử – xã hội khi tác phẩm ra đời.', true], ['Bỏ qua toàn bộ ngày tháng và địa danh vì chúng không có giá trị.', false]], e: 'Mốc thời gian, địa danh khẳng định độ chân thực của ký.' },
        { ch: 'kich', tp: 'Thể loại Bi kịch & Hài kịch', q: 'Xét đặc trưng của kịch bản văn học và nghệ thuật sân khấu:', s: [['Xung đột kịch là động lực trung tâm thúc đẩy hành động của các nhân vật.', true], ['Ngôn ngữ kịch gồm lời nhân vật (đối thoại, độc thoại, bàng thoại) và chỉ dẫn sân khấu.', true], ['Trong bi kịch, nhân vật chính có thể có sai lầm bi đát hoặc xung đột gay gắt với hoàn cảnh.', true], ['Kịch bản văn học tuyệt đối không sử dụng lời đối thoại giữa hai nhân vật.', false]], e: 'Đối thoại trực tiếp là phương thức thể hiện chủ yếu của kịch.' },
        { ch: 'kich', tp: 'Nghệ thuật Châm biếm Hài kịch', q: 'Xét thủ pháp gây cười và ý nghĩa phê phán trong hài kịch:', s: [['Hài kịch phóng đại mâu thuẫn giữa hình thức hào nhoáng bên ngoài và bản chất trống rỗng bên trong.', true], ['Nghệ thuật hiểu nhầm, nói lắp hoặc hành động trái ngược lời nói tạo tình huống hài.', true], ['Mục đích sâu xa của hài kịch nhằm phê phán thói xấu để cải thiện đạo đức xã hội.', true], ['Mọi hài kịch đều bắt buộc nhân vật chính phải tử vong bi thảm ở hồi cuối.', false]], e: 'Kết cục bi thảm là đặc trưng của bi kịch, không phải hài kịch.' },
        { ch: 'thongtin', tp: 'Văn bản Thông tin tổng hợp', q: 'Xét đặc trưng của văn bản thông tin tổng hợp GDPT 2018:', s: [['Kết hợp kênh chữ với phương tiện phi ngôn ngữ (biểu đồ, infographic, bảng).', true], ['Mục đích cung cấp tri thức khách quan, chính xác cho người đọc.', true], ['Bắt buộc phải dùng cốt truyện hư cấu kì ảo.', false], ['Nhan đề, sapo và đề mục giúp nắm bắt cấu trúc thông tin nhanh.', true]], e: 'Văn bản thông tin đề cao tính khách quan mạch lạc.' },
        { ch: 'thongtin', tp: 'Khai thác dữ liệu Văn bản Thông tin', q: 'Khi tóm tắt và đánh giá một văn bản thông tin khoa học:', s: [['Đọc nhan đề, đề mục và số liệu để xác định chủ đề cùng các ý chính.', true], ['Đối chiếu số liệu trong văn bản viết với biểu đồ minh họa để kiểm tra sự khớp nhau.', true], ['Nhận ra thái độ khách quan hay mục đích tuyên truyền của tác giả.', true], ['Tin tuyệt đối vào mọi tin đồn không có nguồn trên mạng xã hội.', false]], e: 'Luôn kiểm chứng nguồn trích dẫn và độ chính xác của số liệu.' },
        { ch: 'tiengviet', tp: 'Thực hành Tiếng Việt', q: 'Xét cách dùng từ, câu và liên kết đoạn văn tiếng Việt:', s: [['Dùng từ ngữ chuyển tiếp như "Tuy nhiên", "Ngược lại" giúp thể hiện quan hệ đối lập.', true], ['Một câu văn chuẩn tiếng Việt thường cần đủ thành phần nòng cốt chủ ngữ – vị ngữ.', true], ['Câu "Thông qua bài học giúp em hiểu biết hơn" là câu đã chuẩn hoàn toàn không thiếu thành phần nào.', false], ['Thay thế danh từ lặp lại bằng đại từ phù hợp giúp đoạn văn mượt mà hơn.', true]], e: '"Thông qua bài học giúp..." thiếu chủ ngữ (phải bỏ "Thông qua" hoặc thêm chủ ngữ).' },
        { ch: 'tiengviet', tp: 'Từ Hán Việt & Phong cách ngôn ngữ', q: 'Xét sắc thái ý nghĩa của lớp từ Hán Việt và từ thuần Việt:', s: [['Từ Hán Việt thường mang sắc thái trang trọng, khái quát (như "phu nhân", "quốc gia").', true], ['Sử dụng hợp lí từ Hán Việt phù hợp hoàn cảnh giao tiếp tạo hiệu quả biểu đạt cao.', true], ['Từ Hán Việt đồng nghĩa hoàn toàn nên có thể thay thế tùy tiện trong mọi câu văn dân dã.', false], ['Việc hiểu rõ nghĩa các yếu tố Hán Việt giúp tránh dùng sai nghĩa từ (như "chính thức" và "chính quy").', true]], e: 'Cần dùng đúng sắc thái phong cách, tránh lạm dụng Hán Việt gây gượng gạo.' },
        { ch: 'tacgia', tp: 'Tác giả lớn Văn học Việt Nam', q: 'Xét sự nghiệp sáng tác của các tác giả tiêu biểu trong chương trình Ngữ văn:', s: [['Nguyễn Du là tác giả kiệt tác "Truyện Kiều" và nhiều tập thơ chữ Hán giá trị.', true], ['Chủ tịch Hồ Chí Minh vừa là nhà cách mạng vĩ đại vừa là nhà văn, nhà thơ lớn với "Tuyên ngôn Độc lập", "Nhật kí trong tù".', true], ['Hồ Xuân Hương được mệnh danh là "Bà chúa thơ Nôm" với tiếng nói bênh vực người phụ nữ.', true], ['Vũ Trọng Phụng chuyên sáng tác sử thi cổ đại về thần thoại Hy Lạp.', false]], e: 'Vũ Trọng Phụng nổi tiếng với tiểu thuyết phóng sự hiện thực trào phúng Việt Nam đầu thế kỉ XX.' },
        { ch: 'tacgia', tp: 'Phong cách sáng tác', q: 'Xét sự đa dạng phong cách trong văn học Việt Nam:', s: [['Xuân Diệu được mệnh danh là "nhà thơ mới nhất trong các nhà thơ mới" với khát khao sống mãnh liệt.', true], ['Quang Dũng với "Tây Tiến" thể hiện vẻ đẹp hào hùng và hào hoa của người lính kháng chiến.', true], ['Nguyễn Tuân nổi tiếng với phong cách tài hoa, uyên bác, tiếp cận sự vật dưới góc độ văn hóa – thẩm mĩ.', true], ['Tố Hữu chưa từng viết bất kì bài thơ nào về cách mạng và nhân dân Việt Nam.', false]], e: 'Tố Hữu là lá cờ đầu của thơ ca trữ tình – chính trị cách mạng Việt Nam.' }
      ],
      short: [
        { ch: 'tho', tp: 'Thể thơ truyền thống', q: 'Thể thơ truyền thống của dân tộc Việt Nam gồm các cặp câu 6 tiếng và 8 tiếng xen kẽ gọi là thể thơ gì?', a: 'Lục bát', acc: ['Lục bát', 'lục bát', 'luc bat'], e: 'Thể thơ lục bát (câu 6 – câu 8).' },
        { ch: 'tho', tp: 'Biện pháp tu từ', q: 'Gọi tên biện pháp tu từ trong câu thơ: "Cây dừa sải tay đón gió biển khơi".', a: 'Nhân hóa', acc: ['Nhân hóa', 'nhan hoa', 'Nhân hoá'], e: 'Gán hành động con người ("sải tay đón") cho cây dừa là nhân hóa.' },
        { ch: 'truyen', tp: 'Cấu trúc truyện', q: 'Tên gọi của nhân vật nổi tiếng trong truyện ngắn cùng tên của Nam Cao với tiếng chửi mở đầu ở làng Vũ Đại là ai?', a: 'Chí Phèo', acc: ['Chí Phèo', 'chí phèo', 'Chi Pheo'], e: 'Chí Phèo là nhân vật kiệt tác phản ánh bi kịch tha hóa của nông dân trước 1945.' },
        { ch: 'truyen', tp: 'Tác phẩm truyện 12', q: 'Truyện ngắn nổi tiếng viết về người đàn bà hàng chài và bức ảnh "Chiếc thuyền ngoài xa" do nhà văn nào sáng tác (họ tên)?', a: 'Nguyễn Minh Châu', acc: ['Nguyễn Minh Châu', 'nguyễn minh châu', 'Nguyen Minh Chau'], e: 'Nhà văn Nguyễn Minh Châu sáng tác "Chiếc thuyền ngoài xa" năm 1983.' },
        { ch: 'nghiluan', tp: 'Văn học nghị luận', q: '"Tuyên ngôn Độc lập" khai sinh nước Việt Nam Dân chủ Cộng hòa được đọc vào ngày 2 tháng 9 năm nào?', a: '1945', acc: ['1945'], e: 'Ngày 2/9/1945 tại Quảng trường Ba Đình.' },
        { ch: 'nghiluan', tp: 'Nghị luận trung đại', q: 'Tác phẩm chính luận bất hủ được mệnh danh là "thiên cổ hùng văn" do Nguyễn Trãi viết nhân danh Lê Lợi công bố năm 1428 là gì?', a: 'Bình Ngô đại cáo', acc: ['Bình Ngô đại cáo', 'bình ngô đại cáo', 'Binh Ngo dai cao'], e: 'Bình Ngô đại cáo khẳng định chủ quyền và thắng lợi cuộc khởi nghĩa Lam Sơn.' },
        { ch: 'ky', tp: 'Thể loại Ký', q: 'Thể loại văn học vừa mang tính thời sự điều tra sự thật đời sống xã hội nóng hổi vừa giàu chất văn học gọi là gì?', a: 'Phóng sự', acc: ['Phóng sự', 'phóng sự', 'Phong su'], e: 'Phóng sự kết hợp thông tin xác thực báo chí và bút pháp văn học.' },
        { ch: 'ky', tp: 'Tác phẩm Hồi ký / Nhật ký', q: 'Tác phẩm "Người lái đò Sông Đà" nằm trong tập tùy bút "Sông Đà" (1960) là sáng tác của nhà văn nào?', a: 'Nguyễn Tuân', acc: ['Nguyễn Tuân', 'nguyễn tuân', 'Nguyen Tuan'], e: 'Nguyễn Tuân nổi tiếng với tập tùy bút "Sông Đà".' },
        { ch: 'kich', tp: 'Tác phẩm Bi kịch', q: 'Nhân vật nhà kiến trúc sư tài hoa bị vướng vào bi kịch xung đột giữa khát vọng nghệ thuật với hiện thực trong kịch "Vũ Như Tô" là sáng tác của ai?', a: 'Nguyễn Huy Tưởng', acc: ['Nguyễn Huy Tưởng', 'nguyễn huy tưởng', 'Nguyen Huy Tuong'], e: 'Nhà văn, nhà viết kịch Nguyễn Huy Tưởng sáng tác bi kịch "Vũ Như Tô".' },
        { ch: 'kich', tp: 'Tác phẩm Hài kịch', q: 'Tên nhân vật ông già hà tiện nổi tiếng trong vở hài kịch "Lão hà tiện" của đại văn hào Pháp Molière là ai?', a: 'Harpagon', acc: ['Harpagon', 'Ac-pa-gông', 'Ác-pa-gông'], e: 'Nhân vật Harpagon (Ác-pa-gông) là điển hình cho thói keo kiệt mù quáng.' },
        { ch: 'thongtin', tp: 'Văn bản thông tin', q: 'Thuật ngữ tiếng Pháp/Việt dùng chỉ đoạn văn ngắn ngay dưới nhan đề nhằm tóm tắt thu hút người đọc là gì (nhập từ "sapo")?', a: 'Sapo', acc: ['Sapo', 'sapo', 'sa-pô', 'Sa-pô'], e: 'Sapo (chapeau) tóm tắt trọng tâm bài viết báo chí/thông tin.' },
        { ch: 'thongtin', tp: 'Phương tiện phi ngôn ngữ', q: 'Dạng đồ họa trực quan kết hợp hình ảnh, biểu tượng và số liệu ngắn gọn thường dùng trong văn bản thông tin gọi là gì (viết tắt hoặc tên tiếng Anh)?', a: 'Infographic', acc: ['Infographic', 'infographic', 'đồ họa thông tin'], e: 'Infographic truyền tải thông tin số liệu trực quan, súc tích.' },
        { ch: 'tiengviet', tp: 'Liên kết câu', q: 'Phép liên kết dùng lặp lại một từ ngữ ở câu trước sang câu sau để duy trì chủ đề gọi là phép gì?', a: 'Phép lặp', acc: ['Phép lặp', 'phép lặp', 'Lặp từ ngữ'], e: 'Phép lặp từ ngữ giúp câu đoạn gắn kết chặt chẽ về chủ đề.' },
        { ch: 'tiengviet', tp: 'Chính tả tiếng Việt', q: 'Từ nào viết đúng chính tả giữa "Chỉnh chu" và "Chỉn chu"?', a: 'Chỉn chu', acc: ['Chỉn chu', 'chỉn chu'], e: '"Chỉn chu" (chu đáo, cẩn thận) mới là cách viết chuẩn.' },
        { ch: 'tacgia', tp: 'Tác giả văn học Việt Nam', q: 'Ai là tác giả kiệt tác "Truyện Kiều" gồm 3254 câu thơ lục bát?', a: 'Nguyễn Du', acc: ['Nguyễn Du', 'nguyen du', 'Đại thi hào Nguyễn Du'], e: 'Đại thi hào Nguyễn Du (1765–1820).' },
        { ch: 'tacgia', tp: 'Tác giả văn học', q: 'Ai là tác giả tập thơ "Nhật kí trong tù" (Ngục trung nhật kí)?', a: 'Hồ Chí Minh', acc: ['Hồ Chí Minh', 'ho chi minh', 'Chủ tịch Hồ Chí Minh', 'Bác Hồ'], e: 'Chủ tịch Hồ Chí Minh sáng tác năm 1942–1943.' }
      ]
    },

    history: {
      mcq: [
        // trattu
        { ch: 'trattu', tp: 'Trật tự thế giới sau 1945', q: 'Hội nghị Ianta (2/1945) có sự tham dự của nguyên thủ ba cường quốc nào?', o: ['Liên Xô, Mỹ, Anh', 'Pháp, Đức, Ý', 'Mỹ, Trung Quốc, Nhật Bản', 'Liên Xô, Pháp, Anh'], a: 0, e: 'Gồm Xtalin (Liên Xô), Rudơven (Mỹ) và Sớcsin (Anh).' },
        { ch: 'trattu', tp: 'Liên hợp quốc', q: 'Liên hợp quốc thành lập năm 1945 với mục tiêu hàng đầu là', o: ['Duy trì hòa bình và an ninh quốc tế', 'Lập liên minh quân sự chống châu Âu', 'Thống nhất tiền tệ toàn cầu', 'Phân chia thuộc địa'], a: 0, e: 'Duy trì hòa bình, an ninh quốc tế là mục tiêu bao trùm của LHQ.' },
        { ch: 'trattu', tp: 'Chiến tranh lạnh', q: 'Sự kiện đánh dấu trật tự hai cực Ianta chính thức sụp đổ hoàn toàn là', o: ['Liên Xô tan rã năm 1991', 'Xây tường Berlin năm 1961', 'Chiến tranh Triều Tiên 1950', 'Lập khối NATO 1949'], a: 0, e: 'Liên Xô tan rã cuối năm 1991 kết thúc cực Xô viết và trật tự Ianta.' },
        { ch: 'trattu', tp: 'Chiến tranh lạnh', q: 'Hai khối quân sự đối đầu trực tiếp trong thời kì Chiến tranh lạnh đứng đầu bởi Mỹ và Liên Xô là', o: ['NATO và Tổ chức Hiệp ước Vacsava', 'ASEAN và EU', 'WTO và UNESCO', 'APEC và G7'], a: 0, e: 'NATO (1949) do Mỹ đứng đầu và Vacsava (1955) do Liên Xô đứng đầu.' },
        { ch: 'trattu', tp: 'Trật tự đa cực', q: 'Sau Chiến tranh lạnh (từ năm 1991 đến nay), cục diện thế giới chuyển dịch dần theo xu thế nào?', o: ['Trật tự thế giới đa cực, nhiều trung tâm lấy phát triển kinh tế làm trọng điểm', 'Trật tự đơn cực tuyệt đối vĩnh viễn', 'Quay lại chế độ phong kiến trung cổ', 'Xóa bỏ hoàn toàn mọi tổ chức quốc tế'], a: 0, e: 'Xu thế đa cực phản ánh sự trỗi dậy của nhiều trung tâm kinh tế – chính trị mới (Mỹ, EU, Trung Quốc, Nhật Bản, Ấn Độ...).' },
        { ch: 'trattu', tp: 'Liên hợp quốc', q: 'Cơ quan nào của Liên hợp quốc chịu trách nhiệm chính trong việc duy trì hòa bình và an ninh quốc tế (với 5 nước ủy viên thường trực)?', o: ['Hội đồng Bảo an Liên hợp quốc', 'Ngân hàng Thế giới', 'Tòa án Lao động địa phương', 'Quỹ Nhi đồng thành phố'], a: 0, e: 'Hội đồng Bảo an (gồm 5 nước thường trực Mỹ, Anh, Pháp, Nga, Trung Quốc) quyết định các vấn đề an ninh toàn cầu.' },
        // asean
        { ch: 'asean', tp: 'ASEAN', q: 'Hiệp hội các quốc gia Đông Nam Á (ASEAN) được thành lập ngày 8/8/1967 tại thủ đô nào?', o: ['Băng Cốc (Thái Lan)', 'Hà Nội (Việt Nam)', 'Gia-các-ta (Indonesia)', 'Ma-ni-la (Philippines)'], a: 0, e: 'Kí Tuyên bố Băng Cốc ngày 8/8/1967 gồm 5 nước sáng lập.' },
        { ch: 'asean', tp: 'ASEAN', q: 'Việt Nam chính thức trở thành thành viên thứ 7 của ASEAN vào năm nào?', o: ['1995', '1986', '1991', '2007'], a: 0, e: 'Ngày 28/7/1995 Việt Nam gia nhập ASEAN.' },
        { ch: 'asean', tp: 'Cộng đồng ASEAN', q: 'Cộng đồng ASEAN thành lập cuối năm 2015 dựa trên ba trụ cột chính là', o: ['Chính trị - An ninh, Kinh tế, Văn hóa - Xã hội', 'Quân sự, Năng lượng, Hàng không', 'Nông nghiệp, Công nghiệp, Du lịch', 'Giáo dục, Y tế, Thể thao'], a: 0, e: 'Ba trụ cột: APSC, AEC và ASCC.' },
        { ch: 'asean', tp: 'ASEAN', q: 'Văn kiện kí năm 2007 tạo cơ sở pháp lí và khung thể chế cho Cộng đồng ASEAN là', o: ['Hiến chương ASEAN', 'Hiệp định Giơnevơ', 'Hiệp định Sơ bộ 1946', 'Tuyên ngôn Mỹ'], a: 0, e: 'Hiến chương ASEAN kí tháng 11/2007.' },
        { ch: 'asean', tp: 'Hội nhập ASEAN', q: 'Hiệp ước Thân thiện và Hợp tác ở Đông Nam Á (Hiệp ước Bali) kí năm 1976 đã đặt nền tảng cho điều gì?', o: ['Xác định các nguyên tắc cơ bản quan hệ giữa các nước Đông Nam Á và phát triển ASEAN ổn định', 'Thành lập liên minh tiền tệ duy nhất', 'Phát động chiến tranh lạnh mới', 'Xóa bỏ chủ quyền quốc gia thành viên'], a: 0, e: 'Hiệp ước Bali (TAC 1976) khẳng định nguyên tắc tôn trọng chủ quyền và giải quyết hòa bình bất đồng.' },
        { ch: 'asean', tp: 'Thành viên ASEAN', q: 'Hiện nay tổ chức ASEAN quy tụ tất cả 10 nước Đông Nam Á với quốc gia gia nhập thứ 10 vào năm 1999 là', o: ['Campuchia', 'Việt Nam (1995)', 'Lào (1997)', 'Thái Lan (sáng lập 1967)'], a: 0, e: 'Tháng 4/1999, Campuchia trở thành thành viên thứ 10, hoàn thành ý tưởng ASEAN-10.' },
        // cmt8
        { ch: 'cmt8', tp: 'Cách mạng tháng Tám 1945', q: 'Thắng lợi của Cách mạng tháng Tám năm 1945 lập ra nhà nước nào?', o: ['Nước Việt Nam Dân chủ Cộng hòa', 'Nước CHXHCN Việt Nam', 'Nhà nước phong kiến độc lập', 'Liên bang Đông Dương'], a: 0, e: 'Ngày 2/9/1945 khai sinh nước Việt Nam Dân chủ Cộng hòa.' },
        { ch: 'cmt8', tp: 'Chuẩn bị CMT8', q: 'Mặt trận dân tộc thống nhất rộng rãi do Nguyễn Ái Quốc và Hội nghị Trung ương 8 (5/1941) quyết định thành lập để chuẩn bị tổng khởi nghĩa là', o: ['Mặt trận Việt Minh (Việt Nam Độc lập Đồng minh)', 'Mặt trận Tổ quốc Việt Nam', 'Hội Liên hiệp Quốc dân', 'Đông Dương Cộng sản Đảng'], a: 0, e: 'Mặt trận Việt Minh ra đời tháng 5/1941 tập hợp mọi tầng lớp yêu nước đánh Pháp đuổi Nhật.' },
        { ch: 'cmt8', tp: 'Tổng khởi nghĩa 8/1945', q: 'Bốn tỉnh giành được chính quyền sớm nhất cả nước trong Cách mạng tháng Tám (ngày 18/8/1945) là', o: ['Bắc Giang, Hải Dương, Hà Tĩnh, Quảng Nam', 'Hà Nội, Huế, Sài Gòn, Đà Nẵng', 'Cà Mau, Cần Thơ, An Giang, Sóc Trăng', 'Lạng Sơn, Cao Bằng, Lai Châu, Sơn La'], a: 0, e: '18/8/1945 tại Bắc Giang, Hải Dương, Hà Tĩnh, Quảng Nam giành chính quyền tỉnh lị sớm nhất.' },
        { ch: 'cmt8', tp: 'Thời cơ CMT8', q: 'Sự kiện quốc tế trực tiếp tạo ra thời cơ "ngàn năm có một" cho nhân dân Việt Nam đứng lên Tổng khởi nghĩa tháng 8/1945 là', o: ['Phát xít Nhật đầu hàng quân Đồng minh vô điều kiện (15/8/1945)', 'Chiến tranh thế giới thứ nhất bùng nổ', 'Liên Xô tan rã năm 1991', 'Pháp kí Hiệp định Pari'], a: 0, e: 'Nhật đầu hàng khiến quân Nhật ở Đông Dương rệu rã trước khi quân Đồng minh kịp kéo vào.' },
        { ch: 'cmt8', tp: 'Quốc dân Đại hội Tân Trào', q: 'Tại Quốc dân Đại hội Tân Trào (16–17/8/1945), nhân dân cả nước thông qua quyết định trọng đại nào?', o: ['Tán thành chủ trương Tổng khởi nghĩa của Đảng và cử ra Ủy ban Dân tộc Giải phóng Việt Nam', 'Hoãn khởi nghĩa thêm 5 năm', 'Kí hiệp định nhượng địa cho Nhật', 'Giải tán lực lượng Việt Minh'], a: 0, e: 'Đại hội Tân Trào thông qua 10 chính sách lớn và Lệnh Tổng khởi nghĩa.' },
        { ch: 'cmt8', tp: 'Ý nghĩa CMT8', q: 'Cuộc Cách mạng tháng Tám năm 1945 đã chấm dứt hoàn toàn hai ách thống trị nào đối với dân tộc Việt Nam?', o: ['Chế độ thực dân Pháp – phát xít Nhật và chế độ quân chủ phong kiến hàng nghìn năm', 'Chủ nghĩa tư bản toàn cầu', 'Trật tự hai cực Ianta', 'Chiến tranh biên giới Tây Nam'], a: 0, e: 'Đưa nhân dân Việt Nam từ thân phận nô lệ thành người làm chủ đất nước.' },
        // chongphap
        { ch: 'chongphap', tp: 'Kháng chiến chống Pháp', q: 'Chiến thắng năm 1954 đập tan kế hoạch Nava và buộc Pháp kí Hiệp định Giơnevơ là', o: ['Chiến thắng Điện Biên Phủ', 'Chiến dịch Việt Bắc 1947', 'Chiến dịch Biên giới 1950', 'Chiến dịch Hòa Bình'], a: 0, e: 'Chiến thắng Điện Biên Phủ 7/5/1954 quyết định thắng lợi tại Giơnevơ.' },
        { ch: 'chongphap', tp: 'Kháng chiến chống Pháp', q: 'Thắng lợi Chiến dịch Biên giới thu-đông năm 1950 mang lại ý nghĩa chiến lược nào?', o: ['Giành thế chủ động trên chiến trường chính Bắc Bộ và khai thông biên giới Việt - Trung', 'Buộc Mỹ kí Hiệp định Pari', 'Mở đầu Thế chiến II', 'Lập tổ chức ASEAN'], a: 0, e: 'Biên giới 1950 phá thế bao vây cô lập và giành thế chủ động chiến lược.' },
        { ch: 'chongphap', tp: 'Toàn quốc kháng chiến', q: 'Đêm 19/12/1946, Chủ tịch Hồ Chí Minh ra "Lời kêu gọi toàn quốc kháng chiến" khẳng định đường lối kháng chiến của ta là', o: ['Toàn dân, toàn diện, trường kì, tự lực cánh sinh và tranh thủ sự ủng hộ quốc tế', 'Chỉ đánh bằng thủy quân trong 1 tuần', 'Dựa hoàn toàn vào viện trợ ngoại bang không tự chiến đấu', 'Đầu hàng nhượng bộ'], a: 0, e: 'Kháng chiến toàn dân toàn diện trường kì giúp chuyển hóa tương quan lực lượng.' },
        { ch: 'chongphap', tp: 'Chiến dịch Việt Bắc 1947', q: 'Thắng lợi của quân dân ta trong Chiến dịch Việt Bắc thu-đông năm 1947 đã làm phá sản âm mưu nào của Pháp?', o: ['Âm mưu "đánh nhanh, thắng nhanh" nhằm tiêu diệt cơ quan đầu não kháng chiến', 'Kế hoạch Nava năm 1954', 'Chiến tranh cục bộ của Mỹ', 'Hiệp định Sơ bộ'], a: 0, e: 'Việt Bắc 1947 bảo vệ an toàn căn cứ địa đầu não và buộc Pháp đánh lâu dài.' },
        { ch: 'chongphap', tp: 'Đại hội II của Đảng (1951)', q: 'Đại hội đại biểu toàn quốc lần thứ II của Đảng (2/1951) ở Tuyên Quang đã quyết định đưa Đảng ra hoạt động công khai với tên gọi', o: ['Đảng Lao động Việt Nam', 'Đảng Xã hội Pháp', 'Hội Việt Nam Cách mạng Thanh niên', 'Mặt trận Liên Việt'], a: 0, e: 'Tháng 2/1951 Đảng ra hoạt động công khai mang tên Đảng Lao động Việt Nam.' },
        { ch: 'chongphap', tp: 'Hiệp định Giơnevơ 1954', q: 'Theo Hiệp định Giơnevơ năm 1954 về Đông Dương, ranh giới quân sự tạm thời chia cắt hai miền Việt Nam nằm ở', o: ['Vĩ tuyến 17 (dọc theo sông Bến Hải, Quảng Trị)', 'Vĩ tuyến 38 trên bán đảo Triều Tiên', 'Dãy núi Bạch Mã (vĩ tuyến 16)', 'Sông Mê Kông'], a: 0, e: 'Sông Bến Hải (vĩ tuyến 17) là giới tuyến quân sự tạm thời chờ tổng tuyển cử thống nhất.' },
        // chongmy
        { ch: 'chongmy', tp: 'Kháng chiến chống Mỹ', q: 'Chiến dịch lịch sử giải phóng hoàn toàn miền Nam ngày 30/4/1975 là', o: ['Chiến dịch Hồ Chí Minh', 'Chiến dịch Tây Nguyên', 'Chiến dịch Huế - Đà Nẵng', 'Chiến dịch Đường 9 - Nam Lào'], a: 0, e: 'Chiến dịch Hồ Chí Minh (26–30/4/1975).' },
        { ch: 'chongmy', tp: 'Kháng chiến chống Mỹ', q: 'Thắng lợi "Điện Biên Phủ trên không" tháng 12/1972 đã buộc Mỹ phải', o: ['Kí Hiệp định Pari chấm dứt chiến tranh, lập lại hòa bình ở Việt Nam', 'Rút khỏi Hội nghị Ianta', 'Thừa nhận Pháp', 'Bắt đầu kế hoạch Mác-san'], a: 0, e: 'Sau 12 ngày đêm đánh bại B-52, Mỹ kí Hiệp định Pari ngày 27/1/1973.' },
        { ch: 'chongmy', tp: 'Kháng chiến chống Mỹ', q: 'Phong trào "Đồng khởi" (1959–1960) ở miền Nam đã tạo ra bước ngoặt nào?', o: ['Chuyển cách mạng miền Nam từ thế giữ gìn lực lượng sang thế tiến công', 'Kết thúc chiến tranh năm 1960', 'Làm sụp đổ Liên Xô', 'Pháp bắt đầu xâm lược'], a: 0, e: 'Đồng khởi (tiêu biểu ở Bến Tre) dẫn tới thành lập Mặt trận Dân tộc giải phóng miền Nam.' },
        { ch: 'chongmy', tp: 'Cuộc Tổng tiến công Mậu Thân 1968', q: 'Cuộc Tổng tiến công và nổi dậy Tết Mậu Thân 1968 giáng đòn bất ngờ vào ý chí xâm lược, buộc Mỹ phải', o: ['Tuyên bố "phi Mỹ hóa" chiến tranh, chấm dứt ném bom miền Bắc và ngồi vào bàn đàm phán Pari', 'Rút ngay trong tháng 2/1968 khỏi toàn châu Á', 'Đổ bộ quân sang Liên Xô', 'Từ bỏ đồng minh NATO'], a: 0, e: 'Mậu Thân 1968 đánh bại chiến lược Chiến tranh cục bộ và mở ra mặt trận ngoại giao Pari.' },
        { ch: 'chongmy', tp: 'Chiến dịch Tây Nguyên 1975', q: 'Chiến dịch mở màn cho cuộc Tổng tiến công và nổi dậy Xuân 1975 với trận then chốt Buôn Ma Thuột là', o: ['Chiến dịch Tây Nguyên', 'Chiến dịch Biên giới 1950', 'Chiến dịch Hồ Chí Minh', 'Chiến dịch Việt Bắc'], a: 0, e: 'Chiến dịch Tây Nguyên (4–24/3/1975) mở đầu thắng lợi vang dội Xuân 1975.' },
        { ch: 'chongmy', tp: 'Kháng chiến chống Mỹ', q: 'Khẩu hiệu chiến lược thể hiện vai trò quyết định nhất của hậu phương miền Bắc trong cuộc kháng chiến chống Mỹ là', o: ['"Thóc không thiếu một cân, quân không thiếu một người"', '"Đánh nhanh thắng nhanh trong ba ngày"', '"Đóng cửa hoàn toàn với miền Nam"', '"Thực hiện tự cung tự cấp khép kín"'], a: 0, e: 'Hậu phương lớn miền Bắc dốc toàn lực chi viện sức người sức của cho tiền tuyến miền Nam.' },
        // doimoi
        { ch: 'doimoi', tp: 'Công cuộc Đổi mới', q: 'Đường lối Đổi mới đất nước ở Việt Nam được đề ra tại Đại hội lần thứ mấy (12/1986)?', o: ['Đại hội VI', 'Đại hội IV', 'Đại hội V', 'Đại hội VII'], a: 0, e: 'Đại hội VI (12/1986) khởi xướng công cuộc Đổi mới toàn diện.' },
        { ch: 'doimoi', tp: 'Nội dung Đổi mới kinh tế', q: 'Trọng tâm của đổi mới kinh tế từ năm 1986 là xóa bỏ cơ chế tập trung quan liêu bao cấp, chuyển sang', o: ['Nền kinh tế hàng hóa nhiều thành phần vận động theo cơ chế thị trường có sự quản lí của Nhà nước', 'Nền kinh tế hiện vật hoàn toàn cấm buôn bán', 'Chỉ giữ duy nhất một hợp tác xã nông nghiệp', 'Thu hồi toàn bộ tư liệu sản xuất tư nhân'], a: 0, e: 'Kinh tế thị trường định hướng XHCN giải phóng sức sản xuất xã hội.' },
        { ch: 'doimoi', tp: 'Thành tựu Đổi mới', q: 'Thành tựu nổi bật ngay trong những năm đầu Đổi mới nông nghiệp (Khoán 10 - 1988) là giúp Việt Nam từ nước thiếu ăn trở thành', o: ['Nước xuất khẩu gạo hàng đầu thế giới', 'Nước nhập khẩu lương thực hoàn toàn', 'Nước bỏ hẳn trồng lúa nước', 'Nước chỉ trồng lúa mì'], a: 0, e: 'Chỉ sau vài năm Đổi mới nông nghiệp, năm 1989 Việt Nam vươn lên xuất khẩu gạo.' },
        { ch: 'doimoi', tp: 'Bảo vệ Tổ quốc 1975-1989', q: 'Cuộc chiến đấu bảo vệ biên giới Tây Nam (1975–1979) và biên giới phía Bắc (1979) khẳng định', o: ['Ý chí kiên cường bảo vệ độc lập, chủ quyền toàn vẹn lãnh thổ và nghĩa vụ quốc tế cao cả', 'Sự kết thúc Liên hợp quốc', 'Việt Nam đóng cửa biên giới', 'Phục hồi chế độ thuộc địa'], a: 0, e: 'Bảo vệ vững chắc chủ quyền Tổ quốc và giúp nhân dân Campuchia thoát diệt chủng Pôn Pốt.' },
        { ch: 'doimoi', tp: 'Cơ cấu thành phần kinh tế', q: 'Trong nền kinh tế thị trường định hướng XHCN ở Việt Nam hiện nay, thành phần kinh tế nào đóng vai trò chủ đạo?', o: ['Kinh tế nhà nước (cùng với kinh tế tư nhân là một động lực quan trọng)', 'Kinh tế phong kiến địa chủ', 'Kinh tế thuộc địa thực dân', 'Kinh tế nô lệ'], a: 0, e: 'Kinh tế nhà nước giữ vai trò chủ đạo, kinh tế tư nhân là động lực quan trọng.' },
        { ch: 'doimoi', tp: 'Công nghiệp hóa Đổi mới', q: 'Sau hơn 35 năm Đổi mới, vị thế kinh tế – xã hội của Việt Nam thay đổi rõ rệt khi gia nhập nhóm nước', o: ['Đang phát triển có thu nhập trung bình với quy mô GDP và kim ngạch thương mại tăng nhanh', 'Kém phát triển nhất thế giới', 'Không có quan hệ ngoại giao nào', 'Chưa từng phát triển công nghiệp'], a: 0, e: 'Việt Nam thoát khỏi khủng hoảng kinh tế-xã hội, tỉ lệ hộ nghèo giảm mạnh và hội nhập sâu rộng.' },
        // doingoai
        { ch: 'doingoai', tp: 'Đối ngoại Việt Nam', q: 'Phương châm đối ngoại nhất quán của Việt Nam thời kì Đổi mới là', o: ['Độc lập, tự chủ, hòa bình, hợp tác và phát triển; đa phương hóa, đa dạng hóa', 'Đóng cửa không giao thương', 'Chỉ liên minh quân sự một cực', 'Phụ thuộc hoàn toàn vào viện trợ'], a: 0, e: 'Việt Nam là bạn, đối tác tin cậy và thành viên có trách nhiệm của cộng đồng quốc tế.' },
        { ch: 'doingoai', tp: 'Hội nhập quốc tế', q: 'Năm 2007 đánh dấu mốc hội nhập kinh tế quốc tế quan trọng nào của Việt Nam?', o: ['Chính thức trở thành thành viên thứ 150 của WTO', 'Bắt đầu kế hoạch 5 năm đầu tiên', 'Kí Hiệp định Pari', 'Gia nhập Hội Quốc liên'], a: 0, e: 'Tháng 1/2007 Việt Nam gia nhập Tổ chức Thương mại Thế giới (WTO).' },
        { ch: 'doingoai', tp: 'Ngoại giao Việt Nam', q: 'Sự kiện ngoại giao năm 1995 mở ra chương mới bình thường hóa hoàn toàn quan hệ giữa Việt Nam với hai cường quốc/tổ chức khu vực nào?', o: ['Gia nhập ASEAN và bình thường hóa quan hệ ngoại giao Việt – Mỹ', 'Rút khỏi Liên hợp quốc', 'Tạm ngừng giao thương với toàn châu Âu', 'Kí Hiệp định Sơ bộ'], a: 0, e: 'Năm 1995 Việt Nam gia nhập ASEAN (7/1995) và bình thường hóa quan hệ với Hoa Kỳ (7/1995).' },
        { ch: 'doingoai', tp: 'Vai trò quốc tế của VN', q: 'Việt Nam đã hai lần được bầu với số phiếu tín nhiệm cao làm Ủy viên không thường trực của cơ quan quan trọng nào thuộc LHQ (2008–2009 và 2020–2021)?', o: ['Hội đồng Bảo an Liên hợp quốc', 'Liên minh Bưu chính', 'Hiệp hội Cờ vua', 'Ngân hàng Châu Mỹ'], a: 0, e: 'Việt Nam đóng góp tích cực vào giữ gìn hòa bình quốc tế tại Hội đồng Bảo an LHQ.' },
        { ch: 'doingoai', tp: 'Ngoại giao 1945-1946', q: 'Hiệp định Sơ bộ ngày 6/3/1946 và Tạm ước 14/9/1946 phản ánh sách lược ngoại giao linh hoạt nào của chính quyền cách mạng non trẻ?', o: ['"Hòa để tiến", tránh cùng lúc phải đối đầu nhiều kẻ thù và tranh thủ thời gian chuẩn bị kháng chiến', 'Đầu hàng vĩnh viễn không kháng chiến', 'Tuyên chiến đồng thời với mọi nước lớn', 'Nhường toàn bộ Bắc Bộ cho Tưởng'], a: 0, e: 'Nhân nhượng có nguyên tắc giúp đuổi quân Tưởng về nước và củng cố lực lượng kháng chiến.' },
        { ch: 'doingoai', tp: 'Ngoại giao cây tre', q: 'Bản sắc "Ngoại giao cây tre Việt Nam" được hiểu đúng là', o: ['Gốc vững (lợi ích quốc gia – dân tộc), thân chắc (kiên định nguyên tắc), cành uyển chuyển (linh hoạt sách lược)', 'Chạy theo áp đặt của nước ngoài', 'Cô lập hoàn toàn mọi quốc gia láng giềng', 'Thay đổi liên tục lập trường độc lập'], a: 0, e: 'Vừa kiên định độc lập tự chủ vừa linh hoạt, mềm dẻo hữu nghị vì hòa bình hợp tác.' },
        // hcm
        { ch: 'hcm', tp: 'Chủ tịch Hồ Chí Minh', q: 'Tháng 7/1920, Nguyễn Ái Quốc đọc Sơ thảo luận cương về vấn đề dân tộc và thuộc địa của Lênin và xác định con đường cứu nước theo', o: ['Cách mạng vô sản', 'Cách mạng tư sản kiểu cũ', 'Phong trào Cần Vương phong kiến', 'Cải lương ôn hòa'], a: 0, e: 'Luận cương của Lênin khẳng định con đường cách mạng vô sản.' },
        { ch: 'hcm', tp: 'Chủ tịch Hồ Chí Minh', q: 'Đảng Cộng sản Việt Nam thành lập đầu năm 1930 dưới sự chủ trì của Nguyễn Ái Quốc tại đâu?', o: ['Cửu Long (Hương Cảng, Trung Quốc)', 'Pari (Pháp)', 'Mát-xcơ-va (Liên Xô)', 'Tân Trào (Tuyên Quang)'], a: 0, e: 'Hội nghị hợp nhất đầu năm 1930 tại Cửu Long (Hương Cảng).' },
        { ch: 'hcm', tp: 'Hành trình cứu nước', q: 'Ngày 5/6/1911 tại bến cảng Nhà Rồng, người thanh niên Nguyễn Tất Thành lên tàu ra đi tìm đường cứu nước với tên gọi nào?', o: ['Văn Ba (anh Ba)', 'Lý Thụy', 'Tống Văn Sơ', 'Thầu Chín'], a: 0, e: 'Nguyễn Tất Thành lấy tên Văn Ba làm phụ bếp trên tàu Amiral Latouche-Tréville.' },
        { ch: 'hcm', tp: 'Báo chí & Đào tạo cán bộ', q: 'Tổ chức tiền thân do Nguyễn Ái Quốc sáng lập tại Quảng Châu (6/1925) nhằm truyền bá lí luận cách mạng và đào tạo cán bộ cho Việt Nam là', o: ['Hội Việt Nam Cách mạng Thanh niên (với tờ báo Thanh Niên)', 'Việt Nam Quốc dân Đảng', 'Phục Việt Hội', 'Hội Duy Tân'], a: 0, e: 'Hội Việt Nam Cách mạng Thanh niên mở các lớp huấn luyện cán bộ tại Quảng Châu (1925–1927).' },
        { ch: 'hcm', tp: 'Nguyễn Ái Quốc về nước 1941', q: 'Ngày 28/1/1941, Nguyễn Ái Quốc về nước trực tiếp lãnh đạo cách mạng Việt Nam và chọn nơi nào làm căn cứ đầu tiên?', o: ['Pác Bó (Hà Quảng, Cao Bằng)', 'Cà Mau', 'Huế', 'Sài Gòn'], a: 0, e: 'Bác sống và làm việc tại hang Cốc Bó (Pác Bó, Cao Bằng).' },
        { ch: 'hcm', tp: 'Di sản Hồ Chí Minh', q: 'Năm 1987, tổ chức giáo dục – văn hóa – khoa học quốc tế nào ra nghị quyết tôn vinh Hồ Chí Minh là "Anh hùng giải phóng dân tộc và Nhà văn hóa kiệt xuất của Việt Nam"?', o: ['UNESCO', 'NATO', 'ASEAN', 'OPEC'], a: 0, e: 'UNESCO đã vinh danh Chủ tịch Hồ Chí Minh nhân dịp kỉ niệm 100 năm ngày sinh của Người.' },
        // biendong
        { ch: 'biendong', tp: 'Biển đảo Việt Nam', q: 'Hai quần đảo xa bờ thuộc chủ quyền thiêng liêng của Việt Nam trên Biển Đông là', o: ['Hoàng Sa và Trường Sa', 'Phú Quốc và Côn Đảo', 'Cát Bà và Bạch Long Vĩ', 'Lý Sơn và Phú Quý'], a: 0, e: 'Việt Nam có đầy đủ bằng chứng lịch sử và pháp lí về chủ quyền đối với Hoàng Sa và Trường Sa.' },
        { ch: 'biendong', tp: 'Chứng cứ lịch sử Hoàng Sa', q: 'Dưới triều Nguyễn thế kỉ XIX, lực lượng chuyên trách nào được nhà nước cử ra hằng năm để đo đạc thủy trình, dựng miếu, cắm mốc chủ quyền tại Hoàng Sa – Trường Sa?', o: ['Đội Hoàng Sa và Đội Bắc Hải', 'Hạm đội Đông Ấn', 'Quân đoàn Cờ Đen', 'Thương điếm Hà Lan'], a: 0, e: 'Đội Hoàng Sa kiêm quản Bắc Hải hoạt động liên tục từ thời chúa Nguyễn đến triều Nguyễn.' },
        { ch: 'biendong', tp: 'Chiến lược Biển Đông', q: 'Từ góc độ địa – chiến lược, Biển Đông giữ vai trò quan trọng hàng đầu đối với Việt Nam bởi vì', o: ['Nằm trên tuyến giao thông hàng hải nhộn nhịp hàng đầu thế giới, giàu tài nguyên và có giá trị quốc phòng then chốt', 'Hoàn toàn không có tàu thuyền đi qua', 'Bị đóng băng 12 tháng trong năm', 'Tách biệt hoàn toàn khỏi Thái Bình Dương'], a: 0, e: 'Biển Đông kết nối Thái Bình Dương – Ấn Độ Dương, là tuyến huyết mạch kinh tế và tuyến phòng thủ chiến lược phía Đông.' },
        { ch: 'biendong', tp: 'Pháp lí Biển đảo', q: 'Việt Nam khẳng định và bảo vệ chủ quyền, quyền chủ quyền trên Biển Đông dựa trên cơ sở văn kiện pháp lí quốc tế cốt lõi nào?', o: ['Công ước Liên hợp quốc về Luật Biển năm 1982 (UNCLOS 1982) và Tuyên bố DOC', 'Hòa ước Vécxai 1919', 'Thỏa ước Giơnevơ về Lào 1962', 'Hiệp ước Bắc Đại Tây Dương'], a: 0, e: 'UNCLOS 1982 là cơ sở pháp lí quốc tế quan trọng nhất phân định vùng biển và giải quyết tranh chấp hòa bình.' },
        { ch: 'biendong', tp: 'Chủ quyền biển đảo 1975', q: 'Trong chiến dịch giải phóng miền Nam mùa Xuân 1975, hải quân nhân dân Việt Nam đã tiến ra giải phóng kịp thời các đảo thuộc quần đảo nào?', o: ['Quần đảo Trường Sa', 'Quần đảo Hawaii', 'Quần đảo Kuril', 'Quần đảo Anh'], a: 0, e: 'Tháng 4/1975, lực lượng Hải quân ta giải phóng kịp thời các đảo thuộc quần đảo Trường Sa.' },
        { ch: 'biendong', tp: 'Đơn vị hành chính biển đảo', q: 'Hiện nay, hai quần đảo Hoàng Sa và Trường Sa thuộc đơn vị hành chính cấp huyện đảo của hai địa phương nào?', o: ['Huyện đảo Hoàng Sa (Đà Nẵng) và huyện đảo Trường Sa (Khánh Hòa)', 'Hà Nội và Hải Phòng', 'Cần Thơ và An Giang', 'Sơn La và Lai Châu'], a: 0, e: 'Hoàng Sa trực thuộc TP Đà Nẵng, Trường Sa trực thuộc tỉnh Khánh Hòa.' }
      ],
      tf: [
        { ch: 'trattu', tp: 'Trật tự thế giới đa cực', q: 'Xét xu thế phát triển thế giới sau Chiến tranh lạnh (1991):', s: [['Xu thế hòa bình, hợp tác phát triển trở thành dòng chảy chủ đạo.', true], ['Trật tự chuyển dịch theo hướng đa cực với nhiều trung tâm.', true], ['Toàn cầu hóa và cách mạng khoa học diễn ra mạnh mẽ.', true], ['Mọi quốc gia quay lại chạy đua vũ trang hạt nhân làm ưu tiên duy nhất.', false]], e: 'Các nước đều điều chỉnh chiến lược lấy phát triển kinh tế làm trọng điểm.' },
        { ch: 'trattu', tp: 'Liên hợp quốc', q: 'Xét vai trò và nguyên tắc hoạt động của Liên hợp quốc (1945 – nay):', s: [['Hiến chương Liên hợp quốc nêu cao nguyên tắc bình đẳng chủ quyền giữa các quốc gia.', true], ['Giải quyết các tranh chấp quốc tế bằng biện pháp hòa bình, không đe dọa vũ lực.', true], ['Việt Nam gia nhập Liên hợp quốc năm 1977 và tích cực tham gia lực lượng gìn giữ hòa bình.', true], ['Liên hợp quốc cho phép một nước lớn tự ý thôn tính lãnh thổ nước nhỏ.', false]], e: 'Nguyên tắc cốt lõi của LHQ là tôn trọng độc lập, toàn vẹn lãnh thổ mọi quốc gia.' },
        { ch: 'asean', tp: 'ASEAN & Cộng đồng ASEAN', q: 'Xét quá trình hình thành và phát triển của ASEAN (1967 – nay):', s: [['ASEAN thành lập năm 1967 tại Băng Cốc với 5 quốc gia sáng lập ban đầu.', true], ['Cộng đồng ASEAN chính thức hình thành cuối năm 2015 gồm 3 trụ cột vững chắc.', true], ['Việc Việt Nam gia nhập ASEAN (1995) thúc đẩy quá trình xây dựng ASEAN gồm toàn bộ 10 nước Đông Nam Á.', true], ['Mục tiêu hàng đầu của Cộng đồng ASEAN là ép buộc các nước xóa bỏ bản sắc văn hóa dân tộc.', false]], e: 'ASEAN tôn vinh sự thống nhất trong đa dạng bản sắc văn hóa các nước thành viên.' },
        { ch: 'asean', tp: 'Vai trò của Việt Nam trong ASEAN', q: 'Xét đóng góp của Việt Nam đối với tổ chức ASEAN từ năm 1995 đến nay:', s: [['Việt Nam từng nhiều lần đảm nhiệm thành công vai trò Chủ tịch luân phiên ASEAN (2010, 2020).', true], ['Việt Nam góp phần thúc đẩy kết nạp Lào, Myanmar (1997) và Campuchia (1999) vào mái nhà chung ASEAN.', true], ['Việt Nam luôn phối hợp cùng ASEAN thúc đẩy hòa bình, đoàn kết và vai trò trung tâm của khối.', true], ['Việt Nam chỉ tham gia ASEAN về mảng du lịch và từ chối hợp tác kinh tế.', false]], e: 'Việt Nam là thành viên tích cực trong cả 3 trụ cột Chính trị–An ninh, Kinh tế và Văn hóa–Xã hội.' },
        { ch: 'cmt8', tp: 'Cách mạng tháng Tám 1945', q: 'Xét bối cảnh và ý nghĩa Cách mạng tháng Tám 1945:', s: [['Thời cơ ngàn năm có một xuất hiện khi Nhật đầu hàng Đồng minh.', true], ['Tổng khởi nghĩa thắng lợi nhanh chóng, ít đổ máu trong khoảng 15 ngày.', true], ['Thắng lợi xóa bỏ ách thực dân và phong kiến ở Việt Nam.', true], ['Cách mạng tháng Tám là cuộc nổi dậy tự phát không có sự lãnh đạo của Đảng.', false]], e: 'Sự lãnh đạo chu đáo suốt 15 năm của Đảng và Mặt trận Việt Minh quyết định thắng lợi.' },
        { ch: 'cmt8', tp: 'Bài học kinh nghiệm CMT8', q: 'Xét nghệ thuật chỉ đạo và bài học thắng lợi của Cách mạng tháng Tám năm 1945:', s: [['Kết hợp đấu tranh chính trị của quần chúng với lực lượng vũ trang giải phóng.', true], ['Xây dựng khối đại đoàn kết toàn dân rộng rãi thông qua Mặt trận Việt Minh.', true], ['Nắm bắt đúng thời cơ lịch sử để phát động Tổng khởi nghĩa kịp thời.', true], ['Chờ đợi quân Đồng minh mang độc lập trao tặng sẵn mà không cần nổi dậy.', false]], e: 'Chủ tịch Hồ Chí Minh khẳng định "Đem sức ta mà tự giải phóng cho ta".' },
        { ch: 'chongphap', tp: 'Kháng chiến chống Pháp (1945–1954)', q: 'Xét tiến trình cuộc kháng chiến chống thực dân Pháp (1945–1954):', s: [['Đảng và Chính phủ đã thực hiện đường lối kháng chiến toàn dân, toàn diện, trường kì, tự lực cánh sinh.', true], ['Chiến thắng Việt Bắc (1947) và Biên giới (1950) làm chuyển biến cục diện chiến trường Bắc Bộ.', true], ['Chiến thắng Điện Biên Phủ (7/5/1954) làm xoay chuyển cục diện chiến tranh và ngoại giao Giơnevơ.', true], ['Trong suốt 9 năm kháng chiến, thực dân Pháp hoàn toàn không nhận viện trợ quân sự nào từ Mỹ.', false]], e: 'Từ năm 1950, Mỹ can thiệp sâu và tăng mạnh viện trợ cho Pháp trong kế hoạch Rơve, Đờ Lát, Nava.' },
        { ch: 'chongphap', tp: 'Ý nghĩa Chiến dịch Điện Biên Phủ', q: 'Xét tác động lịch sử của Chiến thắng Điện Biên Phủ năm 1954:', s: [['Đập tan pháo đài "bất khả xâm phạm" và ý chí xâm lược của thực dân Pháp tại Đông Dương.', true], ['Cổ vũ mạnh mẽ phong trào giải phóng dân tộc ở châu Á, châu Phi và Mỹ Latinh.', true], ['Buộc Chính phủ Pháp kí Hiệp định Giơnevơ công nhận độc lập, chủ quyền thống nhất của Việt Nam, Lào, Campuchia.', true], ['Chiến thắng chỉ diễn ra trên biển bằng tàu ngầm hạt nhân.', false]], e: 'Điện Biên Phủ là trận quyết chiến chiến lược trên địa bàn rừng núi Tây Bắc.' },
        { ch: 'chongmy', tp: 'Kháng chiến chống Mỹ (1954–1975)', q: 'Xét thắng lợi cuộc kháng chiến chống Mỹ, cứu nước:', s: [['Tổng tiến công Xuân 1975 gồm 3 chiến dịch lớn: Tây Nguyên, Huế – Đà Nẵng, Hồ Chí Minh.', true], ['Hiệp định Pari 1973 buộc Mỹ rút quân viễn chinh tạo thời cơ "đánh cho ngụy nhào".', true], ['Ngày 30/4/1975 miền Nam hoàn toàn giải phóng, đất nước thống nhất.', true], ['Miền Bắc không có vai trò chi viện gì cho miền Nam.', false]], e: 'Miền Bắc là hậu phương lớn vững chắc chi viện liên tục cho tiền tuyến miền Nam.' },
        { ch: 'chongmy', tp: 'Thắng lợi các chiến lược của Mỹ', q: 'Xét cuộc đấu tranh đánh bại các chiến lược chiến tranh của Mỹ ở miền Nam (1954–1975):', s: [['Chiến thắng Ấp Bắc (1963) mở đầu khả năng đánh bại chiến lược "Chiến tranh đặc biệt".', true], ['Chiến thắng Vạn Tường (1965) và Tết Mậu Thân 1968 làm lung lay chiến lược "Chiến tranh cục bộ".', true], ['Trận "Điện Biên Phủ trên không" (12/1972) giáng đòn quyết định đập tan chiến lược "Việt Nam hóa chiến tranh".', true], ['Mặt trận ngoại giao Pari không đóng góp gì vào thắng lợi chung.', false]], e: 'Đánh bại trên chiến trường tạo thế thắng trên bàn đàm phán ngoại giao "vừa đánh vừa đàm".' },
        { ch: 'doimoi', tp: 'Công cuộc Đổi mới từ 1986', q: 'Xét nội dung và thành tựu công cuộc Đổi mới từ 1986:', s: [['Đổi mới toàn diện đồng bộ, lấy đổi mới kinh tế làm trọng tâm.', true], ['Chuyển từ kế hoạch hóa tập trung bao cấp sang kinh tế thị trường định hướng XHCN.', true], ['Giữ vững định hướng XHCN và mở rộng hội nhập quốc tế.', true], ['Từ 1986, xóa bỏ hoàn toàn vai trò quản lí của Nhà nước.', false]], e: 'Kinh tế thị trường định hướng XHCN luôn có sự quản lí điều tiết vĩ mô của Nhà nước.' },
        { ch: 'doimoi', tp: 'Bài học công cuộc Đổi mới', q: 'Xét những bài học kinh nghiệm rút ra từ quá trình Đổi mới ở Việt Nam:', s: [['Kiên định độc lập dân tộc gắn liền với chủ nghĩa xã hội và vai trò lãnh đạo của Đảng.', true], ['Đổi mới phải lấy lợi ích của nhân dân làm trung tâm, phát huy dân chủ và sức mạnh đại đoàn kết.', true], ['Kết hợp sức mạnh nội lực dân tộc với sức mạnh thời đại trong hội nhập quốc tế.', true], ['Sao chép rập khuôn máy móc mô hình nước ngoài bất chấp đặc điểm thực tiễn Việt Nam.', false]], e: 'Đổi mới sáng tạo xuất phát từ thực tiễn sinh động của đất nước.' },
        { ch: 'doingoai', tp: 'Hoạt động đối ngoại Việt Nam', q: 'Xét tiến trình mở rộng quan hệ đối ngoại của Việt Nam thời kì hiện đại:', s: [['Việt Nam đã thiết lập quan hệ ngoại giao với hầu hết các nước thành viên Liên hợp quốc.', true], ['Việt Nam thiết lập quan hệ Đối tác chiến lược toàn diện với nhiều cường quốc hàng đầu thế giới.', true], ['Kí kết nhiều Hiệp định Thương mại tự do thế hệ mới (CPTPP, EVFTA, RCEP) thúc đẩy xuất khẩu.', true], ['Việt Nam chủ trương dùng biện pháp quân sự gây chiến tranh biên giới để giải quyết bất đồng.', false]], e: 'Việt Nam kiên trì giải quyết mọi bất đồng bằng biện pháp hòa bình trên cơ sở luật pháp quốc tế.' },
        { ch: 'doingoai', tp: 'Ngoại giao giai đoạn 1945–1975', q: 'Xét vai trò mặt trận ngoại giao trong hai cuộc kháng chiến chống Pháp và chống Mỹ:', s: [['Đấu tranh ngoại giao luôn song hành, phối hợp chặt chẽ cùng mặt trận quân sự và chính trị.', true], ['Chủ động mở rộng ngoại giao nhân dân tranh thủ sự ủng hộ của bạn bè yêu chuộng hòa bình thế giới.', true], ['Hiệp định Giơnevơ (1954) và Hiệp định Pari (1973) là những thắng lợi ngoại giao có ý nghĩa lịch sử.', true], ['Suốt thời kì kháng chiến, nước ta không từng kí bất kì văn bản ngoại giao nào.', false]], e: 'Hai hiệp định Giơnevơ 1954 và Pari 1973 đánh dấu mốc son ngoại giao cách mạng Việt Nam.' },
        { ch: 'hcm', tp: 'Chủ tịch Hồ Chí Minh', q: 'Xét những đóng góp vĩ đại của Chủ tịch Hồ Chí Minh đối với dân tộc Việt Nam:', s: [['Tìm ra con đường cứu nước đúng đắn theo chủ nghĩa Mác – Lênin và cách mạng vô sản.', true], ['Sáng lập và rèn luyện Đảng Cộng sản Việt Nam cùng Mặt trận Dân tộc thống nhất.', true], ['Lãnh đạo Cách mạng tháng Tám thành công, soạn thảo Tuyên ngôn Độc lập khai sinh nước VNDCCH.', true], ['Chủ tịch Hồ Chí Minh không có đóng góp nào trong công cuộc kháng chiến chống Pháp và chống Mỹ.', false]], e: 'Bác Hồ là vị lãnh tụ tối cao soi đường thắng lợi cho cả hai cuộc kháng chiến.' },
        { ch: 'hcm', tp: 'Tư tưởng và Đạo đức Hồ Chí Minh', q: 'Xét những giá trị cốt lõi trong Di chúc và tư tưởng Hồ Chí Minh:', s: [['Di chúc (1969) thể hiện niềm tin tất thắng vào sự nghiệp thống nhất Tổ quốc.', true], ['Người căn dặn phải giữ gìn sự đoàn kết thống nhất trong Đảng như giữ gìn con ngươi của mắt mình.', true], ['Chú trọng bồi dưỡng thế hệ cách mạng cho đời sau và chăm lo đời sống nhân dân.', true], ['Tư tưởng Hồ Chí Minh khuyên gạt bỏ truyền thống hiếu học và đại đoàn kết dân tộc.', false]], e: 'Đại đoàn kết dân tộc và vì hạnh phúc nhân dân là sợi chỉ đỏ trong tư tưởng Hồ Chí Minh.' },
        { ch: 'biendong', tp: 'Chủ quyền Biển đảo Việt Nam', q: 'Xét lịch sử xác lập, thực thi chủ quyền của Việt Nam trên Hoàng Sa và Trường Sa:', s: [['Nhà nước phong kiến Việt Nam từ thời chúa Nguyễn – triều Nguyễn đã xác lập chủ quyền liên tục và hòa bình.', true], ['Châu bản triều Nguyễn, Phủ biên tạp lục và bản đồ cổ là những bằng chứng lịch sử xác thực.', true], ['Phát triển kinh tế biển xanh gắn liền với nhiệm vụ bảo vệ an ninh quốc phòng biển đảo.', true], ['Việt Nam chưa từng có cư dân hay lực lượng nào ra khai thác, bảo vệ hai quần đảo Hoàng Sa – Trường Sa.', false]], e: 'Tài liệu lịch sử chứng minh Nhà nước Việt Nam quản lí thực tế Hoàng Sa – Trường Sa hàng trăm năm nay.' },
        { ch: 'biendong', tp: 'Giải pháp bảo vệ Biển Đông', q: 'Xét lập trường nhất quán của Việt Nam về vấn đề Biển Đông hiện nay:', s: [['Kiên quyết, kiên trì bảo vệ độc lập, chủ quyền, quyền chủ quyền và quyền tài phán trên biển.', true], ['Giải quyết tranh chấp bằng biện pháp hòa bình, tuân thủ Hiến chương LHQ và UNCLOS 1982.', true], ['Thúc đẩy thực hiện Tuyên bố DOC và đàm phán Bộ Quy tắc ứng xử COC thực chất hiệu quả.', true], ['Chủ trương đơn phương quân sự hóa gây xung đột vũ trang toàn khu vực.', false]], e: 'Việt Nam kiên trì hòa bình, hữu nghị, hợp tác và tuân thủ luật pháp quốc tế.' }
      ],
      short: [
        { ch: 'trattu', tp: 'Liên hợp quốc', q: 'Tổ chức quốc tế lớn nhất hành tinh được thành lập chính thức nhằm duy trì hòa bình thế giới sau Thế chiến II vào năm nào?', a: '1945', acc: ['1945'], e: 'Hiến chương Liên hợp quốc có hiệu lực ngày 24/10/1945.' },
        { ch: 'trattu', tp: 'Chiến tranh lạnh', q: 'Liên bang Cộng hòa Xã hội Chủ nghĩa Xô viết (Liên Xô) tan rã, khép lại trật tự hai cực Ianta vào năm nào?', a: '1991', acc: ['1991'], e: 'Tháng 12/1991 Liên Xô tan rã hoàn toàn.' },
        { ch: 'asean', tp: 'ASEAN', q: 'Hiệp hội các quốc gia Đông Nam Á (ASEAN) được thành lập vào năm nào?', a: '1967', acc: ['1967'], e: 'Thành lập ngày 8/8/1967 tại Băng Cốc.' },
        { ch: 'asean', tp: 'ASEAN', q: 'Việt Nam chính thức gia nhập Hiệp hội các quốc gia Đông Nam Á (ASEAN) vào năm nào?', a: '1995', acc: ['1995'], e: 'Ngày 28/7/1995 Việt Nam gia nhập ASEAN.' },
        { ch: 'cmt8', tp: 'Cách mạng tháng Tám', q: 'Chủ tịch Hồ Chí Minh đọc bản Tuyên ngôn Độc lập khai sinh nước Việt Nam Dân chủ Cộng hòa vào ngày 2 tháng 9 năm nào?', a: '1945', acc: ['1945'], e: 'Ngày 2/9/1945 tại Quảng trường Ba Đình.' },
        { ch: 'cmt8', tp: 'Tổng khởi nghĩa 1945', q: 'Tên mặt trận dân tộc thống nhất tập hợp toàn dân đứng lên giành chính quyền trong Cách mạng tháng Tám 1945 là gì (viết tắt 2 tiếng)?', a: 'Việt Minh', acc: ['Việt Minh', 'việt minh', 'Viet Minh'], e: 'Mặt trận Việt Minh (thành lập năm 1941).' },
        { ch: 'chongphap', tp: 'Mốc lịch sử hiện đại', q: 'Chiến thắng lịch sử Điện Biên Phủ kết thúc thắng lợi vào năm nào?', a: '1954', acc: ['1954'], e: 'Ngày 7/5/1954 tập đoàn cứ điểm Điện Biên Phủ bị tiêu diệt hoàn toàn.' },
        { ch: 'chongphap', tp: 'Kháng chiến chống Pháp', q: 'Chiến dịch đầu tiên quân ta chủ động mở nhằm khai thông biên giới Việt – Trung thu-đông diễn ra vào năm nào?', a: '1950', acc: ['1950'], e: 'Chiến dịch Biên giới thu-đông năm 1950.' },
        { ch: 'chongmy', tp: 'Mốc lịch sử hiện đại', q: 'Chiến dịch Hồ Chí Minh toàn thắng, giải phóng hoàn toàn miền Nam vào ngày 30 tháng 4 năm nào?', a: '1975', acc: ['1975'], e: 'Ngày 30/4/1975 giải phóng Sài Gòn thống nhất đất nước.' },
        { ch: 'chongmy', tp: 'Hiệp định Pari', q: 'Hiệp định Pari về chấm dứt chiến tranh, lập lại hòa bình ở Việt Nam được kí kết chính thức vào năm nào?', a: '1973', acc: ['1973'], e: 'Ngày 27/1/1973 Hiệp định Pari được kí kết.' },
        { ch: 'doimoi', tp: 'Mốc lịch sử hiện đại', q: 'Đại hội VI của Đảng khởi xướng công cuộc Đổi mới đất nước diễn ra vào năm nào?', a: '1986', acc: ['1986'], e: 'Tháng 12/1986 tại Đại hội VI.' },
        { ch: 'doimoi', tp: 'Bảo vệ biên giới', q: 'Cuộc chiến đấu thắng lợi bảo vệ toàn vẹn biên giới phía Bắc nước ta trước cuộc tấn công quy mô lớn nổ ra vào tháng 2 năm nào?', a: '1979', acc: ['1979'], e: 'Tháng 2/1979 quân dân các tỉnh biên giới phía Bắc kiên cường bảo vệ lãnh thổ.' },
        { ch: 'doingoai', tp: 'Hội nhập WTO', q: 'Việt Nam chính thức gia nhập Tổ chức Thương mại Thế giới (WTO) vào năm nào?', a: '2007', acc: ['2007'], e: 'Tháng 1/2007 Việt Nam trở thành thành viên thứ 150 của WTO.' },
        { ch: 'doingoai', tp: 'Gia nhập Liên hợp quốc', q: 'Nước Cộng hòa Xã hội Chủ nghĩa Việt Nam chính thức trở thành thành viên thứ 149 của Liên hợp quốc vào năm nào?', a: '1977', acc: ['1977'], e: 'Ngày 20/9/1977 Việt Nam gia nhập Liên hợp quốc.' },
        { ch: 'hcm', tp: 'Thành lập Đảng', q: 'Nguyễn Ái Quốc chủ trì Hội nghị hợp nhất các tổ chức cộng sản, thành lập Đảng Cộng sản Việt Nam vào năm nào?', a: '1930', acc: ['1930'], e: 'Đầu năm 1930 (3/2/1930).' },
        { ch: 'hcm', tp: 'Tìm đường cứu nước', q: 'Người thanh niên Nguyễn Tất Thành rời bến cảng Nhà Rồng ra đi tìm đường cứu nước vào ngày 5 tháng 6 năm nào?', a: '1911', acc: ['1911'], e: 'Ngày 5/6/1911 từ Bến Nhà Rồng (Sài Gòn).' },
        { ch: 'biendong', tp: 'Biển đảo Việt Nam', q: 'Quần đảo nằm ở phía bắc Biển Đông hiện là huyện đảo trực thuộc thành phố Đà Nẵng là quần đảo nào?', a: 'Hoàng Sa', acc: ['Hoàng Sa', 'hoàng sa', 'Hoang Sa'], e: 'Huyện đảo Hoàng Sa trực thuộc thành phố Đà Nẵng.' },
        { ch: 'biendong', tp: 'Biển đảo Việt Nam', q: 'Quần đảo xa bờ nằm ở phía nam Biển Đông hiện là huyện đảo thuộc tỉnh Khánh Hòa là quần đảo nào?', a: 'Trường Sa', acc: ['Trường Sa', 'trường sa', 'Truong Sa'], e: 'Huyện đảo Trường Sa trực thuộc tỉnh Khánh Hòa.' }
      ]
    },
    geography: {
      mcq: [
        // vitri_tn
        { ch: 'vitri_tn', tp: 'Vị trí địa lí Việt Nam', q: 'Nước ta nằm hoàn toàn trong vùng nội chí tuyến bán cầu Bắc nên khí hậu mang tính chất nổi bật là', o: ['Nhiệt đới ẩm gió mùa', 'Ôn đới hải dương', 'Cận cực lạnh giá', 'Hoang mạc khô hạn'], a: 0, e: 'Vị trí nội chí tuyến + Biển Đông + gió mùa tạo khí hậu nhiệt đới ẩm gió mùa.' },
        { ch: 'vitri_tn', tp: 'Địa hình Việt Nam', q: 'Đặc điểm cơ bản của địa hình nước ta là đồi núi chiếm khoảng', o: ['3/4 diện tích lãnh thổ, chủ yếu là đồi núi thấp', '1/4 diện tích lãnh thổ', 'Toàn bộ núi cao trên 2000m', '90% đồng bằng châu thổ'], a: 0, e: 'Đồi núi chiếm 3/4 diện tích, trong đó đồi núi thấp dưới 1000m chiếm 85%.' },
        { ch: 'vitri_tn', tp: 'Hệ tọa độ địa lí', q: 'Về mặt tự nhiên, điểm cực Đông trên đất liền nước ta (Mũi Đôi) thuộc tỉnh nào?', o: ['Khánh Hòa', 'Hà Giang', 'Cà Mau', 'Điện Biên'], a: 0, e: 'Cực Bắc ở Hà Giang, cực Nam ở Cà Mau, cực Tây ở Điện Biên và cực Đông ở Khánh Hòa.' },
        { ch: 'vitri_tn', tp: 'Sông ngòi Việt Nam', q: 'Hai hệ thống sông lớn nhất tạo nên hai đồng bằng châu thổ rộng lớn ở hai đầu đất nước là', o: ['Hệ thống sông Hồng và hệ thống sông Mê Kông (Cửu Long)', 'Sông Thu Bồn và sông Ba', 'Sông Mã và sông Cả', 'Sông Kỳ Cùng và sông Bằng Giang'], a: 0, e: 'Sông Hồng bồi tụ ĐBSH và sông Mê Kông bồi tụ ĐBSCL.' },
        { ch: 'vitri_tn', tp: 'Địa hình đất đai', q: 'Loại đất chiếm diện tích lớn nhất ở vùng đồi núi nhiệt đới ẩm nước ta là', o: ['Đất feralit (vàng đỏ trên đá mẹ)', 'Đất đen thảo nguyên ôn đới', 'Đất đài nguyên băng giá', 'Đất cát hoang mạc'], a: 0, e: 'Quá trình feralit diễn ra mạnh ở vùng đồi núi thấp nhiệt đới ẩm tạo nên đất feralit.' },
        { ch: 'vitri_tn', tp: 'Biển Đông & Thiên nhiên', q: 'Nhờ tiếp giáp Biển Đông rộng lớn nên khí hậu nước ta không bị khô hạn như các nước cùng vĩ độ ở Tây Á hay Bắc Phi nhờ có', o: ['Lượng ẩm dồi dào, mưa nhiều quanh năm với gió mùa ẩm', 'Các dòng biển băng lạnh từ Bắc Cực', 'Sa mạc cát bao bọc hoàn toàn', 'Độ cao trung bình toàn lãnh thổ trên 5000m'], a: 0, e: 'Biển Đông cung cấp nguồn ẩm lớn làm dịu tính khắc nghiệt nhiệt đới khô hạn.' },
        // phanhoa
        { ch: 'phanhoa', tp: 'Khí hậu Việt Nam', q: 'Gió mùa Đông Bắc thổi mạnh vào mùa đông gây ra thời tiết lạnh khô đầu mùa và lạnh ẩm cuối mùa chủ yếu ở', o: ['Miền Bắc (từ dãy Bạch Mã trở ra)', 'Đồng bằng sông Cửu Long', 'Tây Nguyên', 'Đông Nam Bộ'], a: 0, e: 'Gió mùa Đông Bắc suy yếu dần và bị chặn lại phần lớn ở dãy Bạch Mã (16°B).' },
        { ch: 'phanhoa', tp: 'Phân hóa Tây - Đông', q: 'Khi dãy Trường Sơn đón gió Tây Nam ẩm đầu hạ, hiện tượng thời tiết đặc trưng xảy ra ở vùng đồng bằng ven biển miền Trung (phía Đông) là', o: ['Hiệu ứng phơn (gió Tây khô nóng)', 'Mưa phùn giá rét quanh năm', 'Bão tuyết kéo dài', 'Sương muối dày đặc tháng 7'], a: 0, e: 'Gió Tây Nam vượt dãy Trường Sơn xuống vùng ven biển Trung Bộ gây gió phơn khô nóng.' },
        { ch: 'phanhoa', tp: 'Đai cao sinh thái', q: 'Ở nước ta, đai ôn đới gió mùa trên núi (độ cao trên 2600m) chỉ xuất hiện duy nhất tại khu vực nào?', o: ['Vùng núi cao Hoàng Liên Sơn (Tây Bắc)', 'Đồng bằng sông Cửu Long', 'Vùng ven biển Duyên hải Nam Trung Bộ', 'Đảo Phú Quốc'], a: 0, e: 'Chỉ dãy Hoàng Liên Sơn mới có đỉnh cao trên 2600m (Fansipan 3147m).' },
        { ch: 'phanhoa', tp: 'Môi trường & Rừng', q: 'Loại rừng có vai trò chủ yếu điều tiết nguồn nước, chống xói mòn đất đầu nguồn và chắn gió cát ven biển là', o: ['Rừng phòng hộ', 'Rừng sản xuất lấy gỗ giấy', 'Vườn cây ăn quả', 'Đồng cỏ chăn nuôi'], a: 0, e: 'Rừng phòng hộ bảo vệ môi trường sinh thái và hạn chế thiên tai.' },
        { ch: 'phanhoa', tp: 'Bảo vệ thiên nhiên', q: 'Vườn quốc gia, khu dự trữ sinh quyển (như Cúc Phương, Cát Tiên, Phong Nha – Kẻ Bàng) được thành lập chủ yếu thuộc loại rừng nào?', o: ['Rừng đặc dụng', 'Rừng trồng cao su lấy mủ', 'Rừng sản xuất công nghiệp', 'Đất chuyên canh lúa'], a: 0, e: 'Rừng đặc dụng bảo tồn thiên nhiên, nguồn gene sinh vật quý hiếm và nghiên cứu khoa học.' },
        { ch: 'phanhoa', tp: 'Thiên tai môi trường', q: 'Thiên tai thường xuyên xảy ra hàng năm vào cuối mùa hạ – đầu thu gây thiệt hại lớn cho vùng ven biển Bắc Trung Bộ và Duyên hải miền Trung là', o: ['Bão nhiệt đới kèm mưa lớn, ngập lụt', 'Động đất cấp 9 hàng tuần', 'Núi lửa phun trào liên tục', 'Băng hà trôi dạt'], a: 0, e: 'Miền Trung nằm trực diện hướng bão Biển Đông đổ bộ và địa hình hẹp dốc dễ ngập lụt.' },
        // dancu
        { ch: 'dancu', tp: 'Dân cư - Đô thị hóa', q: 'Vùng kinh tế có mật độ dân số cao nhất cả nước ta hiện nay là', o: ['Đồng bằng sông Hồng', 'Tây Nguyên', 'Trung du và miền núi Bắc Bộ', 'Bắc Trung Bộ'], a: 0, e: 'ĐBSH có mật độ dân số cao nhất Việt Nam (>1000 người/km²).' },
        { ch: 'dancu', tp: 'Đô thị hóa', q: 'Hai đô thị loại đặc biệt giữ vai trò cực tăng trưởng hàng đầu của nước ta là', o: ['Hà Nội và Thành phố Hồ Chí Minh', 'Cần Thơ và Nha Trang', 'Vinh và Quy Nhơn', 'Lào Cai và Buôn Ma Thuột'], a: 0, e: 'Hà Nội và TP.HCM là hai đô thị loại đặc biệt hàng đầu cả nước.' },
        { ch: 'dancu', tp: 'Lao động việc làm', q: 'Trong bối cảnh công nghiệp hóa, chất lượng nguồn lao động nước ta đang chuyển biến theo hướng nào?', o: ['Tăng nhanh tỉ lệ lao động đã qua đào tạo có bằng cấp, chứng chỉ', 'Giảm hoàn toàn lao động có trình độ đại học', 'Ngưng đào tạo nghề kĩ thuật', '100% lao động chỉ làm nông nghiệp tự cấp'], a: 0, e: 'Năng suất lao động tăng nhờ đẩy mạnh giáo dục nghề nghiệp và chuyển dịch cơ cấu.' },
        { ch: 'dancu', tp: 'Quy mô dân số', q: 'Với quy mô dân số trên 100 triệu người, nước ta đứng thứ bao nhiêu tại khu vực Đông Nam Á?', o: ['Thứ 3 (sau Indonesia và Philippines)', 'Thứ 1 toàn khu vực', 'Thứ 10 thấp nhất khu vực', 'Thứ 8 sau Brunei'], a: 0, e: 'Việt Nam có quy mô dân số đông thứ 3 Đông Nam Á, tạo thị trường tiêu thụ nội địa rộng lớn.' },
        { ch: 'dancu', tp: 'Phân bố dân cư', q: 'Vì sao dân cư nước ta phân bố chưa đồng đều, tập trung đông đúc ở đồng bằng và thưa thớt ở miền núi?', o: ['Do sự khác biệt rõ rệt về điều kiện địa hình, đất đai, giao thông và lịch sử khai thác lãnh thổ', 'Do quy định cấm người dân sống ở núi cao', 'Do miền núi hoàn toàn không có nước mưa', 'Do đồng bằng có nhiệt độ dưới 0 độ C'], a: 0, e: 'Đồng bằng thuận lợi trồng lúa nước, phát triển công nghiệp – dịch vụ – giao thông nên thu hút dân cư.' },
        { ch: 'dancu', tp: 'Xu hướng dân số', q: 'Cơ cấu dân số nước ta hiện nay đang bước nhanh vào xu hướng nào đòi hỏi hoàn thiện sớm hệ thống an sinh xã hội?', o: ['Xu hướng già hóa dân số (tăng tỉ trọng người cao tuổi)', 'Tỉ lệ sinh tăng gấp 5 lần thập niên 1960', 'Không có người trên 60 tuổi', 'Giảm tuổi thọ trung bình xuống 40 tuổi'], a: 0, e: 'Nhờ y tế tiến bộ và mức sinh giảm, Việt Nam đang trong giai đoạn già hóa dân số nhanh.' },
        // nonglamngu
        { ch: 'nonglamngu', tp: 'Nông nghiệp', q: 'Vùng trọng điểm sản xuất lương thực (lúa gạo) và nuôi trồng thủy sản lớn nhất Việt Nam là', o: ['Đồng bằng sông Cửu Long', 'Tây Nguyên', 'Duyên hải Nam Trung Bộ', 'Trung du và miền núi Bắc Bộ'], a: 0, e: 'ĐBSCL đóng góp hơn 50% sản lượng lúa và trên 90% gạo xuất khẩu cả nước.' },
        { ch: 'nonglamngu', tp: 'Cây công nghiệp', q: 'Tây Nguyên là vùng chuyên canh lớn nhất cả nước về cây công nghiệp lâu năm nào?', o: ['Cà phê', 'Cao su', 'Chè xanh trung du', 'Đay và cói'], a: 0, e: 'Đất badan màu mỡ rộng lớn giúp Tây Nguyên dẫn đầu cả nước về cà phê.' },
        { ch: 'nonglamngu', tp: 'Thủy sản', q: 'Điều kiện tự nhiên thuận lợi hàng đầu giúp Duyên hải Nam Trung Bộ phát triển mạnh nghề đánh bắt hải sản xa bờ là', o: ['Đường bờ biển dài, nhiều ngư trường trọng điểm và nhiều vũng vịnh neo đậu tàu thuyền', 'Rừng ngập mặn lớn nhất thế giới', 'Mùa đông băng giá', 'Hoàn toàn không có bão'], a: 0, e: 'Ngư trường Ninh Thuận – Bình Thuận – BR-VT giàu hải sản và bờ biển nhiều vũng vịnh kín gió.' },
        { ch: 'nonglamngu', tp: 'Chuyển dịch nông nghiệp', q: 'Xu hướng phát triển nông nghiệp hiện đại ở nước ta hiện nay nhấn mạnh mô hình nào?', o: ['Nông nghiệp hàng hóa, công nghệ cao, nông nghiệp hữu cơ và kinh tế tuần hoàn gắn chuỗi giá trị', 'Phá rừng đốt nương rẫy du canh du cư', 'Chỉ trồng một giống lúa năng suất thấp tự ăn', 'Bỏ qua tiêu chuẩn an toàn xuất khẩu'], a: 0, e: 'Nông nghiệp xanh, truy xuất nguồn gốc và chế biến sâu giúp nâng cao giá trị nông sản.' },
        { ch: 'nonglamngu', tp: 'Lâm nghiệp', q: 'Việc giao đất, giao rừng cho hộ dân và gắn phát triển lâm nghiệp với chế biến gỗ rừng trồng góp phần', o: ['Tăng độ che phủ rừng, bảo vệ môi trường sinh thái và nâng cao thu nhập vùng miền núi', 'Phá hủy toàn bộ rừng nguyên sinh', 'Ngăn không cho cây tái sinh', 'Xóa bỏ mọi sản phẩm lâm sản'], a: 0, e: 'Việt Nam hiện là một trong các nước xuất khẩu gỗ và lâm sản hàng đầu thế giới từ rừng trồng hợp pháp.' },
        { ch: 'nonglamngu', tp: 'Cây công nghiệp phía Bắc', q: 'Vùng Trung du và miền núi Bắc Bộ dẫn đầu cả nước về diện tích và sản lượng cây công nghiệp lâu năm cận nhiệt nào?', o: ['Chè (Thái Nguyên, Phú Thọ, Hà Giang, Tuyên Quang...)', 'Cao su và dừa Bến Tre', 'Hồ tiêu Đông Nam Bộ', 'Thốt nốt An Giang'], a: 0, e: 'Khí hậu có mùa đông lạnh và đất feralit tạo thuận lợi lớn cho cây chè cận nhiệt.' },
        // congnghiep
        { ch: 'congnghiep', tp: 'Công nghiệp', q: 'Trung tâm công nghiệp có quy mô giá trị sản xuất lớn nhất cả nước ta là', o: ['Thành phố Hồ Chí Minh', 'Đà Lạt', 'Pleiku', 'Hà Giang'], a: 0, e: 'TP.HCM giữ vị trí trung tâm công nghiệp lớn nhất cả nước.' },
        { ch: 'congnghiep', tp: 'Công nghiệp năng lượng', q: 'Vùng có tiềm năng thủy điện lớn nhất nước ta (các nhà máy Sơn La, Hòa Bình, Lai Châu) là', o: ['Trung du và miền núi Bắc Bộ', 'Đồng bằng sông Cửu Long', 'Đồng bằng sông Hồng', 'Đông Nam Bộ'], a: 0, e: 'Hệ thống sông Hồng – sông Đà địa hình dốc lớn cho trữ năng thủy điện lớn nhất.' },
        { ch: 'congnghiep', tp: 'Công nghiệp khai khoáng', q: 'Bể than đá antraxit lớn nhất và chất lượng tốt nhất nước ta tập trung ở tỉnh nào?', o: ['Quảng Ninh', 'Lâm Đồng', 'Cần Thơ', 'An Giang'], a: 0, e: 'Quảng Ninh chiếm hơn 90% trữ lượng than đá cả nước.' },
        { ch: 'congnghiep', tp: 'Chuyển dịch công nghiệp', q: 'Ngành công nghiệp nào đang vươn lên giữ tỉ trọng lớn nhất trong giá trị xuất khẩu công nghiệp của Việt Nam hiện nay?', o: ['Công nghiệp chế biến, chế tạo (đặc biệt là điện tử, máy tính, linh kiện, dệt may, da giày)', 'Khai thác đá vôi thô', 'Sản xuất đèn dầu thủ công', 'Chỉ khai thác than bùn'], a: 0, e: 'Công nghiệp chế biến, chế tạo (sản xuất sản phẩm điện tử) là động lực xuất khẩu chủ lực.' },
        { ch: 'congnghiep', tp: 'Năng lượng tái tạo', q: 'Hai tỉnh vùng Duyên hải Nam Trung Bộ phát triển mạnh mẽ bậc nhất cả nước về điện mặt trời và điện gió nhờ số giờ nắng cao và gió mạnh quanh năm là', o: ['Ninh Thuận và Bình Thuận', 'Hà Giang và Cao Bằng', 'Sơn La và Điện Biên', 'Hưng Yên và Thái Bình'], a: 0, e: 'Ninh Thuận – Bình Thuận hội tụ bức xạ mặt trời cao và gió mùa ổn định thích hợp điện sạch.' },
        { ch: 'congnghiep', tp: 'Công nghiệp dầu khí', q: 'Mỏ dầu khí lớn đầu tiên được khai thác ở thềm lục địa phía Nam Việt Nam là', o: ['Mỏ Bạch Hổ (bể Cửu Long)', 'Mỏ than Na Dương', 'Mỏ bauxite Tân Rai', 'Mỏ apatit Lào Cai'], a: 0, e: 'Khai thác dầu thô và khí tự nhiên tập trung chủ yếu tại bể Cửu Long và Nam Côn Sơn.' },
        // dichvu
        { ch: 'dichvu', tp: 'Giao thông vận tải', q: 'Tuyến đường bộ huyết mạch xuyên suốt đất nước nối từ Lạng Sơn đến Cà Mau là', o: ['Quốc lộ 1 (QL1A)', 'Quốc lộ 5', 'Quốc lộ 14', 'Quốc lộ 51'], a: 0, e: 'Quốc lộ 1 là trục xương sống nối liền hầu hết các vùng kinh tế cả nước.' },
        { ch: 'dichvu', tp: 'Du lịch Việt Nam', q: 'Di sản thiên nhiên thế giới nổi tiếng hai lần UNESCO vinh danh về thẩm mĩ và địa chất ở Đông Bắc là', o: ['Vịnh Hạ Long (Quảng Ninh)', 'Vườn quốc gia Cúc Phương', 'Hồ Ba Bể', 'Bãi biển Mũi Né'], a: 0, e: 'Vịnh Hạ Long (nay mở rộng Quần đảo Cát Bà) là biểu tượng du lịch Việt Nam.' },
        { ch: 'dichvu', tp: 'Chuyển dịch cơ cấu kinh tế', q: 'Xu hướng chuyển dịch cơ cấu GDP theo ngành kinh tế ở Việt Nam hiện nay là', o: ['Giảm tỉ trọng nông - lâm - thủy sản, tăng tỉ trọng công nghiệp - xây dựng và dịch vụ', 'Tăng mạnh tỉ trọng nông nghiệp thuần túy', 'Giảm mạnh công nghiệp và dịch vụ', 'Giữ nguyên không đổi'], a: 0, e: 'Công nghiệp hóa làm tăng tỉ trọng khu vực II và III.' },
        { ch: 'dichvu', tp: 'Hàng hải & Cảng biển', q: 'Cụm cảng biển nước sâu cửa ngõ quốc tế lớn nhất khu vực phía Bắc nước ta là', o: ['Cảng Hải Phòng (Lạch Huyện) và cụm cảng Quảng Ninh', 'Cảng sông Cà Mau', 'Cảng Tây Nguyên', 'Cảng Hòa Bình'], a: 0, e: 'Cảng nước sâu Lạch Huyện (Hải Phòng) đón được tàu trọng tải lớn đi thẳng quốc tế.' },
        { ch: 'dichvu', tp: 'Đường sắt & Hàng không', q: 'Hai đầu mối hàng không quốc tế nhộn nhịp nhất đóng vai trò cửa ngõ bầu trời của Việt Nam là', o: ['Sân bay quốc tế Nội Bài (Hà Nội) và Tân Sơn Nhất (TP.HCM)', 'Sân bay Côn Đảo và Điện Biên', 'Sân bay Pleiku và Cà Mau', 'Sân bay Rạch Giá và Chu Lai'], a: 0, e: 'Nội Bài (miền Bắc) và Tân Sơn Nhất (miền Nam) chiếm lượng lớn hành khách hàng không quốc tế.' },
        { ch: 'dichvu', tp: 'Thương mại điện tử', q: 'Ngành dịch vụ nào phát triển bùng nổ ở Việt Nam gần đây nhờ hạ tầng 4G/5G và thanh toán không tiền mặt?', o: ['Thương mại điện tử, logistics giao vận và dịch vụ số', 'Buôn bán đổi vật tự cấp thời nguyên thủy', 'Chở thư bằng ngựa trạm', 'Đánh điện báo Morse thủ công'], a: 0, e: 'Kinh tế số và thương mại điện tử tăng trưởng hai con số mỗi năm.' },
        // vung_bac
        { ch: 'vung_bac', tp: 'Đồng bằng sông Hồng', q: 'Thế mạnh nổi bật hàng đầu giúp Đồng bằng sông Hồng trở thành vùng có năng suất lúa cao và công nghiệp dịch vụ phát triển bậc nhất miền Bắc là', o: ['Đất phù sa màu mỡ, nguồn lao động dồi dào có trình độ chuyên môn kĩ thuật cao và kết cấu hạ tầng đồng bộ', 'Diện tích đất badan lớn nhất cả nước', 'Có mỏ dầu khí ngoài khơi Bạch Hổ', 'Dân cư thưa thớt nhất nước'], a: 0, e: 'ĐBSH hội tụ nhân lực chất lượng cao, thủ đô Hà Nội và cảng biển Hải Phòng.' },
        { ch: 'vung_bac', tp: 'Trung du và miền núi Bắc Bộ', q: 'Khoáng sản nhiên liệu và kim loại có trữ lượng hàng đầu nước ta tại Trung du và miền núi Bắc Bộ gồm', o: ['Than đá (Thái Nguyên...), sắt (Yên Bái, Thái Nguyên), apatit (Lào Cai), đồng, chì – kẽm', 'Bauxite toàn bộ nằm ở Cà Mau', 'Dầu khí tập trung trên đỉnh Fansipan', 'Không có khoáng sản nào'], a: 0, e: 'TDMNBB là vùng giàu tài nguyên khoáng sản bậc nhất Việt Nam (apatit Lào Cai, sắt, đất hiếm...).' },
        { ch: 'vung_bac', tp: 'ĐBSH - Vùng kinh tế trọng điểm Bắc Bộ', q: 'Tam giác tăng trưởng kinh tế năng động nhất vùng Đồng bằng sông Hồng nối liền ba thành phố nào?', o: ['Hà Nội – Hải Phòng – Hạ Long (Quảng Ninh)', 'Lào Cai – Sơn La – Điện Biên', 'Huế – Đà Nẵng – Quy Nhơn', 'Cà Mau – Bạc Liêu – Sóc Trăng'], a: 0, e: 'Tam giác phát triển Hà Nội – Hải Phòng – Quảng Ninh dẫn dắt kinh tế phía Bắc.' },
        { ch: 'vung_bac', tp: 'Chăn nuôi vùng Bắc', q: 'Thế mạnh đặc trưng giúp Trung du và miền núi Bắc Bộ phát triển mạnh đàn trâu, bò thịt – bò sữa và cây dược liệu ôn đới là', o: ['Nhiều đồng cỏ trên cao nguyên (Mộc Châu, Sơn La) và mùa đông lạnh', 'Toàn bộ diện tích là cát ngập mặn', 'Không có đồi núi cao', 'Nhiệt độ quanh năm trên 40 độ C'], a: 0, e: 'Cao nguyên Mộc Châu mát mẻ, đồng cỏ rộng rất phù hợp chăn nuôi đại gia súc và trồng cây ăn quả ôn đới.' },
        { ch: 'vung_bac', tp: 'Chuyển dịch cơ cấu ĐBSH', q: 'Vấn đề cần giải quyết hàng đầu trong phát triển kinh tế – xã hội tại Đồng bằng sông Hồng hiện nay là', o: ['Dân số đông mật độ rất cao, ô nhiễm môi trường công nghiệp – đô thị và chuyển dịch lao động nông thôn', 'Thiếu hoàn toàn lao động trẻ', 'Không có bất kì tuyến đường sắt hay đường bộ nào', 'Độ che phủ băng tuyết quá lớn'], a: 0, e: 'Mật độ dân số cao gây áp lực lên việc làm, hạ tầng giao thông và môi trường đô thị.' },
        { ch: 'vung_bac', tp: 'Kinh tế cửa khẩu phía Bắc', q: 'Kinh tế cửa khẩu sôi động giữa TDMNBB với thị trường rộng lớn phía Nam Trung Quốc gắn với các cửa khẩu trọng điểm nào?', o: ['Hữu Nghị (Lạng Sơn), Lào Cai (Lào Cai), Móng Cái (Quảng Ninh - ĐBSH)', 'Cửa khẩu Mộc Bài (Tây Ninh)', 'Cửa khẩu Cha Lo (Quảng Bình)', 'Cửa khẩu Tịnh Biên (An Giang)'], a: 0, e: 'Cửa khẩu Lào Cai, Hữu Nghị là cầu nối giao thương đường bộ – đường sắt quan trọng với Trung Quốc.' },
        // vung_trung
        { ch: 'vung_trung', tp: 'Bắc Trung Bộ', q: 'Ý nghĩa kinh tế quan trọng nhất của hệ thống cảng biển nước sâu (Nghi Sơn, Vũng Áng, Chân Mây) kết hợp các đường ngang 7, 8, 9 ở Bắc Trung Bộ là', o: ['Phát triển mạnh kinh tế mở, giao thương hành lang kinh tế Đông – Tây nối biển Đông với Lào và Đông Bắc Thái Lan', 'Ngăn tàu thuyền không cho cập bờ', 'Chỉ dùng để trồng lúa nước', 'Thay thế toàn bộ đường hàng không'], a: 0, e: 'Bắc Trung Bộ là cửa ngõ ra biển gần nhất của tiểu vùng sông Mê Kông mở rộng.' },
        { ch: 'vung_trung', tp: 'Duyên hải Nam Trung Bộ', q: 'Cơ cấu kinh tế biển tổng hợp của Duyên hải Nam Trung Bộ phát triển mạnh các ngành nào?', o: ['Khai thác hải sản xa bờ, cảng biển trung chuyển quốc tế, du lịch biển đảo và sản xuất muối', 'Khai thác than đá ngầm trong núi cao', 'Chuyên canh lúa mì ôn đới', 'Đóng tàu phá băng Bắc Cực'], a: 0, e: 'Duyên hải Nam Trung Bộ nổi tiếng du lịch biển (Đà Nẵng, Nha Trang, Mũi Né), cảng Vân Phong – Quy Nhơn và đánh bắt cá.' },
        { ch: 'vung_trung', tp: 'Tây Nguyên', q: 'Loại đất tạo nên lợi thế tuyệt đối cho Tây Nguyên trong phát triển cây công nghiệp lâu năm (cà phê, cao su, hồ tiêu) là', o: ['Đất đỏ badan phân bố thành những cao nguyên xếp tầng rộng lớn', 'Đất mặn ngập triều ven biển', 'Đất phèn đồng bằng thấp', 'Đất xám bạc màu vùng núi đá vôi'], a: 0, e: 'Đất badan tơi xốp giàu dinh dưỡng phân bố trên các cao nguyên Đắk Lắk, Gia Lai, Lâm Đồng.' },
        { ch: 'vung_trung', tp: 'Thế mạnh năng lượng Tây Nguyên', q: 'Ngoài thủy điện trên hệ thống sông Xê Xan – Xrêpôk – Đồng Nai, Tây Nguyên còn phát triển mạnh nguồn tài nguyên công nghiệp nào?', o: ['Khai thác quặng bauxite sản xuất alumin (Tân Rai, Nhân Cơ) và điện gió – điện mặt trời', 'Khai thác dầu khí ngoài khơi', 'Khai thác than đá antraxit Quảng Ninh', 'Đóng tàu viễn dương'], a: 0, e: 'Tây Nguyên nắm giữ trữ lượng quặng bauxite lớn nhất cả nước và tiềm năng năng lượng tái tạo dồi dào.' },
        { ch: 'vung_trung', tp: 'Khắc phục thiên tai miền Trung', q: 'Biện pháp vừa bảo vệ môi trường vừa mang lại sinh kế bền vững ở vùng đồi gò phía Tây Bắc Trung Bộ là', o: ['Trồng rừng đầu nguồn gắn với phát triển mô hình nông – lâm kết hợp và chăn nuôi đại gia súc', 'Chặt trắng toàn bộ rừng phòng hộ', 'Lấp hết các cửa sông ven biển', 'Dừng mọi hoạt động sản xuất'], a: 0, e: 'Bảo vệ rừng đầu nguồn hạn chế lũ quét, giữ nước và kết hợp kinh tế vườn rừng.' },
        { ch: 'vung_trung', tp: 'Vùng đồng bằng ven biển miền Trung', q: 'Vì sao các tỉnh Duyên hải miền Trung có tiềm năng lớn trong sản xuất muối công nghiệp (như Cà Ná, Sa Huỳnh)?', o: ['Nhiều giờ nắng, nhiệt độ cao, nước biển độ mặn cao và ít sông lớn đổ trực tiếp làm ngọt nước', 'Mưa dầm 300 ngày mỗi năm', 'Nước biển đóng băng hoàn toàn', 'Đất phù sa quá dày che khuất biển'], a: 0, e: 'Nắng nhiều và độ mặn nước biển cao ở cực Nam Trung Bộ rất thuận lợi làm muối sạch.' },
        // vung_nam
        { ch: 'vung_nam', tp: 'Đông Nam Bộ', q: 'Vùng kinh tế dẫn đầu cả nước về quy mô GRDP, giá trị sản xuất công nghiệp và thu hút vốn FDI là', o: ['Đông Nam Bộ', 'Tây Nguyên', 'Bắc Trung Bộ', 'TDMNBB'], a: 0, e: 'Đông Nam Bộ là đầu tàu kinh tế công nghiệp – tài chính lớn nhất Việt Nam.' },
        { ch: 'vung_nam', tp: 'Đông Nam Bộ - Nông nghiệp', q: 'Hai cây công nghiệp lâu năm chiếm diện tích lớn hàng đầu trên vùng đất xám phù sa cổ và đất badan của Đông Nam Bộ là', o: ['Cao su và Điều (cùng hồ tiêu)', 'Chè và quế hồi', 'Cây đay và cói nước lợ', 'Lúa mì và táo ôn đới'], a: 0, e: 'Đông Nam Bộ đứng đầu cả nước về diện tích cao su và điều.' },
        { ch: 'vung_nam', tp: 'Đồng bằng sông Cửu Long', q: 'Vấn đề môi trường và tự nhiên cấp bách hàng đầu đe dọa sản xuất nông nghiệp ở Đồng bằng sông Cửu Long vào mùa khô là', o: ['Hạn hán, thiếu nước ngọt thượng nguồn và xâm nhập mặn lấn sâu vào nội đồng', 'Băng giá và tuyết rơi dày', 'Động đất núi lửa phun trào', 'Lũ ống từ đỉnh núi cao trên 3000m'], a: 0, e: 'Địa hình thấp phẳng cộng biến đổi khí hậu khiến ĐBSCL chịu xâm nhập mặn nghiêm trọng.' },
        { ch: 'vung_nam', tp: 'Giải pháp cho ĐBSCL', q: 'Để sử dụng hợp lí và cải tạo tự nhiên thích ứng biến đổi khí hậu ở ĐBSCL, giải pháp cốt lõi là', o: ['Chủ động "sống chung với lũ/mặn", chuyển đổi cơ cấu cây trồng thủy sản lợ – mặn và phát triển kinh tế xanh', 'Đắp tường bao quanh toàn vùng ngăn hết nước biển lẫn nước sông', 'Bỏ hoang toàn bộ đất nông nghiệp', 'Phá bỏ toàn bộ rừng tràm, rừng ngập mặn'], a: 0, e: 'Mô hình tôm – lúa luân canh, thủy lợi thông minh và bảo vệ rừng ngập mặn giúp ĐBSCL thích ứng bền vững.' },
        { ch: 'vung_nam', tp: 'Giao thông & Cảng phía Nam', q: 'Cảng nước sâu cửa ngõ quốc tế quy mô hàng đầu ở vùng Đông Nam Bộ (tỉnh Bà Rịa – Vũng Tàu) đón tàu mẹ đi châu Âu, Bắc Mỹ là', o: ['Cụm cảng Cái Mép – Thị Vải', 'Cảng Lào Cai', 'Cảng Hòa Bình', 'Cảng Pleiku'], a: 0, e: 'Cảng Cái Mép – Thị Vải là cảng trung chuyển nước sâu trọng điểm phía Nam.' },
        { ch: 'vung_nam', tp: 'Trung tâm tài chính TP.HCM', q: 'Đô thị hạt nhân giữ vai trò trung tâm kinh tế, tài chính, thương mại, khoa học công nghệ hàng đầu cả nước tại Đông Nam Bộ là', o: ['Thành phố Hồ Chí Minh', 'Thành phố Cần Thơ', 'Thành phố Thủ Dầu Một', 'Thành phố Biên Hòa'], a: 0, e: 'TP.HCM là cực tăng trưởng kinh tế lớn nhất cả nước và hạt nhân Vùng kinh tế trọng điểm phía Nam.' },
        // biendao
        { ch: 'biendao', tp: 'Biển đảo Việt Nam', q: 'Đường bờ biển nước ta kéo dài khoảng 3260 km từ tỉnh Quảng Ninh đến tỉnh nào?', o: ['Kiên Giang', 'Cà Mau', 'Bình Thuận', 'Khánh Hòa'], a: 0, e: 'Từ Móng Cái (Quảng Ninh) đến Hà Tiên (Kiên Giang).' },
        { ch: 'biendao', tp: 'Các vùng biển VN', q: 'Theo Luật Biển Việt Nam 2012 và UNCLOS 1982, vùng biển tiếp liền và nằm ngoài lãnh hải, cùng với lãnh hải hợp thành vùng rộng 24 hải lí từ đường cơ sở là', o: ['Vùng tiếp giáp lãnh hải', 'Nội thủy phía trong đường cơ sở', 'Biển cả quốc tế', 'Thềm lục địa ngoài 350 hải lí'], a: 0, e: 'Lãnh hải rộng 12 hải lí, tiếp giáp lãnh hải thêm 12 hải lí (cộng lại cách đường cơ sở 24 hải lí).' },
        { ch: 'biendao', tp: 'Vùng đặc quyền kinh tế', q: 'Vùng đặc quyền kinh tế biển của Việt Nam có chiều rộng tính từ đường cơ sở ra phía biển tối đa là bao nhiêu hải lí?', o: ['200 hải lí', '12 hải lí', '24 hải lí', '50 hải lí'], a: 0, e: 'Theo UNCLOS 1982, vùng đặc quyền kinh tế rộng 200 hải lí tính từ đường cơ sở.' },
        { ch: 'biendao', tp: 'Tài nguyên biển đảo', q: 'Ngành công nghiệp khai khoáng biển mang lại nguồn ngoại tệ lớn và năng lượng cho Việt Nam hiện nay là', o: ['Khai thác dầu thô, khí tự nhiên ở thềm lục địa phía Nam và cát thủy tinh – titan ven biển', 'Khai thác băng vĩnh cửu trên biển', 'Khai thác quặng sắt trên mặt nước', 'Đào than đá dưới rãnh Mariana'], a: 0, e: 'Dầu khí thềm lục địa là nguồn lực kinh tế biển trọng yếu của đất nước.' },
        { ch: 'biendao', tp: 'Đảo & Quần đảo VN', q: 'Đảo tự nhiên có diện tích lớn nhất Việt Nam (tỉnh Kiên Giang), nổi tiếng với du lịch biển đảo và kinh tế biển là', o: ['Đảo Phú Quốc', 'Đảo Lý Sơn', 'Đảo Cồn Cỏ', 'Đảo Bạch Long Vĩ'], a: 0, e: 'Phú Quốc ("đảo Ngọc") là đảo lớn nhất Việt Nam thuộc tỉnh Kiên Giang.' },
        { ch: 'biendao', tp: 'Bảo vệ môi trường biển', q: 'Giải pháp cấp thiết nhất để phát triển bền vững nghề cá và bảo vệ môi trường biển đảo nước ta là', o: ['Chống đánh bắt bất hợp pháp (IUU), cấm dùng chất nổ/xung điện và bảo vệ rạn san hô, rừng ngập mặn', 'Đổ toàn bộ rác thải sinh hoạt trực tiếp xuống biển', 'Tăng cường đánh bắt hủy diệt bằng lưới mắt nhỏ sát bờ', 'Lấp hết các vịnh biển sâu'], a: 0, e: 'Khai thác hải sản có trách nhiệm kết hợp nuôi biển công nghệ cao bảo đảm sinh kế lâu dài.' }
      ],
      tf: [
        { ch: 'vitri_tn', tp: 'Vị trí địa lí & Tự nhiên nhiệt đới', q: 'Xét ảnh hưởng của vị trí địa lí và Biển Đông đến thiên nhiên Việt Nam:', s: [['Việt Nam nằm ở rìa phía đông bán đảo Đông Dương, giáp Biển Đông tạo khí hậu nhiệt đới ẩm gió mùa giàu độ ẩm.', true], ['Thiên nhiên có lượng bức xạ mặt trời lớn, nhiệt độ trung bình năm trên 20°C ở hầu hết vùng đồng bằng.', true], ['Sông ngòi nước ta có mạng lưới dày đặc, nhiều nước và giàu phù sa.', true], ['Do nằm gần xích đạo nên toàn bộ lãnh thổ Việt Nam có 6 tháng băng tuyết phủ trắng đồng bằng.', false]], e: 'Khí hậu nhiệt đới ẩm giúp cây trồng sinh trưởng quanh năm, không có mùa đông băng tuyết ở đồng bằng.' },
        { ch: 'vitri_tn', tp: 'Địa hình đồi núi & Đồng bằng', q: 'Xét đặc điểm chung của địa hình nước ta:', s: [['Địa hình đồi núi chiếm khoảng 3/4 diện tích nhưng chủ yếu là đồi núi thấp dưới 1000m.', true], ['Cấu trúc địa hình gồm hai hướng chính là Tây Bắc – Đông Nam và vòng cung.', true], ['Hai đồng bằng châu thổ lớn nhất cả nước là Đồng bằng sông Hồng và Đồng bằng sông Cửu Long.', true], ['Địa hình nước ta có độ dốc bằng 0 tuyệt đối trên khắp 100% lãnh thổ.', false]], e: 'Địa hình nhiều đồi núi cắt xẻ và dãy đồng bằng hẹp ven biển miền Trung.' },
        { ch: 'phanhoa', tp: 'Thiên nhiên phân hóa đa dạng', q: 'Xét sự phân hóa thiên nhiên Việt Nam theo chiều Bắc – Nam và theo độ cao:', s: [['Miền Bắc (từ dãy Bạch Mã trở ra) có mùa đông lạnh do gió mùa Đông Bắc.', true], ['Miền Nam có khí hậu cận xích đạo gió mùa với hai mùa mưa – khô rõ rệt.', true], ['Thiên nhiên phân hóa 3 đai cao: nhiệt đới, cận nhiệt đới trên núi và ôn đới trên núi.', true], ['Đai ôn đới gió mùa trên núi (>2600m) xuất hiện phổ biến ở khắp ĐBSCL.', false]], e: 'Đai ôn đới (>2600m) chỉ xuất hiện trên vùng núi cao Hoàng Liên Sơn.' },
        { ch: 'phanhoa', tp: 'Tài nguyên thiên nhiên & Môi trường', q: 'Xét vấn đề sử dụng hợp lí tài nguyên và bảo vệ môi trường ở Việt Nam:', s: [['Việc bảo vệ rừng đầu nguồn và mở rộng diện tích rừng phòng hộ ven biển giúp giảm thiểu lũ quét và sạt lở.', true], ['Độ đa dạng sinh học ở nước ta rất cao với nhiều loài đặc hữu quý hiếm trong Sách đỏ.', true], ['Ô nhiễm rác thải nhựa và nước thải công nghiệp chưa xử lí là thách thức lớn tại các đô thị và lưu vực sông.', true], ['Khai thác cạn kiệt tài nguyên khoáng sản và phá rừng hoàn toàn không ảnh hưởng biến đổi khí hậu.', false]], e: 'Bảo vệ rừng, đa dạng sinh học và kiểm soát ô nhiễm là trụ cột phát triển bền vững.' },
        { ch: 'dancu', tp: 'Dân số & Lao động Việt Nam', q: 'Xét đặc điểm dân cư và nguồn lao động nước ta hiện nay:', s: [['Việt Nam có lực lượng lao động dồi dào, cần cù, nhanh nhạy tiếp thu khoa học công nghệ mới.', true], ['Tỉ lệ dân thành thị nước ta đang tăng nhanh gắn liền với công nghiệp hóa và phát triển đô thị.', true], ['Tình trạng mất cân bằng giới tính khi sinh và già hóa dân số là vấn đề cần chủ động chính sách thích ứng.', true], ['Mật độ dân số ở Tây Nguyên cao hơn gấp đôi so với Đồng bằng sông Hồng.', false]], e: 'ĐBSH có mật độ dân số cao nhất cả nước (>1000 người/km²), Tây Nguyên có mật độ thấp nhất.' },
        { ch: 'dancu', tp: 'Đô thị hóa & Việc làm', q: 'Xét tác động của quá trình đô thị hóa và chuyển dịch cơ cấu lao động ở nước ta:', s: [['Đô thị hóa góp phần thúc đẩy chuyển dịch cơ cấu kinh tế từ nông nghiệp sang công nghiệp – dịch vụ.', true], ['Các đô thị lớn như Hà Nội, TP.HCM, Đà Nẵng tạo ra nhiều việc làm và thu hút đầu tư công nghệ cao.', true], ['Tỉ trọng lao động làm việc trong khu vực nông – lâm – thủy sản có xu hướng giảm dần qua các năm.', true], ['Quá trình đô thị hóa nhanh ở các thành phố lớn không bao giờ gây áp lực lên nhà ở hay giao thông.', false]], e: 'Đô thị hóa quá nhanh gây áp lực đáng kể lên hạ tầng giao thông, nhà ở, cấp thoát nước và việc làm.' },
        { ch: 'nonglamngu', tp: 'Nông – Lâm – Thủy sản', q: 'Xét tình hình phát triển ngành nông – lâm – thủy sản Việt Nam hiện nay:', s: [['Sản xuất lương thực (nhất là lúa gạo) vẫn giữ vai trò bảo đảm an ninh lương thực quốc gia và xuất khẩu.', true], ['Sản lượng thủy sản nuôi trồng đang tăng nhanh hơn sản lượng khai thác tự nhiên.', true], ['Chăn nuôi đang chuyển mạnh sang quy mô trang trại công nghiệp an toàn sinh học.', true], ['Biến đổi khí hậu và rào cản kĩ thuật từ thị trường nhập khẩu hoàn toàn không tác động tới nông dân.', false]], e: 'Nông sản xuất khẩu phải đáp ứng nghiêm ngặt tiêu chuẩn xanh, mã số vùng trồng và an toàn thực phẩm.' },
        { ch: 'nonglamngu', tp: 'Phát triển thủy sản & rừng', q: 'Xét thế mạnh nuôi trồng, đánh bắt thủy sản và trồng rừng ở nước ta:', s: [['Vùng Đồng bằng sông Cửu Long dẫn đầu cả nước về sản lượng cá tra, tôm nuôi xuất khẩu.', true], ['Nghề cá xa bờ đầu tư tàu công suất lớn giúp vừa tăng sản lượng vừa khẳng định chủ quyền biển đảo.', true], ['Độ che phủ rừng nước ta tăng lên hơn 42% nhờ đẩy mạnh trồng rừng mới và khoanh nuôi tái sinh.', true], ['Cà phê, hồ tiêu và cao su được trồng phổ biến nhất ở vùng Đồng bằng sông Hồng.', false]], e: 'Cà phê tập trung ở Tây Nguyên, cao su tập trung ở Đông Nam Bộ.' },
        { ch: 'congnghiep', tp: 'Công nghiệp & Năng lượng', q: 'Xét xu hướng phát triển ngành công nghiệp và năng lượng ở Việt Nam:', s: [['Cơ cấu ngành công nghiệp đang chuyển dịch theo hướng tăng tỉ trọng công nghiệp chế biến, chế tạo công nghệ cao.', true], ['Điện gió và điện mặt trời phát triển nhanh nhằm thực hiện cam kết phát thải ròng bằng 0 (Net Zero 2050).', true], ['Khu công nghiệp, khu chế xuất tập trung mạnh tại vùng Đông Nam Bộ và Đồng bằng sông Hồng.', true], ['Việt Nam không sản xuất được bất kì linh kiện điện tử hay phần mềm công nghệ thông tin nào.', false]], e: 'Sản xuất sản phẩm điện tử, máy vi tính là nhóm ngành công nghiệp xuất khẩu lớn nhất của Việt Nam.' },
        { ch: 'congnghiep', tp: 'Cơ cấu công nghiệp theo lãnh thổ', q: 'Xét sự phân hóa không gian công nghiệp trên lãnh thổ nước ta:', s: [['Đông Nam Bộ và Đồng bằng sông Hồng có mức độ tập trung công nghiệp cao nhất cả nước.', true], ['Các cơ sở công nghiệp khai thác than tập trung lớn ở Quảng Ninh.', true], ['Phát triển công nghiệp xanh tiết kiệm năng lượng đang được ưu tiên thu hút FDI.', true], ['Miền núi Tây Bắc hoàn toàn không thể xây dựng được bất kì nhà máy thủy điện nào.', false]], e: 'Tây Bắc trên lưu vực sông Đà có các nhà máy thủy điện lớn nhất Đông Nam Á như Sơn La, Lai Châu, Hòa Bình.' },
        { ch: 'dichvu', tp: 'Giao thông – Thương mại – Du lịch', q: 'Xét sự phát triển ngành dịch vụ ở nước ta thời kì hội nhập:', s: [['Mạng lưới giao thông đủ mọi loại hình (đường bộ cao tốc, đường sắt, hàng không, hàng hải) ngày càng hiện đại.', true], ['Kim ngạch xuất nhập khẩu liên tục tăng trưởng với nhiều năm xuất siêu.', true], ['Du lịch Việt Nam phục hồi mạnh mẽ nhờ nhiều di sản thiên nhiên – văn hóa thế giới nổi tiếng.', true], ['Ngành dịch vụ chiếm chưa tới 5% GDP cả nước.', false]], e: 'Khu vực dịch vụ đóng góp trên 40% GDP quốc gia (tỉ trọng cao nhất trong 3 khu vực kinh tế).' },
        { ch: 'dichvu', tp: 'Hoạt động ngoại thương', q: 'Xét đặc điểm hoạt động xuất nhập khẩu của Việt Nam hiện nay:', s: [['Các thị trường xuất khẩu lớn hàng đầu gồm Hoa Kỳ, Trung Quốc, EU, ASEAN, Nhật Bản, Hàn Quốc.', true], ['Nhóm hàng xuất khẩu chủ lực gồm máy vi tính – điện tử, điện thoại linh kiện, dệt may, giày dép và nông thủy sản.', true], ['Hàng nhập khẩu chủ yếu là máy móc, thiết bị, nguyên phụ liệu phục vụ sản xuất công nghiệp.', true], ['Việt Nam thực hiện chính sách cấm hoàn toàn việc nhập khẩu máy móc công nghệ cao.', false]], e: 'Nhập khẩu thiết bị máy móc hiện đại phục vụ đắc lực cho công nghiệp hóa đất nước.' },
        { ch: 'vung_bac', tp: 'Vùng kinh tế phía Bắc', q: 'Xét đặc điểm phát triển kinh tế – xã hội của Đồng bằng sông Hồng và Trung du miền núi Bắc Bộ:', s: [['Trung du miền núi Bắc Bộ phát triển thế mạnh thủy điện, khai khoáng và cây công nghiệp chè cận nhiệt.', true], ['Đồng bằng sông Hồng có trình độ thâm canh nông nghiệp cao và mạng lưới đô thị – giao thông phát triển dày đặc.', true], ['Hành lang kinh tế kết nối Hà Nội – Hải Phòng – Quảng Ninh tạo động lực lan tỏa cho toàn miền Bắc.', true], ['Hai vùng kinh tế phía Bắc hoàn toàn cách biệt, không trao đổi nguyên liệu và hàng hóa với nhau.', false]], e: 'Hai vùng hỗ trợ bổ sung cho nhau chặt chẽ về điện năng, khoáng sản, lao động và thị trường tiêu thụ.' },
        { ch: 'vung_bac', tp: 'Thế mạnh Đồng bằng sông Hồng', q: 'Xét những thuận lợi và thách thức của Đồng bằng sông Hồng:', s: [['Là cái nôi văn hóa lúa nước với lực lượng lao động có trình độ chuyên môn cao tập trung quanh Hà Nội.', true], ['Khí hậu có mùa đông lạnh giúp trồng thêm vụ đông với nhiều loại rau màu ưa lạnh giá trị cao.', true], ['Hệ thống đê điều sông Hồng được củng cố vững chắc bảo vệ đời sống và sản xuất.', true], ['Đây là vùng có diện tích rộng lớn nhất trong 6 vùng kinh tế – xã hội cả nước.', false]], e: 'Về diện tích, Đồng bằng sông Hồng nhỏ nhất trong 6 vùng nhưng có mật độ dân số cao nhất.' },
        { ch: 'vung_trung', tp: 'Miền Trung & Tây Nguyên', q: 'Xét đặc điểm phát triển kinh tế của Duyên hải miền Trung và Tây Nguyên:', s: [['Tây Nguyên dẫn đầu cả nước về diện tích cây cà phê và có trữ lượng quặng bauxite rất lớn.', true], ['Bắc Trung Bộ kết nối hiệu quả với nước bạn Lào và Đông Bắc Thái Lan qua các tuyến hành lang Đông – Tây.', true], ['Duyên hải Nam Trung Bộ có lợi thế lớn về cảng nước sâu, đánh bắt xa bờ và du lịch biển.', true], ['Toàn bộ vùng Tây Nguyên tiếp giáp trực tiếp với Biển Đông dài hơn 1000 km.', false]], e: 'Tây Nguyên là vùng duy nhất ở nước ta không giáp biển (gắn kết ra biển qua các tuyến quốc lộ nối Duyên hải Nam Trung Bộ).' },
        { ch: 'vung_trung', tp: 'Kinh tế Tây Nguyên', q: 'Xét vấn đề phát triển bền vững cây công nghiệp và thủy lợi ở Tây Nguyên:', s: [['Cần đầu tư hệ thống hồ chứa thủy lợi nhỏ để chống hạn mùa khô kéo dài cho cà phê, hồ tiêu.', true], ['Đẩy mạnh chế biến sâu để nâng cao giá trị cà phê xuất khẩu thay vì chỉ bán nhân thô.', true], ['Bảo vệ nghiêm ngặt diện tích rừng tự nhiên đầu nguồn để giữ mực nước ngầm ổn định.', true], ['Mùa mưa ở Tây Nguyên diễn ra duy nhất vào tháng 1 đến tháng 3 hằng năm.', false]], e: 'Tây Nguyên có mùa khô sâu sắc từ tháng 11 đến tháng 4 năm sau, mùa mưa từ tháng 5 đến tháng 10.' },
        { ch: 'vung_nam', tp: 'Vùng Đông Nam Bộ', q: 'Xét đặc điểm phát triển kinh tế – xã hội của vùng Đông Nam Bộ:', s: [['Dẫn đầu cả nước về tỉ lệ dân thành thị, quy mô GRDP và kim ngạch xuất khẩu.', true], ['Thế mạnh nổi bật khai thác dầu khí thềm lục địa phía Nam và công nghiệp công nghệ cao.', true], ['Đất xám phù sa cổ và đất badan thuận lợi phát triển cao su, điều, hồ tiêu.', true], ['Đông Nam Bộ có trữ lượng than đá antraxit lớn nhất nước.', false]], e: 'Trữ lượng than đá lớn nhất tập trung ở Quảng Ninh.' },
        { ch: 'vung_nam', tp: 'Đồng bằng sông Cửu Long', q: 'Xét thế mạnh và thách thức vùng Đồng bằng sông Cửu Long:', s: [['Vùng sản xuất lúa gạo, cây ăn quả và thủy sản lớn nhất Việt Nam.', true], ['Biến đổi khí hậu, nước biển dâng và xâm nhập mặn là thách thức hàng đầu.', true], ['Chuyển đổi cơ cấu cây trồng vật nuôi chịu mặn giúp thích ứng bền vững.', true], ['ĐBSCL có địa hình núi cao hiểm trở nhất nước.', false]], e: 'ĐBSCL là đồng bằng châu thổ thấp bằng phẳng đối mặt rõ rệt với xâm nhập mặn.' },
        { ch: 'biendao', tp: 'Kinh tế Biển đảo', q: 'Xét ý nghĩa chiến lược Biển Đông và phát triển tổng hợp kinh tế biển Việt Nam:', s: [['Đường bờ biển dài 3260 km với nhiều vũng vịnh sâu thuận lợi làm cảng biển.', true], ['Phát triển tổng hợp gồm du lịch biển, vận tải biển, khai thác khoáng sản và thủy sản.', true], ['Bảo vệ môi trường biển và chủ quyền Hoàng Sa, Trường Sa là nhiệm vụ chiến lược.', true], ['Du lịch biển ở Việt Nam chỉ tổ chức duy nhất tháng 1 hằng năm.', false]], e: 'Biển miền Trung và miền Nam phát triển du lịch gần như quanh năm.' },
        { ch: 'biendao', tp: 'Phát triển bền vững Biển đảo', q: 'Xét chiến lược phát triển bền vững kinh tế biển Việt Nam đến năm 2030, tầm nhìn 2045:', s: [['Kết hợp chặt chẽ phát triển kinh tế biển xanh với bảo đảm quốc phòng – an ninh trên biển đảo.', true], ['Các huyện đảo như Phú Quốc, Côn Đảo, Vân Đồn, Lý Sơn ngày càng khẳng định vai trò trung tâm kinh tế biển đảo.', true], ['Đầu tư điện gió ngoài khơi mở ra triển vọng năng lượng sạch mới cho đất nước.', true], ['Nước ta chỉ có đúng 1 hòn đảo duy nhất ngoài Biển Đông.', false]], e: 'Vùng biển Việt Nam có hơn 3000 đảo lớn nhỏ cùng hai quần đảo xa bờ Hoàng Sa và Trường Sa.' }
      ],
      short: []
    },

    ktpl: {
      mcq: [
        // tangtruong
        { ch: 'tangtruong', tp: 'Tăng trưởng & Phát triển kinh tế', q: 'Chỉ tiêu phản ánh tổng giá trị bằng tiền toàn bộ hàng hóa dịch vụ cuối cùng sản xuất trên lãnh thổ quốc gia trong 1 năm là', o: ['GDP (Tổng sản phẩm quốc nội)', 'CPI', 'Tỉ lệ thất nghiệp', 'Lãi suất chiết khấu'], a: 0, e: 'GDP đo lường quy mô sản xuất trên phạm vi lãnh thổ quốc gia.' },
        { ch: 'tangtruong', tp: 'Phát triển kinh tế', q: 'Phát triển kinh tế khác với tăng trưởng kinh tế ở chỗ phát triển kinh tế bao hàm thêm yếu tố nào?', o: ['Chuyển dịch cơ cấu kinh tế hợp lí và tiến bộ, công bằng xã hội', 'Chỉ tăng khai thác tài nguyên thô', 'Bỏ qua chỉ số HDI', 'Giảm chi tiêu giáo dục y tế'], a: 0, e: 'Phát triển kinh tế = Tăng trưởng + Chuyển dịch cơ cấu tích cực + Tiến bộ xã hội.' },
        { ch: 'tangtruong', tp: 'Chỉ số phát triển con người', q: 'Chỉ số phát triển con người (HDI) do Liên hợp quốc đánh giá gồm ba trụ cột cơ bản nào?', o: ['Sức khỏe (tuổi thọ trung bình), Tri thức (giáo dục) và Thu nhập bình quân đầu người (GNI/người)', 'Chỉ dựa vào số lượng nhà máy sản xuất thép', 'Chỉ đo lượng tiêu thụ xăng dầu', 'Chỉ đếm số tòa nhà chọc trời'], a: 0, e: 'HDI phản ánh chất lượng cuộc sống con người toàn diện về sức khỏe, giáo dục và thu nhập.' },
        { ch: 'tangtruong', tp: 'Chuyển dịch cơ cấu ngành', q: 'Dấu hiệu tích cực của chuyển dịch cơ cấu ngành kinh tế theo hướng hiện đại ở nước đang phát triển là', o: ['Giảm tỉ trọng nông nghiệp thô, tăng tỉ trọng công nghiệp chế biến công nghệ cao và dịch vụ chất lượng cao', 'Xóa bỏ hoàn toàn công nghiệp', 'Tăng gấp đôi tỉ trọng khai khoáng thô', 'Dừng ứng dụng công nghệ số'], a: 0, e: 'Công nghiệp hóa và dịch vụ hóa nâng cao năng suất lao động xã hội.' },
        { ch: 'tangtruong', tp: 'Tăng trưởng bền vững', q: 'Mô hình tăng trưởng kinh tế bền vững đòi hỏi sự hài hòa giữa ba yếu tố nào?', o: ['Tăng trưởng kinh tế hiệu quả, Công bằng tiến bộ xã hội và Bảo vệ môi trường sinh thái', 'Chỉ tìm kiếm lợi nhuận ngắn hạn bằng mọi giá', 'Xả thải tự do không xử lí', 'Khai thác kiệt quệ rừng tự nhiên'], a: 0, e: 'Phát triển bền vững đáp ứng nhu cầu hiện tại mà không làm tổn hại thế hệ tương lai.' },
        { ch: 'tangtruong', tp: 'Thu nhập quốc dân', q: 'Chỉ tiêu phản ánh tổng thu nhập do công dân của một quốc gia tạo ra (cả trong nước và từ nước ngoài chuyển về) là', o: ['GNI (Tổng thu nhập quốc dân)', 'Lạm phát lõi', 'Tỉ giá hối đoái danh nghĩa', 'Thuế giá trị gia tăng'], a: 0, e: 'GNI = GDP + thu nhập ròng từ yếu tố nước ngoài.' },
        // hoinhap
        { ch: 'hoinhap', tp: 'Hội nhập kinh tế quốc tế', q: 'Việt Nam kí kết Hiệp định CPTPP và EVFTA là biểu hiện của hình thức hội nhập kinh tế quốc tế nào?', o: ['Hội nhập khu vực và song/đa phương thông qua hiệp định thương mại tự do (FTA)', 'Độc quyền khép kín thị trường', 'Cấm xuất nhập khẩu', 'Kinh tế tự cung tự cấp'], a: 0, e: 'CPTPP và EVFTA là FTA thế hệ mới mở rộng thị trường xuất khẩu.' },
        { ch: 'hoinhap', tp: 'Lợi ích hội nhập', q: 'Khi tham gia các FTA thế hệ mới với lộ trình cắt giảm thuế quan về 0%, hàng hóa xuất khẩu của Việt Nam có lợi thế lớn nào?', o: ['Tăng sức cạnh tranh về giá tại các thị trường lớn như EU, Nhật Bản, Canada', 'Bị cấm bán ra nước ngoài', 'Phải chịu thuế nhập khẩu tăng gấp 10 lần', 'Không được phép thu ngoại tệ'], a: 0, e: 'Ưu đãi thuế quan FTA giúp hàng Việt Nam tiếp cận thuận lợi các thị trường lớn.' },
        { ch: 'hoinhap', tp: 'Các cấp độ hội nhập', q: 'Ba cấp độ phổ biến trong tiến trình hội nhập kinh tế quốc tế hiện nay của một quốc gia gồm', o: ['Hội nhập song phương, hội nhập khu vực và hội nhập toàn cầu', 'Hội nhập cấp lớp, cấp trường, cấp quận', 'Chỉ kí kết nội bộ trong một tỉnh', 'Chỉ trao đổi hàng hóa giữa hai gia đình'], a: 0, e: 'Từ quan hệ song phương giữa 2 nước đến liên kết khu vực (ASEAN) và toàn cầu (WTO).' },
        { ch: 'hoinhap', tp: 'Thách thức hội nhập', q: 'Áp lực cạnh tranh lớn nhất đối với doanh nghiệp nhỏ và vừa trong nước khi mở cửa thị trường hội nhập sâu rộng là', o: ['Cạnh tranh gay gắt từ sản phẩm ngoại chất lượng cao và yêu cầu khắt khe về quy tắc xuất xứ, tiêu chuẩn xanh', 'Không được phép sử dụng Internet', 'Lao động không được trả lương', 'Giá nguyên liệu luôn bằng 0'], a: 0, e: 'Doanh nghiệp phải đổi mới công nghệ, nâng chuẩn chất lượng và chuyển đổi xanh để cạnh tranh.' },
        { ch: 'hoinhap', tp: 'Thu hút FDI', q: 'Việc thu hút vốn đầu tư trực tiếp nước ngoài (FDI) chất lượng cao mang lại tác động tích cực nào cho nền kinh tế tiếp nhận?', o: ['Bổ sung nguồn vốn đầu tư, chuyển giao công nghệ hiện đại, tạo việc làm và nâng năng lực quản trị', 'Làm mất hết ngành công nghiệp trong nước', 'Xóa bỏ luật lao động quốc gia', 'Ngăn cản xuất khẩu hàng hóa'], a: 0, e: 'FDI có chọn lọc thúc đẩy chuyển giao công nghệ và tham gia chuỗi giá trị toàn cầu.' },
        { ch: 'hoinhap', tp: 'Hợp tác ASEAN - AEC', q: 'Cộng đồng Kinh tế ASEAN (AEC) hướng tới mục tiêu dài hạn biến Đông Nam Á thành', o: ['Một thị trường đơn nhất và cơ sở sản xuất chung năng động, cạnh tranh cao', 'Một khu vực cấm hoàn toàn giao thương', 'Một liên minh quân sự đóng kín', 'Thị trường chỉ dùng một ngôn ngữ duy nhất'], a: 0, e: 'AEC thúc đẩy lưu chuyển tự do hàng hóa, dịch vụ, đầu tư và lao động có kĩ năng.' },
        // baohiem
        { ch: 'baohiem', tp: 'Bảo hiểm & An sinh xã hội', q: 'Loại hình bảo hiểm do Nhà nước tổ chức nhằm bảo vệ sức khỏe người dân, giảm gánh nặng chi phí khám chữa bệnh là', o: ['Bảo hiểm y tế (BHYT)', 'Bảo hiểm cháy nổ kho hàng', 'Bảo hiểm hàng hải', 'Bảo hiểm tài sản xe sang'], a: 0, e: 'BHYT là chính sách an sinh trụ cột không vì mục đích lợi nhuận.' },
        { ch: 'baohiem', tp: 'An sinh xã hội', q: 'Chính sách hỗ trợ tín dụng ưu đãi, đào tạo nghề, tạo việc làm cho hộ nghèo thuộc nhóm chính sách nào của an sinh xã hội?', o: ['Chính sách việc làm, thu nhập và giảm nghèo bền vững', 'Chính sách bảo hiểm xe cơ giới', 'Chính sách độc quyền thương mại', 'Chính sách thuế xuất khẩu'], a: 0, e: 'Bốn trụ cột an sinh xã hội: việc làm – giảm nghèo, bảo hiểm xã hội, trợ giúp xã hội, dịch vụ xã hội cơ bản.' },
        { ch: 'baohiem', tp: 'Bảo hiểm xã hội', q: 'Khoản bảo hiểm bù đắp phần thu nhập cho người lao động khi bị ốm đau, thai sản, tai nạn lao động, hết tuổi lao động (lương hưu) là', o: ['Bảo hiểm xã hội (BHXH)', 'Bảo hiểm du lịch mạo hiểm', 'Bảo hiểm hành lí thất lạc', 'Tiết kiệm mua vàng ngắn hạn'], a: 0, e: 'BHXH là trụ cột bảo đảm thu nhập lâu dài và an toàn cho người lao động.' },
        { ch: 'baohiem', tp: 'Bảo hiểm thất nghiệp', q: 'Ý nghĩa thiết thực của Bảo hiểm thất nghiệp đối với người lao động không may bị mất việc làm là', o: ['Hỗ trợ một phần thu nhập tạm thời, tư vấn giới thiệu việc làm và hỗ trợ học nghề mới để sớm quay lại thị trường lao động', 'Khuyến khích nghỉ việc vĩnh viễn không cần làm nữa', 'Buộc người lao động rời khỏi địa phương', 'Cấm tham gia phỏng vấn mới'], a: 0, e: 'BHTN tạo lưới đỡ thu nhập và tái đào tạo nghề cho người lao động.' },
        { ch: 'baohiem', tp: 'Bảo hiểm thương mại', q: 'Khác với BHXH do Nhà nước bảo hộ an sinh, bảo hiểm nhân thọ hoặc bảo hiểm xe cơ giới tự nguyện do doanh nghiệp bảo hiểm cung cấp nhằm mục đích gì?', o: ['Kinh doanh chuyển giao rủi ro tài chính theo hợp đồng thỏa thuận hợp pháp và có sinh lời', 'Thay thế hoàn toàn nghĩa vụ nộp thuế nhà nước', 'Chỉ áp dụng cho cơ quan quân đội', 'Ép buộc 100% học sinh tiểu học phải mua'], a: 0, e: 'Bảo hiểm thương mại hoạt động theo nguyên tắc hạch toán kinh doanh và chia sẻ rủi ro theo hợp đồng.' },
        { ch: 'baohiem', tp: 'Trợ giúp xã hội', q: 'Việc Nhà nước cấp gạo cứu đói, hỗ trợ xây dựng lại nhà cho đồng bào vùng bão lũ hoặc trợ cấp người cao tuổi cô đơn thuộc chính sách nào?', o: ['Chính sách trợ giúp xã hội đột xuất và thường xuyên', 'Chính sách bảo hộ độc quyền doanh nghiệp', 'Chính sách thuế tiêu thụ đặc biệt', 'Chính sách phát hành cổ phiếu'], a: 0, e: 'Trợ giúp xã hội kịp thời hỗ trợ các đối tượng yếu thế và nạn nhân thiên tai.' },
        // kehoach
        { ch: 'kehoach', tp: 'Lập kế hoạch kinh doanh', q: 'Bước đầu tiên quan trọng khi xây dựng bản kế hoạch kinh doanh là', o: ['Xác định định hướng, ý tưởng kinh doanh và phân tích thị trường mục tiêu', 'Chi hết vốn vào trang trí không khảo sát khách hàng', 'Tránh lập dự toán tài chính', 'Bỏ qua phân tích rủi ro'], a: 0, e: 'Kế hoạch kinh doanh bắt đầu từ ý tưởng, mục tiêu, phân tích khách hàng/thị trường.' },
        { ch: 'kehoach', tp: 'Phân tích SWOT', q: 'Trong lập kế hoạch kinh doanh, mô hình phân tích SWOT giúp chủ thể nhận diện 4 yếu tố nào?', o: ['Điểm mạnh (Strengths), Điểm yếu (Weaknesses), Cơ hội (Opportunities), Thách thức (Threats)', 'Doanh thu, Chi phí, Tiền thuế, Cổ tức', 'Vàng, Đô la, Cổ phiếu, Bất động sản', 'Nông nghiệp, Lâm nghiệp, Công nghiệp, Du lịch'], a: 0, e: 'SWOT đánh giá nội lực (điểm mạnh/yếu) và môi trường bên ngoài (cơ hội/thách thức).' },
        { ch: 'kehoach', tp: 'Quản trị rủi ro kinh doanh', q: 'Khoản chi phí dự phòng và kế hoạch phương án B trong kinh doanh có tác dụng gì?', o: ['Giúp doanh nghiệp chủ động ứng phó khi nguồn cung gián đoạn hoặc biến động thị trường bất ngờ', 'Làm phá sản ngay từ ngày đầu mở cửa', 'Thay thế hoàn toàn việc bán sản phẩm', 'Bỏ qua quyền lợi của khách hàng'], a: 0, e: 'Quản trị rủi ro giúp duy trì dòng tiền và hoạt động liên tục trước biến cố.' },
        { ch: 'kehoach', tp: 'Nghiên cứu thị trường', q: 'Khảo sát nhu cầu khách hàng, mức giá sẵn sàng chi trả và đối thủ cạnh tranh trước khi tung sản phẩm thuộc nội dung nào của kế hoạch kinh doanh?', o: ['Phân tích thị trường và đối thủ cạnh tranh', 'Thanh lí giải thể doanh nghiệp', 'Quyết toán thuế thu nhập cá nhân', 'Đăng kí kết hôn'], a: 0, e: 'Hiểu khách hàng và đối thủ giúp định vị đúng sản phẩm và chiến lược giá.' },
        { ch: 'kehoach', tp: 'Kế hoạch tài chính', q: 'Hạng mục nào bắt buộc phải có trong kế hoạch tài chính của một dự án khởi nghiệp nhỏ?', o: ['Dự kiến vốn đầu tư ban đầu, chi phí cố định/biến đổi, điểm hòa vốn và dòng tiền dự kiến', 'Danh sách bạn bè cùng lớp tiểu học', 'Màu sắc trang phục cá nhân', 'Tên các bài hát yêu thích'], a: 0, e: 'Tính đúng điểm hòa vốn và dòng tiền giúp dự án tránh thiếu vốn giữa chừng.' },
        { ch: 'kehoach', tp: 'Chiến lược tiếp thị', q: 'Xác định 4 yếu tố Sản phẩm (Product), Giá bán (Price), Kênh phân phối (Place) và Xúc tiến thương mại (Promotion) gọi là', o: ['Chiến lược Marketing hỗn hợp (4P)', 'Định luật bảo toàn năng lượng', 'Hệ thống an sinh xã hội', 'Hiến chương Liên hợp quốc'], a: 0, e: 'Marketing Mix 4P giúp đưa sản phẩm tiếp cận hiệu quả khách hàng mục tiêu.' },
        // csr
        { ch: 'csr', tp: 'Trách nhiệm xã hội doanh nghiệp', q: 'Công ty thực phẩm nộp thuế đầy đủ, không xả thải trộm và đảm bảo an toàn lao động là thực hiện tốt trách nhiệm nào?', o: ['Trách nhiệm pháp lí và đạo đức của doanh nghiệp', 'Cạnh tranh không lành mạnh', 'Lạm dụng độc quyền', 'Trốn tránh nghĩa vụ thuế'], a: 0, e: 'Tuân thủ pháp luật về thuế, môi trường, lao động là nền tảng bắt buộc của CSR.' },
        { ch: 'csr', tp: 'Các khía cạnh CSR', q: 'Bốn nội dung cơ bản hợp thành Trách nhiệm xã hội của doanh nghiệp (CSR) theo chuẩn quốc tế gồm', o: ['Trách nhiệm kinh tế, trách nhiệm pháp lí, trách nhiệm đạo đức và trách nhiệm từ thiện (nhân văn)', 'Chỉ cần quảng cáo rầm rộ không cần chất lượng', 'Giảm lương nhân công dưới mức tối thiểu', 'Bí mật gian lận hóa đơn'], a: 0, e: 'Mô hình tháp CSR (Carroll): Kinh tế → Pháp lí → Đạo đức → Từ thiện.' },
        { ch: 'csr', tp: 'Trách nhiệm kinh tế CSR', q: 'Thực hiện tốt trách nhiệm kinh tế của doanh nghiệp được thể hiện trước hết qua việc', o: ['Sản xuất kinh doanh hiệu quả, tạo ra hàng hóa chất lượng đáp ứng nhu cầu xã hội, tạo việc làm và tăng thu nhập', 'Bán hàng giả thu lợi siêu ngạch', 'Không trả lương cho công nhân', 'Đầu cơ găm hàng gây sốt giá ảo'], a: 0, e: 'Kinh doanh có hiệu quả hợp pháp nuôi sống doanh nghiệp, đóng góp GDP và việc làm.' },
        { ch: 'csr', tp: 'Trách nhiệm nhân văn từ thiện', q: 'Doanh nghiệp chủ động xây dựng quỹ học bổng cho học sinh nghèo hiếu học và trồng cây xanh gây rừng cộng đồng thể hiện khía cạnh nào của CSR?', o: ['Trách nhiệm từ thiện / nhân văn vì cộng đồng', 'Vi phạm luật cạnh tranh', 'Nghĩa vụ trả nợ ngân hàng quá hạn', 'Trách nhiệm hình sự'], a: 0, e: 'Đóng góp tự nguyện nâng cao chất lượng cuộc sống cộng đồng là trách nhiệm nhân văn.' },
        { ch: 'csr', tp: 'Lợi ích của CSR', q: 'Doanh nghiệp kiên trì thực hiện tốt CSR sẽ thu được lợi ích lâu dài nào?', o: ['Nâng cao uy tín thương hiệu, giữ chân nhân tài, tăng niềm tin khách hàng và phát triển bền vững', 'Bị khách hàng tẩy chay ngay lập tức', 'Phải đóng cửa nhà máy vì quá minh bạch', 'Mất hết đối tác quốc tế'], a: 0, e: 'Người tiêu dùng hiện đại và đối tác toàn cầu ưu tiên hợp tác với doanh nghiệp xanh có CSR tốt.' },
        { ch: 'csr', tp: 'Đạo đức kinh doanh', q: 'Hành vi niêm yết rõ nguồn gốc nguyên liệu, hạn sử dụng trung thực trên bao bì thực phẩm thể hiện chuẩn mực nào?', o: ['Trung thực, tôn trọng sức khỏe và quyền lợi chính đáng của người tiêu dùng', 'Lừa dối khách hàng để kiếm lời', 'Trốn tránh trách nhiệm pháp lí', 'Cạnh tranh bằng tin đồn xấu'], a: 0, e: 'Trung thực về chất lượng và an toàn sản phẩm là lõi của đạo đức kinh doanh.' },
        // thuchi
        { ch: 'thuchi', tp: 'Quản lí thu chi gia đình', q: 'Trong quản lí tài chính gia đình, khoản tiền dự phòng khẩn cấp dùng để làm gì?', o: ['Ứng phó rủi ro bất ngờ như ốm đau, mất việc mà không rơi vào nợ xấu', 'Chi tiêu mua sắm bốc đồng hằng ngày', 'Đầu tư toàn bộ vào may rủi', 'Thay thế thu nhập lao động'], a: 0, e: 'Quỹ dự phòng (3–6 tháng chi tiêu thiết yếu) bảo vệ sự ổn định gia đình.' },
        { ch: 'thuchi', tp: 'Quy tắc 50-30-20', q: 'Theo nguyên tắc quản lí tài chính phổ biến 50/30/20, tỉ lệ 20% thu nhập hằng tháng nên được phân bổ vào nhóm nào?', o: ['Tiết kiệm, dự phòng khẩn cấp và đầu tư tích lũy tương lai', 'Mua sắm xa xỉ phẩm vượt khả năng', 'Chi trả tiền ăn uống cơ bản 100%', 'Nộp phạt vi phạm giao thông'], a: 0, e: '50% nhu cầu thiết yếu – 30% mong muốn cá nhân – 20% tiết kiệm/trả nợ/đầu tư.' },
        { ch: 'thuchi', tp: 'Lập kế hoạch thu chi', q: 'Bước quan trọng giúp một gia đình kiểm soát được tình trạng "chưa hết tháng đã hết tiền" do chi tiêu cảm tính là', o: ['Ghi chép thu chi hằng ngày, phân biệt rạch ròi nhu cầu thiết yếu với mong muốn nhất thời và đặt hạn mức từng khoản', 'Vay nóng tiêu dùng tín dụng đen liên tục', 'Không bao giờ kiểm tra số dư tài khoản', 'Mua mọi thứ thấy giảm giá dù không cần'], a: 0, e: 'Theo dõi thu chi và đặt ngân sách giúp cắt giảm lãng phí kịp thời.' },
        { ch: 'thuchi', tp: 'Mục tiêu tài chính', q: 'Khoản tiết kiệm chuẩn bị đóng học phí đại học cho con sau 3 năm nữa thuộc nhóm mục tiêu tài chính nào?', o: ['Mục tiêu tài chính trung hạn', 'Chi tiêu khẩn cấp trong ngày hôm nay', 'Khoản nợ quá hạn 20 năm trước', 'Chi phí phát sinh vô nghĩa'], a: 0, e: 'Mục tiêu ngắn hạn (<1 năm), trung hạn (1–5 năm), dài hạn (>5 năm).' },
        { ch: 'thuchi', tp: 'Nguồn thu nhập gia đình', q: 'Đa dạng hóa nguồn thu nhập hợp pháp (lương chính, làm thêm kĩ năng, tiết kiệm gửi ngân hàng sinh lãi) giúp gia đình', o: ['Tăng khả năng chống chịu rủi ro tài chính và chủ động thực hiện các mục tiêu lớn', 'Giảm tổng thu nhập về 0', 'Không còn nhu cầu lao động', 'Phụ thuộc hoàn toàn vào vay mượn'], a: 0, e: 'Nhiều nguồn thu nhập ổn định giúp tài chính gia đình vững vàng hơn trước biến động.' },
        { ch: 'thuchi', tp: 'Tiết kiệm năng lượng gia đình', q: 'Thói quen tắt thiết bị điện khi ra khỏi phòng, tận dụng ánh sáng tự nhiên và lên thực đơn đi chợ vừa đủ góp phần gì cho kinh tế gia đình?', o: ['Giảm chi phí sinh hoạt thiết yếu hằng tháng, tăng khoản tích lũy và bảo vệ môi trường', 'Làm hỏng toàn bộ thiết bị điện', 'Tăng hóa đơn tiền điện gấp ba', 'Gây lãng phí thực phẩm'], a: 0, e: 'Tiết kiệm trong sinh hoạt hằng ngày trực tiếp làm dày thêm quỹ tích lũy.' },
        // quyen_kd
        { ch: 'quyen_kd', tp: 'Quyền & Nghĩa vụ thuế', q: 'Theo Hiến pháp 2013, nghĩa vụ đóng thuế của công dân và doanh nghiệp có ý nghĩa gì?', o: ['Tạo nguồn thu chủ yếu cho ngân sách nhà nước đầu tư hạ tầng, y tế, giáo dục, quốc phòng', 'Chỉ nhằm tăng giá hàng hóa', 'Là hoạt động tự nguyện không bắt buộc', 'Chỉ áp dụng cho người nước ngoài'], a: 0, e: 'Công dân có nghĩa vụ nộp thuế theo luật định để kiến thiết đất nước.' },
        { ch: 'quyen_kd', tp: 'Quyền tự do kinh doanh', q: 'Công dân có quyền tự do kinh doanh trong những ngành, nghề nào sau đây?', o: ['Những ngành, nghề mà pháp luật không cấm', 'Bất kì ngành nào kể cả hàng cấm', 'Chỉ được làm nông nghiệp', 'Chỉ được làm khi có vốn ngoại'], a: 0, e: 'Hiến pháp 2013: Mọi người có quyền tự do kinh doanh trong những ngành nghề pháp luật không cấm.' },
        { ch: 'quyen_kd', tp: 'Nghĩa vụ người nộp thuế', q: 'Doanh nghiệp và hộ kinh doanh có nghĩa vụ pháp lí cơ bản nào sau đây về thuế?', o: ['Kê khai thuế chính xác, trung thực, đầy đủ và nộp tiền thuế đúng thời hạn quy định', 'Tự ý chỉnh sửa doanh thu giảm đi để đóng ít lại', 'Bỏ qua hóa đơn bán hàng giá trị lớn', 'Cố tình trốn thuế thu nhập'], a: 0, e: 'Kê khai trung thực và nộp đúng hạn là nghĩa vụ bắt buộc theo Luật Quản lí thuế.' },
        { ch: 'quyen_kd', tp: 'Hậu quả trốn thuế', q: 'Hành vi kê khai gian dối để trốn thuế với số tiền lớn theo quy định pháp luật Việt Nam có thể dẫn tới hậu quả nào?', o: ['Bị xử phạt hành chính truy thu tiền thuế chậm nộp và có thể bị truy cứu trách nhiệm hình sự', 'Được Nhà nước khen thưởng gương sáng', 'Được miễn toàn bộ thuế suốt đời', 'Không chịu bất kì chế tài nào'], a: 0, e: 'Trốn thuế gây thất thu ngân sách nhà nước và bị xử lí nghiêm theo pháp luật.' },
        { ch: 'quyen_kd', tp: 'Quyền của người kinh doanh', q: 'Trong phạm vi pháp luật cho phép, chủ doanh nghiệp có quyền nào sau đây?', o: ['Tự chủ lựa chọn hình thức tổ chức, quy mô kinh doanh, tìm kiếm thị trường và tuyển dụng lao động hợp pháp', 'Ép buộc khách hàng mua hàng trái ý muốn', 'Từ chối đăng kí kinh doanh hợp lệ', 'Cấm cơ quan thuế kiểm tra hợp pháp'], a: 0, e: 'Luật Doanh nghiệp bảo đảm quyền tự chủ kinh doanh bình đẳng trước pháp luật.' },
        { ch: 'quyen_kd', tp: 'Thuế bảo vệ môi trường', q: 'Nhà nước áp dụng thuế bảo vệ môi trường đối với xăng dầu, túi ni lông khó phân hủy nhằm mục đích gì?', o: ['Hạn chế tiêu dùng sản phẩm gây hại môi trường và tạo kinh phí đầu tư bảo vệ môi trường', 'Khuyến khích dùng thật nhiều túi ni lông', 'Bãi bỏ hoàn toàn giao thông đường bộ', 'Tặng thưởng người xả rác thải'], a: 0, e: 'Thuế môi trường điều tiết hành vi sản xuất tiêu dùng theo hướng xanh hóa.' },
        // shtt
        { ch: 'shtt', tp: 'Quyền tác giả & Sở hữu trí tuệ', q: 'Hành vi tự ý sao chép toàn bộ cuốn sách có bản quyền để in lậu bán thu lợi bất chính là vi phạm quyền nào?', o: ['Quyền sở hữu trí tuệ (quyền tác giả)', 'Quyền tự do cư trú', 'Quyền bầu cử', 'Quyền khiếu nại'], a: 0, e: 'In lậu sao chép không xin phép xâm phạm trực tiếp quyền tác giả.' },
        { ch: 'shtt', tp: 'Quyền sở hữu công nghiệp', q: 'Để bảo vệ logo thương hiệu độc quyền của sản phẩm trà đặc sản địa phương khỏi bị làm giả, hợp tác xã cần đăng kí bảo hộ', o: ['Nhãn hiệu / Chỉ dẫn địa lí tại Cục Sở hữu trí tuệ', 'Giấy phép lái xe tải', 'Thẻ thư viện trường học', 'Hợp đồng thuê phòng trọ'], a: 0, e: 'Đăng kí bảo hộ nhãn hiệu, kiểu dáng công nghiệp, sáng chế ngăn chặn hàng nhái giả mạo thương hiệu.' },
        { ch: 'shtt', tp: 'Sáng chế & Bản quyền phần mềm', q: 'Việc cài đặt, sử dụng phần mềm bản quyền hợp pháp hoặc phần mềm mã nguồn mở đúng giấy phép thể hiện', o: ['Tôn trọng quyền sở hữu trí tuệ đối với chương trình máy tính theo pháp luật', 'Vi phạm an ninh mạng quốc tế', 'Phá hoại hệ điều hành máy tính', 'Xâm phạm quyền tự do đi lại'], a: 0, e: 'Chương trình máy tính được bảo hộ quyền tác giả như tác phẩm văn học khoa học.' },
        { ch: 'shtt', tp: 'Quyền người tiêu dùng', q: 'Khi phát hiện sản phẩm mua về hết hạn sử dụng hoặc giả mạo nhãn hiệu nổi tiếng, người tiêu dùng có quyền nào?', o: ['Yêu cầu hoàn tiền/bồi thường thiệt hại và thông báo cho cơ quan quản lí thị trường, hội bảo vệ người tiêu dùng', 'Im lặng chịu thiệt và mua thêm', 'Tự ý đập phá toàn bộ cửa hàng', 'Đăng thông tin sai sự thật vu khống cá nhân vô tội'], a: 0, e: 'Luật Bảo vệ quyền lợi người tiêu dùng bảo vệ quyền khiếu nại, tố cáo hàng giả kém chất lượng.' },
        { ch: 'shtt', tp: 'Nghĩa vụ của người tiêu dùng', q: 'Bên cạnh các quyền được thông tin và an toàn, người tiêu dùng cũng có nghĩa vụ nào khi tham gia mua bán?', o: ['Kiểm tra hàng hóa trước khi nhận, tuân thủ hướng dẫn sử dụng và thông tin kịp thời về hàng hóa có nguy cơ mất an toàn', 'Phá hoại hàng trưng bày tại siêu thị', 'Làm giả tem chống hàng giả', 'Không bao giờ đọc hạn sử dụng'], a: 0, e: 'Tiêu dùng thông thái gắn với trách nhiệm kiểm tra và tôn trọng quyền hợp pháp của tổ chức sản xuất.' },
        { ch: 'shtt', tp: 'Tác phẩm phái sinh & Trích dẫn', q: 'Khi làm bài thuyết trình khoa học cần trích dẫn một đoạn số liệu từ công trình của nhà nghiên cứu khác, cách làm đúng luật Sở hữu trí tuệ là', o: ['Trích dẫn hợp lí không làm sai lệch ý tác giả và ghi rõ nguồn gốc xuất xứ, tên tác giả', 'Cắt ghép xóa sạch tên tác giả gốc nhận là mình tự viết', 'In bán lại toàn bộ công trình của người ta thu tiền riêng', 'Dịch sang tiếng Anh rồi coi như sáng tạo mới hoàn toàn'], a: 0, e: 'Trích dẫn đúng nguồn với mục đích nghiên cứu/giảng dạy không xâm phạm mục đích thương mại được pháp luật cho phép.' },
        // plqt
        { ch: 'plqt', tp: 'Pháp luật Quốc tế', q: 'Công ước Liên hợp quốc về Luật Biển năm 1982 viết tắt là gì?', o: ['UNCLOS 1982', 'WTO 1995', 'UNESCO 1945', 'WHO 1948'], a: 0, e: 'UNCLOS 1982 là "Hiến pháp của đại dương".' },
        { ch: 'plqt', tp: 'Pháp luật Quốc tế', q: 'Nguyên tắc cơ bản của pháp luật quốc tế yêu cầu giải quyết tranh chấp quốc tế bằng biện pháp nào?', o: ['Biện pháp hòa bình (đàm phán, trung gian, trọng tài, tòa án quốc tế)', 'Sử dụng vũ lực đe dọa xâm lược', 'Can thiệp nội bộ nước khác', 'Phủ nhận điều ước quốc tế'], a: 0, e: 'Hiến chương LHQ quy định giải quyết tranh chấp bằng biện pháp hòa bình.' },
        { ch: 'plqt', tp: 'Bình đẳng chủ quyền quốc gia', q: 'Nguyên tắc bình đẳng về chủ quyền giữa các quốc gia trong pháp luật quốc tế khẳng định điều gì?', o: ['Mọi quốc gia độc lập dù lớn hay nhỏ, giàu hay nghèo đều có quyền và nghĩa vụ bình đẳng về mặt pháp lí quốc tế', 'Nước giàu có quyền xâm chiếm nước nghèo', 'Nước có diện tích nhỏ không có chủ quyền biên giới', 'Quốc gia lớn được phép vi phạm luật biển'], a: 0, e: 'Không phân biệt quy mô lãnh thổ hay dân số, mọi quốc gia đều bình đẳng chủ quyền.' },
        { ch: 'plqt', tp: 'Tận tâm thiện chí (Pacta sunt servanda)', q: 'Nguyên tắc "Pacta sunt servanda" trong công pháp quốc tế yêu cầu các quốc gia khi đã tự nguyện kí kết và phê chuẩn điều ước quốc tế thì phải', o: ['Tận tâm, thiện chí thực hiện đầy đủ các cam kết quốc tế đã thỏa thuận', 'Đơn phương xé bỏ cam kết bất cứ lúc nào mình muốn', 'Chỉ thực hiện điều khoản có lợi còn điều khoản bất lợi thì phớt lờ', 'Không bao giờ tôn trọng chữ kí của mình'], a: 0, e: 'Tận tâm thực hiện cam kết quốc tế tạo lòng tin và trật tự pháp lí ổn định giữa các nước.' },
        { ch: 'plqt', tp: 'Thương mại quốc tế & WTO', q: 'Nguyên tắc Đối xử tối huệ quốc (MFN) trong thương mại quốc tế đòi hỏi một nước thành viên WTO nếu dành ưu đãi thuế quan cho một nước đối tác thì phải', o: ['Dành ưu đãi tương tự ngay lập tức và vô điều kiện cho sản phẩm tương tự của tất cả các thành viên WTO khác (trừ ngoại lệ FTA)', 'Cấm hoàn toàn hàng hóa của các nước còn lại', 'Tăng thuế gấp 5 lần với các thành viên khác', 'Chỉ bán hàng cho một đối tác duy nhất'], a: 0, e: 'MFN bảo đảm nguyên tắc không phân biệt đối xử giữa các đối tác thương mại quốc tế.' },
        { ch: 'plqt', tp: 'Mối quan hệ luật quốc gia & quốc tế', q: 'Khi điều ước quốc tế mà Việt Nam là thành viên có quy định khác với văn bản quy phạm pháp luật trong nước (trừ Hiến pháp), nguyên tắc xử lí theo Luật Điều ước quốc tế 2016 là', o: ['Áp dụng quy định của điều ước quốc tế đó', 'Bỏ qua hoàn toàn điều ước quốc tế đã kí', 'Xóa bỏ luôn Hiến pháp', 'Ngừng áp dụng mọi bộ luật'], a: 0, e: 'Ưu tiên áp dụng điều ước quốc tế (trừ Hiến pháp) thể hiện tinh thần tuân thủ cam kết quốc tế của Việt Nam.' }
      ],
      tf: [
        { ch: 'tangtruong', tp: 'Tăng trưởng & Phát triển kinh tế', q: 'Xét mối quan hệ giữa tăng trưởng kinh tế và phát triển bền vững ở nước ta:', s: [['Tăng trưởng kinh tế là điều kiện vật chất cần thiết để thực hiện tiến bộ xã hội và xóa đói giảm nghèo.', true], ['Phát triển kinh tế đòi hỏi chuyển dịch cơ cấu ngành hợp lí và bảo vệ môi trường sinh thái.', true], ['Chỉ số HDI kết hợp đo lường cả thu nhập, giáo dục và tuổi thọ người dân.', true], ['Tăng trưởng GDP cao bằng cách tàn phá hết rừng và gây ô nhiễm nặng vẫn được coi là phát triển bền vững.', false]], e: 'Phát triển bền vững không đánh đổi môi trường lấy tăng trưởng kinh tế thuần túy.' },
        { ch: 'tangtruong', tp: 'Chuyển dịch cơ cấu kinh tế', q: 'Xét sự chuyển dịch cơ cấu kinh tế và chỉ tiêu phát triển của Việt Nam:', s: [['Tỉ trọng công nghiệp – xây dựng và dịch vụ trong GDP có xu hướng gia tăng theo tiến trình hiện đại hóa.', true], ['GNI và GDP đều là những thước đo kinh tế vĩ mô quan trọng để đánh giá quy mô thu nhập quốc gia.', true], ['Nâng cao trình độ lao động và ứng dụng khoa học công nghệ giúp tăng năng suất lao động xã hội.', true], ['Giảm tỉ lệ hộ nghèo đa chiều là bước lùi của phát triển kinh tế.', false]], e: 'Giảm nghèo đa chiều là biểu hiện tích cực của tiến bộ và công bằng xã hội.' },
        { ch: 'hoinhap', tp: 'Hội nhập & Xuất khẩu', q: 'Xét tác động của hội nhập kinh tế quốc tế đối với doanh nghiệp Việt Nam:', s: [['Mở rộng thị trường xuất khẩu nhờ ưu đãi thuế quan từ các hiệp định FTA.', true], ['Cơ hội tiếp cận công nghệ tiên tiến, nguồn vốn và quản trị hiện đại.', true], ['Áp lực cạnh tranh đòi hỏi nâng cao chất lượng và tiêu chuẩn xanh.', true], ['Khi hội nhập quốc tế, doanh nghiệp không cần tuân thủ quy tắc xuất xứ.', false]], e: 'Muốn hưởng ưu đãi thuế quan FTA phải đáp ứng quy tắc xuất xứ nghiêm ngặt.' },
        { ch: 'hoinhap', tp: 'Chính sách đối ngoại kinh tế', q: 'Xét lợi ích và trách nhiệm khi Việt Nam tham gia WTO, APEC, CPTPP, EVFTA:', s: [['Hàng hóa Việt Nam dễ dàng thâm nhập sâu hơn vào chuỗi cung ứng toàn cầu.', true], ['Người tiêu dùng trong nước được tiếp cận đa dạng hàng hóa chất lượng với mức giá cạnh tranh.', true], ['Doanh nghiệp cần chủ động nắm vững pháp luật thương mại quốc tế để phòng tránh tranh chấp bán phá giá.', true], ['Tham gia FTA đồng nghĩa với việc Việt Nam phải đóng cửa ngừng xuất khẩu nông sản.', false]], e: 'Các FTA mở rộng cánh cửa lớn cho nông – thủy sản và hàng chế biến Việt Nam.' },
        { ch: 'baohiem', tp: 'Tình huống Bảo hiểm xã hội', q: 'Chị Hoa kí hợp đồng lao động dài hạn tại công ty may mặc và được tham gia đầy đủ BHXH, BHYT, BHTN.', s: [['Tham gia BHXH bắt buộc là quyền lợi và nghĩa vụ của người lao động dài hạn.', true], ['Chế độ thai sản giúp bù đắp thu nhập cho người lao động khi sinh con.', true], ['Người lao động tự do hoàn toàn không được phép tham gia BHXH tự nguyện.', false], ['Bảo hiểm y tế giúp giảm chi phí khám chữa bệnh khi ốm đau.', true]], e: 'Người lao động tự do vẫn được tham gia BHXH tự nguyện để hưởng lương hưu.' },
        { ch: 'baohiem', tp: 'Hệ thống An sinh xã hội', q: 'Xét vai trò hệ thống an sinh xã hội ở Việt Nam trong bảo vệ đời sống nhân dân:', s: [['An sinh xã hội gồm 4 trụ cột: việc làm – giảm nghèo, bảo hiểm xã hội, trợ giúp xã hội và dịch vụ xã hội cơ bản.', true], ['Quỹ BHYT hoạt động trên nguyên tắc chia sẻ rủi ro cộng đồng "mình vì mọi người, mọi người vì mình".', true], ['Học sinh tham gia BHYT được quỹ hỗ trợ chi trả phần lớn chi phí khám chữa bệnh đúng tuyến.', true], ['Chính sách xóa đói giảm nghèo chỉ dành riêng cho người không có quốc tịch Việt Nam.', false]], e: 'Chính sách an sinh xã hội bảo đảm mức sống tối thiểu cho công dân Việt Nam yếu thế.' },
        { ch: 'kehoach', tp: 'Lập kế hoạch kinh doanh', q: 'Tình huống: Nhóm sinh viên dự định mở tiệm cà phê sách kết hợp không gian học nhóm gần khu đại học.', s: [['Cần khảo sát mật độ sinh viên, thói quen chi tiêu và mức giá của các quán cạnh tranh xung quanh.', true], ['Lập bảng dự trù vốn thuê mặt bằng, trang thiết bị, nguyên liệu và quỹ dự phòng duy trì 3–6 tháng đầu.', true], ['Xây dựng chiến lược thu hút khách (Wi-Fi mạnh, không gian yên tĩnh, ưu đãi thẻ sinh viên) là cần thiết.', true], ['Không cần tính chi phí đầu vào và giá bán, cứ mở quán trước rồi tự định giá tùy hứng.', false]], e: 'Tính toán tài chính, giá vốn và phân tích thị trường quyết định khả năng sinh lời và tồn tại.' },
        { ch: 'kehoach', tp: 'Đánh giá cơ hội kinh doanh', q: 'Xét các điều kiện cần thiết khi biến một ý tưởng kinh doanh thành kế hoạch khả thi:', s: [['Sản phẩm hoặc dịch vụ phải giải quyết được nhu cầu thực tế của một nhóm khách hàng mục tiêu.', true], ['Chủ thể kinh doanh cần đánh giá trung thực điểm mạnh, điểm yếu và năng lực tài chính hiện có.', true], ['Ý tưởng kinh doanh tốt cũng cần tuân thủ quy định đăng kí pháp luật và an toàn vệ sinh.', true], ['Chỉ cần chọn ngành nghề kinh doanh chất cấm lợi nhuận cao để nhanh giàu.', false]], e: 'Kinh doanh hợp pháp và có đạo đức là yêu cầu bắt buộc hàng đầu.' },
        { ch: 'csr', tp: 'Trách nhiệm xã hội (CSR)', q: 'Tình huống: Công ty sản xuất đồ uống X đầu tư hệ thống xử lí nước thải đạt chuẩn, trả lương công nhân đầy đủ đúng hạn và trích lợi nhuận tài trợ xây trường học vùng cao.', s: [['Đầu tư xử lí nước thải đạt chuẩn thể hiện trách nhiệm pháp lí và bảo vệ môi trường.', true], ['Trả lương đúng hạn và chăm lo an toàn lao động là thực hiện tốt trách nhiệm đối với người lao động.', true], ['Xây dựng trường học vùng cao là biểu hiện cao đẹp của trách nhiệm nhân văn từ thiện.', true], ['Những hoạt động CSR này làm hình ảnh công ty X trở nên cực kì tồi tệ trong mắt người tiêu dùng.', false]], e: 'Các hành động CSR thiết thực nâng cao uy tín thương hiệu và gắn kết cộng đồng bền vững.' },
        { ch: 'csr', tp: 'Kinh doanh bền vững', q: 'Xét mối quan hệ giữa lợi nhuận và trách nhiệm xã hội của doanh nghiệp:', s: [['Tìm kiếm lợi nhuận hợp pháp là động lực tồn tại nhưng phải đi đôi với đạo đức và pháp luật.', true], ['Sử dụng bao bì thân thiện môi trường thay thế nhựa dùng một lần góp phần thực hiện sản xuất xanh.', true], ['Gian lận đóng gói thiếu trọng lượng để tăng lãi là vi phạm nghiêm trọng trách nhiệm đạo đức và pháp lí.', true], ['Doanh nghiệp có quyền xả khói bụi độc hại trực tiếp vào khu dân cư để tiết kiệm chi phí lọc khí.', false]], e: 'Doanh nghiệp bắt buộc tuân thủ quy chuẩn môi trường và không gây hại sức khỏe cộng đồng.' },
        { ch: 'thuchi', tp: 'Quản lí thu chi gia đình', q: 'Tình huống: Gia đình anh Tuấn có tổng thu nhập 25 triệu đồng/tháng và thống nhất lập kế hoạch ngân sách chung.', s: [['Phân bổ ưu tiên trước cho các khoản thiết yếu như tiền ăn, điện nước, học phí và sinh hoạt cơ bản.', true], ['Dành một phần ổn định mỗi tháng (khoảng 15–20%) vào quỹ tiết kiệm dự phòng khẩn cấp.', true], ['Trao đổi minh bạch và thống nhất các khoản chi lớn giúp gia đình hạn chế mâu thuẫn tài chính.', true], ['Nên quẹt thẻ tín dụng vay hết hạn mức mua sắm đồ xa xỉ khi vừa nhận lương ngày đầu tháng.', false]], e: 'Chi tiêu vượt thu nhập bằng vay tiêu dùng dễ đẩy gia đình vào vòng xoáy nợ xấu.' },
        { ch: 'thuchi', tp: 'Thói quen tài chính thông minh', q: 'Xét vai trò của kĩ năng quản lí tài chính cá nhân đối với học sinh chuẩn bị bước vào đại học:', s: [['Biết lập ngân sách chi tiêu hàng tháng giúp tránh tình trạng thiếu tiền sinh hoạt cuối tháng.', true], ['Phân biệt được "cần" (nhu cầu thiết yếu) và "muốn" (sở thích nhất thời) giúp tiêu dùng hợp lí.', true], ['Cảnh giác trước các lời mời gọi "việc nhẹ lương cao" hoặc đầu tư lừa đảo trên mạng để bảo vệ tiền tiết kiệm.', true], ['Quản lí tài chính đồng nghĩa với việc hoàn toàn không được phép gửi tiết kiệm ngân hàng.', false]], e: 'Gửi tiết kiệm và tích lũy an toàn là nền tảng cơ bản của tài chính cá nhân.' },
        { ch: 'quyen_kd', tp: 'Tình huống Kinh doanh & Thuế', q: 'Tình huống: Anh Minh mở cửa hàng thiết bị học tập, đăng kí hộ kinh doanh hợp pháp, niêm yết giá và nộp thuế đúng hạn. Đối thủ lại tung tin giả bôi nhọ trên mạng.', s: [['Anh Minh thực hiện đúng quyền tự do kinh doanh và nghĩa vụ nộp thuế.', true], ['Niêm yết giá công khai bảo vệ quyền được thông tin của người tiêu dùng.', true], ['Tung tin giả bôi nhọ là hành vi cạnh tranh không lành mạnh bị cấm.', true], ['Anh Minh không có quyền yêu cầu cơ quan chức năng xử lí hành vi tung tin giả.', false]], e: 'Anh Minh hoàn toàn có quyền yêu cầu cơ quan chức năng xử lí hành vi vu khống.' },
        { ch: 'quyen_kd', tp: 'Quyền & Nghĩa vụ nộp thuế', q: 'Xét quy định pháp luật Việt Nam về nghĩa vụ thuế của công dân và doanh nghiệp:', s: [['Thuế là nguồn thu chủ yếu của ngân sách nhà nước phục vụ lợi ích chung của toàn xã hội.', true], ['Công dân có quyền được hướng dẫn, giải thích rõ ràng về quy định pháp luật thuế từ cơ quan thuế.', true], ['Người nộp thuế sử dụng hóa đơn điện tử minh bạch giúp thuận tiện kê khai và phòng tránh gian lận.', true], ['Mọi hộ kinh doanh có quyền tự quyết định không đóng thuế suốt đời nếu không thích.', false]], e: 'Nộp thuế là nghĩa vụ bắt buộc theo Hiến pháp và pháp luật.' },
        { ch: 'shtt', tp: 'Quyền sở hữu & Tiêu dùng', q: 'Tình huống: Nam mua chiếc tai nghe chính hãng tại siêu thị điện máy có hóa đơn và phiếu bảo hành 12 tháng. Sau 2 tuần tai nghe bị lỗi kĩ thuật nhà sản xuất.', s: [['Nam có quyền yêu cầu bảo hành, đổi mới hoặc sửa chữa miễn phí theo cam kết.', true], ['Hóa đơn và phiếu bảo hành là căn cứ bảo vệ quyền lợi người tiêu dùng.', true], ['Siêu thị có quyền từ chối bảo hành vì đã bán xong hàng là hết trách nhiệm.', false], ['Người tiêu dùng có nghĩa vụ kiểm tra hàng hóa và sử dụng đúng hướng dẫn.', true]], e: 'Đơn vị bán hàng có trách nhiệm bảo hành theo quy định Luật Bảo vệ quyền lợi người tiêu dùng.' },
        { ch: 'shtt', tp: 'Quyền sở hữu trí tuệ', q: 'Xét ý nghĩa của việc bảo hộ quyền tác giả và quyền sở hữu công nghiệp:', s: [['Khuyến khích hoạt động nghiên cứu sáng tạo khoa học, văn học, nghệ thuật và công nghệ.', true], ['Chủ sở hữu sáng chế, nhãn hiệu được pháp luật bảo vệ độc quyền khai thác thương mại trong thời hạn bảo hộ.', true], ['Sản xuất buôn bán hàng nhái giả mạo nhãn hiệu đã bảo hộ sẽ bị xử lí nghiêm theo pháp luật.', true], ['Mọi phát minh khoa học đều không thuộc đối tượng của quyền sở hữu trí tuệ.', false]], e: 'Sáng chế, giải pháp hữu ích và kiểu dáng công nghiệp đều thuộc quyền sở hữu công nghiệp.' },
        { ch: 'plqt', tp: 'Pháp luật Quốc tế', q: 'Xét các nguyên tắc và lĩnh vực cơ bản của Công pháp quốc tế hiện đại:', s: [['Tôn trọng độc lập, chủ quyền, thống nhất và toàn vẹn lãnh thổ là nguyên tắc nền tảng bất khả xâm phạm.', true], ['UNCLOS 1982 quy định rõ chế độ pháp lí của nội thủy, lãnh hải, vùng đặc quyền kinh tế và thềm lục địa.', true], ['Việt Nam luôn chủ động thực hiện đầy đủ các điều ước quốc tế song phương và đa phương đã tham gia.', true], ['Các quốc gia được phép tự do dùng vũ lực tấn công nước khác để đòi nợ thương mại.', false]], e: 'Cấm dùng vũ lực và giải quyết tranh chấp bằng biện pháp hòa bình là nguyên tắc xương sống của LHQ.' },
        { ch: 'plqt', tp: 'Hợp tác thương mại & Biển quốc tế', q: 'Xét vai trò của pháp luật quốc tế đối với sự phát triển của Việt Nam:', s: [['Tham gia WTO giúp Việt Nam tiếp cận cơ chế giải quyết tranh chấp thương mại công bằng theo luật chung.', true], ['UNCLOS 1982 cung cấp cơ sở pháp lí vững chắc để Việt Nam khẳng định chủ quyền và quyền tài phán trên Biển Đông.', true], ['Các điều ước về quyền con người và bảo vệ môi trường giúp hoàn thiện hệ thống pháp luật trong nước.', true], ['Pháp luật quốc tế hoàn toàn cấm các quốc gia kí kết hiệp định hợp tác kinh tế song phương.', false]], e: 'Pháp luật quốc tế khuyến khích kí kết điều ước hợp tác bình đẳng cùng có lợi.' }
      ],
      short: [
        { ch: 'tangtruong', tp: 'Kinh tế vĩ mô', q: 'Viết chữ viết tắt tiếng Anh gồm 3 chữ cái của chỉ tiêu "Tổng sản phẩm quốc nội".', a: 'GDP', acc: ['GDP', 'gdp'], e: 'GDP = Gross Domestic Product.' },
        { ch: 'tangtruong', tp: 'Tăng trưởng GDP', q: 'Năm trước GDP đạt 400 tỉ USD, năm nay đạt 428 tỉ USD. Tốc độ tăng trưởng GDP năm nay đạt bao nhiêu phần trăm (%)?', a: '7', acc: ['7', '7%'], e: '$\\frac{428-400}{400}\\cdot 100\\% = 7\\%$.' },
        { ch: 'hoinhap', tp: 'Thương mại quốc tế', q: 'Tổ chức Thương mại Thế giới mà Việt Nam gia nhập làm thành viên thứ 150 năm 2007 viết tắt gồm 3 chữ cái là gì?', a: 'WTO', acc: ['WTO', 'wto'], e: 'WTO = World Trade Organization.' },
        { ch: 'hoinhap', tp: 'Hiệp định thương mại tự do', q: 'Hiệp định Thương mại tự do giữa Việt Nam và Liên minh châu Âu (có hiệu lực năm 2020) viết tắt gồm 5 chữ cái là gì?', a: 'EVFTA', acc: ['EVFTA', 'evfta'], e: 'EVFTA = EU–Vietnam Free Trade Agreement.' },
        { ch: 'baohiem', tp: 'An sinh xã hội', q: 'Hệ thống An sinh xã hội nước ta theo chính sách hiện hành được cấu thành bởi mấy trụ cột chính (việc làm–giảm nghèo, bảo hiểm xã hội, trợ giúp xã hội, dịch vụ xã hội cơ bản)?', a: '4', acc: ['4'], e: 'Có 4 nhóm chính sách trụ cột của hệ thống an sinh xã hội.' },
        { ch: 'baohiem', tp: 'Bảo hiểm y tế', q: 'Chữ viết tắt gồm 4 chữ cái tiếng Việt chỉ loại hình bảo hiểm chăm sóc sức khỏe toàn dân do Nhà nước tổ chức là gì?', a: 'BHYT', acc: ['BHYT', 'bhyt'], e: 'BHYT = Bảo hiểm y tế.' },
        { ch: 'kehoach', tp: 'Kế hoạch tài chính khởi nghiệp', q: 'Một quán trà sữa dự kiến bán mỗi ly giá 30 nghìn đồng, chi phí biến đổi 15 nghìn đồng/ly, chi phí cố định mặt bằng 15 triệu đồng/tháng. Cần bán tối thiểu bao nhiêu ly trong tháng để hòa vốn?', a: '1000', acc: ['1000', '1.000'], e: 'Lãi gộp mỗi ly $=30-15=15$ nghìn đồng. Số ly hòa vốn $=15.000/15=1000$ ly.' },
        { ch: 'kehoach', tp: 'Phân tích kinh doanh', q: 'Mô hình phân tích 4 yếu tố Điểm mạnh – Điểm yếu – Cơ hội – Thách thức trong lập kế hoạch kinh doanh viết tắt là 4 chữ cái nào?', a: 'SWOT', acc: ['SWOT', 'swot'], e: 'SWOT = Strengths, Weaknesses, Opportunities, Threats.' },
        { ch: 'csr', tp: 'Trách nhiệm xã hội', q: 'Thuật ngữ viết tắt tiếng Anh gồm 3 chữ cái chỉ "Trách nhiệm xã hội của doanh nghiệp" (Corporate Social Responsibility) là gì?', a: 'CSR', acc: ['CSR', 'csr'], e: 'CSR = Corporate Social Responsibility.' },
        { ch: 'csr', tp: 'Mức độ tháp CSR', q: 'Theo mô hình phổ biến của Carroll, trách nhiệm xã hội doanh nghiệp gồm mấy khía cạnh chính (kinh tế, pháp lí, đạo đức, nhân văn từ thiện)?', a: '4', acc: ['4'], e: 'Tháp CSR gồm 4 tầng: Kinh tế, Pháp lí, Đạo đức, Nhân văn.' },
        { ch: 'thuchi', tp: 'Quản lí tài chính', q: 'Gia đình thu nhập 20 triệu đồng/tháng, tiết kiệm 20% thu nhập mỗi tháng. Số tiền tiết kiệm được mỗi tháng là bao nhiêu triệu đồng?', a: '4', acc: ['4', '4 triệu'], e: '$20\\cdot 0,2=4$ triệu đồng.' },
        { ch: 'thuchi', tp: 'Ngân sách 50-30-20', q: 'Theo quy tắc 50/30/20 trong quản lí tài chính cá nhân, tỉ lệ phần trăm dành cho các nhu cầu thiết yếu (ăn ở, đi lại, điện nước) là bao nhiêu phần trăm (%)?', a: '50', acc: ['50', '50%'], e: '50% thiết yếu, 30% mong muốn, 20% tiết kiệm – đầu tư.' },
        { ch: 'quyen_kd', tp: 'Pháp luật lao động', q: 'Theo Bộ luật Lao động 2019, độ tuổi lao động tối thiểu thông thường của người lao động Việt Nam là đủ bao nhiêu tuổi?', a: '15', acc: ['15'], e: 'Đủ 15 tuổi theo Điều 3 Bộ luật Lao động 2019.' },
        { ch: 'quyen_kd', tp: 'Nghĩa vụ thuế', q: 'Một hộ kinh doanh doanh thu 200 triệu đồng, thuộc diện chịu thuế suất tổng cộng 1,5% trên doanh thu. Số tiền thuế phải nộp là bao nhiêu triệu đồng?', a: '3', acc: ['3', '3 triệu'], e: '$200 \\cdot 1,5\\% = 3$ triệu đồng.' },
        { ch: 'shtt', tp: 'Quyền sở hữu trí tuệ', q: 'Theo Luật Sở hữu trí tuệ Việt Nam, quyền tác giả đối với tác phẩm nhiếp ảnh có thời hạn bảo hộ là bao nhiêu năm kể từ khi tác phẩm được công bố lần đầu?', a: '75', acc: ['75'], e: 'Tác phẩm điện ảnh, nhiếp ảnh, mỹ thuật ứng dụng bảo hộ 75 năm kể từ lần công bố đầu tiên.' },
        { ch: 'shtt', tp: 'Quyền tiêu dùng', q: 'Khi mua hàng qua mạng, người tiêu dùng có quyền kiểm tra sản phẩm đúng mô tả và giữ lại chứng từ nào (2 tiếng) làm căn cứ đổi trả bảo hành?', a: 'Hóa đơn', acc: ['Hóa đơn', 'hóa đơn', 'Hoa don'], e: 'Hóa đơn hoặc phiếu bảo hành là chứng cứ pháp lí quan trọng bảo vệ người tiêu dùng.' },
        { ch: 'plqt', tp: 'Pháp luật quốc tế', q: 'Công ước Liên hợp quốc về Luật Biển (UNCLOS) được thông qua vào năm nào?', a: '1982', acc: ['1982'], e: 'UNCLOS được thông qua năm 1982.' },
        { ch: 'plqt', tp: 'Vùng biển quốc tế', q: 'Theo UNCLOS 1982, chiều rộng tối đa của vùng Lãnh hải một quốc gia ven biển tính từ đường cơ sở là bao nhiêu hải lí?', a: '12', acc: ['12', '12 hải lí'], e: 'Lãnh hải rộng tối đa 12 hải lí tính từ đường cơ sở.' }
      ]
    },

    informatics: {
      mcq: [
        // ai
        { ch: 'ai', tp: 'Trí tuệ nhân tạo (AI)', q: 'Khả năng nào là đặc trưng tiêu biểu của hệ thống Trí tuệ nhân tạo (AI)?', o: ['Học từ dữ liệu, suy luận, nhận thức và giải quyết vấn đề linh hoạt', 'Chỉ lưu văn bản tĩnh', 'Hoạt động không cần phần cứng điện tử', 'Chỉ thay dây cáp mạng'], a: 0, e: 'AI học máy, suy luận, nhận dạng và ra quyết định dựa trên dữ liệu.' },
        { ch: 'ai', tp: 'Trí tuệ nhân tạo (AI)', q: 'Rủi ro đạo đức nào cần đặc biệt cảnh giác khi ứng dụng AI tạo sinh?', o: ['Thông tin sai lệch (ảo giác AI), deepfake và vi phạm bản quyền / riêng tư', 'Máy chạy im lặng', 'Màn hình xanh', 'Bàn phím nhiều phím tắt'], a: 0, e: 'Cần kiểm chứng kết quả AI, tôn trọng bản quyền và phòng chống lạm dụng deepfake.' },
        { ch: 'ai', tp: 'Ứng dụng AI', q: 'Hệ thống nhận diện khuôn mặt mở khóa điện thoại và dịch thuật đa ngôn ngữ tức thời thuộc nhóm công nghệ nào?', o: ['Thị giác máy tính và Xử lí ngôn ngữ tự nhiên (NLP) trong AI', 'Thiết kế bảng mạch hàn tay', 'In ấn bằng mực chì cổ điển', 'Mạng điện 3 pha'], a: 0, e: 'Thị giác máy tính xử lí hình ảnh/video, NLP giúp máy hiểu và dịch ngôn ngữ con người.' },
        { ch: 'ai', tp: 'Học máy (Machine Learning)', q: 'Phương pháp Học có giám sát (Supervised Learning) trong Học máy hoạt động dựa trên loại dữ liệu nào?', o: ['Dữ liệu huấn luyện đã được gán nhãn đầu vào – kết quả đúng sẵn', 'Hoàn toàn không có bất kì dữ liệu đầu vào nào', 'Chỉ dùng ảnh màu trắng hoàn toàn', 'Xóa sạch dữ liệu trước khi học'], a: 0, e: 'Học có giám sát dùng tập mẫu đã gán nhãn để mô hình học quy luật dự đoán cho dữ liệu mới.' },
        { ch: 'ai', tp: 'Trợ lí ảo & Chatbot', q: 'Khi sử dụng AI hỗ trợ viết mã lập trình hoặc giải thích bài học, nguyên tắc hiệu quả nhất cho học sinh là', o: ['Xem AI như gia sư gợi ý tư duy, tự hiểu bản chất và kiểm tra lại kết quả chạy thử', 'Sao chép mù quáng không cần đọc hiểu', 'Tin tuyệt đối kể cả khi kết quả vô lí', 'Dùng gian lận trong kì thi chính thức'], a: 0, e: 'Hiểu bản chất và kiểm chứng thực nghiệm giúp làm chủ kiến thức khi dùng AI.' },
        { ch: 'ai', tp: 'Tác động xã hội của AI', q: 'Lĩnh vực nào sau đây đang hưởng lợi rõ rệt từ khả năng chẩn đoán sớm hình ảnh X-quang, CT của AI?', o: ['Y tế và chăm sóc sức khỏe thông minh', 'Khai thác đá vôi thủ công', 'Đóng gói báo giấy thế kỉ XIX', 'Đo giờ bằng đồng hồ cát'], a: 0, e: 'AI hỗ trợ bác sĩ phát hiện bất thường trên ảnh y khoa với độ chính xác và tốc độ cao.' },
        // mang
        { ch: 'mang', tp: 'Mạng máy tính', q: 'Thiết bị mạng có chức năng định tuyến (chuyển tiếp) gói tin giữa các mạng khác nhau (LAN ra Internet) là', o: ['Router (Bộ định tuyến)', 'Bàn phím cơ', 'Máy quét mã vạch', 'Loa Bluetooth'], a: 0, e: 'Router định tuyến gói dữ liệu dựa trên địa chỉ IP.' },
        { ch: 'mang', tp: 'Mạng máy tính', q: 'Hệ thống tên miền (DNS) trên Internet đảm nhận nhiệm vụ chính nào?', o: ['Phân giải tên miền dễ nhớ sang địa chỉ IP số tương ứng', 'Nén video MP4', 'Thiết kế 3D', 'Kiểm tra chính tả'], a: 0, e: 'DNS chuyển đổi tên miền sang địa chỉ IP để máy tính kết nối được máy chủ.' },
        { ch: 'mang', tp: 'Thiết bị Switch', q: 'Thiết bị nào thường dùng để kết nối trực tiếp nhiều máy tính trong cùng một mạng cục bộ (LAN) phòng máy bằng cáp xoắn đôi?', o: ['Switch (Bộ chuyển mạch)', 'Máy in laser màu', 'Chuột không dây', 'Ổ cứng di động'], a: 0, e: 'Switch chuyển khung dữ liệu trực tiếp tới đúng cổng thiết bị đích qua địa chỉ MAC trong mạng LAN.' },
        { ch: 'mang', tp: 'Mô hình TCP/IP', q: 'Giao thức tầng vận chuyển nào bảo đảm truyền dữ liệu tin cậy, đúng thứ tự và kiểm soát lỗi giữa hai ứng dụng trên mạng?', o: ['TCP (Transmission Control Protocol)', 'MP3', 'PNG', 'HTML'], a: 0, e: 'TCP thiết lập kết nối, đánh số thứ tự gói tin và truyền lại nếu mất gói.' },
        { ch: 'mang', tp: 'Điểm truy cập không dây', q: 'Thiết bị dùng để phát sóng Wi-Fi giúp điện thoại, laptop kết nối không dây vào mạng có dây cục bộ gọi là', o: ['Access Point (WAP)', 'UPS lưu điện', 'Webcam USB', 'Quạt tản nhiệt'], a: 0, e: 'Access Point chuyển đổi tín hiệu mạng có dây sang kết nối không dây chuẩn IEEE 802.11 (Wi-Fi).' },
        { ch: 'mang', tp: 'Địa chỉ IPv4', q: 'Một địa chỉ IPv4 tiêu chuẩn có độ dài 32 bit thường được biểu diễn dưới dạng 4 số thập phân (0–255) ngăn cách bởi dấu chấm nào sau đây?', o: ['`192.168.1.1`', '`192:168:1`', '`300.400.1.2`', '`www.google.com`'], a: 0, e: 'Mỗi octet IPv4 nằm trong khoảng 0 đến 255, ví dụ `192.168.1.1`.' },
        // html
        { ch: 'html', tp: 'HTML cơ bản', q: 'Trong HTML5, thẻ nào tạo siêu liên kết (hyperlink) tới URL khác?', o: ['`<a href="...">`', '`<img src="...">`', '`<table>`', '`<br>`'], a: 0, e: 'Thẻ `<a>` với thuộc tính `href` tạo liên kết web.' },
        { ch: 'html', tp: 'HTML cơ bản', q: 'Thẻ HTML biểu diễn tiêu đề lớn nhất (mức 1) trên trang web là', o: ['`<h1>`', '`<h6>`', '`<p>`', '`<span>`'], a: 0, e: 'Các thẻ tiêu đề đi từ `<h1>` (lớn/quan trọng nhất) đến `<h6>`.' },
        { ch: 'html', tp: 'HTML Biểu mẫu', q: 'Trong HTML5, thẻ `<input type="password">` có tác dụng gì?', o: ['Tạo ô nhập mật khẩu ẩn kí tự hiển thị', 'Tạo nút gửi biểu mẫu', 'Tạo danh sách thả xuống', 'Chèn tệp âm thanh MP3'], a: 0, e: '`type="password"` che giấu kí tự người dùng nhập vào ô.' },
        { ch: 'html', tp: 'HTML Hình ảnh', q: 'Trong thẻ `<img src="anh.png" alt="Logo trường">`, thuộc tính `alt` dùng để làm gì?', o: ['Cung cấp văn bản mô tả thay thế khi ảnh không tải được và hỗ trợ người khiếm thị đọc màn hình', 'Tăng kích thước tệp ảnh lên 10 lần', 'Biến ảnh thành tệp âm thanh', 'Tự động xóa ảnh khỏi trang web'], a: 0, e: 'Thuộc tính `alt` quan trọng cho khả năng tiếp cận (accessibility) và khi ảnh bị lỗi đường dẫn.' },
        { ch: 'html', tp: 'HTML Danh sách', q: 'Cặp thẻ nào trong HTML tạo một danh sách có đánh số thứ tự `1, 2, 3...`?', o: ['`<ol>` kết hợp các thẻ con `<li>`', '`<ul>` không thứ tự', '`<form>` và `<input>`', '`<table>` và `<tr>`'], a: 0, e: '`<ol>` (Ordered List) tạo danh sách có thứ tự; `<ul>` tạo danh sách dấu đầu dòng.' },
        { ch: 'html', tp: 'HTML Bảng', q: 'Trong cấu trúc bảng `<table>` của HTML, thẻ nào định nghĩa một hàng (row) của bảng?', o: ['`<tr>`', '`<td>` (ô dữ liệu thường)', '`<th>` (ô tiêu đề cột)', '`<p>`'], a: 0, e: '`<tr>` = Table Row, chứa các ô `<th>` hoặc `<td>`.' },
        // css
        { ch: 'css', tp: 'CSS Layout', q: 'Thuộc tính CSS biến phần tử chứa thành lưới bố cục linh hoạt một chiều là', o: ['`display: flex;`', '`font-style: italic;`', '`text-decoration: underline;`', '`opacity: 0;`'], a: 0, e: 'Flexbox (`display: flex`) bố cục và căn chỉnh phần tử con theo hàng/cột linh hoạt.' },
        { ch: 'css', tp: 'CSS định dạng', q: 'Trong CSS, bộ chọn `#header` áp dụng định dạng cho phần tử có thuộc tính nào?', o: ['`id="header"`', '`class="header"`', 'Thẻ `<header>`', '`name="header"`'], a: 0, e: '`#` chọn theo `id`, dấu `.` chọn theo `class`.' },
        { ch: 'css', tp: 'CSS Box Model', q: 'Thuộc tính CSS tạo khoảng trống BÊN TRONG giữa nội dung và đường viền (border) là', o: ['`padding`', '`margin`', '`color`', '`font-weight`'], a: 0, e: '`padding` nằm trong viền; `margin` nằm ngoài viền.' },
        { ch: 'css', tp: 'CSS Bộ chọn lớp', q: 'Để định dạng đồng loạt mọi phần tử có thuộc tính `class="btn-primary"`, ta viết bộ chọn CSS là', o: ['`.btn-primary`', '`#btn-primary`', '`btn-primary`', '`@btn-primary`'], a: 0, e: 'Bộ chọn lớp (class selector) bắt đầu bằng dấu chấm `.`.' },
        { ch: 'css', tp: 'CSS Phông chữ & Màu sắc', q: 'Thuộc tính CSS nào quy định màu chữ văn bản của một phần tử?', o: ['`color`', '`background-color`', '`border-radius`', '`z-index`'], a: 0, e: '`color` đổi màu văn bản; `background-color` đổi màu nền.' },
        { ch: 'css', tp: 'CSS Độ ưu tiên', q: 'Khi hai quy tắc CSS cùng tác động vào một thẻ HTML, quy tắc có bộ chọn nào được ưu tiên áp dụng cao hơn giữa `#id`, `.class` và thẻ `p`?', o: ['Bộ chọn ID (`#id`) có độ ưu tiên cao nhất', 'Bộ chọn tên thẻ (`p`) cao nhất', 'Tất cả luôn bị xóa hết', 'Bộ chọn lớp (`.class`) cao hơn ID'], a: 0, e: 'Thứ tự độ đặc hiệu CSS: Inline style > `#id` > `.class` > tên thẻ.' },
        // sql
        { ch: 'sql', tp: 'Cơ sở dữ liệu', q: 'Trong mô hình quan hệ, khóa ngoài (Foreign Key) dùng để làm gì?', o: ['Tạo mối liên kết toàn vẹn tham chiếu giữa hai bảng dữ liệu', 'Xóa toàn bộ CSDL', 'Tăng cỡ chữ', 'Mã hóa Wi-Fi'], a: 0, e: 'Khóa ngoài bảng này tham chiếu tới khóa chính bảng khác bảo đảm toàn vẹn tham chiếu.' },
        { ch: 'sql', tp: 'Cơ sở dữ liệu SQL', q: 'Trong SQL, câu lệnh dùng để truy vấn lấy dữ liệu từ bảng thỏa mãn điều kiện lọc là', o: ['`SELECT ... FROM ... WHERE ...`', '`DROP TABLE ...`', '`DELETE ALL`', '`PRINT TABLE`'], a: 0, e: '`SELECT` chọn cột, `FROM` chọn bảng, `WHERE` lọc điều kiện.' },
        { ch: 'sql', tp: 'Cơ sở dữ liệu', q: 'Khóa chính (Primary Key) trong một bảng dữ liệu phải đảm bảo hai tính chất nào?', o: ['Giá trị duy nhất (UNIQUE) và không để trống (NOT NULL)', 'Có thể trùng nhau tùy ý', 'Bắt buộc phải là hình ảnh', 'Chỉ chứa chữ hoa'], a: 0, e: 'Khóa chính định danh duy nhất từng bản ghi nên không trùng và không NULL.' },
        { ch: 'sql', tp: 'SQL Sắp xếp', q: 'Trong câu truy vấn SQL, mệnh đề nào sắp xếp kết quả trả về tăng dần hoặc giảm dần theo giá trị một cột?', o: ['`ORDER BY ... ASC/DESC`', '`CREATE DATABASE`', '`INSERT INTO`', '`DROP COLUMN`'], a: 0, e: '`ORDER BY` sắp xếp theo `ASC` (tăng dần) hoặc `DESC` (giảm dần).' },
        { ch: 'sql', tp: 'SQL Thêm dữ liệu', q: 'Câu lệnh SQL nào dùng để thêm một bản ghi (hàng dữ liệu mới) vào bảng `SINHVIEN`?', o: ['`INSERT INTO SINHVIEN VALUES (...)`', '`SELECT * FROM SINHVIEN`', '`ALTER TABLE SINHVIEN`', '`TRUNCATE SINHVIEN`'], a: 0, e: '`INSERT INTO` chèn hàng dữ liệu mới vào bảng quan hệ.' },
        { ch: 'sql', tp: 'SQL Cập nhật dữ liệu', q: 'Lệnh SQL dùng để chỉnh sửa, cập nhật giá trị thuộc tính cho các bản ghi đã tồn tại trong bảng là', o: ['`UPDATE ... SET ... WHERE ...`', '`SELECT ...`', '`CREATE TABLE ...`', '`DROP VIEW ...`'], a: 0, e: '`UPDATE` kết hợp `SET` và `WHERE` sửa dữ liệu cho đúng bản ghi cần cập nhật.' },
        // thuattoan
        { ch: 'thuattoan', tp: 'Độ phức tạp thuật toán', q: 'So với tìm kiếm tuần tự $O(n)$, tìm kiếm nhị phân trên mảng đã sắp xếp $n$ phần tử có độ phức tạp là', o: ['$O(\\log n)$', '$O(n^2)$', '$O(2^n)$', '$O(n!)$'], a: 0, e: 'Tìm kiếm nhị phân giảm một nửa phạm vi sau mỗi bước so sánh → $O(\\log_2 n)$.' },
        { ch: 'thuattoan', tp: 'Thuật toán', q: 'Tìm kiếm nhị phân (Binary Search) chỉ cho kết quả đúng khi mảng đầu vào thỏa mãn điều kiện nào?', o: ['Đã sắp xếp theo thứ tự tăng dần hoặc giảm dần', 'Chứa toàn số lẻ', 'Độ dài nhỏ hơn 10', 'Sắp xếp lộn xộn ngẫu nhiên'], a: 0, e: 'Phải so sánh phần tử giữa để bỏ một nửa mảng nên mảng buộc phải có thứ tự.' },
        { ch: 'thuattoan', tp: 'Hệ nhị phân', q: 'Trong máy tính, toàn bộ dữ liệu số, văn bản, âm thanh, hình ảnh đều được lưu trữ dưới dạng dãy các bit gồm hai kí hiệu nào?', o: ['`0` và `1`', '`A` và `Z`', '`2` và `9`', '`+` và `-`'], a: 0, e: 'Hệ nhị phân dùng 2 chữ số 0 và 1 tương ứng hai trạng thái đóng/ngắt mạch điện tử.' },
        { ch: 'thuattoan', tp: 'Đơn vị lưu trữ', q: 'Một Byte (B) chuẩn trong tin học tương ứng với bao nhiêu bit?', o: ['8 bit', '2 bit', '100 bit', '1024 bit'], a: 0, e: '1 Byte = 8 bit (biểu diễn 256 trạng thái từ 0 đến 255).' },
        { ch: 'thuattoan', tp: 'Thuật toán Sắp xếp', q: 'Ý tưởng chính của thuật toán Sắp xếp chọn (Selection Sort) tăng dần trên mảng $n$ phần tử là', o: ['Ở mỗi bước tìm phần tử nhỏ nhất trong phần chưa sắp xếp rồi đổi chỗ đưa về vị trí đầu đoạn đó', 'Xóa sạch các phần tử chẵn', 'Chỉ kiểm tra phần tử đầu tiên một lần rồi dừng', 'Đảo ngược ngẫu nhiên toàn bộ mảng'], a: 0, e: 'Selection Sort lặp việc chọn cực trị đưa dần vào đúng vị trí đã sắp.' },
        { ch: 'thuattoan', tp: 'Cổng logic cơ bản', q: 'Phép toán logic `AND` của hai bit `1` và `0` cho kết quả đầu ra bằng bao nhiêu?', o: ['`0`', '`1`', '`2`', '`10`'], a: 0, e: 'Phép `AND` chỉ cho `1` khi cả hai đầu vào cùng bằng `1`; `1 AND 0 = 0`.' },
        // python
        { ch: 'python', tp: 'Python - Biến & Kiểu dữ liệu', q: 'Trong Python, kết quả của phép chia lấy phần nguyên `17 // 5` bằng bao nhiêu?', o: ['`3`', '`3.4`', '`2`', '`5`'], a: 0, e: 'Toán tử `//` thực hiện chia lấy phần nguyên (17 chia 5 được 3 dư 2).' },
        { ch: 'python', tp: 'Python - Danh sách (List)', q: 'Cho `ds = [10, 20, 30, 40]`. Giá trị của phần tử `ds[1]` và hàm `len(ds)` lần lượt là', o: ['`20` và `4`', '`10` và `4`', '`30` và `3`', '`20` và `5`'], a: 0, e: 'Chỉ số mảng Python đánh từ 0 nên `ds[1] = 20`, tổng độ dài là 4.' },
        { ch: 'python', tp: 'Python - Hàm', q: 'Từ khóa nào trong Python dùng để định nghĩa một hàm (function) mới?', o: ['`def`', '`function`', '`var`', '`table`'], a: 0, e: 'Cú pháp định nghĩa hàm Python: `def ten_ham(tham_so):`.' },
        { ch: 'python', tp: 'Python - Vòng lặp', q: 'Hàm `range(1, 5)` trong vòng lặp `for i in range(1, 5):` sinh ra dãy số nguyên nào?', o: ['`1, 2, 3, 4`', '`1, 2, 3, 4, 5`', '`0, 1, 2, 3, 4`', '`2, 3, 4, 5`'], a: 0, e: '`range(start, stop)` bắt đầu từ `start` và kết thúc trước `stop` (`stop - 1`).' },
        { ch: 'python', tp: 'Python - Chuỗi (String)', q: 'Cho chuỗi `s = "PhucK9"`. Biểu thức `s.upper()` trả về chuỗi nào?', o: ['`"PHUCK9"`', '`"phuck9"`', '`"6"`', '`"K9Phuc"`'], a: 0, e: 'Phương thức `.upper()` chuyển toàn bộ chữ cái trong chuỗi thành chữ IN HOA.' },
        { ch: 'python', tp: 'Python - Câu lệnh điều kiện', q: 'Trong Python, phép toán so sánh bằng giữa hai giá trị `a` và `b` trong câu lệnh `if` viết đúng là', o: ['`if a == b:`', '`if a = b:`', '`if a <- b:`', '`if a :=: b:`'], a: 0, e: 'Dấu `==` dùng so sánh bằng; dấu `=` dùng để gán giá trị.' },
        // antoan
        { ch: 'antoan', tp: 'Giao thức mạng an toàn', q: 'Giao thức bảo đảm truyền tải trang web được mã hóa bảo mật giữa trình duyệt và máy chủ là', o: ['HTTPS', 'FTP không mã hóa', 'Telnet', 'BMP'], a: 0, e: 'HTTPS (HTTP over TLS/SSL) mã hóa dữ liệu chống nghe lén.' },
        { ch: 'antoan', tp: 'An toàn thông tin', q: 'Biện pháp tăng cường bảo mật tài khoản trực tuyến hiệu quả nhất bên cạnh mật khẩu mạnh là', o: ['Bật xác thực hai yếu tố (2FA)', 'Dùng chung mật khẩu "123456"', 'Chia sẻ mã OTP công khai', 'Tắt mọi cập nhật bảo mật'], a: 0, e: '2FA thêm lớp xác minh thứ hai bảo vệ tài khoản ngay cả khi lộ mật khẩu.' },
        { ch: 'antoan', tp: 'Đạo đức số', q: 'Khi dùng hình ảnh/mã nguồn từ Internet vào dự án học tập, cách ứng xử văn minh và đúng luật là', o: ['Kiểm tra giấy phép sử dụng và ghi rõ nguồn/tác giả đầy đủ', 'Xóa tên tác giả nhận là của mình', 'Sao chép tài liệu cấm', 'Đăng tải thông tin cá nhân người khác'], a: 0, e: 'Tôn trọng bản quyền và ghi nguồn minh bạch là chuẩn mực đạo đức số.' },
        { ch: 'antoan', tp: 'Phòng chống lừa đảo mạng', q: 'Khi nhận tin nhắn lạ gửi đường link yêu cầu nhập mật khẩu ngân hàng và mã OTP để nhận thưởng, hành động an toàn nhất là', o: ['Tuyệt đối không bấm vào link, không cung cấp OTP/mật khẩu và xóa/báo cáo tin nhắn lừa đảo (phishing)', 'Nhập ngay toàn bộ mật khẩu và OTP', 'Chuyển tiếp cho tất cả bạn bè làm theo', 'Tắt phần mềm diệt virus'], a: 0, e: 'Đây là chiêu lừa đảo giả mạo (phishing) đánh cắp tài khoản ngân hàng.' },
        { ch: 'antoan', tp: 'Tường lửa (Firewall)', q: 'Hệ thống tường lửa (Firewall) trong mạng máy tính giữ chức năng chính nào?', o: ['Kiểm soát, lọc lưu lượng mạng vào/ra theo quy tắc an ninh để ngăn truy cập trái phép', 'Tăng độ phân giải màn hình lên 8K', 'Dịch văn bản sang tiếng Pháp', 'Sạc pin cho bàn phím'], a: 0, e: 'Firewall là hàng rào bảo vệ kiểm soát luồng gói tin ra vào hệ thống mạng.' },
        { ch: 'antoan', tp: 'Bảo vệ dữ liệu cá nhân', q: 'Mật khẩu mạnh giúp hạn chế bị dò tìm (brute-force) nên có đặc điểm nào sau đây?', o: ['Đủ dài (từ 12 kí tự trở lên), kết hợp chữ hoa, chữ thường, chữ số, kí tự đặc biệt và dùng riêng cho từng dịch vụ', 'Chỉ gồm đúng ngày sinh của mình', 'Là chữ "password" dùng chung mọi tài khoản', 'Viết công khai lên trang cá nhân'], a: 0, e: 'Mật khẩu dài, phức tạp và không dùng lại giữa các trang web là nguyên tắc vàng bảo mật.' }
      ],
      tf: [
        { ch: 'ai', tp: 'AI & Học máy hiện đại', q: 'Xét ứng dụng và nguyên tắc sử dụng Trí tuệ nhân tạo (AI) trong học tập:', s: [['AI hỗ trợ giải thích kiến thức, tạo câu hỏi ôn tập và phân tích đề bài.', true], ['Kết quả AI tạo ra đôi khi sai sót (ảo giác) nên học sinh cần kiểm chứng.', true], ['Dùng AI gian lận trong phòng thi chính thức là hành vi được khuyến khích.', false], ['Mô hình Học máy cải thiện độ chính xác khi huấn luyện trên dữ liệu tốt.', true]], e: 'Dùng AI trung thực để học sâu bản chất và luôn kiểm chứng dữ liệu.' },
        { ch: 'ai', tp: 'Đạo đức & Pháp luật AI', q: 'Xét những thách thức pháp lí và đạo đức khi phát triển Trí tuệ nhân tạo tạo sinh:', s: [['Sử dụng deepfake giả mạo khuôn mặt, giọng nói để lừa đảo chiếm đoạt tài sản là vi phạm pháp luật.', true], ['Dữ liệu nhạy cảm (CCCD, bệnh án, mật khẩu) không nên đưa bừa bãi lên các công cụ AI công khai.', true], ['Các công ty AI cần bảo đảm tính minh bạch và chống thiên kiến dữ liệu (bias).', true], ['Trí tuệ nhân tạo hiện nay đã có quyền công dân hợp pháp hoàn toàn như con người.', false]], e: 'AI là công cụ do con người chịu trách nhiệm quản lí, không có tư cách công dân pháp lí.' },
        { ch: 'mang', tp: 'Mạng & Giao thức TCP/IP', q: 'Xét hệ thống mạng máy tính trong trường THPT:', s: [['Máy tính nối vào Switch tạo thành mạng cục bộ LAN.', true], ['Địa chỉ IP định danh thiết bị khi giao tiếp trên mạng TCP/IP.', true], ['Chia sẻ mật khẩu quản trị mạng công khai là thói quen tốt.', false], ['Cập nhật phần mềm và bật tường lửa giúp phòng chống mã độc.', true]], e: 'Tuyệt đối bảo mật mật khẩu quản trị; Switch nối LAN và IP định danh trên TCP/IP.' },
        { ch: 'mang', tp: 'Dịch vụ Internet & Router', q: 'Xét vai trò của Router, DNS và HTTPS khi người dùng truy cập website học tập:', s: [['Router định tuyến gói dữ liệu đi qua các mạng trung gian từ máy người học đến máy chủ web.', true], ['Máy chủ DNS giúp trình duyệt đổi tên miền website thành địa chỉ IP tương ứng.', true], ['Giao thức HTTPS giúp mã hóa nội dung đăng nhập chống nghe lén trên Wi-Fi công cộng.', true], ['Trình duyệt web không cần Internet vẫn luôn tải được mọi trang báo mới trực tuyến.', false]], e: 'Tải nội dung mới trực tuyến bắt buộc có kết nối mạng.' },
        { ch: 'html', tp: 'Cấu trúc tài liệu HTML5', q: 'Xét đoạn mã HTML5: `<header><h1>Phúc K9</h1></header><main><img src="cover.webp" alt="Ảnh bìa"><a href="/exams">Luyện đề</a></main>`.', s: [['Thẻ `<h1>` biểu diễn tiêu đề chính cấp cao nhất của trang.', true], ['Thuộc tính `alt="Ảnh bìa"` cung cấp mô tả thay thế cho hình ảnh khi không tải được.', true], ['Thẻ `<a href="/exams">` tạo liên kết dẫn sang đường dẫn `/exams`.', true], ['Thẻ `<img>` dùng để tạo bảng cơ sở dữ liệu SQL.', false]], e: 'Thẻ `<img>` hiển thị hình ảnh, không phải bảng SQL.' },
        { ch: 'html', tp: 'Biểu mẫu & Bảng HTML5', q: 'Xét việc xây dựng biểu mẫu đăng nhập và bảng điểm trong HTML5:', s: [['Thẻ `<form>` bao bọc các trường `<input>` để thu thập và gửi dữ liệu người dùng.', true], ['Thuộc tính `type="password"` che kín kí tự mật khẩu người dùng đang nhập.', true], ['Thẻ `<table>` kết hợp `<tr>` (hàng) và `<td>` (ô dữ liệu) hiển thị bảng thông tin.', true], ['Trong HTML5, thẻ `<p>` là thẻ duy nhất bắt buộc dùng để vẽ video MP4.', false]], e: 'Phát video MP4 trong HTML5 dùng thẻ `<video>`, còn `<p>` là đoạn văn bản.' },
        { ch: 'css', tp: 'HTML & CSS thực hành', q: 'Cho CSS `.card { padding: 16px; border: 1px solid blue; } #title { color: navy; }` áp dụng cho `<div class="card"><h2 id="title">Học Cùng Phúc K9</h2></div>`.', s: [['Thẻ `<h2>` có màu chữ `navy` nhờ bộ chọn ID `#title`.', true], ['`padding: 16px` tạo vùng đệm bên trong đường viền `.card`.', true], ['Độ ưu tiên bộ chọn ID `#title` cao hơn bộ chọn lớp `.card`.', true], ['Thuộc tính `color` dùng để thêm đường viền nét đứt 1px.', false]], e: '`color` định màu chữ; `border` tạo đường viền.' },
        { ch: 'css', tp: 'Box Model & Flexbox CSS', q: 'Xét mô hình hộp (Box Model) và Flexbox trong thiết kế giao diện web hiện đại:', s: [['Mô hình hộp của mỗi phần tử gồm 4 lớp từ trong ra ngoài: Content → Padding → Border → Margin.', true], ['Thuộc tính `margin` tạo khoảng cách BÊN NGOÀI đường viền giữa phần tử này với phần tử khác.', true], ['Khi đặt `display: flex` lên thẻ cha, ta dễ dàng căn giữa thẻ con theo cả trục ngang (`justify-content`) và trục dọc (`align-items`).', true], ['Thuộc tính `display: none` luôn phóng to phần tử chiếm 100% màn hình.', false]], e: '`display: none` ẩn hoàn toàn phần tử khỏi bố cục hiển thị.' },
        { ch: 'sql', tp: 'Cơ sở dữ liệu SQL', q: 'Cho bảng `HOCSINH(MaHS, HoTen, Lop, DiemTB)` với `MaHS` là khóa chính.', s: [['Mỗi học sinh có một `MaHS` duy nhất không trùng lặp.', true], ['Lệnh `SELECT HoTen, DiemTB FROM HOCSINH WHERE DiemTB >= 8.0` lọc học sinh điểm TB từ 8.0.', true], ['Có thể dùng `ORDER BY DiemTB DESC` để sắp xếp điểm giảm dần.', true], ['Khóa chính `MaHS` cho phép để giá trị trống (NULL) ở nhiều dòng.', false]], e: 'Khóa chính bắt buộc UNIQUE và NOT NULL.' },
        { ch: 'sql', tp: 'Liên kết bảng & Khóa ngoài', q: 'Cho hai bảng `LOP(MaLop, TenLop)` và `HOCSINH(MaHS, HoTen, MaLop)` liên kết qua `MaLop`.', s: [['`MaLop` trong bảng `LOP` là khóa chính, còn `MaLop` trong bảng `HOCSINH` đóng vai trò khóa ngoài.', true], ['Khóa ngoài giúp đảm bảo mọi học sinh đều phải thuộc về một mã lớp hợp lệ tồn tại trong bảng `LOP`.', true], ['Có thể kết nối dữ liệu từ hai bảng bằng phép ghép `JOIN` trên trường `MaLop`.', true], ['Hệ quản trị CSDL quan hệ lưu mọi dữ liệu vào một file ảnh JPEG duy nhất không thể truy vấn.', false]], e: 'CSDL quan hệ tổ chức thành các bảng liên kết qua khóa chính – khóa ngoài và truy vấn bằng SQL.' },
        { ch: 'thuattoan', tp: 'Tìm kiếm & Sắp xếp', q: 'So sánh thuật toán Tìm kiếm tuần tự và Tìm kiếm nhị phân trên mảng có $n$ phần tử:', s: [['Tìm kiếm tuần tự có thể chạy trên mảng chưa sắp xếp với độ phức tạp trường hợp xấu nhất là $O(n)$.', true], ['Tìm kiếm nhị phân yêu cầu mảng phải được sắp xếp sẵn trước khi tìm.', true], ['Với mảng đã sắp xếp 1 triệu phần tử, tìm kiếm nhị phân chỉ mất tối đa khoảng 20 bước so sánh ($O(\\log_2 n)$).', true], ['Tìm kiếm nhị phân luôn chậm hơn tìm kiếm tuần tự khi $n = 1.000.000$.', false]], e: '$\\log_2(10^6) \\approx 20$ bước, nhanh hơn hàng chục nghìn lần so với $10^6$ bước tuần tự.' },
        { ch: 'thuattoan', tp: 'Biểu diễn thông tin nhị phân', q: 'Xét hệ đếm nhị phân và cách biểu diễn số trong máy tính:', s: [['Số nguyên không dấu $1010_2$ trong hệ thập phân có giá trị bằng $10$.', true], ['Số bit tối thiểu của 1 Byte chuẩn là 8 bit.', true], ['Mỗi kí tự tiếng Anh chuẩn ASCII cơ bản mã hóa vừa gọn trong 1 Byte (8 bit).', true], ['Số $7$ trong hệ thập phân viết sang hệ nhị phân là $1000_2$.', false]], e: 'Số $7_{10} = 4 + 2 + 1 = 111_2$ (còn $1000_2 = 8$).' },
        { ch: 'python', tp: 'Lập trình Python', q: 'Xét đoạn mã Python: `a = [2, 4, 6]; s = 0` và vòng lặp `for x in a: s += x`.', s: [['Kiểu dữ liệu của biến `a` là danh sách (`list`).', true], ['Sau khi chạy xong vòng lặp, giá trị của biến `s` bằng `12`.', true], ['Có thể thêm phần tử `8` vào cuối danh sách bằng `a.append(8)`.', true], ['Trong Python, chỉ số phần tử đầu tiên của `a` được đánh số là `1` nên `a[0]` báo lỗi.', false]], e: 'Python đánh chỉ số danh sách từ `0`, tức `a[0] == 2`.' },
        { ch: 'python', tp: 'Hàm & Câu lệnh điều kiện Python', q: 'Xét hàm Python `def tong(x, y): return x + y` và biểu thức rẽ nhánh `if`:', s: [['Lời gọi `tong(3, 5)` trả về kết quả số nguyên `8`.', true], ['Thụt lề (indentation, thường 4 dấu cách) là quy tắc cú pháp bắt buộc để xác định khối lệnh trong Python.', true], ['Phép chia lấy phần dư trong Python dùng toán tử `%` (ví dụ `7 % 3 == 1`).', true], ['Hàm `len("ABC")` trả về giá trị bằng `0`.', false]], e: 'Chuỗi `"ABC"` có 3 kí tự nên `len("ABC") == 3`.' },
        { ch: 'antoan', tp: 'An toàn & Bảo mật thông tin số', q: 'Xét các nguyên tắc bảo vệ an toàn thông tin cá nhân trên không gian mạng:', s: [['Sử dụng mật khẩu mạnh kết hợp xác thực 2 yếu tố (2FA) cho email và tài khoản ngân hàng.', true], ['Thường xuyên cập nhật hệ điều hành và trình duyệt để vá lỗ hổng bảo mật.', true], ['Cẩn trọng với đường link lạ, tệp đính kèm không rõ nguồn gốc để tránh mã độc và lừa đảo.', true], ['Nên đăng ảnh chụp rõ hai mặt thẻ Căn cước công dân và mã OTP lên mạng xã hội công khai.', false]], e: 'Tuyệt đối không công khai giấy tờ tùy thân, thông tin ngân hàng và mã OTP.' },
        { ch: 'antoan', tp: 'Ứng xử văn minh trên mạng', q: 'Xét trách nhiệm pháp lí và đạo đức của công dân trong môi trường số:', s: [['Tôn trọng quyền riêng tư, không phát tán hình ảnh, tin đồn sai sự thật xúc phạm danh dự người khác.', true], ['Tuân thủ Luật An ninh mạng và kiểm chứng nguồn tin trước khi chia sẻ.', true], ['Ghi rõ nguồn trích dẫn khi sử dụng tư liệu học thuật tìm được trên Internet.', true], ['Vì mạng xã hội là môi trường ảo nên mọi hành vi lừa đảo trên mạng đều hoàn toàn miễn trách nhiệm hình sự.', false]], e: 'Pháp luật xử lí nghiêm các hành vi lừa đảo, phát tán thông tin sai sự thật trên không gian mạng.' }
      ],
      short: [
        { ch: 'ai', tp: 'AI & Học máy', q: 'Cụm từ viết tắt tiếng Anh gồm 2 chữ cái của ngành học máy "Machine Learning" là gì?', a: 'ML', acc: ['ML', 'ml'], e: 'ML = Machine Learning (học máy).' },
        { ch: 'ai', tp: 'Xử lí ngôn ngữ AI', q: 'Chữ viết tắt tiếng Anh gồm 3 chữ cái của lĩnh vực "Xử lí ngôn ngữ tự nhiên" (Natural Language Processing) trong AI là gì?', a: 'NLP', acc: ['NLP', 'nlp'], e: 'NLP = Natural Language Processing.' },
        { ch: 'mang', tp: 'Mạng máy tính', q: 'Hệ thống phân giải tên miền thành địa chỉ IP trên Internet viết tắt gồm 3 chữ cái là gì?', a: 'DNS', acc: ['DNS', 'dns'], e: 'DNS = Domain Name System.' },
        { ch: 'mang', tp: 'Địa chỉ IPv4', q: 'Một địa chỉ IPv4 chuẩn gồm bao nhiêu bit nhị phân?', a: '32', acc: ['32', '32 bit'], e: 'Địa chỉ IPv4 gồm 32 bit chia làm 4 octet 8-bit.' },
        { ch: 'html', tp: 'HTML cơ bản', q: 'Viết tên thẻ HTML (chỉ gồm 1 chữ cái) dùng để tạo siêu liên kết `<a href="...">` (nhập chữ `a`).', a: 'a', acc: ['a', '<a>'], e: 'Thẻ `<a>` (anchor) tạo liên kết trong HTML.' },
        { ch: 'html', tp: 'HTML Tiêu đề', q: 'Trong HTML5 có mấy cấp thẻ tiêu đề từ `h1` đến `h6`?', a: '6', acc: ['6'], e: 'HTML cung cấp 6 cấp tiêu đề từ `<h1>` đến `<h6>`.' },
        { ch: 'css', tp: 'CSS Box Model', q: 'Cho phần tử có `width: 100px; padding: 10px;` trên mỗi cạnh (trái/phải) với `box-sizing: content-box`. Tổng chiều rộng hiển thị cả vùng đệm (padding) trái phải là bao nhiêu px (nhập số)?', a: '120', acc: ['120', '120px'], e: 'Tổng rộng $= 100 + 10\\text{ (trái)} + 10\\text{ (phải)} = 120\\text{ px}$.' },
        { ch: 'css', tp: 'CSS Selector', q: 'Trong CSS, để chọn phần tử có `id="main"` ta viết kí tự đặc biệt nào ngay trước chữ `main`?', a: '#', acc: ['#'], e: 'Dấu thăng `#` là bộ chọn theo thuộc tính `id` (`#main`).' },
        { ch: 'sql', tp: 'Ngôn ngữ SQL', q: 'Viết từ khóa SQL chuẩn gồm 6 chữ cái đứng đầu mọi câu truy vấn đọc dữ liệu bảng (ví dụ: `... * FROM HOCSINH`).', a: 'SELECT', acc: ['SELECT', 'select'], e: '`SELECT` chỉ định các cột cần lấy trong truy vấn SQL.' },
        { ch: 'sql', tp: 'Sắp xếp SQL', q: 'Trong câu lệnh SQL `ORDER BY Diem DESC`, từ khóa `DESC` sắp xếp dữ liệu theo chiều tăng dần hay giảm dần (nhập "giảm dần")?', a: 'giảm dần', acc: ['giảm dần', 'giam dan'], e: '`DESC` (Descending) sắp xếp giảm dần; `ASC` sắp xếp tăng dần.' },
        { ch: 'antoan', tp: 'Bảo mật web', q: 'Chữ cái viết tắt ở cuối giao thức `HTTPS` đại diện cho từ tiếng Anh "Secure" mang nghĩa bảo mật; giao thức web có mã hóa gồm mấy chữ cái (nhập `HTTPS`)?', a: 'HTTPS', acc: ['HTTPS', 'https'], e: 'HTTPS = Hypertext Transfer Protocol Secure.' },
        { ch: 'antoan', tp: 'Xác thực 2 yếu tố', q: 'Cụm từ viết tắt thông dụng gồm 3 kí tự của "Xác thực hai yếu tố" (Two-Factor Authentication) là gì?', a: '2FA', acc: ['2FA', '2fa'], e: '2FA kết hợp 2 lớp xác minh giúp bảo vệ tài khoản trực tuyến.' }
      ]
    },

    dgnl: {
      mcq: [
        { ch: 'logic_data', tp: 'Tư duy Logic', q: 'Trong lớp 40 học sinh, 25 bạn thích Toán, 20 bạn thích Anh và 10 bạn thích cả hai môn. Có bao nhiêu bạn KHÔNG thích cả hai môn này?', o: ['5', '10', '15', '0'], a: 0, e: 'Thích ít nhất 1 môn $=25+20-10=35 \\Rightarrow$ không thích cả hai $=40-35=5$.' },
        { ch: 'logic_data', tp: 'Tư duy Logic', q: 'Cho dãy số quy luật: $2, 6, 12, 20, 30, ?$. Số tiếp theo điền vào dấu hỏi chấm là', o: ['42', '38', '40', '44'], a: 0, e: 'Quy luật $a_n=n(n+1) \\Rightarrow 6\\cdot 7=42$.' },
        { ch: 'logic_data', tp: 'Tư duy Logic', q: 'Nếu "Mọi học sinh chăm chỉ đều tiến bộ" đúng, kết luận logic nào chắc chắn đúng?', o: ['Nếu một học sinh không tiến bộ thì bạn đó không chăm chỉ', 'Nếu tiến bộ thì chắc chắn chăm chỉ', 'Không ai tiến bộ', 'Người không chăm không tiến bộ'], a: 0, e: 'Luật phản đảo $(P\\Rightarrow Q)\\Leftrightarrow(\\neg Q\\Rightarrow\\neg P)$.' },
        { ch: 'logic_data', tp: 'Phân tích số liệu', q: 'Một cửa hàng giảm giá 20% cho máy tính bảng niêm yết 5.000.000 đồng. Giá sau giảm là', o: ['4.000.000 đồng', '4.200.000 đồng', '3.800.000 đồng', '4.500.000 đồng'], a: 0, e: '$5.000.000\\times 0,8=4.000.000$ đồng.' },
        { ch: 'logic_data', tp: 'Tư duy Logic', q: 'Năm bạn A, B, C, D, E xếp hàng dọc. A đứng ngay trước B; C đứng sau D; E đầu hàng; D đứng ngay sau B. Ai đứng cuối hàng?', o: ['C', 'D', 'B', 'A'], a: 0, e: 'Thứ tự duy nhất: E → A → B → D → C.' },
        { ch: 'quant', tp: 'Tư duy Định lượng', q: 'Hai vòi nước: vòi 1 chảy đầy bể trong 6 giờ, vòi 2 đầy bể trong 3 giờ. Mở cả hai vòi cùng lúc thì sau bao lâu đầy bể?', o: ['2 giờ', '4,5 giờ', '3 giờ', '1,5 giờ'], a: 0, e: '1 giờ hai vòi chảy $\\frac{1}{6}+\\frac{1}{3}=\\frac{1}{2}$ bể → cần 2 giờ.' },
        { ch: 'quant', tp: 'Tư duy Định lượng', q: 'Ô tô đi nửa quãng đường đầu với vận tốc $40\\text{ km/h}$ và nửa quãng đường sau với $60\\text{ km/h}$. Vận tốc trung bình cả quãng đường là', o: ['$48\\text{ km/h}$', '$50\\text{ km/h}$', '$52\\text{ km/h}$', '$45\\text{ km/h}$'], a: 0, e: '$v_{\\text{tb}}=\\frac{2\\cdot 40\\cdot 60}{40+60}=48\\text{ km/h}$.' },
        { ch: 'quant', tp: 'Tư duy Toán học TSA', q: 'Giá trị của biểu thức rút gọn $S = 1 + 2 + 4 + 8 + \\dots + 128$ bằng', o: ['255', '256', '254', '192'], a: 0, e: 'Tổng cấp số nhân $2^0+2^1+\\dots+2^7 = 2^8-1 = 255$.' },
        { ch: 'lang', tp: 'Tư duy Ngôn ngữ', q: 'Từ nào khác loại về từ loại so với ba từ còn lại?', o: ['Kiên cường', 'Bàn học', 'Thư viện', 'Bút chì'], a: 0, e: '"Kiên cường" là tính từ; ba từ còn lại là danh từ.' },
        { ch: 'lang', tp: 'Tư duy Ngôn ngữ', q: 'Chọn từ viết ĐÚNG chính tả tiếng Việt trong các phương án sau:', o: ['Dành dụm', 'Sát nhập', 'Chỉnh chu', 'Chau chuốt'], a: 0, e: '"Dành dụm" viết đúng chính tả (các từ đúng kia là sáp nhập, chỉn chu, trau chuốt).' },
        { ch: 'lang', tp: 'Tư duy Ngôn ngữ', q: 'Trong câu "Nhờ tinh thần đoàn kết, đội tuyển đã giành huy chương vàng", cụm "Nhờ tinh thần đoàn kết" là', o: ['Trạng ngữ chỉ nguyên nhân', 'Chủ ngữ', 'Vị ngữ', 'Bổ ngữ trực tiếp'], a: 0, e: 'Mở đầu bằng "Nhờ..." nêu nguyên nhân tích cực → trạng ngữ nguyên nhân.' },
        { ch: 'science', tp: 'Tư duy Khoa học', q: 'Trong hệ Mặt Trời, hành tinh nào nằm gần Mặt Trời nhất?', o: ['Sao Thủy (Mercury)', 'Sao Kim (Venus)', 'Trái Đất (Earth)', 'Sao Hỏa (Mars)'], a: 0, e: 'Thứ tự từ Mặt Trời: Sao Thủy → Sao Kim → Trái Đất → Sao Hỏa...' },
        { ch: 'science', tp: 'Tư duy Khoa học', q: 'Hiện tượng băng tan ở hai cực Trái Đất làm mực nước biển dâng liên quan trực tiếp đến', o: ['Hiệu ứng nhà kính tăng mạnh do phát thải khí $\\text{CO}_2, \\text{CH}_4$', 'Giảm lượng oxy nước biển', 'Nhật thực hằng năm', 'Ma sát mảng lục địa'], a: 0, e: 'Khí nhà kính làm Trái Đất nóng lên gây băng tan và dãn nở nhiệt nước biển.' },
        { ch: 'science_read', tp: 'Đọc hiểu Khoa học TSA', q: 'Trong thí nghiệm kiểm chứng giả thuyết khoa học, nhóm "đối chứng" (control group) được thiết lập để làm gì?', o: ['Làm chuẩn so sánh giữ các điều kiện giống nhóm thực nghiệm ngoại trừ yếu tố cần kiểm tra', 'Thay đổi ngẫu nhiên toàn bộ biến số cùng lúc', 'Bỏ qua việc ghi chép số liệu', 'Đảm bảo chắc chắn thí nghiệm bị hỏng'], a: 0, e: 'Nhóm đối chứng giúp cô lập tác động thực sự của biến độc lập đang khảo sát.' }
      ],
      tf: [
        { ch: 'logic_data', tp: 'ĐGNL — Phân tích số liệu & Suy luận', q: 'Khảo sát 200 học sinh lớp 12: 120 bạn chọn Lí, 90 bạn chọn Hóa và 40 bạn chọn cả hai môn.', s: [['Số học sinh chọn ít nhất một trong hai môn là 170 bạn.', true], ['Số học sinh chỉ chọn Vật lí không chọn Hóa là 80 bạn.', true], ['Số học sinh không chọn cả hai môn là 30 bạn.', true], ['Tỉ lệ chọn cả hai môn chiếm 40% tổng số học sinh.', false]], e: '$|L\\cup H|=120+90-40=170$; chỉ Lí $=80$; không chọn $=30$; $40/200=20\\%$.' },
        { ch: 'logic_data', tp: 'ĐGNL — Tư duy Logic & Bảng số liệu', q: 'Một kho hàng xuất 40 tấn gạo tháng 1, 50 tấn tháng 2 và 60 tấn tháng 3.', s: [['Tổng sản lượng gạo xuất trong quý I (3 tháng) là 150 tấn.', true], ['Sản lượng xuất trung bình mỗi tháng trong quý I bằng 50 tấn/tháng.', true], ['Sản lượng tháng 3 tăng 50% so với tháng 1.', true], ['Tháng 2 có sản lượng xuất cao nhất trong 3 tháng.', false]], e: 'Tháng 3 đạt 60 tấn (cao nhất); $(60-40)/40 = 50\\%$.' },
        { ch: 'science', tp: 'ĐGNL — Tư duy Khoa học Tổng hợp', q: 'Trong thí nghiệm quang hợp ở thực vật xanh dưới ánh sáng mặt trời:', s: [['Thực vật hấp thụ $\\text{CO}_2$ và nước tổng hợp glucose, giải phóng $\\text{O}_2$.', true], ['Diệp lục đóng vai trò hấp thụ năng lượng ánh sáng.', true], ['Cường độ quang hợp hoàn toàn không phụ thuộc ánh sáng và $\\text{CO}_2$.', false], ['Quang hợp góp phần giảm hiệu ứng nhà kính.', true]], e: 'Quang hợp phụ thuộc chặt chẽ cường độ sáng, nồng độ $\\text{CO}_2$, nhiệt độ và nước.' },
        { ch: 'science_read', tp: 'TSA — Đọc hiểu Khoa học Công nghệ', q: 'Đọc đoạn thông tin: "Pin thể rắn (Solid-state battery) thay thế chất điện li lỏng dễ cháy bằng vật liệu điện li rắn, giúp tăng mật độ năng lượng thêm khoảng 30–50% và rút ngắn thời gian sạc xe điện xuống dưới 15 phút."', s: [['Pin thể rắn sử dụng chất điện li ở trạng thái rắn thay vì lỏng.', true], ['Công nghệ mới cải thiện độ an toàn chống cháy nổ và tăng mật độ năng lượng.', true], ['Pin thể rắn khiến thời gian sạc xe điện kéo dài thêm nhiều giờ so với pin cũ.', false], ['Đoạn thông tin nêu ưu điểm nổi bật của pin thể rắn cho ngành xe điện.', true]], e: 'Pin thể rắn giúp sạc nhanh hơn (dưới 15 phút), mật độ năng lượng cao hơn và an toàn hơn.' },
        { ch: 'lang', tp: 'HSA — Tư duy Định tính Ngôn ngữ', q: 'Đọc đoạn trích: "Đọc sách sâu là cuộc đối thoại thầm lặng nhưng mãnh liệt giữa người đọc với những trí tuệ lớn qua nhiều thế kỉ. Kiên nhẫn nghiền ngẫm từng trang sách giúp bồi đắp vốn từ và năng lực phản biện bền bỉ."', s: [['Tác giả ví đọc sách sâu như một cuộc đối thoại trí tuệ vượt thời gian.', true], ['Thói quen đọc sâu giúp mở rộng vốn từ và rèn luyện tư duy phản biện.', true], ['Đoạn văn khẳng định đọc lướt qua loa 5 giây tốt hơn việc nghiền ngẫm.', false], ['Phương thức biểu đạt chính kết hợp nghị luận và biểu cảm.', true]], e: 'Đoạn trích đề cao giá trị của việc kiên nhẫn đọc sâu và đối thoại tư tưởng với sách.' }
      ],
      short: [
        { ch: 'logic_data', tp: 'Dãy số Logic', q: 'Tìm số tiếp theo của dãy số quy luật: $3, 6, 11, 18, 27, ?$', a: '38', acc: ['38'], e: 'Hiệu liên tiếp tăng đều $3, 5, 7, 9, 11 \\Rightarrow 27 + 11 = 38$.' },
        { ch: 'logic_data', tp: 'Suy luận tập hợp', q: 'Có 50 thí sinh dự thi, 35 người đạt phần Toán và 30 người đạt phần Ngôn ngữ (mọi thí sinh đều đạt ít nhất 1 phần). Có bao nhiêu thí sinh đạt CẢ HAI phần?', a: '15', acc: ['15'], e: '$35 + 30 - 50 = 15$ thí sinh.' },
        { ch: 'quant', tp: 'Tư duy Định lượng', q: 'Một hình lập phương có diện tích toàn phần bằng $150\\text{ cm}^2$. Thể tích hình lập phương này bằng bao nhiêu $\\text{cm}^3$?', a: '125', acc: ['125'], e: '$6a^2=150 \\Rightarrow a=5 \\Rightarrow V=a^3=125\\text{ cm}^3$.' },
        { ch: 'science_read', tp: 'Khoa học ứng dụng', q: 'Một nhà máy điện mặt trời phát công suất trung bình $5\\text{ MW}$ liên tục trong $4$ giờ nắng đỉnh. Tổng điện năng phát ra bằng bao nhiêu $\\text{MWh}$?', a: '20', acc: ['20'], e: 'Điện năng $= P \\cdot t = 5 \\cdot 4 = 20\\text{ MWh}$.' }
      ]
    }
  };

  // --------------------------------------------------------------------------
  // 220 EXAM BLUEPRINTS COVERING ALL 11 SUBJECTS (STRICT CHAPTER METADATA)
  // --------------------------------------------------------------------------
  const PROVINCES = [
    'Sở GD&ĐT Hà Nội', 'Sở GD&ĐT TP.HCM', 'Sở GD&ĐT Hải Phòng', 'Sở GD&ĐT Đà Nẵng',
    'Sở GD&ĐT Nghệ An', 'Sở GD&ĐT Thanh Hóa', 'Sở GD&ĐT Nam Định', 'Sở GD&ĐT Bắc Ninh',
    'Sở GD&ĐT Cần Thơ', 'Sở GD&ĐT Quảng Ninh', 'Sở GD&ĐT Thừa Thiên Huế', 'Sở GD&ĐT Bình Dương',
    'Sở GD&ĐT Đồng Nai', 'Sở GD&ĐT Thái Bình', 'Sở GD&ĐT Vĩnh Phúc', 'Sở GD&ĐT Hà Tĩnh',
    'Sở GD&ĐT Ninh Bình', 'Sở GD&ĐT Khánh Hòa', 'Sở GD&ĐT Gia Lai', 'Sở GD&ĐT Đắk Lắk',
    'THPT Chuyên Khoa học Tự nhiên', 'THPT Chuyên Phan Bội Châu', 'THPT Chuyên Lam Sơn', 'THPT Chuyên Lê Hồng Phong'
  ];

  const SUBJECT_BLUEPRINTS = [
    {
      subject: 'math', label: 'Toán 12', duration: 90, count: 30,
      themes: [
        { title: 'Khảo sát hàm số & Ứng dụng đạo hàm', ch: ['hamso'], mock: false },
        { title: 'Hàm số Mũ – Logarit chuyên sâu', ch: ['mulog'], mock: false },
        { title: 'Nguyên hàm – Tích phân & Ứng dụng', ch: ['tichphan'], mock: false },
        { title: 'Hình học tọa độ Oxyz chuẩn 2018', ch: ['oxyz'], mock: false },
        { title: 'Xác suất có điều kiện & Công thức Bayes', ch: ['xacsuat'], mock: false },
        { title: 'Thống kê mẫu số liệu ghép nhóm', ch: ['thongke'], mock: false },
        { title: 'Cấp số cộng – Cấp số nhân & Khối đa diện', ch: ['capso_hkg'], mock: false },
        'Tổng ôn Mức độ 8+ (3 Phần chuẩn Bộ)',
        'Chinh phục Vận dụng cao 9+ Phần II & III', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 5',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 6', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 7',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 8', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 9',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 10', 'Khảo sát chất lượng Học kỳ I (2025–2026)',
        'Khảo sát chất lượng Học kỳ II (2025–2026)', 'Đề minh họa chuẩn cấu trúc Bộ GD&ĐT — Bộ A',
        'Đề minh họa chuẩn cấu trúc Bộ GD&ĐT — Bộ B', 'Đề minh họa chuẩn cấu trúc Bộ GD&ĐT — Bộ C',
        'Luyện tốc độ 90 phút — Bứt phá Đúng/Sai', 'Luyện tốc độ 90 phút — Bứt phá Trả lời ngắn',
        'Tổng duyệt trước kỳ thi THPT — Đề A1', 'Tổng duyệt trước kỳ thi THPT — Đề A2',
        'Tổng duyệt trước kỳ thi THPT — Đề B1', 'Tổng duyệt trước kỳ thi THPT — Đề VIP 9+'
      ]
    },
    {
      subject: 'physics', label: 'Vật lí 12', duration: 50, count: 24,
      themes: [
        { title: 'Vật lí nhiệt & Nguyên lí I Nhiệt động lực học', ch: ['ch1_nhiet'], mock: false },
        { title: 'Khí lí tưởng — Định luật Boyle & Charles', ch: ['ch2_khi'], mock: false },
        { title: 'Từ trường, Lực từ & Cảm ứng điện từ', ch: ['ch3_tu'], mock: false },
        { title: 'Dòng điện xoay chiều & Máy biến áp', ch: ['ch3_ac'], mock: false },
        { title: 'Vật lí hạt nhân & Phản ứng phóng xạ', ch: ['ch4_hatnhan'], mock: false },
        { title: 'Dao động điều hòa & Sóng cơ tổng ôn', ch: ['ch0_song'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 2',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 3', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 4',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 5', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 6',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 7', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 8',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 9', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 10',
        'Khảo sát chất lượng Học kỳ I', 'Khảo sát chất lượng Học kỳ II',
        'Chuẩn cấu trúc Minh họa Bộ GD&ĐT — Đề 1', 'Chuẩn cấu trúc Minh họa Bộ GD&ĐT — Đề 2',
        'Luyện chuyên sâu Phần II Đúng/Sai thí nghiệm', 'Luyện chuyên sâu Phần III tính toán nhanh',
        'Tổng duyệt THPT Quốc gia — Bộ A', 'Tổng duyệt THPT Quốc gia — Bộ B (9+)'
      ]
    },
    {
      subject: 'chemistry', label: 'Hóa học 12', duration: 50, count: 24,
      themes: [
        { title: 'Chuyên đề Ester – Lipid & Xà phòng hóa', ch: ['ester'], mock: false },
        { title: 'Chuyên đề Carbohydrate (Glucose – Tinh bột)', ch: ['carbo'], mock: false },
        { title: 'Amine – Amino acid – Peptide – Protein', ch: ['amine'], mock: false },
        { title: 'Chuyên đề Polymer & Vật liệu mới', ch: ['polymer'], mock: false },
        { title: 'Pin điện hóa Galvani & Thế điện cực chuẩn', ch: ['pin'], mock: false },
        { title: 'Điện phân dung dịch & Định luật Faraday', ch: ['dienphan'], mock: false },
        { title: 'Đại cương Kim loại & Ăn mòn điện hóa', ch: ['kimloai'], mock: false },
        { title: 'Kim loại nhóm IA – IIA & Nước cứng', ch: ['ia_iia'], mock: false },
        { title: 'Kim loại chuyển tiếp & Phức chất', ch: ['phucchat'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 5',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 6', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 7',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 8', 'Khảo sát chất lượng Học kỳ I',
        'Khảo sát chất lượng Học kỳ II', 'Đề minh họa chuẩn Bộ GD&ĐT — Bộ 1',
        'Đề minh họa chuẩn Bộ GD&ĐT — Bộ 2', 'Thực hành thí nghiệm Đúng/Sai chuẩn 2018',
        'Tổng duyệt THPT Quốc gia — Đề Vàng', 'Tổng duyệt THPT Quốc gia — Đề Kim Cương 9+'
      ]
    },
    {
      subject: 'biology', label: 'Sinh học 12', duration: 50, count: 20,
      themes: [
        { title: 'Di truyền phân tử (DNA – Phiên mã – Dịch mã)', ch: ['dtpt'], mock: false },
        { title: 'Đột biến Gene & Đột biến Nhiễm sắc thể', ch: ['dotbien'], mock: false },
        { title: 'Quy luật phân li & Phân li độc lập Mendel', ch: ['mendel'], mock: false },
        { title: 'Liên kết gene, Hoán vị & Di truyền giới tính', ch: ['lienket'], mock: false },
        { title: 'Di truyền quần thể & Định luật Hardy-Weinberg', ch: ['quanthe'], mock: false },
        { title: 'Bằng chứng & Học thuyết Tiến hóa hiện đại', ch: ['tienhoa'], mock: false },
        { title: 'Sinh thái học Cá thể – Quần thể – Quần xã', ch: ['sinhthai'], mock: false },
        { title: 'Hệ sinh thái & Dòng năng lượng', ch: ['hesinhthai'], mock: false },
        { title: 'Di truyền học người & Phả hệ', ch: ['nguoi'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 5',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 6', 'Khảo sát chất lượng Học kỳ I',
        'Khảo sát chất lượng Học kỳ II', 'Đề minh họa chuẩn Bộ GD&ĐT — Bộ 1',
        'Tổng duyệt THPT Quốc gia — Đề A', 'Tổng duyệt THPT Quốc gia — Đề B (9+)'
      ]
    },
    {
      subject: 'english', label: 'Tiếng Anh 12', duration: 50, count: 22,
      themes: [
        { title: 'Grammar Mastery — Tenses, Passive & Conditionals', ch: ['grammar_tpc'], mock: false },
        { title: 'Relative Clauses, Inversion & Comparisons', ch: ['grammar_ric'], mock: false },
        { title: 'Vocabulary, Collocations & Phrasal Verbs', ch: ['vocab'], mock: false },
        { title: 'Reading Comprehension — AI & Technology', ch: ['read_tech'], mock: false },
        { title: 'Reading Comprehension — Green Living & Environment', ch: ['read_env'], mock: false },
        { title: 'Advertisement & Notice Form 2025–2026', ch: ['notice_ad'], mock: false },
        'Global Success 12 — Mid-Term Practice Test 1', 'Global Success 12 — Final-Term Practice Test 2',
        'Mock Exam THPT 2026 — Test 01', 'Mock Exam THPT 2026 — Test 02',
        'Mock Exam THPT 2026 — Test 03', 'Mock Exam THPT 2026 — Test 04',
        'Mock Exam THPT 2026 — Test 05', 'Mock Exam THPT 2026 — Test 06',
        'Mock Exam THPT 2026 — Test 07', 'Mock Exam THPT 2026 — Test 08',
        'Mock Exam THPT 2026 — Test 09', 'Mock Exam THPT 2026 — Test 10',
        'Ministry Sample Format 2026 — Set A', 'Ministry Sample Format 2026 — Set B',
        'Target 9+ Reading & Word Form Sprint', 'Final Countdown Mock Exam — VIP 2026'
      ]
    },
    {
      subject: 'literature', label: 'Ngữ văn 12', duration: 50, count: 16,
      themes: [
        { title: 'Đọc hiểu Thơ hiện đại & Biện pháp tu từ', ch: ['tho'], mock: false },
        { title: 'Đọc hiểu Truyện ngắn & Điểm nhìn trần thuật', ch: ['truyen'], mock: false },
        { title: 'Đọc hiểu Văn bản Nghị luận xã hội', ch: ['nghiluan'], mock: false },
        { title: 'Đọc hiểu Ký, Phóng sự & Hồi ký', ch: ['ky'], mock: false },
        { title: 'Đọc hiểu Kịch, Bi kịch & Xung đột kịch', ch: ['kich'], mock: false },
        { title: 'Đọc hiểu Văn bản Thông tin tổng hợp', ch: ['thongtin'], mock: false },
        { title: 'Thực hành Tiếng Việt — Liên kết & Sửa lỗi câu', ch: ['tiengviet'], mock: false },
        { title: 'Tác giả – Tác phẩm trọng tâm GDPT 2018', ch: ['tacgia'], mock: false },
        'Tổng ôn Đọc hiểu THPT 2026 — Đề số 1', 'Tổng ôn Đọc hiểu THPT 2026 — Đề số 2',
        'Tổng ôn Đọc hiểu THPT 2026 — Đề số 3', 'Tổng ôn Đọc hiểu THPT 2026 — Đề số 4',
        'Khảo sát chất lượng Ngữ văn Học kỳ I', 'Khảo sát chất lượng Ngữ văn Học kỳ II',
        'Luyện đề nhanh Đọc hiểu chuẩn 2026 — Bộ A', 'Luyện đề nhanh Đọc hiểu chuẩn 2026 — Bộ B'
      ]
    },
    {
      subject: 'history', label: 'Lịch sử 12', duration: 50, count: 18,
      themes: [
        { title: 'Trật tự thế giới trong & sau Chiến tranh lạnh', ch: ['trattu'], mock: false },
        { title: 'ASEAN & Cộng đồng ASEAN (1967 – nay)', ch: ['asean'], mock: false },
        { title: 'Cách mạng tháng Tám năm 1945', ch: ['cmt8'], mock: false },
        { title: 'Kháng chiến chống thực dân Pháp (1945–1954)', ch: ['chongphap'], mock: false },
        { title: 'Kháng chiến chống Mỹ cứu nước (1954–1975)', ch: ['chongmy'], mock: false },
        { title: 'Công cuộc Đổi mới đất nước từ năm 1986', ch: ['doimoi'], mock: false },
        { title: 'Hoạt động đối ngoại Việt Nam hiện đại', ch: ['doingoai'], mock: false },
        { title: 'Chủ tịch Hồ Chí Minh & Di sản dân tộc', ch: ['hcm'], mock: false },
        { title: 'Biển Đông & Chủ quyền Hoàng Sa – Trường Sa', ch: ['biendong'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 5',
        'Khảo sát chất lượng Học kỳ I', 'Khảo sát chất lượng Học kỳ II',
        'Đề minh họa chuẩn Bộ GD&ĐT 2026', 'Tổng duyệt Lịch sử THPT — Chinh phục 9+'
      ]
    },
    {
      subject: 'geography', label: 'Địa lí 12', duration: 50, count: 18,
      themes: [
        { title: 'Vị trí địa lí & Thiên nhiên nhiệt đới ẩm gió mùa', ch: ['vitri_tn'], mock: false },
        { title: 'Thiên nhiên phân hóa đa dạng & Môi trường', ch: ['phanhoa'], mock: false },
        { title: 'Địa lí Dân cư, Lao động & Đô thị hóa', ch: ['dancu'], mock: false },
        { title: 'Địa lí Nông – Lâm – Thủy sản Việt Nam', ch: ['nonglamngu'], mock: false },
        { title: 'Địa lí Công nghiệp & Năng lượng trọng điểm', ch: ['congnghiep'], mock: false },
        { title: 'Giao thông vận tải, Thương mại & Du lịch', ch: ['dichvu'], mock: false },
        { title: 'Vùng kinh tế phía Bắc (ĐBSH & TDMNBB)', ch: ['vung_bac'], mock: false },
        { title: 'Vùng Duyên hải miền Trung & Tây Nguyên', ch: ['vung_trung'], mock: false },
        { title: 'Đông Nam Bộ & Đồng bằng sông Cửu Long', ch: ['vung_nam'], mock: false },
        { title: 'Biển đảo Việt Nam & Thực hành tính số liệu', ch: ['biendao'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 5',
        'Khảo sát chất lượng Học kỳ I', 'Khảo sát chất lượng Học kỳ II', 'Tổng duyệt Địa lí THPT — Đề chuẩn 9+'
      ]
    },
    {
      subject: 'ktpl', label: 'GDKT & PL 12', duration: 50, count: 16,
      themes: [
        { title: 'Tăng trưởng & Phát triển kinh tế (GDP/HDI)', ch: ['tangtruong'], mock: false },
        { title: 'Hội nhập kinh tế quốc tế (CPTPP, EVFTA)', ch: ['hoinhap'], mock: false },
        { title: 'Bảo hiểm & Hệ thống An sinh xã hội', ch: ['baohiem'], mock: false },
        { title: 'Lập kế hoạch kinh doanh & Quản trị rủi ro', ch: ['kehoach'], mock: false },
        { title: 'Trách nhiệm xã hội của doanh nghiệp (CSR)', ch: ['csr'], mock: false },
        { title: 'Quản lí thu chi trong gia đình hiện đại', ch: ['thuchi'], mock: false },
        { title: 'Quyền & Nghĩa vụ công dân về kinh doanh, thuế', ch: ['quyen_kd'], mock: false },
        { title: 'Quyền sở hữu trí tuệ & Bảo vệ người tiêu dùng', ch: ['shtt'], mock: false },
        { title: 'Một số vấn đề cơ bản của Pháp luật quốc tế', ch: ['plqt'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 2', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 3',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 4', 'Khảo sát chất lượng Học kỳ I',
        'Khảo sát chất lượng Học kỳ II', 'Tổng duyệt GDKT&PL 2026 — Đạt 9+ dễ dàng'
      ]
    },
    {
      subject: 'informatics', label: 'Tin học 12', duration: 50, count: 14,
      themes: [
        { title: 'Trí tuệ nhân tạo (AI) & Ứng dụng đời sống', ch: ['ai'], mock: false },
        { title: 'Mạng máy tính, Router, Switch & TCP/IP', ch: ['mang'], mock: false },
        { title: 'Tạo trang web bằng HTML5 chuẩn W3C', ch: ['html'], mock: false },
        { title: 'Định dạng CSS, Bộ chọn & Box Model', ch: ['css'], mock: false },
        { title: 'Cơ sở dữ liệu quan hệ & Truy vấn SQL', ch: ['sql'], mock: false },
        { title: 'Thuật toán, Tìm kiếm & Hệ nhị phân', ch: ['thuattoan'], mock: false },
        { title: 'Lập trình Python & Biểu thức vòng lặp', ch: ['python'], mock: false },
        { title: 'An toàn thông tin & Đạo đức số', ch: ['antoan'], mock: false },
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 1', 'Thi thử Tốt nghiệp THPT 2026 — Đề số 2',
        'Thi thử Tốt nghiệp THPT 2026 — Đề số 3', 'Khảo sát chất lượng Học kỳ I',
        'Khảo sát chất lượng Học kỳ II', 'Tổng duyệt Tin học THPT 2026 — Chuẩn Bộ'
      ]
    },
    {
      subject: 'dgnl', label: 'ĐGNL & ĐGTD', duration: 60, count: 18,
      themes: [
        { title: 'HSA ĐHQG Hà Nội — Tư duy Định lượng (Đề 1)', ch: ['quant'], mock: true },
        { title: 'HSA ĐHQG Hà Nội — Tư duy Định lượng (Đề 2)', ch: ['quant'], mock: true },
        { title: 'HSA ĐHQG Hà Nội — Tư duy Định tính & Ngôn ngữ (Đề 1)', ch: ['lang'], mock: true },
        { title: 'HSA ĐHQG Hà Nội — Tư duy Định tính & Ngôn ngữ (Đề 2)', ch: ['lang'], mock: true },
        { title: 'HSA ĐHQG Hà Nội — Khoa học Tự nhiên & Xã hội (Đề 1)', ch: ['science'], mock: true },
        'HSA ĐHQG Hà Nội — Tổng hợp 3 phần chuẩn 2026 (Đề 1)',
        'HSA ĐHQG Hà Nội — Tổng hợp 3 phần chuẩn 2026 (Đề 2)',
        { title: 'V-ACT ĐHQG TP.HCM — Logic & Phân tích số liệu (Đề 1)', ch: ['logic_data'], mock: true },
        { title: 'V-ACT ĐHQG TP.HCM — Logic & Phân tích số liệu (Đề 2)', ch: ['logic_data'], mock: true },
        { title: 'V-ACT ĐHQG TP.HCM — Sử dụng Ngôn ngữ Việt – Anh', ch: ['lang_en'], mock: true },
        { title: 'V-ACT ĐHQG TP.HCM — Giải quyết vấn đề KHTN – KHXH', ch: ['science'], mock: true },
        'V-ACT ĐHQG TP.HCM — Thi thử Tổng hợp chuẩn 2026 (Đề 1)',
        'V-ACT ĐHQG TP.HCM — Thi thử Tổng hợp chuẩn 2026 (Đề 2)',
        { title: 'TSA ĐH Bách Khoa — Tư duy Toán học (Đề 1)', ch: ['quant'], mock: true },
        { title: 'TSA ĐH Bách Khoa — Tư duy Toán học (Đề 2)', ch: ['quant'], mock: true },
        { title: 'TSA ĐH Bách Khoa — Đọc hiểu & Tư duy Khoa học', ch: ['science_read'], mock: true },
        'Đánh giá năng lực ĐH Sư phạm (SPT) — Tổng hợp 2026',
        'Đánh giá tuyển sinh Bộ Công an — Tổng hợp 2026'
      ]
    }
  ];

  const CATALOG_META = [];
  const META_BY_ID = new Map();

  for (const bp of SUBJECT_BLUEPRINTS) {
    for (let i = 0; i < bp.count; i++) {
      const numStr = String(i + 1).padStart(2, '0');
      const id = `pk9-bank-${bp.subject}-${numStr}`;
      const rawEntry = bp.themes[i] || `Đề luyện thi chuẩn GDPT 2018 số ${i + 1}`;
      const theme = typeof rawEntry === 'string' ? rawEntry : rawEntry.title;
      const focusChapters = typeof rawEntry === 'object' && Array.isArray(rawEntry.ch) ? rawEntry.ch.slice() : null;
      const explicitMock = typeof rawEntry === 'object' && typeof rawEntry.mock === 'boolean' ? rawEntry.mock : null;
      const prov = PROVINCES[(i * 7 + bp.subject.length * 3) % PROVINCES.length];
      const isMock = explicitMock !== null
        ? explicitMock
        : /Thi thử|Mock|Tổng duyệt|Minh họa|HSA|V-ACT|TSA|Khảo sát chất lượng|SPT|Công an/i.test(theme);
      const source = bp.subject === 'dgnl'
        ? 'Ngân hàng Đề Chuẩn ĐGNL / ĐGTD • Học Cùng Phúc K9'
        : (isMock ? `Chuẩn cấu trúc ${prov} • Học Cùng Phúc K9` : 'Chuyên đề Chuẩn GDPT 2018 • Học Cùng Phúc K9');
      const qCount = bp.subject === 'math' ? 22
        : ['physics', 'chemistry', 'biology'].includes(bp.subject) ? 20
        : bp.subject === 'dgnl' ? 20
        : 18;
      const meta = {
        id,
        program: '2k9',
        subject: bp.subject,
        grade: '12',
        year: '2026',
        examType: isMock ? 'thi-thu' : 'chuyen-de',
        focusChapters,
        examPeriod: `Đề #${numStr}`,
        examSession: prov,
        periodLabel: isMock ? `Thi thử chuẩn 2026 • ${prov}` : `Chuyên đề GDPT 2018 • Đề #${numStr}`,
        title: `${bp.label} • ${theme}`,
        source,
        sourceOrg: isMock ? prov : 'Chuẩn GDPT 2018',
        sourceFile: '',
        originUrl: '',
        duration: bp.duration,
        questionCount: qCount,
        published: true,
        isBank: true,
        scoring: { mcq: 0.25, tf: [0, 0.1, 0.25, 0.5, 1], short: 0.5 }
      };
      CATALOG_META.push(meta);
      META_BY_ID.set(id, meta);
    }
  }

  // --------------------------------------------------------------------------
  // DETERMINISTIC ON-DEMAND FULL EXAM BUILDER (<1ms PER EXAM — STRICT ISOLATION)
  // --------------------------------------------------------------------------
  function generateQuestionsForMeta(meta) {
    const rng = createRng(`${meta.id}::v81-gdpt2018`);
    const questions = [];
    const seenTexts = new Set();
    const subj = meta.subject;
    const focusSet = Array.isArray(meta.focusChapters) && meta.focusChapters.length
      ? new Set(meta.focusChapters)
      : null;

    const pushBatch = (arr) => {
      for (const q of arr) {
        const num = questions.length + 1;
        q.number = num;
        q.id = `${meta.id}-q${num}`;
        questions.push(q);
      }
    };

    if (subj === 'math') {
      const mcqPool = filterByChapters(MATH_MCQ_GEN, focusSet);
      const tfPool = filterByChapters(MATH_TF_GEN, focusSet);
      const shPool = filterByChapters(MATH_SHORT_GEN, focusSet);
      pushBatch(pickUniqueFromGenerators(rng, mcqPool, 12, `${meta.id}-p1`, 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, tfPool, 4, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, shPool, 6, `${meta.id}-p3`, questions.length + 1, seenTexts));
      return questions;
    }

    if (subj === 'physics') {
      const pMcqPool = filterByChapters(PHYS_MCQ_GEN, focusSet);
      const cMcqPool = filterByChapters(CURATED_BANKS.physics.mcq, focusSet);
      const tfGenPool = filterByChapters(PHYS_TF_GEN, focusSet);
      const tfCurPool = filterByChapters(CURATED_BANKS.physics.tf, focusSet);
      const shPool = filterByChapters(PHYS_SHORT_GEN, focusSet);

      const cTarget = focusSet ? Math.min(4, cMcqPool.length) : 4;
      const pTarget = 12 - cTarget;
      pushBatch(pickUniqueFromGenerators(rng, pMcqPool, pTarget, `${meta.id}-p1`, 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, cMcqPool, 12 - questions.length, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts));

      const tfCurTake = focusSet ? Math.min(1, tfCurPool.length) : Math.min(1, tfCurPool.length);
      pushBatch(pickUniqueFromGenerators(rng, tfGenPool, 4 - tfCurTake, `${meta.id}-p2`, questions.length + 1, seenTexts));
      if (tfCurPool.length) {
        const haveTf = questions.filter(q => q.section === 'II').length;
        pushBatch(pickUniqueCurated(rng, tfCurPool, 4 - haveTf, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
      }

      pushBatch(pickUniqueFromGenerators(rng, shPool, 4, `${meta.id}-p3`, questions.length + 1, seenTexts));
      return questions;
    }

    if (subj === 'chemistry') {
      const pMcqPool = filterByChapters(CHEM_MCQ_GEN, focusSet);
      const cMcqPool = filterByChapters(CURATED_BANKS.chemistry.mcq, focusSet);
      const tfCurPool = filterByChapters(CURATED_BANKS.chemistry.tf, focusSet);
      const shGenPool = filterByChapters(CHEM_SHORT_GEN, focusSet);
      const shCurPool = filterByChapters(CURATED_BANKS.chemistry.short, focusSet);

      if (focusSet) {
        const cTake = Math.min(cMcqPool.length, 6);
        const pTake = pMcqPool.length ? 12 - cTake : 0;
        pushBatch(pickUniqueFromGenerators(rng, pMcqPool, pTake, `${meta.id}-p1`, 1, seenTexts));
        const needMcq = pMcqPool.length ? (12 - questions.length) : cMcqPool.length;
        pushBatch(pickUniqueCurated(rng, cMcqPool, needMcq, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts));
        pushBatch(pickUniqueCurated(rng, tfCurPool, 4, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
        if (shGenPool.length) {
          pushBatch(pickUniqueFromGenerators(rng, shGenPool, 4, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
        const needSh = shGenPool.length ? Math.max(0, 4 - questions.filter(q => q.section === 'III').length) : shCurPool.length;
        if (needSh > 0 && shCurPool.length) {
          pushBatch(pickUniqueCurated(rng, shCurPool, needSh, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
        return questions;
      }

      pushBatch(pickUniqueFromGenerators(rng, pMcqPool, 6, `${meta.id}-p1`, 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, cMcqPool, 6, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, tfCurPool, 4, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, shGenPool, 4, `${meta.id}-p3`, questions.length + 1, seenTexts));
      return questions;
    }

    if (subj === 'biology') {
      const pMcqPool = filterByChapters(BIO_MCQ_GEN, focusSet);
      const cMcqPool = filterByChapters(CURATED_BANKS.biology.mcq, focusSet);
      const tfCurPool = filterByChapters(CURATED_BANKS.biology.tf, focusSet);
      const shGenPool = filterByChapters(BIO_SHORT_GEN, focusSet);
      const shCurPool = filterByChapters(CURATED_BANKS.biology.short, focusSet);

      if (focusSet) {
        const cTake = Math.min(cMcqPool.length, 6);
        const pTake = pMcqPool.length ? 12 - cTake : 0;
        pushBatch(pickUniqueFromGenerators(rng, pMcqPool, pTake, `${meta.id}-p1`, 1, seenTexts));
        const needMcq = pMcqPool.length ? (12 - questions.length) : cMcqPool.length;
        pushBatch(pickUniqueCurated(rng, cMcqPool, needMcq, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts));
        pushBatch(pickUniqueCurated(rng, tfCurPool, 4, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
        if (shGenPool.length) {
          pushBatch(pickUniqueFromGenerators(rng, shGenPool, 4, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
        const needSh = shGenPool.length ? Math.max(0, 4 - questions.filter(q => q.section === 'III').length) : shCurPool.length;
        if (needSh > 0 && shCurPool.length) {
          pushBatch(pickUniqueCurated(rng, shCurPool, needSh, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
        return questions;
      }

      pushBatch(pickUniqueFromGenerators(rng, pMcqPool, 5, `${meta.id}-p1`, 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, cMcqPool, 7, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, tfCurPool, 4, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, shGenPool, 3, `${meta.id}-p3`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, shCurPool, 1, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
      return questions;
    }

    if (subj === 'dgnl') {
      const domain = focusSet ? meta.focusChapters[0] : null;
      if (domain === 'quant') {
        const dMcq = CURATED_BANKS.dgnl.mcq.filter(x => x.ch === 'quant');
        pushBatch(pickUniqueCurated(rng, dMcq, 3, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts, 'quant'));
        pushBatch(pickUniqueFromGenerators(rng, MATH_MCQ_GEN, 9, `${meta.id}-p1`, questions.length + 1, seenTexts, 'quant'));
        pushBatch(pickUniqueFromGenerators(rng, MATH_TF_GEN, 4, `${meta.id}-p2`, questions.length + 1, seenTexts, 'quant'));
        const dSh = CURATED_BANKS.dgnl.short.filter(x => x.ch === 'quant');
        pushBatch(pickUniqueCurated(rng, dSh, 1, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, 'quant'));
        pushBatch(pickUniqueFromGenerators(rng, MATH_SHORT_GEN, 3, `${meta.id}-p3`, questions.length + 1, seenTexts, 'quant'));
        return questions;
      }
      if (domain === 'lang') {
        const dMcq = CURATED_BANKS.dgnl.mcq.filter(x => x.ch === 'lang');
        const litMcq = CURATED_BANKS.literature.mcq.filter(x => ['tho', 'truyen', 'nghiluan', 'tiengviet'].includes(x.ch));
        const dTf = CURATED_BANKS.dgnl.tf.filter(x => x.ch === 'lang');
        const litTf = CURATED_BANKS.literature.tf.filter(x => ['tho', 'truyen', 'nghiluan', 'tiengviet'].includes(x.ch));
        const litSh = CURATED_BANKS.literature.short.filter(x => ['tho', 'nghiluan', 'tiengviet', 'tacgia'].includes(x.ch));
        pushBatch(pickUniqueCurated(rng, dMcq, 3, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts, 'lang'));
        pushBatch(pickUniqueCurated(rng, litMcq, 9, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, 'lang'));
        pushBatch(pickUniqueCurated(rng, dTf, 1, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, 'lang'));
        pushBatch(pickUniqueCurated(rng, litTf, 3, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, 'lang'));
        pushBatch(pickUniqueCurated(rng, litSh, 4, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, 'lang'));
        return questions;
      }
      if (domain === 'lang_en') {
        const dMcq = CURATED_BANKS.dgnl.mcq.filter(x => x.ch === 'lang');
        const enMcq = CURATED_BANKS.english.mcq.filter(x => ['grammar_tpc', 'vocab', 'read_tech'].includes(x.ch));
        const litMcq = CURATED_BANKS.literature.mcq.filter(x => ['tiengviet', 'nghiluan'].includes(x.ch));
        const enTf = CURATED_BANKS.english.tf.filter(x => ['read_tech', 'read_env', 'grammar_tpc'].includes(x.ch));
        const litTf = CURATED_BANKS.literature.tf.filter(x => ['tiengviet', 'nghiluan'].includes(x.ch));
        const enSh = CURATED_BANKS.english.short.filter(x => ['vocab', 'grammar_tpc'].includes(x.ch));
        const litSh = CURATED_BANKS.literature.short.filter(x => ['tiengviet', 'nghiluan'].includes(x.ch));
        pushBatch(pickUniqueCurated(rng, dMcq, 2, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, enMcq, 6, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, litMcq, 4, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, enTf, 2, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, litTf, 2, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, enSh, 2, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, 'lang_en'));
        pushBatch(pickUniqueCurated(rng, litSh, 2, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, 'lang_en'));
        return questions;
      }
      if (domain === 'logic_data') {
        const dMcq = CURATED_BANKS.dgnl.mcq.filter(x => x.ch === 'logic_data');
        const mStatProb = MATH_MCQ_GEN.filter(x => x.ch === 'xacsuat' || x.ch === 'thongke');
        const dTf = CURATED_BANKS.dgnl.tf.filter(x => x.ch === 'logic_data');
        const mTf = MATH_TF_GEN.filter(x => x.ch === 'xacsuat' || x.ch === 'thongke');
        const dSh = CURATED_BANKS.dgnl.short.filter(x => x.ch === 'logic_data');
        pushBatch(pickUniqueCurated(rng, dMcq, 5, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts, 'logic_data'));
        pushBatch(pickUniqueFromGenerators(rng, mStatProb, 7, `${meta.id}-p1`, questions.length + 1, seenTexts, 'logic_data'));
        pushBatch(pickUniqueCurated(rng, dTf, 2, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, 'logic_data'));
        pushBatch(pickUniqueFromGenerators(rng, mTf, 2, `${meta.id}-p2`, questions.length + 1, seenTexts, 'logic_data'));
        pushBatch(pickUniqueCurated(rng, dSh, 2, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, 'logic_data'));
        pushBatch(pickUniqueFromGenerators(rng, GEO_SHORT_GEN, 2, `${meta.id}-p3`, questions.length + 1, seenTexts, 'logic_data'));
        return questions;
      }
      if (domain === 'science' || domain === 'science_read') {
        const chTag = domain;
        const dMcq = CURATED_BANKS.dgnl.mcq.filter(x => x.ch === 'science' || x.ch === 'science_read');
        pushBatch(pickUniqueCurated(rng, dMcq, 2, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, PHYS_MCQ_GEN, 3, `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, CHEM_MCQ_GEN, 3, `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, BIO_MCQ_GEN, 2, `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
        if (domain === 'science') {
          pushBatch(pickUniqueCurated(rng, CURATED_BANKS.history.mcq, 1, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
          pushBatch(pickUniqueCurated(rng, CURATED_BANKS.geography.mcq, 1, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
        } else {
          pushBatch(pickUniqueCurated(rng, CURATED_BANKS.chemistry.mcq, 2, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, questions.length + 1, seenTexts, chTag));
        }
        const dTf = CURATED_BANKS.dgnl.tf.filter(x => x.ch === 'science' || x.ch === 'science_read');
        pushBatch(pickUniqueCurated(rng, dTf, 2, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, PHYS_TF_GEN, 1, `${meta.id}-p2`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueCurated(rng, CURATED_BANKS.biology.tf, 1, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts, chTag));
        const dSh = CURATED_BANKS.dgnl.short.filter(x => x.ch === 'science_read');
        pushBatch(pickUniqueCurated(rng, dSh, 1, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, PHYS_SHORT_GEN, 1, `${meta.id}-p3`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, CHEM_SHORT_GEN, 1, `${meta.id}-p3`, questions.length + 1, seenTexts, chTag));
        pushBatch(pickUniqueFromGenerators(rng, BIO_SHORT_GEN, 1, `${meta.id}-p3`, questions.length + 1, seenTexts, chTag));
        return questions;
      }

      // Full-scope mixed DGNL mocks (focusChapters === null)
      pushBatch(pickUniqueCurated(rng, CURATED_BANKS.dgnl.mcq, 6, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, MATH_MCQ_GEN, 4, `${meta.id}-p1`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, PHYS_MCQ_GEN, 1, `${meta.id}-p1`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, CHEM_MCQ_GEN, 1, `${meta.id}-p1`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueCurated(rng, CURATED_BANKS.dgnl.tf, 2, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, MATH_TF_GEN, 1, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, PHYS_TF_GEN, 1, `${meta.id}-p2`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, MATH_SHORT_GEN, 2, `${meta.id}-p3`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, PHYS_SHORT_GEN, 1, `${meta.id}-p3`, questions.length + 1, seenTexts));
      pushBatch(pickUniqueFromGenerators(rng, GEO_SHORT_GEN, 1, `${meta.id}-p3`, questions.length + 1, seenTexts));
      return questions;
    }

    // English, Literature, History, Geography, KTPL, Informatics
    const bank = CURATED_BANKS[subj] || CURATED_BANKS.history;
    const mcqPool = filterByChapters(bank.mcq, focusSet);
    const tfPool = filterByChapters(bank.tf, focusSet);
    const shCurPool = filterByChapters(bank.short, focusSet);

    const mcqTarget = focusSet ? Math.min(12, mcqPool.length) : 12;
    const tfTarget = focusSet ? Math.min(3, tfPool.length) : 3;
    pushBatch(pickUniqueCurated(rng, mcqPool, mcqTarget, (id, n, it) => makeCuratedMcq(rng, id, n, it), `${meta.id}-p1`, 1, seenTexts));
    pushBatch(pickUniqueCurated(rng, tfPool, tfTarget, makeCuratedTf, `${meta.id}-p2`, questions.length + 1, seenTexts));

    if (subj === 'geography') {
      const geoGen = filterByChapters(GEO_SHORT_GEN, focusSet);
      if (geoGen.length) {
        pushBatch(pickUniqueFromGenerators(rng, geoGen, focusSet ? 2 : 3, `${meta.id}-p3`, questions.length + 1, seenTexts));
      } else if (!focusSet) {
        pushBatch(pickUniqueFromGenerators(rng, GEO_SHORT_GEN, 3, `${meta.id}-p3`, questions.length + 1, seenTexts));
      } else {
        // Other Geography chapters get focused numerical/factual short items synthesized strictly on-chapter from curated facts
        const geoShortFallback = {
          vitri_tn: [
            { tp: 'Biên độ nhiệt / Địa hình', q: 'Đồi núi chiếm khoảng mấy phần tư (viết dạng phân số như 3/4) diện tích phần đất liền lãnh thổ Việt Nam?', a: '3/4', acc: ['3/4', '0.75', '75%'], e: 'Đồi núi chiếm 3/4 diện tích đất liền Việt Nam.' },
            { tp: 'Tọa độ địa lí', q: 'Mũi Đôi — điểm cực Đông trên đất liền của nước ta thuộc tỉnh nào (nhập tên tỉnh)?', a: 'Khánh Hòa', acc: ['Khánh Hòa', 'khánh hòa', 'Khanh Hoa'], e: 'Mũi Đôi thuộc huyện Vạn Ninh, tỉnh Khánh Hòa.' }
          ],
          phanhoa: [
            { tp: 'Phân hóa thiên nhiên', q: 'Dãy núi nào đóng vai trò ranh giới tự nhiên chia cắt khí hậu miền Bắc (có mùa đông lạnh) và miền Nam (cận xích đạo)?', a: 'Bạch Mã', acc: ['Bạch Mã', 'bạch mã', 'dãy Bạch Mã'], e: 'Dãy Bạch Mã (khoảng vĩ tuyến 16°B) chặn gió mùa Đông Bắc.' },
            { tp: 'Đai cao sinh thái', q: 'Đai ôn đới gió mùa trên núi ở Việt Nam bắt đầu từ độ cao trên bao nhiêu mét?', a: '2600', acc: ['2600', '2600m'], e: 'Từ độ cao trên 2600m (chỉ có ở Hoàng Liên Sơn).' }
          ],
          congnghiep: [
            { tp: 'Khoáng sản nhiên liệu', q: 'Tỉnh nào chiếm hơn 90% trữ lượng than đá antraxit của cả nước?', a: 'Quảng Ninh', acc: ['Quảng Ninh', 'quảng ninh', 'Quang Ninh'], e: 'Bể than Quảng Ninh lớn nhất Việt Nam.' },
            { tp: 'Trung tâm công nghiệp', q: 'Thành phố nào là trung tâm công nghiệp có quy mô giá trị sản xuất lớn nhất cả nước?', a: 'TP.HCM', acc: ['TP.HCM', 'Thành phố Hồ Chí Minh', 'TP HCM', 'Hồ Chí Minh'], e: 'Thành phố Hồ Chí Minh dẫn đầu quy mô công nghiệp cả nước.' }
          ],
          vung_bac: [
            { tp: 'Vùng kinh tế phía Bắc', q: 'Hai vùng kinh tế ở phía Bắc gồm Trung du và miền núi Bắc Bộ và vùng nào (viết tắt ĐBSH hoặc tên đầy đủ)?', a: 'Đồng bằng sông Hồng', acc: ['Đồng bằng sông Hồng', 'ĐBSH', 'đồng bằng sông hồng'], e: 'Đồng bằng sông Hồng và Trung du miền núi Bắc Bộ.' },
            { tp: 'Khoáng sản Lào Cai', q: 'Loại quặng phân bón nổi tiếng có trữ lượng lớn ở Lào Cai dùng sản xuất phân lân là quặng gì?', a: 'Apatit', acc: ['Apatit', 'apatit'], e: 'Mỏ apatit Cam Đường (Lào Cai) là nguồn nguyên liệu phân lân chủ lực.' }
          ],
          vung_trung: [
            { tp: 'Tây Nguyên', q: 'Cây công nghiệp lâu năm chiếm diện tích và sản lượng số 1 ở vùng Tây Nguyên là cây gì?', a: 'Cà phê', acc: ['Cà phê', 'cà phê', 'Ca phe'], e: 'Tây Nguyên là thủ phủ cà phê của Việt Nam.' },
            { tp: 'Khoáng sản Tây Nguyên', q: 'Loại quặng kim loại nhẹ phân bố trữ lượng khổng lồ ở Lâm Đồng và Đắk Nông để sản xuất alumin – nhôm là gì?', a: 'Bauxite', acc: ['Bauxite', 'bauxite', 'bô-xít', 'Bô xít'], e: 'Quặng bauxite tập trung nhiều nhất tại Tây Nguyên.' }
          ],
          vung_nam: [
            { tp: 'Đông Nam Bộ', q: 'Vùng nào dẫn đầu cả nước về tỉ lệ dân thành thị, quy mô GRDP và thu hút vốn FDI (tên 3 tiếng)?', a: 'Đông Nam Bộ', acc: ['Đông Nam Bộ', 'đông nam bộ', 'Dong Nam Bo'], e: 'Đông Nam Bộ là vùng kinh tế năng động nhất nước.' },
            { tp: 'Đồng bằng sông Cửu Long', q: 'Vấn đề thiên tai mùa khô nghiêm trọng nhất đe dọa sản xuất nông nghiệp ở ĐBSCL do nước biển dâng và thiếu nước sông Mê Kông là xâm nhập gì?', a: 'Xâm nhập mặn', acc: ['Xâm nhập mặn', 'xâm nhập mặn', 'mặn'], e: 'Xâm nhập mặn vào mùa khô ảnh hưởng trực tiếp lúa và cây ăn quả.' }
          ],
          biendao: [
            { tp: 'Đường bờ biển VN', q: 'Đường bờ biển phần đất liền Việt Nam dài xấp xỉ bao nhiêu km (nhập số 3260)?', a: '3260', acc: ['3260', '3.260'], e: 'Đường bờ biển dài 3260 km từ Quảng Ninh đến Kiên Giang.' },
            { tp: 'Vùng biển VN', q: 'Theo UNCLOS 1982, vùng đặc quyền kinh tế có chiều rộng tính từ đường cơ sở ra phía biển tối đa là bao nhiêu hải lí?', a: '200', acc: ['200', '200 hải lí'], e: 'Vùng đặc quyền kinh tế rộng 200 hải lí.' }
          ]
        };
        for (const ch of focusSet) {
          const items = (geoShortFallback[ch] || []).map(x => ({ ...x, ch }));
          pushBatch(pickUniqueCurated(rng, items, 2, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
      }
    } else if (subj === 'informatics') {
      const infoGen = filterByChapters(INFO_SHORT_GEN, focusSet);
      const curSh = filterByChapters(bank.short, focusSet);
      if (focusSet) {
        if (infoGen.length) {
          pushBatch(pickUniqueFromGenerators(rng, infoGen, 2, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
        const needSh = Math.max(0, 2 - questions.filter(q => q.section === 'III').length);
        if (needSh > 0 && curSh.length) {
          pushBatch(pickUniqueCurated(rng, curSh, needSh, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
        }
      } else {
        pushBatch(pickUniqueFromGenerators(rng, INFO_SHORT_GEN, 2, `${meta.id}-p3`, questions.length + 1, seenTexts));
        pushBatch(pickUniqueCurated(rng, bank.short, 1, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
      }
    } else {
      const shTarget = focusSet ? Math.min(2, shCurPool.length) : 3;
      pushBatch(pickUniqueCurated(rng, shCurPool, shTarget, makeCuratedShort, `${meta.id}-p3`, questions.length + 1, seenTexts));
    }

    return questions;
  }

  // Sync exact generated questionCount onto every metadata summary
  for (const meta of CATALOG_META) {
    meta.questionCount = generateQuestionsForMeta(meta).length;
  }

  function getCatalogSummaries() {
    return CATALOG_META.map(m => ({ ...m }));
  }

  function hasExam(id) {
    return META_BY_ID.has(String(id || ''));
  }

  function getFullExam(id) {
    const meta = META_BY_ID.get(String(id || ''));
    if (!meta) return null;
    const questions = generateQuestionsForMeta(meta);
    return {
      ...meta,
      questionCount: questions.length,
      questions
    };
  }

  function getSubjectCounts() {
    const map = {};
    for (const m of CATALOG_META) {
      map[m.subject] = (map[m.subject] || 0) + 1;
    }
    return map;
  }

  return {
    version: 'v81-220-chapter-strict',
    count: CATALOG_META.length,
    getCatalogSummaries,
    hasExam,
    getFullExam,
    getSubjectCounts
  };
});
