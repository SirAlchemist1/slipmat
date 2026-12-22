{
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), COL = ['#ff6d4f', '#93d9ff'];
const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' }), E = new Engine(ctx);
const songs = new Map(); let queue = [], played = [], paused = false, note = '', noteT = 0, chosen = null, loading = 0, holding = false;
const say = (t, ms = 6000) => { note = t; noteT = performance.now() + ms; };
const mem = { get: k => { try { return JSON.parse(localStorage.getItem('slip-' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('slip-' + k, JSON.stringify(v)); } catch (e) { } } };

/* ---------- saved songs ---------- */
const dbp = new Promise(r => { try { const q = indexedDB.open('slipmat', 1); q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'id' }); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch (e) { r(null); } });
const store = async (mode, fn) => { const db = await dbp; if (!db) return null; return new Promise(r => { try { const t = db.transaction('songs', mode), q = fn(t.objectStore('songs')); t.oncomplete = () => r(q.result === undefined ? true : q.result); t.onerror = t.onabort = () => r(null); } catch (e) { r(null); } }); };
const save = s => s.demo ? null : store('readwrite', o => o.put({ id: s.id, title: s.title, artist: s.artist, blob: s.blob, off: s.off, a: { ...s.a, ref: undefined, bars: undefined } }));

/* ---------- listening to songs ---------- */
let worker = null, jobs = new Map(), jid = 0;
try { worker = new Worker(URL.createObjectURL(new Blob([analyse + ';' + synthDemo + ';onmessage=e=>{const[i,x,s]=e.data;try{postMessage([i,x.title?synthDemo(x,s):analyse(x,s)])}catch(r){postMessage([i,null])}}'], { type: 'text/javascript' }))); worker.onmessage = e => { jobs.get(e.data[0])?.(e.data[1]); jobs.delete(e.data[0]); }; worker.onerror = () => { const j = [...jobs.values()]; worker = null; jobs.clear(); j.forEach(f => f(0)); }; } catch (e) { worker = null; }
const job = async (x, sr, plain) => { if (worker) { const r = await new Promise(r => { const i = ++jid; jobs.set(i, r); worker.postMessage([i, x, sr]); }); if (r !== 0) return r; } return plain(x, sr); }, demoAudio = d => makeDemo(d, d => job(d, 44100, synthDemo));
async function listen(buf) {
  const sr = 22050, o = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * sr)), sr), n = o.createBufferSource(); n.buffer = buf; n.connect(o.destination); n.start(); const x = (await o.startRendering()).getChannelData(0);
  return job(x, sr, analyse);
}
function bars(a) {                                /* eight little columns per beat, for drawing */
  const n = (a.beats.length - 1) * 8, o = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { const b = i >> 3, f = (i & 7) / 8, w = a.beats[b + 1] - a.beats[b], p = Math.max(0, Math.floor((a.beats[b] + f * w) * a.wfps)), q = Math.max(p + 1, Math.floor((a.beats[b] + (f + .125) * w) * a.wfps)); for (let k = 0; k < 3; k++) { let m = 0; for (let j = p; j < q; j++) m = Math.max(m, a.wave[j * 3 + k] || 0); o[i * 3 + k] = m; } }
  return o;
}
const add = s => { s.a.ref = s; s.a.bars = bars(s.a); songs.set(s.id, s); };
const bufs = new Map();
async function audio(s) {
  if (bufs.has(s.id)) { const b = bufs.get(s.id); bufs.delete(s.id); bufs.set(s.id, b); return b; }
  const b = s.demo ? await demoAudio(s.demo) : await ctx.decodeAudioData(await s.blob.arrayBuffer());
  bufs.set(s.id, b); const inUse = E.decks.map(d => d.song && d.song.ref.id); for (const k of bufs.keys()) { if (bufs.size <= 3) break; if (!inUse.includes(k)) bufs.delete(k); } return b;
}
async function tags(f) {
  let title = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.-]+(?=\D)/, ''), artist = ''; const m = title.match(/^(.+?)\s+[-–]\s+(.+)$/); if (m) { artist = m[1]; title = m[2]; }
  try {
    const u = new Uint8Array(await f.slice(0, 200000).arrayBuffer());
    if (u[0] === 73 && u[1] === 68 && u[2] === 51 && u[3] >= 3) for (let i = 10; i < u.length - 10 && u[i];) {
      const id = String.fromCharCode(...u.slice(i, i + 4)), n = u[3] === 4 ? u[i + 4] << 21 | u[i + 5] << 14 | u[i + 6] << 7 | u[i + 7] : (u[i + 4] << 24 | u[i + 5] << 16 | u[i + 6] << 8 | u[i + 7]); if (n <= 0) break;
      if (id === 'TIT2' || id === 'TPE1') { const e = u[i + 10], v = new TextDecoder(e === 1 ? 'utf-16' : e === 2 ? 'utf-16be' : e === 3 ? 'utf-8' : 'windows-1252').decode(u.slice(i + 11, i + 10 + n)).replace(/\0[^]*$/, '').trim(); if (v) id === 'TIT2' ? title = v : artist = v; }
      i += 10 + n;
    }
  } catch (e) { }
  return { title, artist };
}
const length = f => new Promise(r => { const a = new Audio(), u = URL.createObjectURL(f), d = v => { URL.revokeObjectURL(u); r(v); }; a.preload = 'metadata'; a.onloadedmetadata = () => d(a.duration); a.onerror = () => d(0); setTimeout(() => d(0), 5000); a.src = u; });
let busy = Promise.resolve();
const addFiles = list => { const all = [...list]; return busy = busy.then(async () => {
  const fs = all.filter(f => /^audio|^video\/mp4/.test(f.type) || /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(f.name)), bad = []; let n = 0, unsaved = false;
  if (!fs.length) { say('Those aren’t audio files. Add MP3, M4A, WAV or FLAC.'); return; }
  for (const f of fs) {
    say(`Listening to song ${++n} of ${fs.length}: ${f.name}`, 6e4); const id = f.name + '|' + f.size; if (songs.has(id)) continue;
    try {
      const L = await length(f); if (L > 1200) { bad.push(f.name + ' (over 20 minutes)'); continue; }
      const buf = await ctx.decodeAudioData(await f.arrayBuffer()); if (buf.duration < 20) { bad.push(f.name + ' (under 20 seconds)'); continue; }
      const a = await listen(buf); if (!a) throw 0; const s = { id, ...await tags(f), blob: f, a }; add(s); for (const d of songs.values()) if (d.demo && !d.off) { d.off = true; mem.set('off', [...songs.values()].filter(q => q.demo).map(q => q.id)); } if (!await save(s)) unsaved = true; queue = queue.filter(q => !songs.get(q)?.off); if (E.playing) queue.push(id); if (!E.trans && E.startAt == null && E.nxt.song?.ref.off) { chosen = null; await prepare(true); } lists();
    } catch (e) { bad.push(f.name); }
  }
  say(bad.length ? 'Couldn’t read ' + bad.join(', ') + '. It may be copy-protected or in a format this browser can’t open.' : unsaved ? 'Songs added. This browser won’t save them, so you’ll need to add them again next time.' : n === 1 ? 'Song added.' : 'Songs added.', bad.length ? 14000 : 5000); if (E.playing && !E.trans && E.startAt == null) { const keep = note, t = noteT; planSet(); note = keep; noteT = t; } lists();
}); };

