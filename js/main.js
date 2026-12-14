// 가위바위비트! — 메인 게임 루프, 판정, 연출, 화면 전환
import { SONGS } from './songs-data.js';
import { analyze, toMono } from './analyzer.js';
import { buildChart, DIFFS, GESTURES, SCORE, rankOf, PRECISE_INPUT_SCALE } from './chart.js';
import { HandTracker, LaneInput, HAND_LINKS, cameraSupport, prefetchTracking } from './gesture.js';
import { AudioEngine } from './audio.js';
import { t as tr, loc, both, getLang, setLang, applyDom } from './i18n.js'; // tr: 번역(지역 변수 t와 겹치지 않게)
import { ATLAS } from './sprites-data.js';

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
const settings = Object.assign({ offCam: 15, offKey: 0, speed: 1, music: 0.85, sfx: 0.7, cam: 0.7, hands: 'auto', delegate: 'auto', model: 'fast', gpuBroken: false, vib: true, voice: true, shake: !window.matchMedia('(prefers-reduced-motion: reduce)').matches }, LS.get('rpb.settings', {}));
if (settings.cam === 0.55) settings.cam = 0.7; // 예전 기본값은 너무 어두웠다
if (!settings.v2) { if (settings.offCam === 40) settings.offCam = 15; settings.v2 = 1; } // 전환 시각 보간·촬영 시각 추정 개선으로 동작이 덜 늦게 잡혀 카메라 기본 보정값을 40 → 15ms로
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
window.__audio = audio; window.__input = input; // 테스트용

// ───────────────────────── 이미지
// 손·마스코트 6장은 아틀라스 한 장(sprites.webp, tools/make_atlas.py). IMG[이름]은 { f: [x, y, w, h] } — drawSpr로 그린다
const SHEET = new Image(); SHEET.src = ATLAS.src;
const IMG = {};
for (const [n, f] of Object.entries(ATLAS.frames)) IMG[n] = { f };
const ok = (im) => im && SHEET.complete && SHEET.naturalWidth > 0;
function drawSpr(g, im, x, y, w, h) { const f = im.f; g.drawImage(SHEET, f[0], f[1], f[2], f[3], x, y, w, h); }

// ───────────────────────── 화면·레이아웃
let W = 0, H = 0, DPR = 1, L = null;
const noteSprites = {};
// 캔버스 밖의 고정 레이어(index.html #layers 등). 배경·카메라·스포트라이트·발광·섬광은 브라우저 합성기가 겹쳐 그리고,
// 캔버스에는 레인·노트·효과·글자만 그린다. 스타일 값은 바뀔 때만 쓴다.
const LY = {
  layers: $('#layers'), bgl: $('#bgl'), tint: $('#camtint'), spots: $('#spots'), wfx: $('#wfx'),
  vig: { fever: $('#vig-fever'), gold: $('#vig-gold'), red: $('#vig-red') }, st: new Map(), camKey: '',
};
function setStyle(el, prop, val) {
  const m = LY.st.get(el) || {}; if (m[prop] === val) return;
  m[prop] = val; LY.st.set(el, m); el.style.setProperty(prop, val);
}
// 스포트라이트: 빛줄기 하나(꼭짓점에서 멀어질수록 옅어지는 쐐기)를 작은 캔버스에 한 번 그리고, 흔들림은 CSS 애니메이션으로
function sizeSpots() {
  const len = H * 1.3, w = 2 * len * Math.sin(0.16), h = len * Math.cos(0.16);
  [...LY.spots.children].forEach((c, i) => {
    if (!c._drawn) {
      c._drawn = true; c.width = 64; c.height = 192;
      const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, c.height);
      gr.addColorStop(0, i ? 'rgb(53,224,255)' : 'rgb(255,63,164)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(c.width / 2, 0); g.lineTo(c.width, c.height); g.lineTo(0, c.height); g.closePath(); g.fill();
    }
    c.style.width = w + 'px'; c.style.height = h + 'px'; c.style.left = ((i ? W : 0) - w / 2) + 'px';
  });
}
// 가장자리 발광 레이어(피버·금빛·붉은빛): 4분의 1 크기 캔버스에 그러데이션을 그려 두고 CSS로 화면 크기에 늘린다. a: 불투명도
function vigLayer(name, color, a) {
  const c = LY.vig[name];
  if (!(a > 0.004)) { setStyle(c, 'opacity', '0'); return; }
  if (c._col !== color || c._w !== W || c._h !== H) {
    const w = c.width = Math.max(64, Math.round(W / 4)), h = c.height = Math.max(64, Math.round(H / 4));
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.38, w / 2, h / 2, Math.max(w, h) * 0.75);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, color);
    g.clearRect(0, 0, w, h); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    c._col = color; c._w = W; c._h = H;
  }
  setStyle(c, 'opacity', Math.min(1, a).toFixed(2));
}
// 캔버스 해상도: 화면 픽셀 밀도(최대 2배)를 쓰되 전체 픽셀 수가 너무 많으면 줄인다.
// 플레이 중 프레임이 계속 느리면(45fps 미만이 2초 이상) 해상도를 단계적으로 더 낮춘다.
const RS = { auto: 1, slowT: 0, coolT: 0 };
const PIXEL_BUDGET = 2.6e6;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  DPR = Math.min(dpr, Math.sqrt(PIXEL_BUDGET / (W * H))) * RS.auto;
  DPR = Math.max(0.75, DPR);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  sizeSpots();
  layout();
}
function adaptScale(dt) {
  if (!S.play || S.paused) { RS.slowT = 0; return; }
  RS.coolT = Math.max(0, RS.coolT - dt);
  if (frameAvg > 0.022) RS.slowT += dt; else RS.slowT = Math.max(0, RS.slowT - dt * 2);
  if (RS.slowT > 2 && RS.coolT === 0 && RS.auto > 0.56) {
    RS.auto *= 0.8; RS.slowT = 0; RS.coolT = 3;
    resize();
  }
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
  // 매 프레임 새로 만들던 그러데이션은 배치가 바뀔 때만 만든다
  const JY = L.judgeY;
  L.laneGrad = ctx.createLinearGradient(0, 0, 0, JY + R * 2);
  L.laneGrad.addColorStop(0, 'rgba(10,6,30,0)'); L.laneGrad.addColorStop(0.5, 'rgba(10,6,30,.5)'); L.laneGrad.addColorStop(1, 'rgba(10,6,30,.72)');
  L.flashW = ctx.createLinearGradient(0, JY - H * 0.5, 0, JY + R * 2);
  L.flashW.addColorStop(0, 'rgba(255,255,255,0)'); L.flashW.addColorStop(1, 'rgba(255,255,255,.28)');
  L.flashR = ctx.createLinearGradient(0, JY - H * 0.5, 0, JY + R * 2);
  L.flashR.addColorStop(0, 'rgba(255,60,90,0)'); L.flashR.addColorStop(1, 'rgba(255,60,90,.3)');
  L.prog = ctx.createLinearGradient(0, 0, W, 0); L.prog.addColorStop(0, '#ff3fa4'); L.prog.addColorStop(1, '#35e0ff');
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
    if (ok(im)) drawSpr(g, im, m - R * 0.78, m - R * 0.78, R * 1.56, R * 1.56);
    noteSprites[k] = c;
  }
}
window.addEventListener('resize', resize);
SHEET.addEventListener('load', () => L && buildNoteSprites());

