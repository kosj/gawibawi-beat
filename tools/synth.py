#!/usr/bin/env python3
"""Procedural music renderer for the built-in tracks of 가위바위비트.
Renders a stereo WAV with exactly known tempo; beat 0 is at LEAD seconds.
usage: synth.py <track> <out.wav>
"""
import sys, json
import numpy as np

SR = 44100
LEAD = 0.5  # silence before beat 0


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


class Song:
    def __init__(self, bpm, bars, seed):
        self.bpm = bpm
        self.beat = 60.0 / bpm
        self.bars = bars
        self.n = int((LEAD + bars * 4 * self.beat + 3.0) * SR)
        self.rng = np.random.default_rng(seed)
        self.bus = {}

    def buf(self, name):
        if name not in self.bus:
            self.bus[name] = np.zeros((self.n, 2))
        return self.bus[name]

    def t(self, bar, beat=0.0):
        return LEAD + (bar * 4 + beat) * self.beat

    def add(self, name, start, sig, pan=0.0, gain=1.0):
        b = self.buf(name)
        i = int(round(start * SR))
        if i >= self.n:
            return
        m = min(len(sig), self.n - i)
        l = gain * np.cos((pan + 1) * np.pi / 4)
        r = gain * np.sin((pan + 1) * np.pi / 4)
        b[i:i + m, 0] += sig[:m] * l
        b[i:i + m, 1] += sig[:m] * r


def env_exp(n, tau):
    return np.exp(-np.arange(n) / (tau * SR))


def lowpass(x, fc):
    # one-pole, applied twice
    a = np.exp(-2 * np.pi * fc / SR)
    from scipy.signal import lfilter
    y = lfilter([1 - a], [1, -a], x)
    return lfilter([1 - a], [1, -a], y)


def highpass(x, fc):
    return x - lowpass(x, fc)


def kick(strength=1.0):
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    f = 46 + 110 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t / 0.11)
    click = np.exp(-t / 0.003) * 0.5
    return np.tanh((s + click) * 1.6) * strength


def snare(rng, strength=1.0):
    n = int(0.22 * SR)
    t = np.arange(n) / SR
    noise = highpass(rng.standard_normal(n), 1500) * np.exp(-t / 0.06)
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05)
    return (noise * 0.55 + tone * 0.5) * strength


def clap(rng, strength=1.0):
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    noise = highpass(lowpass(rng.standard_normal(n), 6000), 900)
    e = np.zeros(n)
    for d in (0.0, 0.011, 0.023):
        k = int(d * SR)
        e[k:] += np.exp(-np.arange(n - k) / (0.012 * SR)) * 0.6
    k = int(0.03 * SR)
    e[k:] += np.exp(-np.arange(n - k) / (0.07 * SR))
    return noise * e * 0.5 * strength


def hat(rng, open_=False, strength=1.0):
    n = int((0.22 if open_ else 0.05) * SR)
    t = np.arange(n) / SR
    noise = highpass(rng.standard_normal(n), 7000)
    return noise * np.exp(-t / (0.07 if open_ else 0.014)) * 0.35 * strength


def osc_saw(f, n, detune=0.0, voices=1, rng=None):
    t = np.arange(n) / SR
    out = np.zeros(n)
    for v in range(voices):
        d = 1 + detune * ((v - (voices - 1) / 2) / max(1, voices - 1)) if voices > 1 else 1
        ph = (t * f * d + (rng.random() if rng is not None else 0)) % 1.0
        out += 2 * ph - 1
    return out / voices


def osc_sq(f, n, pw=0.5):
    t = np.arange(n) / SR
    return np.where((t * f) % 1.0 < pw, 1.0, -1.0)


def osc_tri(f, n):
    t = np.arange(n) / SR
    return 2 * np.abs(2 * ((t * f) % 1.0) - 1) - 1


def adsr(n, a, d, s, r):
    e = np.ones(n) * s
    ai = max(1, int(a * SR)); di = max(1, int(d * SR)); ri = max(1, int(r * SR))
    ai = min(ai, n)
    e[:ai] = np.linspace(0, 1, ai)
    de = min(n, ai + di)
    if de > ai:
        e[ai:de] = np.linspace(1, s, de - ai)
    ri = min(ri, n)
    e[n - ri:] *= np.linspace(1, 0, ri)
    return e


def bass_note(note, dur, bright=600):
    n = int(dur * SR)
    f = midi(note)
    s = osc_saw(f, n) * 0.6 + osc_sq(f / 2 * 2, n, 0.4) * 0.3 + np.sin(2 * np.pi * f * np.arange(n) / SR) * 0.5
    s = lowpass(s, bright)
    return s * adsr(n, 0.004, 0.08, 0.7, 0.03)


