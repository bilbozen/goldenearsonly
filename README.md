# Audiophile or Impostor?

**Can you hear quality, or are you just pretending?**

A blind listening test in the browser: find the uncompressed version of a track among its MP3 copies.

### [Play at goldenearsonly.fr](https://goldenearsonly.fr)

[![Audiophile or Impostor? A blind listening test by A-Link](site/static/preview.jpg)](https://goldenearsonly.fr)

## How to play

1. Choose your own track (WAV, FLAC or AIFF) or pick one of the three on the site.
2. Each round plays a 12-second clip in four versions, labelled A to D: the uncompressed WAV and MP3s at 320, 128 and 64 kbps.
3. Switch between them as often as you like. Once you have heard each version for the full length of the clip, in one go or several, lock in the one you think is the WAV.
4. After 5 rounds, compare your score with the other players and with pure luck (25%), and share it as an image.

Use headphones if you can. For a fair test, use a lossless file: a WAV converted from an MP3 has already lost the detail you are listening for.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `A` to `D`, or `1` to `4` | Listen to a version |
| `Space` | Play or pause |
| `Enter` | Lock in your answer once all four are heard, then go to the next round |

## How it works

Everything happens in the player's browser. The site is a folder of static files, `site/`, with no build step.

- **Making the versions.** For the player's own track, a Web Worker cuts a random clip for each round, encodes it to the three MP3 bitrates with [LAME](https://lame.sourceforge.io), then decodes them with [mpg123](https://www.mpg123.de), both compiled to WebAssembly. The built-in tracks are already encoded in `site/static/sample_mp3/`, so their rounds are only decoded and cut.
- **Any file size.** Only the clips being played are read from the file, so a long track takes no more memory than a short one.
- **Avoiding waits.** The next round is prepared while you listen.
- **Fair comparison.** The four versions are aligned to the sample and play at the same level.
- **Your track stays with you.** It is never uploaded. A curious player could find the answers with the browser's developer tools.

Two small [Pages Functions](https://developers.cloudflare.com/pages/functions/) run next to the site, on the same address: one saves the answers in a [D1](https://developers.cloudflare.com/d1/) database, the other shows the private statistics page at `/stats`. The game sends a few hundred bytes per answer, and works without them: only the "All players" average is missing from the results.

## Run it locally

You need [Node.js](https://nodejs.org).

```bash
git clone https://github.com/bilbozen/goldenearsonly.git
cd goldenearsonly
npx wrangler pages dev site --d1 DB --binding STATS_PASSWORD=test
```

Then open http://localhost:8788. The database is a local file in `.wrangler/`.

## Deployment

The site runs on [Cloudflare Pages](https://developers.cloudflare.com/pages/). Connect the repository, leave the build command empty and set the build output directory to `site`. Then, in the project's settings:

| Setting | Name | Value |
| --- | --- | --- |
| Bindings, D1 database | `DB` | An empty D1 database. Tables are created automatically |
| Variables and Secrets | `STATS_PASSWORD` | Password of the `/stats` page |

Both are optional, and need a new deployment to take effect.

The database stores the date of each game, which of the site's tracks was played, and each answer. It does not store player names, the players' own tracks or their file names.

### Adding a built-in track

Put the WAV file in `site/static/sample_audio/`, add it to the list in `site/index.html`, then create its MP3 versions with [FFmpeg](https://ffmpeg.org/download.html) and commit everything:

```bash
name="Artist - Title"
mkdir -p "site/static/sample_mp3/$name"
for q in 320k 128k 64k; do
  ffmpeg -i "site/static/sample_audio/$name.wav" -ac 2 -ar 44100 -sample_fmt s16p -b:a $q "site/static/sample_mp3/$name/$q.mp3"
done
```

## Project structure

| Path | Contents |
| --- | --- |
| `site/index.html` | The whole game: home, rounds and results |
| `site/static/js/worker.js` | Audio processing |
| `site/static/js/sources.js` | Reads clips from WAV, AIFF and FLAC files |
| `site/static/js/` | The rest of the game logic, and the two codecs in `vendor/` |
| `site/static/` | Styles, fonts, images, the three built-in tracks and their MP3 versions |
| `functions/` | Addresses answered by code: `/api/answers` and `/stats` |
| `server/` | Database, login and statistics page used by `functions/` |

## Credits

Made by A-Link: [Instagram](https://instagram.com/alink.wav), [Spotify](https://open.spotify.com/artist/7op6hbVUTqh0C6Z94E2EYk), [SoundCloud](https://soundcloud.com/a-linkk).

Built-in tracks:

- yAs x Dis-Louis, *Losing Control*
- CD Rom, *Twisted Mind*
- A-Link, *Voie Privée Du Bosquet*
