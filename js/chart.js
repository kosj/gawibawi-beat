// 채보 생성기 + 밸런스 상수.
// 분석 결과(박 위치·에너지)를 받아 난이도별 노트 배열을 만든다.
// 노트: { t(초), lane(0=왼손,1=오른손), g('R'|'S'|'P'), dur(홀드 길이, 없으면 0) }

export const GESTURES = {
  R: { name: '바위', en: 'ROCK', color: '#ff5c7a', img: 'hand_rock' },
  S: { name: '가위', en: 'SCISSORS', color: '#ffd23f', img: 'hand_scissors' },
  P: { name: '보', en: 'PAPER', color: '#35e0ff', img: 'hand_paper' },
};

// ── 밸런스 표 ─────────────────────────────────────────────
// win: 판정 범위(ms) [PERFECT, GREAT, GOOD] — 카메라 입력 기준(30fps·인식 지연 감안해 넉넉하게)
// approach: 노트가 화면에 나타나 판정선까지 오는 시간(초)
// handGap: 같은 손 노트 최소 간격(초), anyGap: 모든 노트 사이 최소 간격(초)
// soloGap: 한 손 모드에서 노트 사이 최소 간격(초) — 한 손으로 동작을 바꿀 수 있는 속도
// missMult: 미스 한 번이 PERFECT 몇 번어치 게이지를 깎는지(클리어에 필요한 성공률을 정한다)
export const DIFFS = {
  easy: {
    key: 'easy', label: 'EASY', ko: '쉬움', color: '#5dffa9',
    win: [110, 180, 280], approach: 2.3, handGap: 0.55, anyGap: 0.5, soloGap: 0.5,
    laneFree: true, missMult: 2.5, introGestures: 0.28, holdFrom: 0.4, doubles: false,
    cells: {
      1: ['x.......', 'x...x...'],
      2: ['x...x...', 'x...x.x.', 'x.x.x...'],
      3: ['x.x.x...', 'x.x.x.x.', 'x...x.x.'],
    },
  },
  normal: {
    key: 'normal', label: 'NORMAL', ko: '보통', color: '#ffd23f',
    win: [90, 150, 240], approach: 1.9, handGap: 0.42, anyGap: 0.2, soloGap: 0.42,
    laneFree: false, missMult: 4, introGestures: 0.1, holdFrom: 0.2, doubles: 'same',
    cells: {
      1: ['x...x...', 'x.x.x...'],
      2: ['x.x.x.x.', 'x.x.x.xx', 'D...x.x.'],
      3: ['x.xxx.x.', 'x.x.xxx.', 'D.x.x.xx', 'xxx.x.x.'],
    },
  },
  hard: {
    key: 'hard', label: 'HARD', ko: '어려움', color: '#ff5c7a',
    win: [70, 120, 200], approach: 1.55, handGap: 0.34, anyGap: 0.14, soloGap: 0.29,
    laneFree: false, missMult: 5.5, introGestures: 0, holdFrom: 0.1, doubles: 'mixed',
    cells: {
      1: ['x...x.x.', 'x.x.x.x.'],
      2: ['x.xxx.xx', 'xxx.x.xx', 'D.x.D.x.'],
      3: ['xxxxx.xx', 'xxxxxxx.', 'D.xxD.xx', 'x.xxxxxx'],
    },
  },
};

// 터치·키보드는 입력이 정확하므로 판정 범위를 좁힌다
export const PRECISE_INPUT_SCALE = 0.7;

export const SCORE = {
  max: 1000000,
  accShare: 0.95, // 정확도 95% + 최대 콤보 5%
  weight: { perfect: 1, great: 0.7, good: 0.4, miss: 0 },
  // 게이지: 50%에서 시작, 전부 PERFECT면 곡의 40% 지점에서 가득 찬다. 70% 이상으로 끝나면 클리어.
  gauge: { start: 50, fillAt: 0.4, perfect: 1, great: 0.6, good: 0.2, clear: 70 },
  ranks: [
    ['S+', 990000], ['S', 950000], ['A', 880000], ['B', 780000], ['C', 650000], ['D', 0],
  ],
};