def pluck(note, dur, rng, bright=3200):
    n = int(dur * SR)
    f = midi(note)
    s = osc_saw(f, n, 0.012, 3, rng)
    s = lowpass(s, bright)
    return s * env_exp(n, dur * 0.28) * adsr(n, 0.003, 0.01, 1, 0.02)


def pad(note, dur, rng):
    n = int(dur * SR)
    f = midi(note)
    s = osc_saw(f, n, 0.02, 5, rng)
    s = lowpass(s, 1400)
    return s * adsr(n, dur * 0.25, 0.1, 0.9, dur * 0.3)


def lead(note, dur, kind='sq'):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = midi(note) * (1 + 0.004 * np.sin(2 * np.pi * 5.5 * t) * np.clip(t / 0.15, 0, 1))
    ph = np.cumsum(f) / SR
    if kind == 'sq':
        s = np.where(ph % 1 < 0.35, 1.0, -1.0) * 0.6 + (2 * np.abs(2 * (ph % 1) - 1) - 1) * 0.5
    else:
        s = (2 * (ph % 1) - 1) * 0.6 + np.sin(2 * np.pi * ph) * 0.5
    s = lowpass(s, 4200)
    return s * adsr(n, 0.006, 0.06, 0.75, 0.04)


def riser(dur, rng):
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    out = np.zeros(n)
    # sweep by blending progressively brighter filters
    for i, fc in enumerate((400, 1200, 3000, 7000)):
        w = np.clip((t / dur) * 4 - i, 0, 1)
        out += highpass(noise, fc) * w * 0.25
    return out * (t / dur) ** 2


def crash(rng):
    n = int(1.6 * SR)
    t = np.arange(n) / SR
    return highpass(rng.standard_normal(n), 4000) * np.exp(-t / 0.45) * 0.4


def echo(x, delay_s, fb=0.35, mix=0.3, n_taps=4):
    d = int(delay_s * SR)
    y = x.copy()
    g = mix
    for k in range(1, n_taps + 1):
        if k * d >= len(x):
            break
        # ping-pong
        src = x[:-k * d]
        if k % 2:
            y[k * d:, 0] += src[:, 1] * g
            y[k * d:, 1] += src[:, 0] * g * 0.6
        else:
            y[k * d:, 0] += src[:, 0] * g * 0.6
            y[k * d:, 1] += src[:, 1] * g
        g *= fb / mix * mix
        g *= 0.9
    return y


# ---------------------------------------------------------------- tracks
SCALES = {
    'maj': [0, 2, 4, 5, 7, 9, 11],
    'min': [0, 2, 3, 5, 7, 8, 10],
}


def chord_notes(root, quality):
    return [root, root + (4 if quality == 'M' else 3), root + 7]


