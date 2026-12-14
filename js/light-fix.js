// 빛이 나쁠 때(강한 역광, 뿌옇게 날아간 화면) 손을 다시 찾게 돕는 프레임 보정.
//
// 원칙: 원본 프레임에서 손이 잘 잡히면 아무것도 하지 않는다. 손을 몇 프레임 연속 못 찾을 때만
// 원본과 보정본을 번갈아 넣어 보고, 보정본에서 손이 잡히면 그 보정을 계속 쓴다(가끔 원본으로 되돌려 본다).
//
// 근거(진짜 MediaPipe 0.10.14, 손 사진 8장 × 크기 2가지에 빛을 망가뜨려 시험, tools/light_test 참고):
//   - 노출 과다·약한 역광·약한 뿌연 빛은 보정 없이도 잘 잡혔고, 화면 전체 기준으로 늘리는 보정은 오히려 망쳤다.
//   - 강한 뿌연 빛(흰색 80~90% 섞임)과 깊은 역광에서만 원본이 실패했다. 이때 아래 세 보정을 차례로 넣으면
//     전체 208장면 중 맞게 판정한 수가 139 → 161. 하얗게 잘려 나간 화면(노출 10배)은 보정으로도 못 살린다.
//   - 손이 없는 장면 156개에서 보정본이 손을 잘못 찾은 경우는 없었다.

const FIXES = ['clahe', 'gamma', 'stretch'];

// 가운데 영역(가로 60%, 세로 70%)의 밝기 1%·50%·99% 지점(0~255)
export function centerStats(p, w, h) {
  const hist = new Uint32Array(256); let n = 0;
  const x0 = Math.round(w * 0.2), x1 = Math.round(w * 0.8), y0 = Math.round(h * 0.15), y1 = Math.round(h * 0.85);
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * w + x) * 4; hist[(p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8]++; n++;
  }
  const pct = (q) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= q * n) return v; } return 255; };
  return { lo: pct(0.01), med: pct(0.5), hi: pct(0.99) };
}

function applyLut(p, lut) { for (let i = 0; i < p.length; i += 4) { p[i] = lut[p[i]]; p[i + 1] = lut[p[i + 1]]; p[i + 2] = lut[p[i + 2]]; } }

// 국소 대비 늘리기(CLAHE): 화면을 4×3 칸으로 나눠 칸마다 밝기 분포를 고르게(한도 2배로 잘라 잡음이 커지지 않게),
// 칸 사이는 이어지게 섞는다. 밝기만 바꾸고 색 비율은 유지한다.
export function clahe(p, w, h, tx = 4, ty = 3, clip = 2) {
  const tw = w / tx, th = h / ty, luts = [];
  const Y = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < w * h; i += 4, j++) Y[j] = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8;
  for (let b = 0; b < ty; b++) for (let a = 0; a < tx; a++) {
    const hist = new Float32Array(256); let n = 0;
    for (let y = Math.floor(b * th); y < Math.floor((b + 1) * th); y++) for (let x = Math.floor(a * tw); x < Math.floor((a + 1) * tw); x++) { hist[Y[y * w + x]]++; n++; }
    const lim = clip * n / 256; let ex = 0;
    for (let v = 0; v < 256; v++) if (hist[v] > lim) { ex += hist[v] - lim; hist[v] = lim; }
    const add = ex / 256, lut = new Float32Array(256); let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v] + add; lut[v] = acc / n * 255; }
    luts.push(lut);
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(ty - 1, Math.max(0, y / th - 0.5)), b0 = Math.floor(fy), b1 = Math.min(ty - 1, b0 + 1), wy = fy - b0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(tx - 1, Math.max(0, x / tw - 0.5)), a0 = Math.floor(fx), a1 = Math.min(tx - 1, a0 + 1), wx = fx - a0;
      const j = y * w + x, v = Y[j];
      const nv = (luts[b0 * tx + a0][v] * (1 - wx) + luts[b0 * tx + a1][v] * wx) * (1 - wy) + (luts[b1 * tx + a0][v] * (1 - wx) + luts[b1 * tx + a1][v] * wx) * wy;
      const r = (nv + 1) / (v + 1), i = j * 4;
      p[i] = Math.min(255, p[i] * r); p[i + 1] = Math.min(255, p[i + 1] * r); p[i + 2] = Math.min(255, p[i + 2] * r);
    }
  }
}

