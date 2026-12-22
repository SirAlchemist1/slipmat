/* The DJ skill: what Slipmat knows about mixing. Everything here is data, so it's easy to read and change.

   Where it comes from
   - 1,557 real DJ sets measured by Kim et al., ISMIR 2020 (mir-aidj.github.io/djmix-analysis): 86% of songs were sped up
     or slowed down by less than 5% and 94.5% by less than 10%; only 2.5% had their key changed, nearly always by one
     semitone; blends cluster on 32-beat phrases.
   - Pioneer DJ's guide to how each genre is mixed (blog.pioneerdj.com), Native Instruments and Digital DJ Tips on transitions.
   - Mixed In Key's Camelot system for which keys go together. */
const SKILL = {
  tempo: { easy: .05, max: .10, meet: .16 },                    /* beyond `meet`, don't blend: echo or cut instead */
  techniques: {
    blend: { name: 'Long blend', does: 'a long, smooth blend' }, bass: { name: 'Bass swap', does: 'a bass swap' }, layers: { name: 'Layers', does: 'both songs riding together' },
    filter: { name: 'Filter sweep', does: 'a filter sweep' }, loop: { name: 'Loop out', does: 'a shrinking loop' }, drop: { name: 'Drop swap', does: 'a drop swap' },
    mash: { name: 'Mashup', does: 'a mashup' }, echo: { name: 'Echo out', does: 'an echo out' }, cut: { name: 'Quick cut', does: 'a quick cut' }
  },
  /* play: share of a song to play before moving on. most: longest stay in seconds. like: how much each technique is favoured */
  styles: {
    smart: { name: 'Smart mix', about: 'Picks the best technique for each pair of songs.', play: .68, most: 210, lens: { blend: [32], bass: [16, 32], layers: [64], drop: [16, 32], mash: [32] }, like: { blend: .5, bass: .4, drop: .3, loop: .1, filter: .15, mash: 0, layers: -.3 } },
    smooth: { name: 'Smooth and long', about: 'Lets songs breathe and melts them together, like long house and progressive sets. Think Sasha, Digweed or Solomun.', play: .85, most: 480, lens: { blend: [32, 64], bass: [32] }, like: { blend: .9, filter: .3, bass: .2, layers: 0, drop: -.6, loop: -.4, mash: -.3 } },
    club: { name: 'Club layers', about: 'Songs overlap for ages and trade basslines. From the three-deck techno of Jeff Mills and Carl Cox.', play: .55, most: 170, lens: { layers: [64, 32], blend: [32], bass: [32] }, like: { layers: 1, bass: .4, blend: .2, filter: .2, loop: .3, mash: 0 } },
    drops: { name: 'Big drops', about: 'Builds tension, then lands on the next song’s drop. Festival and tech house style, like James Hype.', play: .5, most: 130, lens: { drop: [16, 32], bass: [16], mash: [32] }, like: { drop: 1, loop: .5, mash: .2, bass: .2, blend: -.4, filter: 0 } },
    quick: { name: 'Quick hits', about: 'Just the best minute of every song, with cuts, loops and echoes. Hip-hop and party style, like Jazzy Jeff and A-Trak.', play: .3, most: 65, lens: { bass: [8], loop: [8, 16], drop: [8], mash: [16, 32] }, like: { cut: .5, loop: .5, echo: .3, drop: .5, bass: .3, mash: .3, blend: -1, filter: -.3 } }
  },
  /* where the energy should be through the set, 0 to 1 */
  nights: {
    keep: { name: 'Keep the mood', at: null }, build: { name: 'Build it up', at: p => p }, down: { name: 'Wind it down', at: p => 1 - p },
    night: { name: 'A full night: warm up, peak, wind down', at: p => p < .7 ? .15 + .85 * Math.pow(p / .7, 1.2) : 1 - .8 * (p - .7) / .3 }
  },
  /* songs DJs play. d = DJs who played it in 1001Tracklists' chart in December 2026; bpm and key from Beatport, or bpm from ZIPDJ */
  crate: [
    ['Free Your Mind', 'Cloonee, Prospa', 128, '10A', 'house'], ['My Place', 'Josh Baker, Poppy Baskcomb', 128, '9A', 'house'], ['Body Shake', 'Max Styler', 128, '12B', 'tech house'], ['I Never Knew', 'Adam Ten', 125, '7A', 'tech house'], ['My Life Is A Disco (In The Mix)', 'MIXMASTERS, Mellizos', 130, '3A', 'house'],
    ['Don’t Stop The Music', 'Rihanna', 123, '11A', 'pop'], ['Only Girl (In The World)', 'Rihanna', 126, '10A', 'pop'], ['Beauty And A Beat', 'Justin Bieber, Nicki Minaj', 128, '8B', 'pop'], ['Low', 'Flo Rida, T-Pain', 128, '2A', 'hip-hop'], ['Billie Jean', 'Michael Jackson', 117, '11A', 'pop'],
    ['Crazy In Love', 'Beyoncé, Jay-Z', 100, '', 'pop'], ['Dancing Queen', 'ABBA', 100, '', 'disco'], ['Lean On', 'Major Lazer, DJ Snake, MØ', 98, '', 'dance'], ['Stayin’ Alive', 'Bee Gees', 103, '', 'disco'], ['Get Busy', 'Sean Paul', 100, '', 'dancehall'], ['Get Low', 'Lil Jon & The East Side Boyz', 101, '', 'hip-hop'], ['Ride Wit Me', 'Nelly', 102, '', 'hip-hop'], ['This Is How We Do It', 'Montell Jordan', 103, '', 'R&B'], ['No Scrubs', 'TLC', 100, '', 'R&B'], ['Hips Don’t Lie', 'Shakira, Wyclef Jean', 100, '', 'pop'],
    ['Don’t Laugh', 'Argy, Goom Gum, Josh Wink', 0, '', 'house', 87], ['Gimme Dat', 'MORTEN', 0, '', 'future rave', 71], ['Rock The Funky Beat', 'Don Diablo, Wax Motif, Natural Born Chillers', 0, '', 'house', 68], ['London', 'MORTEN, David Guetta, Tinie Tempah', 0, '', 'future rave', 68], ['Lost (In All The Lights)', 'Cassian', 0, '', 'melodic house', 63], ['It’s Like That', 'Alok, Volkoder, Run-DMC', 0, '', 'tech house', 62],
    ['Mundian To Bach Ke', 'Panjabi MC', 0, '', 'bhangra'], ['Tauba Tauba', 'Karan Aujla', 0, '', 'Punjabi']
  ].map(([title, artist, bpm, key, kind, d]) => ({ title, artist, bpm, cam: parseInt(key) || 0, mode: key.slice(-1), kind, djs: d || 0 })),
  prompt: `You are the DJ inside Slipmat, a mixing app for people with good taste and no DJ training. Rules you follow, learned from real sets:
- Neighbouring songs should be within about 5% in tempo (10% at most; half or double counts as equal) and share a Camelot code, sit one number apart, or swap A/B on the same number.
- Shape the energy across the set. Don't open at full power.
- Order for contrast as well as smoothness: don't put three similar songs in a row if there's a choice.
- Styles: smart (any), smooth (long house and progressive blends), club (layered techno), drops (festival and tech house), quick (hip-hop and party, a minute per song).
- Nights: keep, build, down, night (warm up, peak, wind down).`
};
