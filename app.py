import hmac, io, os, random, secrets, shutil, subprocess, tempfile, threading, time, wave
import numpy as np
import psycopg
import requests
from flask import Flask, abort, jsonify, make_response, redirect, render_template, request, send_file, session, url_for
import storage

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 150 * 1024 * 1024

# Adresse écrite sur l'image de score et dans le message partagé.
SITE = "goldenearsonly.fr"
# Mot de passe de /stats, à définir dans Render : le code est public.
STATS_PASSWORD = os.environ.get("STATS_PASSWORD", "").strip()
WRONG_PASSWORDS = []  # heures des derniers essais ratés
SAMPLES = "static/sample_audio"
# MP3 des morceaux du site, encodés une fois pour toutes et gardés dans le dépôt.
SAMPLES_MP3 = "sample_mp3"
WORK = tempfile.mkdtemp(prefix="goldenears_")
ROUNDS, SECONDS, RATE = 5, 12, 44100
QUALITIES = ["wav", "320k", "128k", "64k"]
# LAME baisse le volume à 95 % aux petits débits : on le remet au niveau du WAV pour un test équitable.
GAIN = {"128k": 1 / 0.95, "64k": 1 / 0.95}
# État gardé côté serveur : le cookie ne contient qu'un identifiant de partie.
GAMES = {}
STATS = {"total_score": 0, "total_rounds": 0}
LOCK = threading.Lock()
# Réveille la préparation des manches quand une partie arrive ou avance.
WAKE = threading.Condition()
# Son des morceaux du site, décodé dans chaque qualité : leurs manches se découpent sans ffmpeg.
SAMPLE_PCM = {}
SAMPLE_LOCK = threading.Lock()

def ffmpeg(*args):
    # délai maximum : un fichier qui bloque ffmpeg arrêterait la préparation pour tous les joueurs
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *args], check=True, timeout=120)

def duration(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                   "-of", "csv=p=0", path], timeout=60)
    return float(out)

def read_pcm(path):
    with wave.open(path, "rb") as w:
        return np.frombuffer(w.readframes(w.getnframes()), "<i2")

def blind(pcm, length):
    """Fichier WAV de même taille pour tous, plus un bruit inaudible (±1 LSB) unique par fichier."""
    out = np.zeros(length, "<i2")
    pcm = pcm[:length]
    out[:len(pcm)] = pcm
    np.clip(out, -32767, 32766, out=out)  # laisse la place du bruit
    out += np.random.default_rng().integers(-1, 2, length, dtype=np.int8)
    data = io.BytesIO()
    with wave.open(data, "wb") as w:
        w.setparams((2, 2, RATE, 0, "NONE", ""))
        w.writeframes(out)
    return data.getvalue()

def encode(source, wav, mp3s, *cut):
    # un seul ffmpeg pour tout encoder, un seul pour tout décoder : bien moins de calcul
    # -map 0:a:0 : le son seul, sans la pochette
    outputs = ["-map", "0:a:0", "-ac", "2", "-ar", str(RATE), "-c:a", "pcm_s16le", wav]
    for q, mp3 in mp3s.items():
        outputs += ["-map", "0:a:0", "-ac", "2", "-ar", str(RATE), "-sample_fmt", "s16p", "-b:a", q, mp3]
    ffmpeg(*cut, "-i", source, *outputs)

def decode(mp3s, folder):
    inputs, outputs = [], []
    for i, (q, mp3) in enumerate(mp3s.items()):
        inputs += ["-i", mp3]
        outputs += ["-map", str(i), "-af", f"volume={GAIN.get(q, 1)}", "-ar", str(RATE), "-c:a", "pcm_s16le",
                    os.path.join(folder, q + ".wav")]
    ffmpeg(*inputs, *outputs)

def new_clips():
    return {secrets.token_urlsafe(12): quality for quality in random.sample(QUALITIES, len(QUALITIES))}

def make_round(game):
    folder = game["dir"]
    start = random.uniform(0, max(0, game["duration"] - SECONDS))
    mp3s = {q: os.path.join(folder, q + ".mp3") for q in QUALITIES if q != "wav"}
    encode(game["source"], os.path.join(folder, "wav.wav"), mp3s, "-ss", str(start), "-t", str(SECONDS))
    game["step"] = 2
    decode(mp3s, folder)
    game["step"] = 3
    pcm = {q: read_pcm(os.path.join(folder, q + ".wav")) for q in QUALITIES}
    clips = new_clips()
    for token, quality in clips.items():
        with open(os.path.join(folder, token), "wb") as f:
            f.write(blind(pcm[quality], len(pcm["wav"])))
    return clips