// 보정 하나를 픽셀에 적용. 조건이 맞지 않아 아무것도 안 했으면 false
export function applyFix(name, p, w, h, st = centerStats(p, w, h)) {
  if (name === 'clahe') { clahe(p, w, h); return true; }
  if (name === 'gamma') { // 가운데가 뚜렷하게 밝거나 어두울 때만 감마를 약하게
    const m = st.med / 255;
    if (!(m > 0.62 || m < 0.25)) return false;
    const gamma = Math.min(1.8, Math.max(0.6, Math.log(m > 0.62 ? 0.55 : 0.32) / Math.log(Math.max(0.01, m))));
    const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, gamma));
    applyLut(p, lut); return true;
  }
  if (name === 'stretch') { // 밝기 범위가 좁을 때(뿌옇게 날아감)만: 1%~99%를 0~255로 늘리고 중간 밝기를 맞춘다
    if (st.hi - st.lo >= 120) return false;
    const lo = st.lo, hi = Math.max(st.hi, lo + 30), mm = Math.min(0.95, Math.max(0.05, (st.med - lo) / (hi - lo)));
    const gamma = Math.min(1.8, Math.max(0.6, Math.log(0.45) / Math.log(mm)));
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, (v - lo) / (hi - lo))), gamma));
    applyLut(p, lut); return true;
  }
  return false;
}

// 프레임마다: src = rescue.input(frame) 를 인식기에 넣고, rescue.report(손을 찾았는지) 로 알려 준다.
// rescue.used: 이번 프레임에 쓴 보정('' = 원본), rescue.active: 계속 쓰는 중인 보정
export class LightRescue {
  constructor() {
    this.miss = 0; this.active = ''; this.cand = 0; this.n = 0; this.used = '';
    this.enabled = typeof OffscreenCanvas !== 'undefined';
    this.canvas = null; this.g = null;
  }
  reset() { this.miss = 0; this.active = ''; this.used = ''; }
  input(src) {
    this.n++; this.used = '';
    if (!this.enabled) return src;
    let name = '';
    if (this.active) name = this.n % 20 === 0 ? '' : this.active; // 가끔 원본으로 돌아가도 되는지 본다
    else if (this.miss >= 4) {
      // 손을 못 찾는 동안: 원본과 보정본을 번갈아. 오래 못 찾으면(손을 내린 상태 등) 8프레임에 한 번만
      const every = this.miss > 60 ? 8 : 2;
      if (this.n % every === 0) name = FIXES[this.cand++ % FIXES.length];
    }
    if (!name) return src;
    const w = src.width, h = src.height;
    try {
      if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas = new OffscreenCanvas(w, h); this.g = this.canvas.getContext('2d', { willReadFrequently: true });
      }
      this.g.drawImage(src, 0, 0, w, h);
      const img = this.g.getImageData(0, 0, w, h);
      if (!applyFix(name, img.data, w, h)) return src;
      this.g.putImageData(img, 0, 0);
      this.used = name;
      return this.canvas;
    } catch (e) { this.enabled = false; return src; }
  }
  report(found) {
    if (found) {
      this.miss = 0;
      this.active = this.used || ''; // 보정본에서 찾았으면 그 보정을 계속, 원본에서 찾았으면 보정 그만
    } else {
      this.miss++;
      if (this.active && this.miss >= 8) this.active = ''; // 보정해도 못 찾으면 다시 번갈아 보기로
    }
  }
}
