# Tamagotchi Virtual Pet

Aplicație unde proprietarii ("pet owners") își îngrijesc animăluții virtuali. Are **frontend** (React + Vite), **API** (Node.js + Express) și **bază de date** (SQLite).

## Cum se pornește

```bash
npm run build   # construiește interfața
npm start       # pornește serverul pe http://localhost:4000
```

Pentru dezvoltare (două terminale): `cd backend && npm start` și `cd frontend && npm run dev` (http://localhost:5173).

## Cerințele din specificație

| Cerință | Cum este îndeplinită |
|---|---|
| Resursa: animăluț Tamagotchi; utilizatori: proprietari cu mai multe animăluți | tabelele `owners` și `pets`; un proprietar poate adăuga oricâți animăluți |
| Autentificare | utilizator + parolă (hash `scrypt`), token semnat cu expirare |
| Persistență: UUID, vârstă, foame, apă, energie | tabela `pets` (id UUID, age, food, water, energy + fericire, mizerie, boală etc.) |
| Timpul modifică statisticile | simulare pe server, în fiecare secundă; vârsta crește doar când foamea și apa nu sunt mici |
| Statistici 0–10, cel puțin o relație între ele | valori 0–10; foamea și apa limitează energia maximă la somn; foamea/apa/energia/fericirea 0 duc la moarte |
| Accelerarea timpului | butoanele x1 / x10 / x50 |
| Hrănire și apă din interfață, vizualizarea statisticilor | butoanele „Hrănește” și „Apă”, bare de statistici cu procente |
| Imaginea animăluțului, text cu statistici și vârstă, butoane | avatar SVG (4 tipuri, 5 stadii), statistici în procente, vârsta în titlu, butoane |
| Interfața se actualizează la 1–5 secunde | interogare la fiecare secundă |
| Notificare push când o statistică scade sub prag | Web Push (biblioteca `web-push`, service worker): se trimite și când pagina e închisă |
| Frontend, API, bază de date | `frontend/`, `backend/src/server.js`, `backend/tamagotchi.db` |

Când animăluțul se îmbolnăvește, se îngălbenește (inclusiv frunzele și floarea plantei).

## Baza de date și siguranța datelor

- Fișier SQLite: `backend/tamagotchi.db` (altă locație: variabila `DB_PATH`).
- Tabela `pet_history` păstrează **evoluția** fiecărui animăluț: un instantaneu pe minut, plus evenimente (hrănire, joc, boală, moarte etc.). Interfața afișează „Jurnal recent”; istoricul complet rămâne în baza de date (`GET /api/pets/:id/history`).
- Scrierile folosesc `journal_mode = WAL` și `synchronous = FULL`: nimic nu se pierde dacă laptopul se oprește brusc.
- La oprire normală (Ctrl+C) serverul salvează și închide curat baza de date. La repornire, animăluții continuă de unde au rămas.
- **Păstrează fișierul `backend/tamagotchi.db`** (și `-wal`/`-shm` dacă există) când muți proiectul.

## Notificări push

Butonul „Notificări” din antet activează notificările. Cheile VAPID se generează la prima pornire și se salvează în baza de date. Push-ul cere HTTPS sau `localhost`.

## Găzduire online (Render)

Pe planul gratuit Render, discul se șterge la fiecare repornire, deci datele se pierd. Pentru date permanente: disc persistent și `DB_PATH=/var/data/tamagotchi.db`.
