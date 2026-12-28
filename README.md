# Audiophile or Impostor?

**Can you hear quality, or are you just pretending?**

A blind listening test in the browser: find the uncompressed version of a track among its MP3 copies.

### [Play at goldenearsonly.fr](https://goldenearsonly.fr)

[![Audiophile or Impostor? A blind listening test by A-Link](site/static/preview.jpg)](https://goldenearsonly.fr)

## How to play

1. Choose your own track (WAV, FLAC or AIFF) or pick one of the three on the site.
2. Each round plays a 12-second clip in four versions, labelled A to D: the uncompressed WAV and MP3s at 320, 128 and 64 kbps.
3. Switch between them as often as you like. Once you have heard each version for 5 seconds, in one go or several, lock in the one you think is the WAV.
4. After 5 rounds, compare your score with the other players and with pure luck, and share it as an image.

On a computer, `A` to `D` (or `1` to `4`) picks a version, `Space` plays or pauses, and `Enter` locks in your answer.

## How the audio works

Everything happens in the player's browser, in a background thread (a Web Worker). Your own track is never uploaded.

```mermaid
flowchart TD
    A[Your WAV, FLAC or AIFF] --> B[Read a random 12 s clip]
    B --> C[Convert to 44.1 kHz stereo]
    C --> W[WAV version]
    C --> E[Encode to MP3 with LAME<br>320, 128 and 64 kbps]
    E --> D[Decode with mpg123]
    D --> F[Align and match the volume]
    F --> M[Three MP3 versions]
    W --> S[Shuffle into A, B, C, D]
    M --> S
```

### 1. Reading the file

| | Accepted |
| --- | --- |
| Formats | WAV, AIFF, FLAC |
| Sample rate | 8 to 384 kHz |
| WAV and AIFF samples | 8, 16, 24 or 32-bit integers, 32 or 64-bit floats |
| Channels | Stereo. Mono is copied to both sides, and only the first two channels are used beyond that |

The app picks a random position and reads only the part of the file it needs, so a long track takes no more memory than a short one. Samples are then handled as 32-bit floating-point numbers. That is precise enough to hold every 16-bit or 24-bit value exactly, and nothing is rounded back to 16 bits afterwards.

### 2. Sample rate: everything at 44.1 kHz

The sample rate is how many times per second the sound is measured. A given rate can only hold frequencies up to half its value, so 44.1 kHz, the CD standard, reaches 22.05 kHz. Human hearing stops at around 20 kHz.

All four versions of a clip have the same sample rate, so it can't give the answer away:

- **A 44.1 kHz file** is used as it is, with no conversion.
- **Any other rate** (48, 96, 192 kHz...) is converted to 44.1 kHz once, before the MP3s are made. The WAV version you hear is this converted clip, so all four share the same starting point.

The conversion uses the app's own filter (a windowed sinc with a Kaiser window), because the converters built into browsers are too coarse for a listening test. In our measurements it leaves tones at 1 and 20 kHz at the same level. Tones at 23 and 30 kHz, too high for the new rate, would otherwise fold back as false notes: they come out more than 90 dB quieter.

This means the game tests **MP3 compression**, not high-resolution audio: a 96 kHz file is not played at 96 kHz.

### 3. Bitrate: what the MP3s throw away

The bitrate is how much data is used for each second of sound. For uncompressed CD-quality audio, it follows directly from the format:

> 44,100 samples × 16 bits × 2 channels = 1,411 kbps

An MP3 has a fixed budget instead. The encoder cuts the sound into frames of 1,152 samples (about 26 ms) and spends its bits on what the ear is most likely to notice. Sounds masked by louder ones are stored roughly or dropped, and so are the highest frequencies.

| Version | Bitrate | 12-second clip | Compared with CD quality | Highest frequencies kept |
| --- | --- | --- | --- | --- |
| WAV | 1,411 kbps | 2.1 MB | Same size | 22 kHz |
| MP3 320k | 320 kbps | 480 KB | 4.4 times smaller | About 20 kHz |
| MP3 128k | 128 kbps | 190 KB | 11 times smaller | About 16.5 kHz |
| MP3 64k | 64 kbps | 96 KB | 22 times smaller | About 11 kHz |

The WAV row is for a 16-bit file at 44.1 kHz. The last column was measured by running white noise through the app's own encoder.

The MP3s use a constant bitrate and are made by [LAME](https://lame.sourceforge.io), compiled to WebAssembly so that it runs in the browser. LAME would normally lower the sample rate at 64 kbps. The app keeps it at 44.1 kHz, so the bitrate is the only setting that changes from one MP3 to the next.

What to listen for: dull or swirling cymbals, softened drum hits, and a blurred stereo image. They are easiest to hear at 64 kbps. At 320 kbps, many people can't tell the difference at all.

### 4. Back to uncompressed sound

Each MP3 is immediately decoded by [mpg123](https://www.mpg123.de), so the four versions end up in the same form: plain samples at 44.1 kHz. Decoding does not bring back what the encoder removed. You hear exactly what the MP3 lost, and nothing else differs in how the clips are played.

### 5. Making the comparison fair

Two side effects of MP3 would give the answer away without anyone listening to the quality, so the app corrects them:

- **Timing.** Encoding and decoding add a delay of 1,105 samples, about 25 ms. It is cut off, so all versions are aligned to the exact sample and switching doesn't make the music jump.
- **Volume.** LAME lowers the level to 95% at 128 and 64 kbps, about 0.45 dB. The app raises it back, because a slightly louder clip tends to sound better.

### 6. Playback

The Web Audio API plays the clips at 44.1 kHz. Switching letters keeps your position in the clip, with a 15 ms fade-in to avoid clicks. The next round is prepared while you listen.

What happens after that depends on your equipment. Your system may convert the sound to another sample rate, and Bluetooth headphones usually compress it again. For a fair test, use wired headphones and a lossless file: a WAV made from an MP3 has already lost the detail you are listening for.

### The built-in tracks

The site's three tracks are 20-second excerpts in 16-bit, 44.1 kHz WAV. Their MP3s were made in advance with FFmpeg, which also uses LAME, at the same three bitrates. The browser downloads all four versions once (4.8 MB in total), then decodes, corrects and cuts them as described above.

### Reading your score

There are four choices, so guessing finds the WAV 25% of the time. Getting 4 or 5 out of 5 by luck happens in about 1 game in 64, and a perfect score in 1 in 1,024.

The answers are in the browser's memory, so a curious player could find them with the developer tools.

## Results and privacy

Two small [Pages Functions](https://developers.cloudflare.com/pages/functions/) run next to the site: one saves the answers in a [D1](https://developers.cloudflare.com/d1/) database, the other shows a private statistics page at `/stats`. The game works without them, apart from the "All players" average.

The database stores the date of each game, which of the site's tracks was played, and each answer. It does not store player names, the players' own tracks or their file names.

## Run it locally

You need [Node.js](https://nodejs.org). There is no build step.

```bash
git clone https://github.com/bilbozen/goldenearsonly.git
cd goldenearsonly
npx wrangler pages dev site --d1 DB --binding STATS_PASSWORD=test
```

Then open http://localhost:8788. The database is a local file in `.wrangler/`.

## Deployment

The site runs on [Cloudflare Pages](https://developers.cloudflare.com/pages/). Connect the repository, choose `main` as the production branch, leave the build command empty and set the build output directory to `site`. Then, in the project's settings:

| Setting | Name | Value |
| --- | --- | --- |
| Bindings, D1 database | `DB` | An empty D1 database. Tables are created automatically |
| Variables and Secrets | `STATS_PASSWORD` | Password of the `/stats` page |

Both are optional, and need a new deployment to take effect.

### Adding a built-in track

Put the WAV file in `site/static/sample_audio/`, add it to the list in `site/index.html`, then create its MP3 versions with [FFmpeg](https://ffmpeg.org/download.html) and commit everything:

```bash
name="Artist - Title"
mkdir -p "site/static/sample_mp3/$name"
for q in 320k 128k 64k; do
  ffmpeg -i "site/static/sample_audio/$name.wav" -ac 2 -ar 44100 -sample_fmt s16p -b:a $q "site/static/sample_mp3/$name/$q.mp3"
done
```

## Where to look in the code

| File | Contents |
| --- | --- |
| [`worker.js`](site/static/js/worker.js) | Sample rate conversion, MP3 encoding and decoding, timing and volume corrections |
| [`sources.js`](site/static/js/sources.js) | Reads clips from WAV, AIFF and FLAC files |
| [`game.js`](site/static/js/game.js) | Rounds, playback and the 5-second listening rule |
| [`vendor/`](site/static/js/vendor) | LAME and mpg123, compiled to WebAssembly |
| [`functions/`](functions) and [`server/`](server) | Saved answers and statistics page |

## Credits

Made by A-Link: [Instagram](https://instagram.com/alink.wav), [Spotify](https://open.spotify.com/artist/7op6hbVUTqh0C6Z94E2EYk), [SoundCloud](https://soundcloud.com/a-linkk).

Built-in tracks:

- yAs x Dis-Louis, *Losing Control*
- CD Rom, *Twisted Mind*
- A-Link, *Voie Privée Du Bosquet*