/* ---------- choosing what comes next ---------- */
const nightAt = p => { const n = SKILL.nights[$('night').value] || SKILL.nights.keep; return n.at ? n.at(p) : null; }, lift = () => ({ build: 1, down: -1, night: .4 })[$('night').value] || 0;
function cost(a, b, dir, master) {
  const s = Math.abs(mixMath.stretch(b.bpm, master || a.bpm)), k = mixMath.keyDist(a, b), up = a.mode === b.mode && (b.cam - a.cam + 12) % 12 === 2;
  return s * 7 + (s > SKILL.tempo.max ? .5 : 0) + (s > SKILL.tempo.meet ? .8 : 0) + (k === 0 ? 0 : k === 1 ? .08 : up ? .3 : k === 2 ? .45 : .8) + (b.energy ? Math.abs(b.energy - a.energy - dir * 1.5) * .12 : 0);
}
const raw = () => (E.trans ? E.nxt : E.cur).song, from = () => { const d = E.trans ? E.nxt : E.cur; return d.song && E.heard(d); }, tempoNow = () => E.hold || (raw() ? raw().bpm * E.pct : 120), pool = () => [...songs.values()].filter(s => !s.off);
const ranked = () => { const c = from(); if (!c) return []; return pool().filter(s => s.a !== raw() && s.a !== E.cur.song).map(s => [cost(c, s.a, lift(), tempoNow()) + (played.includes(s.id) ? 4 : 0), s]).sort((p, q) => p[0] - q[0]); };
const fit = c => c < .45 ? 'Great fit' : c < 1 ? 'Good fit' : c < 1.8 ? 'Bold move' : 'Hard to mix';
async function put(deck, s) { const t = ++loading; try { const b = await audio(s); if (t !== loading) return false; deck.load(s.a, b); return true; } catch (e) { say('Couldn’t open ' + s.title + '.'); return false; } }
async function prepare(force) {
  if (E.trans || (E.nxt.song && !force)) return; let s = null; while (queue.length && !s) { s = songs.get(queue.shift()); if (s && (s.off || s.a === E.cur.song)) s = null; } chosen = s ? s.id : null; if (!s) s = ranked()[0]?.[1]; if (s) await put(E.nxt, s); else if (E.nxt.song && !E.trans && force) E.nxt.clear(); keepQ(); lists();
}
async function playNext(id) {
  const s = songs.get(id); if (!s) return; if (E.trans) { queue.unshift(id); keepQ(); lists(); say(s.title + ' plays after this one.'); return; }
  if (s.off) { s.off = false; save(s); }
  if (!E.playing) { touched = true; await put(E.cur, s); played = []; if (E.nxt.song === s.a) E.nxt.clear(); if (!E.nxt.song || !chosen) await prepare(true); lists(); return; }
  if (s.a === E.cur.song) return; if (chosen && E.nxt.song && E.nxt.song.ref.id !== id) queue.unshift(E.nxt.song.ref.id); queue = queue.filter(q => q !== id); E.cancel(); chosen = id; await put(E.nxt, s); keepQ(); lists();
}
/* order the picked songs: neighbours should match in speed and key, and the energy should follow the shape of the night */
function planSet(o = {}) {
  let list = pool().filter(s => s.a !== raw() && s.a !== E.cur.song || o.fresh), c = o.fresh ? null : from(); if (!list.length) return; const byE = [...pool()].sort((x, y) => x.a.energy - y.a.energy || x.a.bpm - y.a.bpm), rank = new Map(byE.map((s, i) => [s.a, byE.length > 1 ? i / (byE.length - 1) : .5])), noise = new Map();
  const jit = (x, y) => { if (!o.shuffle) return 0; const k = x.ref.id + y.ref.id; if (!noise.has(k)) noise.set(k, Math.random() * .55); return noise.get(k); }, C = (x, y) => cost(x, y, 0) + jit(x, y), lack = (x, i, n) => { const t = nightAt(n > 1 ? i / (n - 1) : 0); return t == null ? 0 : Math.abs((rank.get(x) ?? .5) - t) * 1.6; };
  if (o.fresh) { const n = list.length; let k = 0; const op = s => lack(s.a, 0, n) + (nightAt(0) == null ? Math.abs((rank.get(s.a) ?? .5) - .3) : 0) + (o.shuffle ? Math.random() * .5 : 0) + (s.demo ? .3 : 0); list.forEach((s, i) => { if (op(s) < op(list[k])) k = i; }); c = list.splice(k, 1)[0].a; }
  let path = [c]; const n = list.length + 1, left = list.map(s => s.a); while (left.length) { const x = path[path.length - 1]; let k = 0, bv = 1e9; left.forEach((y, j) => { const v = C(x, y) + lack(y, path.length, n); if (v < bv) { bv = v; k = j; } }); path.push(left.splice(k, 1)[0]); }
  const total = p => { let s = 0; for (let i = 1; i < p.length; i++) s += C(p[i - 1], p[i]) + lack(p[i], i, n); return s; }; let now = total(path);
  for (let round = 0, better = true, t0 = performance.now(); better && round < 20 && performance.now() - t0 < 400; round++) { better = false; for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) for (const p of [path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1)), [...path.slice(0, i), ...path.slice(i + 1, j + 1), path[i], ...path.slice(j + 1)]]) { const v = total(p); if (v < now - 1e-6) { path = p; now = v; better = true; } } }
  queue = path.slice(1).map(x => x.ref.id); played = []; keepQ(); if (o.fresh) return path[0].ref; if (!E.trans && E.startAt == null) prepare(true); lists(); say(o.shuffle ? 'New order. Every song still leads into one that fits.' : 'Planned. Every song leads into one that fits.');
}
async function start(shuffle) { const s = planSet({ fresh: true, shuffle }); if (!s) return false; say('Setting up your mix.'); await put(E.cur, s); if (E.nxt.song) E.nxt.clear(); chosen = null; await prepare(true); return true; }
const keepQ = () => mem.set('queue', queue);
E.on.done = old => { played.push(old.ref.id); if (played.length > Math.max(1, songs.size * .7)) played.shift(); E.nxt.clear(); chosen = null; if (!queue.length && pool().every(s => played.includes(s.id) || s.a === E.cur.song)) { played = [old.ref.id]; } prepare(); panels(); };
E.on.mix = () => lists();
E.on.end = () => { say('That was the last song.'); lists(); };

