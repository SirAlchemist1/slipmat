/* The mixer. Every playing song is tied to one shared beat clock, so two songs can't drift apart.
   Tempo changes keep the pitch: the song plays untouched and, between beats, hops a few
   milliseconds to a spot where the sound matches itself. */
const mixMath = {
  clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
  ramp: (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); },
  /* play a 75 BPM song against 150 by counting it double */
  mult(songBpm, master) { let m = 1, d = 9; for (const k of [.5, 1, 2]) { const e = Math.abs(Math.log(songBpm * k / master)); if (e < d - 1e-9) { d = e; m = k; } } return m; },
  stretch(songBpm, master) { return master / (songBpm * mixMath.mult(songBpm, master)) - 1; },
  /* distance between two Camelot codes; 0 same key, 1 neighbour or relative */
  keyDist(a, b) { let n = Math.abs(a.cam - b.cam); n = Math.min(n, 12 - n); return n + (a.mode === b.mode ? 0 : 1); },
  pick(a, b, master) {   /* simple fallback */
    const s = Math.abs(mixMath.stretch(b.bpm, master || a.bpm)), k = mixMath.keyDist(a, b);
    if (s > .1) return { style: 'echo', len: 8 };
    if (!a.steady || !b.steady) return { style: 'bass', len: 16 };
    if (k <= 1) return { style: 'blend', len: 32 };
    return k <= 2 ? { style: 'bass', len: 16 } : { style: 'filter', len: 16 };
  },
  /* mixer moves at progress x: volume, low/mid/high in dB, filter -1..1, echo send */
  moves(style, x) {
    const r = mixMath.ramp, K = -40;
    const A = { vol: 1, low: 0, mid: 0, high: 0, filt: 0, echo: 0 }, B = { ...A };
    if (style === 'blend') {
      A.vol = 1 - r(x, .55, 1); B.vol = r(x, 0, .4); const s = r(x, .44, .56); A.low = K * s; B.low = K * (1 - s);
      A.mid = -10 * r(x, .5, .85); B.mid = -9 * (1 - r(x, .15, .5)); A.high = -14 * r(x, .4, .8); B.high = -8 * (1 - r(x, 0, .35));
    } else if (style === 'bass') {
      A.vol = 1 - r(x, .7, 1); B.vol = r(x, 0, .2); const s = r(x, .48, .52); A.low = K * s; B.low = K * (1 - s);
      A.mid = -6 * r(x, .5, .7); B.mid = -5 * (1 - r(x, .3, .5));
    } else if (style === 'filter') {
      A.filt = .85 * r(x, 0, .9); A.vol = 1 - r(x, .6, 1); B.filt = -.75 * (1 - r(x, .1, .6)); B.vol = r(x, 0, .3); const s = r(x, .4, .5); A.low = K * s; B.low = K * (1 - s);
    } else if (style === 'echo') { A.echo = .75 * r(x, .25, .8); A.filt = .45 * r(x, .2, 1); A.vol = 1 - .35 * r(x, .4, 1); B.vol = 0; }
    else if (style === 'loop') {                     /* the old song's last beats loop shorter and shorter while the new one arrives */
      B.vol = r(x, 0, .35); B.low = K * (1 - r(x, .7, .76)); A.low = K * r(x, .45, .5); A.filt = .7 * r(x, .4, 1); A.vol = 1 - r(x, .75, 1); A.echo = .4 * r(x, .7, .95);
    } else if (style === 'drop') {                   /* tension, then the old song stops dead as the new one's drop lands */
      B.vol = .85 * r(x, 0, .5) + .15 * r(x, .97, 1); B.low = K * (1 - r(x, .975, 1)); B.mid = -7 * (1 - r(x, .6, 1)); A.low = K * r(x, .72, .76); A.filt = .55 * r(x, .6, 1); A.vol = 1 - r(x, .97, 1);
    } else if (style === 'mash') {                   /* mashup: the old song's tune over the new song's beat */
      const s = r(x, .1, .14), end = r(x, .78, .92); B.vol = r(x, 0, .1); A.low = K * s; B.low = K * (1 - s); B.mid = -13 * (1 - end); B.high = -5 * (1 - end); A.high = -3 * s; A.vol = 1 - r(x, .8, 1); A.mid = -8 * end;
    } else if (style === 'layers') {                 /* both songs ride together, swapping bass twice */
      const s = r(x, .24, .27) - r(x, .49, .52) + r(x, .74, .77); A.low = K * s; B.low = K * (1 - s); B.vol = r(x, 0, .2); A.vol = 1 - r(x, .82, 1); A.mid = -5 * r(x, .4, .6); B.mid = -5 * (1 - r(x, .3, .5));
    } else B.vol = 0;
    return [A, B];
  }
};

