# itch.io 표지(630x500)와 배너(960x300)를 게임 에셋으로 합성한다.  사용법: python3 tools/itch_cover.py  (Pillow 필요)
# 영어판(기본): cover_630x500.png, banner_960x300.png / 한국어판: *_ko.png
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import os
G = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
OUT = G + 'itch/'
FONT_BLACK = '/usr/share/fonts/opentype/noto/NotoSansCJK-Black.ttc'  # Noto Sans CJK 글꼴 경로(환경에 맞게)
FONT_BOLD = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
KR = 1  # ttc 안의 한국어 글꼴 번호(JP=0, KR=1, SC=2, TC=3, HK=4)


GAME_FONT = G + 'assets/fonts/'


def font(path, size):
    if path.endswith('.woff'):  # 게임에 든 글꼴(영문 표기용)
        return ImageFont.truetype(path, size)
    return ImageFont.truetype(path, size, index=KR)


def cover_crop(img, w, h, fy=0.5):
    sc = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * sc), round(img.height * sc)), Image.LANCZOS)
    x = (img.width - w) // 2
    y = int((img.height - h) * fy)
    return img.crop((x, y, x + w, y + h))


def glow_paste(base, sprite, xy, color, radius=14, strength=2):
    # 빛이 스프라이트 사각형 밖으로 번질 수 있게 여백을 둔 캔버스에서 흐린다
    m = radius * 3
    a = Image.new('L', (sprite.width + 2 * m, sprite.height + 2 * m), 0)
    a.paste(sprite.split()[3].point(lambda v: 255 if v > 140 else 0), (m, m))
    g = Image.new('RGBA', a.size, color)
    g.putalpha(a.filter(ImageFilter.GaussianBlur(radius)))
    pad = Image.new('RGBA', base.size, (0, 0, 0, 0))
    for _ in range(strength):
        pad.alpha_composite(g, (xy[0] - m, xy[1] - m)) if xy[0] - m >= 0 and xy[1] - m >= 0 else _paste_clip(pad, g, (xy[0] - m, xy[1] - m))
    base.alpha_composite(pad)
    base.alpha_composite(sprite, xy)


def _paste_clip(dst, src, xy):
    x, y = xy
    sx, sy = max(0, -x), max(0, -y)
    crop = src.crop((sx, sy, min(src.width, dst.width - x), min(src.height, dst.height - y)))
    dst.alpha_composite(crop, (max(0, x), max(0, y)))


def sprite(name, size):
    s = Image.open(G + 'tools/art-src/' + name + '.png').convert('RGBA')
    return s.resize((size, size), Image.LANCZOS)


