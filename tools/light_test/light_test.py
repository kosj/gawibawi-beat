#!/usr/bin/env python3
"""빛 보정(js/light-fix.js) 시험: 진짜 MediaPipe로 빛을 망가뜨린 장면을 동영상처럼 넣어, 보정 없이/있을 때 손 판정을 비교한다.

준비(한 번): python3 tools/light_test/light_test.py --fetch CACHE   # npm 패키지, 공식·빠른 모델, MediaPipe 시험 사진 8장
실행:        python3 tools/light_test/light_test.py --cache CACHE [--model fast|full]
필요: pip install playwright && playwright install chromium (CPU 방식으로 돈다. 장면마다 인식기를 새로 만들어 2코어 기계에서 약 25분)
결과(빠른 모델, 2026-12): README '빛이 나쁠 때' 참고. 보정이 원본보다 나쁘거나 손 없는 장면에서 가위바위보가 나오면 종료 코드 1.
"""
import argparse, collections, functools, http.server, io, json, os, subprocess, sys, tarfile, threading, urllib.request, zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
IMAGES = ['fist', 'victory', 'left_hands', 'right_hands', 'pointing_up', 'thumb_up', 'pointing_up_rotated']
CONDS = [['clean', 0], ['over', 3.6], ['over', 10], ['haze', 0.65], ['haze', 0.8], ['haze', 0.9], ['back', 0.12], ['back', 0.05], ['back', 0.025]]

ap = argparse.ArgumentParser()
ap.add_argument('--fetch', metavar='CACHE')
ap.add_argument('--cache')
ap.add_argument('--model', default='fast', choices=['fast', 'full'])
a = ap.parse_args()

if a.fetch:
    os.makedirs(os.path.join(a.fetch, 'img'), exist_ok=True)
    tgz = urllib.request.urlopen('https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.14.tgz').read()
    tarfile.open(fileobj=io.BytesIO(tgz)).extractall(a.fetch, filter='data')
    urllib.request.urlretrieve('https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', os.path.join(a.fetch, 'full.task'))
    for n in IMAGES:
        urllib.request.urlretrieve('https://storage.googleapis.com/mediapipe-assets/%s.jpg' % n, os.path.join(a.fetch, 'img', n + '.jpg'))
    print('ok', a.fetch); sys.exit(0)
if not a.cache: ap.error('--cache 또는 --fetch')

from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *x): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_address[1]
model = '/__mp/full.task' if a.model == 'full' else '/assets/models/hand_landmarker_lite.task'

def serve(route):
    path = route.request.url.split('/__mp/', 1)[1]
    f = os.path.join(a.cache, path)
    ct = 'text/javascript' if f.endswith('js') else 'application/wasm' if f.endswith('wasm') else 'image/jpeg' if f.endswith('jpg') else 'application/octet-stream'
    route.fulfill(status=200, body=open(f, 'rb').read(), headers={'content-type': ct})

with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.route('**/__mp/**', serve)
    pg.goto('http://127.0.0.1:%d/tools/light_test/light_test.html' % port); pg.wait_for_function('() => window.ready', timeout=60000)
    r = pg.evaluate('(x) => window.run(...x)', [model, IMAGES, CONDS, [1.0, 0.45]])
    b.close()
if errs: print('page errors', errs[:3])

tab = collections.defaultdict(lambda: [0, 0])
for row in r['rows']:
    t = tab[(row['kind'], row['level'], row['rescue'])]; t[0] += row['ok']; t[1] += row['n']
print('model', a.model, '| 장면마다 30프레임, 뒤 20프레임에서 맞게 판정한 비율')
print('%-11s %12s %12s' % ('condition', 'raw', 'LightRescue'))
worse = []
for kind, lv in CONDS:
    raw, res = tab[(kind, lv, False)], tab[(kind, lv, True)]
    print('%-11s %11.0f%% %11.0f%%' % ('%s %s' % (kind, lv), 100 * raw[0] / max(1, raw[1]), 100 * res[0] / max(1, res[1])))
    if res[0] < raw[0] - 0.02 * raw[1]: worse.append('%s %s' % (kind, lv))
fh = sum(n['falseHands'] for n in r['negs']); ft = sum(n['n'] for n in r['negs'])
fg = sum(n['falseGestures'] for n in r['negs'])
print('손 없는 장면(%d개 × 40프레임): 잘못 찾은 손 %d프레임, 그중 가위바위보로 판정 %d프레임' % (len(r['negs']), fh, fg))
if worse or fg:
    print('FAIL: 보정이 원본보다 나쁨 %s, 손 없는 장면 오판정 %d' % (worse, fg)); sys.exit(1)
print('OK')
