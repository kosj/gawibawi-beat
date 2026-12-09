// 곡을 ffmpeg로 디코드 → 박자 분석 → js/songs-data.js 에 굽는다.
// usage: node tools/bake.mjs <웹 루트 폴더>   (이 저장소에서는: node tools/bake.mjs .)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const gameDir = path.resolve(process.argv[2]);
const { analyze } = await import(path.join(gameDir, 'js/analyzer.js'));
const { buildChart } = await import(path.join(gameDir, 'js/chart.js'));
const manifest = JSON.parse(readFileSync(new URL('./songs.json', import.meta.url), 'utf8'));

const SR = 22050;
const out = [];
for (const s of manifest) {
  const file = path.join(gameDir, s.file);
  if (!existsSync(file)) { console.log('skip (no file):', s.id); out.push({ ...s, analysis: null }); continue; }
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const mono = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const an = analyze(mono, SR, { bpmHint: s.bpmHint });
  if (s.exact) {
    // 직접 합성한 곡은 템포·첫 박 위치를 알고 있으므로 그대로 쓴다(분석값은 검증용으로만 출력)
    console.log(`  [verify] ${s.id}: analyzed bpm=${an.bpm} offset=${an.offset.toFixed(3)} vs exact bpm=${s.exact.bpm} offset=${s.exact.offset}`);
    const period = 60 / s.exact.bpm;
    const nb = Math.floor((an.duration - s.exact.offset) / period);
    const beats = Array.from({ length: nb }, (_, k) => Math.round((s.exact.offset + k * period) * 1000) / 1000);
    // 에너지 등은 정확한 박 위치로 다시 샘플링하지 않고, 분석 박과 1:1 대응이 되도록 가장 가까운 값을 가져온다
    const near = (arr, t) => { let bi = 0, bd = 1e9; an.beats.forEach((bt, i) => { const d = Math.abs(bt - t); if (d < bd) { bd = d; bi = i; } }); return arr[bi] ?? 0; };
    an.energy = beats.map((t) => near(an.energy, t));
    an.on = beats.map((t) => near(an.on, t));
    an.off = beats.map((t) => near(an.off, t));
    an.beats = beats; an.bpm = s.exact.bpm; an.period = period; an.offset = s.exact.offset; an.downbeat = 0;
  }
  const stats = {};
  for (const d of ['easy', 'normal', 'hard']) {
    const c = buildChart(an, d, s.id);
    stats[d] = { level: c.level, notes: c.notes.length, nps: c.nps, peak: c.peak };
    console.log(`${s.id.padEnd(10)} ${d.padEnd(6)} Lv${String(c.level).padStart(2)} notes=${String(c.notes.length).padStart(3)} nps=${c.nps} peak=${c.peak} curve=${c.curve.join(' ')}`);
  }
  console.log(`  bpm=${an.bpm} offset=${an.offset.toFixed(3)} downbeat=${an.downbeat} conf=${an.confidence} beats=${an.beats.length} dur=${an.duration.toFixed(1)}`);
  const { exact, ...meta } = s;
  out.push({ ...meta, stats, analysis: an });
}
writeFileSync(path.join(gameDir, 'js/songs-data.js'), '// tools/bake.mjs 가 생성한 파일입니다.\nexport const SONGS = ' + JSON.stringify(out) + ';\n');
console.log('wrote js/songs-data.js');
