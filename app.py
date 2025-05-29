import os
import random
import uuid
from flask import Flask, request, render_template, send_from_directory, redirect, url_for, session
from pydub import AudioSegment
from werkzeug.utils import secure_filename

import threading
import time
import requests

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
def index():
    if request.method == 'POST':
        file = request.files['file']
        if file and allowed_file(file.filename):
            ext = file.filename.rsplit('.', 1)[1].lower()
            raw_path = os.path.join(app.config['UPLOAD_FOLDER'], random_filename(ext))
            file.save(raw_path)
            session['raw_audio'] = raw_path
            return redirect(url_for('processing'))
    return render_template("index.html")

# Étape 2 : Traitement après upload
@app.route("/processing")
def processing():
    raw_path = session.get("raw_audio")
    if not raw_path or not os.path.exists(raw_path):
        return "Erreur : fichier introuvable"

    audio = AudioSegment.from_file(raw_path)
    duration_ms = len(audio)
    segment_duration = 20 * 1000

    if duration_ms > segment_duration:
        start = random.randint(0, duration_ms - segment_duration)
        audio = audio[start:start + segment_duration]
    # sinon on garde tout (le fichier fait moins de 20s)

    mapping = {}  # ID aléatoire → vrai fichier

    # Original encodé en wav (qualité "wav")
    original_encoded = random_filename("wav")
    original_path = os.path.join(app.config['UPLOAD_FOLDER'], original_encoded)
    audio.export(original_path, format="wav")

    original_id = uuid.uuid4().hex
    mapping[original_id] = {"filename": original_encoded, "bitrate": "wav"}
    session['original'] = original_id

    # Dégradations mp3
    for br in BITRATES:
        fname = random_filename("mp3")
        audio.export(os.path.join(app.config['UPLOAD_FOLDER'], fname), format="mp3", bitrate=br)
        fid = uuid.uuid4().hex
        mapping[fid] = {"filename": fname, "bitrate": br}

    file_ids = list(mapping.keys())
    random.shuffle(file_ids)

    session['mapping'] = mapping
    session['files'] = file_ids

    return redirect(url_for('game'))

@app.route("/audio/<file_id>")
def serve_audio(file_id):
    mapping = session.get('mapping', {})
    fileinfo  = mapping.get(file_id)
    if fileinfo :
        filename = fileinfo["filename"]
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename)
    return "Fichier introuvable", 404

@app.route("/game")
def game():
    files = session.get('files', [])
    mapping = session.get('mapping', {})
    return render_template("game.html", files=files, mapping=mapping)

@app.route("/check/<filename>")
def check(filename):
    return (
        "🎉 Bravo ! C'était le fichier original."
        if filename == session.get('original')
        else f"❌ Mauvais choix. Ce n'était pas le bon."
    )

@app.route("/static/uploads/<filename>")
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)



def keep_awake():
    while True:
        try:
            time.sleep(14 * 60)  # toutes les 14 minutes
            url = "https://audio-game.onrender.com/"  # remplace par l'URL de ton app
            print(f"Pinging {url} to keep awake")
            requests.get(url)
        except Exception as e:
            print(f"Erreur dans keep_awake: {e}")

# Lancer le keep-alive dans un thread séparé
threading.Thread(target=keep_awake, daemon=True).start()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=port)
