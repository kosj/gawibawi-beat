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
    if (this.ctx) { this.music.gain.cancelScheduledValues(0); this.music.gain.value = m; this.sfx.gain.value = s; }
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
  // 타격음: [묵직한 저음] + [동작별 음색] + [콤보가 이어질수록 올라가는 음] 을 겹친다
  hit(g, judge, combo = 0) {
    if (!this.ctx) return;
    const perfect = judge === 'perfect';
    const v = perfect ? 0.5 : judge === 'great' ? 0.4 : 0.28;
    this.tone(150, 0.1, 'sine', v * 0.9, 0, 48);                      // 몸으로 느껴지는 '쿵'
    if (g === 'R') { this.tone(190, 0.16, 'sine', v, 0, 70); this.noise(0.03, v * 0.45, 800); }          // 바위=탐
    else if (g === 'S') { this.tone(1500, 0.05, 'triangle', v * 0.7); this.noise(0.04, v * 0.65, 5000); } // 가위=스틱
    else { this.noise(0.09, v * 0.9, 1200); this.noise(0.05, v * 0.5, 1200, 0.012); }                    // 보=클랩
    if (judge !== 'good') { // 5음 음계를 따라 한 칸씩 올라가다 15번째에서 되돌아온다
      const PENT = [0, 2, 4, 7, 9], st = Math.max(0, combo - 1) % 15;
      const f = 523.25 * 2 ** ((PENT[st % 5] + 12 * Math.floor(st / 5)) / 12);
      this.tone(f, perfect ? 0.16 : 0.1, 'triangle', perfect ? 0.17 : 0.1);
      if (perfect) { this.tone(f * 2, 0.1, 'sine', 0.07, 0.02); this.noise(0.05, 0.1, 7000); }
    }
  }
  miss() { this.tone(110, 0.18, 'sawtooth', 0.12, 0, 60); }
  comboBreak() { this.tone(240, 0.4, 'sawtooth', 0.2, 0, 50); this.tone(90, 0.3, 'sine', 0.4, 0, 40); this.noise(0.14, 0.22, 300); }
  miniCheer() { [0, 7, 12].forEach((sm, i) => this.tone(784 * 2 ** (sm / 12), 0.1, 'triangle', 0.14, i * 0.04)); }
  click(accent) { this.tone(accent ? 1320 : 880, 0.06, 'square', 0.25); }
  clickAt(songT, accent) { // 곡 시간에 맞춰 예약(보정용 메트로놈)
    const when = this.t0 + songT - this.ctx.currentTime;
    if (when > -0.02) this.tone(accent ? 1320 : 880, 0.06, 'square', 0.3, Math.max(0, when));
  }
  ui() { this.tone(660, 0.07, 'triangle', 0.2); }
  confirm() { this.tone(523, 0.09, 'triangle', 0.25); this.tone(784, 0.14, 'triangle', 0.25, 0.07); }
  count(go) { go ? (this.tone(1047, 0.35, 'square', 0.22), this.tone(1568, 0.35, 'triangle', 0.18)) : this.tone(523, 0.12, 'square', 0.2); }
  // 콤보 고지: 폭발음 + 심벌 + 올라가는 아르페지오, 높은 단계에서는 환호
  milestone(level, tier = 1) {
    if (!this.ctx) return;
    this.tone(95, 0.55, 'sine', 0.6, 0, 32);
    this.noise(0.3, 0.3, 150); this.noise(1.1, 0.12 + 0.03 * tier, 5000);
    const root = 523.25 * 2 ** ((Math.max(0, level) % 6) / 12);
    [0, 4, 7, 12, 16, 19, 24].slice(0, 4 + Math.min(3, tier)).forEach((sm, i) => this.tone(root * 2 ** (sm / 12), 0.16, 'triangle', 0.18, 0.05 + i * 0.05));
    if (tier >= 3) this.playSample('cheer', 0.45);
  }
  // PERFECT 연속: 반짝이는 상승 글리산도 + 종소리, 단계가 오를수록 길고 높게
  streak(level = 0) {
    if (!this.ctx) return;
    const root = 784 * 2 ** (Math.min(level, 4) * 2 / 12);
    [0, 4, 7, 11, 12, 16, 19].slice(0, 4 + Math.min(3, level)).forEach((sm, i) => this.tone(root * 2 ** (sm / 12), 0.12, 'sine', 0.13, i * 0.028));
    this.tone(root * 4, 0.6, 'sine', 0.06, 0.2); this.noise(0.5, 0.05, 9000, 0.05);
  }
  // 실시간 등급이 올랐을 때: 짧은 두 음 '띠링'
  rankUp() { this.tone(1175, 0.09, 'square', 0.1); this.tone(1760, 0.2, 'triangle', 0.16, 0.07); }
  // 결과 화면: 등급 도장이 쾅 찍히는 소리
  stamp(big) {
    if (!this.ctx) return;
    this.tone(70, 0.5, 'sine', 0.75, 0, 30); this.noise(0.22, 0.35, 120); this.noise(0.08, 0.25, 2500);
    if (big) { this.noise(1.4, 0.1, 6000, 0.05); this.tone(2093, 0.5, 'sine', 0.07, 0.08); }
  }
  // 점수 카운트업 틱(진행도 p에 따라 음이 오른다)
  tick(p) { this.tone(900 + p * 900, 0.025, 'square', 0.05); }
  newRecord() { [0, 5, 9, 12, 17].forEach((sm, i) => this.tone(880 * 2 ** (sm / 12), 0.12, 'triangle', 0.16, i * 0.06)); }
  // 아나운서: 한 번에 한 마디만(우선순위가 높으면 끊고 말한다). 말하는 동안 음악을 살짝 낮춘다.
  voice(name, vol = 1, prio = 1) {
    const b = this.samples['v_' + name];
    if (!b || !this.ctx) return false;
    const now = this.ctx.currentTime;
    if (now < (this.voiceEnd || 0) - 0.1 && prio <= (this.voicePrio || 0)) return false;
    if (this.voiceSrc) { try { this.voiceSrc.stop(); } catch (e) {} }
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    g.gain.value = vol; s.buffer = b; s.connect(g); g.connect(this.sfx); s.start();
    this.voiceSrc = s; this.voiceEnd = now + b.duration; this.voicePrio = prio;
    const m = this.music.gain;
    m.cancelScheduledValues(now); m.setValueAtTime(this.musicVol, now);
    m.linearRampToValueAtTime(this.musicVol * 0.6, now + 0.05); m.setValueAtTime(this.musicVol * 0.6, now + b.duration);
    m.linearRampToValueAtTime(this.musicVol, now + b.duration + 0.2);
    return true;
  }
  // 곡 선택 화면 미리듣기: 오디오 요소로 흘려 재생(곡 전체를 디코딩하지 않아 메모리를 거의 안 쓴다).
  // 페이드 인 → 12초 → 페이드 아웃 → 처음부터 반복. 소리는 음악 볼륨(music)을 거친다.
  preview(url, offset, len = 12) {
    this.ensure();
    if (!this.pvEl) {
      const el = this.pvEl = new Audio(); el.preload = 'metadata'; el.crossOrigin = 'anonymous';
      this.pvGain = this.ctx.createGain(); this.pvGain.gain.value = 0.0001;
      this.ctx.createMediaElementSource(el).connect(this.pvGain); this.pvGain.connect(this.music);
    }
    this.stopPreview(0.12, true);
    const el = this.pvEl, g = this.pvGain.gain, tok = ++this.pvTok;
    this.pv = { url, offset };
    const begin = () => {
      if (this.pvTok !== tok) return;
      try { el.currentTime = offset; } catch (e) {}
      el.play().then(() => {
        if (this.pvTok !== tok) return;
        const t = this.ctx.currentTime, l = Math.max(2, Math.min(len, (el.duration || 1e9) - offset));
        g.cancelScheduledValues(t); g.setValueAtTime(0.0001, t); g.exponentialRampToValueAtTime(0.7, t + 0.8);
        g.setValueAtTime(0.7, t + l - 1.2); g.linearRampToValueAtTime(0.0001, t + l);
        clearTimeout(this.pvTimer); this.pvTimer = setTimeout(begin, l * 1000 + 60);
      }).catch(() => {});
    };
    if (this.pvUrl !== url) { this.pvUrl = url; el.src = url; el.addEventListener('loadedmetadata', begin, { once: true }); }
    else begin();
  }
  stopPreview(fade = 0.3, keepEl = false) {
    this.pvTok = (this.pvTok || 0) + 1; clearTimeout(this.pvTimer);
    if (!this.pv) return; this.pv = null;
    const t = this.ctx.currentTime, g = this.pvGain.gain, el = this.pvEl;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.0001, t + fade);
    if (!keepEl) setTimeout(() => { if (!this.pv) el.pause(); }, fade * 1000 + 40);
  }
  fanfare(good) {
    const seq = good ? [0, 4, 7, 12, 16, 19, 24] : [0, 3, 7, 3, 0];
    seq.forEach((s, i) => this.tone(392 * 2 ** (s / 12), good ? 0.22 : 0.3, good ? 'triangle' : 'sine', 0.22, i * (good ? 0.09 : 0.16)));
    if (good && !this.playSample('cheer', 0.8)) this.noise(1.2, 0.08, 3000, 0.3);
  }
}
