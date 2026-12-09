// 박자 분석기: 모노 PCM → BPM, 박 위치, 박별 에너지.
// 브라우저(내 음악 불러오기)와 Node(채보 굽기)에서 같은 코드를 씁니다.

let HOP_S = 0.01; // 분석 프레임 간격(약 10ms, 샘플레이트에 맞춰 정확히 계산)

function onePole(x, fc, sr) {
  const a = Math.exp((-2 * Math.PI * fc) / sr);
  const y = new Float32Array(x.length);
  let z = 0;
  for (let i = 0; i < x.length; i++) {
    z = (1 - a) * x[i] + a * z;
    y[i] = z;
  }
  return y;
}

function bandEnvelope(x, sr, hop) {
  const n = Math.floor(x.length / hop);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * hop;
    for (let j = 0; j < hop; j++) s += x[o + j] * x[o + j];
    e[i] = Math.log(1 + 1000 * Math.sqrt(s / hop));
  }
  return e;
}

function flux(e) {
  const f = new Float32Array(e.length);
  for (let i = 1; i < e.length; i++) {
    const d = e[i] - e[i - 1];
    f[i] = d > 0 ? d : 0;
  }
  return f;
}

function sampleAt(env, t) {
  const p = t / HOP_S;
  const i = Math.floor(p);
  if (i < 0 || i + 1 >= env.length) return 0;
  const f = p - i;
  return env[i] * (1 - f) + env[i + 1] * f;
}

// 박 주기로 접어서(fold) 가장 선명한 위상을 찾는다
function foldScore(env, period, bins) {
  const h = new Float32Array(bins);
  const pf = period / HOP_S;
  for (let i = 0; i < env.length; i++) {
    const v = env[i];
    if (v === 0) continue;
    const ph = (i / pf) % 1;
    const b = ph * bins;
    const b0 = Math.floor(b);
    const fr = b - b0;
    h[b0 % bins] += v * (1 - fr);
    h[(b0 + 1) % bins] += v * fr;
  }
  let best = 0, bi = 0, sum = 0;
  for (let i = 0; i < bins; i++) {
    const s = h[i] + 0.5 * (h[(i + 1) % bins] + h[(i + bins - 1) % bins]);
    sum += h[i];
    if (s > best) { best = s; bi = i; }
  }
  return { score: best / (sum + 1e-9), bin: bi, hist: h };
}

