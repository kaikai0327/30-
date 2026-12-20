# v0.7.1 國風字型子集產生器：依遊戲實際用字（index.html／src／data／styles）把 OFL 字型裁成小型 woff2。
# 新增文字後重跑即可（字型缺字時瀏覽器會自動退回系統楷體／明體，不會壞版）。
# 用法：
#   mkdir -p /tmp/fonts && cd /tmp/fonts && npm pack @fontsource/lxgw-wenkai-tc @fontsource/noto-serif-tc @fontsource/huninn
#   for f in *.tgz; do mkdir -p ${f%.tgz} && tar xzf $f -C ${f%.tgz}; done
#   pip install fonttools brotli
#   python3 tools/build_fonts.py /tmp/fonts . styles/fonts
import sys, glob, os, io, re
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.merge import Merger
SRC, PROJ, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
chars = set(chr(c) for c in range(0x20, 0x7f))
for pat in ['index.html', 'src/**/*.js', 'data/*.json', 'styles/*.css', 'manifest.webmanifest']:
    for f in glob.glob(os.path.join(PROJ, pat), recursive=True):
        chars |= set(open(f, encoding='utf-8').read())
chars = {c for c in chars if ord(c) >= 0x20 and not (0xd800 <= ord(c) < 0xe000)}
chars |= set('０１２３４５６７８９％／：，。、！？（）「」『』《》〈〉・～…—★☆')
print('chars', len(chars))
# charset 只在 OUT 外輸出時寫入，避免打包多帶檔案
cps = sorted(ord(c) for c in chars)
JOBS = [('lxgw-wenkai-tc', '700', 'sg-title-700'), ('noto-serif-tc', '700', 'sg-serif-700'), ('noto-serif-tc', '400', 'sg-serif-400'), ('huninn', '400', 'sg-round-400')]
for fam, w, name in JOBS:
    files = sorted(glob.glob(f'{SRC}/fontsource-{fam}-*/package/files/{fam}-*-{w}-normal.woff2'))
    parts = []
    for f in files:
        ft = TTFont(f)
        cmap = ft.getBestCmap()
        have = [c for c in cps if c in cmap]
        if not have: continue
        opt = subset.Options(); opt.layout_features = ['*']; opt.name_IDs = ['*']; opt.notdef_outline = True; opt.flavor = None
        s = subset.Subsetter(opt); s.populate(unicodes=have); s.subset(ft)
        ft.flavor = None
        p = os.path.join(OUT, f'_{name}_{len(parts)}.ttf'); ft.save(p); parts.append(p)
    m = Merger()
    try:
        font = m.merge(parts) if len(parts) > 1 else TTFont(parts[0])
    except Exception as e:
        print('merge fail', name, e); raise
    font.flavor = 'woff2'
    dst = os.path.join(OUT, f'{name}.woff2'); font.save(dst)
    cov = len(set(font.getBestCmap()) & set(cps))
    print(name, len(parts), 'chunks', os.path.getsize(dst)//1024, 'KB', 'cover', cov, '/', len(cps))
    for p in parts: os.remove(p)
