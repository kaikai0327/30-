#!/usr/bin/env python3
"""把 GPT 交付的原始 PNG 轉成遊戲用素材，並合併進 assets/manifest.json。

用法：
  python3 tools/import_gpt_assets.py <解壓後的資料夾> [<資料夾2> ...] [--dry-run]

辨識規則（掃描所有子資料夾的 .png）：
  - 武將（新命名）  char_<陣營>_<拼音>_idle.png   例：char_shu_machao_idle.png
                    同資料夾若有 char_<陣營>_<拼音>_portrait.png（第 2 批起的分圖交付），
                    立繪改用它；_idle 已是透明底就直接裁邊，不再去背。
  - 武將（中文命名）<陣營中文>_<武將名>.png        例：蜀漢_關羽.png（需在 CN_NAMES 有對照）
  - 戰場底圖        bg_<陣營>_<名稱>.png           例：bg_shu_cuiye.png
  - 其他對照        EXTRA_FILES 中列出的檔名（概念圖、技能圖示）
  - 敵兵            enemy_<grunt|runner|brute|elite|boss>.png     （v0.3 補圖包，面向左）
  - 技能特效        <VFX_KEYS 其一>.png                            例：slash_ink.png
  - 兵法／錦囊卡面  card_<名稱>.png                                例：card_fenlie.png
  - 防線木柵（選配）wall_palisade.png
  - 法術秘笈圖示    icon_<名稱>.png（1:1 透明底）              例：icon_skill_heal.png → assets/icons/
  - 招募卡背        cardback_<名稱>.png（5:7）                 例：cardback_dianjiang.png
  - 十連金光底紋    gacha_glow.png（16:9）
  - 介面按鈕底板    btn_<名稱>.png（2:1 透明底）→ assets/ui/（裁掉透明邊，寬 640）
  - 介面徽章圖示    icon_<speed_toggle|auto_cast|pause|audio|role_*>.png → assets/ui/（128x128）
  透明底 PNG 直接使用；若交來的是不透明底（宣紙／白底），自動用四邊洪水填充去背。

每位武將輸出兩份：
  assets/chars/portrait/char_<f>_<name>.webp   UI 用立繪（保留宣紙底，448x560）
  assets/chars/<f>/char_<f>_<name>.webp        戰鬥用去背圖（宣紙底轉透明、裁邊，高 320）
底圖輸出 assets/bg/<key>.webp（1672x941，品質 82）。
原始 PNG 不放進 repo（太大），請自行保留。需要 Pillow 與 numpy。
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
MANIFEST = ASSETS / "manifest.json"

FACTIONS_CN = {"蜀漢": "shu", "蜀": "shu", "曹魏": "wei", "魏": "wei", "東吳": "wu", "吳": "wu", "群雄": "qun", "群": "qun"}
CN_NAMES = {
    "關羽": "guanyu", "趙雲": "zhaoyun", "劉備": "liubei", "諸葛亮": "zhugeliang", "張飛": "zhangfei", "黃忠": "huangzhong",
    "馬超": "machao", "姜維": "jiangwei", "法正": "fazheng", "魏延": "weiyan", "馬岱": "madai",
    "曹操": "caocao", "司馬懿": "simayi", "張遼": "zhangliao", "荀彧": "xunyu", "曹仁": "caoren", "徐晃": "xuhuang",
    "樂進": "lejin", "于禁": "yujin", "夏侯惇": "xiahoudun", "典韋": "dianwei", "郭嘉": "guojia",
    "周瑜": "zhouyu", "孫尚香": "sunshangxiang", "孫權": "sunquan", "太史慈": "taishici", "魯肅": "lusu", "呂蒙": "lvmeng",
    "小喬": "xiaoqiao", "程普": "chengpu", "陸遜": "luxun", "甘寧": "ganning",
    "呂布": "lvbu", "張角": "zhangjiao", "袁紹": "yuanshao", "左慈": "zuoci", "于吉": "yuji", "文醜": "wenchou",
    "顏良": "yanliang", "張任": "zhangren", "貂蟬": "diaochan", "華佗": "huatuo", "董卓": "dongzhuo",
    "黃月英": "huangyueying", "甄姬": "zhenji", "黃蓋": "huanggai", "大喬": "daqiao", "高順": "gaoshun",
}
PINYIN_TO_CN = {v: k for k, v in CN_NAMES.items()}
# 其他非標準檔名 → (manifest 類別, key, 輸出相對路徑, 最大寬, 標籤)
EXTRA_FILES = {
    "東吳_周瑜_火燒連營.png": ("bg", "concept_wu_huoshao", "bg/concept_wu_huoshao.webp", 1672, "火燒連營"),
    "蜀漢_關羽_翡翠青龍斬.png": ("cards", "skill_shu_guanyu_qinglong", "cards/skill_shu_guanyu_qinglong.webp", 512, "翡翠青龍斬"),
}

VFX_KEYS = {"bolt_ink", "hit_spark", "ink_puff", "slash_ink", "fire_burst", "shield_ring", "arrow_ink", "heal_ring", "levelup_glow"}
ENEMY_KEYS = {"grunt", "runner", "brute", "elite", "boss"}
ENEMY_HEIGHT = 256
VFX_SIZE = 256
ICON_SIZE = 256
UI_BTN_WIDTH = 640
UI_ICON_SIZE = 128
CARD_SIZE = (360, 504)  # 5:7
WALL_HEIGHT = 720

PORTRAIT_SIZE = (448, 560)
SPRITE_HEIGHT = 320


def cutout(img: Image.Image, tol: float = 30.0) -> Image.Image:
    """宣紙底去背：從四邊洪水填充「接近底色」的像素設為透明，邊緣做柔化。"""
    rgb = np.asarray(img.convert("RGB")).astype(np.int16)
    h, w, _ = rgb.shape
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    near = dist < tol
    mask = Image.fromarray(np.where(near, 255, 0).astype(np.uint8), "L")
    draw_target = mask.copy()
    step = 4
    seeds = [(x, 0) for x in range(0, w, step)] + [(x, h - 1) for x in range(0, w, step)]
    seeds += [(0, y) for y in range(0, h, step)] + [(w - 1, y) for y in range(0, h, step)]
    for s in seeds:
        if draw_target.getpixel(s) == 255:
            ImageDraw.floodfill(draw_target, s, 128, thresh=0)
    removed = np.asarray(draw_target) == 128
    # 柔化：被移除區域外 2px 內、顏色仍偏底色的像素給部分透明
    alpha = np.full((h, w), 255, np.float32)
    alpha[removed] = 0
    ring = np.zeros_like(removed)
    for dy in (-2, -1, 0, 1, 2):
        for dx in (-2, -1, 0, 1, 2):
            ring |= np.roll(np.roll(removed, dy, 0), dx, 1)
    ring &= ~removed
    soft = np.clip((dist - tol) / tol, 0, 1) * 255
    alpha[ring] = np.minimum(alpha[ring], soft[ring])
    out = img.convert("RGBA")
    out.putalpha(Image.fromarray(alpha.astype(np.uint8), "L"))
    return out


def trim(img: Image.Image, pad: int = 6) -> Image.Image:
    a = np.asarray(img.getchannel("A"))
    ys, xs = np.where(a > 12)
    if not len(xs):
        return img
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(img.width, xs.max() + pad + 1), min(img.height, ys.max() + pad + 1))
    return img.crop(box)


def resize_rgba(img: Image.Image, size) -> Image.Image:
    # 先轉預乘 alpha 再縮放，避免透明邊緣出現白邊
    return img.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")


def to_alpha(img: Image.Image) -> Image.Image:
    """已有透明背景就沿用；四邊幾乎不透明（宣紙／白底）時才去背。"""
    if img.mode in ("RGBA", "LA", "P"):
        rgba = img.convert("RGBA")
        a = np.asarray(rgba.getchannel("A"))
        border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
        if (border < 250).mean() > 0.5:
            return rgba
    return cutout(img)


def fit_square(img: Image.Image, size: int) -> Image.Image:
    """等比縮進正方形並置中（特效主體置中，繪製尺寸才一致）。"""
    k = size / max(img.width, img.height)
    small = resize_rgba(img, (max(1, round(img.width * k)), max(1, round(img.height * k))))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(small, ((size - small.width) // 2, (size - small.height) // 2), small)
    return canvas


def cover_crop(img: Image.Image, size) -> Image.Image:
    tw, th = size
    k = max(tw / img.width, th / img.height)
    r = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    x, y = (r.width - tw) // 2, (r.height - th) // 2
    return r.crop((x, y, x + tw, y + th))


def save_webp(img: Image.Image, path: Path, quality: int, dry: bool) -> None:
    if dry:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)


def classify(p: Path):
    name = p.name
    if name in EXTRA_FILES:
        return ("extra",) + EXTRA_FILES[name]
    m = re.fullmatch(r"enemy_([a-z]+)\.png", name)
    if m and m.group(1) in ENEMY_KEYS:
        return ("enemy", f"enemy_{m.group(1)}")
    if name[:-4] in VFX_KEYS and name.endswith(".png"):
        return ("vfx", name[:-4])
    m = re.fullmatch(r"(card_[a-z]+)\.png", name)
    if m:
        return ("card", m.group(1))
    if name == "wall_palisade.png":
        return ("wall", "wall_palisade")
    m = re.fullmatch(r"(btn_[a-z_]+)\.png", name)
    if m:
        return ("uibtn", m.group(1))
    m = re.fullmatch(r"(icon_(?:speed_toggle|auto_cast|pause|audio|role_[a-z]+))\.png", name)
    if m:
        return ("uiicon", m.group(1))
    m = re.fullmatch(r"(icon_[a-z_]+)\.png", name)
    if m:
        return ("icon", m.group(1))
    m = re.fullmatch(r"(cardback_[a-z]+)\.png", name)
    if m:
        return ("card", m.group(1))
    if name == "gacha_glow.png":
        return ("glow", "gacha_glow")
    m = re.fullmatch(r"char_(shu|wei|wu|qun)_([a-z]+)_idle\.png", name)
    if m:
        return ("char", m.group(1), m.group(2))
    if re.fullmatch(r"char_(shu|wei|wu|qun)_([a-z]+)_portrait\.png", name):
        return ("portrait_src",)  # 由對應的 _idle 一併處理
    m = re.fullmatch(r"(bg_[a-z]+_[a-z]+)\.png", name)
    if m:
        return ("bg", m.group(1))
    m = re.fullmatch(r"(.+?)_(.+)\.png", name)
    if m and m.group(1) in FACTIONS_CN and m.group(2) in CN_NAMES:
        return ("char", FACTIONS_CN[m.group(1)], CN_NAMES[m.group(2)])
    return None


def main(argv):
    dry = "--dry-run" in argv
    srcs = [Path(a) for a in argv if not a.startswith("--")]
    if not srcs:
        sys.exit(__doc__)
    manifest = json.loads(MANIFEST.read_text("utf-8"))
    manifest.setdefault("chars", {})
    manifest.setdefault("bg", {})
    manifest.setdefault("cards", {})
    seen, skipped = {}, []
    files = sorted({p for s in srcs for p in s.rglob("*.png")})
    for p in files:
        c = classify(p)
        if not c:
            skipped.append(str(p))
            continue
        if c[0] == "portrait_src":
            continue
        if c[0] == "char":
            _, f, py = c
            key = f"char_{f}_{py}"
            if key in seen:
                print(f"  重複，沿用先處理者：{p.name}")
                continue
            seen[key] = p
            src = Image.open(p)
            label = PINYIN_TO_CN.get(py, py)
            psrc = p.with_name(f"{key}_portrait.png")
            pimg = Image.open(psrc) if psrc.exists() else src
            portrait = cover_crop(pimg.convert("RGB"), PORTRAIT_SIZE)
            save_webp(portrait, ASSETS / "chars" / "portrait" / f"{key}.webp", 82, dry)
            sprite = trim(to_alpha(src))
            sw = round(sprite.width * SPRITE_HEIGHT / sprite.height)
            sprite = resize_rgba(sprite, (sw, SPRITE_HEIGHT))
            save_webp(sprite, ASSETS / "chars" / f / f"{key}.webp", 85, dry)
            manifest["chars"][key] = {"path": f"chars/{f}/{key}.webp", "faction": f, "label": label, "anchor": [0.5, 0.96]}
            manifest["chars"][f"{key}_portrait"] = {"path": f"chars/portrait/{key}.webp", "faction": f, "label": label, "anchor": [0.5, 0.5]}
            print(f"  武將 {label:<4} {key}")
        elif c[0] == "bg":
            key = c[1]
            if key in seen:
                continue
            seen[key] = p
            img = Image.open(p).convert("RGB")
            save_webp(img, ASSETS / "bg" / f"{key}.webp", 82, dry)
            entry = manifest["bg"].get(key, {})
            entry.update({"path": f"bg/{key}.webp", "mode": "fixed", "w": img.width, "h": img.height, "faction": key.split("_")[1]})
            manifest["bg"][key] = entry
            print(f"  底圖 {key}")
        elif c[0] in ("enemy", "vfx", "card", "wall", "icon", "glow", "uibtn", "uiicon"):
            kind, key = c
            if key in seen:
                continue
            seen[key] = p
            src = Image.open(p)
            if kind == "enemy":
                img = trim(to_alpha(src))
                img = resize_rgba(img, (round(img.width * ENEMY_HEIGHT / img.height), ENEMY_HEIGHT))
                save_webp(img, ASSETS / "chars" / "enemy" / f"{key}.webp", 85, dry)
                e = manifest["chars"].setdefault(key, {"faction": "enemy", "label": key})
                e.update({"path": f"chars/enemy/{key}.webp", "facing": "left", "anchor": [0.5, 0.97]})
            elif kind == "vfx":
                img = fit_square(trim(to_alpha(src), pad=2), VFX_SIZE)
                save_webp(img, ASSETS / "vfx" / f"{key}.webp", 85, dry)
                manifest.setdefault("vfx", {}).setdefault(key, {"faction": "neutral", "label": key})["path"] = f"vfx/{key}.webp"
            elif kind == "icon":
                img = fit_square(trim(to_alpha(src), pad=2), ICON_SIZE)
                save_webp(img, ASSETS / "icons" / f"{key}.webp", 88, dry)
                manifest.setdefault("icons", {}).setdefault(key, {"faction": "neutral", "label": key, "optional": True})["path"] = f"icons/{key}.webp"
            elif kind in ("uibtn", "uiicon"):
                if kind == "uibtn":
                    img = trim(to_alpha(src), pad=0)
                    img = resize_rgba(img, (UI_BTN_WIDTH, round(img.height * UI_BTN_WIDTH / img.width)))
                else:
                    img = fit_square(trim(to_alpha(src), pad=1), UI_ICON_SIZE)
                save_webp(img, ASSETS / "ui" / f"{key}.webp", 90, dry)
                e = manifest.setdefault("ui", {}).setdefault(key, {"faction": "neutral", "label": key})
                e.update({"path": f"ui/{key}.webp", "w": img.width, "h": img.height})
            elif kind == "glow":
                img = cover_crop(src.convert("RGB"), (1672, 941))
                save_webp(img, ASSETS / "bg" / f"{key}.webp", 82, dry)
                manifest["bg"].setdefault(key, {"faction": "neutral", "label": "十連金光", "optional": True, "mode": "fixed"})["path"] = f"bg/{key}.webp"
            elif kind == "card":
                img = cover_crop(src.convert("RGB"), CARD_SIZE)
                save_webp(img, ASSETS / "cards" / f"{key}.webp", 82, dry)
                manifest["cards"].setdefault(key, {"faction": "neutral", "label": key})["path"] = f"cards/{key}.webp"
            else:
                img = trim(to_alpha(src))
                img = resize_rgba(img, (round(img.width * WALL_HEIGHT / img.height), WALL_HEIGHT))
                save_webp(img, ASSETS / "bg" / f"{key}.webp", 85, dry)
                manifest["bg"].setdefault(key, {"faction": "neutral", "label": "防線", "optional": True})
                manifest["bg"][key].update({"path": f"bg/{key}.webp", "anchor": [0.5, 1]})
            print(f"  {kind:<5} {key}")
        else:
            _, cat, key, rel, maxw, label = c
            seen[key] = p
            img = Image.open(p).convert("RGB")
            if img.width > maxw:
                img = img.resize((maxw, round(img.height * maxw / img.width)), Image.LANCZOS)
            save_webp(img, ASSETS / rel, 82, dry)
            manifest[cat][key] = {"path": rel, "faction": "neutral", "label": label}
            print(f"  其他 {key}")
    if not dry:
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"\n完成：{len(seen)} 項{'（dry-run，未寫檔）' if dry else ''}；略過 {len(skipped)} 個無法辨識的 PNG")
    for s in skipped:
        print("  略過", s)


if __name__ == "__main__":
    main(sys.argv[1:])
