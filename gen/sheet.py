"""試しの写真を 1 枚に並べる（目で見る用）: python gen/sheet.py <run> [case ...]"""
import sys
from pathlib import Path
from PIL import Image
run = sys.argv[1]
d = Path(__file__).resolve().parent.parent / 'out' / 'gen' / 'eval' / run / 'shots'
cases = sys.argv[2:] or sorted({p.name.split('-light-')[0] for p in d.glob('*-light-*.png')})
tags = ['home', 'action', 'action2', 'form', 'after', 'tab2']
for c in cases:
    ims = [Image.open(d / f'{c}-light-{t}.png') for t in tags if (d / f'{c}-light-{t}.png').exists()]
    if not ims: continue
    w, h = 300, int(300 * ims[0].height / ims[0].width)
    out = Image.new('RGB', (w * len(ims) + 10 * (len(ims) - 1), h), 'white')
    for i, im in enumerate(ims): out.paste(im.convert('RGB').resize((w, h)), (i * (w + 10), 0))
    out.save(d.parent / f'sheet-{c}.png')
    print(d.parent / f'sheet-{c}.png')