export function rankOf(score) {
  for (const [r, s] of SCORE.ranks) if (score >= s) return r;
  return 'D';
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 곡 진행도(0..1)에 따른 난이도 곡선: 도입 → 전개 → 절정 → 마무리
function curveCap(p) {
  if (p < 0.1) return 1;   // 워밍업: 가장 단순한 패턴만
  if (p < 0.28) return 2;  // 전개
  if (p > 0.94) return 2;  // 마무리는 한 단계 낮춰 깔끔하게 끝낸다
  return 3;                // 절정 구간
}
const TEMPLATE = [1, 1, 2, 2, 2, 3, 3, 2, 1, 2, 3, 3, 3, 3, 2, 2]; // 에너지 변화가 적은 곡용 16마디 굴곡

const MOTIFS2 = [['R', 'P'], ['P', 'R']];
const MOTIFS3 = [['R', 'P', 'S'], ['R', 'S', 'P', 'S'], ['P', 'R', 'S', 'R'], ['R', 'P', 'R', 'S'], ['S', 'P', 'R']];

// opts.oneHand: 한 손 모드(폰을 들고 한 손으로) — 레인 하나, 양손 동시 노트 없음, 간격은 soloGap
export function buildChart(an, diffKey, seedStr = '', opts = {}) {
  let D = DIFFS[diffKey];
  if (opts.oneHand) D = { ...D, laneFree: true, doubles: false, anyGap: D.soloGap, oneHand: true };
  const rnd = rng32(hashStr(seedStr + '|' + diffKey));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const beats = an.beats;
  const period = an.period || 60 / an.bpm;

  // 연주 구간: 첫 2초·마지막 2.5초는 비운다
  let k0 = 0;
  while (k0 < beats.length && (beats[k0] < 2.0 || (k0 - an.downbeat) % 4 !== 0)) k0++;
  // 조용한 도입부는 건너뛴다
  while (k0 + 4 < beats.length && avg(an.energy, k0, 4) < 0.08) k0 += 4;
  let kEnd = beats.length - 1;
  while (kEnd > k0 && beats[kEnd] > an.duration - 2.5) kEnd--;
  const nBars = Math.floor((kEnd - k0 + 1) / 4);
  if (nBars < 4) return finalize([], an, D);

  // 마디별 강도(0..3)
  const eb = [];
  for (let b = 0; b < nBars; b++) eb.push(avg(an.energy, k0 + b * 4, 4));
  const mean = eb.reduce((a, c) => a + c, 0) / nBars;
  const sd = Math.sqrt(eb.reduce((a, c) => a + (c - mean) ** 2, 0) / nBars);
  const flat = sd < 0.14;
  // 에너지 순위(곡 안에서의 상대적 세기)로 강도를 정해, 어떤 곡이든 약·중·강 구간이 생기게 한다
  const sm = eb.map((v, b) => (v + (eb[b - 1] ?? v) + (eb[b + 1] ?? v)) / 3);
  const order = sm.slice().sort((a, c) => a - c);
  const level = [];
  for (let b = 0; b < nBars; b++) {
    const p = b / nBars;
    const rank = order.indexOf(sm[b]) / Math.max(1, nBars - 1);
    const eLvl = sm[b] < 0.1 ? 0 : rank < 0.3 ? 1 : rank < 0.66 ? 2 : 3;
    const tLvl = TEMPLATE[b % 16];
    let lvl = flat ? Math.round(0.4 * eLvl + 0.6 * tLvl) : eLvl;
    lvl = Math.min(lvl, curveCap(p));
    if (eLvl === 0) lvl = 0;
    level.push(lvl);
  }

  const notes = [];
  const lastHand = [-9, -9]; // 손별 마지막 노트(홀드 포함 끝) 시각
  const lastG = [null, null];
  let lastAny = -9, lastAnyG = null;
  let startHand = 0;

  const slotTime = (bar, slot) => {
    const k = k0 + bar * 4 + (slot >> 1);
    const t = beats[k];
    if (slot & 1) return t + ((beats[k + 1] ?? t + period) - t) / 2;
    return t;
  };

  const nextGesture = (hand, motif, idx, allowed) => {
    const prev = D.laneFree ? lastAnyG : lastG[hand];
    for (let i = 0; i < motif.length; i++) {
      const g = motif[(idx + i) % motif.length];
      if (g !== prev && allowed.includes(g)) return g;
    }
    return allowed.find((g) => g !== prev) || allowed[0];
  };

  const place = (t, hand, g, dur = 0) => {
    const gapH = D.laneFree ? D.anyGap : D.handGap;
    if (t - lastHand[hand] < gapH - 1e-6) {
      if (D.laneFree) return false;
      hand = 1 - hand;
      if (t - lastHand[hand] < gapH - 1e-6) return false;
      if (g === lastG[hand]) return false;
    }
    if (t - lastAny < D.anyGap - 1e-6 && Math.abs(t - lastAny) > 1e-6) return false;
    notes.push({ t, lane: hand, g, dur });
    lastHand[hand] = t + dur;
    lastG[hand] = g;
    lastAny = Math.max(lastAny, t + (D.laneFree ? dur : 0));
    lastAnyG = g;
    return hand;
  };

  const nPhrases = Math.ceil(nBars / 4);
  for (let ph = 0; ph < nPhrases; ph++) {
    const p0 = (ph * 4) / nBars;
    const allowed = p0 < D.introGestures ? ['R', 'P'] : ['R', 'P', 'S'];
    const motifA = allowed.length === 2 ? pick(MOTIFS2) : pick(MOTIFS3);
    const motifB = allowed.length === 2 ? pick(MOTIFS2) : pick(MOTIFS3);
    const cellCache = {};
    // 같은 강도라도 곡 후반으로 갈수록 촘촘한 패턴을 고른다(패턴은 밀도 오름차순으로 적혀 있다)
    const cellFor = (lvl, variant) => {
      const key = lvl + ':' + variant;
      if (!cellCache[key]) {
        const list = D.cells[lvl];
        const bias = Math.min(1, p0 / 0.75);
        cellCache[key] = list[Math.min(list.length - 1, Math.floor((0.4 * rnd() + 0.6 * bias) * list.length))];
      }
      return cellCache[key];
    };
    let gi = 0;
    let hand = startHand;
    startHand = 1 - startHand;
    // 쉬움: 한 구절(4마디) 동안 한쪽 레인에 모아 보여 주다가, 후반에는 마디마다 바꾼다
    for (let bi = 0; bi < 4; bi++) {
      const bar = ph * 4 + bi;
      if (bar >= nBars) break;
      const p = bar / nBars;
      const lvl = level[bar];
      if (lvl === 0) continue;
      const motif = bi === 2 ? motifB : motifA;
      let cell = cellFor(lvl, bi === 2 ? 'B' : 'A');
      const isEnding = bi === 3;

      // 구절 끝: 홀드 노트로 마무리(숨 고르기 + 포즈 유지 재미)
      if (isEnding && p >= D.holdFrom && lvl >= 2 && rnd() < 0.75) {
        cell = D.key === 'easy' ? 'h.......' : D.key === 'normal' ? 'h...x.x.' : 'h.x.x.xx';
      }
      if (D.oneHand) hand = 0;
      else if (D.key === 'easy') hand = p < 0.5 ? ph % 2 : (ph + bi) % 2;

      for (let s = 0; s < 8; s++) {
        const c = cell[s];
        if (c === '.') continue;
        const t = slotTime(bar, s);
        if (t === undefined || t > beats[kEnd]) continue;
        // 엇박(8분) 노트는 음악에 실제 소리가 있을 때만 둔다
        if ((s & 1) && D.key !== 'hard') {
          const k = k0 + bar * 4 + (s >> 1);
          if ((an.off[k] ?? 0) < 0.18) continue;
        }
        if (c === 'D' && D.doubles) {
          const g0 = nextGesture(0, motif, gi, allowed);
          let g1 = g0;
          if (D.doubles === 'mixed' && p > 0.45 && rnd() < 0.5) g1 = allowed.find((g) => g !== g0 && g !== lastG[1]) || g0;
          if (t - lastHand[0] >= D.handGap && t - lastHand[1] >= D.handGap && t - lastAny >= D.anyGap) {
            notes.push({ t, lane: 0, g: g0, dur: 0 }, { t, lane: 1, g: g1, dur: 0 });
            lastHand[0] = lastHand[1] = lastAny = t; lastG[0] = g0; lastG[1] = g1; lastAnyG = g1;
            gi++;
          }
          continue;
        }
        if (c === 'h') {
          const g = nextGesture(hand, motif, gi, allowed);
          const tEnd = slotTime(bar, 4) ?? t + period * 2;
          const used = place(t, hand, g, Math.max(0.5, tEnd - t));
          if (used !== false) { gi++; if (!D.laneFree) hand = 1 - used; }
          continue;
        }
        const g = nextGesture(hand, motif, gi, allowed);
        const used = place(t, hand, g);
        if (used !== false) {
          gi++;
          if (!D.laneFree) hand = 1 - used; // 양손 교대
        }
      }
    }
  }
  const res = finalize(notes, an, D);
  res.levels = level.join('');
  return res;
}

function avg(arr, i, n) {
  let s = 0, c = 0;
  for (let j = i; j < i + n && j < arr.length; j++) { s += arr[j]; c++; }
  return c ? s / c : 0;
}

function finalize(notes, an, D) {
  if (D.oneHand) notes.forEach((n) => { n.lane = 0; });
  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  notes.forEach((n) => { n.t = Math.round(n.t * 1000) / 1000; n.dur = Math.round(n.dur * 1000) / 1000; });
  const judgments = notes.reduce((a, n) => a + 1 + (n.dur > 0 ? 1 : 0), 0);
  let peak = 0;
  for (let i = 0, j = 0; i < notes.length; i++) {
    while (notes[i].t - notes[j].t > 4) j++;
    peak = Math.max(peak, (i - j + 1) / 4);
  }
  const span = notes.length ? notes[notes.length - 1].t - notes[0].t + 1 : 1;
  const nps = notes.length / span;
  // 구간별 밀도(곡선 확인용, 8등분)
  const curve = new Array(8).fill(0);
  if (notes.length) {
    const t0 = notes[0].t;
    for (const n of notes) curve[Math.min(7, Math.floor(((n.t - t0) / span) * 8))]++;
    for (let i = 0; i < 8; i++) curve[i] = Math.round((curve[i] / (span / 8)) * 100) / 100;
  }
  const level = Math.max(1, Math.min(12, Math.round(nps * 2.0 + peak * 0.6)));
  return { notes, judgments, nps: Math.round(nps * 100) / 100, peak: Math.round(peak * 100) / 100, level, curve, diff: D.key };
}
