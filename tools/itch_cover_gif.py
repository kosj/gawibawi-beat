# itch.io 움직이는 표지(630x500 GIF)를 만든다.  사용법: python3 tools/itch_cover_gif.py [en|ko]
# 정지 표지(itch_cover.py)와 같은 구도에서 마스코트가 박자에 맞춰 통통 튀고, 손 세 개가 차례로 '쿵' 커지며 빛나고,
# 무대 조명이 흔들리고 반짝이가 떠오른다. 2초(120 BPM 4박) 반복, 15fps. ffmpeg 필요.
import math
import os
import random
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import itch_cover as C  # noqa: E402

lang = sys.argv[1] if len(sys.argv) > 1 else 'en'
L = C.LANG[lang]
W, H = 630, 500
FPS, SEC = 15, 2.0
N = int(FPS * SEC)
BEAT = SEC / 4  # 120 BPM


def glow_sprite(name, size, color, radius):
    # 스프라이트 + 바깥 빛을 투명 캔버스 하나로(매 프레임 붙이기만 하게)
    m = radius * 3
    canvas = Image.new('RGBA', (size + 2 * m, size + 2 * m), (0, 0, 0, 0))
    C.glow_paste(canvas, C.sprite(name, size), (m, m), color, radius)
    return canvas, m


# 고정 배경: 무대 + 어둡게
base = C.stage(W, H, 0.55, 70)
title_layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
C.title(title_layer, L['name'], W // 2, 30, L['cover_size'], L['cover_sub'], 26, L['tf'], L['sf'])

mascot, mm = glow_sprite('mascot_happy', 230, (255, 63, 164, 255), 18)
HANDS = [  # 이름, 중심, 색, 크기, 박(0~3)
    ('hand_rock', (105, 365), (255, 92, 122, 255), 130, 0),
    ('hand_paper', (542, 220), (53, 224, 255, 255), 104, 1),
    ('hand_scissors', (525, 345), (255, 210, 63, 255), 130, 2),
]
hand_imgs = [glow_sprite(n, sz, col, 12) for n, _, col, sz, _ in HANDS]

random.seed(7)
SPARKS = [(random.uniform(20, W - 20), random.uniform(0, 1), random.uniform(1.5, 3.5), random.choice([(255, 255, 255), (255, 226, 122), (255, 155, 227), (53, 224, 255)])) for _ in range(26)]


def frame(i):
    t = i / FPS
    img = base.copy()
    # 흔들리는 스포트라이트 두 줄기 + 가운데 분홍 빛(박자마다 밝아짐)
    beat_p = (t % BEAT) / BEAT
    pulse = math.exp(-beat_p * 5)
    light = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(light)
    for k, (ox, col) in enumerate(((60, (120, 90, 255)), (W - 60, (255, 80, 200)))):
        a = math.sin(2 * math.pi * t / SEC + k * math.pi) * 0.35 + (0.45 if k == 0 else -0.45)
        x2 = ox + math.sin(a) * 900
        d.polygon([(ox, -10), (x2 - 90, H + 40), (x2 + 90, H + 40)], fill=col + (38,))
    d.ellipse((W * 0.18, H * 0.42, W * 0.82, H * 1.05), fill=(255, 90, 200, int(55 + 55 * pulse)))
    img.alpha_composite(light.filter(ImageFilter.GaussianBlur(26)))
    # 반짝이: 아래에서 위로 떠오르며 깜빡임(2초에 딱 한 바퀴 → 끊김 없이 반복)
    sp = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sp)
    for x, ph, r, col in SPARKS:
        p = (ph + t / SEC) % 1.0
        y = H * 1.02 - p * H * 0.9
        a = int(255 * math.sin(p * math.pi) * (0.55 + 0.45 * math.sin(2 * math.pi * (t / SEC * 2 + ph))))
        if a <= 0:
            continue
        rr = r * (0.7 + 0.3 * math.sin(p * 9))
        ds.ellipse((x - rr, y - rr, x + rr, y + rr), fill=col + (a,))
        ds.line((x - rr * 2.2, y, x + rr * 2.2, y), fill=col + (a // 2,), width=1)
        ds.line((x, y - rr * 2.2, x, y + rr * 2.2), fill=col + (a // 2,), width=1)
    img.alpha_composite(sp)
    img.alpha_composite(title_layer)
    # 손: 자기 박자에 '쿵' 커졌다가 돌아오며 살짝 기울어짐, 평소엔 천천히 둥실
    for (name, (cx, cy), col, sz, beat), (im, m) in zip(HANDS, hand_imgs):
        tb = (t - beat * BEAT) % SEC
        hit = math.exp(-tb * 9) if tb < 0.6 else 0.0
        s = 1 + 0.22 * hit
        ang = math.sin(2 * math.pi * (t / SEC) + beat) * 4 - 10 * hit
        bob = math.sin(2 * math.pi * (t / SEC) * 2 + beat * 1.7) * 4
        h2 = im.resize((round(im.width * s), round(im.height * s)), Image.BICUBIC).rotate(ang, Image.BICUBIC, expand=False)
        img.alpha_composite(h2, (round(cx - h2.width / 2), round(cy + bob - h2.height / 2)))
    # 마스코트: 박마다 통통(눌렸다 튀어오름)
    bp = (t % BEAT) / BEAT
    jump = math.sin(bp * math.pi) ** 1.5
    sx = 1 + 0.06 * math.exp(-bp * 10) - 0.02 * jump
    sy = 1 - 0.07 * math.exp(-bp * 10) + 0.03 * jump
    m2 = mascot.resize((round(mascot.width * sx), round(mascot.height * sy)), Image.BICUBIC)
    foot = 480 + mm  # 정지 표지의 발 위치(y=480) + 빛 여백
    img.alpha_composite(m2, (round(W / 2 - m2.width / 2), round(foot - m2.height - jump * 16)))
    return img.convert('RGB')


tmp = tempfile.mkdtemp()
for i in range(N):
    frame(i).save(f'{tmp}/f{i:03d}.png')
out = C.OUT + 'cover_630x500%s.gif' % L['suffix']
# itch.io 이미지 제한 3MB 안에 들도록: 색 수·디더링을 바꿔 가며 처음으로 2.9MB 아래가 되는 설정을 쓴다
for colors, dither in ((200, 'bayer:bayer_scale=4'), (160, 'bayer:bayer_scale=3'), (128, 'bayer:bayer_scale=2'), (96, 'bayer:bayer_scale=2')):
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', str(FPS), '-i', f'{tmp}/f%03d.png',
                    '-vf', f'split[a][b];[a]palettegen=max_colors={colors}:stats_mode=full[p];[b][p]paletteuse=dither={dither}:diff_mode=rectangle',
                    '-loop', '0', out], check=True)
    size = os.path.getsize(out)
    print(f'{colors} colors, {dither}: {size // 1024} KB')
    if size < 2.9 * 1024 * 1024:
        break
print(out, os.path.getsize(out) // 1024, 'KB')
