// 資產載入器：讀取 assets/manifest.json，逐一載入圖片。
// 任何圖片缺檔、載入失敗、逾時或 key 未登記，都會自動產生「陣營色塊＋文字」的佔位 canvas，
// 呼叫端永遠拿得到可畫的圖，Canvas 不會因缺圖崩潰。load() 回傳載入狀態報表。

export const CATEGORIES = ['chars', 'bg', 'vfx', 'cards', 'icons', 'ui'];

const FONT = '"SG Serif","Noto Serif TC","Songti TC","PMingLiU","MingLiU",serif';
const TAU = Math.PI * 2;

const DEFAULT_FALLBACK = {
  tryExtensions: ['.webp', '.png'],
  timeoutMs: 6000,
  paper: '#f4ecd8',
  mist: '#dfe7e4',
  ink: '#2b2a28',
  factionColors: {
    shu: { fill: '#3f9d6b', ink: '#1f4f3a', light: '#e3f3e8' },
    wei: { fill: '#3f6fb5', ink: '#1f3760', light: '#e2ebf7' },
    wu: { fill: '#c8452c', ink: '#6b2214', light: '#f8e4dc' },
    qun: { fill: '#c9962e', ink: '#5f4512', light: '#f7eed6' },
    enemy: { fill: '#8a5a44', ink: '#3a2219', light: '#f1e4da' },
    neutral: { fill: '#5e8f8a', ink: '#24403d', light: '#e7f0ee' },
  },
  categoryDefaults: {
    chars: { w: 128, h: 128, shape: 'portrait', anchor: [0.5, 0.92] },
    bg: { w: 512, h: 512, shape: 'tile', anchor: [0, 0] },
    vfx: { w: 128, h: 128, shape: 'burst', anchor: [0.5, 0.5] },
    cards: { w: 240, h: 336, shape: 'card', anchor: [0.5, 0.5] },
    icons: { w: 128, h: 128, shape: 'burst', anchor: [0.5, 0.5] },
    ui: { w: 128, h: 64, shape: 'card', anchor: [0.5, 0.5] },
  },
};

function mergeFallback(custom = {}) {
  const categoryDefaults = {};
  for (const c of CATEGORIES) {
    categoryDefaults[c] = { ...DEFAULT_FALLBACK.categoryDefaults[c], ...(custom.categoryDefaults?.[c] || {}) };
  }
  return {
    ...DEFAULT_FALLBACK,
    ...custom,
    factionColors: { ...DEFAULT_FALLBACK.factionColors, ...(custom.factionColors || {}) },
    categoryDefaults,
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// mulberry32：讓同一個 key 的佔位圖每次長得一樣
function seededRandom(seed) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(128,128,128,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function fitFont(g, text, maxW, size, weight = '700') {
  let s = Math.max(8, Math.round(size));
  for (; s > 8; s--) {
    g.font = `${weight} ${s}px ${FONT}`;
    if (g.measureText(text).width <= maxW) break;
  }
  g.font = `${weight} ${s}px ${FONT}`;
  return s;
}

// ---- 佔位圖繪製（亮底高對比） -------------------------------------------

function paintPortrait(g, w, h, col, label, rand) {
  const r = Math.min(w, h) * 0.4;
  const cx = w / 2;
  const cy = h * 0.92 - r; // 圓底對齊腳底錨點
  g.fillStyle = col.light;
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fill();
  g.lineWidth = Math.max(2, r * 0.12);
  g.strokeStyle = col.fill;
  g.stroke();
  g.lineWidth = Math.max(1, r * 0.04);
  g.strokeStyle = col.ink;
  g.beginPath();
  g.arc(cx, cy, r * 0.8, 0, TAU);
  g.stroke();
  // 墨點
  g.fillStyle = col.fill;
  for (let i = 0; i < 5; i++) {
    const a = rand() * TAU;
    g.globalAlpha = 0.25 + rand() * 0.2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * r * 1.02, cy + Math.sin(a) * r * 1.02, r * (0.05 + rand() * 0.06), 0, TAU);
    g.fill();
  }
  g.globalAlpha = 1;
  const chars = [...label];
  const glyph = chars[0] || '?';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitFont(g, glyph, r * 1.3, r * 1.1, '900');
  g.fillStyle = col.ink;
  g.fillText(glyph, cx, cy + r * 0.02);
  if (chars.length > 1 && h >= 96) {
    const rh = r * 0.42;
    const rw = r * 1.9;
    const ry = cy + r * 0.6;
    g.fillStyle = col.fill;
    roundRect(g, cx - rw / 2, ry, rw, rh, rh * 0.3);
    g.fill();
    fitFont(g, label, rw * 0.88, rh * 0.75, '700');
    g.fillStyle = '#ffffff';
    g.fillText(label, cx, ry + rh / 2 + 1);
  }
}

function paintTile(g, w, h, fb, rand) {
  g.fillStyle = fb.paper;
  g.fillRect(0, 0, w, h);
  const wrapped = (fn) => {
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) fn(dx, dy);
  };
  // 淺青灰霧塊
  for (let i = 0; i < 7; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rx = w * (0.08 + rand() * 0.14);
    const ry = rx * (0.5 + rand() * 0.3);
    g.fillStyle = fb.mist;
    g.globalAlpha = 0.35 + rand() * 0.25;
    wrapped((dx, dy) => {
      g.beginPath();
      g.ellipse(x + dx, y + dy, rx, ry, 0, 0, TAU);
      g.fill();
    });
  }
  // 草點墨韻
  g.fillStyle = fb.ink;
  for (let i = 0; i < 70; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 0.8 + rand() * 2.2;
    g.globalAlpha = 0.05 + rand() * 0.08;
    wrapped((dx, dy) => {
      g.beginPath();
      g.arc(x + dx, y + dy, r, 0, TAU);
      g.fill();
    });
  }
  // 淡格線（幫助辨識移動）
  g.globalAlpha = 0.07;
  g.strokeStyle = fb.ink;
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i <= 4; i++) {
    const p = Math.round((i * w) / 4) + 0.5;
    g.moveTo(p, 0);
    g.lineTo(p, h);
    const q = Math.round((i * h) / 4) + 0.5;
    g.moveTo(0, q);
    g.lineTo(w, q);
  }
  g.stroke();
  g.globalAlpha = 1;
}

