// 가위바위비트! — 메인 게임 루프, 판정, 연출, 화면 전환
import { SONGS } from './songs-data.js';
import { analyze, toMono } from './analyzer.js';
import { buildChart, DIFFS, GESTURES, SCORE, rankOf, PRECISE_INPUT_SCALE } from './chart.js';
import { HandTracker, LaneInput, HAND_LINKS, cameraSupport } from './gesture.js';
import { AudioEngine } from './audio.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const cv = $('#stage');
const ctx = cv.getContext('2d');
const video = $('#cam');
const audio = new AudioEngine();
const input = new LaneInput();
let tracker = null;

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const settings = Object.assign({ offCam: 40, offKey: 0, speed: 1, music: 0.85, sfx: 0.7, cam: 0.7, hands: 'auto', delegate: 'auto', debug: false, gpuBroken: false }, LS.get('rpb.settings', {}));
if (settings.cam === 0.55) settings.cam = 0.7; // 예전 기본값은 너무 어두웠다
const best = LS.get('rpb.best', {});
const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto'); // 테스트·데모용 자동 연주: 1=정확, 2=사람처럼 흔들림

const PREROLL = 2.6;
const S = { screen: 'title', mode: null, songs: [], songIdx: 0, diff: 'easy', play: null, paused: false, readyHold: 0, one: false, noHandT: 0, triedCpu: false };
// 한 손 모드인가: 직접 고른 값이 우선, '자동'이면 폰을 세로로 들고 카메라로 할 때만 한 손
function isOneHand() {
  if (settings.hands === 1) return true;
  if (settings.hands === 2) return false;
  return S.mode === 'camera' && H > W * 1.15; // 세로 화면 = 손에 든 폰
}
window.__game = S;

// ───────────────────────── 이미지
const IMG = {};
for (const n of ['hand_rock', 'hand_scissors', 'hand_paper', 'mascot_idle', 'mascot_happy', 'mascot_sad']) {
  IMG[n] = new Image(); IMG[n].src = `assets/img/${n}.png`;
}
IMG.bg = new Image(); IMG.bg.src = 'assets/img/bg_stage.jpg';
const ok = (im) => im && im.complete && im.naturalWidth > 0;

// ───────────────────────── 화면·레이아웃
let W = 0, H = 0, DPR = 1, L = null;
const noteSprites = {};
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  layout();
}
function layout() {
  const R = Math.max(24, Math.min(58, Math.min(W, H) * 0.075));
  const touch = S.mode !== 'camera';
  const padH = Math.min(104, Math.max(64, W * 0.17)) + 22;
  const one = S.play ? S.play.one : false;
  const off = one ? 0 : touch ? Math.min(W * 0.26, 340) : W * 0.26;
  L = {
    R, n: one ? 1 : 2, laneX: [W / 2 - off, W / 2 + off], laneW: R * 2.7,
    judgeY: touch ? H - padH - R * 1.7 : H * 0.74,
    spawnY: -R * 1.5,
  };
  buildNoteSprites();
}
function buildNoteSprites() {
  const R = L.R, sz = Math.ceil(R * 3.2 * DPR);
  for (const k of Object.keys(GESTURES)) {
    const c = document.createElement('canvas'); c.width = c.height = sz;
    const g = c.getContext('2d'); g.scale(DPR, DPR);
    const m = R * 1.6, col = GESTURES[k].color;
    let gr = g.createRadialGradient(m, m, R * 0.7, m, m, R * 1.6);
    gr.addColorStop(0, col + 'aa'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, R * 1.6, 0, 7); g.fill();
    gr = g.createRadialGradient(m, m - R * 0.3, R * 0.1, m, m, R);
    gr.addColorStop(0, '#3a2670'); gr.addColorStop(1, '#140a33');
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, R, 0, 7); g.fill();
    g.lineWidth = R * 0.16; g.strokeStyle = col; g.stroke();
    g.lineWidth = R * 0.04; g.strokeStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(m, m, R * 0.86, 0, 7); g.stroke();
    const im = IMG[GESTURES[k].img];
    if (ok(im)) g.drawImage(im, m - R * 0.78, m - R * 0.78, R * 1.56, R * 1.56);
    noteSprites[k] = c;
  }
}
window.addEventListener('resize', resize);
Object.values(IMG).forEach((im) => im.addEventListener('load', () => L && buildNoteSprites()));

function show(name) {
  S.screen = name;
  document.body.dataset.screen = name;
  $$('.screen').forEach((e) => e.classList.toggle('on', e.id === 'scr-' + name));
  $('#hud').classList.toggle('on', name === 'play' || name === 'pause');
  $('#pad').classList.toggle('on', S.mode !== 'camera' && (name === 'play' || name === 'pause'));
  layout();
}
let toastT = 0;
function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastT); if (ms) toastT = setTimeout(() => el.classList.remove('on'), ms);
}
const hideToast = () => $('#toast').classList.remove('on');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ───────────────────────── 곡 목록
async function initSongs() {
  S.songs = [];
  for (const s of SONGS) {
    if (s.analysis) { const song = { ...s, charts: {} }; buildCharts(song); S.songs.push(song); continue; }
    if (!s.optional) continue;
    // 선택 곡(VARCO 음원 등)은 파일이 실제로 있을 때만 목록에 올린다
    const there = await fetch(s.file, { method: 'HEAD' })
      .then((r) => r.ok && !(r.headers.get('content-type') || '').includes('text/html')).catch(() => false);
    if (there) S.songs.push({ ...s, charts: {} });
  }
  S.songs.push({ id: 'custom', title: '내 음악 불러오기', artist: '음악 파일을 고르면 채보를 자동으로 만듭니다', jacket: 'assets/img/jk_custom.jpg', custom: true, charts: {} });
  renderSongs();
}
function renderSongs() {
  const box = $('#songs'); box.innerHTML = '';
  S.songs.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'song' + (i === S.songIdx ? ' sel' : '');
    b.innerHTML = `<img src="${s.jacket}" alt=""><div class="t"></div><div class="a"></div>`;
    b.querySelector('.t').textContent = s.title; b.querySelector('.a').textContent = s.artist;
    b.onclick = () => { audio.ensure(); audio.ui(); selectSong(i); };
    box.appendChild(b);
  });
  renderDetail();
}
async function selectSong(i) {
  S.songIdx = i;
  $$('.song').forEach((e, j) => e.classList.toggle('sel', j === i));
  $$('.song')[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  const s = S.songs[i];
  renderDetail();
  if (s.custom && !s.fileData) { $('#file').click(); return; }
  if (!s.stats) { try { await ensureSong(s); } catch (e) { toast('곡을 불러오지 못했습니다: ' + e.message); } renderDetail(); }
}
function renderDetail() {
  const s = S.songs[S.songIdx]; if (!s) return;
  S.one = isOneHand();
  $('#d-name').textContent = s.title;
  const an = s.analysis;
  $('#d-meta').textContent = an ? `${s.artist} · ${Math.round(an.bpm)} BPM · ${fmtTime(an.duration)}` : s.artist;
  const box = $('#diffs'); box.innerHTML = '';
  for (const k of ['easy', 'normal', 'hard']) {
    const D = DIFFS[k], st = (S.one ? s.stats1 : s.stats) && (S.one ? s.stats1 : s.stats)[k];
    const b = document.createElement('button');
    b.className = 'diff' + (k === S.diff ? ' sel' : ''); b.style.setProperty('--c', D.color);
    b.innerHTML = `<b>${D.label}</b><span class="lv">Lv.${st ? st.level : '?'}</span><i>${D.ko}${st ? ` · 노트 ${st.notes}` : ''}</i>`;
    b.onclick = () => { S.diff = k; audio.ensure(); audio.ui(); renderDetail(); };
    box.appendChild(b);
  }
  $$('#hands button').forEach((b) => b.classList.toggle('sel', (b.dataset.h === '1') === S.one));
  const rec = best[s.id + ':' + S.diff + (S.one ? ':1' : '')];
  $('#best').textContent = rec ? `최고 기록  ${rec.score.toLocaleString()}점 · ${rec.rank} · 최대 ${rec.combo}콤보` : (s.custom && !s.fileData ? '카드를 눌러 음악 파일을 고르세요' : '아직 기록이 없습니다');
  $('#btn-go').disabled = !!(s.custom && !s.fileData);
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

async function ensureSong(s) {
  if (!s.buffer) {
    toast('곡을 불러오는 중…', 0);
    const ab = s.fileData || await (await fetch(s.file)).arrayBuffer();
    s.buffer = await audio.decode(ab.slice(0));
  }
  if (!s.analysis) {
    toast('박자를 분석하는 중…', 0); await nextFrame();
    s.analysis = analyze(toMono(s.buffer), s.buffer.sampleRate, { bpmHint: s.bpmHint });
  }
  if (!s.charts.easy) buildCharts(s);
  hideToast();
}
// 양손용(charts)과 한 손용(charts1) 채보를 모두 만든다
function buildCharts(s) {
  s.charts = {}; s.charts1 = {}; s.stats = {}; s.stats1 = {};
  for (const k of ['easy', 'normal', 'hard']) {
    const c = buildChart(s.analysis, k, s.id), c1 = buildChart(s.analysis, k, s.id, { oneHand: true });
    s.charts[k] = c; s.stats[k] = { level: c.level, notes: c.notes.length };
    s.charts1[k] = c1; s.stats1[k] = { level: c1.level, notes: c1.notes.length };
  }
}
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const s = S.songs.find((x) => x.custom);
  s.fileData = await f.arrayBuffer();
  s.title = f.name.replace(/\.[^.]+$/, ''); s.artist = '내 음악 · 자동 생성 채보';
  s.id = 'custom:' + f.name; s.buffer = null; s.analysis = null; s.charts = {}; s.charts1 = {}; s.stats = null; s.stats1 = null;
  renderSongs();
  try {
    await ensureSong(s);
    if (s.charts.easy.notes.length < 8) toast('박자를 찾기 어려운 곡입니다. 비트가 뚜렷한 곡을 권합니다.', 4000);
  } catch (err) { s.fileData = null; toast('이 파일은 재생할 수 없습니다.'); }
  renderSongs();
  e.target.value = '';
});