function show(name) {
  if (name !== 'select' && name !== 'settings') audio.stopPreview();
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
  S.songs.push({ id: 'custom', title: both('song.custom.title'), artist: both('song.custom.artist'), jacket: 'assets/img/jk_custom.webp', custom: true, charts: {} });
  renderSongs();
}
function renderSongs() {
  const box = $('#songs'); box.innerHTML = '';
  S.songs.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'song' + (i === S.songIdx ? ' sel' : '');
    b.innerHTML = `<img src="${s.jacket}" alt=""><div class="t"></div><div class="a"></div>`;
    b.querySelector('.t').textContent = loc(s.title); b.querySelector('.a').textContent = loc(s.artist);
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
  if (!s.stats) { try { await ensureSong(s); } catch (e) { toast(tr('toast.loadFail', { msg: e.message })); } renderDetail(); }
  startPreview();
}
// 미리듣기: 곡의 1/3쯤 되는 마디 첫 박부터 12초. 빠르게 넘겨 보면 마지막 곡만 재생한다.
let previewTok = 0;
// 곡 전체를 디코딩하면 곡 하나가 40~60MB라, 미리듣기는 오디오 요소로 흘려 듣고(디코딩 없음)
// 한 곡에 2.5초 넘게 머물면 그 곡만 미리 디코딩해 둔다(시작 대기 줄이기). 다른 곡의 디코딩 결과는 버린다.
let warmTimer = 0;
function startPreview() {
  const s = S.songs[S.songIdx], tok = ++previewTok;
  clearTimeout(warmTimer);
  if (!s || (s.custom && !s.fileData) || AUTO) { audio.stopPreview(); return; }
  if (S.screen !== 'select') return;
  const an = s.analysis, dur = an ? an.duration : 0;
  if (s.custom && !s.blobUrl) s.blobUrl = URL.createObjectURL(new Blob([s.fileData]));
  warmTimer = setTimeout(() => { if (tok === previewTok && S.screen === 'select') warmSong(s); }, 2500);
  let off = dur * 0.33;
  if (an && an.beats && an.beats.length) {
    const b = an.beats, db = an.downbeat || 0;
    let k = b.findIndex((x) => x >= off); if (k < 0) k = 0;
    while (k > 0 && (k - db) % 4 !== 0) k--;
    off = b[k];
  }
  audio.preview(s.custom ? s.blobUrl : s.file, Math.max(0, Math.min(off, dur - 13)));
}
// 지금 곡(과 플레이 중인 곡)만 디코딩된 음원을 남긴다
function keepOnly(s) {
  for (const o of S.songs) if (o !== s && o.buffer && !(S.play && S.play.song === o)) o.buffer = null;
}
let warming = null;
async function warmSong(s) {
  if (s.buffer || warming) return;
  warming = s;
  try {
    const ab = s.fileData || await (await fetch(s.file)).arrayBuffer();
    const buf = await audio.decode(ab.slice(0));
    if (!s.buffer) s.buffer = buf;
    keepOnly(S.songs[S.songIdx]);
  } catch (e) {} finally { warming = null; }
}
function renderDetail() {
  const s = S.songs[S.songIdx]; if (!s) return;
  S.one = isOneHand();
  $('#d-name').textContent = loc(s.title);
  const an = s.analysis;
  $('#d-meta').textContent = an ? `${loc(s.artist)} · ${Math.round(an.bpm)} BPM · ${fmtTime(an.duration)}` : loc(s.artist);
  const box = $('#diffs'); box.innerHTML = '';
  for (const k of ['easy', 'normal', 'hard']) {
    const D = DIFFS[k], st = (S.one ? s.stats1 : s.stats) && (S.one ? s.stats1 : s.stats)[k];
    const b = document.createElement('button');
    b.className = 'diff' + (k === S.diff ? ' sel' : ''); b.style.setProperty('--c', D.color);
    b.innerHTML = `<b>${D.label}</b><span class="lv">Lv.${st ? st.level : '?'}</span><i>${[tr('diff.' + k), st ? tr('diff.notes', { n: st.notes }) : ''].filter(Boolean).join(' · ')}</i>`;
    b.onclick = () => { S.diff = k; audio.ensure(); audio.ui(); renderDetail(); };
    box.appendChild(b);
  }
  $$('#hands button').forEach((b) => b.classList.toggle('sel', (b.dataset.h === '1') === S.one));
  const rec = best[s.id + ':' + S.diff + (S.one ? ':1' : '')];
  $('#best').textContent = rec ? tr('best.rec', { score: rec.score.toLocaleString(), rank: rec.rank, combo: rec.combo }) : tr(s.custom && !s.fileData ? 'best.pick' : 'best.none');
  $('#btn-go').disabled = !!(s.custom && !s.fileData);
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

async function ensureSong(s) {
  keepOnly(s);
  if (!s.buffer) {
    toast(tr('toast.loading'), 0);
    const ab = s.fileData || await (await fetch(s.file)).arrayBuffer();
    s.buffer = await audio.decode(ab.slice(0));
  }
  if (!s.analysis) {
    toast(tr('toast.analyzing'), 0); await nextFrame();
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
  s.title = f.name.replace(/\.[^.]+$/, ''); s.artist = both('song.custom.mine');
  if (s.blobUrl) { URL.revokeObjectURL(s.blobUrl); s.blobUrl = null; }
  s.id = 'custom:' + f.name; s.buffer = null; s.analysis = null; s.charts = {}; s.charts1 = {}; s.stats = null; s.stats1 = null;
  renderSongs();
  try {
    await ensureSong(s);
    if (s.charts.easy.notes.length < 8) toast(tr('toast.weakBeat'), 4000);
  } catch (err) { s.fileData = null; toast(tr('toast.badFile')); }
  renderSongs();
  e.target.value = '';
});

// ───────────────────────── 카메라
// itch.io처럼 다른 페이지 안(iframe)에 끼워져 실행 중인가
const IN_FRAME = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
const camHelp = (k) => tr('cam.help.' + k, { origin: location.origin });
function camStep(stage, failed) {
  const order = ['camera', 'library', 'model', 'check', 'ready'], k = order.indexOf(stage);
  $$('#cam-steps li').forEach((li) => {
    const i = order.indexOf(li.dataset.st);
    li.className = i < k ? 'done' : i === k ? (failed ? 'fail' : 'doing') : '';
  });
  if (!failed) {
    $('#cam-msg').innerHTML = tr(stage === 'camera' ? 'cam.msg.camera' : stage === 'ready' ? 'cam.msg.ready' : stage === 'check' ? 'cam.msg.check' : 'cam.msg.download');
    $('#cam-raw').textContent = '';
    $('#cam-actions').hidden = true;
    showNewTab($('#cam-newtab'), false);
  }
}
// 새 탭에서 열기: 게임 페이지 주소를 그대로 새 탭으로 연다(iframe 밖에서는 카메라 권한을 물을 수 있다)
function showNewTab(box, on) {
  if (!box) return;
  box.hidden = !on;
  if (!on) return;
  const url = location.href.split('#')[0];
  box.querySelector('a').href = url;
  box.querySelector('code').textContent = url;
}
$$('.newtab button').forEach((b) => b.addEventListener('click', async () => {
  const url = b.parentElement.querySelector('code').textContent;
  try { await navigator.clipboard.writeText(url); b.textContent = tr('newtab.copied'); } catch (e) { b.textContent = tr('newtab.hold'); }
}));
let camBusy = false;
async function initCamera() {
  if (tracker) return true;
  if (camBusy) return false;
  camBusy = true;
  show('camsetup'); camStep('camera');
  const t = new HandTracker(video);
  try {
    await t.init((st) => camStep(st), { delegate: settings.delegate === 'CPU' || settings.gpuBroken ? 'CPU' : 'GPU', numHands: isOneHand() ? 1 : 2, model: settings.model });
    if (t.gpuBroken && !settings.gpuBroken) { settings.gpuBroken = true; LS.set('rpb.settings', settings); } // 다음부터는 바로 CPU 방식
  } catch (e) {
    t.destroy();
    camStep(e.stage || 'camera', true);
    const framed = IN_FRAME && (e.name === 'embedded' || e.name === 'NotAllowedError' || e.name === 'SecurityError');
    const hk = framed && e.name !== 'embedded' ? 'framedDenied' : ['embedded', 'insecure', 'unsupported', 'NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(e.name) ? e.name : ['library', 'model'].includes(e.stage) ? e.stage : null;
    $('#cam-msg').innerHTML = hk ? camHelp(hk) : tr('cam.fail');
    showNewTab($('#cam-newtab'), framed);
    $('#cam-raw').textContent = `(${e.stage || '?'} · ${e.name} · ${e.message})`;
    $('#cam-actions').hidden = false;
    camBusy = false;
    return false;
  }
  tracker = S.tracker = t;
  tracker.onFrame = (hands, capT) => {
    const P = S.play;
    const playing = P && !S.paused;
    // 촬영 시각(성능 시계 ms) → 판정에 쓰는 시각(초): 플레이 중엔 곡 시간에서 카메라 보정값을 뺀다
    const toT = (ms) => (playing ? audio.songTimeAt(ms) - settings.offCam / 1000 : ms / 1000);
    const t2 = toT(capT);
    for (const h of hands) h.t2on = toT(h.tOn || capT);
    const now = capT / 1000;
    // 처리 속도가 느린 기기는 1프레임만 보여도 확정한다(2프레임을 기다리면 반응이 너무 늦다).
    // 손가락이 모두 경계에서 멀리 있는 '확실한 자세'도 바로 확정한다(feedLane)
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
  input.feed(lane, g, t2, h && h.sure ? 1 : confirm, h ? h.t2on : t2);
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
  let txt = stalled ? tr('chip.stalled') + (tracker.lastError ? ' (' + tracker.lastError.slice(0, 40) + ')' : '')
    : tr('chip.on', { fps: Math.round(tracker.fps) }) + (clipped ? tr('chip.clipped') : n ? (n === 1 ? tr('chip.hand1') : tr('chip.hands', { n })) : tr('chip.none'));
  el.textContent = txt;
  if (S.screen === 'ready') {
    const nm = (g) => (g ? tr('g.' + g) : '–');
    $('#ready-status').textContent = stalled ? tr('ready.stalled')
      : !n ? tr('ready.none')
      : clipped ? tr('ready.clipped')
      : S.one ? tr('ready.one', { g: nm(input.stable[0]) }) : tr('ready.two', { l: nm(input.stable[0]), r: nm(input.stable[1]) });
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
// 메뉴 키보드 조작: ←→ 곡, ↑↓ 난이도, Enter 시작, Esc 뒤로
function menuKey(e) {
  const tag = document.activeElement && document.activeElement.tagName;
  const field = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  const enter = (e.code === 'Enter' || e.code === 'NumpadEnter') && !field && tag !== 'BUTTON' && tag !== 'A';
  const press = (id) => { e.preventDefault(); const b = $(id); if (b && !b.disabled && !b.hidden) b.click(); };
  if (S.screen === 'select') {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault(); const n = S.songs.length; if (!n) return true;
      audio.ensure(); audio.ui(); selectSong((S.songIdx + (e.code === 'ArrowRight' ? 1 : n - 1)) % n); return true;
    }
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault(); const ks = ['easy', 'normal', 'hard'];
      S.diff = ks[Math.max(0, Math.min(2, ks.indexOf(S.diff) + (e.code === 'ArrowDown' ? 1 : -1)))]; audio.ensure(); audio.ui(); renderDetail(); return true;
    }
    if (enter) { press('#btn-go'); return true; }
    if (e.code === 'Escape') { press('#btn-back-title'); return true; }
  } else if (S.screen === 'title' && enter) { press('#btn-touch'); return true; }
  else if (S.screen === 'ready') { if (enter) { press('#btn-ready-go'); return true; } if (e.code === 'Escape') { press('#btn-ready-back'); return true; } }
  else if (S.screen === 'result') { if (enter) { press('#btn-r-retry'); return true; } if (e.code === 'Escape') { press('#btn-r-next'); return true; } }
  else if (S.screen === 'settings' && e.code === 'Escape') { press('#btn-set-close'); return true; }
  return false;
}
window.addEventListener('keydown', (e) => {
  if (S.screen !== 'play' && S.screen !== 'pause' && !e.repeat && menuKey(e)) return;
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
// 타격감 원칙: 한 번의 타격에 시각·소리·진동을 동시에 겹치고, 짧고 강하게, 콤보가 쌓일수록 더 크게.
const FX = {
  rings: [], parts: [], texts: [], pillars: [], pops: [], bursts: [], ghosts: [], flies: [],
  flash: [0, 0], punch: [0, 0], shake: 0, zoom: 0, white: 0, red: 0, gold: 0, sun: 0, banner: null, callout: null, q: 1, ember: 0, fire: 0,
};
const PALETTE = ['#ff5c7a', '#ffd23f', '#35e0ff', '#8b5cff', '#5dffa9', '#ffffff'];
const TIER_COLOR = ['#ffffff', '#35e0ff', '#ffd23f', '#ff8a3d', '#ff5ccf'];
const feverTier = (combo) => (combo >= 100 ? 4 : combo >= 50 ? 3 : combo >= 25 ? 2 : combo >= 10 ? 1 : 0);
const qn = (n) => Math.max(1, Math.round(n * FX.q)); // 느린 기기에서는 입자 수를 줄인다
function fxReset() {
  for (const k of ['rings', 'parts', 'texts', 'pillars', 'pops', 'bursts', 'ghosts', 'flies']) FX[k].length = 0;
  FX.banner = FX.callout = null; FX.shake = FX.zoom = FX.white = FX.red = FX.gold = FX.sun = 0; FX.flash = [0, 0]; FX.punch = [0, 0];
}
function part(type, x, y, vx, vy, life, color, r, grav = 500) {
  FX.parts.push({ type, x, y, vx, vy, life, age: 0, color, r, grav, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14 });
}
function trim() { const cap = Math.round(650 * FX.q); if (FX.parts.length > cap) FX.parts.splice(0, FX.parts.length - cap); }
function sparks(x, y, color, n, speed = 1) { // 방사형 불꽃 줄기
  n = qn(n);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + Math.random() * 0.5, v = (380 + Math.random() * 520) * speed;
    part('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, 0.22 + Math.random() * 0.22, color, 2 + Math.random() * 2.5, 0);
  }
  trim();
}
function shards(x, y, color, n, speed = 1) { // 깨져 튀는 조각
  n = qn(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (160 + Math.random() * 380) * speed;
    part('shard', x, y, Math.cos(a) * v, Math.sin(a) * v - 220, 0.55 + Math.random() * 0.4, color, 5 + Math.random() * 7, 1500);
  }
  trim();
}
function burst(x, y, color, n, power = 1) { // 작은 점·별
  n = qn(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (120 + Math.random() * 320) * power;
    part(Math.random() < 0.35 ? 'star' : 'dot', x, y, Math.cos(a) * v, Math.sin(a) * v - 80, 0.45 + Math.random() * 0.4, color, 2 + Math.random() * 4);
  }
  trim();
}
function ring(x, y, color, size = 1, life = 0.45, fill = false) { FX.rings.push({ x, y, color, age: 0, life, size, fill }); }
function floatText(x, y, txt, color, size = 1, sub = '', rainbow = false, chain = 0) {
  FX.texts.push({ x, y, txt, color, age: 0, life: 0.75, size, sub, rainbow, chain, rot: (Math.random() - 0.5) * 0.14 });
}
function confetti(n = 90) {
  n = qn(n);
  for (let i = 0; i < n; i++) {
    const left = i % 2 === 0;
    part('conf', left ? -10 : W + 10, H * (0.55 + Math.random() * 0.25), (left ? 1 : -1) * (250 + Math.random() * 650), -500 - Math.random() * 600, 1.8 + Math.random() * 1.2, PALETTE[i % 5], 4 + Math.random() * 5, 800);
  }
  trim();
}
function firework(x, y, color) { ring(x, y, color, 1.3, 0.55); ring(x, y, '#ffffff', 1.1, 0.25, true); sparks(x, y, color, 22, 1.1); burst(x, y, '#ffffff', 10, 1.3); }
function shake(amp) { if (settings.shake) FX.shake = Math.max(FX.shake, amp); }
function vib(p) { if (settings.vib && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }
function comboPos() { return { x: L.n === 1 ? W / 2 + L.laneW / 2 + (W / 2 - L.laneW / 2) / 2 : W / 2, y: H * 0.34 }; }

// 타격 한 번의 연출: 섬광 → 충격파 → 불꽃·파편 → 빛기둥, 여기에 흔들림·확대·진동을 겹친다
function hitFx(n, judge, lane, P) {
  const x = L.laneX[n.lane], y = L.judgeY, col = GESTURES[n.g].color;
  const tier = feverTier(P.combo), k = 1 + tier * 0.18, rk = 1 + tier * 0.08; // k: 입자 세기, rk: 충격파 크기
  const perfect = judge === 'perfect', great = judge === 'great';
  FX.pops.push({ g: n.g, x, y, age: 0 });                        // 노트가 부풀며 터진다
  ring(x, y, '#ffffff', perfect ? 1.3 : 0.9, 0.16, true);        // 첫 순간의 흰 섬광
  ring(x, y, col, (perfect ? 1.15 : great ? 0.9 : 0.7) * rk, 0.42);
  if (perfect) ring(x, y, '#ffffff', 1.45 * rk, 0.5);
  sparks(x, y, col, perfect ? 16 : great ? 10 : 5, perfect ? 1.15 * k : 0.85);
  shards(x, y, col, perfect ? 9 : great ? 6 : 3, k);
  if (perfect) { burst(x, y, '#ffffff', 8, 1.5); FX.white = Math.max(FX.white, 0.07 + tier * 0.015); FX.zoom = Math.max(FX.zoom, 0.012 + tier * 0.003); }
  FX.pillars.push({ x, color: col, age: 0, life: perfect ? 0.4 : 0.28, a: perfect ? 0.55 : great ? 0.38 : 0.2 });
  FX.flash[n.lane] = 1; FX.punch[n.lane] = 1;
  shake((perfect ? 5 : great ? 3 : 1.5) * k);
  vib(perfect ? 18 : great ? 12 : 7);
  if (tracker && S.mode === 'camera') { // 카메라 모드: 실제 손 위치에서도 터뜨린다
    const h = P.one ? tracker.hands[0] : tracker.hands.find((v) => v.lane === lane);
    if (h) {
      const r = camRect(), hx = r.x + h.cx * r.w, hy = r.y + h.cy * r.h;
      ring(hx, hy, col, 1.1 * rk, 0.4); ring(hx, hy, '#ffffff', 0.9, 0.15, true); sparks(hx, hy, col, perfect ? 12 : 6, 0.9);
    }
  }
}
// 콤보 고지 돌파: 화면 전체로 축하한다
function celebrate(P, combo) {
  const tier = feverTier(combo);
  const sub = combo >= 100 ? 'MAX FEVER!!!' : combo >= 50 ? 'SUPER FEVER!!' : combo >= 25 ? 'FEVER!' : 'NICE!';
  FX.banner = { txt: `${combo} COMBO`, sub, age: 0, life: 1.5, tier };
  FX.sun = 1; FX.white = Math.max(FX.white, 0.32); FX.zoom = Math.max(FX.zoom, 0.035); shake(10 + tier * 3);
  confetti(60 + tier * 25);
  for (let i = 0; i < 2 + tier; i++) FX.bursts.push({ at: 0.06 + 0.13 * i, x: W * (0.15 + Math.random() * 0.7), y: H * (0.14 + Math.random() * 0.36), color: PALETTE[i % 5] });
  audio.milestone(MILESTONES.indexOf(combo), tier);
  say(combo === 10 ? 'nice' : combo === 25 ? 'fever' : combo === 50 ? 'superfever' : combo === 100 ? 'maxfever' : ['excellent', 'amazing', 'incredible', 'unstoppable'][MILESTONES.indexOf(combo) % 4], 3);
  vib([30, 40, 30, 40, 70]);
  P.mascot = 'happy'; P.mascotT = 1.4;
}
// 긴 콤보가 끊겼을 때: 숫자가 깨져 떨어진다
function comboBreak(lost) {
  const c = comboPos();
  shards(c.x, c.y, '#b9b0d9', 16, 1.2); burst(c.x, c.y, '#ff8fa3', 8, 1);
  floatText(c.x, c.y, 'COMBO BREAK', '#ff8fa3', 0.8, tr('fx.break', { n: lost }));
  FX.red = Math.max(FX.red, 0.38); shake(8);
  audio.comboBreak(); vib(80);
}
// 아나운서 음성(assets/voice/manifest.json에 있는 것만 불러온다)
let voiceTried = false;
function loadVoices() {
  if (voiceTried) return; voiceTried = true;
  fetch('assets/voice/manifest.json').then((r) => (r.ok ? r.json() : [])).then((list) => {
    if (!Array.isArray(list) || !list.length) return;
    $('#lbl-voice').hidden = false;
    for (const v of list) audio.loadSample('v_' + v, `assets/voice/${v}.mp3`);
  }).catch(() => {});
}
function say(name, prio = 1) { if (settings.voice && name) audio.voice(name, 1, prio); }

// PERFECT만 연속으로 이어질 때: 금빛 테두리 + 레인 빛기둥 + 외침
const STREAK_STEPS = [10, 25, 50, 100];
function streakFx(P, n, talk) {
  const lv = n >= 100 ? 3 : n >= 50 ? 2 : n >= 25 ? 1 : 0;
  const word = ['EXCELLENT!', 'AMAZING!', 'INCREDIBLE!', 'UNSTOPPABLE!'][lv];
  FX.callout = { txt: word, sub: tr('fx.pstreak', { n }), age: 0, life: 1.25, lv };
  FX.gold = Math.max(FX.gold, 0.7 + lv * 0.1);
  for (let l = 0; l < L.n; l++) {
    FX.pillars.push({ x: L.laneX[l], color: '#ffd23f', age: 0, life: 0.7, a: 0.75 });
    sparks(L.laneX[l], L.judgeY, '#ffe27a', 18, 1.3); ring(L.laneX[l], L.judgeY, '#ffd23f', 1.8, 0.55);
  }
  const c = comboPos(); ring(c.x, c.y, '#ffe27a', 2.2, 0.6); burst(c.x, c.y, '#fff3b0', 16, 1.4);
  FX.zoom = Math.max(FX.zoom, 0.025); shake(7 + lv * 2);
  audio.streak(lv); if (talk) say(['excellent', 'amazing', 'incredible', 'unstoppable'][lv], 2);
  vib([20, 30, 20, 30, 40]);
}
// 지금까지의 판정으로 매긴 실시간 등급
const RANK_ORDER = SCORE.ranks.map((r) => r[0]);
const RANK_COLOR = { 'S+': null, S: '#ffd23f', A: '#ff78c8', B: '#35e0ff', C: '#5dffa9', D: '#b9b0d9' };
function liveRank(P) {
  const c = P.counts, judged = c.perfect + c.great + c.good + c.miss;
  if (judged < 12) return null;
  return rankOf(SCORE.max * (SCORE.accShare * (P.acc / judged) + (1 - SCORE.accShare) * Math.min(1, P.maxCombo / judged)));
}
function updateRank(P) {
  const r = liveRank(P); if (!r) return;
  if (P.rank && r !== P.rank) {
    const up = RANK_ORDER.indexOf(r) < RANK_ORDER.indexOf(P.rank);
    P.rankPunch = up ? 1 : -1;
    if (up && P.t - P.rankUpT > 2.5) {
      P.rankUpT = P.t;
      const rp = P.rankPos || { x: W - 60, y: 30 };
      ring(rp.x, rp.y, RANK_COLOR[r] || '#ffffff', 1.2, 0.5); sparks(rp.x, rp.y, '#ffe27a', 14, 0.8);
      floatText(rp.x - L.R * 0.4, rp.y + L.R * 1.3, tr('fx.rankup'), '#ffe27a', 0.6);
      audio.rankUp(); say('rankup', 1);
    }
  }
  P.rank = r;
}

// ───────────────────────── 플레이
const JUDGE_UI = {
  perfect: { txt: 'PERFECT', color: '#ffe27a' },
  great: { txt: 'GREAT', color: '#7dffb0' },
  good: { txt: 'GOOD', color: '#7fd6ff' },
  miss: { txt: 'MISS', color: '#ff8fa3' },
};
const MILESTONES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500];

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
    pstreak: 0, rank: null, rankPunch: 0, rankUpT: -9, scorePunch: 0, rankPos: null,
  };
  input.reset();
  fxReset();
  S.paused = false;
  audio.setVolumes(settings.music, settings.sfx);
  audio.start(opts.calib ? null : song.buffer, PREROLL);
  show('play');
  if (!opts.calib) setTimeout(() => S.play && S.play.t < 0 && say('go', 4), 250);
}

function score(P) {
  return Math.round(SCORE.max * (SCORE.accShare * (P.acc / P.total) + (1 - SCORE.accShare) * (P.maxCombo / P.total)));
}

function applyJudge(n, judge, err, lane) {
  const P = S.play, G = SCORE.gauge;
  P.counts[judge]++;
  const x = L.laneX[n.lane], y = L.judgeY;
  if (judge === 'miss') {
    const lost = P.combo;
    P.combo = 0; P.pstreak = 0; P.gauge = Math.max(0, P.gauge - P.gaugeUnit * P.D.missMult);
    P.mascot = 'sad'; P.mascotT = 0.9;
    FX.flash[n.lane] = -1;
    floatText(x, y - L.R * 2, 'MISS', JUDGE_UI.miss.color, 0.9);
    if (lost >= 10) comboBreak(lost);
    else { FX.red = Math.max(FX.red, 0.14); shake(2.5); audio.miss(); vib(25); }
    if (!P.calib) updateRank(P);
    return;
  }
  const before = P.calib ? 0 : score(P);
  P.pstreak = judge === 'perfect' ? P.pstreak + 1 : 0;
  P.acc += SCORE.weight[judge];
  P.combo++; P.maxCombo = Math.max(P.maxCombo, P.combo); P.comboPunch = 1;
  if (P.combo >= 2) FX.ghosts.push({ n: P.combo, age: 0 });
  P.gauge = Math.min(100, P.gauge + P.gaugeUnit * G[judge]);
  if (err !== null) P.errs.push(err);
  const ui = JUDGE_UI[judge];
  const chain = judge === 'perfect' && P.pstreak >= 3 ? P.pstreak : 0;
  const sub = chain ? '×' + chain : err !== null && judge !== 'perfect' ? tr(err < 0 ? 'fx.early' : 'fx.late') : '';
  floatText(x, y - L.R * 2.1, ui.txt, ui.color, judge === 'perfect' ? 1.25 + Math.min(0.35, chain * 0.012) : 1, sub, judge === 'perfect', chain);
  hitFx(n, judge, lane, P);
  audio.hit(n.g, judge, P.combo);
  if (P.mascotT <= 0 || P.mascot !== 'sad') { P.mascot = P.combo >= 10 ? 'happy' : 'idle'; }
  if (P.calib) return;
  const gain = score(P) - before;
  if (gain > 0) { // 얻은 점수가 숫자로 튀어나와 점수판으로 날아간다
    FX.flies.push({ x, y: y - L.R * 3.1, txt: '+' + gain.toLocaleString(), color: ui.color, age: 0, big: judge === 'perfect' });
    if (FX.flies.length > 14) FX.flies.shift();
  }
  updateRank(P);
  const mile = MILESTONES.includes(P.combo);
  const sk = P.pstreak >= 100 ? P.pstreak % 50 === 0 : STREAK_STEPS.includes(P.pstreak);
  if (sk) streakFx(P, P.pstreak, !mile);
  if (mile) celebrate(P, P.combo);
  else if (P.combo % 10 === 0) { // 고지 사이의 10콤보마다 작은 축하
    const c = comboPos(); sparks(c.x, c.y, TIER_COLOR[feverTier(P.combo)], 14, 0.9); ring(c.x, c.y, '#ffffff', 1.6, 0.4);
    audio.miniCheer(); vib(25);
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
        if (Math.random() < 0.6) part('spark', L.laneX[n.lane] + (Math.random() - 0.5) * L.R * 1.4, L.judgeY, (Math.random() - 0.5) * 120, -500 - Math.random() * 400, 0.3, GESTURES[n.g].color, 2.5, 0);
        FX.punch[n.lane] = Math.max(FX.punch[n.lane], 0.35);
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
  const ap = fc && P.counts.great === 0 && P.counts.good === 0;
  const clear = P.gauge >= SCORE.gauge.clear;
  FX.banner = { txt: ap ? 'ALL PERFECT!!' : fc ? 'FULL COMBO!!' : clear ? 'CLEAR!' : tr('fx.tooBad'), age: 0, life: 1.9, big: true, tier: fc ? 4 : clear ? 2 : 0, rainbow: ap };
  say(ap ? 'allperfect' : fc ? 'fullcombo' : clear ? 'clear' : null, 5);
  if (fc || clear) {
    confetti(ap ? 220 : fc ? 160 : 100); FX.sun = 1; FX.white = ap ? 0.5 : 0.3; if (fc) FX.gold = 1; shake(fc ? 12 : 8); vib([40, 50, 40, 50, 90]);
    for (let i = 0; i < (ap ? 10 : fc ? 7 : 4); i++) FX.bursts.push({ at: 0.1 + i * 0.18, x: W * (0.12 + Math.random() * 0.76), y: H * (0.12 + Math.random() * 0.4), color: PALETTE[i % 5] });
    P.mascot = 'happy';
  } else P.mascot = 'sad';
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
      $('#set-msg').textContent = tr('set.calibDone', { d: (d >= 0 ? '+' : '') + d, now: settings[key] });
    } else $('#set-msg').textContent = tr('set.calibFail');
    S.play = null; S.mode = S.prevMode; openSettings();
    return;
  }
  const sc = score(P), rank = rankOf(sc);
  const key = P.song.id + ':' + P.D.key + (P.one ? ':1' : '');
  const prev = best[key], newRec = !prev || prev.score < sc;
  if (!AUTO && newRec) { best[key] = { score: sc, rank, combo: P.maxCombo }; LS.set('rpb.best', best); }
  const clear = P.gauge >= SCORE.gauge.clear, fc = P.counts.miss === 0;
  const ap = fc && P.counts.great === 0 && P.counts.good === 0;
  $('#r-banner').textContent = tr(ap ? 'res.ap' : fc ? 'res.fc' : clear ? 'res.clear' : 'res.fail');
  $('#r-banner').classList.toggle('rainbow', ap);
  $('#r-rank').dataset.rank = rank;
  for (const [id, on] of [['#r-fc', fc && !ap], ['#r-ap', ap], ['#r-nr', newRec]]) { const b = $(id); b.classList.remove('on'); b.hidden = !on; }
  $('#r-prev').textContent = newRec && prev ? tr('res.prev', { d: '+' + (sc - prev.score).toLocaleString() }) : '';
  $('#r-song').textContent = `${loc(P.song.title)} · ${P.D.label} Lv.${P.chart.level}${P.one ? tr('res.one') : ''}`;
  $('#r-rank').textContent = rank;
  $('#r-masc').className = `spr spr-${clear ? 'happy' : 'sad'}`;
  $('#r-p').textContent = P.counts.perfect; $('#r-g').textContent = P.counts.great; $('#r-o').textContent = P.counts.good; $('#r-m').textContent = P.counts.miss;
  const mean = P.errs.length ? P.errs.reduce((a, b) => a + b, 0) / P.errs.length : 0;
  const ms = Math.round(mean * 1000);
  const accPct = ((P.acc / P.total) * 100).toFixed(1);
  $('#r-extra').textContent = tr('res.extra', { combo: P.maxCombo, acc: accPct, gauge: Math.round(P.gauge) }) + (P.errs.length >= 8 ? tr('res.timing', { ms: Math.abs(ms), dir: ms === 0 ? '' : tr(ms < 0 ? 'fx.early' : 'fx.late') }).trimEnd() : '');
  const ab = $('#btn-apply-offset');
  ab.hidden = !(P.errs.length >= 10 && Math.abs(ms) >= 25);
  ab.onclick = () => {
    const k = S.mode === 'camera' ? 'offCam' : 'offKey';
    settings[k] = Math.max(-100, Math.min(300, settings[k] + Math.round(ms / 5) * 5)); LS.set('rpb.settings', settings);
    ab.hidden = true; toast(tr('toast.offset', { ms: settings[k] }));
  };
  // 점수 카운트업
  const el = $('#r-score'); const t0 = performance.now();
  let lastTick = 0;
  const tick = () => {
    const now = performance.now(), p = Math.min(1, (now - t0) / 1000);
    el.textContent = Math.round(sc * (1 - (1 - p) ** 3)).toLocaleString();
    if (p < 1 && now - lastTick > 55) { lastTick = now; audio.tick(p); }
    if (p < 1 && S.screen === 'result') requestAnimationFrame(tick);
  };
  S.lastPlay = { song: P.song, diff: P.D.key, score: sc, rank, counts: P.counts, maxCombo: P.maxCombo };
  S.play = null;
  show('result');
  tick();
  // 애니메이션 재시작
  const rk = $('#r-rank'); rk.style.animation = 'none'; void rk.offsetWidth; rk.style.animation = '';
  // 등급 도장이 찍히는 순간(애니메이션 0.9s 지연 + 0.5s의 착지점): 쾅 + 섬광 + 흔들림, 높은 등급은 폭죽
  const big = rank === 'S+' || rank === 'S';
  const at = (ms, fn) => setTimeout(() => S.screen === 'result' && fn(), ms);
  at(1180, () => {
    audio.stamp(big); shake(big ? 16 : 9); FX.white = Math.max(FX.white, big ? 0.55 : 0.3); vib(big ? [60, 40, 90] : 50);
    if (settings.shake) { const pn = $('#scr-result .panel'); pn.classList.remove('jolt'); void pn.offsetWidth; pn.classList.add('jolt'); }
    const fl = $('#flash'); fl.style.opacity = ''; fl.classList.remove('on'); void fl.offsetWidth; fl.style.setProperty('--a', big ? 0.75 : 0.4); fl.classList.add('on');
    const r = $('#r-rank').getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    ring(cx, cy, '#ffd23f', 2.4, 0.6); ring(cx, cy, '#ffffff', 1.6, 0.25, true); sparks(cx, cy, '#ffe27a', 26, 1.4); shards(cx, cy, '#ffd23f', 12, 1.2);
    if (clear) confetti(big ? 140 : 70);
    if (big) for (let i = 0; i < (rank === 'S+' ? 8 : 5); i++) FX.bursts.push({ at: 0.15 + i * 0.16, x: W * (0.1 + Math.random() * 0.8), y: H * (0.1 + Math.random() * 0.35), color: PALETTE[i % 5] });
  });
  at(1500, () => audio.fanfare(clear));
  if (fc) at(1750, () => { const b = $(ap ? '#r-ap' : '#r-fc'); b.classList.add('on'); audio.milestone(4, 4); });
  if (newRec) at(fc ? 2250 : 1800, () => { $('#r-nr').classList.add('on'); audio.newRecord(); say('newrecord', 3); FX.gold = 0.8; });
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
  $('#ready-title').textContent = tr(cam ? 'ready.camTitle' : 'ready.touchTitle');
  $('#ready-tip').textContent = cam
    ? (S.one ? tr('ready.tipOne') : tr('ready.tipTwo') + tr(free ? 'ready.tipFree' : 'ready.tipLanes')) + tr('ready.tipStart')
    : tr('ready.tipTouch') + tr(free ? 'ready.tipTouchFree' : 'ready.tipTouchLanes');
  $$('.chk kbd').forEach((e) => (e.style.display = cam ? 'none' : ''));
  $('#ready-bar').style.display = cam ? '' : 'none';
  $('#ready-status').style.display = cam ? '' : 'none';
  $('#scr-ready').style.justifyContent = cam ? 'flex-end' : ''; // 터치 모드는 스타일시트 값(가운데, 넘치면 스크롤)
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
    toast(tr('auto.trying'), 0);
    tracker.switchDelegate('CPU').then((okSw) => toast(tr(okSw ? 'auto.ok' : 'auto.fail'), 3500));
  } else if (S.noHandT > 12 && S.screen === 'ready') {
    S.noHandT = -30;
    toast(tr('auto.hint'), 6000);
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
    if (tracker) tracker.switchDelegate(dl.value === 'CPU' ? 'CPU' : 'GPU').then((okSw) => { $('#set-msg').textContent = okSw ? tr('set.delegateNow', { mode: tracker.delegate }) : ''; });
  };
  const md = $('#s-model'); md.value = settings.model === 'full' ? 'full' : 'fast';
  md.onchange = () => {
    settings.model = md.value; LS.set('rpb.settings', settings);
    if (tracker) { $('#set-msg').textContent = '…'; tracker.switchModel(md.value).then((okSw) => { $('#set-msg').textContent = okSw ? tr('set.modelNow', { mode: tr(tracker.modelKind === 'full' ? 'set.model.full' : 'set.model.fast') }) : ''; }); }
  };
  for (const [id, key] of [['vib', 'vib'], ['shake', 'shake'], ['fps', 'fps'], ['voice', 'voice']]) {
    const el = $('#s-' + id); el.checked = !!settings[key];
    el.onchange = () => { settings[key] = el.checked; LS.set('rpb.settings', settings); if (key === 'vib' && el.checked) vib(30); };
  }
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
  const song = { id: 'calib', title: tr('calib.title'), analysis: { bpm, period, beats, duration: 18 * period, energy: [], on: [], off: [], downbeat: 0 } };
  $('#set-msg').textContent = '';
  startPlay(song, 'easy', { calib: true, chart: { notes, judgments: 12, level: 0 } });
  S.play.calibKey = mode === 'camera' ? 'offCam' : 'offKey';
  toast(tr('calib.toast'), 3500);
}

// ───────────────────────── 버튼
let cheerTried = false;
const click = (id, fn) => $(id).addEventListener('click', () => {
  audio.ensure(); audio.ui();
  if (!cheerTried) { cheerTried = true; audio.loadSample('cheer', 'assets/sfx/cheer.mp3'); loadVoices(); } // VARCO 환호 효과음·아나운서 음성
  fn();
});
const toSelect = (mode) => { S.mode = mode; renderDetail(); show('select'); startPreview(); };
click('#btn-cam', async () => { if (await initCamera()) toSelect('camera'); });
click('#btn-cam-retry', async () => { if (await initCamera()) toSelect('camera'); });
click('#btn-cam-touch', () => toSelect('touch'));
click('#btn-touch', () => toSelect('touch'));
click('#btn-settings', openSettings);
click('#btn-set-close', () => { show(S.mode ? 'select' : 'title'); if (S.mode) startPreview(); });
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
  try { await ensureSong(s); } catch (e) { toast(tr('toast.loadFail2')); return; }
  enterReady();
});
click('#btn-ready-back', () => { show('select'); startPreview(); });
click('#btn-ready-go', go);
click('#btn-pause', togglePause);
click('#btn-resume', togglePause);
click('#btn-retry', () => { const P = S.play; S.paused = false; audio.resume(); startPlay(P.song, P.D.key); });
click('#btn-quit', () => { S.paused = false; audio.resume(); audio.stop(); S.play = null; renderDetail(); show('select'); startPreview(); });
click('#btn-r-retry', () => startPlay(S.lastPlay.song, S.lastPlay.diff));
click('#btn-r-next', () => { renderDetail(); show('select'); startPreview(); });