function paintBurst(g, w, h, col, rand) {
  const cx = w / 2;
  const cy = h / 2;
  const r = (Math.min(w, h) / 2) * 0.94;
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.62, hexA(col.fill, 0.7));
  grad.addColorStop(1, hexA(col.fill, 0));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fill();
  g.globalAlpha = 0.9;
  g.lineWidth = Math.max(2, r * 0.08);
  g.strokeStyle = col.fill;
  g.beginPath();
  g.arc(cx, cy, r * 0.76, 0, TAU);
  g.stroke();
  g.fillStyle = col.ink;
  for (let i = 0; i < 10; i++) {
    const a = rand() * TAU;
    const d = r * (0.72 + rand() * 0.24);
    g.globalAlpha = 0.4 + rand() * 0.4;
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.03 + rand() * 0.05), 0, TAU);
    g.fill();
  }
  g.globalAlpha = 1;
}

function paintCard(g, w, h, fb, col, label, rand) {
  const pad = w * 0.04;
  g.fillStyle = fb.paper;
  roundRect(g, pad, pad, w - pad * 2, h - pad * 2, w * 0.06);
  g.fill();
  g.lineWidth = w * 0.035;
  g.strokeStyle = col.fill;
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeStyle = hexA(fb.ink, 0.5);
  roundRect(g, pad * 2.6, pad * 2.6, w - pad * 5.2, h - pad * 5.2, w * 0.04);
  g.stroke();
  // 筆刷橫紋
  g.fillStyle = col.fill;
  for (let i = 0; i < 4; i++) {
    g.globalAlpha = 0.1 + rand() * 0.12;
    const y = h * (0.22 + rand() * 0.5);
    roundRect(g, w * (0.12 + rand() * 0.1), y, w * (0.5 + rand() * 0.25), h * 0.035, h * 0.017);
    g.fill();
  }
  g.globalAlpha = 1;
  const glyph = [...label][0] || '?';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitFont(g, glyph, w * 0.6, w * 0.46, '900');
  g.fillStyle = hexA(fb.ink, 0.88);
  g.fillText(glyph, w / 2, h * 0.45);
  // 朱印
  const s = w * 0.2;
  const sx = w - pad * 3 - s;
  const sy = h - pad * 3 - s;
  g.fillStyle = '#c8452c';
  roundRect(g, sx, sy, s, s, s * 0.12);
  g.fill();
  fitFont(g, '令', s * 0.8, s * 0.7, '900');
  g.fillStyle = '#fff8ee';
  g.fillText('令', sx + s / 2, sy + s / 2 + 1);
}

