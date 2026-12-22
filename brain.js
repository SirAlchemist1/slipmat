/* The brain: for two songs, tries every sensible exit, entrance, length and technique, and scores each like a DJ would. */
const Brain = {
  avg(a, from, to) { let s = 0, n = 0; for (let i = Math.max(0, Math.round(from)); i < Math.min(a.length, Math.round(to)); i++) { s += a[i]; n++; } return n ? s / n : 0; },
  /* change of scene at a beat: loudness and bass, 16 beats after against 16 before */
  turn(a, b) { return .5 * (Brain.avg(a.be, b, b + 16) - Brain.avg(a.be, b - 16, b)) + .5 * (Brain.avg(a.bl, b, b + 16) - Brain.avg(a.bl, b - 16, b)); },
  /* named places in a song: starts of 16-beat phrases where something happens */
  places(a) {
    if (a._pl && a._pl.of === a.beats && a._pl.down === a.down) return a._pl; const n = a.beats.length, list = []; let drop = null, brk = null, worst = -.12; const ups = [];
    for (let p = a.phrase % 16; p < n - 8; p += 16) { const t = Brain.turn(a, p); list.push({ b: p, t }); if (p > 8 && p < n * .6 && t > .12 && Brain.avg(a.be, p, p + 16) > .85) ups.push([p, t]); if (p > n * .2 && p < a.last - 24 && t < worst) { worst = t; brk = p; } }
    const top = Math.max(...ups.map(u => u[1])); for (const u of ups) if (drop == null && u[1] >= top * .7) drop = u[0];      /* the first big lift, usually chorus one */
    const o = { list, start: a.first, drop: drop ?? a.main, brk, end: Math.max(a.first, a.last - 47 - ((a.last - 47 - a.phrase % 16) % 16 + 16) % 16) }; Object.defineProperty(o, 'of', { value: a.beats }); o.down = a.down; Object.defineProperty(a, '_pl', { value: o, configurable: true, writable: true, enumerable: false }); return o;
  },
  plan(a, b, o) {
    const S = SKILL.styles[o.mode] || SKILL.styles.smart, m = mixMath, mult = m.mult(b.bpm, o.hold || o.raw || o.bpm), stretch = o.hold ? o.hold / (b.bpm * mult) - 1 : (b.bpm * mult) / (o.raw || o.bpm) - 1, far = Math.abs(stretch) > (o.hold ? .2 : SKILL.tempo.meet);
    let shift = 0, kd = m.keyDist(a, b); if (o.keys && kd >= 3) for (const s of [1, -1]) { const k = m.keyDist(a, { cam: ((b.cam - 1 + 7 * s) % 12 + 12) % 12 + 1, mode: b.mode }); if (k <= 1 && k < kd) { kd = k; shift = s; } }
    const secs = x => x * 60 / a.bpm, room = a.last + 1, target = Math.min(S.play * (a.last - a.first), S.most * a.bpm / 60), human = !a.steady || !b.steady, A = Brain.places(a), B = Brain.places(b), down = (g, x) => g.down + Math.ceil((x - g.down) / 4 - 1e-6) * 4;
    let techs = Object.keys(S.like).concat(['echo', 'cut']).filter((t, i, l) => l.indexOf(t) === i); if (o.style !== 'auto') techs = [o.style];
    else { techs = techs.filter(t => far ? t === 'echo' || t === 'cut' : !(kd >= 3 && (t === 'blend' || t === 'layers' || t === 'mash')) && !(t === 'mash' && !o.mash) && !(human && t === 'layers')); }
    let best = null; const lensOf = t => t === 'cut' ? [4] : t === 'echo' ? [o.len && o.len <= 16 ? o.len : 8] : o.len ? [o.len] : (S.lens[t] || { blend: [32], bass: [16], filter: [16], loop: [16], drop: [16], mash: [32], layers: [32] }[t]);
    const outs = (run, loop) => {
      if (o.fixed != null) return [o.fixed]; if (a.cueOut != null && a.cueOut > o.now + .5) return [a.cueOut]; const need = loop ? 8 : run, r = [], min = Math.max(o.now + 2, o.from + Math.min(target * .45, 64));
      for (const p of A.list) if (p.b >= min && p.b + need <= room) r.push(p.b); if (!r.length) for (let p = down(a, o.now + 2); p + need <= room + 2; p += 4) r.push(p); return r;
    };
    for (const t of techs) for (const len of lensOf(t)) {
      const swap = t === 'cut' || t === 'echo', run = len / (o.multA || 1), blen = swap ? 0 : len / mult, ins = b.cueIn != null ? [b.cueIn] : [];
      if (!ins.length) { for (const p of B.list) if (p.b >= b.first - 1 && p.b < b.beats.length * .45 && p.b + blen + 48 < b.beats.length) ins.push(p.b); if (!swap) { const p = down(b, B.drop - blen); if (p >= b.first && !ins.includes(p)) ins.push(p); } if (!ins.length) ins.push(b.first); }
      for (const out of outs(run, t === 'loop')) {
        const played = Math.max(8, out + (swap ? run : run / 2) - o.from), ea = Brain.avg(a.be, out - 16, out), base = far || o.style !== 'auto' ? (S.like[t] ?? 0) : S.like[t] ?? (t === 'cut' ? -1.4 : -1);
        const sa = base + .5 * Math.min(1, Math.abs(Brain.turn(a, out))) - .9 * Math.abs(Math.log2(played / target)) - (o.recent && o.recent[0] === t ? .25 : 0) - (o.recent && o.recent.slice(1).includes(t) ? .1 : 0) - (t === 'mash' && o.recent && o.recent.includes('mash') ? .6 : 0) - (out + (t === 'loop' ? 8 : run) > room - 2 ? .3 : 0);
        for (const into of ins) {
          const land = into + blen, up = Brain.turn(b, land), eb = Brain.avg(b.be, land, land + 16); let s = sa + (t === 'drop' ? 1.1 : .6) * Math.min(1, Math.max(-.6, up)) + (land === B.drop ? .3 : 0) - .7 * Math.abs(Math.log2((eb + .2) / (ea + .2))) * (t === 'drop' ? .5 : 1) - ({ quick: .05, drops: .6, smooth: 1.6 }[o.mode] ?? 1.1) * Math.max(0, into - b.first) / b.beats.length;
          let clash = 0; if (!swap) { let n = 0; for (let i = 0; i < len; i += 2) { const x = i / len, w = Math.min(1, x * 4, (1 - x) * 4); clash += w * (a.lead[Math.min(a.lead.length - 1, Math.round(t === 'loop' ? out + i % 8 : out + i / (o.multA || 1)))] || 0) * (b.lead[Math.round(into + i / mult)] || 0); n += w; } clash /= n || 1; s -= (t === 'mash' ? .6 : 1.5) * clash; if (t === 'mash') s += .9 * (Brain.avg(a.lead, out, out + run) - Brain.avg(b.lead, into, into + blen)); }
          else s -= .3 * Math.abs(Math.log2(eb + .3)); if (kd >= 2 && !swap) s -= .12 * kd * len / 16; if (Math.abs(stretch) > .08 && !swap) s -= 2 * (Math.abs(stretch) - .08) * 10 * .3;
          if (!best || s > best.s) best = { s, style: t, len, swap, mult, out, into, shift: swap ? 0 : shift, stretch, clash, up, land, played };
        }
      }
    }
    if (!best) { const out = Math.max(o.now + 1, down(a, o.now + 1)); best = { s: 0, style: 'cut', len: Math.max(1, Math.min(4, Math.floor(a.beats.length - out))), swap: true, mult, out, into: b.main, shift: 0, stretch, clash: 0, up: 0, land: b.main, played: out }; }
    best.key = kd; best.why = Brain.why(a, b, best, A, B, o); return best;
  },
  why(a, b, p, A, B, o) {
    const w = [], pc = Math.abs(p.stretch * 100);
    if (p.stretch && Math.abs(p.stretch) > SKILL.tempo.meet && p.swap) w.push('their speeds are too different to overlap'); else if (!o.hold && pc >= 1) w.push(`the speed eases ${p.stretch > 0 ? 'up' : 'down'} ${pc.toFixed(0)}%`); else w.push('they run at nearly the same speed');
    if (p.shift) w.push(`the new song moves ${p.shift > 0 ? 'up' : 'down'} one semitone to match the key`); else if (!p.swap) w.push(p.key <= 1 ? 'the keys match' : p.key === 2 ? 'the keys are close' : 'the keys differ, so the overlap is short');
    if (p.land === B.drop && p.up > .12) w.push('and it lands right on the new song’s drop'); else if (!p.swap && p.clash < .3) w.push('and the lead parts stay out of each other’s way'); return w.join(', ');
  }
};