/* ---------- lists ---------- */
const meta = s => `${s.a.bpm.toFixed(s.a.bpm % 1 > .05 && s.a.bpm % 1 < .95 ? 1 : 0)} BPM, ${s.a.cam}${s.a.mode}, energy ${s.a.energy}`;
const row = (s, sub, btns, cls = '') => `<div class="song ${cls}"><div><b>${esc(s.title)}</b><small>${sub}</small></div><div class="row">${btns}</div></div>`;
const kin = (c, bpm) => { const m = mixMath.mult(c.bpm, bpm); return `${c.bpm || '?'} BPM${c.cam ? ', ' + c.cam + c.mode : ''}`; }, link = c => 'https://www.beatport.com/search?q=' + encodeURIComponent(c.title + ' ' + c.artist.split(',')[0]), camp = c => 'https://bandcamp.com/search?q=' + encodeURIComponent(c.title + ' ' + c.artist.split(',')[0]);
let found = null;
function lists() {
  const r = ranked(), nx = E.nxt.song && E.nxt.song.ref, live = E.playing, n = pool().length;
  const q = $('q').value.toLowerCase(), so = $('sort').value; let all = so === 'fit' ? [E.cur.song?.ref, ...r.map(x => x[1])].filter(Boolean) : [...songs.values()].sort((a, b) => so === 'title' ? a.title.localeCompare(b.title) : a.a[so] - b.a[so]);
  for (const s of songs.values()) if (!all.includes(s)) all.push(s); all = all.filter(s => (s.title + ' ' + s.artist).toLowerCase().includes(q)); const score = new Map(r.map(([c, s]) => [s, played.includes(s.id) ? '' : fit(c) + ', ']));
  $('picked').textContent = `${n} of ${songs.size} songs picked. Untick any you don’t want in the mix.`;
  $('lib').innerHTML = all.map(s => `<div class="song ${s.off ? 'off' : ''}"><label class="pick"><input type="checkbox" data-pick="${esc(s.id)}" ${s.off ? '' : 'checked'}><span><b>${esc(s.title)}</b><small>${s.demo ? 'Demo, ' : s.artist ? esc(s.artist) + ', ' : ''}${live && so === 'fit' && score.get(s) ? score.get(s).toLowerCase() : ''}${meta(s)}</small></span></label><div class="row">${s.a === E.cur.song ? '<small>On now</small>' : s === nx ? '<small>Up next</small>' : `<button data-next="${esc(s.id)}">${live ? 'Play next' : 'Start here'}</button>`}${s.demo || s.a === E.cur.song ? '' : `<button data-del="${esc(s.id)}" aria-label="Remove ${esc(s.title)}">×</button>`}</div></div>`).join('') || '<p class="empty">No songs match.</p>';
  $('queue').innerHTML = (nx ? row(nx, 'Up next. ' + meta(nx), '', 'on') : '') + queue.map((id, i) => { const s = songs.get(id); return s && !s.off ? row(s, meta(s), `<button data-up="${i}" aria-label="Move ${esc(s.title)} up" ${i ? '' : 'disabled'}>↑</button><button data-rm="${i}" aria-label="Remove ${esc(s.title)} from the list">×</button>`) : ''; }).join('') + (queue.length ? '' : '<p class="empty">After that, Slipmat keeps picking the best match.</p>');
  const c = from(), have = new Set([...songs.values()].map(s => s.title.toLowerCase().replace(/[^a-z0-9]/g, ''))), fresh = (found || SKILL.crate).filter(x => !have.has(x.title.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const pts = x => !c || !x.bpm ? 5 - x.djs / 200 : cost(c, { ...x, energy: 0, cam: x.cam || c.cam, mode: x.cam ? x.mode : c.mode }, 0) + (x.cam ? 0 : .3), top = found ? fresh : [...fresh].filter(x => x.bpm).sort((x, y) => pts(x) - pts(y)).slice(0, 5).concat(fresh.filter(x => x.djs).slice(0, 3));
  $('gethow').textContent = found ? 'Picked for your request. Check the BPM and key once you add the file.' : c ? `Songs DJs play. The first few suit ${c.ref.title}.` : 'Songs DJs play.';
  $('get').innerHTML = top.map(x => `<div class="song"><div><b>${esc(x.title)}</b><small>${esc(x.artist)}${x.why ? ': ' + esc(x.why) : ''}</small><small>${x.djs ? `Played by ${x.djs} DJs in one month` : x.bpm ? `<span class="fit">${c ? fit(pts(x)) : 'Popular'}</span>: ${esc(kin(x))}` : ''}</small></div><div class="row"><a href="${link(x)}" target="_blank" rel="noopener">Beatport</a> <a href="${camp(x)}" target="_blank" rel="noopener">Bandcamp</a></div></div>`).join('') || '<p class="empty">You have them all.</p>';
  $('nodemo').hidden = ![...songs.values()].some(s => s.demo) || ![...songs.values()].some(s => !s.demo);
}
document.addEventListener('change', e => { const id = e.target.dataset.pick; if (!id) return; const s = songs.get(id); s.off = !e.target.checked; if (s.demo) mem.set('off', [...songs.values()].filter(x => x.demo && x.off).map(x => x.id)); save(s); if (s.off) { queue = queue.filter(q => q !== id); if (E.nxt.song === s.a && !E.trans) { E.cancel(); chosen = null; prepare(true); } } else if (E.playing) queue.push(id); keepQ(); lists(); });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.next) playNext(d.next); else if (d.fx) { if (!E.playing) say('Press DJ my songs first, then tap these while it plays.'); else E.fx(d.fx); } else if (d.mode) setMode(d.mode); else if (d.up) { const i = +d.up;[queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; keepQ(); lists(); } else if (d.rm) { queue.splice(+d.rm, 1); keepQ(); lists(); }
  else if (d.del) { const s = songs.get(d.del); if (E.nxt.song === s.a) { if (E.trans) return; E.cancel(); E.nxt.clear(); chosen = null; } songs.delete(d.del); bufs.delete(d.del); queue = queue.filter(q => q !== d.del); store('readwrite', o => o.delete(d.del)); prepare(); keepQ(); lists(); say('Removed ' + s.title + '. Your original file is untouched.'); }
  else if (d.do) hand(+d.k, d.do, +d.v || 0);
});

