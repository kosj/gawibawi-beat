// 손 인식 전용 워커: MediaPipe 손 인식을 화면 그리는 스레드와 분리해 돌린다.
// 메인 스레드는 카메라 프레임을 ImageBitmap으로 보내고, 이 워커가 관절 좌표를 돌려준다.
// 인식이 오래 걸려도(특히 CPU 방식) 게임 화면은 멈추지 않는다.
//
// 메시지(메인 → 워커)          응답(워커 → 메인)
//   {id, op:'init', ...}        {id, ok, delegate, model} | {id, error, stage}   (model 을 못 쓰면 fallback 모델로)
//   {id, op:'selftest', bitmap} {id, ok:true|false}
//   {id, op:'delegate', value}  {id, ok, delegate}
//   {id, op:'hands', value}     {id, ok}
//   {id, op:'model', value}     {id, ok, model}       (value: 모델 주소)
//   {op:'frame', bitmap, capT}  {op:'result', capT, landmarks, worldLandmarks, ms, light} | {op:'frameError', error}
//                               light: 빛 보정을 썼으면 그 이름('clahe' | 'gamma' | 'stretch'), 아니면 '' (js/light-fix.js)

import { LightRescue } from './light-fix.js';

let mp = null, fileset = null, landmarker = null, cfg = null, delegate = '';
const rescue = new LightRescue(); // 손을 계속 못 찾을 때만 보정본을 넣어 본다
let loaderJs = ''; // wasm 로더 스크립트 본문(인식기를 새로 만들 때마다 다시 실행해야 한다)
let lastTs = 0;

const reply = (msg, transfer) => self.postMessage(msg, transfer || []);
const ts = () => { const t = Math.max(performance.now(), lastTs + 1); lastTs = t; return t; }; // 매번 커지는 시각

function make(d) {
  // MediaPipe는 인식기를 하나 만들 때마다 전역 ModuleFactory를 쓰고 지운다. 워커에서는 라이브러리가 로더를
  // 스스로 다시 부르지 못하게 해 두었으므로(아래 init), 두 번째부터(처리 방식·모델 바꾸기, GPU 실패 뒤 CPU) 직접 다시 실행한다.
  if (!self.ModuleFactory && loaderJs) (0, eval)(loaderJs);
  return mp.HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: cfg.model, delegate: d },
    runningMode: 'VIDEO',
    numHands: cfg.numHands,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
}

async function init(m) {
  cfg = m;
  try {
    mp = await import(m.bundle);
    fileset = await mp.FilesetResolver.forVisionTasks(m.wasm);
    // 모듈 워커에서는 importScripts를 쓸 수 없어, MediaPipe가 wasm 로더를 importScripts로 부르면 실패한다.
    // 로더를 직접 받아 실행해 두고 경로를 지워, 라이브러리가 importScripts를 부르지 않게 한다.
    if (fileset && fileset.wasmLoaderPath) {
      const r = await fetch(fileset.wasmLoaderPath);
      if (!r.ok) throw new Error('wasm loader ' + r.status);
      loaderJs = await r.text();
      delete fileset.wasmLoaderPath;
    }
  } catch (e) { return { error: String(e && e.message || e), stage: 'library' }; }
  reply({ op: 'stage', stage: 'model' });
  // 고른 모델(GPU→CPU 순)로 만들어 보고, 모델 파일을 못 받는 등으로 안 되면 다른 모델로
  const first = m.delegate === 'CPU' ? 'CPU' : 'GPU';
  const models = [m.model, m.fallback].filter((x, i, a) => x && a.indexOf(x) === i);
  let err = null;
  for (const mdl of models) {
    cfg.model = mdl;
    for (const d of first === 'CPU' ? ['CPU'] : ['GPU', 'CPU']) {
      try { landmarker = await make(d); delegate = d; return { ok: true, delegate, model: mdl }; } catch (e) { err = e; }
    }
  }
  return { error: String(err && err.message || err), stage: 'model' };
}

async function selfTest(bitmap) {
  try {
    for (let i = 0; i < 3; i++) {
      const res = landmarker.detectForVideo(bitmap, ts());
      if (res && res.landmarks && res.landmarks.length) return true;
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  } catch (e) { return false; }
  finally { try { bitmap.close(); } catch (e) {} }
}

async function setDelegate(d) {
  if (d === delegate) return { ok: false, delegate };
  const old = landmarker;
  landmarker = null;
  try {
    landmarker = await make(d); delegate = d;
    try { old && old.close && old.close(); } catch (e) {}
    return { ok: true, delegate };
  } catch (e) { landmarker = old; return { ok: false, delegate, error: String(e && e.message || e) }; }
}

async function setModel(url) {
  if (url === cfg.model) return { ok: false, model: cfg.model };
  const old = landmarker, oldUrl = cfg.model;
  landmarker = null; cfg.model = url;
  try {
    landmarker = await make(delegate);
    try { old && old.close && old.close(); } catch (e) {}
    return { ok: true, model: url };
  } catch (e) { landmarker = old; cfg.model = oldUrl; return { ok: false, model: oldUrl, error: String(e && e.message || e) }; }
}

self.onmessage = async (ev) => {
  const m = ev.data;
  if (m.op === 'frame') {
    if (!landmarker) { try { m.bitmap.close(); } catch (e) {} reply({ op: 'result', capT: m.capT, landmarks: [], worldLandmarks: [], ms: 0, skipped: true }); return; }
    const t0 = performance.now();
    try {
      const src = rescue.input(m.bitmap);
      const res = landmarker.detectForVideo(src, ts());
      rescue.report(!!(res.landmarks && res.landmarks.length));
      // 결과는 평범한 숫자 배열로 바꿔 보낸다(복사 비용이 작다)
      const pack = (arr) => (arr || []).map((h) => h.map((p) => ({ x: p.x, y: p.y, z: p.z })));
      reply({ op: 'result', capT: m.capT, landmarks: pack(res.landmarks), worldLandmarks: pack(res.worldLandmarks), ms: performance.now() - t0, light: rescue.used });
    } catch (e) {
      reply({ op: 'frameError', capT: m.capT, error: String(e && e.message || e) });
    } finally { try { m.bitmap.close(); } catch (e) {} }
    return;
  }
  let out;
  if (m.op === 'init') out = await init(m);
  else if (m.op === 'selftest') out = { ok: landmarker ? await selfTest(m.bitmap) : false };
  else if (m.op === 'delegate') out = await setDelegate(m.value);
  else if (m.op === 'model') out = await setModel(m.value);
  else if (m.op === 'hands') {
    cfg.numHands = m.value;
    try { if (landmarker && landmarker.setOptions) await landmarker.setOptions({ numHands: m.value }); out = { ok: true }; }
    catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
  } else out = { error: 'unknown op' };
  reply({ id: m.id, ...out });
};