def build(track):
    if track == 'warmup':
        # 가위바위 워밍업 — bright electro-pop, C major, 100 BPM
        bpm, key, mode, seed = 100, 60, 'maj', 11
        prog_v = [(0, 'M'), (7, 'M'), (9, 'm'), (5, 'M')]          # C G Am F
        prog_c = [(5, 'M'), (7, 'M'), (4, 'm'), (9, 'm'), (5, 'M'), (7, 'M'), (0, 'M'), (0, 'M')]
        sections = [('intro', 4), ('verse', 8), ('build', 4), ('chorus', 8), ('break', 4), ('build', 2), ('chorus', 8), ('outro', 2)]
        lead_kind = 'sq'
    elif track == 'neon':
        # 네온 스텝 — driving synthwave/house, A minor, 126 BPM
        bpm, key, mode, seed = 126, 57, 'min', 23
        prog_v = [(0, 'm'), (8, 'M'), (3, 'M'), (10, 'M')]         # Am F C G
        prog_c = [(8, 'M'), (10, 'M'), (0, 'm'), (0, 'm'), (8, 'M'), (10, 'M'), (3, 'M'), (7, 'm')]
        sections = [('intro', 4), ('verse', 8), ('build', 4), ('chorus', 8), ('verse', 4), ('break', 4), ('build', 4), ('chorus', 8), ('chorus2', 8), ('outro', 2)]
        lead_kind = 'saw'
    else:
        raise SystemExit('unknown track')

    bars = sum(n for _, n in sections)
    S = Song(bpm, bars, seed)
    rng = S.rng
    beat = S.beat
    scale = SCALES[mode]

    def scale_note(deg, octave=0):
        return key + 12 * octave + scale[deg % 7] + 12 * (deg // 7)

    # melodic motifs: (beat position, scale-degree offset from chord root degree, length in beats)
    motifs_v = [
        [(0, 0, 1), (1, 2, 0.5), (1.5, 4, 1), (3, 2, 1)],
        [(0, 4, 0.5), (0.5, 2, 0.5), (1, 0, 1), (2.5, 1, 0.5), (3, 2, 1)],
    ]
    motifs_c = [
        [(0, 4, 0.75), (0.75, 4, 0.75), (1.5, 5, 0.5), (2, 4, 1), (3, 2, 0.5), (3.5, 4, 0.5)],
        [(0, 7, 1), (1, 5, 0.5), (1.5, 4, 0.5), (2, 2, 0.75), (2.75, 4, 0.75), (3.5, 5, 0.5)],
        [(0, 4, 0.5), (0.5, 5, 0.5), (1, 7, 1), (2, 5, 0.5), (2.5, 4, 0.5), (3, 2, 1)],
        [(0, 2, 1.5), (1.5, 4, 0.5), (2, 0, 2)],
    ]

    def root_degree(semi):
        # nearest scale degree for a chord root given in semitones from key
        return min(range(7), key=lambda d: abs(scale[d] - semi % 12))

    bar = 0
    marks = []
    chorus_count = 0
    for name, nb in sections:
        marks.append({'name': name, 'bar': bar, 'bars': nb, 't': round(S.t(bar), 4)})
        prog = prog_c if name.startswith('chorus') else prog_v
        if name.startswith('chorus'):
            chorus_count += 1
        for i in range(nb):
            b = bar + i
            croot, cq = prog[i % len(prog)]
            ch = chord_notes(key + croot, cq)
            rd = root_degree(croot)
            full = name.startswith('chorus')
            last_bar = (i == nb - 1)

            # ---------------- drums
            if name in ('intro',):
                for q in range(4):
                    S.add('kick', S.t(b, q), kick(0.9))
                    if i >= 2:
                        S.add('hat', S.t(b, q + 0.5), hat(rng), pan=0.3)
                if i >= 2:
                    S.add('snare', S.t(b, 1), clap(rng), pan=-0.1)
                    S.add('snare', S.t(b, 3), clap(rng), pan=0.1)
            elif name in ('verse',) or full:
                for q in range(4):
                    S.add('kick', S.t(b, q), kick(1.0))
                    S.add('hat', S.t(b, q + 0.5), hat(rng, open_=full and q % 2 == 1), pan=0.3)
                    if full or track == 'neon':
                        S.add('hat', S.t(b, q + 0.25), hat(rng, strength=0.5), pan=-0.3)
                        S.add('hat', S.t(b, q + 0.75), hat(rng, strength=0.5), pan=-0.3)
                for q in (1, 3):
                    S.add('snare', S.t(b, q), snare(rng) if full else clap(rng))
                    if full:
                        S.add('snare', S.t(b, q), clap(rng, 0.7))
                if last_bar:
                    for k, q in enumerate((3, 3.25, 3.5, 3.75)):
                        S.add('snare', S.t(b, q), snare(rng, 0.5 + 0.12 * k), pan=(-0.4 + 0.25 * k))
            elif name == 'build':
                div = [1, 1, 2, 4][min(3, i * 4 // nb)]
                for q in np.arange(0, 4, 1 / div):
                    prog_amt = (i + q / 4) / nb
                    S.add('snare', S.t(b, q), snare(rng, 0.35 + 0.55 * prog_amt))
                for q in range(4):
                    if not (last_bar and q == 3):
                        S.add('kick', S.t(b, q), kick(0.9))
                if i == 0:
                    S.add('fx', S.t(b), riser(nb * 4 * beat, rng), gain=0.8)
            elif name == 'break':
                for q in range(4):
                    S.add('hat', S.t(b, q + 0.5), hat(rng, strength=0.7), pan=0.3)
                if i >= nb // 2:
                    S.add('kick', S.t(b, 0), kick(0.8))
                    S.add('snare', S.t(b, 2), clap(rng, 0.8))
            elif name == 'outro':
                if i == 0:
                    for q in range(4):
                        S.add('kick', S.t(b, q), kick(0.9))
                    S.add('snare', S.t(b, 1), clap(rng)); S.add('snare', S.t(b, 3), clap(rng))
                else:
                    S.add('kick', S.t(b, 0), kick(1.0))
                    S.add('fx', S.t(b, 0), crash(rng))
            if (full or name == 'verse') and i == 0:
                S.add('fx', S.t(b), crash(rng), gain=0.9 if full else 0.5)

            # ---------------- bass
            if name != 'break' or i >= nb // 2:
                broot = ch[0] - 24
                if name == 'intro' and i < 2:
                    S.add('bass', S.t(b, 0), bass_note(broot, beat * 3.5, 350))
                elif name == 'outro' and i > 0:
                    S.add('bass', S.t(b, 0), bass_note(broot, beat * 4, 500))
                elif track == 'neon':
                    for e in range(8):  # driving 8ths, offbeat octave
                        nn = broot + (12 if e % 2 == 1 else 0)
                        S.add('bass', S.t(b, e * 0.5), bass_note(nn, beat * 0.46, 900 if full else 600))
                else:
                    pat = [(0, 0, 0.9), (1.5, 0, 0.45), (2, 12, 0.45), (2.5, 0, 0.9), (3.5, 7, 0.45)] if full else [(0, 0, 0.9), (1.5, 0, 0.45), (2.5, 0, 0.9)]
                    for pos, off, ln in pat:
                        S.add('bass', S.t(b, pos), bass_note(broot + off, beat * ln, 800 if full else 550))

            # ---------------- chords
            if name in ('verse', 'build') or full:
                stabs = [0, 0.75, 1.5, 2.5, 3.25] if track == 'warmup' else [0.5, 1.5, 2.5, 3.5]
                if name == 'build':
                    stabs = [0, 1, 2, 3]
                for pos in stabs:
                    for k, nn in enumerate(ch):
                        S.add('chord', S.t(b, pos), pluck(nn, beat * 0.6, rng, 3800 if full else 2400), pan=(-0.5 + 0.5 * k), gain=0.5)
            if name in ('break', 'intro', 'outro') or full:
                for k, nn in enumerate(ch + [ch[0] + 12]):
                    S.add('pad', S.t(b, 0), pad(nn, beat * 4.05, rng), pan=(-0.6 + 0.4 * k), gain=0.35 if full else 0.5)

            # ---------------- arp
            if name == 'break' or (full and chorus_count >= 2) or name == 'chorus2':
                seq = [ch[0], ch[1], ch[2], ch[0] + 12, ch[2], ch[1], ch[0] + 12, ch[2]]
                for e in range(8):
                    S.add('arp', S.t(b, e * 0.5), pluck(seq[e] + 12, beat * 0.4, rng, 5000), pan=(0.6 if e % 2 else -0.6), gain=0.4)

            # ---------------- lead
            if name == 'verse' and i >= 0:
                m = motifs_v[(i // 2) % 2] if i % 4 != 3 else motifs_v[1]
                if i % 2 == 1 and i % 4 != 3:
                    m = m[:3]
                for pos, deg, ln in m:
                    S.add('lead', S.t(b, pos), lead(scale_note(rd + deg, 1), beat * ln * 0.95, lead_kind), gain=0.55)
            if full:
                m = motifs_c[i % 4]
                for pos, deg, ln in m:
                    nn = scale_note(rd + deg, 1)
                    S.add('lead', S.t(b, pos), lead(nn, beat * ln * 0.95, lead_kind), gain=0.8)
                    if chorus_count >= 2 or name == 'chorus2':
                        S.add('lead', S.t(b, pos), lead(nn + 12, beat * ln * 0.95, 'sq'), gain=0.3, pan=0.3)
            if name == 'break':
                m = motifs_v[0] if i % 2 == 0 else [(0, 2, 2), (2, 1, 2)]
                for pos, deg, ln in m:
                    S.add('lead', S.t(b, pos), lead(scale_note(rd + deg, 1), beat * ln * 0.95, 'sq'), gain=0.4)
        bar += nb

    # ---------------- mix
    n = S.n
    t = np.arange(n) / SR
    # sidechain pump from kick positions
    duck = np.ones(n)
    kb = S.buf('kick')
    kenv = np.abs(kb[:, 0])
    from scipy.signal import lfilter
    a = np.exp(-1 / (0.09 * SR))
    kenv = lfilter([1 - a], [1, -a], kenv)
    kenv = kenv / (kenv.max() + 1e-9)
    duck = 1 - 0.55 * np.clip(kenv * 3, 0, 1)

    mix = np.zeros((n, 2))
    levels = {'kick': 1.0, 'snare': 0.8, 'hat': 0.55, 'bass': 0.6, 'chord': 0.55, 'pad': 0.45, 'arp': 0.5, 'lead': 0.55, 'fx': 0.5}
    for name, b in S.bus.items():
        x = b * levels.get(name, 0.5)
        if name in ('lead', 'arp', 'chord'):
            x = echo(x, beat * 0.75, mix=0.22)
        if name in ('bass', 'chord', 'pad', 'arp', 'lead'):
            x = x * duck[:, None]
        mix += x
    mix = np.tanh(mix * 1.15)
    mix /= np.abs(mix).max() + 1e-9
    mix *= 0.93
    end = int((S.t(bars) + 2.2) * SR)
    mix = mix[:end]
    fade = int(1.2 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
    meta = {'bpm': bpm, 'lead': LEAD, 'bars': bars, 'sections': marks, 'duration': round(end / SR, 3)}
    return mix, meta


if __name__ == '__main__':
    track, out = sys.argv[1], sys.argv[2]
    mix, meta = build(track)
    import wave
    pcm = (mix * 32767).astype('<i2')
    with wave.open(out, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    json.dump(meta, open(out.replace('.wav', '.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(meta, ensure_ascii=False))