/* ---------- transport ---------- */
let touched = false;
async function toggle() {
  if (toggle.busy) return; if (!E.playing) { toggle.busy = true; ctx.resume(); try { if (!touched || !E.cur.song || E.cur.song.ref.off) { if (!await start()) { say(songs.size ? 'Tick at least one song first.' : 'Add some songs first.'); return; } } } finally { toggle.busy = false; } noteT = 0; touched = false; await ctx.resume(); paused = false; E.begin(); E.pump(ctx.currentTime + .3); lists(); return; }
  if (paused) { await ctx.resume(); paused = false; } else { await ctx.suspend(); paused = true; }
}
$('play').onclick = toggle;
const mixNow = () => { if (E.trans) return; if (E.startAt != null) { E.cancel(); if (E.auto) { const p = E.plan(); if (p && E.M(E.cur, p.out) < E.beatAt(E.H)) say('This song is nearly over, so the change still happens.'); } return; } if (!E.playing) return say('Press DJ my songs first.'); if (!E.mixNow()) say('The next song is still loading.'); };
$('mix').onclick = mixNow; $('autofin').onclick = () => E.letGo();
const press = (id, v) => $(id).setAttribute('aria-pressed', v);
$('auto').onclick = () => { E.auto = !E.auto; press('auto', E.auto); say(E.auto ? 'Auto-mix is on. Songs change by themselves.' : 'Auto-mix is off. Use Mix now or the slider.'); mem.set('auto', E.auto); };
$('style').onchange = e => { E.style = e.target.value; mem.set('style', E.style); }; $('len').onchange = e => { E.len = +e.target.value; mem.set('len', E.len); };
const setMode = m => { E.mode = SKILL.styles[m] ? m : 'smart'; mem.set('mode', E.mode); $('about').textContent = SKILL.styles[E.mode].about; for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.mode === E.mode); };
$('modes').innerHTML = Object.entries(SKILL.styles).map(([k, s]) => `<button data-mode="${k}">${s.name}</button>`).join(''); $('night').innerHTML = Object.entries(SKILL.nights).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join(''); $('style').insertAdjacentHTML('beforeend', Object.entries(SKILL.techniques).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join(''));
$('pads').innerHTML = [['echo', 'Echo'], ['wash', 'Reverb'], ['stutter', 'Stutter'], ['brake', 'Stop'], ['build', 'Build-up'], ['horn', 'Horn'], ['clap', 'Clap'], ['boom', 'Boom']].map(([k, n]) => `<button data-fx="${k}">${n}</button>`).join('');
$('night').onchange = e => { mem.set('night', e.target.value); if (E.playing) planSet(); else lists(); }; $('shuffle').onclick = async () => { if (E.playing) planSet({ shuffle: true }); else { await start(true); touched = true; say(`New order, starting with ${E.cur.song?.ref.title}. Press DJ my songs.`); lists(); } };
$('mash').onclick = () => { E.mash = !E.mash; press('mash', E.mash); }; $('matchkeys').onclick = () => { E.matchKeys = !E.matchKeys; press('matchkeys', E.matchKeys); }; $('vol').oninput = e => E.master.gain.setTargetAtTime(+e.target.value, ctx.currentTime, .02);
$('tempo').oninput = e => E.setTempo(+e.target.value); const nudge = d => E.setTempo(Math.round((E.hold || (E.cur.song ? E.natural(E.cur) * E.pct : 120)) + d));
$('dn').onclick = () => nudge(-1); $('up').onclick = () => nudge(1); $('natural').onclick = () => { E.hold = 0; press('hold', false); E.pct = 1; };
$('hold').onclick = () => { if (E.hold) { E.pct = E.cur.song ? E.hold / E.natural(E.cur) : 1; E.hold = 0; } else E.hold = E.bpm; press('hold', !!E.hold); };
$('keylock').onclick = () => { E.keylock = !E.keylock; press('keylock', E.keylock); };
$('blend').oninput = e => { holding = true; const v = +e.target.value; E.grab(E.live ? 1 - v : v); }; $('blend').onchange = () => { holding = false; };
$('order').onclick = () => E.playing ? planSet() : start().then(() => { touched = true; lists(); }); $('clearq').onclick = () => { queue = []; keepQ(); lists(); }; $('q').oninput = $('sort').onchange = lists;
$('nodemo').onclick = () => { for (const s of [...songs.values()]) if (s.demo && s.a !== E.cur.song && !(E.trans && s.a === E.nxt.song)) { songs.delete(s.id); queue = queue.filter(q => q !== s.id); if (E.nxt.song === s.a) { E.nxt.clear(); chosen = null; } } mem.set('nodemo', true); prepare(); lists(); };

