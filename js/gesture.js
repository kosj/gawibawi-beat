// 손 동작 인식: MediaPipe Hand Landmarker(21개 관절) → 가위/바위/보 분류 → 레인별 입력 이벤트.
// gesture.live 와 같은 방식(웹캠 + MediaPipe 손 랜드마크 + 손가락 펴짐 판정)입니다.

import { LightRescue } from './light-fix.js';

const MP_VERSION = '0.10.14';
// 라이브러리는 공식 CDN. 바꾸려면 index.html에서 window.RPB_MEDIAPIPE = { bundle, wasm, model, modelFull } 로 덮어쓴다.
// 모델: 기본은 게임과 함께 올린 '빠른' 모델(관절 모델만 MediaPipe lite 크기, tools/build_lite_task.py),
// 설정에서 '정밀'을 고르면 MediaPipe 공식 모델(full). 하나를 못 받으면 다른 하나로 시작한다.
const MP = Object.assign({
  bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`,
  wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`,
  model: 'assets/models/hand_landmarker_lite.task',
  modelFull: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  testImage: 'assets/img/selftest_hands.jpg', // 자가진단용: 손이 분명히 찍힌 사진
}, globalThis.RPB_MEDIAPIPE || {});

// 손 인식 파일(모델 약 7.5MB, wasm 약 9MB)을 미리 받아 브라우저 캐시에 넣어 둔다. 나중에 인식기가 같은 주소를 받을 때 캐시에서 바로 읽는다.
// - 카메라 시작 때: 권한 창·카메라 켜기와 동시에 받기 시작(기다리는 시간이 겹친다)
// - 첫 화면에서 3초 뒤(idle=true). 둘 다 데스크톱에서, 데이터 절약 모드가 아닐 때만
let prefetched = false;
const modelUrl = (kind) => new URL(kind === 'full' ? MP.modelFull : MP.model, location.href).href;
export function prefetchTracking(idle = false, kind = 'fast') {
  if (prefetched || MP.videoUrl) return;
  const c = navigator.connection;
  if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return;
  // 휴대폰·태블릿은 하지 않는다: 브라우저에 따라 미리 받기와 인식기의 받기가 겹쳐 같은 파일을 두 번 받을 수 있다(데이터·메모리 낭비)
  const desktop = !/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
  if (!desktop || (c && c.type === 'cellular')) return;
  prefetched = true;
  const get = (u) => fetch(new URL(u, location.href).href, { mode: 'cors', credentials: 'omit', priority: 'low' }).then((r) => r.arrayBuffer()).catch(() => {});
  get(modelUrl(kind)); get(`${MP.wasm}/vision_wasm_internal.wasm`); get(`${MP.wasm}/vision_wasm_internal.js`);
}

// 카메라를 쓸 수 있는 환경인지 미리 확인한다(권한 창을 띄우기 전에 알 수 있는 것만).
// 반환: { ok } 또는 { ok:false, reason:'insecure'|'embedded'|'unsupported' }
export function cameraSupport() {
  if (typeof window === 'undefined') return { ok: false, reason: 'unsupported' };
  if (window.isSecureContext === false) return { ok: false, reason: 'insecure' };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { ok: false, reason: 'unsupported' };
  try {
    const fp = document.featurePolicy || document.permissionsPolicy;
    if (fp && fp.allowsFeature && fp.allowsFeature('camera') === false) return { ok: false, reason: 'embedded' };
  } catch (e) {}
  return { ok: true };
}

export const HAND_LINKS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]]; // [PIP, TIP] 검지·중지·약지·새끼

