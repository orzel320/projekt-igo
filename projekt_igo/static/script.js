// --- ZMIENNE UI ---
let CURRENT_ROLE = '';
const authPanel = document.getElementById('login-forms');
const userInfo = document.getElementById('user-info');
const observerPanel = document.getElementById('panel-obserwatora');
const expertPanel = document.getElementById('panel-eksperta');

// --- SYSTEM POWIADOMIEŃ (Toast) ---
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerText = message;
    
    container.appendChild(toast);
    
    // Usuń po 3 sekundach
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 500);
    }, 3000);
}

// --- FUNKCJE POMOCNICZE UI ---

function updateUI(isLoggedIn, role = '', email = '') {
    CURRENT_ROLE = role;
    
    if (isLoggedIn) {
        authPanel.style.display = 'none';
        userInfo.style.display = 'block';
        document.getElementById('user-email-display').textContent = email || 'Użytkownik';
        document.getElementById('user-role-display').textContent = role === 'expert' ? 'Ekspert' : 'Obserwator';
        
        if (role === 'observer') {
            observerPanel.style.display = 'block';
            expertPanel.style.display = 'none';
            loadGatunkiDoFormularza();
        } 
        else if (role === 'expert') {
            observerPanel.style.display = 'block';
            expertPanel.style.display = 'block';
            loadGatunkiDoFormularza();
            loadPendingSightings();
        }
        loadApprovedSightings();
    } else {
        expertPanel.style.display = 'none';
        authPanel.style.display = 'block';
        userInfo.style.display = 'none';
        observerPanel.style.display = 'none';
        // Również ładujemy listę publiczną dla niezalogowanych
        loadApprovedSightings();
    }
}

// 1. Sprawdź sesję
function checkSession() {
    fetch('/api/check_session')
        .then(res => res.json())
        .then(data => {
            if (data.logged_in) {
                updateUI(true, data.role, data.email); 
            } else {
                updateUI(false);
            }
        })
        .catch(err => console.error("Błąd sesji:", err));
}

// 2. Rejestracja
document.getElementById('btn-register').addEventListener('click', () => {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
    })
    .then(res => res.json())
    .then(data => {
        if(data.error) showToast(data.error, 'error');
        else showToast(data.message, 'success');
    });
});

// 3. Logowanie
document.getElementById('btn-login').addEventListener('click', () => {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
    })
    .then(res => {
        if (res.ok) return res.json();
        throw new Error('Błędny login lub hasło');
    })
    .then(data => {
        showToast(data.message, 'success');
        updateUI(true, data.role, data.email);
    })
    .catch(err => showToast(err.message, 'error'));
});

// 4. Wylogowanie
document.getElementById('btn-logout').addEventListener('click', () => {
    fetch('/api/logout', { method: 'POST' })
        .then(() => {
            showToast("Wylogowano", 'info');
            updateUI(false);
        });
});

const btnRefresh = document.getElementById('btn-refresh-pending');
if(btnRefresh) {
    btnRefresh.addEventListener('click', () => {
        loadPendingSightings();
        showToast('Lista zgłoszeń odświeżona', 'info');
    });
}