class Deck {
  constructor(ctx, out, echoIn) {
    this.ctx = ctx; const g = () => ctx.createGain(), f = (type, freq, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; if (q) n.Q.value = q; return n; };
    this.pre = g(); this.lowN = f('lowshelf', 230); this.midN = f('peaking', 1000, .6); this.highN = f('highshelf', 3600);
    this.hp = f('highpass', 10, .8); this.lp = f('lowpass', 21000, .8); this.vol = g(); this.send = g(); this.send.gain.value = 0; this.vol.gain.value = 0;
    this.pre.connect(this.lowN).connect(this.midN).connect(this.highN).connect(this.hp).connect(this.lp).connect(this.vol).connect(out);
    this.lp.connect(this.send).connect(echoIn);
    this.user = { low: 0, mid: 0, high: 0, filt: 0 }; this.on = false; this.song = null; this.auto = mixMath.moves('blend', 0)[0];
  }
  load(song, buf) { this.stop(this.ctx.currentTime); this.song = song; this.buf = buf; this.data = buf.getChannelData(0); this.loop = null; this.mult = 1; this.user = { low: 0, mid: 0, high: 0, filt: 0 }; this.b0 = 0; this.M0 = 0; this.shift = 0; this.from = 0; this.dead = false; }
  clear() { this.stop(this.ctx.currentTime); this.song = this.buf = this.data = null; }
  posOf(b) { const g = this.song.beats, n = g.length - 1, s = 60 / this.song.bpm; if (b <= 0) return g[0] + b * s; if (b >= n) return g[n] + (b - n) * s; const i = Math.floor(b); return g[i] + (g[i + 1] - g[i]) * (b - i); }
  beatOf(p) { const g = this.song.beats, s = 60 / this.song.bpm; let a = 0, b = g.length - 1; if (p <= g[0]) return (p - g[0]) / s; if (p >= g[b]) return b + (p - g[b]) / s; while (b - a > 1) { const m = a + b >> 1; g[m] <= p ? a = m : b = m; } return a + (p - g[a]) / (g[b] - g[a]); }
  tb(M) { let b = this.b0 + (M - this.M0) / this.mult; const l = this.loop; if (l && b > l.a - .02) b = l.a + ((b + .02 - l.a) % l.len) - .02; return b; }
  start(t, M, beat, mult) { this.stop(t); this.from = beat; this.M0 = M; this.b0 = beat; this.mult = mult; this.on = true; this.hard = true; this.check = t; this.pre.gain.setValueAtTime(this.song.gain, t); }
  remap(M, beat) { this.b0 = beat; this.M0 = M; }
  jump(M, beats, t) { const b = this.tb(M) + beats; this.loop = null; this.remap(M, Math.max(0, b)); this.hard = true; this.check = t; }
  loopAt(M, a, len) { const b = this.tb(M); this.loop = null; this.remap(M, b); this.loop = { a, len }; this.check = Math.min(this.check, this.ctx.currentTime); }
  stutter(M, len, end) { const b = this.tb(M); if (this.loop) return; this.loop = { a: Math.floor(b / len + .02) * len, len, end }; this.check = Math.min(this.check, this.ctx.currentTime); }
  brake(t, len, back) { const s = this.cur; if (!s || !this.on) return; s.src.playbackRate.setValueAtTime(s.rr, t); s.src.playbackRate.linearRampToValueAtTime(.02, t + len); s.g.gain.setValueAtTime(1, t + len * .6); s.g.gain.linearRampToValueAtTime(0, t + len); s.dead = true; this.hard = true; this.check = back; }
  setLoop(M, len) { const b = this.tb(M); if (!len) { this.loop = null; this.remap(M, b); return; } this.remap(M, b); const d = this.song.down, a = Math.floor((b - d) / Math.min(4, len) + .001) * Math.min(4, len) + d; this.loop = { a, len }; this.check = Math.min(this.check, this.ctx.currentTime); }
  raw(t) { const s = this.cur; return s.rp + (t - s.rt) * s.rr; }
  stop(t) { this.on = false; this.release(t, .012); this.cur = null; }
  release(t, fade) { const s = this.cur; if (!s) return; if (s.dead) { try { s.src.stop(t + .01); } catch (e) { } return; } s.g.gain.setValueAtTime(1, t); s.g.gain.linearRampToValueAtTime(0, t + fade); try { s.src.stop(t + fade + .01); } catch (e) { } }
  play(t, pos, rr, fade) {
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = this.buf; src.playbackRate.value = rr; src.connect(g).connect(this.pre);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fade);
    let at = t, p = pos; if (p < 0) { at = t - p / rr; p = 0; }
    if (p < this.buf.duration) src.start(at, p); src.onended = () => { src.disconnect(); g.disconnect(); };
    this.cur = { src, g, rt: t, rp: pos, rr };
  }
  match(c, q) {                                   /* best-sounding landing spot within 9 ms of q */
    const d = this.data, sr = this.buf.sampleRate, n = 220, st = Math.max(1, Math.round(sr / 11000)), c0 = Math.round(c * sr), q0 = Math.round(q * sr), R = Math.round(.009 * sr);
    if (c0 < 0 || q0 - R < 0 || c0 + n * st >= d.length || q0 + R + n * st >= d.length) return q;
    const score = o => { let xy = 0, yy = 1e-9, xx = 1e-9; for (let i = 0; i < n; i++) { const u = d[c0 + i * st], v = d[q0 + o + i * st]; xy += u * v; yy += v * v; xx += u * u; } return xy / Math.sqrt(xx * yy) - .5 * (o / R) * (o / R); };
    let bo = 0, bs = -9; for (let o = -R; o <= R; o += 4) { const s = score(o); if (s > bs) { bs = s; bo = o; } }
    for (let o = bo - 3; o <= bo + 3; o++) { const s = score(o); if (s > bs) { bs = s; bo = o; } }
    return (q0 + bo) / sr;
  }
  process(t0, t1, clock, keylock) {
    let guard = 0;
    while (this.on && this.check < t1 && guard++ < 20) {
      const t = Math.max(this.check, t0), M = clock.beatAt(t), bpm = clock.bpm, tb = this.tb(M), beat = 60 / bpm * this.mult, l = this.loop;
      const pos = this.posOf(tb), r0 = (this.posOf(tb + .5) - this.posOf(tb - .5)) / beat;
      const key = Math.pow(2, this.shift / 12); let sub = 1; while (sub > .125 && Math.abs(r0 - key) * sub * beat > .016) sub /= 2;
      let tick = (Math.floor(tb / sub + 1e-6) + 1) * sub; if ((tick - tb) * beat < .045) tick += sub; if (l) tick = Math.min(tick, l.a + l.len);
      const d = Math.max(.01, (tick - tb) * beat), goal = this.posOf(tick); let r = mixMath.clamp((goal - pos) / d, .25, 4);
      const c = this.cur ? this.raw(t) : 0;
      if (!this.cur || this.hard) {
        const lock = (keylock || this.shift) && Math.abs(r - key) > .004; if (this.cur) this.release(t, .008);
        this.play(t, pos, lock ? key : r, this.cur ? .008 : .002); this.hard = false;
      } else {
        const lock = (keylock || this.shift) && Math.abs(r - key) > .004, rr = lock ? key : mixMath.clamp((goal - c) / d, r * .97, r * 1.03), q = goal - rr * d;
        if (Math.abs(c - q) < (lock ? .0015 : .012)) { if (Math.abs(rr - this.cur.rr) > 1e-6) { this.cur.src.playbackRate.setValueAtTime(rr, t); this.cur.rt = t; this.cur.rp = c; this.cur.rr = rr; } }
        else { const to = this.match(c, q); if (Math.abs(to - c) > .0004) { this.release(t, .011); this.play(t, to, rr, .011); } }
      }
      this.check = t + d + .4 * sub * beat;
      if (l) { const w = t + (l.a + l.len - tb) * beat; if (w > t + .005 && w < this.check) { this.check = w; this.hard = true; } }
      if (this.cur && this.raw(t) > this.buf.duration) { this.stop(t); }
    }
  }
  apply(a, t) {
    this.auto = a; const u = this.user, k = .012, s = (p, v) => p.setTargetAtTime(v, t, k), f = mixMath.clamp(a.filt + u.filt, -1, 1);
    s(this.vol.gain, a.vol); s(this.lowN.gain, Math.max(-44, a.low + u.low)); s(this.midN.gain, Math.max(-40, a.mid + u.mid)); s(this.highN.gain, Math.max(-40, a.high + u.high));
    s(this.hp.frequency, f > .01 ? 20 * Math.pow(250, f) : 10); s(this.lp.frequency, f < -.01 ? 20000 * Math.pow(.01, -f) : 21000); s(this.send.gain, a.echo);
  }
}

