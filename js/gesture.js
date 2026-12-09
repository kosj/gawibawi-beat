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
  }

  // 영상(또는 사진)을 2D 캔버스에 한 번 그려서 인식기에 넘긴다.
  // 일부 기기는 카메라 영상을 인식기가 직접 읽으면 빈 화면이 되는데, 캔버스를 거치면 화면에 보이는 그대로 전달된다.
  _source(el, w, h) {
    if (!this._cv) { this._cv = document.createElement('canvas'); this._cx = this._cv.getContext('2d'); }
    if (this._cv.width !== w || this._cv.height !== h) { this._cv.width = w; this._cv.height = h; }
    const ew = el.videoWidth || el.naturalWidth || el.width, eh = el.videoHeight || el.naturalHeight || el.height;
    if (ew === w && eh === h) this._cx.drawImage(el, 0, 0, w, h);
    else { // 크기가 다르면(자가진단 사진) 비율을 지켜 가운데에 맞춘다
      const sc = Math.min(w / ew, h / eh);
      this._cx.fillStyle = '#888'; this._cx.fillRect(0, 0, w, h);
      this._cx.drawImage(el, (w - ew * sc) / 2, (h - eh * sc) / 2, ew * sc, eh * sc);
    }
    return this._cv;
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
      const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = MP.testImage; });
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
      this._process(meta && meta.captureTime ? meta.captureTime : null);
      v.requestVideoFrameCallback(step);
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
    else {
      let last = -1;
      const loop = () => {
        if (!this.running) return;
        if (v.currentTime !== last) { last = v.currentTime; this._process(null); }
        requestAnimationFrame(loop);
      };
      loop();
    }
  }

  // 처리 방식을 바꾼다(일부 기기는 GPU 방식에서 손이 전혀 안 잡힌다). 성공하면 true
  async switchDelegate(delegate) {
    if (!this._make || delegate === this.delegate) return false;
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
    try { if (this.landmarker && this.landmarker.setOptions) await this.landmarker.setOptions({ numHands: n }); } catch (e) { this.lastError = e.message || String(e); }
  }

  stop() { this.running = false; }
  destroy() { this.stop(); this.stream?.getTracks().forEach((t) => t.stop()); this.landmarker?.close?.(); }

  _process(captureTime) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || !v.videoWidth) return;
    const now = performance.now();
    if (now <= this._lastT) return;
    let res;
    try { res = this.landmarker.detectForVideo(this._source(v, v.videoWidth, v.videoHeight), now); } catch (e) { this.lastError = e.message || String(e); return; }
    this.frames++; this.framesSince++; this.lastFrameAt = now;
    const dt = now - this._lastT; this._lastT = now;
    if (dt < 1000) this.fps = this.fps ? this.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    // 촬영 시각을 알 수 있으면(Chrome) 그것을 쓰고, 아니면 평균적인 카메라 지연 70ms를 가정한다
    const capT = captureTime && captureTime < now && now - captureTime < 500 ? captureTime : now - 70;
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