// ───────────────────────── 카메라
const CAM_HELP = {
  embedded: '이 화면은 다른 페이지 안에 끼워진 <b>미리보기</b>라서 브라우저가 카메라를 막습니다. 그래서 권한 창도 뜨지 않습니다. 배포한 사이트 주소를 브라우저에서 직접 열면 카메라 모드가 동작합니다.',
  insecure: '카메라는 <b>https://</b> 주소(또는 localhost)에서만 켤 수 있습니다. 지금 주소는 ' + location.origin + ' 입니다.',
  unsupported: '이 브라우저에서는 카메라를 쓸 수 없습니다. 메신저·SNS 앱 안에서 열린 화면이라면 <b>Chrome이나 Safari로 열기</b>를 선택해 주세요.',
  NotAllowedError: '카메라 권한이 <b>차단</b>되어 있습니다. 권한 창이 뜨지 않았다면 예전에 차단했거나, 기기 설정에서 이 브라우저의 카메라가 꺼져 있는 것입니다. 주소창 왼쪽의 사이트 설정에서 카메라를 "허용"으로 바꾼 뒤 다시 시도하세요.',
  NotFoundError: '연결된 카메라를 찾지 못했습니다. 카메라가 달린 기기인지, 외장 카메라가 꽂혀 있는지 확인하세요.',
  NotReadableError: '카메라가 켜지지 않습니다. 화상회의 같은 <b>다른 앱이 카메라를 쓰는 중</b>인지 확인하세요.',
  library: '손 인식 프로그램을 내려받지 못했습니다(cdn.jsdelivr.net). 인터넷 연결이나 광고 차단 확장 프로그램을 확인하세요.',
  model: '손 인식 모델을 내려받거나 시작하지 못했습니다(storage.googleapis.com). 인터넷 연결을 확인하고 다시 시도하세요.',
};
function camStep(stage, failed) {
  const order = ['camera', 'library', 'model', 'check', 'ready'], k = order.indexOf(stage);
  $$('#cam-steps li').forEach((li) => {
    const i = order.indexOf(li.dataset.st);
    li.className = i < k ? 'done' : i === k ? (failed ? 'fail' : 'doing') : '';
  });
  if (!failed) {
    $('#cam-msg').innerHTML = stage === 'camera' ? '브라우저가 카메라 사용을 물으면 <b>허용</b>을 눌러 주세요.' : stage === 'ready' ? '준비 완료!' : stage === 'check' ? '이 기기에서 손 인식이 되는지 확인하는 중…' : '처음 한 번만 내려받습니다. 잠시만요…';
    $('#cam-raw').textContent = '';
    $('#cam-actions').hidden = true;
  }
}
let camBusy = false;
async function initCamera() {
  if (tracker) return true;
  if (camBusy) return false;
  camBusy = true;
  show('camsetup'); camStep('camera');
  const t = new HandTracker(video);
  try {
    await t.init((st) => camStep(st), { delegate: settings.delegate === 'CPU' || settings.gpuBroken ? 'CPU' : 'GPU', numHands: isOneHand() ? 1 : 2 });
    if (t.gpuBroken && !settings.gpuBroken) { settings.gpuBroken = true; LS.set('rpb.settings', settings); } // 다음부터는 바로 CPU 방식
  } catch (e) {
    t.destroy();
    camStep(e.stage || 'camera', true);
    $('#cam-msg').innerHTML = CAM_HELP[e.name] || CAM_HELP[e.stage] || '카메라를 시작하지 못했습니다.';
    $('#cam-raw').textContent = `(${e.stage || '?'} · ${e.name} · ${e.message})`;
    $('#cam-actions').hidden = false;
    camBusy = false;
    return false;
  }
  tracker = S.tracker = t;
  tracker.onFrame = (hands, capT) => {
    const P = S.play;
    const t2 = P && !S.paused ? audio.songTimeAt(capT) - settings.offCam / 1000 : capT / 1000;
    const now = capT / 1000;
    // 처리 속도가 느린 기기는 1프레임만 보여도 확정한다(2프레임을 기다리면 반응이 너무 늦다)
    const confirm = tracker.fps && tracker.fps < 18 ? 1 : 2;
    const one = P ? P.one : S.one;
    if (one) {
      // 한 손 모드: 보이는 손 하나만 쓴다(동작이 잡힌 손 우선). 손이 어느 쪽에 있든 상관없다
      feedLane(0, hands.find((x) => x.g) || hands[0], t2, now, confirm);
      input.feed(1, null, t2, 1);
    } else {
      for (let lane = 0; lane < 2; lane++) feedLane(lane, hands.find((x) => x.lane === lane), t2, now, confirm);
    }
  };
  tracker.start();
  camBusy = false;
  return true;
}
// 손을 잠깐(0.25초 이내) 놓쳐도 직전 동작을 유지한다 — 빠르게 움직일 때 추적이 끊겨도 판정이 이어지게
const camLast = [{ g: null, at: -9 }, { g: null, at: -9 }];
function feedLane(lane, h, t2, now, confirm) {
  let g = h ? h.g : null;
  if (h) { camLast[lane].g = h.g; camLast[lane].at = now; }
  else if (now - camLast[lane].at < 0.25) g = camLast[lane].g;
  input.feed(lane, g, t2, confirm);
}
// 카메라 상태 칩: 켜졌는지, 초당 몇 장 처리하는지, 손이 몇 개 보이는지 항상 보여 준다
let chipT = 0;
function updateChip(dt) {
  chipT -= dt; if (chipT > 0) return; chipT = 0.25;
  const el = $('#camchip');
  const on = S.mode === 'camera' && tracker && ['select', 'ready', 'play', 'pause'].includes(S.screen);
  el.hidden = !on; if (!on) return;
  const stalled = performance.now() - tracker.lastFrameAt > 1500;
  const n = tracker.hands.length;
  const clipped = tracker.hands.some((h) => h.clipped);
  el.dataset.state = stalled ? 'bad' : n && !clipped ? 'ok' : 'warn';
  let txt = stalled ? '● 카메라 영상이 멈췄어요' + (tracker.lastError ? ' (' + tracker.lastError.slice(0, 40) + ')' : '')
    : `● 카메라 켜짐 · ${Math.round(tracker.fps)}fps · ` + (clipped ? '손이 잘려요, 조금 멀리' : n ? `손 ${n}개 인식 중` : '손이 안 보여요');
  if (settings.debug) txt += ` · ${tracker.delegate} · 지연 ${Math.round(tracker.latency)}ms · ${video.videoWidth}×${video.videoHeight} · 검출 ${tracker.detections}/${tracker.framesSince} · 진단 ${['GPU', 'CPU'].filter((k) => k in tracker.selfTest).map((k) => k + (tracker.selfTest[k] ? '✓' : tracker.selfTest[k] === false ? '✗' : '?')).join(' ') || '-'}`;
  el.textContent = txt;
  if (S.screen === 'ready') {
    const nm = (g) => (g ? GESTURES[g].name : '–');
    $('#ready-status').textContent = stalled ? '카메라 영상이 들어오지 않습니다.'
      : !n ? '손 전체가 화면에 보이게 해 주세요'
      : clipped ? '손이 화면 밖으로 잘렸어요. 카메라에서 조금 더 멀리 해 주세요'
      : S.one ? `인식된 동작: ${nm(input.stable[0])}` : `왼손: ${nm(input.stable[0])} · 오른손: ${nm(input.stable[1])}`;
  }
}
// 영상 정규좌표(거울 반전됨) → 캔버스 좌표.
// 보통은 화면을 꽉 채우지만(cover), 그러면 영상이 많이 잘리는 화면(세로로 든 폰 등)에서는
// 카메라에 찍히는 전체가 보이도록(contain) 맞춘다 — 손이 실제로 화면 안에 있는지 눈으로 확인할 수 있어야 한다.
function camRect() {
  const vw = video.videoWidth || 4, vh = video.videoHeight || 3;
  const cover = Math.max(W / vw, H / vh), contain = Math.min(W / vw, H / vh);
  const cropX = 1 - W / (vw * cover), cropY = 1 - H / (vh * cover);
  const fit = cropX > 0.12 || cropY > 0.3;
  const sc = fit ? contain : cover, w = vw * sc, h = vh * sc;
  return { x: (W - w) / 2, y: fit ? Math.max(0, (H - h) * 0.28) : (H - h) / 2, w, h, fit };
}

