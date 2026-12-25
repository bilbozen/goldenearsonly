# Audiophile or Impostor?

**Can you hear quality, or are you just pretending?**

A blind listening test in the browser: find the uncompressed version of a track among its MP3 copies.

### [Play at goldenearsonly.fr](https://goldenearsonly.fr)

[![Audiophile or Impostor? A blind listening test by A-Link](site/static/preview.jpg)](https://goldenearsonly.fr)

## How to play

1. Choose your own track (WAV, FLAC or AIFF) or pick one of the three on the site.
2. Each round plays a 12-second clip in four versions, labelled A to D: the uncompressed WAV and MP3s at 320, 128 and 64 kbps.
3. Switch between them as often as you like, then lock in the one you think is the WAV.
4. After 5 rounds, compare your score with the other players and with pure luck (25%), and share it as an image.

Use headphones if you can. For a fair test, use a lossless file: a WAV converted from an MP3 has already lost the detail you are listening for.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `A` to `D`, or `1` to `4` | Listen to a version |
| `Space` | Play or pause |
| `Enter` | Lock in your answer, then go to the next round |

## How it works

Everything happens in the player's browser. The site is a folder of static files, `site/`, with no build step.

- **Making the versions.** For the player's own track, a Web Worker cuts a random clip for each round, encodes it to the three MP3 bitrates with [LAME](https://lame.sourceforge.io), then decodes them with [mpg123](https://www.mpg123.de), both compiled to WebAssembly. The built-in tracks are already encoded in `site/static/sample_mp3/`, so their rounds are only decoded and cut.
- **Any file size.** Only the clips being played are read from the file, so a long track takes no more memory than a short one.
- **Avoiding waits.** The next round is prepared while you listen.
- **Fair comparison.** The four versions are aligned to the sample and play at the same level.
- **Your track stays with you.** It is never uploaded. A curious player could find the answers with the browser's developer tools.

A small Python server (Flask) saves the answers and shows the statistics page. The game sends it a few hundred bytes per answer, and works without it: only the "All players" average is missing from the results.

## Run it locally

You need Python 3.

```bash
git clone https://github.com/bilbozen/goldenearsonly.git
cd goldenearsonly
python3 -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Then open http://localhost:8050.

### Configuration

Every setting is an optional environment variable.

| Variable | Purpose |
| --- | --- |
| `PORT` | Port used by `python app.py` (default: 8050) |
| `SECRET_KEY` | Signs the session cookie. Without it, a new key is generated at each start |
| `DATABASE_URL` | Postgres address, to keep results when the server restarts. Tables are created automatically |
| `STATS_PASSWORD` | Turns on the private statistics page at `/stats` |

With a database, the server stores the date of each game, which of the site's tracks was played, and each answer. It does not store player names, the players' own tracks or their file names.

### Deployment

**The game** can go on any static host. On [Cloudflare Pages](https://developers.cloudflare.com/pages/), connect the repository, leave the build command empty and set the build output directory to `site`. `_headers` and `_redirects` are read by Cloudflare.

**The results server** runs on [Render](https://render.com):

```bash
gunicorn --workers 1 --threads 8 --bind 0.0.0.0:8050 app:app
```

Keep a single worker: the average of all players is counted in the memory of one process. Its address is set at the top of `site/static/js/results.js`. The server also serves the game itself, which is handy for local use.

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
| `app.py` | Receives the answers, shows the statistics page |
| `storage.py` | Saves and reads results in Postgres |
| `templates/` | Statistics page |

## Credits

Made by A-Link: [Instagram](https://instagram.com/alink.wav), [Spotify](https://open.spotify.com/artist/7op6hbVUTqh0C6Z94E2EYk), [SoundCloud](https://soundcloud.com/a-linkk).

Built-in tracks:

- yAs x Dis-Louis, *Losing Control*
- CD Rom, *Twisted Mind*
- A-Link, *Voie Privée Du Bosquet*
