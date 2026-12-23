# Audiophile or Impostor?

**Can you hear quality, or are you just pretending?**

A blind listening test in the browser: find the uncompressed version of a track among its MP3 copies.

### [Play at goldenearsonly.fr](https://goldenearsonly.fr)

[![Audiophile or Impostor? A blind listening test by A-Link](static/preview.jpg)](https://goldenearsonly.fr)

## How to play

1. Upload your own track (WAV, FLAC or AIFF, up to 150 MB) or pick one of the three on the site.
2. Each round plays a 12-second clip in four versions, labelled A to D: the uncompressed WAV and MP3s at 320, 128 and 64 kbps.
3. Switch between them as often as you like, then lock in the one you think is the WAV.
4. After 5 rounds, compare your score with the other players and with pure luck (25%), and share it as an image.

Use headphones if you can. For a fair test, upload a lossless file: a WAV converted from an MP3 has already lost the detail you are listening for.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `A` to `D`, or `1` to `4` | Listen to a version |
| `Space` | Play or pause |
| `Enter` | Lock in your answer, then go to the next round |

## How it works

- **Making the versions.** For each round, FFmpeg cuts a random clip from the track, encodes it to the three MP3 bitrates, then decodes them back to WAV.
- **Keeping it blind.** All four files have the same format, the same size and a random name. A tiny layer of noise (±1 on the 16-bit scale) makes every file unique, so the browser's network tab doesn't reveal the answer.
- **Avoiding waits.** The server prepares the next rounds in the background, and the browser loads them while you listen.
- **Your uploads.** Uploaded tracks are only kept in temporary storage. Once a game has been idle for more than an hour, its files are deleted the next time someone starts a game.

The backend is Python with Flask and NumPy. The frontend is plain HTML, CSS and JavaScript, with the Web Audio API for playback and no build step.

## Run it locally

You need Python 3 and [FFmpeg](https://ffmpeg.org/download.html), with `ffmpeg` and `ffprobe` available on your `PATH`.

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
| `DATABASE_URL` | Postgres address, to keep results when the app restarts. Tables are created automatically |
| `STATS_PASSWORD` | Turns on the private statistics page at `/stats` |

With a database, the app stores the date of each game, which of the site's tracks was played, and each answer. It does not store player names, uploaded files or their file names.

### Deployment

The live site runs on [Render](https://render.com). To serve the app with Gunicorn:

```bash
gunicorn --workers 1 --threads 8 --bind 0.0.0.0:8050 app:app
```

Keep a single worker: games in progress live in the memory of one process, so a second worker would not find them.

## Project structure

| Path | Contents |
| --- | --- |
| `app.py` | Routes, audio processing and game logic |
| `storage.py` | Saves and reads results in Postgres |
| `templates/` | Home, game, results and statistics pages |
| `static/` | Styles, fonts, images and the three built-in tracks |

## Credits

Made by A-Link: [Instagram](https://instagram.com/alink.wav), [Spotify](https://open.spotify.com/artist/7op6hbVUTqh0C6Z94E2EYk), [SoundCloud](https://soundcloud.com/a-linkk).

Built-in tracks:

- yAs x Dis-Louis, *Losing Control*
- CD Rom, *Twisted Mind*
- A-Link, *Voie Privée Du Bosquet*