def load_sample(name):
    """Son d'un morceau du site dans chaque qualité, décodé une seule fois.

    Un nouveau morceau est encodé ici au premier chargement : lancer l'app en local, puis ajouter
    ses MP3 au dépôt, évite de refaire ce calcul à chaque démarrage du site.
    """
    with SAMPLE_LOCK:
        if name not in SAMPLE_PCM:
            source, folder = os.path.join(SAMPLES, name), tempfile.mkdtemp(dir=WORK)
            store = os.path.join(SAMPLES_MP3, os.path.splitext(name)[0])
            mp3s = {q: os.path.join(store, q + ".mp3") for q in QUALITIES if q != "wav"}
            wav = os.path.join(folder, "wav.wav")
            try:
                if all(os.path.exists(mp3) for mp3 in mp3s.values()):
                    encode(source, wav, {})
                else:
                    os.makedirs(store, exist_ok=True)
                    encode(source, wav, mp3s)
                decode(mp3s, folder)
                SAMPLE_PCM[name] = {q: read_pcm(os.path.join(folder, q + ".wav")) for q in QUALITIES}
            finally:
                shutil.rmtree(folder, ignore_errors=True)
        return SAMPLE_PCM[name]

def load_samples():
    for name in sorted(os.listdir(SAMPLES)):
        try:
            load_sample(name)
        except Exception as error:
            print("load_samples:", error, flush=True)

def sample_clip(game, index, quality):
    pcm, frames = load_sample(game["sample"]), SECONDS * RATE
    total = len(pcm["wav"]) // 2
    first = int(game["starts"][index] * max(0, total - frames))
    return blind(pcm[quality][2 * first:2 * (first + frames)], 2 * min(frames, total))

def next_game():
    """La partie la plus pressée : celle dont le joueur a le moins de manches d'avance, puis la plus ancienne."""
    waiting = [g for g in list(GAMES.values()) if len(g["rounds"]) < ROUNDS and not g["failed"]]
    return min(waiting, key=lambda g: (len(g["rounds"]) - g["round"], g["since"]), default=None)

def prepare_rounds():
    """Prépare en arrière-plan, une à la fois, les manches des morceaux envoyés par les joueurs."""
    while True:
        with WAKE:
            while not (game := next_game()):
                WAKE.wait()
        try:
            clips = make_round(game)
        except Exception as error:
            print("prepare_rounds:", error)
            game["failed"] = True
            continue
        game["step"] = 0
        game["since"] = time.time()
        game["rounds"].append(clips)

def current_game():
    game = GAMES.get(session.get("game"))
    if not game:
        abort(410)
    game["seen"] = time.time()
    return game

def body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}

def cleanup():
    for key, game in list(GAMES.items()):
        if time.time() - game["seen"] > 3600:
            if game["dir"]:
                shutil.rmtree(game["dir"], ignore_errors=True)
            GAMES.pop(key, None)

@app.route("/", methods=["GET", "POST"])
def index():
    if request.method != "POST":  # GET, ou HEAD des outils de surveillance
        return render_template("index.html")
    cleanup()
    upload, chosen = request.files.get("file"), request.form.get("server_file")
    folder = sample = source = None
    length = 0
    if upload and upload.filename.lower().endswith((".wav", ".flac", ".aiff", ".aif")):
        folder = tempfile.mkdtemp(dir=WORK)
        source = os.path.join(folder, "source" + os.path.splitext(upload.filename)[1].lower())
        upload.save(source)
        try:
            length = duration(source)
        except (subprocess.SubprocessError, ValueError):
            shutil.rmtree(folder, ignore_errors=True)
            return "This file can't be read as audio. Try another one.", 400
    elif chosen and chosen in os.listdir(SAMPLES):
        sample = chosen
    else:
        return "Upload a WAV, FLAC or AIFF file, or pick a preloaded one.", 400
    session["game"] = key = secrets.token_urlsafe(16)
    # identifiant à part pour la base : celui du cookie donne accès à la partie
    saved_id = secrets.token_urlsafe(12)
    storage.save_game(saved_id, sample)
    now = time.time()
    game = {
        "id": saved_id, "dir": folder, "source": source, "duration": length, "sample": sample,
        "seen": now, "since": now, "round": 0, "score": 0,
        "rounds": [], "step": 0, "failed": False, "last_result": None, "picks": []
    }
    if sample:  # rien à calculer : toutes les manches sont prêtes tout de suite
        game["starts"] = [random.random() for _ in range(ROUNDS)]
        game["rounds"] = [new_clips() for _ in range(ROUNDS)]
    with WAKE:
        GAMES[key] = game
        WAKE.notify()
    return redirect(url_for("game"))

@app.route("/game")
def game():
    if session.get("game") not in GAMES:
        return redirect(url_for("index"))
    if GAMES[session["game"]]["round"] >= ROUNDS:  # partie finie, page rechargée
        return redirect(url_for("results"))
    return render_template("game.html", total=ROUNDS)

