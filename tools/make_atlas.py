"""게임 스프라이트 6장(손 3, 마스코트 3)을 한 장의 아틀라스(assets/img/sprites.webp)로 묶는다.
- 캔버스: js/sprites-data.js 의 좌표로 drawImage(아틀라스, sx, sy, sw, sh, ...)
- DOM: index.html 의 /* sprites:start */ ~ /* sprites:end */ CSS(배경 위치·크기 백분율)를 이 도구가 다시 쓴다
원본은 tools/art-src/*.png (손 256px, 마스코트 360px, 크기 그대로 넣는다). 사이에 4px 투명 여백(번짐 방지).
사용법: python3 tools/make_atlas.py
"""
import json, os, re
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ROWS = [['hand_rock', 'hand_scissors', 'hand_paper'], ['mascot_idle', 'mascot_happy', 'mascot_sad']]
PAD = 4
src = {n: Image.open(os.path.join(ROOT, 'tools', 'art-src', n + '.png')).convert('RGBA') for row in ROWS for n in row}
W = max(PAD + sum(src[n].width + PAD for n in row) for row in ROWS)
H = PAD + sum(max(src[n].height for n in row) + PAD for row in ROWS)
atlas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
frames, y = {}, PAD
for row in ROWS:
    x = PAD
    for n in row:
        im = src[n]; atlas.paste(im, (x, y)); frames[n] = [x, y, im.width, im.height]; x += im.width + PAD
    y += max(src[n].height for n in row) + PAD
out = os.path.join(ROOT, 'assets', 'img', 'sprites.webp')
atlas.save(out, 'WEBP', quality=88, method=6, exact=True)
print(out, atlas.size, os.path.getsize(out) // 1024, 'KB')

with open(os.path.join(ROOT, 'js', 'sprites-data.js'), 'w') as f:
    f.write('// 자동 생성(tools/make_atlas.py): 스프라이트 아틀라스 좌표 [x, y, w, h]\n')
    f.write('export const ATLAS = %s;\n' % json.dumps({'src': 'assets/img/sprites.webp', 'w': W, 'h': H, 'frames': frames}))

# CSS: 요소 크기에 맞춰 한 칸만 보이게(배경 크기 = 아틀라스/칸, 위치 = 칸 시작 / (아틀라스 - 칸))
css = ['.spr{display:inline-block;aspect-ratio:1;background:url(assets/img/sprites.webp) no-repeat;background-origin:content-box;background-clip:content-box;vertical-align:middle}']
for n, (x, y, w, h) in frames.items():
    short = n.split('_')[1]
    css.append('.spr-%s{background-size:%.4f%% %.4f%%;background-position:%.4f%% %.4f%%}' % (
        short, W / w * 100, H / h * 100, x / (W - w) * 100, y / (H - h) * 100))
p = os.path.join(ROOT, 'index.html')
html = open(p, encoding='utf-8').read()
block = '/* sprites:start (tools/make_atlas.py) */\n' + '\n'.join(css) + '\n/* sprites:end */'
html2 = re.sub(r'/\* sprites:start.*?/\* sprites:end \*/', lambda m: block, html, flags=re.S)
if html2 == html and 'sprites:start' not in html:
    print('index.html: no sprites block found; add one manually:\n' + block)
else:
    open(p, 'w', encoding='utf-8').write(html2); print('index.html sprites CSS updated')