// ───────────────────────── 입력(키보드·터치)
const KEYS = { KeyA: [0, 'R'], KeyS: [0, 'S'], KeyD: [0, 'P'], KeyJ: [1, 'R'], KeyK: [1, 'S'], KeyL: [1, 'P'] };
const inTime = (ts) => (S.play && !S.paused ? audio.songTimeAt(ts) - settings.offKey / 1000 : performance.now() / 1000);
function keyEl(lane, g) { return $(`#pad .side[data-lane="${lane}"] .key[data-g="${g}"]`); }
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || (e.code === 'Space' && (S.screen === 'play' || S.screen === 'pause'))) { e.preventDefault(); togglePause(); return; }
  const k = KEYS[e.code]; if (!k || e.repeat) return;
  if (S.mode === 'camera' && S.screen === 'play') return;
  input.press(k[0], k[1], inTime(e.timeStamp)); keyEl(k[0], k[1])?.classList.add('down');
});
window.addEventListener('keyup', (e) => {
  const k = KEYS[e.code]; if (!k) return;
  input.release(k[0], k[1], inTime(e.timeStamp)); keyEl(k[0], k[1])?.classList.remove('down');
});
$$('#pad .key').forEach((el) => {
  const lane = +el.parentElement.dataset.lane, g = el.dataset.g;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) {} input.press(lane, g, inTime(e.timeStamp)); el.classList.add('down'); });
  const up = (e) => { input.release(lane, g, inTime(e.timeStamp)); el.classList.remove('down'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
});

// ───────────────────────── 이펙트
const FX = { rings: [], parts: [], texts: [], flash: [0, 0], shake: 0, banner: null };
function burst(x, y, color, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (120 + Math.random() * 320) * power;
    FX.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0.5 + Math.random() * 0.4, age: 0, color, r: 2 + Math.random() * 4, star: Math.random() < 0.3 });
  }
  if (FX.parts.length > 500) FX.parts.splice(0, FX.parts.length - 500);
}
function ring(x, y, color, size = 1) { FX.rings.push({ x, y, color, age: 0, life: 0.45, size }); }
function floatText(x, y, txt, color, size = 1, sub = '') { FX.texts.push({ x, y, txt, color, age: 0, life: 0.7, size, sub }); }
function confetti() {
  const cols = ['#ff5c7a', '#ffd23f', '#35e0ff', '#8b5cff', '#fff'];
  for (let i = 0; i < 90; i++) {
    const left = i % 2 === 0;
    FX.parts.push({ x: left ? 0 : W, y: H * 0.7, vx: (left ? 1 : -1) * (200 + Math.random() * 500), vy: -400 - Math.random() * 500, life: 1.6 + Math.random(), age: 0, color: cols[i % 5], r: 3 + Math.random() * 4, star: i % 3 === 0, grav: 700 });
  }
}

// ───────────────────────── 플레이
const JUDGE_UI = {
  perfect: { txt: 'PERFECT', color: '#ffe27a' },
  great: { txt: 'GREAT', color: '#7dffb0' },
  good: { txt: 'GOOD', color: '#7fd6ff' },
  miss: { txt: 'MISS', color: '#ff8fa3' },
};
const MILESTONES = [10, 25, 50, 100, 150, 200, 300];

function startPlay(song, diffKey, opts = {}) {
  const D = DIFFS[diffKey];
  const one = !opts.calib && S.one;
  const chart = opts.chart || (one ? song.charts1 : song.charts)[diffKey];
  const precise = S.mode !== 'camera';
  if (tracker) tracker.setNumHands(one ? 1 : 2);
  const scale = precise ? PRECISE_INPUT_SCALE : 1;
  const notes = chart.notes.map((n) => ({ ...n, state: 0, heldAcc: 0, heldLane: n.lane }));
  const last = notes.length ? notes[notes.length - 1] : { t: 0, dur: 0 };
  const dur = song.analysis.duration;
  S.play = {
    song, D, chart, notes, head: 0, calib: !!opts.calib, one,
    free: !!(D.laneFree || one || opts.calib),  // 어느 손(레인)으로 해도 인정
    catchJudge: precise ? 'good' : 'great',     // 미리 동작을 만들어 들고 있었을 때의 판정(카메라는 후하게)
    win: opts.calib ? [0.06, 0.14, 0.45] : D.win.map((w) => (w / 1000) * scale),
    approach: D.approach / settings.speed,
    slack: precise ? 0.03 : 0.2,              // 카메라 입력은 늦게 도착하므로 미스 확정을 조금 기다린다
    grace: precise ? 0.1 : 0.45,
    total: Math.max(1, chart.judgments), gaugeUnit: 50 / (SCORE.gauge.fillAt * Math.max(1, chart.judgments)), acc: 0, combo: 0, maxCombo: 0,
    counts: { perfect: 0, great: 0, good: 0, miss: 0 }, gauge: SCORE.gauge.start, errs: [],
    t: -PREROLL, beatIdx: 0, pulse: 0, comboPunch: 0, shownScore: 0,
    mascot: 'idle', mascotT: 0, countStep: 4, endAt: Math.min(dur, last.t + last.dur + 2.0), ended: false, endT: 0,
    autoIdx: 0, autoRel: [], laneG: [null, null],
  };
  input.reset();
  FX.rings.length = FX.parts.length = FX.texts.length = 0; FX.banner = null;
  S.paused = false;
  audio.setVolumes(settings.music, settings.sfx);
  audio.start(opts.calib ? null : song.buffer, PREROLL);
  show('play');
}

function score(P) {
  return Math.round(SCORE.max * (SCORE.accShare * (P.acc / P.total) + (1 - SCORE.accShare) * (P.maxCombo / P.total)));
}

