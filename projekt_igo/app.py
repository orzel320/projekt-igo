import os
from datetime import datetime, timedelta
from flask import Flask, jsonify, request, render_template, session
from flask_pymongo import PyMongo
from flask_bcrypt import Bcrypt 
from bson.objectid import ObjectId
from werkzeug.utils import secure_filename
from dotenv import load_dotenv

# Wczytaj zmienne z pliku .env (przydatne lokalnie i w chmurze)
load_dotenv()

app = Flask(__name__)

# --- KONFIGURACJA ---
# Pobieramy dane z .env lub używamy domyślnych dla lokalnego testowania
app.config["MONGO_URI"] = os.environ.get("MONGO_URI", "mongodb://localhost:27017/igo_database")
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "bardzo_tajny_klucz_deweloperski")
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(minutes=30)

# Bezpieczeństwo sesji (w chmurze warto ustawić SESSION_COOKIE_SECURE na True jeśli masz HTTPS)
app.config["SESSION_COOKIE_HTTPONLY"] = True

# Konfiguracja uploadu zdjęć
UPLOAD_FOLDER = 'static/uploads'
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'webp'}
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER

# Upewnij się, że folder istnieje
os.makedirs(os.path.join(app.root_path, UPLOAD_FOLDER), exist_ok=True)

# Inicjalizacja
mongo = PyMongo(app)
bcrypt = Bcrypt(app)

# --- FUNKCJE POMOCNICZE ---
def allowed_file(filename):
    return '.' in filename and \
           filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

# --- ROUTING (Frontend) ---
@app.route('/')
def index():
    return render_template('index.html')

# --- API: GATUNKI ---
@app.route('/api/gatunki', methods=['GET'])
def get_gatunki():
    # Sortowanie alfabetyczne po nazwie polskiej
    gatunki = mongo.db.species.find().sort("name", 1)
    output = []
    for g in gatunki:
        output.append({
            "id": str(g['_id']),
            "nazwa": g['name'],
            "nazwa_lac": g.get('latin_name', ''),
            "kategoria": g.get('category', 'Inna') 
        })
    return jsonify(output)

# --- API: AUTORYZACJA ---
@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    email = data.get('email')
    password = data.get('password')
    
    if not email or not password:
        return jsonify({"error": "Podaj email i hasło"}), 400

    if mongo.db.users.find_one({"email": email}):
        return jsonify({"error": "Taki użytkownik już istnieje"}), 400

    hashed_password = bcrypt.generate_password_hash(password).decode('utf-8')

    mongo.db.users.insert_one({
        "email": email,
        "password": hashed_password,
        "role": "observer" # Domyślna rola
    })

    return jsonify({"message": "Rejestracja udana! Zaloguj się."}), 201

@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    email = data.get('email')
    password = data.get('password')

    user = mongo.db.users.find_one({"email": email})

    if user and bcrypt.check_password_hash(user['password'], password):
        session['user_id'] = str(user['_id'])
        session['role'] = user['role']
        session.permanent = True
        return jsonify({
            "message": "Zalogowano pomyślnie",
            "role": user['role'],
            "email": user['email']
        })
    
    return jsonify({"error": "Błędny email lub hasło"}), 401