def title(base, text, cx, top, size, sub=None, sub_size=0, title_font=FONT_BLACK, sub_font=FONT_BOLD):
    d = ImageDraw.Draw(base)
    f = font(title_font, size)
    l, t, r, b = d.textbbox((0, 0), text, font=f)
    w, h = r - l, b - t
    x, y = cx - w // 2 - l, top - t
    # 그림자·외곽선
    shadow = Image.new('RGBA', base.size, (0, 0, 0, 0))
    ds = ImageDraw.Draw(shadow)
    ds.text((x, y + size // 10), text, font=f, fill=(74, 27, 143, 255), stroke_width=size // 9, stroke_fill=(74, 27, 143, 255))
    glow = shadow.filter(ImageFilter.GaussianBlur(size // 5))
    base.alpha_composite(Image.eval(glow, lambda v: v))
    base.alpha_composite(shadow)
    # 글자: 흰색 → 노랑 → 분홍 세로 그러데이션
    mask = Image.new('L', base.size, 0)
    ImageDraw.Draw(mask).text((x, y), text, font=f, fill=255)
    grad = Image.new('RGBA', base.size)
    gd = ImageDraw.Draw(grad)
    stops = [(0.0, (255, 255, 255)), (0.45, (255, 233, 168)), (1.0, (255, 122, 195))]
    for yy in range(top - 4, top + h + 8):
        p = max(0.0, min(1.0, (yy - top) / max(1, h)))
        for i in range(len(stops) - 1):
            if stops[i][0] <= p <= stops[i + 1][0]:
                k = (p - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
                c = tuple(round(stops[i][1][j] + (stops[i + 1][1][j] - stops[i][1][j]) * k) for j in range(3))
                break
        gd.line([(0, yy), (base.width, yy)], fill=c + (255,))
    grad.putalpha(mask)
    edge = Image.new('RGBA', base.size, (0, 0, 0, 0))
    ImageDraw.Draw(edge).text((x, y), text, font=f, fill=(0, 0, 0, 0), stroke_width=max(2, size // 22), stroke_fill=(59, 19, 128, 255))
    base.alpha_composite(edge)
    base.alpha_composite(grad)
    if sub:
        fs = font(sub_font, sub_size)
        l2, t2, r2, b2 = d.textbbox((0, 0), sub, font=fs)
        d.text((cx - (r2 - l2) // 2 - l2, top + h + sub_size // 2 - t2), sub, font=fs, fill=(255, 240, 250, 255),
               stroke_width=max(2, sub_size // 7), stroke_fill=(30, 10, 70, 255))


LANG = {
    # Jua에는 '·', '—' 글자가 없어 쉼표·마침표만 쓴다
    'en': dict(name='Gawibawi Beat!', cover_sub='Rock, Paper, Scissors Rhythm Game', banner_sub='Hit the beat with your hands on webcam',
               tf=GAME_FONT + 'black-han-sans.woff', sf=GAME_FONT + 'jua.woff', cover_size=64, banner_size=74, suffix=''),
    'ko': dict(name='가위바위비트!', cover_sub='웹캠 손동작 리듬 게임', banner_sub='손동작으로 박자를 잡는 웹캠 리듬 게임',
               tf=FONT_BLACK, sf=FONT_BOLD, cover_size=88, banner_size=96, suffix='_ko'),
}


def make_cover(L):
    W, H = 630, 500
    bg = cover_crop(Image.open(G + 'tools/art-src/bg_stage.jpg').convert('RGB'), W, H, 0.55).convert('RGBA')
    dim = Image.new('RGBA', (W, H), (12, 6, 34, 70))
    bg.alpha_composite(dim)
    # 무대 중앙 스포트라이트
    spot = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(spot).ellipse((W * 0.18, H * 0.42, W * 0.82, H * 1.05), fill=(255, 90, 200, 70))
    bg.alpha_composite(spot.filter(ImageFilter.GaussianBlur(40)))
    title(bg, L['name'], W // 2, 30, L['cover_size'], L['cover_sub'], 26, L['tf'], L['sf'])
    m = sprite('mascot_happy', 230)
    glow_paste(bg, m, (W // 2 - 115, 250), (255, 63, 164, 255), 18)
    for name, (x, y), col, sz in (
        ('hand_rock', (40, 300), (255, 92, 122, 255), 130),
        ('hand_scissors', (W - 170, 280), (255, 210, 63, 255), 130),
        ('hand_paper', (W - 140, 168), (53, 224, 255, 255), 104),
    ):
        glow_paste(bg, sprite(name, sz), (x, y), col, 12)
    bg.convert('RGB').save(OUT + 'cover_630x500%s.png' % L['suffix'], optimize=True)


def make_banner(L):
    W, H = 960, 300
    bg = cover_crop(Image.open(G + 'tools/art-src/bg_stage.jpg').convert('RGB'), W, H, 0.45).convert('RGBA')
    bg.alpha_composite(Image.new('RGBA', (W, H), (12, 6, 34, 90)))
    title(bg, L['name'], W // 2, 44, L['banner_size'], L['banner_sub'], 26, L['tf'], L['sf'])
    for name, (x, y), col in (
        ('hand_rock', (40, 90), (255, 92, 122, 255)),
        ('hand_scissors', (W - 170, 70), (255, 210, 63, 255)),
    ):
        glow_paste(bg, sprite(name, 130), (x, y), col, 12)
    bg.convert('RGB').save(OUT + 'banner_960x300%s.png' % L['suffix'], optimize=True)


for L in LANG.values():
    make_cover(L)
    make_banner(L)
print('ok')