function applyJudge(n, judge, err, lane) {
  const P = S.play, G = SCORE.gauge;
  P.counts[judge]++;
  const x = L.laneX[n.lane], y = L.judgeY, col = GESTURES[n.g].color;
  if (judge === 'miss') {
    if (P.combo >= 10) FX.shake = 0.25;
    P.combo = 0; P.gauge = Math.max(0, P.gauge - P.gaugeUnit * P.D.missMult);
    P.mascot = 'sad'; P.mascotT = 0.9;
    FX.flash[n.lane] = -1;
    floatText(x, y - L.R * 2, 'MISS', JUDGE_UI.miss.color, 0.9);
    audio.miss();
    return;
  }
  P.acc += SCORE.weight[judge];
  P.combo++; P.maxCombo = Math.max(P.maxCombo, P.combo); P.comboPunch = 1;
  P.gauge = Math.min(100, P.gauge + P.gaugeUnit * G[judge]);
  if (err !== null) P.errs.push(err);
  const ui = JUDGE_UI[judge];
  const sub = err !== null && judge !== 'perfect' ? (err < 0 ? '빠름' : '느림') : '';
  floatText(x, y - L.R * 2, ui.txt, ui.color, judge === 'perfect' ? 1.15 : 1, sub);
  ring(x, y, col, judge === 'perfect' ? 1.4 : 1);
  burst(x, y, col, judge === 'perfect' ? 18 : judge === 'great' ? 10 : 5, judge === 'perfect' ? 1.2 : 0.8);
  if (judge === 'perfect') burst(x, y, '#ffffff', 5, 1.4);
  FX.flash[n.lane] = 1;
  // 카메라 모드: 실제 손 위치에서도 터뜨린다
  if (tracker && S.mode === 'camera') {
    const h = P.one ? tracker.hands[0] : tracker.hands.find((v) => v.lane === lane);
    if (h) { const r = camRect(); ring(r.x + h.cx * r.w, r.y + h.cy * r.h, col, 1.2); }
  }
  audio.hit(n.g, judge);
  if (P.mascotT <= 0 || P.mascot !== 'sad') { P.mascot = P.combo >= 10 ? 'happy' : 'idle'; }
  if (MILESTONES.includes(P.combo)) {
    FX.banner = { txt: `${P.combo} COMBO!`, age: 0, life: 1.3 };
    audio.milestone(MILESTONES.indexOf(P.combo)); confetti();
    P.mascot = 'happy'; P.mascotT = 1.2;
  }
}

function onOnset(lane, g, t) {
  const P = S.play;
  if (S.screen === 'ready') { markCheck(g); return; }
  if (!P || P.ended || S.paused) return;
  const w = P.win[2];
  for (let i = P.head; i < P.notes.length; i++) {
    const n = P.notes[i];
    if (n.t - t > w) break;
    if (n.state !== 0 || n.g !== g) continue;
    if (!P.free && n.lane !== lane) continue;
    const err = t - n.t, a = Math.abs(err);
    if (a > w) continue;
    const judge = a <= P.win[0] ? 'perfect' : a <= P.win[1] ? 'great' : 'good';
    n.heldLane = lane;
    n.state = n.dur > 0 ? 3 : 4;
    applyJudge(n, judge, err, lane);
    return;
  }
}
input.onOnset = onOnset;

function updatePlay(dt) {
  const P = S.play;
  const t = (P.t = audio.now());
  const an = P.song.analysis;

  // 카운트다운 소리
  const step = t < 0 ? Math.ceil(-t / 0.6) : 0;
  if (step < P.countStep && step <= 3) { P.countStep = step; audio.count(step === 0); }

  // 박자 펄스(+보정 모드 메트로놈)
  while (P.beatIdx < an.beats.length && an.beats[P.beatIdx] <= t + (P.calib ? 0.12 : 0)) {
    if (P.calib) audio.clickAt(an.beats[P.beatIdx], P.beatIdx % 4 === 0);
    else P.pulse = 1;
    P.beatIdx++;
  }
  if (P.calib) { const ph = ((t % an.period) + an.period) % an.period; if (ph < dt) P.pulse = 1; }
  P.pulse = Math.max(0, P.pulse - dt * 4.5);
  P.comboPunch = Math.max(0, P.comboPunch - dt * 6);
  if (P.mascotT > 0) { P.mascotT -= dt; if (P.mascotT <= 0) P.mascot = P.combo >= 10 ? 'happy' : 'idle'; }

  // 자동 연주(테스트·데모)
  if (AUTO) {
    while (P.autoIdx < P.notes.length) {
      const n = P.notes[P.autoIdx];
      if (n.jit === undefined) n.jit = AUTO === '2' ? (Math.random() + Math.random() + Math.random() - 1.5) * 0.11 : 0;
      if (t < n.t + n.jit) break;
      if (!(AUTO === '2' && Math.random() < 0.06)) {
        input.press(n.lane, n.g, n.t + n.jit);
        P.autoRel.push({ lane: n.lane, g: n.g, at: n.t + n.jit + Math.max(0.09, n.dur + 0.04) });
      }
      P.autoIdx++;
    }
    P.autoRel = P.autoRel.filter((r) => { if (t >= r.at) { input.release(r.lane, r.g, r.at); return false; } return true; });
  }

  // 노트 상태 갱신
  while (P.head < P.notes.length && P.notes[P.head].state >= 4) P.head++;
  for (let i = P.head; i < P.notes.length; i++) {
    const n = P.notes[i];
    if (n.t - t > 0.05) break;
    if (n.state === 0) {
      // 유지 판정: 노트가 오기 전부터 같은 동작을 들고 있었으면 인정(카메라 GREAT, 터치 GOOD)
      if (t >= n.t) {
        const lanes = P.free ? [0, 1] : [n.lane];
        for (const l of lanes) {
          if (input.stable[l] === n.g && input.since[l] <= n.t - P.win[2]) {
            n.heldLane = l; n.state = n.dur > 0 ? 3 : 4;
            applyJudge(n, P.catchJudge, null, l);
            break;
          }
        }
      }
      if (n.state === 0 && t > n.t + P.win[2] + P.slack) {
        n.state = 5; applyJudge(n, 'miss', null, n.lane);
        if (n.dur > 0) { P.counts.miss++; } // 홀드는 머리+꼬리 두 번의 판정
      }
    } else if (n.state === 3) {
      const held = P.free ? input.holding(0, n.g, t, P.grace) || input.holding(1, n.g, t, P.grace) : input.holding(n.heldLane, n.g, t, P.grace);
      if (t <= n.t + n.dur && held) {
        n.heldAcc += dt;
        if (Math.random() < 0.5) burst(L.laneX[n.lane] + (Math.random() - 0.5) * L.R, L.judgeY, GESTURES[n.g].color, 1, 0.5);
      }
      if (t >= n.t + n.dur) {
        const ratio = n.heldAcc / Math.max(0.2, n.dur - Math.max(0, 0.1));
        n.state = 4;
        applyJudge(n, ratio >= 0.8 ? 'perfect' : ratio >= 0.6 ? 'great' : ratio >= 0.35 ? 'good' : 'miss', null, n.heldLane);
      }
    }
  }

  if (!P.ended && t >= P.endAt) finishPlay();
  if (P.ended) { P.endT += dt; if (P.endT > 1.9) showResult(); }
}

function finishPlay() {
  const P = S.play; P.ended = true; P.endT = 0;
  // 남은 노트는 미스 처리
  for (const n of P.notes) if (n.state === 0) { n.state = 5; P.counts.miss += n.dur > 0 ? 2 : 1; } else if (n.state === 3) { n.state = 5; P.counts.miss++; }
  if (P.calib) return;
  const fc = P.counts.miss === 0 && P.notes.length > 0;
  const clear = P.gauge >= SCORE.gauge.clear;
  FX.banner = { txt: fc ? 'FULL COMBO!!' : clear ? 'CLEAR!' : '아쉬워요…', age: 0, life: 1.9, big: true };
  if (fc || clear) { confetti(); P.mascot = 'happy'; } else P.mascot = 'sad';
  P.mascotT = 9;
}

function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }

