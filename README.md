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
| Avertizare când o statistică scade sub prag | Banner galben sus, calculat din starea curentă a animăluțului |
| Frontend, API, bază de date | `frontend/`, `backend/src/server.js`, `backend/tamagotchi.db` |

Când animăluțul se îmbolnăvește, se îngălbenește (inclusiv frunzele și floarea plantei).

## Baza de date și siguranța datelor

- Fișier SQLite: `backend/tamagotchi.db` (altă locație: variabila `DB_PATH`).
- Tabela `pet_history` păstrează **evoluția** fiecărui animăluț: un instantaneu pe minut, plus evenimente (hrănire, joc, boală, moarte etc.). Interfața afișează „Jurnal recent”; istoricul complet rămâne în baza de date (`GET /api/pets/:id/history`).
- Scrierile folosesc `journal_mode = WAL` și `synchronous = FULL`: nimic nu se pierde dacă laptopul se oprește brusc.
- La oprire normală (Ctrl+C) serverul salvează și închide curat baza de date. La repornire, animăluții continuă de unde au rămas.
- **Păstrează fișierul `backend/tamagotchi.db`** (și `-wal`/`-shm` dacă există) când muți proiectul.


## Găzduire online (Render)

Pe planul gratuit Render, discul se șterge la fiecare repornire, deci datele se pierd. Pentru date permanente: disc persistent și `DB_PATH=/var/data/tamagotchi.db`.

## Cât ești plecat de pe site

Dacă nu ești conectat (nicio cerere de 20 de secunde), animăluțul nu poate muri: statisticile continuă să scadă, dar rămân la minimum 5%. Moartea se poate întâmpla doar cât ești conectat. Când revii, bannerul de sus îți arată ce trebuie îngrijit.

## Rulare locală (recomandată pentru prezentare)

1. Instalează Node.js (versiunea 22 sau mai nouă) și dezarhivează proiectul.
2. Dacă ai o bază de date veche, pune `tamagotchi.db` în folderul `backend`. Altfel se creează singură.
3. Dublu-click pe `pornire.bat` (Windows) sau, într-un terminal în folderul proiectului: `npm run build`, apoi `npm start`.
4. Deschide http://localhost:4000. Nu închide fereastra neagră cât folosești aplicația.
5. Datele (conturi, animăluți, jurnal, istoric) sunt în `backend/tamagotchi.db`. Pentru o copie de siguranță rulează `backup-baza-de-date.bat`.