class Engine {
  constructor(ctx) {
    this.ctx = ctx; const g = () => ctx.createGain();
    this.master = g(); this.lim = ctx.createDynamicsCompressor(); this.lim.threshold.value = -4; this.lim.ratio.value = 20; this.lim.knee.value = 3; this.lim.attack.value = .002; this.lim.release.value = .12;
    this.master.gain.value = .85; this.master.connect(this.lim).connect(ctx.destination);
    this.delay = ctx.createDelay(2); this.fb = g(); this.fb.gain.value = .55; this.delay.delayTime.value = .35; this.delay.connect(this.fb).connect(this.delay); this.delay.connect(this.master);
    this.bus = g(); this.sweep = ctx.createBiquadFilter(); this.sweep.type = 'highpass'; this.sweep.frequency.value = 10; this.bus.connect(this.sweep).connect(this.master);
    this.echo = g(); this.echo.gain.value = 0; this.sweep.connect(this.echo).connect(this.delay);
    this.wash = g(); this.wash.gain.value = 0; this.room = ctx.createConvolver(); { const n = Math.round(ctx.sampleRate * 2.6), b = ctx.createBuffer(2, n, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 6); } this.room.buffer = b; } this.sweep.connect(this.wash).connect(this.room).connect(this.master);
    this.mode = 'smart'; this.matchKeys = true; this.mash = true; this.recent = [];
    this.decks = [new Deck(ctx, this.bus, this.delay), new Deck(ctx, this.bus, this.delay)];
    this.live = 0; this.segs = [{ t: 0, b: 0, bpm: 120 }]; this.H = 0; this.bpm = 120; this.pct = 1; this.hold = 0; this.keylock = true; this.auto = true;
    this.style = 'auto'; this.len = 0; this.trans = null; this.startAt = null; this.playing = false; this.on = {};
  }
  get cur() { return this.decks[this.live]; } get nxt() { return this.decks[1 - this.live]; }
  seg(t) { let i = this.segs.length - 1; while (i > 0 && this.segs[i].t > t) i--; return this.segs[i]; }
  beatAt(t) { const s = this.seg(t); return s.b + (t - s.t) * s.bpm / 60; }
  timeAt(b) { const s = this.segs[this.segs.length - 1]; return s.t + (b - s.b) * 60 / s.bpm; }
  setBpm(v) { if (Math.abs(v - this.bpm) < 1e-5) return; const b = this.beatAt(this.H); this.bpm = v; this.segs.push({ t: this.H, b, bpm: v }); if (this.segs.length > 4000) this.segs.splice(0, 2000); this.delay.delayTime.setTargetAtTime(Math.min(1.9, 45 / v), this.H, .05); }
  natural(d) { return d.song.bpm * d.mult; }
  /* a song as it sounds now, after any key change */
  heard(d) { const s = d.song; if (!s || !d.shift) return s; if (d._h && d._h.of === s && d._h.sh === d.shift) return d._h.v; const v = Object.create(s, { cam: { value: ((s.cam - 1 + 7 * d.shift) % 12 + 12) % 12 + 1 } }); d._h = { of: s, sh: d.shift, v }; return v; }
  /* how the next change will be done: the brain weighs every sensible exit, entrance and technique */
  plan() {
    const a = this.cur, b = this.nxt; if (!a.song || !b.song) return null; const M = this.beatAt(this.H), now = a.on ? a.tb(M) : a.song.cueIn ?? a.song.first, fixed = this.startAt != null && a.on ? Math.round(now + (this.startAt - M) / a.mult) : null;
    const sig = [this.style, this.len, this.mode, this.mash, this.matchKeys, this.hold, this.pct.toFixed(3), a.song.cueOut, b.song.cueIn, a.shift, a.from, a.mult, fixed, a.song.down, b.song.down, a.song.bpm, b.song.bpm, a.on].join(), P = this._p;
    if (P && P.a === a.song && P.b === b.song && P.sig === sig && (fixed != null || !a.on || P.plan.out > now - .6)) return P.plan;
    const plan = Brain.plan(this.heard(a), b.song, { bpm: this.target(a), raw: this.natural(a), hold: this.hold, now, from: a.from || 0, fixed, style: this.style, len: this.len, mode: this.mode, mash: this.mash, keys: this.matchKeys, multA: a.mult, recent: this.recent });
    this._p = { a: a.song, b: b.song, sig, plan }; return plan;
  }
  M(deck, beat) { return deck.M0 + (beat - deck.b0) * deck.mult; }
  begin(M) {                                       /* play the first song */
    const d = this.cur; if (!d.song) return; this.H = Math.max(this.H, this.ctx.currentTime + .06); d.mult = 1; this.pctOrHold(d); const b = this.beatAt(this.H);
    d.start(this.H, b, d.song.cueIn != null ? d.song.cueIn : d.song.first, 1); d.apply(mixMath.moves('blend', 0)[0], this.H); this.playing = true;
  }
  target(d) { return this.hold || this.natural(d) * this.pct; }
  pctOrHold(d) { this.setBpm(this.target(d)); }
  setTempo(v) { v = mixMath.clamp(v, 50, 210); if (this.hold) this.hold = v; else if (this.cur.song) this.pct = v / this.natural(this.cur); }
  mixNow() { if (!this.nxt.song || this.trans || !this.playing) return false; const d = this.cur, S = d.song, b = d.tb(this.beatAt(this.H)), g = 8; let n = S.phrase % g + Math.ceil((b + 1 - S.phrase % g) / g) * g; this.startAt = this.beatAt(this.H) + (n - b) * d.mult; return true; }
  /* hand on the blend slider: x is 0 (current song) to 1 (next song) */
  grab(x) {
    if (!this.nxt.song || !this.playing) return; const T = this.trans;
    if (!T) { if (x > .02) { this.want = x; if (this.startAt == null) { const d = this.cur, b = d.tb(this.beatAt(this.H)), n = d.song.down + Math.ceil((b + .3 - d.song.down) / 4) * 4; this.startAt = this.beatAt(this.H) + (n - b) * d.mult; this.byHand = true; } } return; }
    if (T.swap) return; T.manual = true; T.x = x;
  }
  letGo() { const T = this.trans; if (T && T.manual) { T.manual = false; T.M0 = this.beatAt(this.H) - T.x * T.len; } }
  cancel() { this.startAt = null; this.byHand = false; const T = this.trans; if (!T) return; this.nxt.stop(this.H); this.cur.apply(mixMath.moves('blend', 0)[0], this.H); this.trans = null; }
  nextEvent() {                                    /* master beat at which a change begins */
    if (this.trans) return this.trans.swap ? this.trans.M0 + this.trans.len : null; if (!this.nxt.song || !this.cur.on) return null;
    if (this.startAt != null) return this.startAt; if (!this.auto || this.cur.loop) return null;
    const p = this.plan(), m = this.M(this.cur, p.out), now = this.beatAt(this.H); if (m >= now) return m;
    if (this.cur.song.last - this.cur.tb(now) > 2) this.mixNow(); else this.startAt = now + .01; return this.startAt;
  }
  fire() {
    const M = this.beatAt(this.H), T = this.trans;
    if (T) { this.finish(true); return; }
    const p = { ...this.plan() }; if (this.byHand && (p.swap || p.style === 'loop')) Object.assign(p, { style: 'bass', swap: false, len: 16, into: this.nxt.song.cueIn ?? this.nxt.song.first });
    this.nxt.shift = p.shift || 0; this.recent = [p.style, ...this.recent].slice(0, 3); this.trans = { ...p, M0: M, x: 0, from: this.bpm, base: this.bpm / this.pct, manual: !!this.byHand }; if (this.byHand) this.trans.x = this.want || .02;
    this.startAt = null; this.byHand = false; if (!p.swap) { this.nxt.vol.gain.setValueAtTime(0, this.H); this.nxt.start(this.H, M, p.into, p.mult); if (p.style === 'loop') this.cur.loopAt(M, Math.round(this.cur.tb(M)), 8); } this.emit('mix', this.trans);
  }
  finish(swap) {
    const T = this.trans, old = this.cur, d = this.nxt, M = this.beatAt(this.H);
    if (swap) { d.mult = 1; d.shift = 0; if (this.hold) d.mult = mixMath.mult(d.song.bpm, this.hold); this.pctOrHold(d); d.vol.gain.setValueAtTime(1, this.H); d.start(this.H, M, T.into, d.mult); this.delay.delayTime.setValueAtTime(Math.min(1.9, 45 / T.from), this.H); old.send.gain.setValueAtTime(0, this.H + .03); }
    else if (d.mult !== 1) { const b = d.tb(M), k = d.mult; d.remap(M, b); d.mult = 1; if (this.hold) this.hold /= k; this.setBpm(this.bpm / k); }
    old.stop(this.H); this.trans = null; this.live = 1 - this.live; d.apply(mixMath.moves('blend', 0)[0], this.H); this.emit('done', old.song); old.clear();
  }
  /* one-tap effects, all landing on the beat */
  fx(name) {
    const t = Math.max(this.H, this.ctx.currentTime + .02), M = this.beatAt(t), b = 60 / this.bpm, d = this.cur; if (!this.playing) return;
    const bar = d.song.down * d.mult + d.M0 - d.b0 * d.mult, next = n => { let m = bar + Math.ceil((M - bar + .2) / n) * n; return m; }, at = m => t + (m - M) * b, live = this.decks.filter(k => k.on);
    const tap = (g, v, n) => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(v, t, .02); g.gain.setTargetAtTime(0, t + n * b, .05); };
    if (name === 'echo') tap(this.echo, .7, 4); else if (name === 'wash') tap(this.wash, .35, 4);
    else if (name === 'stutter') { const e = next(4) - M < 1.5 ? next(4) + 4 : next(4); for (const k of live) k.stutter(M, .5, Math.min(e, M + 4)); }
    else if (name === 'brake') { let back = next(4); if (back - M < 2) back += 4; for (const k of live) k.brake(t, Math.min(1.4 * b * 2, (back - M) * b * .8), at(back)); }
    else if (name === 'build') { let e = next(4); if (e - M < 6) e += 4; const te = at(e), f = this.sweep.frequency; f.cancelScheduledValues(t); f.setValueAtTime(20, t); f.exponentialRampToValueAtTime(900, te - .02); f.setValueAtTime(10, te); this.hit('riser', t, te - t); this.hit('boom', te); }
    else this.hit(name, this.ctx.currentTime);
  }
  hit(name, t, len) {
    const sr = 44100, L = len || { horn: 1.3, clap: .35, boom: 1.6, zip: .5 }[name] || 1, n = Math.round(L * sr), b = this.ctx.createBuffer(1, n, sr), x = b.getChannelData(0), P = Math.PI * 2; let ph = [0, 0, 0, 0], lp = 0;
    for (let i = 0; i < n; i++) {
      const u = i / sr, z = Math.random() * 2 - 1; let v = 0;
      if (name === 'horn') { const g = (u < .16 ? 1 : u < .22 ? 0 : u < .38 ? 1 : u < .44 ? 0 : Math.exp(-(u - .44) * 3)); [466, 554, 466.8, 699].forEach((f, k) => { ph[k] = (ph[k] + f * (1 + .012 * Math.sin(P * 6 * u)) / sr) % 1; v += 2 * ph[k] - 1; }); v *= g * .16; }
      else if (name === 'clap') { const e = [0, .011, .023].reduce((s, o) => s + (u >= o ? Math.exp(-(u - o) * (o > .02 ? 16 : 180)) : 0), 0); lp += (z - lp) * .35; v = (z - lp) * e * .4; }
      else if (name === 'boom') { ph[0] += (38 + 90 * Math.exp(-u * 9)) / sr; lp += (z - lp) * .1; v = Math.sin(P * ph[0]) * Math.exp(-u * 2.4) * .7 + lp * Math.exp(-u * 3) * .4; }
      else if (name === 'zip') { const w = Math.abs(Math.sin(P * 3 * u)); ph[0] += (200 + 1500 * w) / sr; lp += (z - lp) * .4; v = (Math.sin(P * ph[0]) * .5 + lp * .5) * w * Math.exp(-u * 3) * .5; }
      else if (name === 'riser') { const k = i / n; lp += (z - lp) * (.05 + .8 * k * k); ph[0] += (180 * Math.pow(6, k)) / sr; v = (z - lp * .6) * .16 * k * k + Math.sin(P * ph[0]) * .1 * k; }
      x[i] = v;
    }
    const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.master); s.start(Math.max(t, this.ctx.currentTime));
  }
  emit(n, v) { if (this.on[n]) { const f = this.on[n]; if (this.sync) f(v); else setTimeout(() => f(v)); } }
  /* write the next slice of music, up to time `until` */
  pump(until) {
    let guard = 0; if (this.playing && this.H < this.ctx.currentTime) { const b = this.beatAt(this.ctx.currentTime + .03); this.H = this.ctx.currentTime + .03; this.segs.push({ t: this.H, b, bpm: this.bpm }); }
    while (this.playing && this.H < until && guard++ < 20000) {
      const T = this.trans, now = this.beatAt(this.H);
      if (T && !T.swap && !T.manual) T.x = mixMath.clamp((now - T.M0) / T.len, 0, 1); else if (T && T.swap) T.x = (now - T.M0) / T.len;
      if (T && !T.swap && T.x >= .9995) { this.finish(false); continue; }
      if (T && T.manual && T.x <= .001) { this.cancel(); continue; }
      let want = this.cur.song ? this.target(this.cur) : this.bpm;
      if (T && !T.swap && !this.hold) { const e = mixMath.ramp(T.x, .05, 1); want = Math.exp(Math.log(T.base) * (1 - e) + Math.log(this.natural(this.nxt)) * e) * this.pct; }
      if (!T && !this.hold && this.cur.song && this.nxt.song) {      /* ease towards the next song's speed before it arrives, so they meet halfway */
        const p = this.plan(), at = this.startAt ?? (this.auto && !this.cur.loop ? this.M(this.cur, p.out) : null);
        if (at != null && !p.swap && Math.abs(p.stretch) > .02) { const k = mixMath.ramp((now - at + 32) / 32, 0, 1); want *= Math.pow(1 + p.stretch, k / 2); }
      }
      if (T && T.style === 'loop' && !T.manual) { const L = T.x >= .75 ? 2 : T.x >= .5 ? 4 : 8, l = this.cur.loop; if (l && l.len !== L) this.cur.loopAt(now, l.a, L); }
      for (const d of this.decks) if (d.loop && d.loop.end != null && now >= d.loop.end - 1e-6) { d.loop = null; d.hard = true; d.check = this.H; }
      const gap = want - this.bpm; this.setBpm(Math.abs(gap) < .01 ? want : this.bpm + gap * .16);
      let dt = .025; const ev = this.nextEvent(); let hit = false; for (const d of this.decks) if (d.loop && d.loop.end != null) dt = Math.min(dt, Math.max(.001, this.timeAt(d.loop.end) - this.H));
      if (ev != null) { const te = this.timeAt(ev); if (te <= this.H + dt) { dt = Math.max(0, te - this.H); hit = true; } }
      const t1 = this.H + dt, clock = { beatAt: t => this.beatAt(t), bpm: this.bpm };
      if (T) { const [a, b] = mixMath.moves(T.style, T.x); this.cur.apply(a, this.H); if (!T.swap) this.nxt.apply(b, this.H); } else if (this.cur.on) this.cur.apply(mixMath.moves('blend', 0)[0], this.H);
      for (const d of this.decks) d.process(this.H, t1, clock, this.keylock);
      this.H = t1; if (hit) this.fire();
      if (!this.cur.on && !this.trans) { if (this.nxt.song && this.auto) { this.trans = { ...this.plan(), swap: true, M0: 0, len: 0, x: 1, from: this.bpm }; this.finish(true); } else { this.playing = false; this.emit('end'); } }
    }
  }
}
if (typeof module !== 'undefined') module.exports = { mixMath, Deck, Engine };