function showResult() {
  const P = S.play; if (!P) return;
  audio.stop();
  if (P.calib) {
    const key = P.calibKey;
    if (P.errs.length >= 6) {
      const d = Math.round(median(P.errs) * 1000 / 5) * 5;
      settings[key] = Math.max(-100, Math.min(300, settings[key] + d));
      LS.set('rpb.settings', settings);
      $('#set-msg').textContent = `보정 완료: ${d >= 0 ? '+' : ''}${d}ms 적용 (현재 ${settings[key]}ms)`;
    } else $('#set-msg').textContent = '입력이 부족해 보정하지 못했습니다. 메트로놈에 맞춰 다시 해 보세요.';
    S.play = null; S.mode = S.prevMode; openSettings();
    return;
  }
  const sc = score(P), rank = rankOf(sc);
  const key = P.song.id + ':' + P.D.key + (P.one ? ':1' : '');
  if (!AUTO && (!best[key] || best[key].score < sc)) { best[key] = { score: sc, rank, combo: P.maxCombo }; LS.set('rpb.best', best); }
  const clear = P.gauge >= SCORE.gauge.clear, fc = P.counts.miss === 0;
  $('#r-banner').textContent = fc ? 'FULL COMBO!!' : clear ? 'STAGE CLEAR' : 'STAGE FAILED';
  $('#r-song').textContent = `${P.song.title} · ${P.D.label} Lv.${P.chart.level}${P.one ? ' · 한 손' : ''}`;
  $('#r-rank').textContent = rank;
  $('#r-masc').src = `assets/img/mascot_${clear ? 'happy' : 'sad'}.png`;
  $('#r-p').textContent = P.counts.perfect; $('#r-g').textContent = P.counts.great; $('#r-o').textContent = P.counts.good; $('#r-m').textContent = P.counts.miss;
  const mean = P.errs.length ? P.errs.reduce((a, b) => a + b, 0) / P.errs.length : 0;
  const ms = Math.round(mean * 1000);
  const accPct = ((P.acc / P.total) * 100).toFixed(1);
  $('#r-extra').textContent = `최대 ${P.maxCombo}콤보 · 정확도 ${accPct}% · 그루브 게이지 ${Math.round(P.gauge)}%` + (P.errs.length >= 8 ? ` · 타이밍 평균 ${Math.abs(ms)}ms ${ms < 0 ? '빠름' : '느림'}` : '');
  const ab = $('#btn-apply-offset');
  ab.hidden = !(P.errs.length >= 10 && Math.abs(ms) >= 25);
  ab.onclick = () => {
    const k = S.mode === 'camera' ? 'offCam' : 'offKey';
    settings[k] = Math.max(-100, Math.min(300, settings[k] + Math.round(ms / 5) * 5)); LS.set('rpb.settings', settings);
    ab.hidden = true; toast(`판정 보정을 ${settings[k]}ms로 맞췄습니다.`);
  };
  // 점수 카운트업
  const el = $('#r-score'); const t0 = performance.now();
  const tick = () => { const p = Math.min(1, (performance.now() - t0) / 900); el.textContent = Math.round(sc * (1 - (1 - p) ** 3)).toLocaleString(); if (p < 1 && S.screen === 'result') requestAnimationFrame(tick); };
  S.lastPlay = { song: P.song, diff: P.D.key, score: sc, rank, counts: P.counts, maxCombo: P.maxCombo };
  S.play = null;
  show('result');
  tick();
  // 애니메이션 재시작
  const rk = $('#r-rank'); rk.style.animation = 'none'; void rk.offsetWidth; rk.style.animation = '';
  setTimeout(() => S.screen === 'result' && audio.fanfare(clear), 500);
}

function togglePause() {
  if (S.screen === 'play' && S.play && !S.play.ended) { S.paused = true; audio.pause(); show('pause'); }
  else if (S.screen === 'pause') { S.paused = false; input.reset(); audio.resume(); show('play'); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && S.screen === 'play') togglePause(); });

// ───────────────────────── 준비 화면(동작 확인)
function markCheck(g) { const el = $(`.chk[data-g="${g}"]`); if (el) { el.classList.add('ok'); audio.hit(g, 'great'); } }
function enterReady() {
  $$('.chk').forEach((e) => e.classList.remove('ok'));
  S.readyHold = 0; S.noHandT = 0; input.reset();
  S.one = isOneHand();
  const cam = S.mode === 'camera';
  if (cam && tracker) tracker.setNumHands(S.one ? 1 : 2);
  const free = S.one || DIFFS[S.diff].laneFree;
  $('#ready-title').textContent = cam ? '손이 보이나요? 동작을 해 보세요' : '카드를 하나씩 눌러 보세요';
  $('#ready-tip').textContent = cam
    ? (S.one
      ? '한 손 모드입니다. 손바닥을 카메라 쪽으로 하고, 손 전체가 화면에 들어오도록 카메라에서 한 뼘 반(30cm) 넘게 떨어뜨려 주세요. 밝은 곳일수록 잘 잡힙니다. '
      : `양손 모드입니다. 폰을 세워 두고 팔 길이만큼 떨어져 양손을 화면 좌우에 들어 주세요. ${free ? '쉬움은 아무 손으로 해도 됩니다. ' : '왼쪽 노트는 왼손, 오른쪽 노트는 오른손입니다. '}`)
      + '보(✋)를 1초간 들고 있으면 시작합니다.'
    : `게임에서는 화면 아래 버튼이나 키보드(왼손 A·S·D / 오른손 J·K·L)로 연주합니다. ${free ? '어느 쪽 버튼이든 인정됩니다.' : '왼쪽 노트는 왼쪽 버튼, 오른쪽 노트는 오른쪽 버튼입니다.'}`;
  $$('.chk kbd').forEach((e) => (e.style.display = cam ? 'none' : ''));
  $('#ready-bar').style.display = cam ? '' : 'none';
  $('#ready-status').style.display = cam ? '' : 'none';
  $('#scr-ready').style.justifyContent = cam ? 'flex-end' : 'center';
  $('#scr-ready').classList.toggle('cam', cam);
  show('ready');
}
$$('.chk').forEach((el) => el.addEventListener('pointerdown', () => { if (S.mode !== 'camera') { audio.ensure(); markCheck(el.dataset.g); } }));
// 카메라는 도는데 손이 한 번도 안 잡히면(자가진단으로도 판단이 안 된 기기): 처리 방식을 CPU로 바꿔 본다.
// 준비 화면과 플레이 중에만 본다(곡 고르는 동안은 손을 안 보여 주는 게 정상이므로).
function watchDetection(dt) {
  if (S.mode !== 'camera' || !tracker || (S.screen !== 'ready' && S.screen !== 'play')) return;
  if (tracker.detections > 0 || tracker.framesSince < 20) { S.noHandT = Math.min(S.noHandT, 0); return; }
  S.noHandT += dt;
  if (S.noHandT > 6 && tracker.delegate === 'GPU' && tracker.selfTest.GPU !== true && !S.triedCpu) {
    S.triedCpu = true; S.noHandT = 0;
    toast('손이 잡히지 않아 호환 방식으로 바꿔 봅니다…', 0);
    tracker.switchDelegate('CPU').then((okSw) => toast(okSw ? '호환 방식으로 바꿨습니다. 손 전체를 화면에 보여 주세요.' : '호환 방식 전환에 실패했습니다.', 3500));
  } else if (S.noHandT > 12 && S.screen === 'ready') {
    S.noHandT = -30;
    toast('손이 계속 안 잡혀요. 밝은 곳에서, 손바닥을 카메라 쪽으로, 손 전체가 화면에 들어오게 해 보세요.', 6000);
  }
}
function updateReady(dt) {
  if (S.mode !== 'camera' || !tracker) return;
  const palm = input.stable[0] === 'P' || input.stable[1] === 'P';
  S.readyHold = palm ? S.readyHold + dt : Math.max(0, S.readyHold - dt * 2);
  $('#ready-bar i').style.width = Math.min(100, S.readyHold * 100) + '%';
  if (S.readyHold >= 1) { S.readyHold = 0; go(); }
}
function go() { const s = S.songs[S.songIdx]; audio.ensure(); audio.confirm(); startPlay(s, S.diff); }

