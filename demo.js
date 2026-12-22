/* Five short original pieces, made here by code, so there is something to mix straight away. */
const demoSongs = [
  { title: 'Monsoon Drive', bpm: 118, root: 57, minor: 1, prog: [0, 8, 3, 10], feel: 0 },
  { title: 'Ridge Line', bpm: 122, root: 52, minor: 1, prog: [0, 3, 10, 5], feel: 1 },
  { title: 'Paper Kites', bpm: 126, root: 59, minor: 1, prog: [0, 0, 8, 10], feel: 2 },
  { title: 'Night Bus', bpm: 112, root: 48, minor: 0, prog: [0, 9, 5, 7], feel: 1 },
  { title: 'Slow Ferry', bpm: 88, root: 50, minor: 1, prog: [0, 8, 5, 10], feel: 3 }
];
function synthDemo(d, sr) {
  const beat = 60 / d.bpm, bars = d.feel === 3 ? 32 : 48, N = Math.ceil((bars * 4 + 2) * beat * sr), out = new Float32Array(N), pad = new Float32Array(N), hz = m => 440 * Math.pow(2, (m - 69) / 12), PI2 = Math.PI * 2;
  let seed = d.bpm; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const kick = t => { const s = Math.round(t * sr); let p = 0; for (let i = 0; i < .32 * sr && s + i < N; i++) { const u = i / sr; p += (46 + 104 * Math.exp(-u * 34)) / sr; out[s + i] += Math.sin(PI2 * p) * Math.exp(-u * 13) * .5; } };
  const noise = (t, a, len, sharp) => { const s = Math.round(t * sr), k = 6 / len; let l = 0; for (let i = 0; i < len * sr && s + i < N; i++) { const v = rnd() * 2 - 1; l += (v - l) * sharp; out[s + i] += (v - l) * a * .5 * Math.exp(-i / sr * k); } };
  const note = (f, t, len, a, sq) => { const s = Math.round(t * sr), k = 5 / len; for (let i = 0; i < len * sr && s + i < N; i++) { const p = i * f / sr % 1, v = sq ? (Math.sin(PI2 * p) + Math.sin(PI2 * 3 * p) / 3 + Math.sin(PI2 * 5 * p) / 5) : 1 - 4 * Math.abs(p - .5); out[s + i] += v * a * .5 * Math.min(1, i / 120) * Math.exp(-i / sr * k); } };
  const chord = n => { const r = d.root + n, third = d.minor ? ([3, 8, 10].includes(n) ? 4 : 3) : n === 9 ? 3 : 4; return [r, r + third, r + 7]; };
  for (let b = 0; b < bars; b++) {
    const intro = b < 8, brk = b >= bars / 2 && b < bars / 2 + 8, outro = b >= bars - 8, t0 = b * 4 * beat, ch = chord(d.prog[(b >> (d.feel === 2 ? 1 : 0)) % 4]);
    for (let q = 0; q < 4; q++) {
      const t = t0 + q * beat; if (!brk && (d.feel !== 3 || q % 2 === 0)) kick(t); if (q % 2 && !(intro && b < 4)) noise(t, .32, .16, .15);
      noise(t + beat / 2, .16, .05, .6); if (d.feel) noise(t + beat * .25, .07, .03, .7);
      if (!intro && !brk && !outro) for (const s of d.feel === 1 ? [.5, .75] : d.feel === 2 ? [.25, .5, .75] : [0, .5]) note(hz(ch[0] - (ch[0] > 57 ? 24 : 12)), t + s * beat, beat * .42, .5);
      if (!intro && !outro) { const n = ch[(q * 2 + b) % 3] + 12 + (rnd() > .7 ? 12 : 0); note(hz(n), t + (q % 2 ? beat * .5 : 0), beat * .8, d.feel === 2 ? .08 : .15, d.feel === 2); }
    }
    const s = Math.round(t0 * sr), L = Math.round(4 * beat * sr), a = intro || outro ? .05 : brk ? .12 : .09;
    for (const n of ch) for (const det of [.9965, 1.0035]) { const f = hz(n) * det / sr; let p = rnd(); for (let i = 0; i < L && s + i < N; i++) { p += f; if (p > 1) p--; pad[s + i] += (2 * p - 1) * a * .5 * Math.min(1, i / 3000, (L - i) / 6000); } }
  }
  let u = 0, v = 0; for (let i = 0; i < N; i++) { u += (pad[i] - u) * .16; v += (u - v) * .16; out[i] += v; }
  return out;
}
async function makeDemo(d, run) { const x = run ? await run(d) : synthDemo(d, 44100), b = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: 44100 }); b.copyToChannel(x, 0); return b; }
