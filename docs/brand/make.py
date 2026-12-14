# Brood のロゴを作る（字体を使わず、六角形の線で描く。数字はここだけで決める）
import math
S3 = math.sqrt(3)
HONEY, HONEY_D, INK, WAX, INK_DARK = '#E59A1E', '#C47A0C', '#2B2013', '#FCF8EF', '#F7ECD6'

def hexpts(cx, cy, R):   # 尖りが上。上から時計回り
    return [(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))) for a in (-90, -30, 30, 90, 150, 210)]
def path(pts, close=False):
    return 'M' + ' L'.join(f'{x:.2f} {y:.2f}' for x, y in pts) + (' Z' if close else '')

def mark(cx, cy, R, w, inner=0.36, color=HONEY, core=None):
    """孵りかけの巣房: 縁は 6 辺のうち 5 辺（右上が開いている）。中に小さな六角形が、開いた所へ少し寄っている"""
    p = hexpts(cx, cy, R)
    rim = path([p[1], p[2], p[3], p[4], p[5], p[0]])     # 右上の辺（p0→p1）だけ描かない
    ang = math.radians(-60); d = R * 0.24
    ip = hexpts(cx + d * math.cos(ang), cy + d * math.sin(ang), R * inner)
    return (f'<path d="{rim}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{path(ip, True)}" fill="{core or color}" stroke="{core or color}" stroke-width="{w*0.55:.2f}" stroke-linejoin="round"/>')

def word(x0, base, R, w, color):
    """brood を六角形で: o は巣房、b・d の丸みも六角形、r は六角形の肩"""
    W = S3 * R; xh = 2 * R; asc = base - xh - R * 1.15
    out = []; x = x0
    def hexo(cx): out.append(f'<path d="{path(hexpts(cx, base - R, R), True)}"/>')
    # b
    out.append(f'<path d="{path([(x, asc), (x, base - R / 2)])}"/>'); hexo(x + W / 2); x += W + R * 0.85
    # r
    out.append(f'<path d="{path([(x, base), (x, base - R * 1.5), (x + W / 2, base - 2 * R), (x + W * 0.8, base - R * 1.6)])}"/>'); x += W * 0.8 + R * 0.75
    # o o
    hexo(x + W / 2); x += W + R * 0.75
    hexo(x + W / 2); x += W + R * 0.75
    # d
    hexo(x + W / 2); out.append(f'<path d="{path([(x + W, asc), (x + W, base - R / 2)])}"/>'); x += W
    g = f'<g fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round">' + ''.join(out) + '</g>'
    return g, x

def svg(w, h, body, bg=None, rx=0):
    b = f'<rect width="{w}" height="{h}" rx="{rx}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{b}{body}</svg>\n'

open('mark.svg', 'w').write(svg(120, 120, mark(60, 62, 48, 11)))
# アプリのアイコン（iOS の角丸は OS が付けるので、四角で書き出す版と、見本用の角丸版）
open('icon.svg', 'w').write(svg(1024, 1024, mark(512, 524, 330, 76, core=HONEY), bg=INK))
open('icon-rounded.svg', 'w').write(svg(1024, 1024, mark(512, 524, 330, 76), bg=INK, rx=228))
open('favicon.svg', 'w').write(svg(64, 64, mark(32, 33, 26, 7.5), bg=INK, rx=14))
for name, ink in (('logo-light.svg', INK), ('logo-dark.svg', INK_DARK)):
    g, x = word(152, 116, 23, 11.5, ink)
    open(name, 'w').write(svg(int(x + 16), 140, mark(64, 72, 50, 11.5) + g))
print('ok')
