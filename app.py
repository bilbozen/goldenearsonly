"""Garde les réponses des joueurs et affiche /stats. Le jeu lui-même est un site statique, dans site/."""
import hmac, os, re, secrets, threading, time
import psycopg
from flask import Flask, abort, jsonify, make_response, redirect, render_template, request, send_file, session, url_for
import storage

app = Flask(__name__, static_folder="site/static")
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024  # une partie tient en moins de 1 Ko

# Mot de passe de /stats, à définir dans Render : le code est public.
STATS_PASSWORD = os.environ.get("STATS_PASSWORD", "").strip()
WRONG_PASSWORDS = []  # heures des derniers essais ratés
SAMPLES = "site/static/sample_audio"
ROUNDS = 5
QUALITIES = ["wav", "320k", "128k", "64k"]
# Parties récentes : nombre de réponses déjà comptées pour chacune.
GAMES = {}
STATS = {"total_score": 0, "total_rounds": 0}
LOCK = threading.Lock()

def forget_old_games():
    now = time.time()
    for key, game in list(GAMES.items()):
        if now - game["seen"] > 3600:
            del GAMES[key]

@app.get("/")
def index():
    return send_file("site/index.html")

@app.get("/game")
@app.get("/results")
def old_pages():
    """Adresses de l'ancienne version du site."""
    return redirect("/")

@app.post("/api/answers")
def api_answers():
    """Reçoit une partie : { id, track, picks }, avec toutes les réponses données jusqu'ici.

    Le navigateur renvoie la partie entière à chaque réponse : seules les nouvelles sont comptées.
    """
    data = request.get_json(force=True, silent=True)
    if not isinstance(data, dict):
        abort(400)
    key, track, picks = data.get("id"), data.get("track"), data.get("picks")
    if not (isinstance(key, str) and re.fullmatch(r"[0-9a-f]{24}", key)
            and (track is None or isinstance(track, str) and track in os.listdir(SAMPLES))
            and isinstance(picks, list) and len(picks) <= ROUNDS and all(pick in QUALITIES for pick in picks)):
        abort(400)
    with LOCK:
        forget_old_games()
        if key not in GAMES:
            GAMES[key] = {"answers": 0}
            storage.save_game(key, track)
        game = GAMES[key]
        game["seen"] = time.time()
        for number in range(game["answers"], len(picks)):
            correct = picks[number] == "wav"
            STATS["total_score"] += correct
            STATS["total_rounds"] += 1
            storage.save_answer(key, number + 1, picks[number], correct)
        game["answers"] = max(game["answers"], len(picks))
        response = jsonify(STATS)
    # le site est sur un autre domaine que ce serveur
    response.headers["Access-Control-Allow-Origin"] = "*"
    return response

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

def add_totals(score, rounds):
    """Ajoute aux moyennes les réponses des versions précédentes, gardées dans la base."""
    with LOCK:
        STATS["total_score"] += score
        STATS["total_rounds"] += rounds

BACKGROUND = threading.Event()

@app.before_request
def start_background():
    """Lance le fil de sauvegarde à la première visite, dans le processus qui répond aux joueurs.

    Lancé dès l'import, il resterait dans le processus principal de gunicorn quand Render ajoute
    --preload : aucune réponse ne serait gardée.
    """
    with LOCK:
        if BACKGROUND.is_set():
            return
        BACKGROUND.set()
    storage.start(add_totals)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8050)))