function dist(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = (a.z || 0) - (b.z || 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// 손가락 펴짐 비율: (손목→손끝) ÷ (손목→PIP 관절). 펴면 1.3~1.7, 접으면 0.6~0.9쯤 된다.
export function fingerRatios(pts) {
  const w = pts[0];
  return FINGERS.map(([pip, tip]) => dist(pts[tip], w) / (dist(pts[pip], w) + 1e-6));
}
// 히스테리시스: 접힌 손가락은 ENTER를 넘어야 '펴짐', 펴진 손가락은 EXIT 아래로 내려가야 '접힘'.
// MID는 전환 시각을 프레임 사이에서 보간할 때 쓰는 '가운데' 값, SURE는 확실한 자세로 볼 여유
export const RATIO = { ENTER: 1.14, EXIT: 1.04, MID: 1.09, SURE: 0.13 };
export function fingerStates(pts, prevExt, ratios) {
  const rs = ratios || fingerRatios(pts);
  return rs.map((r, i) => r > (prevExt && prevExt[i] ? RATIO.EXIT : RATIO.ENTER));
}

// 손가락 상태 → 'R'(바위) | 'S'(가위) | 'P'(보) | null(그 외)
export function classify(ext) {
  const [i, m, r, p] = ext;
  const n = i + m + r + p;
  if (n === 0) return 'R';
  if (i && m && !r && !p) return 'S';
  if (i && m && r) return 'P'; // 새끼손가락은 인식이 불안정해 조건에서 뺀다
  return null;
}

// 레인(왼손/오른손)별 입력 상태 기계. 카메라·키보드·터치가 모두 이것을 통해 게임에 입력을 넣는다.
export class LaneInput {
  constructor() {
    this.onOnset = null; // (lane, gesture, time) => void
    this.reset();
  }
  reset() {
    this.stable = [null, null];     // 확정된 현재 동작
    this.since = [0, 0];            // 그 동작이 시작된 시각
    this.cand = [null, null];
    this.candN = [0, 0];
    this.candT = [0, 0];
    this.lastSeen = [{ R: -9, S: -9, P: -9 }, { R: -9, S: -9, P: -9 }];
  }
  // 카메라 프레임마다 호출. confirm: 몇 프레임 연속으로 보여야 확정하는지(떨림 방지)
  // tStart: 이 동작으로 바뀐 순간(프레임 사이를 보간한 값). 없으면 t
  feed(lane, g, t, confirm = 2, tStart = t) {
    if (g === this.cand[lane]) this.candN[lane]++;
    else { this.cand[lane] = g; this.candN[lane] = 1; this.candT[lane] = tStart; }
    if (this.candN[lane] >= confirm && g !== this.stable[lane]) {
      this.stable[lane] = g;
      this.since[lane] = this.candT[lane];
      if (g && this.onOnset) this.onOnset(lane, g, this.candT[lane]);
    }
    if (this.stable[lane]) this.lastSeen[lane][this.stable[lane]] = t;
  }
  // 키보드·터치: 누르는 즉시 확정
  press(lane, g, t) { this.cand[lane] = g; this.candN[lane] = 99; this.candT[lane] = t; this.feed(lane, g, t, 1); }
  release(lane, g, t) { if (this.stable[lane] === g) this.feed(lane, null, t, 1); }
  // 동작 g를 (grace초 이내의 끊김은 봐주고) 유지 중인가
  holding(lane, g, t, grace = 0.25) {
    return this.stable[lane] === g || t - this.lastSeen[lane][g] < grace;
  }
}

export class HandTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.hands = [];       // [{ lane, g, pts(영상 정규좌표, 거울 반전 적용), cx, cy }]
    this.fps = 0;
    this.latency = 0;      // 촬영~처리 지연(ms) 추정
    this.onFrame = null;   // (hands, captureTimePerfMs) => void
    this.running = false;
    this._prevExt = [null, null];
    this._prevHand = [null, null]; // 레인별 직전 프레임 {r: 비율들, capT}
    this._lastT = 0;
    this.maxSide = 640;    // 인식에 넘길 프레임의 긴 변
    this._frameCap = 0;    // 가장 최근에 옮긴 카메라 프레임의 촬영 시각 추정
    this._sentSeq = 0;     // 워커로 보낸 마지막 프레임 번호
    this.frameSeq = 0;     // 지금까지 들어온 카메라 프레임 번호
    this.frames = 0;       // 처리한 프레임 수
    this.lastFrameAt = 0;  // 마지막으로 프레임을 처리한 시각(performance.now)
    this.lastError = '';
    this.delegate = '';
    this.numHands = 2;
    this.modelKind = 'fast'; // 'fast'(기본, 빠른 모델) | 'full'(공식 정밀 모델) — 실제로 쓰는 모델
    this.lightFix = '';      // 마지막 프레임에 쓴 빛 보정('' = 원본, js/light-fix.js)
    this._rescue = null;     // 메인 스레드로 인식할 때 쓰는 빛 보정
    this.detections = 0;   // 현재 처리 방식에서 손이 잡힌 프레임 수
    this.framesSince = 0;  // 현재 처리 방식으로 처리한 프레임 수
    this._soloLane = 0;
    this._make = null;
    this._cv = null;       // 인식에 넘길 프레임을 그려 두는 캔버스
    this.selfTest = {};    // 자가진단 결과 { GPU: true|false, CPU: true|false }
    this.gpuBroken = false;
    this.useWorker = false; // 손 인식을 워커(별도 스레드)에서 돌리는가
    this.worker = null;
    this.detectMs = 0;     // 한 장 인식에 걸린 시간(ms, 평균)
    this._busy = false; this._busySince = 0;
    this._req = 0; this._wait = new Map();
  }

  // ── 워커 통신
  _call(msg, transfer, timeoutMs = 60000) {
    const id = ++this._req;
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this._wait.delete(id); reject(new Error('worker timeout: ' + msg.op)); }, timeoutMs);
      this._wait.set(id, (r) => { clearTimeout(to); resolve(r); });
      this.worker.postMessage({ ...msg, id }, transfer || []);
    });
  }
  _onWorker(ev, onStage) {
    const m = ev.data;
    if (m.op === 'result') {
      this._busy = false;
      if (m.skipped) return;
      this.detectMs = this.detectMs ? this.detectMs * 0.9 + m.ms * 0.1 : m.ms;
      this.lightFix = m.light || '';
      this._handle(m, m.capT);
      this._adaptSize();
      // 처리하는 동안 새 카메라 프레임이 왔으면 다음 프레임을 기다리지 않고 바로 보낸다(쉬는 시간 없이)
      if (this.running && this.frameSeq > this._sentSeq) this._pump();
      return;
    }
    if (m.op === 'frameError') { this._busy = false; this.lastError = m.error; return; }
    if (m.op === 'stage') { onStage && onStage(m.stage); return; }
    const cb = this._wait.get(m.id);
    if (cb) { this._wait.delete(m.id); cb(m); }
  }
  async _bitmapOf(el, w, h) { return createImageBitmap(el === this.frame ? el : this._source(el, w, h)); }
  // 프레임 크기: 긴 쪽 640px까지(카메라가 더 크게 주면 줄여서 보낸다)
  _frameSize() {
    const vw = this.video.videoWidth || 480, vh = this.video.videoHeight || 640;
    const sc = Math.min(1, this.maxSide / Math.max(vw, vh));
    return [Math.round(vw * sc), Math.round(vh * sc)];
  }

  // 워커로 시작해 보고, 안 되면 false(호출한 쪽이 기존 방식으로 시작한다)
  async _initWorker(onStage, opts, img) {
    if (MP.noWorker || typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return false;
    let w;
    try { w = new Worker(new URL('./hand-worker.js', import.meta.url), { type: 'module' }); }
    catch (e) { this.lastError = 'worker: ' + (e.message || e); return false; }
    this.worker = w;
    w.onmessage = (ev) => this._onWorker(ev, onStage);
    w.onerror = (e) => { this.lastError = 'worker: ' + (e.message || 'error'); };
    try {
      const want = opts.model === 'full' ? 'full' : 'fast', other = want === 'full' ? 'fast' : 'full';
      const r = await this._call({ op: 'init', bundle: new URL(MP.bundle, location.href).href, wasm: new URL(MP.wasm, location.href).href, model: modelUrl(want), fallback: modelUrl(other), delegate: opts.delegate === 'CPU' ? 'CPU' : 'GPU', numHands: this.numHands }, null, 90000);
      if (!r.ok) throw new Error(r.error || 'init failed');
      this.delegate = r.delegate;
      this.modelKind = r.model === modelUrl(want) ? want : other;
      onStage('check');
      const [fw, fh] = this._frameSize();
      const test = async () => (img ? (await this._call({ op: 'selftest', bitmap: await this._bitmapOf(img, fw, fh) }, null, 30000)).ok : null);
      this.selfTest[this.delegate] = await test();
      if (this.delegate === 'GPU' && this.selfTest.GPU === false) {
        const sw = await this._call({ op: 'delegate', value: 'CPU' });
        if (sw.ok) {
          this.delegate = 'CPU';
          this.selfTest.CPU = await test();
          if (this.selfTest.CPU) this.gpuBroken = true;
          else { const back = await this._call({ op: 'delegate', value: 'GPU' }); if (back.ok) this.delegate = 'GPU'; } // 둘 다 실패면 GPU로
        }
      }
      this.useWorker = true;
      return true;
    } catch (e) {
      this.lastError = 'worker: ' + (e.message || e);
      try { w.terminate(); } catch (x) {}
      this.worker = null; this._wait.clear();
      return false;
    }
  }

  // 영상(또는 사진)을 2D 캔버스에 한 번 그려서 인식기에 넘긴다.
  // 일부 기기는 카메라 영상을 인식기가 직접 읽으면 빈 화면이 되는데, 캔버스를 거치면 화면에 보이는 그대로 전달된다.
  _source(el, w, h, key = 'test') {
    this._cvs = this._cvs || {};
    let c = this._cvs[key];
    if (!c) { c = this._cvs[key] = document.createElement('canvas'); c._g = c.getContext('2d'); }
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ew = el.videoWidth || el.naturalWidth || el.width, eh = el.videoHeight || el.naturalHeight || el.height;
    const sc = Math.min(w / ew, h / eh);
    if (Math.abs(ew * sc - w) < 1 && Math.abs(eh * sc - h) < 1) c._g.drawImage(el, 0, 0, w, h);
    else { // 비율이 다르면(자가진단 사진) 비율을 지켜 가운데에 맞춘다
      c._g.fillStyle = '#888'; c._g.fillRect(0, 0, w, h);
      c._g.drawImage(el, (w - ew * sc) / 2, (h - eh * sc) / 2, ew * sc, eh * sc);
    }
    return c;
  }
  // 카메라 프레임을 인식기로 보낼 때만 캔버스로 옮긴다(화면 표시는 <video>가 직접 한다).
  // 예전에는 새 프레임마다 옮겨 화면에도 썼는데, 인식이 그보다 느리면 옮긴 프레임 대부분이 버려졌다.
  // (예전에는 인식이 느린 기기에서 프레임을 480px로 줄였는데, 폰을 손에 들고 찍으면 손이 작게 잡혀
  //  손을 못 찾는 일이 생겨 없앴다. 프레임은 늘 긴 변 640px)
  _adaptSize() {}
  _grabFrame() {
    const [fw, fh] = this._frameSize();
    this.frame = this._source(this.video, fw, fh, 'frame');
    this.grabs = (this.grabs || 0) + 1;
    return this.frame;
  }
  // 새 카메라 프레임이 왔다는 표시(촬영 시각과 번호만 적는다)
  _newFrame(meta) {
    this._frameCap = this._capTime(meta);
    this.frameSeq = (this.frameSeq || 0) + 1;
  }

  // 자가진단: 손이 찍힌 사진을 넣어 지금 처리 방식이 실제로 손을 찾아내는지 본다. true/false, 사진이 없으면 null
  async _selfTest(img) {
    if (!img) return null;
    const w = this.video.videoWidth || 480, h = this.video.videoHeight || 640;
    try {
      for (let i = 0; i < 3; i++) {
        const res = this.landmarker.detectForVideo(this._source(img, w, h), performance.now());
        if (res && res.landmarks && res.landmarks.length) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
    } catch (e) { this.lastError = e.message || String(e); }
    return false;
  }

  // onStage(단계): 'camera' → 'library' → 'model' → 'check' → 'ready'. 실패하면 error.stage 에 멈춘 단계가 담긴다.
  // opts.delegate: 'GPU'(기본) 또는 'CPU'. opts.numHands: 찾을 손 개수(1 또는 2)
  async init(onStage = () => {}, opts = {}) {
    if (opts.numHands) this.numHands = opts.numHands;
    const fail = (stage, e) => { const err = new Error((e && e.message) || String(e)); err.stage = stage; err.name = (e && e.name) || 'Error'; return err; };
    onStage('camera');
    if (MP.videoUrl) {
      // 개발용: 카메라 대신 영상 파일로 인식을 시험한다(window.RPB_MEDIAPIPE.videoUrl)
      try { this.video.src = MP.videoUrl; this.video.loop = true; this.video.muted = true; await this.video.play(); }
      catch (e) { throw fail('camera', e); }
    } else {
      const sup = cameraSupport();
      if (!sup.ok) throw fail('camera', { name: sup.reason, message: sup.reason });
      prefetchTracking(false, opts.model); // 권한을 묻는 동안 인식 파일을 받기 시작
      try {
        let stream;
        const want = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } };
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: want }); }
        catch (e) {
          if (e.name !== 'OverconstrainedError' && e.name !== 'NotReadableError') throw e;
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true }); // 조건을 풀고 한 번 더
        }
        this.stream = stream;
        this.video.srcObject = stream;
        await this.video.play();
      } catch (e) { throw fail('camera', e); }
    }
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = MP.testImage; });
    onStage('library');
    // 1순위: 워커에서 인식(화면이 멈추지 않는다). 안 되면 아래의 기존 방식(같은 스레드)으로.
    if (await this._initWorker(onStage, opts, img)) {
      this._lastT = 0; this.detections = 0; this.framesSince = 0;
      onStage('ready');
      return;
    }
    onStage('library');
    let mp, fileset;
    try {
      mp = await import(/* @vite-ignore */ MP.bundle);
      fileset = await mp.FilesetResolver.forVisionTasks(MP.wasm);
    } catch (e) { throw fail('library', e); }
    onStage('model');
    // 검출 기준을 기본값(0.5)보다 낮춰, 가까이 있거나 어두운 곳의 손도 놓치지 않게 한다
    this.modelKind = opts.model === 'full' ? 'full' : 'fast';
    const make = (delegate) => mp.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl(this.modelKind), delegate },
      runningMode: 'VIDEO',
      numHands: this.numHands,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
    this._make = make;
    const first = opts.delegate === 'CPU' ? 'CPU' : 'GPU';
    const tryBoth = async () => {
      try { this.landmarker = await make(first); this.delegate = first; }
      catch (e) { if (first === 'CPU') throw e; this.landmarker = await make('CPU'); this.delegate = 'CPU'; }
    };
    try {
      try { await tryBoth(); }
      catch (e) { this.modelKind = this.modelKind === 'full' ? 'fast' : 'full'; await tryBoth(); } // 모델 파일을 못 받았으면 다른 모델로
    } catch (e) { throw fail('model', e); }
    // 자가진단: 일부 폰은 GPU 방식이 오류 없이 켜지지만 손을 하나도 못 찾는다. 사진으로 확인해 안 되면 CPU 방식으로 바꾼다.
    onStage('check');
    try {
      this.selfTest[this.delegate] = await this._selfTest(img);
      if (this.delegate === 'GPU' && this.selfTest.GPU === false) {
        const gpu = this.landmarker;
        try {
          this.landmarker = await make('CPU');
          this.selfTest.CPU = await this._selfTest(img);
          if (this.selfTest.CPU) { this.delegate = 'CPU'; this.gpuBroken = true; try { gpu.close(); } catch (e) {} }
          else { try { this.landmarker.close(); } catch (e) {} this.landmarker = gpu; } // 둘 다 실패면 판단 불가 → GPU 유지
        } catch (e) { this.landmarker = gpu; }
      }
    } catch (e) { this.lastError = e.message || String(e); }
    this._lastT = 0; this.detections = 0; this.framesSince = 0;
    onStage('ready');
  }

  start() {
    if (this.running) return;
    this.running = true;
    const v = this.video;
    const step = (now, meta) => {
      if (!this.running) return;
      if (v.readyState >= 2 && v.videoWidth) this._newFrame(meta);
      if (this.useWorker) this._pump(); else this._process(this._frameCap);
      v.requestVideoFrameCallback(step);
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
    else {
      let last = -1;
      const loop = () => {
        if (!this.running) return;
        if (v.currentTime !== last && v.readyState >= 2 && v.videoWidth) { last = v.currentTime; this._newFrame(null); if (this.useWorker) this._pump(); else this._process(this._frameCap); }
        requestAnimationFrame(loop);
      };
      loop();
    }
  }

  // 처리 방식을 바꾼다(일부 기기는 GPU 방식에서 손이 전혀 안 잡힌다). 성공하면 true
  async switchDelegate(delegate) {
    if (delegate === this.delegate) return false;
    if (this.useWorker) {
      try {
        const r = await this._call({ op: 'delegate', value: delegate });
        if (r.ok) { this.delegate = r.delegate; this.detections = 0; this.framesSince = 0; this._lastT = 0; }
        return !!r.ok;
      } catch (e) { this.lastError = e.message || String(e); return false; }
    }
    if (!this._make) return false;
    const old = this.landmarker;
    this.landmarker = null; // 바꾸는 동안 처리 중단
    try {
      const lm = await this._make(delegate);
      this.landmarker = lm; this.delegate = delegate;
      this.detections = 0; this.framesSince = 0; this._lastT = 0;
      try { old && old.close && old.close(); } catch (e) {}
      return true;
    } catch (e) { this.landmarker = old; this.lastError = e.message || String(e); return false; }
  }
  // 모델 바꾸기: 'fast' | 'full'. 성공하면 true
  async switchModel(kind) {
    kind = kind === 'full' ? 'full' : 'fast';
    if (kind === this.modelKind) return false;
    if (this.useWorker) {
      try {
        const r = await this._call({ op: 'model', value: modelUrl(kind) });
        if (r.ok) { this.modelKind = kind; this.detections = 0; this.framesSince = 0; this._lastT = 0; this.detectMs = 0; }
        else if (r.error) this.lastError = 'model: ' + r.error;
        return !!r.ok;
      } catch (e) { this.lastError = e.message || String(e); return false; }
    }
    if (!this._make) return false;
    const old = this.landmarker, oldKind = this.modelKind;
    this.landmarker = null; this.modelKind = kind;
    try {
      this.landmarker = await this._make(this.delegate);
      this.detections = 0; this.framesSince = 0; this._lastT = 0; this.detectMs = 0;
      try { old && old.close && old.close(); } catch (e) {}
      return true;
    } catch (e) { this.landmarker = old; this.modelKind = oldKind; this.lastError = e.message || String(e); return false; }
  }
  async setNumHands(n) {
    if (n === this.numHands) return;
    this.numHands = n;
    if (this.useWorker) { try { await this._call({ op: 'hands', value: n }); } catch (e) { this.lastError = e.message || String(e); } return; }
    try { if (this.landmarker && this.landmarker.setOptions) await this.landmarker.setOptions({ numHands: n }); } catch (e) { this.lastError = e.message || String(e); }
  }

  // 촬영 시각 추정: 브라우저가 알려 주면(captureTime) 그 값, 아니면 프레임이 화면에 넘어온 시각(presentationTime)에서
  // 카메라 처리 지연을 뺀 값. 콜백이 불린 시각을 쓰는 것보다 프레임마다 흔들림이 적다.
  _capTime(meta) {
    const now = performance.now();
    if (meta && meta.captureTime && meta.captureTime < now && now - meta.captureTime < 500) return meta.captureTime;
    if (meta && meta.presentationTime && meta.presentationTime <= now && now - meta.presentationTime < 200) return meta.presentationTime - 60;
    return now - 70;
  }
  stop() { this.running = false; }
  destroy() { this.stop(); this.stream?.getTracks().forEach((t) => t.stop()); this.landmarker?.close?.(); try { this.worker?.terminate(); } catch (e) {} }

  _process(captureTime) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || !v.videoWidth) return;
    if (this.frameSeq <= this._sentSeq) return; // 이미 처리한 프레임
    const now = performance.now();
    if (now <= this._lastT) return;
    this._sentSeq = this.frameSeq;
    this._grabFrame();
    let res;
    const t0 = performance.now();
    if (!this._rescue) this._rescue = new LightRescue();
    try {
      res = this.landmarker.detectForVideo(this._rescue.input(this.frame), now);
      this._rescue.report(!!(res.landmarks && res.landmarks.length)); this.lightFix = this._rescue.used;
    } catch (e) { this.lastError = e.message || String(e); return; }
    const ms = performance.now() - t0;
    this.detectMs = this.detectMs ? this.detectMs * 0.9 + ms * 0.1 : ms;
    this._handle(res, captureTime || now - 70);
    this._adaptSize();
  }

  // 워커로 프레임 보내기: 앞 프레임을 처리하는 중이면 보내지 않고, 처리가 끝나는 즉시 그때의 최신 프레임을 보낸다
  _pump() {
    const v = this.video;
    if (!this.worker || v.readyState < 2 || !v.videoWidth) return;
    const now = performance.now();
    if (this._busy && now - this._busySince < 2000) return;
    if (this.frameSeq <= this._sentSeq) return; // 이미 보낸 프레임
    this._busy = true; this._busySince = now; this._sentSeq = this.frameSeq;
    const capT = this._frameCap || now - 70;
    this._bitmapOf(this._grabFrame(), 0, 0).then((bitmap) => {
      try { this.worker.postMessage({ op: 'frame', bitmap, capT }, [bitmap]); }
      catch (e) { this._busy = false; this.lastError = e.message || String(e); }
    }, (e) => { this._busy = false; this.lastError = e.message || String(e); });
  }

  // 인식 결과(관절 좌표) → 손 목록·동작 분류. 워커·같은 스레드 방식이 함께 쓴다
  _handle(res, capT) {
    const v = this.video;
    const now = performance.now();
    this.frames++; this.framesSince++; this.lastFrameAt = now;
    const dt = now - this._lastT; this._lastT = now;
    if (dt < 1000) this.fps = this.fps ? this.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    // capT: 촬영 시각(Chrome은 실제 값, 아니면 평균적인 카메라 지연 70ms를 가정)
    this.latency = this.latency * 0.9 + (performance.now() - capT) * 0.1;

    const aspect = v.videoWidth / v.videoHeight;
    const found = [];
    const n = res.landmarks ? res.landmarks.length : 0;
    for (let h = 0; h < n; h++) {
      const lm = res.landmarks[h];
      const world = res.worldLandmarks && res.worldLandmarks[h];
      // 분류는 실제 3D 좌표(world)가 있으면 그것으로, 없으면 화면 비율을 보정한 2D로 한다
      const src = world || lm.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }));
      const pts = lm.map((p) => ({ x: 1 - p.x, y: p.y })); // 거울처럼 좌우 반전
      const cx = (pts[0].x + pts[5].x + pts[17].x) / 3, cy = (pts[0].y + pts[5].y + pts[17].y) / 3;
      // 화면 밖으로 나간 관절이 많으면 손이 잘린 것(너무 가깝거나 가장자리)
      const out = lm.reduce((c, p) => c + (p.x < 0.01 || p.x > 0.99 || p.y < 0.01 || p.y > 0.99 ? 1 : 0), 0);
      found.push({ src, pts, cx, cy, clipped: out >= 4 });
    }
    if (n) this.detections++;
    // 화면 왼쪽 손 = 왼손 레인(0), 오른쪽 손 = 오른손 레인(1)
    found.sort((a, b) => a.cx - b.cx);
    if (found.length === 2) { found[0].lane = 0; found[1].lane = 1; }
    else if (found.length === 1) {
      // 한 손만 보일 때는 가운데 근처에서 레인이 오락가락하지 않게 여유를 둔다
      const c = found[0].cx;
      this._soloLane = c < 0.42 ? 0 : c > 0.58 ? 1 : this._soloLane;
      found[0].lane = this._soloLane;
    }
    const ext = [null, null], prevHand = [null, null];
    for (const f of found.slice(0, 2)) {
      const r = fingerRatios(f.src), pe = this._prevExt[f.lane], e = fingerStates(null, pe, r);
      ext[f.lane] = e;
      f.ext = e;
      f.g = classify(e);
      f.capT = capT;
      // 확실한 자세: 모든 손가락이 경계(MID)에서 충분히 떨어져 있다 → 한 프레임만 보고도 확정해도 된다.
      // 가위는 바위↔보로 바뀌는 도중에 잠깐 비칠 수 있어(손가락이 차례로 펴지거나 접힐 때) 늘 두 프레임을 본다
      f.sure = (f.g === 'R' || f.g === 'P') && r.every((x) => Math.abs(x - RATIO.MID) > RATIO.SURE);
      // 전환 시각 보간: 직전 프레임과 이번 프레임 사이 어디쯤에서 손가락이 경계를 넘었는지 비율로 추정한다.
      // 인식이 초당 15~30장이라 생기는 33~66ms의 계단(늦게 잡히는 오차)을 줄인다.
      f.tOn = capT;
      const ph = this._prevHand[f.lane];
      if (ph && pe && capT - ph.capT < 200 && capT > ph.capT) {
        let k = 0;
        for (let i = 0; i < 4; i++) {
          if (e[i] === pe[i]) continue;
          const r0 = ph.r[i], r1 = r[i];
          if (Math.abs(r1 - r0) > 1e-6) k = Math.max(k, Math.min(1, Math.max(0, (RATIO.MID - r0) / (r1 - r0))));
        }
        if (k > 0) f.tOn = ph.capT + k * (capT - ph.capT);
      }
      prevHand[f.lane] = { r, capT };
      delete f.src;
    }
    this._prevExt = ext;
    this._prevHand = prevHand;
    this.hands = found.slice(0, 2);
    if (this.onFrame) this.onFrame(this.hands, capT);
  }
}
