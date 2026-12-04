#!/usr/bin/env python3
"""Generate a hue-shifted pixel-art color ramp (dark -> light) from one base color.

Shadows rotate hue toward blue/purple and lose a little saturation;
highlights rotate toward yellow/orange and gain a little saturation.

Usage: ramp.py "#c04030" [--steps 5] [--shift 24] [--json]
Standard library only.
"""
import argparse
import colorsys
import json
import sys


def hex_to_rgb(h):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError(f"bad hex color: {h!r}")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def rgb_to_hex(rgb):
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02x}" for c in rgb)


def rotate_toward(h, target, amount):
    """Rotate hue h (0-1) toward target (0-1) along the shortest arc by at most amount."""
    d = ((target - h + 0.5) % 1.0) - 0.5
    step = max(-amount, min(amount, d))
    return (h + step) % 1.0


def ramp(base, steps=5, shift_deg=24.0):
    if steps < 2:
        raise ValueError("steps must be >= 2")
    h, l, s = colorsys.rgb_to_hls(*hex_to_rgb(base))
    cool, warm = 250 / 360, 55 / 360  # blue-purple, yellow-orange
    mid = (steps - 1) / 2
    out = []
    for i in range(steps):
        t = (i - mid) / mid if mid else 0  # -1 darkest .. +1 lightest
        hue = rotate_toward(h, warm if t > 0 else cool, abs(t) * shift_deg / 360)
        # darkest step ~40% of base lightness, lightest step 60% of the way to near-white
        light = l + t * ((0.92 - l) * 0.6 if t > 0 else l * 0.6)
        light = max(0.06, min(0.94, light))
        sat = max(0.0, min(1.0, s * (1 + 0.12 * t)))
        out.append(rgb_to_hex(colorsys.hls_to_rgb(hue, light, sat)))
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("base")
    p.add_argument("--steps", type=int, default=5)
    p.add_argument("--shift", type=float, default=24.0, help="max hue rotation in degrees at the ends")
    p.add_argument("--json", action="store_true")
    a = p.parse_args()
    try:
        colors = ramp(a.base, a.steps, a.shift)
    except ValueError as e:
        sys.exit(str(e))
    print(json.dumps(colors) if a.json else "\n".join(colors))


if __name__ == "__main__":
    main()
