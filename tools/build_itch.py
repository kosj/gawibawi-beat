#!/usr/bin/env python3
"""itch.io 업로드용 zip을 만든다.

사용법 (저장소 루트에서):  python3 tools/build_itch.py
결과물:                    dist/gawibawi-beat-itch.zip

게임에 필요한 파일(index.html, js/, assets/)만 담고, 개발용 파일(tools/, README 등)은 뺀다.
itch.io의 HTML5 ZIP 제한을 미리 검사한다:
  - 압축을 푼 파일 1,000개 이하
  - 파일 하나 200MB 이하, 전체 500MB 이하
  - 경로를 포함한 파일 이름 240자 이하
  - 루트에 index.html
"""
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'dist')
OUT = os.path.join(OUT_DIR, 'gawibawi-beat-itch.zip')

INCLUDE = ['index.html', 'js', 'assets', 'THIRD_PARTY_NOTICES.md']
SKIP_NAMES = {'.DS_Store', 'Thumbs.db', 'desktop.ini'}
LIMITS = {'files': 1000, 'file_mb': 200, 'total_mb': 500, 'path': 240}


def collect():
    files = []
    for entry in INCLUDE:
        full = os.path.join(ROOT, entry)
        if os.path.isfile(full):
            files.append(entry)
            continue
        for dirpath, dirnames, filenames in os.walk(full):
            dirnames[:] = sorted(d for d in dirnames if not d.startswith('.'))
            for name in sorted(filenames):
                if name in SKIP_NAMES or name.startswith('.'):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, name), ROOT)
                files.append(rel.replace(os.sep, '/'))
    return files


def main():
    files = collect()
    problems = []
    if 'index.html' not in files:
        problems.append('index.html이 없습니다.')
    if len(files) > LIMITS['files']:
        problems.append('파일이 %d개입니다(최대 %d개).' % (len(files), LIMITS['files']))
    total = 0
    for rel in files:
        size = os.path.getsize(os.path.join(ROOT, rel))
        total += size
        if size > LIMITS['file_mb'] * 1024 * 1024:
            problems.append('%s 가 %.1fMB입니다(파일 하나 최대 %dMB).' % (rel, size / 1048576, LIMITS['file_mb']))
        if len(rel) > LIMITS['path']:
            problems.append('%s 경로가 %d자입니다(최대 %d자).' % (rel, len(rel), LIMITS['path']))
    if total > LIMITS['total_mb'] * 1024 * 1024:
        problems.append('전체 %.1fMB입니다(최대 %dMB).' % (total / 1048576, LIMITS['total_mb']))
    if problems:
        print('itch.io 제한에 걸립니다:')
        for p in problems:
            print('  -', p)
        sys.exit(1)

    os.makedirs(OUT_DIR, exist_ok=True)
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in files:
            full = os.path.join(ROOT, rel)
            # mp3·jpg·png는 이미 압축된 형식이라 그대로 저장한다(다시 압축해도 작아지지 않는다)
            method = zipfile.ZIP_STORED if rel.lower().endswith(('.mp3', '.jpg', '.jpeg', '.png', '.webp', '.woff')) else zipfile.ZIP_DEFLATED
            z.write(full, rel, compress_type=method)

    print('만든 파일: %s' % os.path.relpath(OUT, ROOT))
    print('파일 %d개 · 압축 해제 %.1fMB · zip %.1fMB' % (len(files), total / 1048576, os.path.getsize(OUT) / 1048576))
    print('itch.io 제한 검사 통과 (파일 ≤%d개, 개별 ≤%dMB, 전체 ≤%dMB, 경로 ≤%d자)' % (
        LIMITS['files'], LIMITS['file_mb'], LIMITS['total_mb'], LIMITS['path']))


if __name__ == '__main__':
    main()