// ───────────────────────── 그리기
// 배경: 사진은 #bgl 레이어(CSS)에 있고, 화면마다 어둡게 덮는 정도만 바꾼다
function drawBg(dim) { setStyle(LY.bgl, '--dim', String(dim)); }
const FEVER_HUES = ['#ff78c8', '#ffb43c', '#5dffa9', '#35e0ff', '#8b5cff', '#ff5c7a'];
// 카메라: <video>를 그대로 화면에 띄운다(거울 반전·불투명도는 CSS). 캔버스에는 테두리만 그린다
function drawCamera(on) {
  if (!on || !tracker || !video.videoWidth) {
    if (LY.camKey !== 'off') {
      LY.camKey = 'off'; video.classList.remove('show');
      Object.assign(video.style, { left: '0px', top: '0px', width: '2px', height: '2px', clipPath: '' });
      LY.tint.style.display = 'none';
    }
    return;
  }
  const r = camRect();
  const playing = S.screen === 'play' || S.screen === 'pause';
  const key = `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w.toFixed(1)},${r.h.toFixed(1)},${r.fit}`;
  if (LY.camKey !== key) {
    LY.camKey = key;
    const box = { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', clipPath: r.fit ? 'inset(0 4px round 22px)' : '' };
    Object.assign(video.style, box); Object.assign(LY.tint.style, box, { display: 'block' });
    video.classList.add('show');
  }
  // 준비 화면에서는 내 손이 잘 보이도록 밝게, 플레이 중에는 노트가 잘 보이도록 설정값만큼
  setStyle(video, '--o', String(playing ? settings.cam : Math.max(settings.cam, 0.92)));
  setStyle(LY.tint, 'background-color', playing ? 'rgba(20,6,60,.25)' : 'rgba(20,6,60,.06)');
  if (r.fit) {
    ctx.save(); ctx.beginPath(); ctx.roundRect(r.x + 4, r.y, r.w - 8, r.h, 22);
    ctx.strokeStyle = 'rgba(53,224,255,.22)'; ctx.lineWidth = 12; ctx.stroke(); // 흐림 그림자 대신 넓고 옅은 선
    ctx.strokeStyle = 'rgba(53,224,255,.85)'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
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
  if (ok(IMG.hand_paper)) { ctx.globalAlpha = a * 0.7; drawSpr(ctx, IMG.hand_paper, cx - sz * 0.33, cy - sz * 0.33, sz * 0.66, sz * 0.66); ctx.globalAlpha = 1; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${Math.max(15, R * 0.5)}px "Jua",sans-serif`;
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,6,30,.85)'; ctx.lineJoin = 'round'; ctx.fillStyle = '#fff';
  const msg = tr('fx.guide');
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
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of HAND_LINKS) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); }
    const lw = Math.max(3, R * 0.09);
    ctx.strokeStyle = col; ctx.globalAlpha = 0.28; ctx.lineWidth = lw * 3; ctx.stroke(); // 빛 번짐(흐림 대신 넓은 선)
    ctx.globalAlpha = 0.95; ctx.lineWidth = lw; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath();
    const dr = Math.max(2, R * 0.06);
    for (const [x, y] of P) { ctx.moveTo(x + dr, y); ctx.arc(x, y, dr, 0, 7); }
    ctx.fill();
    const minY = Math.max(R * 1.6, Math.min(...P.map((p) => p[1])));
    const hx = Math.max(R, Math.min(W - R, r.x + h.cx * r.w));
    if (h.g) {
      const im = IMG[GESTURES[h.g].img];
      if (ok(im)) drawSpr(ctx, im, hx - R * 0.6, minY - R * 1.5, R * 1.2, R * 1.2);
    }
    ctx.restore();
  }
}
function drawStageFx(time, pulse, fever, tier = 0) {
  // 피버 단계가 오르면 바닥에서 불티가 올라온다
  if (tier > 0) {
    FX.ember += (4 + tier * 7) * FX.q * (1 / 60);
    while (FX.ember >= 1) { FX.ember--; part('ember', Math.random() * W, H + 6, (Math.random() - 0.5) * 60, -220 - Math.random() * 260 - tier * 40, 1.1 + Math.random() * 0.8, tier >= 4 ? PALETTE[Math.floor(Math.random() * 5)] : TIER_COLOR[tier], 1.5 + Math.random() * 2.5, -60); }
  }
  // 스포트라이트: #spots 레이어(흔들림은 CSS 애니메이션). 여기서는 밝기만 정한다
  // (예전 캔버스 그림은 더해 그리기라 더 밝았다: 같은 밝기로 보이게 1.5배)
  setStyle(LY.spots, 'opacity', Math.min(1, 1.5 * (0.05 + 0.14 * fever + 0.05 * pulse)).toFixed(2));
  // 바닥 이퀄라이저(색 문자열은 한 번만 만들고 투명도는 globalAlpha로)
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const n = EQ_COLORS.length, bw = W / n;
  ctx.globalAlpha = 0.22 + 0.2 * fever;
  for (let i = 0; i < n; i++) {
    const v = (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + time * 3.1) * Math.sin(i * 0.6 - time * 1.3))) * (0.25 + 0.75 * pulse);
    const h = v * H * (0.12 + 0.03 * tier);
    ctx.fillStyle = EQ_COLORS[i];
    ctx.fillRect(i * bw + 2, H - h, bw - 4, h);
  }
  ctx.restore();
  // 피버: 화면 가장자리 발광(SUPER FEVER부터는 색이 돈다)
  const a = fever > 0.4 ? (fever - 0.4) * 0.5 * (0.6 + 0.4 * pulse) * 1.6 : 0;
  vigLayer('fever', tier >= 3 ? FEVER_HUES[Math.floor(time * 1.2) % FEVER_HUES.length] : FEVER_HUES[0], a);
}
const EQ_COLORS = Array.from({ length: 28 }, (_, i) => `hsl(${280 + (i / 28) * 100},100%,65%)`);

function drawPlay(time, dt) {
  const P = S.play, R = L.R, t = P.t, JY = L.judgeY;
  const fever = Math.min(1, P.combo / 40), tier = feverTier(P.combo);
  // 레인
  for (let l = 0; l < L.n; l++) {
    const x = L.laneX[l], w = L.laneW;
    ctx.fillStyle = L.laneGrad; ctx.fillRect(x - w / 2, 0, w, JY + R * 2);
    const f = FX.flash[l];
    if (f) {
      ctx.globalAlpha = Math.abs(f); ctx.fillStyle = f > 0 ? L.flashW : L.flashR; ctx.fillRect(x - w / 2, 0, w, JY + R * 2); ctx.globalAlpha = 1;
      FX.flash[l] = f > 0 ? Math.max(0, f - dt * 5) : Math.min(0, f + dt * 4);
    }
    ctx.strokeStyle = tier ? `hsla(${(time * 90 + l * 60) % 360},100%,72%,${0.22 + 0.1 * tier})` : 'rgba(255,255,255,.16)'; ctx.lineWidth = 2 + tier;
    ctx.beginPath(); ctx.moveTo(x - w / 2, 0); ctx.lineTo(x - w / 2, JY + R * 2); ctx.moveTo(x + w / 2, 0); ctx.lineTo(x + w / 2, JY + R * 2); ctx.stroke();
    // 판정 링 + 지금 인식된 동작
    const hot = P.pstreak >= 10;
    const cur = L.n === 1 ? input.stable[0] || input.stable[1] : input.stable[l], col = cur ? GESTURES[cur].color : hot ? '#ffd23f' : '#ffffff';
    if (hot || tier >= 2) { // 판정 링 위로 불꽃이 솟는다(연속 PERFECT·피버가 길수록 세게)
      FX.fire += ((hot ? 26 + Math.min(40, P.pstreak * 0.4) : 0) + tier * 6) * FX.q * dt;
      while (FX.fire >= 1) {
        FX.fire--;
        const a = Math.random() * 6.283, rr = R * (0.9 + Math.random() * 0.3);
        part('dot', x + Math.cos(a) * rr, JY + Math.sin(a) * rr * 0.5, (Math.random() - 0.5) * 50, -260 - Math.random() * 260, 0.35 + Math.random() * 0.3, hot ? (Math.random() < 0.5 ? '#ffd23f' : '#ff9a3d') : TIER_COLOR[tier], 2.5 + Math.random() * 3.5, -300);
      }
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(x, JY, R * (1.16 + 0.07 * P.pulse + 0.24 * FX.punch[l]), 0, 7);
    ctx.strokeStyle = col; ctx.globalAlpha = 0.18 + 0.14 * P.pulse; ctx.lineWidth = R * (0.42 + 0.12 * P.pulse); ctx.stroke(); // 빛 번짐(흐림 대신 넓은 선)
    ctx.globalAlpha = 1; ctx.lineWidth = R * 0.13; ctx.stroke();
    FX.punch[l] = Math.max(0, FX.punch[l] - dt * 7);
    ctx.restore();
    ctx.fillStyle = 'rgba(10,6,30,.55)'; ctx.beginPath(); ctx.arc(x, JY, R * 1.05, 0, 7); ctx.fill();
    if (cur && ok(IMG[GESTURES[cur].img])) { ctx.globalAlpha = 0.5; drawSpr(ctx, IMG[GESTURES[cur].img], x - R * 0.7, JY - R * 0.7, R * 1.4, R * 1.4); ctx.globalAlpha = 1; }
  }
  // 마스코트(박자에 맞춰 통통)
  const mi = IMG['mascot_' + P.mascot];
  if (ok(mi)) {
    // 레인이 하나(한 손 모드)면 마스코트는 왼쪽 아래로 비켜선다
    const ms = L.n === 1 ? Math.min(R * 2.6, (W / 2 - L.laneW / 2) * 0.9) : Math.min(R * 3.4, (L.laneX[1] - L.laneX[0] - L.laneW) * 0.95);
    const mx = L.n === 1 ? (W / 2 - L.laneW / 2) / 2 : W / 2;
    const sy = 1 + 0.07 * P.pulse, sx = 1 - 0.04 * P.pulse, jump = P.mascot === 'happy' ? Math.abs(Math.sin(time * 9)) * R * 0.25 : 0;
    ctx.save(); ctx.translate(mx, JY + R * 1.2 - jump); ctx.scale(sx, sy);
    ctx.globalAlpha = 0.95; drawSpr(ctx, mi, -ms / 2, -ms, ms, ms); ctx.restore();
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
  drawFx(dt, time);

  // HUD
  ctx.textBaseline = 'middle';
  const prog = Math.max(0, Math.min(1, t / P.endAt));
  ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(0, 0, W, 5);
  ctx.fillStyle = L.prog; ctx.fillRect(0, 0, W * prog, 5);
  const fs = Math.max(13, R * 0.42);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `${fs}px "Jua",sans-serif`;
  const st = loc(P.song.title); ctx.fillText(st.length > 22 ? st.slice(0, 21) + '…' : st, 12, 12 + fs * 0.7);
  if (!P.calib) { ctx.fillStyle = P.D.color; ctx.font = `${fs * 0.85}px "Russo One",sans-serif`; ctx.fillText(`${P.D.label} Lv.${P.chart.level}`, 12, 12 + fs * 1.9); }
  if (!P.calib) {
    const target = score(P); P.shownScore += (target - P.shownScore) * Math.min(1, dt * 12);
    const sy = 14 + fs * 0.8, stxt = Math.round(P.shownScore).toLocaleString();
    ctx.textAlign = 'right'; ctx.font = `${fs * 1.5}px "Russo One",sans-serif`;
    const sw = ctx.measureText(stxt).width, sp2 = 1 + 0.22 * P.scorePunch;
    ctx.save(); ctx.translate(W - 12, sy); ctx.scale(sp2, sp2);
    ctx.fillStyle = P.scorePunch > 0.3 ? '#ffe27a' : '#fff'; ctx.fillText(stxt, 0, 0); ctx.restore();
    P.scorePunch = Math.max(0, P.scorePunch - dt * 5);
    // 실시간 등급: 점수 왼쪽에. 오르면 튀어 오르고 내려가면 붉게 흔들린다
    if (P.rank) {
      const rx = W - 12 - sw * 1.25 - fs * 1.4, rp = P.rankPunch; // 점수가 튕겨 커져도 겹치지 않게
      P.rankPos = { x: rx, y: sy };
      ctx.save(); ctx.translate(rx + (rp < 0 ? Math.sin(time * 60) * fs * 0.15 * -rp : 0), sy); ctx.scale(1 + 0.5 * Math.max(0, rp), 1 + 0.5 * Math.max(0, rp));
      ctx.textAlign = 'center'; ctx.font = `${fs * 1.5}px "Russo One",sans-serif`; ctx.lineJoin = 'round';
      ctx.lineWidth = fs * 0.25; ctx.strokeStyle = 'rgba(20,8,50,.9)'; ctx.strokeText(P.rank, 0, 0);
      ctx.fillStyle = rp < -0.2 ? '#ff8fa3' : RANK_COLOR[P.rank] || `hsl(${(time * 200) % 360},100%,72%)`; ctx.fillText(P.rank, 0, 0);
      ctx.restore();
      P.rankPunch = rp > 0 ? Math.max(0, rp - dt * 2.5) : Math.min(0, rp + dt * 2.5);
    }
    // 얻은 점수: 잠깐 떠 있다가 곡선을 그리며 점수판으로 빨려 들어간다
    const tx = W - 12 - sw / 2, ty = sy;
    ctx.textAlign = 'center';
    for (const f of FX.flies) {
      f.age += dt;
      const hold = 0.16, fly = 0.38;
      let fx = f.x, fy = f.y - Math.min(1, f.age / hold) * R * 0.4, a = 1, fsz = (f.big ? 0.5 : 0.42) * R * easeOutBack(f.age / 0.12);
      if (f.age > hold) {
        const k = Math.min(1, (f.age - hold) / fly), e = k * k;
        const sx0 = f.x, sy0 = f.y - R * 0.4, cx0 = sx0 + (tx - sx0) * 0.2, cy0 = ty + (sy0 - ty) * 0.1;
        fx = (1 - e) ** 2 * sx0 + 2 * (1 - e) * e * cx0 + e * e * tx; fy = (1 - e) ** 2 * sy0 + 2 * (1 - e) * e * cy0 + e * e * ty;
        fsz *= 1 - 0.45 * e; a = 1 - 0.3 * e;
        if (k >= 1 && !f.done) { f.done = true; P.scorePunch = 1; }
      }
      ctx.globalAlpha = a; ctx.font = `${fsz}px "Russo One",sans-serif`; ctx.lineWidth = R * 0.09; ctx.strokeStyle = 'rgba(20,8,50,.85)';
      ctx.strokeText(f.txt, fx, fy); ctx.fillStyle = f.color; ctx.fillText(f.txt, fx, fy);
    }
    ctx.globalAlpha = 1;
    FX.flies = FX.flies.filter((f) => !f.done);
    // 그루브 게이지
    const gw = Math.min(W * 0.34, 260), gx = W - 12 - gw, gy = 14 + fs * 1.9, gh = Math.max(8, fs * 0.5);
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, gh / 2); ctx.fill();
    const cl = P.gauge >= SCORE.gauge.clear;
    ctx.fillStyle = cl ? '#ffd23f' : '#35e0ff'; ctx.beginPath(); ctx.roundRect(gx, gy, Math.max(gh, gw * P.gauge / 100), gh, gh / 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(gx + gw * SCORE.gauge.clear / 100 - 1, gy - 3, 2, gh + 6);
  }
  // 콤보: 칠 때마다 튀어 오르고, 단계가 오를수록 색과 불빛이 달라진다
  ctx.textAlign = 'center';
  const cpos = comboPos(), cx = cpos.x, cy = cpos.y, base = R * (L.n === 1 ? 1.3 : 1.8);
  if (P.combo >= 2 && !P.ended) { // 곡이 끝나면 마무리 배너에 자리를 비켜 준다
    const tcol = tier >= 4 ? `hsl(${(time * 240) % 360},100%,72%)` : TIER_COLOR[tier];
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    if (tier) { // 숫자 뒤의 불빛
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, base * (1.1 + 0.25 * tier) * (1 + 0.08 * P.pulse));
      gr.addColorStop(0, tcol); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.16 + 0.05 * tier; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, base * 2.2, 0, 7); ctx.fill();
    }
    for (const g of FX.ghosts) { // 잔상: 숫자가 커지며 흩어진다
      g.age += dt; const k = g.age / 0.28; if (k >= 1) continue;
      ctx.globalAlpha = (1 - k) * 0.4; ctx.fillStyle = tcol; ctx.font = `${base * (1 + k * 1.1)}px "Russo One",sans-serif`;
      ctx.fillText(g.n, cx, cy);
    }
    FX.ghosts = FX.ghosts.filter((g) => g.age < 0.28);
    ctx.restore();
    const cs = base * (1 + 0.42 * P.comboPunch * P.comboPunch);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.06 * P.comboPunch);
    ctx.font = `${cs}px "Russo One",sans-serif`; ctx.lineJoin = 'round';
    ctx.lineWidth = R * 0.22; ctx.strokeStyle = 'rgba(20,8,50,.9)'; ctx.strokeText(P.combo, 0, 0);
    ctx.fillStyle = P.comboPunch > 0.6 ? '#ffffff' : tcol; ctx.fillText(P.combo, 0, 0);
    ctx.restore();
    ctx.font = `${R * 0.46}px "Russo One",sans-serif`; ctx.lineWidth = R * 0.1; ctx.strokeStyle = 'rgba(20,8,50,.9)';
    const label = tier >= 4 ? 'MAX FEVER' : tier >= 3 ? 'SUPER FEVER' : tier >= 2 ? 'FEVER' : 'COMBO';
    ctx.strokeText(label, cx, cy + base * 0.68); ctx.fillStyle = tier ? tcol : '#d8ccff'; ctx.fillText(label, cx, cy + base * 0.68);
  } else FX.ghosts.length = 0;
  // 카운트다운·안내
  if (t < 0.6) {
    const stp = t < 0 ? Math.ceil(-t / 0.6) : 0;
    if (stp <= 3) {
      const fr = t < 0 ? 1 - ((-t / 0.6) % 1 || 1) : t / 0.6;
      const txt = stp === 0 ? 'GO!' : String(stp);
      ctx.save(); ctx.globalAlpha = 1 - fr * 0.7;
      ctx.font = `${R * 3.4 * (1.25 - fr * 0.35)}px "Russo One",sans-serif`; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,63,164,.55)'; ctx.lineWidth = R * 0.5; ctx.strokeText(txt, W / 2, H * 0.45);
      ctx.fillStyle = '#fff'; ctx.fillText(txt, W / 2, H * 0.45); ctx.restore();
    }
  }
  if (t < 5 && !P.calib) {
    ctx.globalAlpha = Math.min(1, (5 - t) / 1); ctx.fillStyle = '#fff'; ctx.font = `${Math.max(14, R * 0.5)}px "Jua",sans-serif`;
    if (P.one) ctx.fillText(tr('fx.oneOk'), W / 2, JY + R * 1.9);
    else if (P.D.laneFree) ctx.fillText(tr('fx.anyOk'), W / 2, JY - R * 2.6);
    else { ctx.fillText(tr('fx.left'), L.laneX[0], JY + R * 1.9); ctx.fillText(tr('fx.right'), L.laneX[1], JY + R * 1.9); }
    ctx.globalAlpha = 1;
  }
  if (S.mode === 'camera' && tracker && tracker.hands.length === 0 && t > 0 && !P.ended) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; const tw = Math.min(W * 0.8, 360);
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H * 0.52, tw, R * 1.1, 14); ctx.fill();
    ctx.fillStyle = '#ffd23f'; ctx.font = `${Math.max(14, R * 0.44)}px "Jua",sans-serif`;
    ctx.fillText(tr('fx.noHand'), W / 2, H * 0.52 + R * 0.55);
  }
}

const easeOutBack = (p) => { const c = 2.2; p = Math.min(1, p); return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
function drawFx(dt, time = 0) {
  const R = L ? L.R : 40, JY = L ? L.judgeY : H * 0.7;
  // 예약된 불꽃놀이
  for (const b of FX.bursts) { b.at -= dt; if (b.at <= 0 && !b.done) { b.done = true; firework(b.x, b.y, b.color); } }
  FX.bursts = FX.bursts.filter((b) => !b.done);

  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  // 방사형 햇살(콤보 고지)
  if (FX.sun > 0) {
    const c = L ? comboPos() : { x: W / 2, y: H * 0.3 }, len = Math.max(W, H) * 1.2, nRay = 14;
    ctx.fillStyle = `rgba(255,220,120,${0.16 * FX.sun})`;
    ctx.beginPath();
    for (let i = 0; i < nRay; i++) {
      const a = (i / nRay) * 6.283 + time * 0.9, w = 0.1;
      ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(a - w) * len, c.y + Math.sin(a - w) * len); ctx.lineTo(c.x + Math.cos(a + w) * len, c.y + Math.sin(a + w) * len); ctx.closePath();
    }
    ctx.fill();
    FX.sun = Math.max(0, FX.sun - dt * 1.1);
  }
  // 빛기둥
  for (const p of FX.pillars) {
    p.age += dt; const k = 1 - p.age / p.life; if (k <= 0) continue;
    const w = (L ? L.laneW : 100) * (0.55 + 0.45 * k);
    const g = ctx.createLinearGradient(0, 0, 0, JY);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, p.color);
    ctx.globalAlpha = p.a * k * k; ctx.fillStyle = g; ctx.fillRect(p.x - w / 2, 0, w, JY);
  }
  FX.pillars = FX.pillars.filter((p) => p.age < p.life);
  // 충격파·섬광
  for (const r of FX.rings) {
    r.age += dt; const p = r.age / r.life; if (p >= 1) continue;
    if (r.fill) { ctx.globalAlpha = (1 - p) ** 2 * 0.85; ctx.fillStyle = r.color; ctx.beginPath(); ctx.arc(r.x, r.y, R * (0.7 + p * 1.1) * r.size, 0, 7); ctx.fill(); }
    else {
      const e = 1 - (1 - p) ** 3; // 빠르게 퍼졌다가 느려진다
      ctx.globalAlpha = Math.max(0, 1 - p); ctx.strokeStyle = r.color; ctx.lineWidth = R * 0.26 * (1 - p) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, R * (1.0 + e * 2.0 * r.size), 0, 7); ctx.stroke();
    }
  }
  FX.rings = FX.rings.filter((r) => r.age < r.life);
  // 터지는 노트
  for (const p of FX.pops) {
    p.age += dt; const k = p.age / 0.16; if (k >= 1) continue;
    const sz = R * 3.2 * (1 + k * 0.75); ctx.globalAlpha = (1 - k) * 0.9;
    if (noteSprites[p.g]) ctx.drawImage(noteSprites[p.g], p.x - sz / 2, p.y - sz / 2, sz, sz);
  }
  FX.pops = FX.pops.filter((p) => p.age < 0.16);
  // 입자
  ctx.lineCap = 'round';
  for (const p of FX.parts) {
    p.age += dt; if (p.age >= p.life) continue;
    p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    const a = Math.max(0, 1 - p.age / p.life);
    ctx.globalAlpha = a; ctx.fillStyle = p.color;
    if (p.type === 'spark') {
      p.vx *= 1 - dt * 3.5; p.vy *= 1 - dt * 3.5;
      ctx.strokeStyle = p.color; ctx.lineWidth = p.r * a + 0.5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); ctx.stroke();
    } else if (p.type === 'shard') {
      p.rot += p.vr * dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.beginPath(); ctx.moveTo(-p.r, -p.r * 0.6); ctx.lineTo(p.r, 0); ctx.lineTo(-p.r * 0.5, p.r * 0.8); ctx.closePath(); ctx.fill(); ctx.restore();
    } else if (p.type === 'conf') {
      p.vx *= 1 - dt * 1.2; p.rot += p.vr * dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.age * 9 + p.rot)); // 팔랑팔랑
      ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); ctx.restore();
    } else if (p.type === 'star') {
      p.vx *= 0.985;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.age * 9); ctx.fillRect(-p.r, -p.r * 0.35, p.r * 2, p.r * 0.7); ctx.fillRect(-p.r * 0.35, -p.r, p.r * 0.7, p.r * 2); ctx.restore();
    } else { // dot, ember
      p.vx *= 0.985;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.5 + a * 0.5), 0, 7); ctx.fill();
    }
  }
  FX.parts = FX.parts.filter((p) => p.age < p.life && p.y < H + 40);
  ctx.restore();

  // 판정 글자: 튀어나오며 커졌다가 자리 잡는다
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const f of FX.texts) {
    f.age += dt; const p = f.age / f.life;
    const sc = f.size * easeOutBack(f.age / 0.13);
    const y = f.y - p * R * 0.8;
    ctx.save(); ctx.translate(f.x, y); ctx.rotate(f.rot * (1 - Math.min(1, f.age / 0.2)));
    ctx.globalAlpha = p < 0.6 ? 1 : Math.max(0, 1 - (p - 0.6) / 0.4);
    const fs = R * 0.66 * sc;
    ctx.font = `${fs}px "Russo One",sans-serif`;
    ctx.lineWidth = R * 0.16; ctx.strokeStyle = 'rgba(20,8,50,.92)'; ctx.lineJoin = 'round';
    ctx.strokeText(f.txt, 0, 0);
    if (f.rainbow) { // PERFECT: 금빛이 흐르는 그러데이션
      const g = ctx.createLinearGradient(-fs * 2, 0, fs * 2, 0), o = (time * 1.6) % 1;
      g.addColorStop(0, '#ffe27a'); g.addColorStop(Math.max(0.01, Math.min(0.99, o)), '#ffffff'); g.addColorStop(1, '#ff9be3');
      ctx.fillStyle = g;
    } else ctx.fillStyle = f.color;
    ctx.fillText(f.txt, 0, 0);
    if (f.chain) { ctx.font = `${R * (0.5 + Math.min(0.25, f.chain * 0.008))}px "Russo One",sans-serif`; ctx.lineWidth = R * 0.12; ctx.strokeText(f.sub, 0, R * 0.66); ctx.fillStyle = f.chain >= 10 ? '#ffd23f' : '#fff3b0'; ctx.fillText(f.sub, 0, R * 0.66); }
    else if (f.sub) { ctx.font = `${R * 0.36}px "Jua",sans-serif`; ctx.lineWidth = R * 0.1; ctx.strokeText(f.sub, 0, R * 0.62); ctx.fillStyle = '#fff'; ctx.fillText(f.sub, 0, R * 0.62); }
    ctx.restore();
  }
  FX.texts = FX.texts.filter((f) => f.age < f.life);

  // 배너: 띠가 화면을 가로지르고 글자가 내리꽂힌다
  if (FX.banner) {
    const b = FX.banner; b.age += dt; const p = b.age / b.life;
    const y = b.big ? H * 0.46 : H * 0.135, fs = R * (b.big ? 1.5 : 1.05);
    const col = TIER_COLOR[b.tier || 2];
    const alpha = p < 0.78 ? 1 : Math.max(0, 1 - (p - 0.78) / 0.22);
    const sweep = Math.min(1, b.age / 0.18);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(W / 2, y); ctx.rotate(-0.045);
    const bh = fs * (b.sub ? 2.0 : 1.7);
    const g = ctx.createLinearGradient(-W, 0, W, 0);
    g.addColorStop(0, 'rgba(59,19,128,0)'); g.addColorStop(0.25, 'rgba(59,19,128,.88)'); g.addColorStop(0.75, 'rgba(120,20,110,.88)'); g.addColorStop(1, 'rgba(120,20,110,0)');
    ctx.fillStyle = g; ctx.fillRect(-W * sweep, -bh / 2, W * 2 * sweep, bh);
    ctx.fillStyle = col; ctx.fillRect(-W * sweep, -bh / 2, W * 2 * sweep, 3); ctx.fillRect(-W * sweep, bh / 2 - 3, W * 2 * sweep, 3);
    const sc = 1 + 1.6 * Math.max(0, 1 - b.age / 0.16) ** 2; // 크게 나타나 쾅 하고 자리 잡는다
    ctx.font = `${fs * sc}px "Black Han Sans","Russo One",sans-serif`;
    ctx.lineWidth = R * 0.2; ctx.strokeStyle = '#2a0d5c'; ctx.lineJoin = 'round';
    const ty = b.sub ? -fs * 0.26 : 0;
    ctx.strokeText(b.txt, 0, ty);
    if (b.rainbow) { const tw = ctx.measureText(b.txt).width, g2 = ctx.createLinearGradient(-tw / 2, 0, tw / 2, 0); for (let i = 0; i <= 6; i++) g2.addColorStop(i / 6, `hsl(${(time * 220 + i * 55) % 360},100%,70%)`); ctx.fillStyle = g2; }
    else ctx.fillStyle = '#ffe27a';
    ctx.fillText(b.txt, 0, ty);
    if (b.sub) { ctx.font = `${fs * 0.46}px "Russo One",sans-serif`; ctx.lineWidth = R * 0.12; ctx.strokeText(b.sub, 0, fs * 0.56); ctx.fillStyle = col; ctx.fillText(b.sub, 0, fs * 0.56); }
    ctx.restore();
    if (b.age >= b.life) FX.banner = null;
  }
  // 외침(PERFECT 연속): 옆에서 비스듬히 날아 들어와 멈췄다가 반대로 빠져나간다
  if (FX.callout) {
    const c = FX.callout; c.age += dt;
    const p = c.age / c.life, inn = Math.min(1, c.age / 0.14), out = Math.max(0, (p - 0.8) / 0.2);
    const fs = R * (1.05 + c.lv * 0.12), cp = comboPos(), cb = R * (L.n === 1 ? 1.3 : 1.8);
    const x = W / 2 + (1 - easeOutBack(inn)) * -W * 0.6 + out * out * W * 0.8, y = Math.min(JY - R * 1.7, cp.y + cb * 0.68 + R * 0.55 + fs * 0.62); // 콤보 글자 바로 아래
    ctx.save(); ctx.translate(x, y); ctx.transform(1, 0, -0.18, 1, 0, 0); ctx.globalAlpha = 1 - out;
    ctx.font = `${fs}px "Black Han Sans","Russo One",sans-serif`; ctx.lineJoin = 'round';
    const tw = ctx.measureText(c.txt).width;
    const g = ctx.createLinearGradient(0, -fs / 2, 0, fs / 2); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#ffe27a'); g.addColorStop(1, '#ff9a3d');
    ctx.fillStyle = 'rgba(40,14,80,.75)'; ctx.fillRect(-tw / 2 - fs * 0.5, -fs * 0.62, tw + fs, fs * 1.24 + R * 0.5);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-tw / 2 - fs * 0.5, -fs * 0.62, tw + fs, 3); ctx.fillRect(-tw / 2 - fs * 0.5, fs * 0.62 + R * 0.5 - 3, tw + fs, 3);
    ctx.lineWidth = R * 0.2; ctx.strokeStyle = '#2a0d5c'; ctx.strokeText(c.txt, 0, 0); ctx.fillStyle = g; ctx.fillText(c.txt, 0, 0);
    ctx.font = `${R * 0.4}px "Russo One","Jua",sans-serif`; ctx.lineWidth = R * 0.1; ctx.strokeText(c.sub, 0, fs * 0.62); ctx.fillStyle = '#fff3b0'; ctx.fillText(c.sub, 0, fs * 0.62);
    ctx.restore();
    if (c.age >= c.life) FX.callout = null;
  }
}

let lastTs = 0, frameAvg = 0.016;
// 설정의 "Show FPS": 화면 그리기 속도와 손 인식 속도를 왼쪽 아래에 표시
let fpsTxt = '', fpsT = 0;
function drawFps(dt) {
  fpsT -= dt;
  if (fpsT <= 0) {
    fpsT = 0.5;
    fpsTxt = `${Math.round(1 / frameAvg)} FPS · ${DPR.toFixed(2)}x`;
    if (tracker && S.mode === 'camera') {
      const f = tracker.frame, v = tracker.video;
      fpsTxt += ` · track ${Math.round(tracker.fps)}/s ${Math.round(tracker.detectMs)}ms ${tracker.useWorker ? 'worker' : 'main'} ${tracker.delegate} ${tracker.modelKind}${tracker.lightFix ? ' light:' + tracker.lightFix : ''}`;
      fpsTxt += `\nhands ${tracker.detections}/${tracker.frames} · cam ${v ? v.videoWidth + 'x' + v.videoHeight : '-'} → ${f ? f.width + 'x' + f.height : '-'}`;
      if (tracker.lastError) fpsTxt += `\nerr ${String(tracker.lastError).slice(0, 48)}`;
    }
  }
  // 줄을 나눠 그린다(폰 화면 폭에 맞게): 1줄 FPS·인식 속도, 2줄 손 찾은 횟수·카메라 크기, 3줄 마지막 오류
  ctx.font = '12px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  const lines = fpsTxt.split('\n').flatMap((l) => (ctx.measureText(l).width > W - 20 ? l.split(' · ') : [l]));
  let y = H - (S.mode === 'camera' && tracker ? 46 : 8) - (lines.length - 1) * 16;
  for (const l of lines) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(6, y - 15, ctx.measureText(l).width + 8, 17);
    ctx.fillStyle = '#5dffa9'; ctx.fillText(l, 10, y); y += 16;
  }
}
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016); lastTs = ts;
  const time = ts / 1000;
  if (S.play && !S.paused) updatePlay(dt);
  if (S.screen === 'ready') updateReady(dt);
  watchDetection(dt);
  updateChip(dt);

  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); // 캔버스는 투명: 아래의 배경·카메라 레이어가 비친다
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const P = S.play;
  const menuPulse = Math.exp(-((time % 0.6) / 0.6) * 5);
  const pulse = P ? P.pulse : menuPulse;
  const camOn = S.mode === 'camera' && tracker && ['select', 'ready', 'play', 'pause'].includes(S.screen);
  // 느린 기기에서는 입자 수를 자동으로 줄인다
  frameAvg = frameAvg * 0.95 + dt * 0.05;
  FX.q = frameAvg > 0.045 ? 0.4 : frameAvg > 0.03 ? 0.65 : 1;
  adaptScale(dt);
  ctx.save();
  // 흔들림·당김: 캔버스와 아래 레이어(배경·카메라)에 같은 이동을 준다
  let sx = 0, sy = 0, zm = 1;
  if (FX.shake > 0.3) { // 짧고 빠르게 잦아든다
    sx = (Math.random() - 0.5) * 2 * FX.shake; sy = (Math.random() - 0.5) * 2 * FX.shake;
    FX.shake *= Math.exp(-dt * 11);
  }
  if (FX.zoom > 0.0005) { // 타격 순간 화면이 살짝 당겨졌다 돌아온다
    zm = 1 + FX.zoom; FX.zoom *= Math.exp(-dt * 9);
  }
  ctx.translate(sx, sy);
  if (zm !== 1) { ctx.translate(W / 2, H / 2); ctx.scale(zm, zm); ctx.translate(-W / 2, -H / 2); }
  setStyle(LY.layers, 'transform', sx || sy || zm !== 1 ? `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${zm.toFixed(4)})` : 'none');
  drawBg(P ? 0.5 : S.screen === 'title' ? 0.25 : 0.45);
  drawCamera(camOn);
  drawStageFx(time, pulse, P ? Math.min(1, P.combo / 40) : 0.15, P ? feverTier(P.combo) : 0);
  if (P) drawPlay(time, dt); else drawFx(dt, time);
  if (camOn) drawHands();
  if (camOn && S.screen === 'ready' && tracker.hands.length === 0) drawHandGuide(time);
  ctx.restore();
  if (settings.fps) drawFps(dt);
  // 섬광·가장자리 번쩍임: 캔버스 위 레이어의 불투명도만 바꾼다
  setStyle(LY.wfx, 'opacity', FX.white > 0.004 ? FX.white.toFixed(3) : '0');
  if (FX.white > 0.004) FX.white *= Math.exp(-dt * 12);
  vigLayer('gold', '#ffc23f', Math.min(1, FX.gold) * 0.8); // PERFECT 연속·신기록: 가장자리가 금빛으로 번쩍
  if (FX.gold > 0.004) FX.gold *= Math.exp(-dt * 3.2);
  vigLayer('red', '#ff2850', Math.min(1, FX.red)); // 미스·콤보 끊김: 가장자리가 붉게 번쩍
  if (FX.red > 0.004) FX.red *= Math.exp(-dt * 6);
  requestAnimationFrame(frame);
}

// ───────────────────────── 언어
function refreshLang() {
  applyDom();
  const l = getLang();
  $$('#langsw button').forEach((b) => b.classList.toggle('sel', b.dataset.lang === l));
  $('#s-lang').value = l;
  if (S.songs.length) renderSongs();
  const sup = cameraSupport();
  if (!sup.ok) $('#title-warn span').innerHTML = '📷 ' + camHelp(sup.reason);
}
$$('#langsw button').forEach((b) => b.addEventListener('click', () => { audio.ensure(); audio.ui(); setLang(b.dataset.lang); refreshLang(); }));
$('#s-lang').addEventListener('change', (e) => { setLang(e.target.value); refreshLang(); });

// ───────────────────────── 시작
refreshLang();
// 캔버스에 그리는 글꼴은 미리 불러 둔다(안 쓰인 글꼴은 브라우저가 내려받지 않는다)
try { for (const f of ['20px "Jua"', '20px "Black Han Sans"', '20px "Russo One"']) document.fonts.load(f); } catch (e) {}
resize();
audio.musicVol = settings.music; audio.sfxVol = settings.sfx;
initSongs().then(() => { if (Q.get('mode') === 'touch') toSelect('touch'); });
{
  // 카메라를 쓸 수 없는 환경이면 첫 화면에서 바로 알려 준다
  const sup = cameraSupport();
  if (!sup.ok) {
    const w = $('#title-warn'); w.hidden = false; w.querySelector('span').innerHTML = '📷 ' + camHelp(sup.reason);
    $('#title-note').hidden = true;
    showNewTab($('#title-newtab'), sup.reason === 'embedded');
  } else if (!AUTO) {
    // 첫 화면에서 3초쯤 지나면(와이파이·데스크톱일 때만) 손 인식 파일을 미리 받아 둔다. 터치 모드를 골랐으면 받지 않는다
    setTimeout(() => {
      const go = () => { if (S.mode !== 'touch' && !tracker) prefetchTracking(true, settings.model); };
      if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 }); else go();
    }, 3000);
  }
}
// iframe 안에서는 화면을 눌러야 키보드 입력이 게임으로 들어온다
window.addEventListener('pointerdown', () => { try { window.focus(); } catch (e) {} }, { passive: true });
{
}
requestAnimationFrame(frame);
