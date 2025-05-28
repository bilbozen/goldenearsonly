import os
import random
import uuid
from flask import Flask, request, render_template, send_from_directory, redirect, url_for, session, send_file

from pydub import AudioSegment
from werkzeug.utils import secure_filename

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
    segment_duration = 20 * 1000  # 20 secondes en ms

    if duration_ms > segment_duration:
        start = random.randint(0, duration_ms - segment_duration)
        audio = audio[start:start + segment_duration]
    else:
        # Si le fichier est trop court, on garde tout
        audio = audio

    mapping = {}  # ID aléatoire → vrai fichier

    # Original encodé en 320k mp3
    original_encoded = random_filename("mp3")
    original_path = os.path.join(app.config['UPLOAD_FOLDER'], original_encoded)
    audio.export(original_path, format="mp3", bitrate="320k")

    original_id = uuid.uuid4().hex
    mapping[original_id] = original_encoded
    session['original'] = original_id

    # Dégradations
    for br in BITRATES:
        fname = random_filename("mp3")
        audio.export(os.path.join(app.config['UPLOAD_FOLDER'], fname), format="mp3", bitrate=br)
        fid = uuid.uuid4().hex
        mapping[fid] = fname

    file_ids = list(mapping.keys())
    random.shuffle(file_ids)

    session['mapping'] = mapping
    session['files'] = file_ids

    return redirect(url_for('game'))

@app.route("/stream/<file_id>")
def stream_audio(file_id):
    mapping = session.get('mapping', {})
    filename = mapping.get(file_id)
    if not filename:
        return "Fichier introuvable", 404

    path = os.path.join(app.config['UPLOAD_FOLDER'], filename)

    # Envoie en streaming sans Content-Disposition
    return send_file(path, mimetype='audio/mpeg', as_attachment=False)

@app.route("/game")
def game():
    files = session.get('files', [])
    return render_template("game.html", files=files)

@app.route("/check/<filename>")
def check(filename):
    return (
        "🎉 Bravo ! C'était le fichier original."
        if filename == session.get('original')
        else "❌ Mauvais choix. Ce n'était pas le bon."
    )

@app.route("/static/uploads/<filename>")
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=port)
