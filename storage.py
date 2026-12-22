"""Garde les parties et les réponses dans une base Postgres, sans jamais faire attendre le joueur.

Tout passe par un fil en arrière-plan. Sans DATABASE_URL, ou si la base ne répond pas, le jeu
continue normalement ; les réponses en attente sont envoyées dès que la base revient.
"""
import atexit, os, queue, threading, time
import psycopg
from psycopg.rows import dict_row

URL = os.environ.get("DATABASE_URL", "").strip()
RETRY = 60  # secondes entre deux essais quand la base ne répond pas
PENDING = queue.Queue(maxsize=10000)  # au-delà, base en panne trop longtemps : on n'encombre pas la mémoire

SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id text PRIMARY KEY,
    track text,  -- morceau proposé par le site, vide si le joueur a envoyé le sien
    started_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS answers (
    game_id text NOT NULL,
    round smallint NOT NULL,
    picked text NOT NULL,  -- qualité choisie : wav, 320k, 128k ou 64k
    correct boolean NOT NULL,
    answered_at timestamptz NOT NULL,
    PRIMARY KEY (game_id, round)
);
"""
# ON CONFLICT : un envoi répété après une coupure ne compte pas deux fois.
GAME = "INSERT INTO games VALUES (%s, %s, to_timestamp(%s)) ON CONFLICT DO NOTHING"
ANSWER = "INSERT INTO answers VALUES (%s, %s, %s, %s, to_timestamp(%s)) ON CONFLICT DO NOTHING"
TOTALS = "SELECT count(*) FILTER (WHERE correct), count(*) FROM answers WHERE answered_at < to_timestamp(%s)"

# Page de statistiques. Les jours sont ceux de Paris, y compris les jours sans réponse.
SUMMARY = """
SELECT (SELECT count(*) FROM games) AS games,
       (SELECT count(*) FROM (SELECT 1 FROM answers GROUP BY game_id HAVING count(*) >= %s) AS f) AS finished,
       count(*) AS answers, count(*) FILTER (WHERE correct) AS correct
FROM answers
"""
BY_QUALITY = "SELECT picked, count(*) AS answers FROM answers GROUP BY picked"
BY_TRACK = """
SELECT g.track, count(*) AS answers, count(*) FILTER (WHERE a.correct) AS correct
FROM answers a JOIN games g ON g.id = a.game_id
GROUP BY g.track ORDER BY answers DESC, g.track
"""
BY_DAY = """
SELECT day::date AS day, count(a.game_id) AS answers
FROM generate_series((now() AT TIME ZONE 'Europe/Paris')::date - 29,
                     (now() AT TIME ZONE 'Europe/Paris')::date, interval '1 day') AS day
LEFT JOIN answers a ON (a.answered_at AT TIME ZONE 'Europe/Paris')::date = day::date
GROUP BY day ORDER BY day
"""

def save(sql, *values):
    if URL:
        try:
            PENDING.put_nowait((sql, (*values, time.time())))
        except queue.Full:
            pass

def save_game(game_id, track):
    save(GAME, game_id, track)

def save_answer(game_id, number, picked, correct):
    save(ANSWER, game_id, number, picked, correct)

def connect(timeout=15):
    # connexion courte, fermée après chaque envoi : la base gratuite peut se rendormir
    return psycopg.connect(URL, connect_timeout=timeout, tcp_user_timeout=30000, prepare_threshold=None)

def read_stats(rounds):
    """Chiffres de la page de statistiques. Lève psycopg.Error si la base ne répond pas."""
    # attente courte : pendant ce temps, le serveur ne répond pas aux joueurs
    with connect(timeout=5) as db:
        db.row_factory = dict_row
        db.execute("SET statement_timeout = '5s'")
        return {
            "summary": db.execute(SUMMARY, (rounds,)).fetchone(),
            "qualities": {row["picked"]: row["answers"] for row in db.execute(BY_QUALITY)},
            "tracks": db.execute(BY_TRACK).fetchall(),
            "days": db.execute(BY_DAY).fetchall(),
        }

def until_done(action):
    while True:
        try:
            return action()
        except psycopg.Error as error:
            # une adresse mal copiée serait répétée dans le message, avec son mot de passe
            detail = error if isinstance(error, psycopg.OperationalError) else "vérifier DATABASE_URL"
            print(f"storage: {type(error).__name__}: {detail}", flush=True)
            time.sleep(RETRY)

def write_loop(started, add_totals):
    def load():
        with connect() as db:
            db.execute(SCHEMA)
            # les réponses reçues depuis le démarrage sont déjà comptées en mémoire
            return db.execute(TOTALS, (started,)).fetchone()

    add_totals(*until_done(load))
    print("storage: base connectée", flush=True)
    while True:
        batch = [PENDING.get()]
        while len(batch) < 500 and not PENDING.empty():
            batch.append(PENDING.get())

        def write():
            with connect() as db:
                for sql, values in batch:
                    db.execute(sql, values)

        until_done(write)
        for _ in batch:
            PENDING.task_done()

def flush(timeout=10):
    """À l'arrêt du site (nouvelle version), laisse partir les dernières réponses."""
    limit = time.time() + timeout
    while PENDING.unfinished_tasks and time.time() < limit:
        time.sleep(0.05)

def start(add_totals):
    if not URL:
        print("storage: pas de DATABASE_URL, les résultats ne sont pas gardés", flush=True)
        return
    threading.Thread(target=write_loop, args=(time.time(), add_totals), daemon=True).start()
    atexit.register(flush)
