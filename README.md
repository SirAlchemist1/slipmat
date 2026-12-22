# Slipmat

A DJ app for people with good taste and no DJ training. Pick your songs, press one button, and it plans the order, matches the speed and mixes them. It runs entirely in your browser.

## Run it

**On the web:** https://siralchemist1.github.io/slipmat/

**On your computer:** press **Code**, then **Download ZIP**, unzip it, and double-click `index.html`. There is nothing to install. Chrome or Edge is recommended.

Then:

1. Press **Add songs** (MP3, M4A, WAV or FLAC). Your files stay in your browser and are never uploaded.
2. Tick the ones you want.
3. Press **DJ my songs**.

Streaming services such as Spotify don't hand out audio files, so Slipmat works with songs you own. Five short demo pieces are included, made by the code itself.

## What it does for you

- Finds each song's BPM, beat, key, energy, drop and ending
- Orders the songs so neighbours match in speed and key, and the energy follows the shape you pick
- Tries every sensible exit, entrance and technique for each pair, picks the best, and tells you why
- Eases the speed from one song to the next without changing the pitch
- Nine techniques: long blend, bass swap, layers, filter sweep, loop out, drop swap, mashup, echo out, quick cut
- Suggests songs worth getting that suit what's playing

## If you want to join in

- Tap effects that land on the beat: echo, reverb, stutter, stop, build-up, horn, clap, boom (keys 1 to 8)
- Blend by hand with one slider
- Bass, mids, highs, filter, loops, jumps, pitch, speed and volume for full control
- Record your mix to a file

Space plays and pauses. M moves to the next song.

## How it works

| File | Job |
|---|---|
| `analyse.js` | Listens to a song: tempo, beat grid, key, energy, structure |
| `skill.js` | What it knows about DJing: styles, techniques, limits, songs DJs play. Plain data, easy to edit |
| `brain.js` | Scores every way to move between two songs |
| `engine.js` | Plays and mixes, with one shared beat clock and pitch-safe time-stretching |
| `demo.js` | Makes the demo songs |
| `app.js`, `index.html` | The interface |

No build step and no dependencies.

The mixing rules draw on a study of 1,557 real DJ sets ([Kim et al., ISMIR 2020](https://mir-aidj.github.io/djmix-analysis)), Pioneer DJ's [guide to mixing by genre](https://blog.pioneerdj.com/?p=6295) and Mixed In Key's Camelot system.

## Limits

- Songs with live drummers or unusual rhythms can be misread. Use **Fix the beat** under **All the DJ controls**.
- Mashups use EQ, not separated vocals, so results depend on the songs.
- There is no separate headphone preview.
- The **Ask the DJ** box only appears when Slipmat runs inside Claude.
- Playing music in public may need a licence where you live.

## Licence

[MIT](LICENSE). Use it, change it and share it however you like, as long as you keep the copyright notice. It covers the code, not the music you play with it.