export function analyze(mono, sampleRate, opts = {}) {
  const bpmHint = opts.bpmHint || 0;
  const hop = Math.round(sampleRate * 0.01);
  HOP_S = hop / sampleRate;
  const duration = mono.length / sampleRate;

  // 대역 분리: 저역(킥), 중역, 고역
  const low = onePole(onePole(mono, 150, sampleRate), 150, sampleRate);
  const lp2k = onePole(mono, 2500, sampleRate);
  const mid = new Float32Array(mono.length);
  const high = new Float32Array(mono.length);
  for (let i = 0; i < mono.length; i++) {
    mid[i] = lp2k[i] - low[i];
    high[i] = mono[i] - lp2k[i];
  }
  const eLow = bandEnvelope(low, sampleRate, hop);
  const eMid = bandEnvelope(mid, sampleRate, hop);
  const eHigh = bandEnvelope(high, sampleRate, hop);
  const eAll = bandEnvelope(mono, sampleRate, hop);
  const fLow = flux(eLow), fMid = flux(eMid), fHigh = flux(eHigh);
  const n = fLow.length;
  const onset = new Float32Array(n);
  for (let i = 0; i < n; i++) onset[i] = 1.6 * fLow[i] + 1.0 * fMid[i] + 0.5 * fHigh[i];

  // ── 템포: 거친 탐색 → 미세 탐색
  const lo = bpmHint ? bpmHint * 0.94 : 70;
  const hi = bpmHint ? bpmHint * 1.06 : 180;
  let best = { s: -1, bpm: 120 };
  const prior = (bpm) => {
    if (bpmHint) return 1;
    const d = Math.log2(bpm / 118);
    return Math.exp(-0.5 * (d / 0.55) ** 2); // 118 BPM 근처 선호(옥타브 오류 방지)
  };
  for (let bpm = lo; bpm <= hi; bpm += 0.25) {
    const s = foldScore(onset, 60 / bpm, 24).score * prior(bpm);
    if (s > best.s) best = { s, bpm };
  }
  let fine = { s: -1, bpm: best.bpm };
  for (let bpm = best.bpm - 0.4; bpm <= best.bpm + 0.4; bpm += 0.01) {
    const s = foldScore(onset, 60 / bpm, 48).score;
    if (s > fine.s) fine = { s, bpm };
  }
  let bpm = fine.bpm;
  // 정수 BPM이 거의 동률이면 정수로 맞춘다(생성 음악은 대개 정수 템포)
  const rounded = Math.round(bpm);
  if (Math.abs(rounded - bpm) < 0.12) {
    const sr = foldScore(onset, 60 / rounded, 48).score;
    if (sr >= fine.s * 0.985) bpm = rounded;
  }
  const period = 60 / bpm;

  // ── 위상: 저역 가중 접기 → 5ms 단위 미세 조정
  const bins = 64;
  const fs = foldScore(onset, period, bins);
  let phase = (fs.bin / bins) * period;
  let bestShift = 0, bestV = -1;
  const nBeatsAll = Math.floor(duration / period);
  for (let sh = -period / bins; sh <= period / bins; sh += 0.002) {
    let v = 0;
    for (let k = 0; k < nBeatsAll; k++) v += sampleAt(onset, phase + sh + k * period);
    if (v > bestV) { bestV = v; bestShift = sh; }
  }
  phase += bestShift;
  // 온셋 포락선은 실제 타격보다 약간 늦게 솟으므로 반 프레임 보정
  phase -= HOP_S * 0.5;
  while (phase < 0) phase += period;
  while (phase >= period) phase -= period;

  // ── 박 위치(미세한 템포 흔들림을 따라가도록 구간별 보정)
  const beats = [];
  const nb = Math.floor((duration - phase) / period);
  const dev = new Float32Array(nb);
  for (let k = 0; k < nb; k++) {
    let bs = 0, bv = -1;
    for (let sh = -0.05; sh <= 0.0501; sh += 0.005) {
      let v = 0;
      for (let j = Math.max(0, k - 4); j <= Math.min(nb - 1, k + 4); j++) v += sampleAt(onset, phase + j * period + sh);
      v *= 1 - Math.abs(sh) * 3; // 0 근처 선호
      if (v > bv) { bv = v; bs = sh; }
    }
    dev[k] = bs;
  }
  for (let k = 0; k < nb; k++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, k - 8); j <= Math.min(nb - 1, k + 8); j++) { s += dev[j]; c++; }
    beats.push(phase + k * period + s / c);
  }

  // ── 박별 에너지(0..1)와 반박 온셋 세기
  const energyRaw = new Float32Array(nb);
  const offStrength = new Float32Array(nb);
  const onStrength = new Float32Array(nb);
  const lowStrength = new Float32Array(nb);
  const win = (t0, t1, env) => {
    let m = 0;
    for (let t = t0; t <= t1; t += HOP_S) m = Math.max(m, sampleAt(env, t));
    return m;
  };
  for (let k = 0; k < nb; k++) {
    const t0 = beats[k], t1 = t0 + period;
    let s = 0, c = 0;
    for (let i = Math.floor(t0 / HOP_S); i < Math.floor(t1 / HOP_S) && i < eAll.length; i++) { s += eAll[i]; c++; }
    energyRaw[k] = c ? s / c : 0;
    onStrength[k] = win(t0 - 0.03, t0 + 0.03, onset);
    offStrength[k] = win(t0 + period / 2 - 0.03, t0 + period / 2 + 0.03, onset);
    lowStrength[k] = win(t0 - 0.03, t0 + 0.03, fLow);
  }
  const sorted = Array.from(energyRaw).sort((a, b) => a - b);
  const p10 = sorted[Math.floor(nb * 0.1)] || 0, p95 = sorted[Math.floor(nb * 0.95)] || 1;
  const energy = Array.from(energyRaw, (v) => Math.max(0, Math.min(1, (v - p10) / (p95 - p10 + 1e-9))));
  const maxOn = Math.max(...onStrength, 1e-9);

  // ── 마디 시작(4박 중 저역 타격이 가장 강한 위치)
  const acc = [0, 0, 0, 0];
  for (let k = 0; k < nb; k++) acc[k % 4] += lowStrength[k] + 0.3 * onStrength[k];
  let downbeat = acc.indexOf(Math.max(...acc));
  if (acc[downbeat] < acc[0] * 1.08) downbeat = 0; // 차이가 작으면 첫 박 기준

  return {
    bpm: Math.round(bpm * 100) / 100,
    period,
    offset: beats[0],
    duration,
    downbeat,
    confidence: Math.round(fine.s * 1000) / 1000,
    beats: beats.map((t) => Math.round(t * 1000) / 1000),
    energy: energy.map((v) => Math.round(v * 100) / 100),
    on: Array.from(onStrength, (v) => Math.round((v / maxOn) * 100) / 100),
    off: Array.from(offStrength, (v) => Math.round((v / maxOn) * 100) / 100),
  };
}

// AudioBuffer → 모노 Float32Array
export function toMono(audioBuffer) {
  const n = audioBuffer.length;
  const out = new Float32Array(n);
  const ch = audioBuffer.numberOfChannels;
  for (let c = 0; c < ch; c++) {
    const d = audioBuffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / ch;
  }
  return out;
}