@app.post("/api/round")
def api_round():
    """Donne la manche en cours, ou une des suivantes pour la charger en avance."""
    game = current_game()
    current = game["round"] + 1
    number = body().get("number") or current
    if number not in range(current, ROUNDS + 1):
        abort(409)
    failed, rounds = game["failed"], game["rounds"]
    if len(rounds) < number:
        if failed:
            abort(500)
        # réponse immédiate : attendre ici bloquerait le serveur pour les autres joueurs
        step = game["step"] if len(rounds) == number - 1 else 0
        return jsonify(ready=False, step=step), 202
    return jsonify(ready=True, number=number, history=[pick == "wav" for pick in game["picks"]], clips=list(rounds[number - 1]))

@app.get("/api/clip/<token>")
def api_clip(token):
    game = current_game()
    index = next((i for i, clips in enumerate(game["rounds"]) if token in clips), None)
    if index is None:
        abort(404)
    if game["sample"]:
        response = make_response(sample_clip(game, index, game["rounds"][index][token]))
        response.mimetype = "application/octet-stream"
    else:
        response = send_file(os.path.join(game["dir"], token), mimetype="application/octet-stream")
    response.headers["Cache-Control"] = "no-store"
    return response

@app.post("/api/answer")
def api_answer():
    game = current_game()
    token = str(body().get("clip"))
    with LOCK:
        done, rounds = game["round"], game["rounds"]
        if done and token in rounds[done - 1]:  # réponse déjà reçue
            return jsonify(game["last_result"])
        if done >= len(rounds) or token not in rounds[done]:
            abort(409)
        clips = rounds[done]
        correct = clips[token] == "wav"
        game["score"] += correct
        game["picks"].append(clips[token])
        game["round"] += 1
        STATS["total_score"] += correct
        STATS["total_rounds"] += 1
        storage.save_answer(game["id"], game["round"], clips[token], correct)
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
        site=SITE,
    )

def stats_key():
    """Preuve de connexion gardée dans le cookie ; changer le mot de passe déconnecte tout le monde."""
    return hmac.new(app.secret_key.encode(), STATS_PASSWORD.encode(), "sha256").hexdigest()

def stats_page(state, code=200, **values):
    response = make_response(render_template("stats.html", state=state, **values), code)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Robots-Tag"] = "noindex"
    return response

@app.get("/stats")
def stats():
    if not STATS_PASSWORD:
        return stats_page("no_password")
    if not hmac.compare_digest(session.get("stats", ""), stats_key()):
        return stats_page("login")
    if not storage.URL:
        return stats_page("no_database")
    try:
        data = storage.read_stats(ROUNDS)
    except psycopg.Error as error:
        print(f"stats: {type(error).__name__}", flush=True)  # sans le détail, qui peut contenir l'adresse
        return stats_page("database_error", 503)
    if not data["summary"]["answers"]:
        return stats_page("empty")
    for track in data["tracks"]:
        track["name"] = os.path.splitext(track["track"])[0] if track["track"] else "Fichier du joueur"
    return stats_page("ready", qualities=QUALITIES, luck=100 / len(QUALITIES), data=data)

@app.post("/stats")
def stats_login():
    if not STATS_PASSWORD:
        return redirect(url_for("stats"))
    now = time.time()
    WRONG_PASSWORDS[:] = [t for t in WRONG_PASSWORDS if now - t < 600]
    if len(WRONG_PASSWORDS) >= 20:
        return stats_page("login", 429, error="Trop d'essais ratés. Réessaie dans 10 minutes.")
    if not hmac.compare_digest(request.form.get("password", "").strip().encode(), STATS_PASSWORD.encode()):
        WRONG_PASSWORDS.append(now)
        return stats_page("login", 401, error="Ce n'est pas le bon mot de passe.")
    session["stats"] = stats_key()
    return redirect(url_for("stats"))

@app.post("/stats/logout")
def stats_logout():
    session.pop("stats", None)
    return redirect(url_for("stats"))

def keep_awake():
    """Render endort le site après 15 min sans visite : il s'appelle lui-même par son adresse publique."""
    url = os.environ.get("RENDER_EXTERNAL_URL")  # fournie par Render, absente en local
    while url:
        time.sleep(10 * 60)
        try:
            requests.get(url, timeout=30)
        except requests.RequestException as error:
            print("keep_awake:", error)

def add_totals(score, rounds):
    """Ajoute aux moyennes les réponses des versions précédentes, gardées dans la base."""
    with LOCK:
        STATS["total_score"] += score
        STATS["total_rounds"] += rounds

BACKGROUND = threading.Event()

@app.before_request
def start_background():
    """Lance les fils d'arrière-plan à la première visite, dans le processus qui répond aux joueurs.

    Lancés dès l'import, ils resteraient dans le processus principal de gunicorn quand Render ajoute
    --preload : aucune manche ne serait préparée et aucune réponse gardée.
    """
    with LOCK:
        if BACKGROUND.is_set():
            return
        BACKGROUND.set()
    storage.start(add_totals)
    threading.Thread(target=keep_awake, daemon=True).start()
    threading.Thread(target=load_samples, daemon=True).start()
    threading.Thread(target=prepare_rounds, daemon=True).start()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8050)))