$('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); addFiles(e.dataTransfer.files); });
addEventListener('keydown', e => { if (/input|select|textarea/i.test(e.target.tagName) && e.target.type !== 'range' || e.ctrlKey || e.metaKey) return; if (e.code === 'Space') { if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SUMMARY') return; e.preventDefault(); toggle(); } else if (e.key === 'm') mixNow(); else { const k = '12345678'.indexOf(e.key); if (k >= 0 && E.playing) E.fx($('pads').children[k].dataset.fx); } });

/* ---------- asking Claude, only where the app runs inside Claude ---------- */
let ask = null; (async () => { try { ask = window.claude?.use ? await claude.use('sample') : null; } catch (e) { } $('ask').hidden = !ask; })();
$('ask').onsubmit = async e => {
  e.preventDefault(); if (!ask || ask.busy2) return; const want = $('vibe').value.trim(); if (!want) return; const list = [...songs.values()], btn = $('askgo'); btn.disabled = true; $('asksay').textContent = 'Thinking about it. This can take a minute.';
  try {
    const search = !!(await ask.limits().catch(() => null))?.webSearch, v = await ask.json(`${SKILL.prompt}\n\nThe person's request: ${want}\n\nTheir songs, as number|title|artist|BPM|Camelot|energy 1-10:\n${list.slice(0, 200).map((s, i) => [i, s.title, s.artist, s.a.bpm.toFixed(0), s.a.cam + s.a.mode, s.a.energy].join('|')).join('\n')}\n\nReply with only this JSON: {"say":"one friendly sentence about the plan","style":"smart|smooth|club|drops|quick","night":"keep|build|down|night","order":[numbers of their songs that suit the request, in playing order],"get":[{"title":"","artist":"","bpm":0,"key":"Camelot code or empty","why":"under 10 words"}]}. In "get" put 8 real, released songs they don't have that suit the request and mix well with it. ${search ? 'Search the web to check that each exists and its BPM and key.' : ''} Use 0 or an empty string for any BPM or key you aren't sure of.`, search ? { webSearch: true, cache: false } : { cache: false });
    if (SKILL.styles[v.style]) setMode(v.style); if (SKILL.nights[v.night]) { $('night').value = v.night; mem.set('night', v.night); }
    const ids = [...new Set((Array.isArray(v.order) ? v.order : []).map(i => list[+i]?.id).filter(Boolean))].filter(id => songs.has(id)); if (ids.length > 1) { queue = ids.filter(id => songs.get(id).a !== E.cur.song || !E.playing); if (!E.playing) { const s = songs.get(queue.shift()); await put(E.cur, s); touched = true; } keepQ(); if (!E.trans && E.startAt == null) await prepare(true); }
    found = (Array.isArray(v.get) ? v.get : []).slice(0, 12).filter(x => x && x.title).map(x => ({ title: String(x.title), artist: String(x.artist || ''), bpm: +x.bpm > 40 && +x.bpm < 220 ? +x.bpm : 0, cam: /^(1[0-2]|[1-9])[AB]$/.test(x.key) ? parseInt(x.key) : 0, mode: String(x.key || '').slice(-1), why: String(x.why || ''), djs: 0 })); if (!found.length) found = null; $('asksay').textContent = String(v.say || 'Done.'); lists();
  } catch (x) { $('asksay').textContent = x?.code === 'not_granted' ? 'Slipmat needs your permission to ask Claude. Everything else works without it.' : x?.code === 'rate_limited' ? 'You’ve reached your Claude limit for now. Try again later.' : 'That didn’t work. Try again, or word it differently.'; if (x?.code === 'not_granted') $('ask').hidden = true; }
  btn.disabled = false;
};

/* ---------- recording ---------- */
let rec = null, recT = 0, take = null;
async function keep() {
  const ext = take.type.includes('mp4') ? 'mp4' : 'webm', name = 'slipmat-mix.' + ext;
  try { const d = window.claude?.use ? await claude.use('downloads') : null; if (d) await d.save({ filename: name, data: take }); else if (window.claude?.use) throw 0; else { const a = document.createElement('a'); a.href = URL.createObjectURL(take); a.download = name; a.click(); } take = null; $('rec').textContent = 'Record mix'; }
  catch (e) { say('The recording isn’t saved yet. Press Save recording to try again.', 12000); $('rec').textContent = 'Save recording'; }
}
$('rec').onclick = async () => {
  if (take) return keep(); if (rec) { rec.stop(); return; } if (!window.MediaRecorder) return say('This browser can’t record.');
  const out = ctx.createMediaStreamDestination(), type = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)), bits = []; E.lim.connect(out);
  rec = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: 192000 }); rec.ondataavailable = e => bits.push(e.data); rec.onstop = () => { E.lim.disconnect(out); take = new Blob(bits, { type: type.split(';')[0] }); rec = null; keep(); }; rec.start(1000); recT = Date.now(); say('Recording everything you play.');
};

