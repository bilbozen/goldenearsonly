import os
import random
from flask import Flask, request, render_template, send_from_directory, redirect, url_for, session
from pydub import AudioSegment
from werkzeug.utils import secure_filename
from keep_alive import keep_alive

app = Flask(__name__)
app.secret_key = "supersecret"
UPLOAD_FOLDER = "static/uploads"
ALLOWED_EXTENSIONS = {'wav', 'flac', 'aiff'}
BITRATES = ['64k', '128k', '320k']

app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

port = int(os.environ.get("PORT", 8050))  # Render définit PORT, fallback en local


import uuid

def random_filename(extension):
    return f"{uuid.uuid4().hex}.{extension}"

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

@app.route("/", methods=['GET', 'POST'])
def index():
    if request.method == 'POST':
        file = request.files['file']
        if file and allowed_file(file.filename):
            original_ext = file.filename.rsplit('.', 1)[1].lower()
            raw_original_path = os.path.join(app.config['UPLOAD_FOLDER'], random_filename(original_ext))
            file.save(raw_original_path)

            audio = AudioSegment.from_file(raw_original_path)

            mapping = {}  # ID aléatoire → vrai fichier

            # Original encodé en 320k mp3
            original_encoded = random_filename("mp3")
            original_path = os.path.join(app.config['UPLOAD_FOLDER'], original_encoded)
            audio.export(original_path, format="mp3", bitrate="320k")

            original_id = uuid.uuid4().hex
            mapping[original_id] = original_encoded
            session['original'] = original_id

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
    return render_template("index.html")

@app.route("/audio/<file_id>")
def serve_audio(file_id):
    mapping = session.get('mapping', {})
    filename = mapping.get(file_id)
    if filename:
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename)
    return "Fichier introuvable", 404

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

keep_alive()
# @app.route('/ping')
# def ping():
#     return 'pong', 200

if __name__ == "__main__":
    
    app.run(host="0.0.0.0", port=port)
