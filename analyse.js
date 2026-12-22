/* Listens to a song and works out tempo, beat grid, bar 1, key, energy, structure.
   Self-contained so it can also run inside a Web Worker. x = mono Float32Array, sr ~22050. */
function analyse(x, sr) {
  const PI2 = Math.PI * 2, dur = x.length / sr;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  function makeFFT(n) {
    const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n), bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(PI2 * i / n); sin[i] = -Math.sin(PI2 * i / n); }
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << bits - 1 - b; rev[i] = r; }
    const re = new Float32Array(n), im = new Float32Array(n), win = new Float32Array(n), mag = new Float32Array(n / 2);
    for (let i = 0; i < n; i++) win[i] = .5 - .5 * Math.cos(PI2 * i / n);
    return off => {
      for (let i = 0; i < n; i++) { const j = off + rev[i]; re[i] = j >= 0 && j < x.length ? x[j] * win[rev[i]] : 0; im[i] = 0; }
      for (let s = 2; s <= n; s <<= 1) {
        const h = s >> 1, st = n / s;
        for (let i = 0; i < n; i += s) for (let k = 0; k < h; k++) {
          const a = i + k, b = a + h, wr = cos[k * st], wi = sin[k * st];
          const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
      for (let i = 0; i < n / 2; i++) mag[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
      return mag;
    };
  }
  const median = a => { const s = Array.from(a).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

  /* 1. onset strength + three-band waveform */
  const N = 1024, H = 256, fps = sr / H, nF = Math.max(8, Math.floor(x.length / H));
  const fft = makeFFT(N), hz = sr / N, NB = 32, edges = [];
  for (let b = 0; b <= NB; b++) edges.push(Math.max(1, Math.round(35 * Math.pow(9500 / 35, b / NB) / hz)));
  for (let b = 1; b <= NB; b++) if (edges[b] <= edges[b - 1]) edges[b] = edges[b - 1] + 1;
  const env = new Float32Array(nF), low = new Float32Array(nF), rms = new Float32Array(nF);
  const bands = [new Float32Array(nF), new Float32Array(nF), new Float32Array(nF)];
  const prev = new Float32Array(NB); let bright = 0, brightW = 0;
  const kLo = Math.round(170 / hz), kMid = Math.round(2500 / hz);
  for (let i = 0; i < nF; i++) {
    const m = fft(i * H - N / 2); let e = 0, l = 0;
    for (let b = 0; b < NB; b++) {
      let s = 0; for (let k = edges[b]; k < edges[b + 1] && k < N / 2; k++) s += m[k];
      const v = Math.log(1 + 8 * s / (edges[b + 1] - edges[b])), d = i ? v - prev[b] : 0; prev[b] = v;
      if (d > 0) { e += d; if (edges[b] * hz < 170) l += d; }
    }
    env[i] = e; low[i] = l;
    let a0 = 0, a1 = 0, a2 = 0;
    for (let k = 1; k < N / 2; k++) { const p = m[k] * m[k]; if (k <= kLo) a0 += p; else if (k <= kMid) a1 += p; else a2 += p; }
    bands[0][i] = Math.sqrt(a0); bands[1][i] = Math.sqrt(a1); bands[2][i] = Math.sqrt(a2);
    rms[i] = Math.sqrt((a0 + a1 + a2) * 2 / (N * N * .375));
    bright += a2; brightW += a0 + a1 + a2;
  }
  const onsetDensity = env.reduce((a, b) => a + b, 0) / nF;
  const flatten = a => {
    const w = Math.round(fps * .4), o = new Float32Array(nF); let s = 0;
    for (let i = -w; i < nF; i++) { if (i + w < nF) s += a[i + w]; if (i - w - 1 >= 0) s -= a[i - w - 1]; if (i >= 0) o[i] = Math.max(0, a[i] - s / (2 * w + 1)); }
    let sd = 0; for (const v of o) sd += v * v; sd = Math.sqrt(sd / nF) || 1; for (let i = 0; i < nF; i++) o[i] = Math.min(6, o[i] / sd); return o;
  };
  const on = flatten(env), lo = flatten(low);
  const at = (a, f) => { const i = Math.floor(f), r = f - i; return i < 0 || i + 1 >= a.length ? 0 : a[i] * (1 - r) + a[i + 1] * r; };

  /* 2. rough tempo from self-similarity of the onset curve */
  const maxLag = Math.ceil(fps * 60 / 60 * 4) + 2, acf = new Float32Array(maxLag);
  for (let L = 1; L < maxLag; L++) { let s = 0; for (let i = L; i < nF; i++) s += on[i] * on[i - L] + .5 * lo[i] * lo[i - L]; acf[L] = s / Math.max(1, nF - L); }
  let mean = 0; for (const v of acf) mean += v; mean /= maxLag;
  let bpm = 120, best = -1e9;
  for (let b = 62; b <= 190; b += .25) {
    const L = fps * 60 / b;
    const s = (at(acf, L) + .8 * at(acf, 2 * L) + .3 * at(acf, 3 * L) + .8 * at(acf, 4 * L) - 2.9 * mean) * Math.exp(-.5 * Math.pow(Math.log2(b / 120) / .7, 2));
    if (s > best) { best = s; bpm = b; }
  }
  /* 3. exact tempo: how strongly does the whole song pulse at this rate? */
  const pulse = (b, from, to, h) => {
    const w = PI2 * h * b / 60 / fps, c = Math.cos(w), s = Math.sin(w); let cr = Math.cos(w * from), ci = Math.sin(w * from), r = 0, q = 0;
    for (let i = from; i < to; i++) { const v = on[i] + .5 * lo[i]; r += v * cr; q -= v * ci; const t = cr * c - ci * s; ci = cr * s + ci * c; cr = t; }
    return [r, q];
  };
  const strength = b => { let s = 0; for (const h of [1, 2, 4]) { const p = pulse(b, 0, nF, h); s += Math.hypot(p[0], p[1]); } return s; };
  let step = .1, centre = bpm;
  for (let span = bpm * .025; step > .001; span = step * 2.5, step /= 5) {
    let bs = -1, bb = centre; for (let b = centre - span; b <= centre + span; b += step) { const s = strength(b); if (s > bs) { bs = s; bb = b; } } centre = bb;
  }
  bpm = centre;
  if (Math.abs(bpm - Math.round(bpm)) < .025) bpm = Math.round(bpm);

  /* 4. does it hold that tempo (made on a grid) or breathe (played by people)? */
  const W = Math.round(fps * 12), locals = [];
  for (let i = 0; i + W <= nF; i += W >> 1) { const p = pulse(bpm, i, i + W, 1); locals.push(p); }
  let sr0 = 0, si0 = 0, sw = 0; for (const [a, b] of locals) { sr0 += a; si0 += b; sw += Math.hypot(a, b); }
  const steadiness = sw ? Math.hypot(sr0, si0) / sw : 1, steady = steadiness > .86;
  const spb = 60 / bpm; let beats;
  const LAG = -.5 / fps + .0165;                          /* analysis window offset, calibrated on clicks */
  if (steady) {
    const n = 96, fold = new Float32Array(n), fp = fps * spb;
    for (let i = 0; i < nF; i++) { const p = (i / fp % 1) * n, k = Math.floor(p), r = p - k, v = on[i] + 1.4 * lo[i]; fold[k] += v * (1 - r); fold[(k + 1) % n] += v * r; }
    const sm = fold.map((_, i) => fold[(i + n - 1) % n] * .5 + fold[i] + fold[(i + 1) % n] * .5);
    let k = 0; for (let i = 1; i < n; i++) if (sm[i] > sm[k]) k = i;
    const a = sm[(k + n - 1) % n], b = sm[k], c = sm[(k + 1) % n], off = (a - c) / (2 * (a - 2 * b + c) || 1);
    let t0 = (k + clamp(off, -.5, .5)) / n * spb + LAG; while (t0 < -.02) t0 += spb; while (t0 >= spb - .02) t0 -= spb;
    beats = []; for (let t = t0; t < dur; t += spb) beats.push(t);
    beats = Float64Array.from({ length: beats.length }, (_, i) => t0 + i * spb);
  } else {
    const P = fps * spb, sc = new Float32Array(nF), back = new Int32Array(nF).fill(-1), loc = new Float32Array(nF);
    for (let i = 1; i < nF - 1; i++) loc[i] = (on[i - 1] + 2 * on[i] + on[i + 1]) / 4 + .5 * lo[i];
    for (let i = 0; i < nF; i++) {
      let b = 0, bi = -1;
      for (let j = Math.max(0, Math.round(i - 1.7 * P)); j <= i - .6 * P; j++) { const g = Math.log((i - j) / P), v = sc[j] - 45 * g * g; if (v > b) { b = v; bi = j; } }
      sc[i] = loc[i] + b; back[i] = bi;
    }
    let e = nF - 1; for (let i = Math.max(0, Math.floor(nF - 1.5 * P)); i < nF; i++) if (sc[i] > sc[e]) e = i;
    const bt = []; for (; e >= 0; e = back[e]) bt.push(e / fps + LAG); bt.reverse();
    while (bt[0] > spb * .8) bt.unshift(bt[0] - spb);
    const sm = bt.map((t, i) => i < 2 || i > bt.length - 3 ? t : (bt[i - 2] + bt[i + 2] + 2 * (bt[i - 1] + bt[i + 1]) + 3 * t) / 9);
    beats = Float64Array.from(sm);
    bpm = 60 / median(sm.slice(1).map((t, i) => t - sm[i]));
  }
  const nB = beats.length;

  /* 5. notes: key, plus chroma per beat */
  const N2 = 8192, H2 = 4096, f2 = makeFFT(N2), hz2 = sr / N2, nC = Math.max(1, Math.floor(x.length / H2)), pks = [];
  let tr = 0, ti = 0;
  for (let i = 0; i < nC; i++) {
    const m = f2(i * H2 - N2 / 2), fr = [];
    for (let k = Math.ceil(60 / hz2); k < 2200 / hz2; k++) if (m[k] > m[k - 1] && m[k] >= m[k + 1]) {
      const o = (m[k - 1] - m[k + 1]) / (2 * (m[k - 1] - 2 * m[k] + m[k + 1]) || 1), midi = 69 + 12 * Math.log2((k + o) * hz2 / 440), v = Math.sqrt(m[k]);
      fr.push(midi, v); if (midi > 45) { tr += v * Math.cos(PI2 * midi); ti += v * Math.sin(PI2 * midi); }
    }
    pks.push(fr);
  }
  const tune = Math.atan2(ti, tr) / PI2, chroma = pks.map(fr => {
    const c = new Float32Array(12); let mx = 0; for (let i = 1; i < fr.length; i += 2) mx = Math.max(mx, fr[i]);
    for (let i = 0; i < fr.length; i += 2) { if (fr[i + 1] < mx * .2) continue; const m = fr[i] - tune, r = Math.round(m), d = m - r; c[(r % 12 + 12) % 12] += fr[i + 1] * Math.exp(-d * d * 12); }
    return c;
  });
  const tot = new Float32Array(12); for (const c of chroma) { let s = 0; for (const v of c) s += v; if (s) for (let i = 0; i < 12; i++) tot[i] += c[i] / Math.sqrt(s); }
  const MAJ = [1, 0, .42, 0, .53, .37, 0, .77, 0, .38, .21, .30], MIN = [1, 0, .36, .39, 0, .38, 0, .74, .27, 0, .42, .23];
  const corr = (p, r) => { let a = 0, b = 0, ab = 0, aa = 0, bb = 0; for (let i = 0; i < 12; i++) { a += tot[i]; b += p[i]; } a /= 12; b /= 12; for (let i = 0; i < 12; i++) { const u = tot[(i + r) % 12] - a, v = p[i] - b; ab += u * v; aa += u * u; bb += v * v; } return ab / (Math.sqrt(aa * bb) || 1); };
  const ks = []; for (let r = 0; r < 12; r++) { ks.push([corr(MAJ, r), r, 0]); ks.push([corr(MIN, r), r, 1]); }
  ks.sort((a, b) => b[0] - a[0]);
  const [, root, minor] = ks[0], names = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const relMaj = minor ? (root + 3) % 12 : root, cam = (relMaj * 7 + 7) % 12 + 1;

  /* lead part: how much the mid-range is moving. It can't tell a singer from a violin, and doesn't need to:
     two busy leads at once is what sounds messy */
  const sung = new Float32Array(nC);
  pks.forEach((fr, i) => {
    let mx = 0; for (let j = 0; j < fr.length; j += 2) mx = Math.max(mx, fr[j + 1]);
    let off = 0, all = 1e-6, mid = 0, tot = 1e-6; const old = pks[i - 1] || [];
    for (let j = 0; j < fr.length; j += 2) {
      const m = fr[j], v = fr[j + 1]; tot += v; if (m < 55 || m > 88) continue; mid += v; if (v < mx * .3) continue;
      const d = Math.abs(m - tune - Math.round(m - tune)); let held = false; for (let k = 0; k < old.length; k += 2) if (Math.abs(old[k] - m) < .12 && old[k + 1] > v * .5) held = true;
      all += v; off += v * ((d > .2 ? .6 : 0) + (held ? 0 : .4));
    }
    sung[i] = off / all * Math.min(1, mid / tot * 1.6);
  });
  /* 6. bar 1, phrases, where the song really starts and ends */
  const fr = i => clamp(Math.round(beats[clamp(i, 0, nB - 1)] * fps), 0, nF - 1);
  const bE = new Float32Array(nB), bL = new Float32Array(nB), bC = [];
  for (let i = 0; i < nB; i++) {
    const a = fr(i), b = Math.max(a + 1, i + 1 < nB ? fr(i + 1) : nF); let s = 0; for (let j = a; j < b; j++) s += rms[j] * rms[j]; bE[i] = Math.sqrt(s / (b - a));
    let p = 0; for (let j = Math.max(0, a - 2); j <= Math.min(nF - 1, a + 2); j++) p = Math.max(p, lo[j]); bL[i] = p;
    const c = chroma[clamp(Math.round((beats[i] + spb / 2) * sr / H2), 0, nC - 1)]; let q = 0; for (const v of c) q += v * v; q = Math.sqrt(q) || 1; bC.push(c.map(v => v / q));
  }
  const med = median(bE) || 1e-6, bar = [0, 0, 0, 0], cnt = [0, 0, 0, 0];
  for (let i = 2; i < nB - 2; i++) { let d = 0; for (let k = 0; k < 12; k++) d += Math.pow(bC[i][k] + bC[i + 1][k] - bC[i - 1][k] - bC[i - 2][k], 2); bar[i % 4] += Math.sqrt(d) + .12 * bL[i]; cnt[i % 4]++; }
  let down = 0; for (let k = 1; k < 4; k++) if (bar[k] / (cnt[k] || 1) > bar[down] / (cnt[down] || 1) * 1.01) down = k;
  const nBar = Math.floor((nB - down) / 4), feat = [];
  for (let i = 0; i < nBar; i++) {
    const a = fr(down + i * 4), b = Math.max(a + 1, fr(down + i * 4 + 4)), v = [0, 0, 0];
    for (let j = a; j < b; j++) for (let k = 0; k < 3; k++) v[k] += bands[k][j]; feat.push(v.map(u => Math.log(1e-3 + u / (b - a))));
  }
  const nov = feat.map((_, i) => { let d = 0; for (let k = 0; k < 3; k++) { let p = 0, q = 0, m = 0, n = 0; for (let j = 1; j <= 4; j++) if (feat[i - j]) { p += feat[i - j][k]; m++; } for (let j = 0; j < 4; j++) if (feat[i + j]) { q += feat[i + j][k]; n++; } if (m > 1 && n > 1) d += Math.abs(q / n - p / m); } return d; });
  let ph = 0, pb = -1; for (let o = 0; o < 8; o++) { let s = 0; for (let i = o; i < nBar; i += 8) s += nov[i]; if (o % 4 === 0) s *= 1.05; if (s > pb * 1.02) { pb = s; ph = o; } }
  const phrase = down + ph * 4;
  let first = down; while (first + 4 < nB && bE[first] < med * .12) first += 4;
  let main = first; for (let p = phrase % 16; p < nB * .4; p += 16) { if (p < first) continue; let s = 0; for (let j = 0; j < 16; j++) s += bE[Math.min(nB - 1, p + j)]; if (s / 16 > med * .82) { main = p; break; } }
  let last = nB - 1; while (last > 8 && bE[last] < med * .4) last--;

  /* what the mixing brain reads, one value per beat: loudness, bass and singing, against this song's own normal */
  const be = new Float32Array(nB), bl = new Float32Array(nB), lead = new Float32Array(nB), midB = new Float32Array(nB), lowB = new Float32Array(nB);
  for (let i = 0; i < nB; i++) { const a = fr(i), b = Math.max(a + 1, i + 1 < nB ? fr(i + 1) : nF); let q = 0, m = 0; for (let j = a; j < b; j++) { q += bands[0][j]; m += bands[1][j]; } lowB[i] = q / (b - a); midB[i] = m / (b - a); }
  const medL = median(lowB) || 1e-6, medM = median(midB) || 1e-6;
  for (let i = 0; i < nB; i++) { be[i] = bE[i] / med; bl[i] = lowB[i] / medL; const c = (beats[i] + spb / 2) * sr / H2; let q = 0, n = 0; for (let j = Math.max(0, Math.round(c - 2)); j <= Math.min(nC - 1, Math.round(c + 2)); j++) { q += sung[j]; n++; } lead[i] = clamp(.55 * Math.min(1.5, midB[i] / medM) + .9 * (n ? q / n : 0), 0, 1); }

  /* 7. loudness, energy, picture of the sound */
  const loud = Array.from(rms).sort((a, b) => a - b)[Math.floor(nF * .85)] || 1e-4, db = 20 * Math.log10(loud);
  let peak = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  const gain = clamp(Math.min(Math.pow(10, (-15 - db) / 20), 1.6 / (peak || 1)), .25, 3);
  const energy = clamp(Math.round(1 + 9 * (.4 * clamp((db + 28) / 18, 0, 1) + .4 * clamp((onsetDensity - 1) / 5, 0, 1) + .2 * clamp(bright / (brightW || 1) * 12, 0, 1))), 1, 10);
  const wave = new Uint8Array(nF * 3), mx = bands.map(b => Array.from(b).sort((p, q) => p - q)[Math.floor(nF * .985)] || 1);
  for (let i = 0; i < nF; i++) for (let k = 0; k < 3; k++) wave[i * 3 + k] = Math.min(255, 255 * Math.pow(bands[k][i] / mx[k], .8));
  return { v: 2, be, bl, lead, bpm, steady, steadiness, beats, down, phrase, first, main, last, dur, key: names[root] + (minor ? ' minor' : ' major'), cam, mode: minor ? 'A' : 'B', keySure: ks[0][0] - ks[1][0], gain, energy, density: onsetDensity, db, wave, wfps: fps };
}
if (typeof module !== 'undefined') module.exports = analyse;
