"""한글 글꼴을 게임 화면에 실제로 나오는 글자만 남겨 줄인다(첫 화면 내려받기 1MB → 약 0.25MB).

- 원본: assets/fonts/full/*.woff (그대로 둔다. 화면에 없는 글자, 예를 들어 사용자가 고른 곡 파일 이름이 나오면
  index.html의 'Jua Full' / 'Black Han Sans Full' 글꼴로 그 글자만 이어서 그린다. 필요할 때만 받는다)
- 결과: assets/fonts/jua.woff, assets/fonts/black-han-sans.woff
- 남기는 글자: 기본 라틴·라틴-1·문장부호·화살표·도형 + index.html과 js/*.js에 나오는 한글
- 화면 문구(i18n.js 등)에 새 한글을 넣었으면 이 스크립트를 다시 돌린다: python3 tools/subset_fonts.py
- 두 글꼴 모두 SIL OFL 1.1이고 예약 글꼴 이름이 없어, 줄인 파일도 같은 이름을 쓸 수 있다. 이름·라이선스 정보(name 표)는 모두 남긴다.
"""
import glob, os
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = ['jua.woff', 'black-han-sans.woff']

text = ''
for f in [os.path.join(ROOT, 'index.html')] + sorted(glob.glob(os.path.join(ROOT, 'js', '*.js'))):
    text += open(f, encoding='utf-8').read()
hangul = {ord(c) for c in text if '가' <= c <= '힣' or 'ㄱ' <= c <= 'ㆎ'}
ranges = [(0x20, 0x7E), (0xA0, 0xFF), (0x2000, 0x206F), (0x2190, 0x21FF), (0x2500, 0x25FF), (0x3000, 0x303F), (0xFF01, 0xFF5E)]
unicodes = set(hangul)
for a, b in ranges:
    unicodes.update(range(a, b + 1))

for name in FONTS:
    src = os.path.join(ROOT, 'assets', 'fonts', 'full', name)
    dst = os.path.join(ROOT, 'assets', 'fonts', name)
    opts = subset.Options()
    opts.name_IDs = ['*']; opts.name_languages = ['*']; opts.name_legacy = True
    opts.layout_features = ['*']; opts.notdef_outline = True; opts.flavor = 'woff'
    font = TTFont(src)
    sub = subset.Subsetter(opts); sub.populate(unicodes=unicodes); sub.subset(font)
    font.flavor = 'woff'; font.save(dst)
    print(f'{name}: {os.path.getsize(src) // 1024} KB -> {os.path.getsize(dst) // 1024} KB ({len(hangul)} Hangul)')