// ───────────────────────── 설정
function openSettings() {
  const bind = (id, key, fmt) => {
    const el = $('#s-' + id), o = $('#o-' + id);
    el.value = settings[key]; o.textContent = fmt(settings[key]);
    el.oninput = () => { settings[key] = +el.value; o.textContent = fmt(settings[key]); LS.set('rpb.settings', settings); audio.setVolumes(settings.music, settings.sfx); };
  };
  bind('offcam', 'offCam', (v) => v + 'ms'); bind('offkey', 'offKey', (v) => v + 'ms');
  bind('speed', 'speed', (v) => '×' + (+v).toFixed(1)); bind('music', 'music', (v) => Math.round(v * 100) + '%');
  bind('sfx', 'sfx', (v) => Math.round(v * 100) + '%'); bind('cam', 'cam', (v) => Math.round(v * 100) + '%');
  const dl = $('#s-delegate'); dl.value = settings.delegate;
  dl.onchange = () => {
    settings.delegate = dl.value; settings.gpuBroken = false; LS.set('rpb.settings', settings);
    if (tracker) tracker.switchDelegate(dl.value === 'CPU' ? 'CPU' : 'GPU').then((okSw) => { $('#set-msg').textContent = okSw ? `손 인식 처리 방식: ${tracker.delegate}` : ''; });
  };
  const dbg = $('#s-debug'); dbg.checked = !!settings.debug;
  dbg.onchange = () => { settings.debug = dbg.checked; LS.set('rpb.settings', settings); };
  show('settings');
}
async function startCalib(mode) {
  audio.ensure();
  S.prevMode = S.mode;
  if (mode === 'camera') { if (!(await initCamera())) { S.mode = S.prevMode; return; } }
  S.mode = mode;
  const bpm = 100, period = 0.6, beats = Array.from({ length: 18 }, (_, k) => k * period);
  const notes = [];
  for (let k = 4; k < 16; k++) notes.push({ t: beats[k], lane: k % 2, g: k % 2 ? 'P' : 'R', dur: 0 });
  const song = { id: 'calib', title: '판정 보정', analysis: { bpm, period, beats, duration: 18 * period, energy: [], on: [], off: [], downbeat: 0 } };
  $('#set-msg').textContent = '';
  startPlay(song, 'easy', { calib: true, chart: { notes, judgments: 12, level: 0 } });
  S.play.calibKey = mode === 'camera' ? 'offCam' : 'offKey';
  toast('메트로놈 소리에 맞춰 바위 → 보를 번갈아 하세요 (4박 뒤 시작)', 3500);
}

// ───────────────────────── 버튼
let cheerTried = false;
const click = (id, fn) => $(id).addEventListener('click', () => {
  audio.ensure(); audio.ui();
  if (!cheerTried) { cheerTried = true; audio.loadSample('cheer', 'assets/sfx/cheer.wav'); } // VARCO 환호 효과음(결과 화면)
  fn();
});
const toSelect = (mode) => { S.mode = mode; renderDetail(); show('select'); };
click('#btn-cam', async () => { if (await initCamera()) toSelect('camera'); });
click('#btn-cam-retry', async () => { if (await initCamera()) toSelect('camera'); });
click('#btn-cam-touch', () => toSelect('touch'));
click('#btn-touch', () => toSelect('touch'));
click('#btn-settings', openSettings);
click('#btn-set-close', () => show(S.mode ? 'select' : 'title'));
click('#btn-calib-cam', () => startCalib('camera'));
click('#btn-calib-key', () => startCalib('touch'));
click('#btn-back-title', () => show('title'));
$$('#hands button').forEach((b) => b.addEventListener('click', () => {
  audio.ensure(); audio.ui();
  settings.hands = b.dataset.h === '1' ? 1 : 2; LS.set('rpb.settings', settings);
  renderDetail();
}));
click('#btn-go', async () => {
  const s = S.songs[S.songIdx];
  try { await ensureSong(s); } catch (e) { toast('곡을 불러오지 못했습니다.'); return; }
  enterReady();
});
click('#btn-ready-back', () => show('select'));
click('#btn-ready-go', go);
click('#btn-pause', togglePause);
click('#btn-resume', togglePause);
click('#btn-retry', () => { const P = S.play; S.paused = false; audio.resume(); startPlay(P.song, P.D.key); });
click('#btn-quit', () => { S.paused = false; audio.resume(); audio.stop(); S.play = null; renderDetail(); show('select'); });
click('#btn-r-retry', () => startPlay(S.lastPlay.song, S.lastPlay.diff));
click('#btn-r-next', () => { renderDetail(); show('select'); });