/* ---------- hands-on ---------- */
const bt = (k, t, a, v, x = '') => `<button data-do="${a}" data-k="${k}" data-v="${v}" ${x}>${t}</button>`;
function panels() {
  $('panels').innerHTML = [0, 1].map(k => { const d = E.decks[k]; return `<div><h3>${d.song ? esc(d.song.ref.title) : 'Empty'}</h3>${[['low', 'Bass', -40, 6], ['mid', 'Mids', -40, 6], ['high', 'Highs', -40, 6], ['filt', 'Filter', -1, 1]].map(([p, n, a, b]) => `<label class="eq">${n}<input type="range" id="eq${p}${k}" data-eq="${p}" data-k="${k}" min="${a}" max="${b}" step=".01" value="${d.user[p]}"></label>`).join('')}
<div class="row"><span>Loop, in beats</span>${[1, 4, 8, 16].map(n => bt(k, n, 'loop', n, `aria-pressed="${d.loop?.len === n}"`)).join('')}${bt(k, 'Off', 'loop', 0)}</div>
<div class="row"><span>Jump, in beats</span>${bt(k, '−16', 'jump', -16)}${bt(k, '−4', 'jump', -4)}${bt(k, '+4', 'jump', 4)}${bt(k, '+16', 'jump', 16)}</div>
<div class="row"><span>Jump to a part</span>${bt(k, 'Start', 'go', 0)}${bt(k, 'Drop', 'go', 1)}${bt(k, 'Break', 'go', 2)}${bt(k, 'Ending', 'go', 3)}</div>
<div class="row"><span>Pitch, in semitones: ${d.shift || 0}</span>${bt(k, 'Lower', 'key', -1)}${bt(k, 'Higher', 'key', 1)}</div>
<div class="row"><span>Where this song mixes</span>${bt(k, 'Come in here', 'in', 0)}${bt(k, 'Leave from here', 'out', 0)}${bt(k, 'Reset', 'cues', 0)}</div>
<div class="row"><span>Fix the beat if it sounds off</span>${bt(k, 'Half BPM', 'half', 0)}${bt(k, 'Double BPM', 'dbl', 0)}${bt(k, 'Shift by 1 beat', 'shift', 0)}${bt(k, 'Earlier', 'slide', -.008)}${bt(k, 'Later', 'slide', .008)}</div></div>`; }).join('');
}
$('panels').addEventListener('input', e => { const { eq, k } = e.target.dataset; if (eq) { let v = +e.target.value; if (Math.abs(v) < (eq === 'filt' ? .05 : 1)) v = 0; E.decks[k].user[eq] = v; } });
$('panels').addEventListener('dblclick', e => { const { eq, k } = e.target.dataset; if (eq) { e.target.value = 0; E.decks[k].user[eq] = 0; } });
const spot = {};
function hand(k, act, v) {
  const d = E.decks[k], a = d.song; if (!a) return; const M = E.beatAt(E.H), near = b => Math.round((b - a.down) / 4) * 4 + a.down, here = d.on ? d.tb(M) : spot[a.ref.id] ?? a.first;
  if (act === 'loop') { if (!d.on) return say('Loops work on a song that’s playing.'); d.setLoop(M, d.loop?.len === v ? 0 : v); }
  else if (act === 'jump') { if (d.on) d.jump(M, v, E.H); else { spot[a.ref.id] = a.cueIn = Math.max(a.down, near(here + v)); } }
  else if (act === 'go') { const p = Brain.places(a), b = [p.start, p.drop, p.brk ?? p.drop, p.end][v]; if (d.on) { const n = Math.round((b - d.tb(M)) / 4) * 4; if (n) d.jump(M, n, E.H); } else { spot[a.ref.id] = a.cueIn = b; } }
  else if (act === 'key') { const n = mixMath.clamp((d.shift || 0) + v, -4, 4); if (!d.on) return say('Change the pitch of a song while it plays.'); d.shift = n; d.check = Math.min(d.check, E.H); }
  else if (act === 'in') { a.cueIn = Math.max(a.down, near(here)); say('Got it. ' + a.ref.title + ' will come in from there.'); } else if (act === 'out') { a.cueOut = near(here); say('Got it. ' + a.ref.title + ' will hand over from there.'); } else if (act === 'cues') { a.cueIn = a.cueOut = null; delete spot[a.ref.id]; }
  else {
    const p = d.on ? d.posOf(d.tb(M)) : 0, S = 'phrase first main last down'.split(' '), g = a.beats;
    if (act === 'shift') { a.down = (a.down + 1) % 4; a.phrase++; a.first++; a.main++; if (d.on && k !== E.live) d.remap(M, d.tb(M) + 1), d.hard = true; }
    if (act === 'slide') a.beats = g.map(t => t + v);
    if (act === 'half') { if (a.bpm < 60) return; const o = a.down % 2; a.beats = g.filter((_, i) => i % 2 === o); a.bpm /= 2; for (const f of ['be', 'bl', 'lead']) a[f] = a[f].filter((_, i) => i % 2 === o); for (const s of S) a[s] = Math.floor((a[s] - o) / 2); a.first = Math.max(0, a.first); a.main = Math.max(0, a.main); }
    if (act === 'dbl') { if (a.bpm > 110) return; const n = new Float64Array(g.length * 2 - 1); g.forEach((t, i) => { n[i * 2] = t; if (i) n[i * 2 - 1] = (t + g[i - 1]) / 2; }); a.beats = n; a.bpm *= 2; for (const f of ['be', 'bl', 'lead']) a[f] = Float32Array.from(n, (_, i) => a[f][i >> 1]); for (const s of S) a[s] *= 2; }
    if (act === 'half' || act === 'dbl') { const f = act === 'half' ? .5 : 2; for (const c of ['cueIn', 'cueOut']) if (a[c] != null) a[c] = Math.round(a[c] * f); a.down = (a.down % 4 + 4) % 4; d.loop = null; if (d.on) d.remap(M, d.beatOf(p)); if (d.on && k === E.live && !E.hold) { E.setBpm(E.target(d)); } else if (d.on) d.mult /= f; delete spot[a.ref.id]; }
    a.bars = bars(a); if (d.on) d.check = Math.min(d.check, E.H);
  }
  save(a.ref); panels(); lists();
}
for (const k of [0, 1]) $('o' + k).onclick = e => {
  const d = E.decks[k], a = d.song; if (!a) return; const r = e.target.getBoundingClientRect(), b = d.beatOf((e.clientX - r.left) / r.width * a.dur), M = E.beatAt(E.H);
  if (d.on) { const n = Math.round((b - d.tb(M)) / 4) * 4; if (d.tb(M) + n > 0 && n) d.jump(M, n, E.H); } else { const c = Math.max(a.down, Math.round((b - a.down) / 4) * 4 + a.down); spot[a.ref.id] = c; if (k !== E.live || !E.playing) { a.cueIn = c; save(a.ref); } }
};

