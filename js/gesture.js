// 손 동작 인식: MediaPipe Hand Landmarker(21개 관절) → 가위/바위/보 분류 → 레인별 입력 이벤트.
// gesture.live 와 같은 방식(웹캠 + MediaPipe 손 랜드마크 + 손가락 펴짐 판정)입니다.

const MP_VERSION = '0.10.14';
// 기본은 공식 CDN. 직접 호스팅하려면 index.html에서 window.RPB_MEDIAPIPE = { bundle, wasm, model } 로 바꿀 수 있다.
const MP = Object.assign({
  bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`,
  wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`,
  model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  testImage: 'assets/img/selftest_hands.jpg', // 자가진단용: 손이 분명히 찍힌 사진
}, globalThis.RPB_MEDIAPIPE || {});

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

// 손가락이 펴졌는지: 손끝이 PIP 관절보다 손목에서 충분히 멀면 편 것.
// prevExt(직전 상태)를 주면 경계에서 떨리지 않도록 히스테리시스를 건다.
export function fingerStates(pts, prevExt) {
  const w = pts[0];
  return FINGERS.map(([pip, tip], i) => {
    const r = dist(pts[tip], w) / (dist(pts[pip], w) + 1e-6);
    const th = prevExt && prevExt[i] ? 1.02 : 1.16;
    return r > th;
  });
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
  feed(lane, g, t, confirm = 2) {
    if (g === this.cand[lane]) this.candN[lane]++;
    else { this.cand[lane] = g; this.candN[lane] = 1; this.candT[lane] = t; }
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
    this._lastT = 0;
    this.frames = 0;       // 처리한 프레임 수
    this.lastFrameAt = 0;  // 마지막으로 프레임을 처리한 시각(performance.now)
    this.lastError = '';
    this.delegate = '';
    this.numHands = 2;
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
      this._handle(m, m.capT);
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
    const sc = Math.min(1, 640 / Math.max(vw, vh));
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
      const r = await this._call({ op: 'init', bundle: new URL(MP.bundle, location.href).href, wasm: new URL(MP.wasm, location.href).href, model: new URL(MP.model, location.href).href, delegate: opts.delegate === 'CPU' ? 'CPU' : 'GPU', numHands: this.numHands }, null, 90000);
      if (!r.ok) throw new Error(r.error || 'init failed');
      this.delegate = r.delegate;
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
  // 새 카메라 프레임을 한 번만 캔버스로 옮긴다. 화면 표시(main.js)와 손 인식이 이 캔버스를 같이 쓴다.
  // (영상을 화면에 직접 매 프레임 그리면 기기에 따라 프레임마다 색 변환이 일어나 무척 느리다)
  _grabFrame() {
    const [fw, fh] = this._frameSize();
    this.frame = this._source(this.video, fw, fh, 'frame');
    this.frameSeq = (this.frameSeq || 0) + 1;
    return this.frame;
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
    const make = (delegate) => mp.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MP.model, delegate },
      runningMode: 'VIDEO',
      numHands: this.numHands,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
    this._make = make;
    const first = opts.delegate === 'CPU' ? 'CPU' : 'GPU';
    try {
      try { this.landmarker = await make(first); this.delegate = first; }
      catch (e) { if (first === 'CPU') throw e; this.landmarker = await make('CPU'); this.delegate = 'CPU'; }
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
      const cap = meta && meta.captureTime ? meta.captureTime : null;
      if (v.readyState >= 2 && v.videoWidth) this._grabFrame();
      if (this.useWorker) this._pump(cap); else this._process(cap);
      v.requestVideoFrameCallback(step);
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
    else {
      let last = -1;
      const loop = () => {
        if (!this.running) return;
        if (v.currentTime !== last && v.readyState >= 2 && v.videoWidth) { last = v.currentTime; this._grabFrame(); if (this.useWorker) this._pump(null); else this._process(null); }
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
  async setNumHands(n) {
    if (n === this.numHands) return;
    this.numHands = n;
    if (this.useWorker) { try { await this._call({ op: 'hands', value: n }); } catch (e) { this.lastError = e.message || String(e); } return; }
    try { if (this.landmarker && this.landmarker.setOptions) await this.landmarker.setOptions({ numHands: n }); } catch (e) { this.lastError = e.message || String(e); }
  }

  stop() { this.running = false; }
  destroy() { this.stop(); this.stream?.getTracks().forEach((t) => t.stop()); this.landmarker?.close?.(); try { this.worker?.terminate(); } catch (e) {} }

  _process(captureTime) {
    const v = this.video;
    if (!this.landmarker || !this.frame || v.readyState < 2 || !v.videoWidth) return;
    const now = performance.now();
    if (now <= this._lastT) return;
    let res;
    const t0 = performance.now();
    try { res = this.landmarker.detectForVideo(this.frame, now); } catch (e) { this.lastError = e.message || String(e); return; }
    const ms = performance.now() - t0;
    this.detectMs = this.detectMs ? this.detectMs * 0.9 + ms * 0.1 : ms;
    this._handle(res, captureTime && captureTime < now && now - captureTime < 500 ? captureTime : now - 70);
  }

  // 워커로 프레임 보내기: 앞 프레임을 처리하는 중이면 이번 프레임은 건너뛴다(밀리지 않게)
  _pump(captureTime) {
    const v = this.video;
    if (!this.worker || !this.frame || v.readyState < 2 || !v.videoWidth) return;
    const now = performance.now();
    if (this._busy && now - this._busySince < 2000) return;
    this._busy = true; this._busySince = now;
    const capT = captureTime && captureTime < now && now - captureTime < 500 ? captureTime : now - 70;
    this._bitmapOf(this.frame, 0, 0).then((bitmap) => {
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
    const ext = [null, null];
    for (const f of found.slice(0, 2)) {
      const e = fingerStates(f.src, this._prevExt[f.lane]);
      ext[f.lane] = e;
      f.ext = e;
      f.g = classify(e);
      delete f.src;
    }
    this._prevExt = ext;
    this.hands = found.slice(0, 2);
    if (this.onFrame) this.onFrame(this.hands, capT);
  }
}
