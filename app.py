import os, random, secrets, shutil, subprocess, tempfile, threading, time, wave
from array import array
import requests
from flask import Flask, abort, jsonify, redirect, render_template, request, send_file, session, url_for

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 150 * 1024 * 1024

SAMPLES = "static/sample_audio"
WORK = tempfile.mkdtemp(prefix="goldenears_")
ROUNDS, SECONDS, RATE = 5, 12, 44100
QUALITIES = ["wav", "320k", "128k", "64k"]
# État gardé côté serveur : le cookie ne contient qu'un identifiant de partie.
GAMES = {}
STATS = {"total_score": 0, "total_rounds": 0}
LOCK = threading.Lock()

def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)

def duration(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                   "-of", "csv=p=0", path])
    return float(out)

def read_pcm(path):
    with wave.open(path, "rb") as w:
        return array("h", w.readframes(w.getnframes()))

def write_blind(pcm, length, path):
    """Même taille pour tous, plus un bruit inaudible (±1 LSB) unique par fichier."""
    pcm = pcm[:length]
    pcm.extend([0] * (length - len(pcm)))
    noise = os.urandom(length)
    out = array("h", (max(-32768, min(32767, s + n % 3 - 1)) for s, n in zip(pcm, noise)))
    with wave.open(path, "wb") as w:
        w.setparams((2, 2, RATE, 0, "NONE", ""))
        w.writeframes(out.tobytes())

def make_round(game):
    folder = game["dir"]
    start = random.uniform(0, max(0, game["duration"] - SECONDS))
    ref = os.path.join(folder, "ref.wav")
    ffmpeg("-ss", str(start), "-t", str(SECONDS), "-i", game["source"],
           "-ac", "2", "-ar", str(RATE), "-c:a", "pcm_s16le", ref)
    length = len(read_pcm(ref))
    clips = {}
    for quality in random.sample(QUALITIES, len(QUALITIES)):
        path = ref
        if quality != "wav":
            mp3, path = os.path.join(folder, "tmp.mp3"), os.path.join(folder, "dec.wav")
            ffmpeg("-i", ref, "-b:a", quality, mp3)
            ffmpeg("-i", mp3, "-ar", str(RATE), "-c:a", "pcm_s16le", path)
        token = secrets.token_urlsafe(12)
        write_blind(read_pcm(path), length, os.path.join(folder, token))
        clips[token] = quality
    return clips

def current_game():
    game = GAMES.get(session.get("game"))
    if not game:
        abort(410)
    return game

def cleanup():
    for key, game in list(GAMES.items()):
        if time.time() - game["created"] > 3600:
            shutil.rmtree(game["dir"], ignore_errors=True)
            GAMES.pop(key, None)

@app.route("/", methods=["GET", "POST"])
def index():
    if request.method == "GET":
        return render_template("index.html")
    cleanup()
    upload, chosen = request.files.get("file"), request.form.get("server_file")
    folder = tempfile.mkdtemp(dir=WORK)
    if upload and upload.filename.lower().endswith((".wav", ".flac", ".aiff")):
        source = os.path.join(folder, "source" + os.path.splitext(upload.filename)[1].lower())
        upload.save(source)
    elif chosen and chosen in os.listdir(SAMPLES):
        source = os.path.join(SAMPLES, chosen)
    else:
        return "Upload a WAV, FLAC or AIFF file, or pick a preloaded one.", 400
    try:
        length = duration(source)
    except (subprocess.CalledProcessError, ValueError):
        return "This file can't be read as audio. Try another one.", 400
    session["game"] = key = secrets.token_urlsafe(16)
    GAMES[key] = {
        "dir": folder, "source": source, "duration": length,
        "created": time.time(), "round": 0, "score": 0,
        "clips": None, "last_clips": None, "last_result": None, "picks": []
    }
    return redirect(url_for("game"))

@app.route("/game")
def game():
    if session.get("game") not in GAMES:
        return redirect(url_for("index"))
    return render_template("game.html", total=ROUNDS)

@app.post("/api/round")
def api_round():
    game = current_game()
    with LOCK:
        if game["round"] >= ROUNDS:
            abort(409)
        if game["clips"] is None:  # recharger la page ne régénère pas la manche
            game["clips"] = make_round(game)
    return jsonify(number=game["round"] + 1, score=game["score"],
                   clips=list(game["clips"]))

@app.get("/api/clip/<token>")
def api_clip(token):
    game = current_game()
    allowed = (game["clips"] or {}) | (game["last_clips"] or {})
    if token not in allowed:
        abort(404)
    response = send_file(os.path.join(game["dir"], token), mimetype="application/octet-stream")
    response.headers["Cache-Control"] = "no-store"
    return response

@app.post("/api/answer")
def api_answer():
    game = current_game()
    token = (request.get_json(silent=True) or {}).get("clip")
    with LOCK:
        clips = game["clips"]
        if not clips:
            if game["last_clips"] and token in game["last_clips"]:
                return jsonify(game["last_result"])
            abort(409)
        if token not in clips:
            abort(409)
        correct = clips[token] == "wav"
        game["score"] += correct
        game["picks"].append(clips[token])
        game["round"] += 1
        game["last_clips"] = clips
        game["clips"] = None
        STATS["total_score"] += correct
        STATS["total_rounds"] += 1
        result = {
            "correct": correct,
            "picked": token,
            "qualities": clips,
            "score": game["score"],
            "done": game["round"] >= ROUNDS,
            "stats": dict(STATS),
        }
        game["last_result"] = result
    return jsonify(result)

@app.route("/results")
def results():
    game = GAMES.get(session.get("game"))
    if not game or game["round"] < ROUNDS:
        return redirect(url_for("game"))
    rounds = STATS["total_rounds"]
    success_rate = round(100 * game["score"] / ROUNDS) if ROUNDS else 0
    average = round(100 * STATS["total_score"] / rounds) if rounds else 0
    return render_template(
        "results.html",
        score=game["score"],
        total=ROUNDS,
        picks=game["picks"],
        success_rate=success_rate,
        average=average,
        luck=round(100 / len(QUALITIES)),
    )

def keep_awake():
    while True:
        time.sleep(14 * 60)
        try:
            requests.get("https://onrender.com", timeout=30)
        except requests.RequestException as error:
            print("keep_awake:", error)

threading.Thread(target=keep_awake, daemon=True).start()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8050)))