/* ---------- drawing ---------- */
const cv = $('wave'), g = cv.getContext('2d'), size = c => { const r = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); return [x, w, h]; };
const tint = ['#ffb59f', '#d5f0ff'];
function draw(M, startM, plan) {
  const [x, W, H] = size(cv), mid = H / 2, px = Math.max(20, W / 44), P = Math.round(W * .32), cur = E.cur, T = E.trans;
  const base = cur.song && cur.on ? E.M(cur, cur.song.down) : 0; x.fillStyle = '#4a1a2c';
  for (let b = Math.floor(M - P / px); b < M + (W - P) / px + 1; b++) { const X = P + (Math.round(b - base) + base - M) * px, bar = ((Math.round(b - base) % 4) + 4) % 4 === 0; if (bar) x.fillRect(X, 0, 1.5, H); else x.fillRect(X, mid - 10, 1, 20); }
  const zone = T ? [T.M0, T.M0 + T.len] : startM != null && plan ? [startM, startM + plan.len] : null;
  if (zone && !(T && T.manual)) { const a = P + (zone[0] - M) * px, b = P + (zone[1] - M) * px; x.fillStyle = 'rgba(255,241,232,.10)'; x.fillRect(a, 0, b - a, H); }
  for (const k of [0, 1]) {
    const d = E.decks[k], a = d.song; if (!a) continue; const mult = d.on ? d.mult : k === E.live ? 1 : plan ? plan.mult : 1, up = k ? 1 : -1, h = mid - 8; let tb, from = -1e9;
    if (d.on) tb = d.tb(M); else if (k === E.live) tb = a.cueIn ?? a.first; else if (plan) { const s = (startM != null ? startM : T ? T.M0 : M + (W - P) / px * .45) + (plan.swap ? plan.len : 0); tb = plan.into + (M - s) / mult; from = plan.into; } else tb = a.first;
    const i0 = Math.floor((tb - P / px / mult) * 8), i1 = Math.ceil((tb + (W - P) / px / mult) * 8), w = px * mult / 8, vol = d.on ? .35 + .65 * d.auto.vol : 1, cut = 10 ** ((d.auto.low + d.user.low) / 30), B = a.bars, stepi = w < 2.2 ? 2 : 1;
    for (let i = i0 - (i0 & 1); i < i1; i += stepi) {
      if (i < 0 || i * 3 >= B.length) continue; const X = P + (i / 8 - tb) * px * mult, past = X < P; x.globalAlpha = (i / 8 < from - .01 ? .18 : past ? .5 : 1) * vol; const ww = Math.max(1, w * stepi - 1), L = B[i * 3] / 255 * (d.on ? cut : 1), m = B[i * 3 + 1] / 255, t = B[i * 3 + 2] / 255;
      const bar = (v, c) => { const z = Math.max(1, v * h); x.fillStyle = c; x.fillRect(X, k ? mid + 3 : mid - 3 - z, ww, z); }; bar(L * .96, COL[k]); bar(m * .6, tint[k]); bar(t * .3, '#fff');
    }
    x.globalAlpha = 1;
    if (!d.on && k !== E.live && startM != null && (startM - M) * px > W - P) { x.fillStyle = COL[k]; x.font = '600 16px Figtree, sans-serif'; x.fillText('Waiting, comes in after ' + mmss((startM - M) * 60 / E.bpm), P + 16, k ? mid + h / 2 + 8 : mid - h / 2); }
  }
  x.fillStyle = '#fff1e8'; x.fillRect(P - 1.5, 0, 3, H);
}
function over(k, M, plan) {
  const d = E.decks[k], a = d.song, [x, W, H] = size($('o' + k)); if (!a) return; const n = Math.floor(W / 3), nf = a.wave.length / 3, p = d.on ? d.posOf(d.tb(M)) / a.dur : (a.cueIn ?? a.first) ? d.posOf(a.cueIn ?? a.first) / a.dur : 0;
  for (let i = 0; i < n; i++) { let m = 0; const s = Math.floor(i / n * nf), e = Math.floor((i + 1) / n * nf); for (let j = s; j < e; j += 3) m += a.wave[j * 3] * .5 + a.wave[j * 3 + 1] * .5; m = Math.min(1, m / Math.max(1, (e - s) / 3) / 150); x.globalAlpha = i / n < p ? .35 : .9; x.fillStyle = COL[k]; const h = Math.max(2, m * (H - 8)); x.fillRect(i * 3, k ? 0 : H - h, 2, h); }
  x.globalAlpha = 1; x.fillStyle = '#fff1e8'; const flag = (b, dir) => { const X = d.posOf(b) / a.dur * W; x.fillRect(X - 1, 0, 2, H); x.beginPath(); const y = k ? H : 0, s = k ? -1 : 1; x.moveTo(X, y); x.lineTo(X + dir * 9, y + s * 5); x.lineTo(X, y + s * 10); x.fill(); };
  if (k !== E.live && plan) flag(plan.into, 1); else if (k === E.live) flag(a.cueOut ?? (plan ? plan.out : a.last), -1); if (d.on) { x.fillStyle = '#fff'; x.fillRect(p * W - 1.5, 0, 3, H); }
}
const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, STY = Object.fromEntries(Object.entries(SKILL.techniques).map(([k, v]) => [k, v.does]));
const set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function story(M, startM, plan) {
  const T = E.trans, a = E.cur.song?.ref, b = E.nxt.song?.ref; if (performance.now() < noteT) return note; if (!a) return 'Loading songs.'; if (!E.playing) return touched ? `Starting with ${a.title}${b ? ', then ' + b.title : ''}. Press DJ my songs.` : 'Tick the songs you want below, then press DJ my songs.'; if (paused) return 'Paused.';
  if (T) {
    if (T.manual) return 'You’re mixing by hand. Slide all the way across to finish.'; const s = T.style, x = T.x;
    if (s === 'echo') return `The tempos are far apart, so ${a.title} echoes away and ${b.title} starts fresh.`; if (s === 'cut') return `Cutting to ${b.title} on the next bar.`;
    if (s === 'loop') return x < .5 ? `Looping the end of ${a.title} while ${b.title} arrives.` : `The loop gets shorter. ${b.title} is about to take over.`; if (s === 'drop') return x < .6 ? `${b.title} is building underneath.` : `Hold on. ${b.title} is about to drop.`;
    if (s === 'mash') return x < .8 ? `Mashup: the tune of ${a.title} over the beat of ${b.title}.` : `Letting ${b.title} take over.`; if (s === 'layers') return `${a.title} and ${b.title} are riding together, trading basslines.`;
    if (s === 'filter') return x < .45 ? `Thinning out ${a.title} while ${b.title} opens up underneath.` : `Letting ${a.title} go. ${b.title} takes over.`;
    return x < .42 ? `${b.title} is sneaking in without its bass, so the two basslines don’t fight.` : x < .6 ? `Swapping the bass from ${a.title} to ${b.title}.` : `Fading out ${a.title}. ${b.title} has the floor.`;
  }
  if (E.cur.loop && E.cur.loop.end == null) return `Looping ${E.cur.loop.len} beats of ${a.title}. Auto-mix waits until you turn the loop off.`; if (!b) return songs.size > 1 ? 'Getting the next song ready.' : 'No next song yet. Add more songs.';
  if (startM != null) { const n = Math.ceil(startM - M); if (E.startAt != null || n < 33) return `Mixing into ${b.title} in ${Math.max(0, n)} beats, with ${STY[plan.style]}.`; return `${b.title} comes in ${mmss((startM - M) * 60 / E.bpm)} from now, with ${STY[plan.style]}.`; }
  return `${b.title} is ready. Press Next song now or move the slider.`;
}
function frame() {
  requestAnimationFrame(frame); const now = Math.max(0, ctx.currentTime - (ctx.outputLatency || 0)), M = E.playing ? E.beatAt(now) : 0, plan = E.trans || E.plan(); let startM = null;
  if (plan && !E.trans && E.playing) startM = E.startAt ?? (E.auto && !E.cur.loop ? E.M(E.cur, plan.out) : null);
  draw(M, startM, plan); over(0, M, plan); over(1, M, plan);
  for (const k of [0, 1]) { const d = E.decks[k], s = d.song; set('t' + k, s ? s.ref.title : 'Finding the next song'); set('role' + k, !s ? '\u00a0' : (k === E.live ? E.trans ? 'Going out' : E.playing ? 'Playing' : 'First up' : E.trans ? 'Coming in' : 'Up next') + (s.ref.artist ? ', ' + s.ref.artist : s.ref.demo ? ', demo song' : '')); set('n' + k, s ? s.bpm.toFixed(1) + ' BPM' : ''); set('k' + k, s ? `${s.key} (${s.cam}${s.mode})${d.on ? ', ' + mmss(s.dur - d.posOf(d.tb(M))) + ' left' : ''}` : ''); }
  set('say', story(M, startM, plan)); set('bpm', E.playing || E.cur.song ? (E.playing ? E.bpm : E.target(E.cur)).toFixed(1) : '--'); const nat = E.cur.song ? E.natural(E.cur) : 0, off = nat ? ((E.playing ? E.bpm : E.target(E.cur)) / nat - 1) * 100 : 0; set('pct', Math.abs(off) < .05 ? 'BPM, original speed' : `BPM, ${off > 0 ? '+' : '−'}${Math.abs(off).toFixed(1)}%`);
  if (document.activeElement !== $('tempo') || !$('tempo').matches(':active')) $('tempo').value = E.playing ? E.bpm : E.cur.song ? E.target(E.cur) : 120;
  if (!holding) { const x = E.trans && !E.trans.swap ? E.trans.x : 0; $('blend').value = E.live ? 1 - x : x; }
  set('play', E.playing ? paused ? 'Carry on' : 'Pause' : 'DJ my songs'); set('mix', E.startAt != null ? 'Cancel' : 'Next song now'); set('why', plan && E.playing && !(E.trans && E.trans.manual) && plan.why ? `Why ${STY[plan.style]}? Because ${plan.why}.` : ''); $('mix').disabled = !!E.trans; $('autofin').hidden = !(E.trans && E.trans.manual); if (rec) set('rec', 'Stop and save ' + mmss((Date.now() - recT) / 1000));
  const sig = E.decks.map(d => d.song?.ref.id).join() + E.decks.map(d => (d.loop?.end == null ? d.loop?.len : '') + '/' + d.shift).join(); if (sig !== frame.sig) { frame.sig = sig; panels(); }
}
/* a worker keeps time so the music carries on when this tab is in the background */
const tick = () => { if (E.playing && !paused) E.pump(ctx.currentTime + (document.hidden ? 1.6 : .2)); };
try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),30)'], { type: 'text/javascript' }))); w.onmessage = tick; } catch (e) { } setInterval(tick, 40); document.addEventListener('visibilitychange', tick);