// ───────────────────────── 그리기
function drawBg(time, pulse, dim) {
  ctx.fillStyle = '#0b0720'; ctx.fillRect(0, 0, W, H);
  if (ok(IMG.bg)) {
    const sc = Math.max(W / IMG.bg.naturalWidth, H / IMG.bg.naturalHeight) * (1 + 0.018 * pulse);
    const w = IMG.bg.naturalWidth * sc, h = IMG.bg.naturalHeight * sc;
    ctx.drawImage(IMG.bg, (W - w) / 2, (H - h) / 2, w, h);
  }
  ctx.fillStyle = `rgba(8,4,26,${dim})`; ctx.fillRect(0, 0, W, H);
}
function drawCamera() {
  if (!tracker || !video.videoWidth) return;
  const r = camRect();
  const playing = S.screen === 'play' || S.screen === 'pause';
  ctx.save();
  if (r.fit) { ctx.beginPath(); ctx.roundRect(r.x + 4, r.y, r.w - 8, r.h, 22); ctx.clip(); }
  // 준비 화면에서는 내 손이 잘 보이도록 밝게, 플레이 중에는 노트가 잘 보이도록 설정값만큼
  ctx.globalAlpha = playing ? settings.cam : Math.max(settings.cam, 0.92);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); // 거울처럼 좌우 반전
  ctx.drawImage(video, r.x, r.y, r.w, r.h);
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.fillStyle = playing ? 'rgba(20,6,60,.25)' : 'rgba(20,6,60,.06)'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  if (r.fit) {
    ctx.save(); ctx.strokeStyle = 'rgba(53,224,255,.8)'; ctx.lineWidth = 3; ctx.shadowColor = '#35e0ff'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.roundRect(r.x + 4, r.y, r.w - 8, r.h, 22); ctx.stroke(); ctx.restore();
  }
}
// 준비 화면: 손이 안 잡힐 때 어디에 어떻게 보여 줘야 하는지 안내
function drawHandGuide(time) {
  const r = camRect(), R = L.R;
  const cx = r.x + r.w / 2, cy = r.y + Math.min(r.h, H * 0.62) * 0.5, sz = Math.min(r.w, r.h) * 0.42;
  const a = 0.55 + 0.25 * Math.sin(time * 4);
  ctx.save();
  ctx.setLineDash([12, 10]); ctx.lineWidth = 4; ctx.strokeStyle = `rgba(255,255,255,${a})`;
  ctx.beginPath(); ctx.roundRect(cx - sz / 2, cy - sz / 2, sz, sz, 26); ctx.stroke(); ctx.setLineDash([]);
  if (ok(IMG.hand_paper)) { ctx.globalAlpha = a * 0.7; ctx.drawImage(IMG.hand_paper, cx - sz * 0.33, cy - sz * 0.33, sz * 0.66, sz * 0.66); ctx.globalAlpha = 1; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${Math.max(15, R * 0.5)}px "Jua",sans-serif`;
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,6,30,.85)'; ctx.lineJoin = 'round'; ctx.fillStyle = '#fff';
  const msg = '손 전체가 이 안에 보이게';
  ctx.strokeText(msg, cx, cy + sz / 2 + R * 0.7); ctx.fillText(msg, cx, cy + sz / 2 + R * 0.7);
  ctx.restore();
}
function drawHands() {
  if (!tracker) return;
  const r = camRect(), R = L.R;
  for (const h of tracker.hands) {
    const col = h.g ? GESTURES[h.g].color : '#ffffff';
    const P = h.pts.map((p) => [r.x + p.x * r.w, r.y + p.y * r.h]);
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(3, R * 0.09); ctx.lineCap = 'round';
    ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (const [a, b] of HAND_LINKS) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); }
    ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = '#fff';
    for (const [x, y] of P) { ctx.beginPath(); ctx.arc(x, y, Math.max(2, R * 0.06), 0, 7); ctx.fill(); }
    const minY = Math.max(R * 1.6, Math.min(...P.map((p) => p[1])));
    const hx = Math.max(R, Math.min(W - R, r.x + h.cx * r.w));
    if (h.g) {
      const im = IMG[GESTURES[h.g].img];
      if (ok(im)) ctx.drawImage(im, hx - R * 0.6, minY - R * 1.5, R * 1.2, R * 1.2);
    }
    if (settings.debug && h.ext) { // 인식 정보: 검지·중지·약지·새끼가 펴졌는지(●) 접혔는지(○)
      const txt = h.ext.map((e) => (e ? '●' : '○')).join('') + ' ' + (h.g || '-');
      ctx.font = `${Math.max(13, R * 0.4)}px monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(txt, hx, minY - R * 1.75); ctx.fillStyle = '#fff'; ctx.fillText(txt, hx, minY - R * 1.75);
    }
    ctx.restore();
  }
}
function drawStageFx(time, pulse, fever) {
  // 스포트라이트
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2; i++) {
    const x0 = i ? W : 0, ang = Math.sin(time * 0.7 + i * 2) * 0.3 + (i ? -1 : 1) * 0.55;
    const len = H * 1.3, wdt = 0.16;
    const g = ctx.createLinearGradient(x0, 0, x0 + Math.sin(ang) * len, Math.cos(ang) * len);
    const a = 0.05 + 0.14 * fever + 0.05 * pulse;
    g.addColorStop(0, i ? `rgba(53,224,255,${a})` : `rgba(255,63,164,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, -10);
    ctx.lineTo(x0 + Math.sin(ang - wdt) * len, Math.cos(ang - wdt) * len);
    ctx.lineTo(x0 + Math.sin(ang + wdt) * len, Math.cos(ang + wdt) * len); ctx.closePath(); ctx.fill();
  }
  // 바닥 이퀄라이저
  const n = 28, bw = W / n;
  for (let i = 0; i < n; i++) {
    const v = (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + time * 3.1) * Math.sin(i * 0.6 - time * 1.3))) * (0.25 + 0.75 * pulse);
    const h = v * H * 0.12;
    ctx.fillStyle = `hsla(${280 + (i / n) * 100},100%,65%,${0.22 + 0.2 * fever})`;
    ctx.fillRect(i * bw + 2, H - h, bw - 4, h);
  }
  ctx.restore();
  if (fever > 0.4) { // 피버: 화면 가장자리 발광
    const a = (fever - 0.4) * 0.5 * (0.6 + 0.4 * pulse);
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(255,210,63,0)'); g.addColorStop(1, `rgba(255,120,200,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

function drawPlay(time, dt) {
  const P = S.play, R = L.R, t = P.t, JY = L.judgeY;
  const fever = Math.min(1, P.combo / 40);
  // 레인
  for (let l = 0; l < L.n; l++) {
    const x = L.laneX[l], w = L.laneW;
    const g = ctx.createLinearGradient(0, 0, 0, JY + R * 2);
    g.addColorStop(0, 'rgba(10,6,30,0)'); g.addColorStop(0.5, 'rgba(10,6,30,.5)'); g.addColorStop(1, 'rgba(10,6,30,.72)');
    ctx.fillStyle = g; ctx.fillRect(x - w / 2, 0, w, JY + R * 2);
    const f = FX.flash[l];
    if (f) {
      const fg = ctx.createLinearGradient(0, JY - H * 0.5, 0, JY + R * 2);
      fg.addColorStop(0, 'rgba(255,255,255,0)'); fg.addColorStop(1, f > 0 ? `rgba(255,255,255,${0.28 * f})` : `rgba(255,60,90,${0.3 * -f})`);
      ctx.fillStyle = fg; ctx.fillRect(x - w / 2, 0, w, JY + R * 2);
      FX.flash[l] = f > 0 ? Math.max(0, f - dt * 5) : Math.min(0, f + dt * 4);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - w / 2, 0); ctx.lineTo(x - w / 2, JY + R * 2); ctx.moveTo(x + w / 2, 0); ctx.lineTo(x + w / 2, JY + R * 2); ctx.stroke();
    // 판정 링 + 지금 인식된 동작
    const cur = L.n === 1 ? input.stable[0] || input.stable[1] : input.stable[l], col = cur ? GESTURES[cur].color : '#ffffff';
    ctx.save();
    ctx.shadowColor = col; ctx.shadowBlur = 18 + 14 * P.pulse;
    ctx.strokeStyle = col; ctx.lineWidth = R * 0.13;
    ctx.beginPath(); ctx.arc(x, JY, R * (1.16 + 0.07 * P.pulse), 0, 7); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(10,6,30,.55)'; ctx.beginPath(); ctx.arc(x, JY, R * 1.05, 0, 7); ctx.fill();
    if (cur && ok(IMG[GESTURES[cur].img])) { ctx.globalAlpha = 0.5; ctx.drawImage(IMG[GESTURES[cur].img], x - R * 0.7, JY - R * 0.7, R * 1.4, R * 1.4); ctx.globalAlpha = 1; }
  }
  // 마스코트(박자에 맞춰 통통)
  const mi = IMG['mascot_' + P.mascot];
  if (ok(mi)) {
    // 레인이 하나(한 손 모드)면 마스코트는 왼쪽 아래로 비켜선다
    const ms = L.n === 1 ? Math.min(R * 2.6, (W / 2 - L.laneW / 2) * 0.9) : Math.min(R * 3.4, (L.laneX[1] - L.laneX[0] - L.laneW) * 0.95);
    const mx = L.n === 1 ? (W / 2 - L.laneW / 2) / 2 : W / 2;
    const sy = 1 + 0.07 * P.pulse, sx = 1 - 0.04 * P.pulse, jump = P.mascot === 'happy' ? Math.abs(Math.sin(time * 9)) * R * 0.25 : 0;
    ctx.save(); ctx.translate(mx, JY + R * 1.2 - jump); ctx.scale(sx, sy);
    ctx.globalAlpha = 0.95; ctx.drawImage(mi, -ms / 2, -ms, ms, ms); ctx.restore();
  }
  // 노트
  const yOf = (nt) => JY - ((nt - t) / P.approach) * (JY - L.spawnY);
  const sp = R * 3.2;
  for (let i = P.notes.length - 1; i >= P.head; i--) {
    const n = P.notes[i];
    if (n.t - t > P.approach) continue;
    if (n.state === 4 || n.state === 5) continue;
    const x = L.laneX[n.lane];
    let y = n.state === 3 ? JY : yOf(n.t);
    const col = GESTURES[n.g].color;
    if (n.dur > 0) { // 홀드 몸통
      const y2 = Math.min(yOf(n.t + n.dur), y);
      ctx.fillStyle = col + (n.state === 3 ? 'cc' : '77');
      const bw = R * 1.1;
      ctx.beginPath(); ctx.roundRect(x - bw / 2, y2 - bw / 2, bw, y - y2 + bw / 2, bw / 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    }
    // 같은 박의 양손 노트는 선으로 잇는다
    const nx = P.notes[i + 1];
    if (nx && nx.t === n.t && nx.lane !== n.lane && nx.state === 0 && n.state === 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = R * 0.1;
      ctx.beginPath(); ctx.moveTo(L.laneX[0] + R, y); ctx.lineTo(L.laneX[1] - R, y); ctx.stroke();
    }
    const appear = Math.min(1, (P.approach - (n.t - t)) / (P.approach * 0.15));
    const sc = n.state === 3 ? 1.08 + 0.05 * Math.sin(time * 20) : 0.6 + 0.4 * appear;
    ctx.globalAlpha = n.state === 3 ? 1 : appear;
    ctx.drawImage(noteSprites[n.g], x - (sp * sc) / 2, y - (sp * sc) / 2, sp * sc, sp * sc);
    ctx.globalAlpha = 1;
  }
  drawFx(dt);

  // HUD
  ctx.textBaseline = 'middle';
  const prog = Math.max(0, Math.min(1, t / P.endAt));
  ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(0, 0, W, 5);
  const pg = ctx.createLinearGradient(0, 0, W, 0); pg.addColorStop(0, '#ff3fa4'); pg.addColorStop(1, '#35e0ff');
  ctx.fillStyle = pg; ctx.fillRect(0, 0, W * prog, 5);
  const fs = Math.max(13, R * 0.42);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `${fs}px "Jua",sans-serif`;
  ctx.fillText(P.song.title.length > 16 ? P.song.title.slice(0, 15) + '…' : P.song.title, 12, 12 + fs * 0.7);
  if (!P.calib) { ctx.fillStyle = P.D.color; ctx.font = `${fs * 0.85}px "Russo One",sans-serif`; ctx.fillText(`${P.D.label} Lv.${P.chart.level}`, 12, 12 + fs * 1.9); }
  if (!P.calib) {
    const target = score(P); P.shownScore += (target - P.shownScore) * Math.min(1, dt * 12);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.font = `${fs * 1.5}px "Russo One",sans-serif`;
    ctx.fillText(Math.round(P.shownScore).toLocaleString(), W - 12, 14 + fs * 0.8);
    // 그루브 게이지
    const gw = Math.min(W * 0.34, 260), gx = W - 12 - gw, gy = 14 + fs * 1.9, gh = Math.max(8, fs * 0.5);
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, gh / 2); ctx.fill();
    const cl = P.gauge >= SCORE.gauge.clear;
    ctx.fillStyle = cl ? '#ffd23f' : '#35e0ff'; ctx.beginPath(); ctx.roundRect(gx, gy, Math.max(gh, gw * P.gauge / 100), gh, gh / 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(gx + gw * SCORE.gauge.clear / 100 - 1, gy - 3, 2, gh + 6);
  }
  // 콤보
  ctx.textAlign = 'center';
  if (P.combo >= 2) {
    const cs = R * (L.n === 1 ? 1.25 : 1.7) * (1 + 0.28 * P.comboPunch);
    ctx.save(); ctx.shadowColor = fever > 0.5 ? '#ffd23f' : '#8b5cff'; ctx.shadowBlur = 24;
    ctx.fillStyle = '#fff'; ctx.font = `${cs}px "Russo One",sans-serif`;
    const cx = L.n === 1 ? W / 2 + L.laneW / 2 + (W / 2 - L.laneW / 2) / 2 : W / 2;
    ctx.fillText(P.combo, cx, H * 0.3);
    ctx.restore();
    ctx.fillStyle = fever > 0.5 ? '#ffd23f' : '#d8ccff'; ctx.font = `${R * 0.46}px "Russo One",sans-serif`;
    ctx.fillText('COMBO', cx, H * 0.3 + R * 1.15);
  }
  // 카운트다운·안내
  if (t < 0.6) {
    const stp = t < 0 ? Math.ceil(-t / 0.6) : 0;
    if (stp <= 3) {
      const fr = t < 0 ? 1 - ((-t / 0.6) % 1 || 1) : t / 0.6;
      const txt = stp === 0 ? 'GO!' : String(stp);
      ctx.save(); ctx.globalAlpha = 1 - fr * 0.7; ctx.shadowColor = '#ff3fa4'; ctx.shadowBlur = 30;
      ctx.fillStyle = '#fff'; ctx.font = `${R * 3.4 * (1.25 - fr * 0.35)}px "Russo One",sans-serif`;
      ctx.fillText(txt, W / 2, H * 0.45); ctx.restore();
    }
  }
  if (t < 5 && !P.calib) {
    ctx.globalAlpha = Math.min(1, (5 - t) / 1); ctx.fillStyle = '#fff'; ctx.font = `${Math.max(14, R * 0.5)}px "Jua",sans-serif`;
    if (P.one) ctx.fillText('한 손으로 OK!', W / 2, JY + R * 1.9);
    else if (P.D.laneFree) ctx.fillText('아무 손이나 OK!', W / 2, JY - R * 2.6);
    else { ctx.fillText('왼손', L.laneX[0], JY + R * 1.9); ctx.fillText('오른손', L.laneX[1], JY + R * 1.9); }
    ctx.globalAlpha = 1;
  }
  if (S.mode === 'camera' && tracker && tracker.hands.length === 0 && t > 0 && !P.ended) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; const tw = Math.min(W * 0.8, 360);
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H * 0.52, tw, R * 1.1, 14); ctx.fill();
    ctx.fillStyle = '#ffd23f'; ctx.font = `${Math.max(14, R * 0.44)}px "Jua",sans-serif`;
    ctx.fillText('손이 보이지 않아요 — 화면 안으로!', W / 2, H * 0.52 + R * 0.55);
  }
}

function drawFx(dt) {
  const R = L ? L.R : 40;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const r of FX.rings) {
    r.age += dt; const p = r.age / r.life;
    ctx.globalAlpha = Math.max(0, 1 - p); ctx.strokeStyle = r.color; ctx.lineWidth = R * 0.22 * (1 - p) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, R * (1.1 + p * 1.9 * r.size), 0, 7); ctx.stroke();
  }
  FX.rings = FX.rings.filter((r) => r.age < r.life);
  for (const p of FX.parts) {
    p.age += dt; p.vy += (p.grav || 500) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.985;
    const a = Math.max(0, 1 - p.age / p.life);
    ctx.globalAlpha = a; ctx.fillStyle = p.color;
    if (p.star) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.age * 9); ctx.fillRect(-p.r, -p.r * 0.35, p.r * 2, p.r * 0.7); ctx.fillRect(-p.r * 0.35, -p.r, p.r * 0.7, p.r * 2); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.5 + a * 0.5), 0, 7); ctx.fill(); }
  }
  FX.parts = FX.parts.filter((p) => p.age < p.life);
  ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const f of FX.texts) {
    f.age += dt; const p = f.age / f.life;
    const sc = f.size * (1 + 0.6 * Math.exp(-f.age * 16));
    ctx.save(); ctx.globalAlpha = p < 0.6 ? 1 : Math.max(0, 1 - (p - 0.6) / 0.4);
    ctx.font = `${R * 0.62 * sc}px "Russo One",sans-serif`;
    ctx.lineWidth = R * 0.14; ctx.strokeStyle = 'rgba(20,8,50,.9)'; ctx.lineJoin = 'round';
    const y = f.y - p * R * 0.7;
    ctx.strokeText(f.txt, f.x, y); ctx.fillStyle = f.color; ctx.fillText(f.txt, f.x, y);
    if (f.sub) { ctx.font = `${R * 0.36}px "Jua",sans-serif`; ctx.strokeText(f.sub, f.x, y + R * 0.6); ctx.fillStyle = '#fff'; ctx.fillText(f.sub, f.x, y + R * 0.6); }
    ctx.restore();
  }
  FX.texts = FX.texts.filter((f) => f.age < f.life);
  if (FX.banner) {
    const b = FX.banner; b.age += dt; const p = b.age / b.life;
    const sc = 1 + 1.2 * Math.exp(-b.age * 10);
    ctx.save(); ctx.globalAlpha = p < 0.75 ? 1 : Math.max(0, 1 - (p - 0.75) / 0.25);
    ctx.font = `${R * (b.big ? 1.5 : 1.05) * sc}px "Black Han Sans","Russo One",sans-serif`;
    ctx.shadowColor = '#ff3fa4'; ctx.shadowBlur = 26; ctx.lineWidth = R * 0.2; ctx.strokeStyle = '#3b1380'; ctx.lineJoin = 'round';
    const y = b.big ? H * 0.46 : H * 0.15;
    ctx.strokeText(b.txt, W / 2, y); ctx.fillStyle = '#ffe27a'; ctx.fillText(b.txt, W / 2, y);
    ctx.restore();
    if (b.age >= b.life) FX.banner = null;
  }
}