@app.route('/api/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({"message": "Wylogowano"})

@app.route('/api/check_session', methods=['GET'])
def check_session():
    if 'user_id' in session:
        user = mongo.db.users.find_one({"_id": ObjectId(session['user_id'])})
        email = user['email'] if user else "Użytkownik"
        return jsonify({"logged_in": True, "role": session['role'], "email": email})
    return jsonify({"logged_in": False})

# --- API: ZGŁOSZENIA (CRUD) ---
@app.route('/api/zgloszenia', methods=['POST'])
def dodaj_zgloszenie():
    if 'user_id' not in session:
        return jsonify({"error": "Musisz być zalogowany!"}), 401

    if 'zdjecie' not in request.files:
        return jsonify({"error": "Brak zdjęcia!"}), 400
    
    file = request.files['zdjecie']
    if file.filename == '' or not allowed_file(file.filename):
        return jsonify({"error": "Nieprawidłowy plik (wymagany JPG/PNG/WEBP)"}), 400

    # Pobranie danych z formularza
    gatunek_id = request.form.get('gatunek_id')
    lat = request.form.get('lat')
    lon = request.form.get('lon')
    data_obs_str = request.form.get('data')

    if not all([gatunek_id, lat, lon, data_obs_str]):
         return jsonify({"error": "Brak wymaganych danych"}), 400

    # Walidacja danych
    try:
        lat_val = float(lat)
        lon_val = float(lon)
        # Przybliżone granice Polski
        if not (49.0 <= lat_val <= 55.0) or not (14.0 <= lon_val <= 25.0):
            return jsonify({"error": "Lokalizacja poza granicami Polski!"}), 400

        data_obs = datetime.strptime(data_obs_str, '%Y-%m-%d')
        if data_obs.year < 1900:
            return jsonify({"error": "Data nie może być starsza niż 1900 rok."}), 400
        if data_obs > datetime.now():
            return jsonify({"error": "Nie można zgłaszać obserwacji z przyszłości!"}), 400

    except ValueError:
        return jsonify({"error": "Błędny format danych liczbowych lub daty."}), 400

    # Zapis pliku
    filename = secure_filename(file.filename)
    # Dodajemy timestamp, aby uniknąć nadpisywania plików o tej samej nazwie
    unique_filename = f"{int(datetime.now().timestamp())}_{filename}"
    file_path = os.path.join(app.config['UPLOAD_FOLDER'], unique_filename)
    file.save(file_path)

    zgloszenie = {
        "user_id": ObjectId(session['user_id']),
        "species_id": ObjectId(gatunek_id),
        "date": data_obs_str,
        "location": {"lat": lat_val, "lon": lon_val},
        "photo_url": f"uploads/{unique_filename}",
        "status": "pending", # Domyślnie oczekuje na weryfikację
        "created_at": datetime.now()
    }
    
    mongo.db.sightings.insert_one(zgloszenie)

    return jsonify({"message": "Zgłoszenie wysłane! Oczekuje na weryfikację."}), 201

# --- API: PANEL EKSPERTA ---
@app.route('/api/admin/pending', methods=['GET'])
def get_pending_sightings():
    if 'role' not in session or session['role'] != 'expert':
        return jsonify({"error": "Brak uprawnień"}), 403

    zgloszenia = mongo.db.sightings.find({"status": "pending"})
    output = []
    
    for z in zgloszenia:
        gatunek = mongo.db.species.find_one({"_id": z['species_id']})
        nazwa_gatunku = gatunek['name'] if gatunek else "Nieznany"
        
        output.append({
            "id": str(z['_id']),
            "gatunek": nazwa_gatunku,
            "data": z['date'],
            "lat": z['location']['lat'],
            "lon": z['location']['lon'],
            "photo_url": z['photo_url']
        })
    return jsonify(output)

@app.route('/api/admin/decide', methods=['POST'])
def decide_sighting():
    if 'role' not in session or session['role'] != 'expert':
        return jsonify({"error": "Brak uprawnień"}), 403

    data = request.json
    sighting_id = data.get('id')
    decision = data.get('decision') 

    if decision == 'approved':
        mongo.db.sightings.update_one(
            {"_id": ObjectId(sighting_id)},
            {"$set": {"status": "approved"}}
        )
        return jsonify({"message": "Zgłoszenie zatwierdzone!"})

    elif decision == 'rejected':
        sighting = mongo.db.sightings.find_one({"_id": ObjectId(sighting_id)})
        if sighting:
            try:
                full_path = os.path.join(app.root_path, 'static', sighting['photo_url'])
                if os.path.exists(full_path):
                    os.remove(full_path)
            except Exception as e:
                print(f"Błąd usuwania pliku: {e}")

            mongo.db.sightings.delete_one({"_id": ObjectId(sighting_id)})
        return jsonify({"message": "Zgłoszenie odrzucone i usunięte trwale."})

    return jsonify({"error": "Błędna decyzja"}), 400

@app.route('/api/admin/delete/<id>', methods=['DELETE'])
def delete_approved(id):
    if 'role' not in session or session['role'] != 'expert':
        return jsonify({"error": "Brak uprawnień"}), 403

    sighting = mongo.db.sightings.find_one({"_id": ObjectId(id)})
    if sighting:
        try:
            full_path = os.path.join(app.root_path, 'static', sighting['photo_url'])
            if os.path.exists(full_path):
                os.remove(full_path)
        except Exception as e:
            print(f"Błąd pliku: {e}")

        mongo.db.sightings.delete_one({"_id": ObjectId(id)})
        return jsonify({"message": "Usunięto pomyślnie"})
    
    return jsonify({"error": "Nie znaleziono"}), 404

# --- API: DANE PUBLICZNE ---
@app.route('/api/sightings/approved', methods=['GET'])
def get_approved_sightings():
    # Pobieramy zatwierdzone zgłoszenia, sortując od najnowszych
    zgloszenia = mongo.db.sightings.find({"status": "approved"}).sort("date", -1)
    output = []
    
    for z in zgloszenia:
        gatunek = mongo.db.species.find_one({"_id": z['species_id']})
        nazwa_gatunku = gatunek['name'] if gatunek else "Nieznany gatunek"
        
        # Fallback na nazwę łacińską
        if gatunek and (not nazwa_gatunku or nazwa_gatunku.strip() == ""):
             nazwa_gatunku = gatunek.get('latin_name', 'Nieznany')
        
        output.append({
            "id": str(z['_id']),
            "gatunek": nazwa_gatunku,
            "data": z['date'],
            "lat": z['location']['lat'],
            "lon": z['location']['lon'],
            "photo_url": z['photo_url']
        })
    return jsonify(output)

# --- UTILS (DEV ONLY) ---
@app.route('/api/make_me_expert/<email>')
def make_expert(email):
    """
    UWAGA: Ten endpoint powinien być wyłączony na produkcji lub zabezpieczony silniejszym kluczem.
    Służy do szybkiego nadawania uprawnień w celach testowych.
    Użycie: /api/make_me_expert/adres@email.pl?key=admin123
    """
    secret_key = request.args.get('key')
    if secret_key != os.environ.get("ADMIN_SECRET", "admin123"):
        return jsonify({"error": "Brak autoryzacji"}), 403
        
    result = mongo.db.users.update_one(
        {"email": email},
        {"$set": {"role": "expert"}}
    )
    
    if result.modified_count > 0:
        return jsonify({"message": f"Użytkownik {email} jest teraz ekspertem!"})
    return jsonify({"message": "Użytkownik nie istnieje lub już jest ekspertem."})

if __name__ == '__main__':
    app.run(debug=True, port=5000)