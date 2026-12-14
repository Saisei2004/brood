"""撮った写真を台本・色ごとに 1 枚の一覧にする（批評・目で見る用）。
使い方: python tools/contact.py <写真のフォルダ> <出力のフォルダ> [--w 330] [--cols 6]
出力: <台本>-<light|dark>-sheetNN.png（1 枚に最大 cols×2 枚。下に写真の名前）"""
import sys
from pathlib import Path
from collections import defaultdict
from PIL import Image, ImageDraw, ImageFont

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
args = sys.argv[3:]
W = int(args[args.index('--w') + 1]) if '--w' in args else 330
COLS = int(args[args.index('--cols') + 1]) if '--cols' in args else 6
dst.mkdir(parents=True, exist_ok=True)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/meiryo.ttc', 15)
except Exception:
    font = ImageFont.load_default()
groups = defaultdict(list)
for p in sorted(src.glob('*.png')):
    if 'FAILED' in p.name:
        groups[('FAILED', '')].append(p); continue
    for th in ('-light-', '-dark-'):
        if th in p.name:
            k = p.name.split(th)[0]
            groups[(k, th.strip('-'))].append(p)
            break
for (k, th), ps in groups.items():
    per = COLS * 2
    for n in range(0, len(ps), per):
        chunk = ps[n:n + per]
        ims = [Image.open(p).convert('RGB') for p in chunk]
        h = int(W * ims[0].height / ims[0].width)
        rows = (len(ims) + COLS - 1) // COLS
        bg = (240, 240, 240) if th != 'dark' else (60, 60, 60)
        out = Image.new('RGB', (COLS * (W + 12), rows * (h + 34)), bg)
        d = ImageDraw.Draw(out)
        for i, (im, p) in enumerate(zip(ims, chunk)):
            x, y = (i % COLS) * (W + 12), (i // COLS) * (h + 34)
            out.paste(im.resize((W, int(W * im.height / im.width))), (x, y))
            label = p.stem.split(f'-{th}-')[-1] if th else p.stem
            d.text((x + 4, y + h + 6), label[:40], fill=(20, 20, 20) if th != 'dark' else (235, 235, 235), font=font)
        name = f'{k}-{th}-sheet{n // per + 1:02d}.png' if th else f'{k}-sheet{n // per + 1:02d}.png'
        out.save(dst / name, optimize=True)
print(len(groups), 'groups ->', dst)
