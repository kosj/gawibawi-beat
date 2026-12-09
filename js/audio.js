// 오디오: 곡 재생(샘플 단위로 정확한 시계) + 합성 효과음.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicVol = 0.85;
    this.sfxVol = 0.7;
    this.t0 = 0;
    this.src = null;
    this.playing = false;
    this.samples = {};
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.music = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -6; comp.ratio.value = 4;
      this.music.connect(comp); this.sfx.connect(comp); comp.connect(this.ctx.destination);
      this.setVolumes(this.musicVol, this.sfxVol);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  setVolumes(m, s) {
    this.musicVol = m; this.sfxVol = s;
    if (this.ctx) { this.music.gain.value = m; this.sfx.gain.value = s; }
  }
  async decode(arrayBuffer) {
    this.ensure();
    return await new Promise((res, rej) => this.ctx.decodeAudioData(arrayBuffer, res, rej));
  }
  async loadSample(name, url) {
    try {
      const r = await fetch(url);
      if (!r.ok) return false;
      this.samples[name] = await this.decode(await r.arrayBuffer());
      return true;
    } catch (e) { return false; }
  }
  playSample(name, vol = 1) {
    const b = this.samples[name];
    if (!b) return false;
    const s = this.ctx.createBufferSource(); const g = this.ctx.createGain();
    g.gain.value = vol; s.buffer = b; s.connect(g); g.connect(this.sfx); s.start();
    return true;
  }
  // 곡 시작. preroll초 뒤에 0초 지점이 들린다. buffer가 없으면(보정용 메트로놈) 시계만 돈다.
  start(buffer, preroll = 2.5) {
    this.ensure();
    this.stop();
    this.t0 = this.ctx.currentTime + preroll;
    if (buffer) {
      this.src = this.ctx.createBufferSource();
      this.src.buffer = buffer;
      this.src.connect(this.music);
      this.src.start(this.t0);
    }
    this.playing = true;
  }
  stop() {
    if (this.src) { try { this.src.stop(); } catch (e) {} this.src.disconnect(); this.src = null; }
    this.playing = false;
  }
  pause() { return this.ctx?.suspend(); }
  resume() { return this.ctx?.resume(); }
  // 지금 "귀에 들리는" 곡 위치(초). 출력 지연(블루투스 등)을 뺀다.
  now() {
    if (!this.ctx) return 0;
    const lat = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    return this.ctx.currentTime - this.t0 - Math.min(lat, 0.4);
  }
  // performance.now() 시각(ms)을 곡 위치(초)로
  songTimeAt(perfMs) { return this.now() - (performance.now() - perfMs) / 1000; }

  // ── 합성 효과음 ──
  _env(g, t, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  tone(freq, dur, type = 'sine', vol = 0.3, when = 0, slideTo = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    this._env(g, t, 0.004, dur, vol);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, vol = 0.3, hp = 2000, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const b = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = this.ctx.createBufferSource(); s.buffer = b;
    const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = this.ctx.createGain(); this._env(g, t, 0.002, dur, vol);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t);
  }
  // 동작마다 다른 타격음: 바위=탐, 가위=스틱, 보=클랩
  hit(g, judge) {
    if (!this.ctx) return;
    const v = judge === 'perfect' ? 0.5 : judge === 'great' ? 0.4 : 0.28;
    if (g === 'R') { this.tone(190, 0.16, 'sine', v, 0, 70); this.noise(0.03, v * 0.4, 800); }
    else if (g === 'S') { this.tone(1500, 0.05, 'triangle', v * 0.7); this.noise(0.04, v * 0.6, 5000); }
    else { this.noise(0.09, v * 0.9, 1200); this.noise(0.05, v * 0.5, 1200, 0.012); }
    if (judge === 'perfect') this.tone(1760, 0.12, 'sine', 0.12);
  }
  miss() { this.tone(110, 0.18, 'sawtooth', 0.12, 0, 60); }
  click(accent) { this.tone(accent ? 1320 : 880, 0.06, 'square', 0.25); }
  clickAt(songT, accent) { // 곡 시간에 맞춰 예약(보정용 메트로놈)
    const when = this.t0 + songT - this.ctx.currentTime;
    if (when > -0.02) this.tone(accent ? 1320 : 880, 0.06, 'square', 0.3, Math.max(0, when));
  }
  ui() { this.tone(660, 0.07, 'triangle', 0.2); }
  confirm() { this.tone(523, 0.09, 'triangle', 0.25); this.tone(784, 0.14, 'triangle', 0.25, 0.07); }
  count(go) { go ? (this.tone(1047, 0.35, 'square', 0.22), this.tone(1568, 0.35, 'triangle', 0.18)) : this.tone(523, 0.12, 'square', 0.2); }
  milestone(level) { [0, 4, 7, 12].forEach((s, i) => this.tone(660 * 2 ** ((s + level * 2) / 12), 0.12, 'triangle', 0.16, i * 0.05)); }
  fanfare(good) {
    const seq = good ? [0, 4, 7, 12, 16, 19, 24] : [0, 3, 7, 3, 0];
    seq.forEach((s, i) => this.tone(392 * 2 ** (s / 12), good ? 0.22 : 0.3, good ? 'triangle' : 'sine', 0.22, i * (good ? 0.09 : 0.16)));
    if (good && !this.playSample('cheer', 0.8)) this.noise(1.2, 0.08, 3000, 0.3);
  }
}
