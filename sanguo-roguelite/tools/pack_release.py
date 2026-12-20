#!/usr/bin/env python3
"""打包可部署的建置壓縮包，並強制「單一檔案不得超過 30MB」。

規則（Gemini v0.3 硬性要求）：
  - 所有輸出檔案、圖集或建置壓縮包，單一檔案一律不得超過 30MB。
  - 超過時自動分割成 2～3 個檔案（part1、part2、part3），並維持 manifest 索引正確。

做法：
  1. 先檢查專案內每個要打包的檔案：單檔 > 上限直接失敗（素材本身要先拆圖集或降畫質）。
  2. 全部打成一個 zip；若 ≤ 上限就結束。
  3. 否則以「檔案為單位」裝箱成 2～3 個各自完整可解壓的 zip（part1/part2/part3），
     每個 part 都保留原始相對路徑：全部解壓到同一資料夾即可還原，assets/manifest.json 的路徑不需改動。
     同時輸出 release_index.json，列出每個 part 的檔案清單、大小與 SHA-256。
  4. 需要超過 3 個 part 才裝得下時報錯（代表素材量需要先瘦身）。

用法：
  python3 tools/pack_release.py                  # 預設上限 30MB，輸出到 dist/
  python3 tools/pack_release.py --limit-mb 2     # 測試分割流程用
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_sw  # noqa: E402  v0.7：打包前先更新 precache.json 與 sw.js 版本

ROOT = Path(__file__).resolve().parent.parent
INCLUDE = ["index.html", "manifest.webmanifest", "sw.js", "precache.json", "icons", "styles", "src", "data", "assets"]
EXCLUDE_SUFFIX = {".pyc", ".DS_Store"}
MAX_PARTS = 3


def collect() -> list[Path]:
    files: list[Path] = []
    for item in INCLUDE:
        p = ROOT / item
        if p.is_file():
            files.append(p)
        elif p.is_dir():
            files += [f for f in sorted(p.rglob("*")) if f.is_file() and f.suffix not in EXCLUDE_SUFFIX and "__pycache__" not in f.parts]
    return files


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_zip(path: Path, files: list[Path]) -> int:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in files:
            z.write(f, f.relative_to(ROOT).as_posix())
    return path.stat().st_size


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit-mb", type=float, default=30.0)
    ap.add_argument("--out", default=str(ROOT / "dist"))
    args = ap.parse_args()
    limit = int(args.limit_mb * 1024 * 1024)
    # zip 檔頭與目錄有額外開銷，裝箱時預留 2%
    budget = int(limit * 0.98)

    build_sw.main()
    version = json.loads((ROOT / "assets/manifest.json").read_text(encoding="utf-8")).get("version", "dev")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob(f"sanguo-roguelite-v{version}*.zip"):
        old.unlink()

    files = collect()
    too_big = [f for f in files if f.stat().st_size > budget]
    if too_big:
        for f in too_big:
            print(f"[錯誤] 單檔超過上限：{f.relative_to(ROOT)}（{f.stat().st_size / 1048576:.1f}MB）— 請先拆圖集或降畫質", file=sys.stderr)
        return 2

    base = f"sanguo-roguelite-v{version}"
    single = out / f"{base}.zip"
    size = write_zip(single, files)
    parts_meta = []
    if size <= limit:
        parts_meta.append({"file": single.name, "bytes": size, "sha256": sha256(single), "files": len(files)})
        print(f"單一壓縮包 {single.name}：{size / 1048576:.2f}MB（{size:,} bytes，上限 {args.limit_mb}MB）")
        print(f"  SHA-256 {parts_meta[-1]['sha256']}")
    else:
        single.unlink()
        # 以壓縮後大小估算（逐檔壓縮量測），大檔優先的首次適配裝箱
        est = {}
        for f in files:
            tmp = out / ".probe.zip"
            est[f] = write_zip(tmp, [f])
            tmp.unlink()
        bins: list[list[Path]] = []
        loads: list[int] = []
        for f in sorted(files, key=lambda x: est[x], reverse=True):
            for i, load in enumerate(loads):
                if load + est[f] <= budget:
                    bins[i].append(f)
                    loads[i] += est[f]
                    break
            else:
                bins.append([f])
                loads.append(est[f])
        if len(bins) > MAX_PARTS:
            print(f"[錯誤] 需要 {len(bins)} 個分割檔才能符合 {args.limit_mb}MB 上限（最多 {MAX_PARTS} 個），請先瘦身素材。", file=sys.stderr)
            return 3
        # manifest 與入口檔一定放在 part1，方便先部署骨架
        key = {ROOT / "index.html", ROOT / "assets/manifest.json", ROOT / "sw.js", ROOT / "precache.json", ROOT / "manifest.webmanifest"}
        for i, b in enumerate(bins):
            if i and any(f in key for f in b):
                moving = [f for f in b if f in key]
                bins[0] += moving
                bins[i] = [f for f in b if f not in key]
        for i, b in enumerate(bins, 1):
            p = out / f"{base}.part{i}.zip"
            sz = write_zip(p, sorted(b))
            if sz > limit:
                print(f"[錯誤] {p.name} 實際 {sz / 1048576:.2f}MB 仍超過上限", file=sys.stderr)
                return 4
            parts_meta.append({"file": p.name, "bytes": sz, "sha256": sha256(p), "files": len(b), "paths": [f.relative_to(ROOT).as_posix() for f in sorted(b)]})
            print(f"{p.name}：{sz / 1048576:.2f}MB（{sz:,} bytes），{len(b)} 個檔案\n  SHA-256 {parts_meta[-1]['sha256']}")

    index = {
        "version": version,
        "limitMB": args.limit_mb,
        "split": len(parts_meta) > 1,
        "howToRestore": "把所有 part 解壓到同一個資料夾（保留路徑）即可；assets/manifest.json 的路徑不需修改。",
        "parts": parts_meta,
    }
    (out / f"{base}.release_index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
