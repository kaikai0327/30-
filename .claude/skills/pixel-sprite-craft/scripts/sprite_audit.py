#!/usr/bin/env python3
"""Mechanical checks for a pixel-art PNG before calling it done.

Reports: unique opaque colors (vs. budget), semi-transparent pixels,
isolated stray pixels (no same-color 4-neighbour), and whether the image
looks like an upscaled (non-1x) export.

Usage: sprite_audit.py sprite.png [--max-colors 24] [--json]
Requires Pillow (pip install pillow). Exit code 1 if any error is found.
"""
import argparse
import json
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: pip install pillow")


def detect_scale(px, w, h):
    """Largest integer n such that the image is made of n×n uniform blocks."""
    for n in range(min(w, h, 16), 1, -1):
        if w % n or h % n:
            continue
        ok = True
        for y in range(0, h, n):
            for x in range(0, w, n):
                c = px[x, y]
                for dy in range(n):
                    for dx in range(n):
                        if px[x + dx, y + dy] != c:
                            ok = False
                            break
                    if not ok:
                        break
                if not ok:
                    break
            if not ok:
                break
        if ok:
            return n
    return 1


def audit(path, max_colors):
    img = Image.open(path).convert("RGBA")
    w, h = img.size
    px = img.load()
    colors, semi, strays = set(), [], []
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if a < 255:
                semi.append((x, y))
            colors.add((r, g, b))
    scale = detect_scale(px, w, h)
    if scale == 1:
        for y in range(h):
            for x in range(w):
                c = px[x, y]
                if c[3] == 0:
                    continue
                neigh = [px[nx, ny] for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
                         if 0 <= nx < w and 0 <= ny < h]
                opaque_neigh = [n for n in neigh if n[3] > 0]
                if opaque_neigh and all(n != c for n in neigh) and len(opaque_neigh) >= 3:
                    strays.append((x, y))
    errors, warnings = [], []
    if semi:
        errors.append(f"{len(semi)} semi-transparent pixels, e.g. {semi[:5]}")
    if len(colors) > max_colors:
        errors.append(f"{len(colors)} colors exceeds budget {max_colors}")
    if scale > 1:
        warnings.append(f"image looks upscaled {scale}x; audit/edit the 1x master instead ({w // scale}x{h // scale})")
    if strays:
        warnings.append(f"{len(strays)} isolated pixels (check they are intentional: eyes, highlights), e.g. {strays[:8]}")
    return {
        "file": path, "size": [w, h], "detected_scale": scale,
        "colors": len(colors), "max_colors": max_colors,
        "semi_transparent": len(semi), "isolated_pixels": len(strays),
        "errors": errors, "warnings": warnings,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("png")
    p.add_argument("--max-colors", type=int, default=24)
    p.add_argument("--json", action="store_true")
    a = p.parse_args()
    r = audit(a.png, a.max_colors)
    if a.json:
        print(json.dumps(r, indent=2))
    else:
        print(f"{r['file']}: {r['size'][0]}x{r['size'][1]}, scale≈{r['detected_scale']}x, "
              f"{r['colors']}/{r['max_colors']} colors, {r['semi_transparent']} semi-transparent, "
              f"{r['isolated_pixels']} isolated")
        for e in r["errors"]:
            print("ERROR:", e)
        for w in r["warnings"]:
            print("WARN: ", w)
        if not r["errors"] and not r["warnings"]:
            print("OK")
    sys.exit(1 if r["errors"] else 0)


if __name__ == "__main__":
    main()