// ---- 載入器 --------------------------------------------------------------

export class AssetLoader {
  constructor(manifestUrl = 'assets/manifest.json') {
    this.manifestUrl = manifestUrl;
    this.basePath = manifestUrl.replace(/[^/]*$/, '');
    this.manifest = null;
    this.fallback = mergeFallback();
    this.records = new Map();
    this.pixelBudget = 2; // 每個世界像素實際對應的螢幕像素（dpr × 縮放），用來決定縮圖快取解析度
    this.onReportChange = null;
    this.report = this._emptyReport();
  }

  _emptyReport() {
    const byCategory = {};
    for (const c of CATEGORIES) byCategory[c] = { total: 0, loaded: 0, missing: 0 };
    return { manifestOk: false, manifestError: null, version: null, total: 0, loaded: 0, fallback: 0, missing: [], byCategory };
  }

  /** 讀 manifest 並載入全部圖片。永不 reject；回傳載入狀態報表。 */
  async load(onProgress = () => {}) {
    this.report = this._emptyReport();
    this.records.clear();
    let manifest = {};
    try {
      const res = await fetch(this.manifestUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      manifest = await res.json();
      this.report.manifestOk = true;
    } catch (err) {
      console.warn('[assets] manifest 讀取失敗，全部改用佔位圖：', err);
      this.report.manifestError = String(err?.message || err);
    }
    this.manifest = manifest;
    this.report.version = manifest.version ?? null;
    this.fallback = mergeFallback(manifest.fallback);
    if (typeof manifest.basePath === 'string') this.basePath = manifest.basePath;

    const jobs = [];
    for (const cat of CATEGORIES) {
      for (const [key, entry] of Object.entries(manifest[cat] || {})) {
        if (key.startsWith('_')) continue;
        jobs.push([cat, key, entry || {}]);
      }
    }
    let done = 0;
    await Promise.all(
      jobs.map(async ([cat, key, entry]) => {
        const rec = await this._loadOne(cat, key, entry);
        this._store(rec);
        done++;
        onProgress(done, jobs.length, rec);
      }),
    );
    return this.report;
  }

  /** 取得資源紀錄；未登記的 key 也會回傳佔位圖並計入缺圖報表。 */
  get(cat, key) {
    const rec = this.records.get(`${cat}/${key}`);
    if (rec) return rec;
    const def = this.fallback.categoryDefaults[cat] || this.fallback.categoryDefaults.vfx;
    const created = this._fallbackRecord(
      { category: cat, key, entry: {}, anchor: def.anchor, faction: 'neutral', label: key },
      'manifest 未登記此 key',
    );
    this._store(created);
    this.onReportChange?.(this.report);
    return created;
  }

  has(cat, key) {
    return this.get(cat, key).ok;
  }

  /** 給 DOM <img> 用的網址：真圖回傳原路徑，佔位圖回傳 dataURL（快取）。 */
  url(cat, key) {
    const rec = this.get(cat, key);
    if (rec.ok) return rec.url;
    if (!rec.dataUrl) rec.dataUrl = rec.image.toDataURL();
    return rec.dataUrl;
  }

  factionColor(faction) {
    const fc = this.fallback.factionColors;
    return fc[faction] || fc.neutral;
  }

  /**
   * 以錨點繪製。尺寸擇一：height / width / size（最長邊），否則用原尺寸。
   * 其他選項：anchor [ax, ay]、alpha、flipX、rotation。
   */
  draw(ctx, cat, key, x, y, o = {}) {
    const rec = this.get(cat, key);
    const ar = rec.nw / rec.nh;
    let dw;
    let dh;
    if (o.height) {
      dh = o.height;
      dw = dh * ar;
    } else if (o.width) {
      dw = o.width;
      dh = dw / ar;
    } else if (o.size) {
      if (ar >= 1) {
        dw = o.size;
        dh = dw / ar;
      } else {
        dh = o.size;
        dw = dh * ar;
      }
    } else {
      dw = rec.nw;
      dh = rec.nh;
    }
    const [ax, ay] = o.anchor || rec.anchor;
    const src = this._scaledSource(rec, dh);
    const flipX = o.flipX && rec.ok; // 佔位圖含文字，不翻轉以免字變反
    if (!flipX && !o.rotation && o.alpha == null) {
      ctx.drawImage(src, x - dw * ax, y - dh * ay, dw, dh);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    if (o.rotation) ctx.rotate(o.rotation);
    if (flipX) ctx.scale(-1, 1);
    if (o.alpha != null) ctx.globalAlpha *= o.alpha;
    ctx.drawImage(src, -dw * ax, -dh * ay, dw, dh);
    ctx.restore();
  }

  /** 大圖縮小繪製很耗效能：真圖遠大於顯示尺寸時，改用預縮好的快取 canvas。 */
  _scaledSource(rec, dh) {
    const needed = dh * this.pixelBudget;
    if (!rec.ok || rec.nh <= needed * 2) return rec.image;
    const bucket = Math.max(16, Math.ceil(needed / 16) * 16);
    rec.scaled ??= new Map();
    let c = rec.scaled.get(bucket);
    if (!c) {
      c = makeCanvas((bucket * rec.nw) / rec.nh, bucket);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(rec.image, 0, 0, c.width, c.height);
      if (rec.scaled.size > 6) rec.scaled.clear();
      rec.scaled.set(bucket, c);
    }
    return c;
  }

  async _loadOne(cat, key, entry) {
    const def = this.fallback.categoryDefaults[cat];
    const base = {
      category: cat,
      key,
      entry,
      anchor: entry.anchor || def.anchor,
      faction: entry.faction || 'neutral',
      label: entry.label || key,
    };
    const candidates = this._candidates(entry.path);
    if (!candidates.length) return this._fallbackRecord(base, '未設定 path');
    for (const url of candidates) {
      const img = await this._tryImage(url);
      if (img) return { ...base, ok: true, image: img, nw: img.naturalWidth, nh: img.naturalHeight, url };
    }
    return this._fallbackRecord(base, '檔案不存在或載入失敗');
  }

  _candidates(path) {
    if (!path) return [];
    const full = /^(https?:|data:|blob:|\/)/.test(path) ? path : this.basePath + path;
    const m = full.match(/\.(webp|png|jpe?g|avif)$/i);
    const exts = this.fallback.tryExtensions || [];
    if (!m || !exts.length) return [full];
    const stem = full.slice(0, -m[0].length);
    const list = [full];
    for (const e of exts) {
      const u = stem + e;
      if (!list.includes(u)) list.push(u);
    }
    return list;
  }

  _tryImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = img.onerror = null;
        resolve(ok && img.naturalWidth > 0 ? img : null);
      };
      const timer = setTimeout(() => finish(false), this.fallback.timeoutMs);
      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.decoding = 'async';
      img.src = url;
    });
  }

  _fallbackRecord(base, reason) {
    const def = this.fallback.categoryDefaults[base.category] || this.fallback.categoryDefaults.vfx;
    const w = base.entry.fallbackW || def.w;
    const h = base.entry.fallbackH || def.h;
    const canvas = makeCanvas(w, h);
    const g = canvas.getContext('2d');
    const col = { ...this.factionColor(base.faction) };
    if (base.entry.tint) col.fill = base.entry.tint;
    const rand = seededRandom(hashStr(`${base.category}/${base.key}`));
    const label = String(base.label);
    switch (def.shape) {
      case 'portrait':
        paintPortrait(g, canvas.width, canvas.height, col, label, rand);
        break;
      case 'tile':
        paintTile(g, canvas.width, canvas.height, this.fallback, rand);
        break;
      case 'card':
        paintCard(g, canvas.width, canvas.height, this.fallback, col, label, rand);
        break;
      default:
        paintBurst(g, canvas.width, canvas.height, col, rand);
    }
    return { ...base, ok: false, reason, image: canvas, nw: canvas.width, nh: canvas.height, url: null };
  }

  _store(rec) {
    this.records.set(`${rec.category}/${rec.key}`, rec);
    const r = this.report;
    if (rec.entry?.optional) {
      // 選配素材（例：美術版防線木柵）：不計入總數與缺圖，程式有內建畫法
      (r.optional ??= []).push({ key: rec.key, ok: rec.ok });
      return;
    }
    const bc = (r.byCategory[rec.category] ??= { total: 0, loaded: 0, missing: 0 });
    r.total++;
    bc.total++;
    if (rec.ok) {
      r.loaded++;
      bc.loaded++;
    } else {
      r.fallback++;
      bc.missing++;
      r.missing.push({ category: rec.category, key: rec.key, path: rec.entry.path || null, reason: rec.reason });
    }
  }
}
