#!/usr/bin/env python3
"""產生 precache.json 並把版本雜湊寫進 sw.js（v0.7.0）。

任何程式／資料／素材變動 → 雜湊改變 → sw.js 內容改變 → 瀏覽器偵測到新版 Service Worker → 頁面顯示「新版本可用」。
pack_release.py 會先自動執行本腳本；開發時也可手動跑：python3 tools/build_sw.py
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHELL = ["index.html", "manifest.webmanifest", "icons", "styles", "src", "data", "assets"]
SKIP_SUFFIX = {".pyc", ".DS_Store", ".md"}


def files() -> list[Path]:
    out: list[Path] = []
    for item in SHELL:
        p = ROOT / item
        if p.is_file():
            out.append(p)
        elif p.is_dir():
            out += [f for f in sorted(p.rglob("*")) if f.is_file() and f.suffix not in SKIP_SUFFIX and "__pycache__" not in f.parts]
    return out


def main() -> str:
    lst = files()
    h = hashlib.sha256()
    for f in lst:
        h.update(f.relative_to(ROOT).as_posix().encode())
        h.update(hashlib.sha256(f.read_bytes()).digest())
    version = json.loads((ROOT / "assets/manifest.json").read_text(encoding="utf-8")).get("version", "dev")
    tag = f"{version}-{h.hexdigest()[:10]}"
    rel = [f.relative_to(ROOT).as_posix() for f in lst]
    (ROOT / "precache.json").write_text(json.dumps({"version": tag, "count": len(rel), "files": rel}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sw = ROOT / "sw.js"
    src = sw.read_text(encoding="utf-8")
    new = re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{tag}';", src, count=1)
    if new != src:
        sw.write_text(new, encoding="utf-8")
    total = sum(f.stat().st_size for f in lst)
    print(f"precache.json：{len(rel)} 個檔案、{total / 1048576:.2f}MB；sw.js VERSION = {tag}")
    return tag


if __name__ == "__main__":
    main()
