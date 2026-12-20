#!/usr/bin/env node
// 比對 assets/manifest.json 與實際檔案，列出尚未放入的 GPT 圖。
// 用法：node tools/validate_assets.mjs [--json]
// 規則與遊戲內 AssetLoader 相同：path 找不到時，也會嘗試 tryExtensions（.webp / .png）。

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(root, 'assets');
const manifest = JSON.parse(readFileSync(join(assetsDir, 'manifest.json'), 'utf8'));
const exts = manifest.fallback?.tryExtensions || [];

const found = (path) => {
  if (!path) return null;
  const candidates = [path];
  const m = path.match(/\.(webp|png|jpe?g|avif)$/i);
  if (m) for (const e of exts) candidates.push(path.slice(0, -m[0].length) + e);
  return candidates.find((p) => existsSync(join(assetsDir, p))) || null;
};

const result = {};
let total = 0;
let missing = 0;
for (const cat of ['chars', 'bg', 'vfx', 'cards', 'icons', 'ui']) {
  const rows = [];
  for (const [key, entry] of Object.entries(manifest[cat] || {})) {
    if (key.startsWith('_')) continue;
    const hit = found(entry.path);
    if (entry.optional) {
      rows.push({ key, path: entry.path, found: hit, optional: true });
      continue; // 選配素材不計入缺圖
    }
    total++;
    if (!hit) missing++;
    rows.push({ key, path: entry.path, found: hit });
  }
  result[cat] = rows;
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ total, missing, result }, null, 2));
} else {
  for (const [cat, rows] of Object.entries(result)) {
    const req = rows.filter((r) => !r.optional);
    const ok = req.filter((r) => r.found).length;
    console.log(`\n[${cat}] ${ok}/${req.length}`);
    for (const r of rows) console.log(`  ${r.found ? '✓' : r.optional ? '·' : '✗'} ${r.key.padEnd(18)} assets/${r.found || r.path}${r.optional ? '（選配）' : ''}`);
  }
  console.log(`\n合計：已放入 ${total - missing}/${total}，缺 ${missing}`);
}