(async () => {
  setMode(mem.get('mode') || 'smart'); $('night').value = mem.get('night') || 'keep'; if (!$('night').value) $('night').value = 'keep'; const off = mem.get('off') || [];
  E.auto = mem.get('auto') ?? true; press('auto', E.auto); E.style = mem.get('style') || 'auto'; $('style').value = E.style; E.len = mem.get('len') || 0; $('len').value = E.len; panels(); lists(); requestAnimationFrame(frame);
  for (const r of await store('readonly', o => o.getAll()) || []) try { if (r.a.v !== 2) { say('Listening again to ' + r.title + ', to hear its structure.', 3e4); r.a = { ...await listen(await ctx.decodeAudioData(await r.blob.arrayBuffer())), cueIn: r.a.cueIn, cueOut: r.a.cueOut }; add(r); save(r); } else add(r); } catch (e) { } queue = (mem.get('queue') || []).filter(q => songs.has(q)); const own = songs.size;
  const first = async () => { if (!E.cur.song) { const s = queue.length ? songs.get(queue.shift()) : [...songs.values()][0]; if (s) await put(E.cur, s); } if (!E.nxt.song) await prepare(); lists(); };
  if (own) await first();
  if (!mem.get('nodemo') || !own) for (const d of demoSongs) { const b = await demoAudio(d), s = { id: 'demo-' + d.title, title: d.title, artist: '', demo: d, off: off.includes('demo-' + d.title), a: await listen(b) }; add(s); if (!own || !E.nxt.song) await first(); else lists(); }
  if (!own && !E.playing && !E.trans && !chosen) await prepare(true); lists();
})();
window.slip = { E, songs, ctx };
}