// 5. Pobieranie gatunków (Katalog)
function loadGatunki() {
    fetch('/api/gatunki')
        .then(res => res.json())
        .then(data => {
            const container = document.getElementById('gatunki-container');
            container.innerHTML = '';
            
            data.forEach(g => {
                const li = document.createElement('li');
                
                // Logika nazw
                let mainName = g.nazwa;
                let subName = g.nazwa_lac ? `<i>(${g.nazwa_lac})</i>` : '';

                if (!mainName || mainName.trim() === "") {
                    mainName = `<i>${g.nazwa_lac || "Nieznany"}</i>`;
                    subName = '';
                }
                
                li.style.padding = "10px 0";
                li.style.borderBottom = "1px solid #eee";
                
                li.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span><strong>${mainName}</strong> ${subName}</span>
                        <span class="badge-category">${g.kategoria}</span>
                    </div>
                `;
                container.appendChild(li);
            });
        })
        .catch(err => console.error("Błąd ładowania gatunków:", err));
}

// 6. Ładowanie do formularza
function loadGatunkiDoFormularza() {
    const select = document.getElementById('select-gatunek');
    select.innerHTML = '<option value="" disabled selected>-- Wybierz gatunek --</option>';

    fetch('/api/gatunki')
        .then(res => res.json())
        .then(data => {
            data.sort((a, b) => (a.nazwa || "").localeCompare(b.nazwa || ""));
            data.forEach(g => {
                const option = document.createElement('option');
                option.value = g.id;
                let displayName = g.nazwa || g.nazwa_lac;
                if (g.nazwa && g.nazwa_lac) displayName += ` (${g.nazwa_lac})`;
                option.textContent = displayName || "Nieznany gatunek";
                select.appendChild(option);
            });
        });
}

// 7. Geolokalizacja + Integracja z Mapą
document.getElementById('btn-geo').addEventListener('click', () => {
    if (!navigator.geolocation) {
        showToast("Brak obsługi geolokalizacji.", 'error');
        return;
    }
    const btn = document.getElementById('btn-geo');
    const originalText = btn.textContent;
    btn.textContent = "Pobieranie...";
    
    navigator.geolocation.getCurrentPosition(
        (position) => {
            const lat = position.coords.latitude;
            const lon = position.coords.longitude;
            
            // Aktualizujemy inputy I mapę
            updateMarker(lat, lon);
            
            // Zbliżamy mapę do użytkownika
            if(map) map.setView([lat, lon], 15);

            btn.textContent = originalText;
            showToast("Lokalizacja pobrana!", 'success');
        },
        () => {
            showToast("Nie udało się pobrać lokalizacji.", 'error');
            btn.textContent = originalText;
        }
    );
});

// 8. Wysyłanie zgłoszenia
document.getElementById('form-zgloszenie').addEventListener('submit', (e) => {
    e.preventDefault();

    const lat = parseFloat(document.getElementById('input-lat').value);
    const lon = parseFloat(document.getElementById('input-lon').value);
    const dateVal = new Date(document.getElementById('input-data').value);
    const now = new Date();
    // Resetujemy czas, aby porównywać tylko daty
    now.setHours(23, 59, 59, 999); 

    if (lat < 49 || lat > 55 || lon < 14 || lon > 25) {
        showToast("Błąd: Współrzędne wskazują lokalizację poza Polską!", 'error');
        return;
    }
    if (dateVal > now) {
        showToast("Błąd: Data z przyszłości.", 'error');
        return;
    }

    const formData = new FormData();
    formData.append('gatunek_id', document.getElementById('select-gatunek').value);
    formData.append('data', document.getElementById('input-data').value);
    formData.append('lat', document.getElementById('input-lat').value);
    formData.append('lon', document.getElementById('input-lon').value);
    formData.append('zdjecie', document.getElementById('input-foto').files[0]);

    fetch('/api/zgloszenia', {
        method: 'POST',
        body: formData
    })
    .then(res => res.json())
    .then(data => {
        if (data.message) {
            showToast(data.message, 'success');
            document.getElementById('form-zgloszenie').reset();
            if (typeof resetUploadLabel === 'function') resetUploadLabel();
        } else {
            showToast("Błąd: " + data.error, 'error');
        }
    })
    .catch(err => console.error(err));
});

// 9. Panel Eksperta
function loadPendingSightings() {
    const tbody = document.getElementById('lista-weryfikacji');
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">Ładowanie...</td></tr>';

    fetch('/api/admin/pending')
        .then(res => {
            if (res.status === 403) throw new Error("Brak uprawnień");
            return res.json();
        })
        .then(data => {
            tbody.innerHTML = '';
            if (data.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">Brak zgłoszeń do weryfikacji.</td></tr>';
                return;
            }

            data.forEach(item => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td style="text-align: center;">
                        <a href="/static/${item.photo_url}" target="_blank">
                            <img src="/static/${item.photo_url}" alt="Foto" style="height: 60px; width: auto; border-radius: 4px;">
                        </a>
                    </td>
                    <td><b>${item.gatunek}</b></td>
                    <td>
                        <small>${item.data}</small><br>
                        <span style="font-size:0.8em; color:#555;">${item.lat}, ${item.lon}</span>
                    </td>
                    <td style="text-align: center;">
                        <button onclick="decide('${item.id}', 'approved')" class="btn-approve">✔</button>
                        <button onclick="decide('${item.id}', 'rejected')" class="btn-reject">✖</button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        })
        .catch(err => console.error(err));
}

// Decyzja Eksperta (Zatwierdź/Odrzuć)
window.decide = function(id, decision) {
    const actionText = decision === 'approved' ? 'zatwierdzić' : 'odrzucić';
    
    showConfirm(`Czy na pewno chcesz ${actionText} to zgłoszenie?`, () => {
        // Ten kod wykona się TYLKO jeśli użytkownik kliknie "Potwierdź" w modalu
        fetch('/api/admin/decide', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id, decision: decision })
        })
        .then(res => res.json())
        .then(data => {
            showToast(data.message, decision === 'approved' ? 'success' : 'info');
            loadPendingSightings(); 
            loadApprovedSightings();
        });
    });
};

// Usuwanie (Admin)
window.deleteApproved = function(id) {
    showConfirm("Czy na pewno trwale usunąć ten wpis? Tej operacji nie można cofnąć.", () => {
        fetch(`/api/admin/delete/${id}`, { method: 'DELETE' })
            .then(res => {
                if(res.ok) {
                    showToast("Usunięto wpis.", 'success');
                    loadApprovedSightings();
                } else {
                    res.json().then(d => showToast("Błąd: " + d.error, 'error'));
                }
            })
            .catch(err => showToast("Błąd sieci", 'error'));
    });
}

// 10. Lista Zatwierdzonych
function loadApprovedSightings() {
    const container = document.getElementById('approved-container');
    // Nie czyścimy "Ładowanie..." od razu, żeby nie migało przy odświeżaniu w tle,
    // ale przy pierwszym loadzie warto.
    if(container.children.length === 0) container.innerHTML = '<p>Ładowanie danych...</p>';

    fetch('/api/sightings/approved')
        .then(res => res.json())
        .then(data => {
            container.innerHTML = '';
            
            if (data.length === 0) {
                container.innerHTML = '<p>Brak potwierdzonych obserwacji.</p>';
                return;
            }

            data.forEach(item => {
                const card = document.createElement('div');
                card.className = "sighting-card"; 
                
                let deleteBtn = '';
                if (CURRENT_ROLE === 'expert' && item.id) {
                    deleteBtn = `<button onclick="deleteApproved('${item.id}')" class="btn-delete">🗑️ Usuń wpis</button>`;
                }

                card.innerHTML = `
                <div class="card-img" 
                    style="background-image: url('/static/${item.photo_url}');"
                    onclick="openLightbox('/static/${item.photo_url}')"
                    title="Kliknij, aby powiększyć">
                </div>
                <div class="card-content">
                    <h3>${item.gatunek}</h3>
                    <p class="meta">
                        📅 ${item.data}<br>
                        📍 ${item.lat}, ${item.lon}
                    </p>
                    ${deleteBtn}
                </div>
            `;
            container.appendChild(card);
            });
        })
        .catch(err => console.error(err));
}

// --- LIGHTBOX (POWIĘKSZANIE ZDJĘĆ) ---
function openLightbox(url) {
    const modal = document.getElementById('lightbox-modal');
    const img = document.getElementById('lightbox-img');
    img.src = url;
    modal.style.display = 'flex'; // Pokaż modal
}

function closeLightbox() {
    const modal = document.getElementById('lightbox-modal');
    modal.style.display = 'none'; // Ukryj modal
}

// --- OBSŁUGA MAPY (Leaflet.js) ---
let map, marker;

function initMap() {
    // 1. Inicjalizacja mapy (środek Polski: 52.0, 19.0, zoom 6)
    // Sprawdzamy czy kontener istnieje
    if (!document.getElementById('map-picker')) return;

    map = L.map('map-picker').setView([52.0693, 19.4803], 6);

    // 2. Warstwa kafelków (OpenStreetMap)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
    }).addTo(map);

    // 3. Kliknięcie na mapę = ustawienie markera
    map.on('click', function(e) {
        updateMarker(e.latlng.lat, e.latlng.lng);
    });

    // 4. Fix na szare kafelki (gdy mapa ładuje się w ukrytym divie)
    // Obserwujemy czy panel obserwatora stał się widoczny
    const observerPanel = document.getElementById('panel-obserwatora');
    const observer = new MutationObserver(function(mutations) {
        mutations.forEach(function(mutation) {
            if (mutation.attributeName === 'style' && observerPanel.style.display !== 'none') {
                setTimeout(() => { map.invalidateSize(); }, 100);
            }
        });
    });
    observer.observe(observerPanel, { attributes: true });
}

// Funkcja aktualizująca marker i inputy
function updateMarker(lat, lng) {
    // Aktualizacja inputów
    document.getElementById('input-lat').value = lat.toFixed(6);
    document.getElementById('input-lon').value = lng.toFixed(6);

    // Aktualizacja wizualna na mapie
    if (marker) {
        marker.setLatLng([lat, lng]);
    } else {
        marker = L.marker([lat, lng], { draggable: true }).addTo(map);
        
        // Obsługa przeciągania markera
        marker.on('dragend', function(e) {
            const position = marker.getLatLng();
            document.getElementById('input-lat').value = position.lat.toFixed(6);
            document.getElementById('input-lon').value = position.lng.toFixed(6);
        });
    }
}

// --- OBSŁUGA PODGLĄDU ZDJĘCIA W FORMULARZU ---
const fileInput = document.getElementById('input-foto');
const fileLabel = document.querySelector('.custom-file-upload');

if (fileInput && fileLabel) {
    fileInput.addEventListener('change', function(e) {
        const file = e.target.files[0];
        
        if (file) {

            // 1. Sprawdzanie czy to na pewno obrazek
            const validTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
            const fileName = file.name.toLowerCase();
            const isImageExtension = fileName.endsWith('.jpg') || fileName.endsWith('.jpeg') || 
                                     fileName.endsWith('.png') || fileName.endsWith('.gif');

            if (!file.type.startsWith('image/') && !isImageExtension) {
                showToast('Błąd: Proszę wybrać plik graficzny (JPG, PNG).', 'error');
                this.value = ''; // Reset inputa
                resetUploadLabel();
                return;
            }

            // 2. Czytnik plików do stworzenia podglądu
            const reader = new FileReader();
            
            reader.onload = function(e) {
                // Podmieniamy zawartość etykiety na obrazek + nazwę
                fileLabel.innerHTML = `
                    <img src="${e.target.result}" class="preview-thumb" alt="Podgląd">
                    <div class="file-info">
                        <strong>Wybrano:</strong> ${file.name}
                        <br><small>(Kliknij, aby zmienić)</small>
                    </div>
                `;
                // Dodajemy klasę, żeby zmienić styl (np. ramkę na zieloną)
                fileLabel.classList.add('file-selected');
            };
            
            reader.readAsDataURL(file);
        } else {
            // Jeśli użytkownik anulował wybór, wracamy do stanu początkowego
            resetUploadLabel();
        }
    });
}

// Funkcja resetująca wygląd uploadu (przyda się też po wysłaniu zgłoszenia!)
function resetUploadLabel() {
    if (!fileLabel) return;
    fileLabel.innerHTML = '📷 Kliknij, aby dodać zdjęcie dowodowe';
    fileLabel.classList.remove('file-selected');
}

// --- WŁASNY MODAL POTWIERDZEŃ ---
let confirmCallback = null; 

function showConfirm(message, callback) {
    const modal = document.getElementById('confirm-modal');
    if(!modal) return;
    
    document.getElementById('confirm-message').textContent = message;
    confirmCallback = callback;
    modal.style.display = 'flex';
}

function closeConfirm() {
    const modal = document.getElementById('confirm-modal');
    if(modal) modal.style.display = 'none';
    confirmCallback = null;
}

// --- START APLIKACJI I OBSŁUGA MODALI ---
document.addEventListener('DOMContentLoaded', () => {
    // A. Inicjalizacja danych startowych
    loadApprovedSightings();
    checkSession();
    loadGatunki();
    initMap();

    // B. Obsługa przycisków w modalu (Teraz mamy pewność, że HTML już istnieje)
    const btnYes = document.getElementById('btn-confirm-yes');
    const btnNo = document.getElementById('btn-confirm-no');
    const modalOverlay = document.getElementById('confirm-modal');

    if (btnYes) {
        btnYes.addEventListener('click', () => {
            if (confirmCallback) confirmCallback(); 
            closeConfirm();
        });
    } else {
        console.error("Błąd: Nie znaleziono przycisku btn-confirm-yes");
    }

    if (btnNo) {
        btnNo.addEventListener('click', closeConfirm);
    }

    if (modalOverlay) {
        modalOverlay.addEventListener('click', (e) => {
            if (e.target.id === 'confirm-modal') closeConfirm();
        });
    }
});