let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016); lastTs = ts;
  const time = ts / 1000;
  if (S.play && !S.paused) updatePlay(dt);
  if (S.screen === 'ready') updateReady(dt);
  watchDetection(dt);
  updateChip(dt);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const P = S.play;
  const menuPulse = Math.exp(-((time % 0.6) / 0.6) * 5);
  const pulse = P ? P.pulse : menuPulse;
  const camOn = S.mode === 'camera' && tracker && ['select', 'ready', 'play', 'pause'].includes(S.screen);
  ctx.save();
  if (FX.shake > 0) { FX.shake -= dt; ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10); }
  drawBg(time, pulse, P ? 0.5 : S.screen === 'title' ? 0.25 : 0.45);
  if (camOn) drawCamera();
  drawStageFx(time, pulse, P ? Math.min(1, P.combo / 40) : 0.15);
  if (P) drawPlay(time, dt); else drawFx(dt);
  if (camOn) drawHands();
  if (camOn && S.screen === 'ready' && tracker.hands.length === 0) drawHandGuide(time);
  ctx.restore();
  requestAnimationFrame(frame);
}

// ───────────────────────── 시작
resize();
audio.musicVol = settings.music; audio.sfxVol = settings.sfx;
initSongs().then(() => { if (Q.get('mode') === 'touch') toSelect('touch'); });
{
  // 카메라를 쓸 수 없는 환경이면 첫 화면에서 바로 알려 준다
  const sup = cameraSupport();
  if (!sup.ok) {
    const w = $('#title-warn'); w.hidden = false; w.innerHTML = '📷 ' + CAM_HELP[sup.reason];
    $('#title-note').hidden = true;
  }
}
requestAnimationFrame(frame);
