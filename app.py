import os
import random
import uuid
from flask import Flask, request, render_template, send_from_directory, redirect, url_for, session, jsonify
from pydub import AudioSegment
from werkzeug.utils import secure_filename
import tempfile
import threading
import time
import requests
import subprocess
import functools

# Variable globale pour stocker la somme des scores
total_score = 0
total_rounds = 0
# fake
def mesurer_temps_execution(func):
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        debut = time.time()
        resultat = func(*args, **kwargs)
        fin = time.time()
        duree = fin - debut
        print(f"Temps d'exécution de '{func.__name__}': {duree:.4f} secondes")
        return resultat
    return wrapper

app = Flask(__name__)
app.secret_key = "supersecret"
UPLOAD_FOLDER = "static/uploads"
ALLOWED_EXTENSIONS = {'wav', 'flac', 'aiff'}
BITRATES = ['64k', '128k', '320k']

app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

port = int(os.environ.get("PORT", 8050))  # Render définit PORT, fallback en local

def random_filename(extension):
    return f"{uuid.uuid4().hex}.{extension}"

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

# Étape 1 : Upload rapide

@app.route("/", methods=['GET', 'POST'])
@mesurer_temps_execution
def index():
    if request.method == 'POST':
        uploaded_file = request.files.get('file')
        server_file = request.form.get('server_file')
    
        # Cas 1 : fichier uploadé
        if uploaded_file and uploaded_file.filename != '' and allowed_file(uploaded_file.filename):
            ext = uploaded_file.filename.rsplit('.', 1)[1].lower()
            raw_path = os.path.join(app.config['UPLOAD_FOLDER'], random_filename(ext))
            uploaded_file.save(raw_path)
            session['raw_audio'] = raw_path
            return redirect(url_for('processing'))
    
        # Cas 2 : fichier choisi dans la liste
        elif server_file:
            server_path = os.path.join('static/sample_audio', server_file)
            if os.path.exists(server_path):
                session['raw_audio'] = server_path
                return redirect(url_for('processing'))
            else:
                return "Erreur : le fichier sélectionné n'existe pas.", 400
    
        return "Veuillez uploader un fichier ou en sélectionner un.", 400
    
    return render_template("index.html")

# Étape 2 : Traitement après upload

@app.route("/processing")
@mesurer_temps_execution
def processing():
    t0 = time.time()
    raw_path = session.get("raw_audio")
    if not raw_path or not os.path.exists(raw_path):
        return "Erreur : fichier introuvable"

    # Obtenir la durée totale en secondes avec ffprobe
    def get_duration(filepath):
        result = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                filepath
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT
        )
        return float(result.stdout.strip())

    # Durée totale
    total_duration = get_duration(raw_path)
    segment_duration = 20  # en secondes

    # Si l'audio est plus long que 20s, choisir un point de départ aléatoire
    if total_duration > segment_duration:
        start = random.uniform(0, total_duration - segment_duration)
    else:
        start = 0.0

    # Utiliser ffmpeg pour extraire uniquement 20s à partir de start
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        segment_path = tmp.name

    subprocess.run([
        "ffmpeg", "-y",
        "-ss", str(start),
        "-t", str(segment_duration),
        "-i", raw_path,
        "-acodec", "pcm_s16le",
        "-ar", "44100",
        "-ac", "2",
        segment_path
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # Charger seulement le segment extrait
    audio = AudioSegment.from_file(segment_path)
    mapping = {}  # ID aléatoire → vrai fichier
    print("Chargement:", time.time() - t0)
    t1 = time.time()
    # Original encodé en wav (qualité "wav")
    original_encoded = random_filename("wav")
    original_path = os.path.join(app.config['UPLOAD_FOLDER'], original_encoded)
    audio.export(original_path, format="wav")

    original_id = uuid.uuid4().hex
    mapping[original_id] = {"filename": original_encoded, "bitrate": "🏆 wav 🏆"}
    session['original'] = original_id
    print("Export WAV:", time.time() - t1)
    t2 = time.time()
    # Dégradations mp3
    for br in BITRATES:
        fname = random_filename("mp3")
        audio.export(os.path.join(app.config['UPLOAD_FOLDER'], fname), format="mp3", bitrate=br)
        fid = uuid.uuid4().hex
        mapping[fid] = {"filename": fname, "bitrate": f"🎧 {br}"}

    file_ids = list(mapping.keys())
    random.shuffle(file_ids)
    print("Export mp3:", time.time() - t2)

    session['mapping'] = mapping
    session['files'] = file_ids

    return redirect(url_for('game'))


@app.route("/audio/<file_id>")
@mesurer_temps_execution
def serve_audio(file_id):
    mapping = session.get('mapping', {})
    fileinfo  = mapping.get(file_id)
    if fileinfo :
        filename = fileinfo["filename"]
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename)
    return "Fichier introuvable", 404


@app.route("/game")
@mesurer_temps_execution
def game():
    files = session.get('files', [])
    list_files = [
        files,
        random.sample(files, len(files)),
        random.sample(files, len(files)),
        random.sample(files, len(files)),
        random.sample(files, len(files)),
    ]
    # print(list_files)
    mapping = session.get('mapping', {})
    return render_template("game.html", files=list_files, mapping=mapping)

@app.route('/get-quality')
def get_quality():
    file_id = request.args.get('file_id')
    mapping = session.get('mapping', {})
    qualities = {file_id: file['bitrate'] for file_id, file in mapping.items()}
    quality = qualities.get(file_id, 'Qualité inconnue')
    return jsonify({'quality': quality})

@app.route("/check/<filename>")
def check(filename):
    return (
        "🎉 Bravo ! C'était le fichier original."
        if filename == session.get('original')
        else f"❌ Mauvais choix. Ce n'était pas le bon."
    )

@app.route('/submit-true', methods=['POST'])
def submit_true():
    # Traite ou stocke le score ici (session, base de données, etc.)
    global total_score
    global total_rounds
    total_rounds += 1
    total_score += 1
    return jsonify({'status': 'ok', 'total_score': 'total_score'})

@app.route('/submit-false', methods=['POST'])
def submit_false():
    # Traite ou stocke le score ici (session, base de données, etc.)
    global total_rounds
    total_rounds += 1
    return jsonify({'status': 'ok', 'total_score': 'total_rounds'})

@app.route("/static/uploads/<filename>")
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

@app.route('/get-total-score')
def get_total_score():
    global total_score
    global total_rounds
    return jsonify({'total_score': total_score,
                    'total_rounds': total_rounds})

def keep_awake():
    while True:
        try:
            time.sleep(14 * 60)  # toutes les 14 minutes
            url = "https://goldenearsonly.onrender.com/"  # remplace par l'URL de ton app
            print(f"Pinging {url} to keep awake")
            requests.get(url)
        except Exception as e:
            print(f"Erreur dans keep_awake: {e}")

# Lancer le keep-alive dans un thread séparé
threading.Thread(target=keep_awake, daemon=True).start()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=port)
