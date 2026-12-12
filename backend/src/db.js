import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'tamagotchi.db');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
// FULL: fiecare modificare e scrisă pe disc înainte să fie confirmată, deci nu se pierde nimic
// dacă laptopul se oprește brusc sau se întrerupe curentul
db.pragma('synchronous = FULL');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS owners (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL DEFAULT 'dust_bunny',
    age REAL NOT NULL DEFAULT 0,
    food REAL NOT NULL DEFAULT 10,
    water REAL NOT NULL DEFAULT 10,
    energy REAL NOT NULL DEFAULT 10,
    happiness REAL NOT NULL DEFAULT 10,
    dirty_count INTEGER NOT NULL DEFAULT 0,
    is_sick INTEGER NOT NULL DEFAULT 0,
    lights_off INTEGER NOT NULL DEFAULT 0,
    accessory TEXT NOT NULL DEFAULT 'none',
    weather TEXT NOT NULL DEFAULT 'spring_sun',
    is_dead INTEGER NOT NULL DEFAULT 0,
    death_notified INTEGER NOT NULL DEFAULT 0,
    is_sleeping INTEGER NOT NULL DEFAULT 0,
    sleep_until TEXT,
    active_action TEXT,
    action_until TEXT,
    last_fed_at TEXT,
    last_watered_at TEXT,
    last_slept_at TEXT,
    last_played_at TEXT,
    last_cleaned_at TEXT,
    last_medicated_at TEXT,
    time_speed INTEGER NOT NULL DEFAULT 1,
    last_simulated_at TEXT NOT NULL,
    last_notified_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_pets_owner ON pets(owner_id);

  -- Istoricul evoluției fiecărui animăluț (instantanee periodice + evenimente)
  CREATE TABLE IF NOT EXISTS pet_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pet_id TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    event TEXT NOT NULL DEFAULT 'snapshot',
    age REAL, food REAL, water REAL, energy REAL, happiness REAL,
    dirty_count INTEGER, is_sick INTEGER, is_dead INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_history_pet ON pet_history(pet_id, id);

  -- Abonamente pentru notificări push (Web Push)
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_push_owner ON push_subscriptions(owner_id);

  -- Setări persistente (ex. cheile VAPID pentru push)
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Migrări pentru baze de date create cu versiuni mai vechi
const extraColumns = [
  'ALTER TABLE owners ADD COLUMN password_hash TEXT',
  'ALTER TABLE pets ADD COLUMN happiness REAL NOT NULL DEFAULT 10',
  'ALTER TABLE pets ADD COLUMN dirty_count INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE pets ADD COLUMN is_sick INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE pets ADD COLUMN lights_off INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE pets ADD COLUMN accessory TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE pets ADD COLUMN weather TEXT NOT NULL DEFAULT 'spring_sun'",
  'ALTER TABLE pets ADD COLUMN is_sleeping INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE pets ADD COLUMN sleep_until TEXT',
  'ALTER TABLE pets ADD COLUMN active_action TEXT',
  'ALTER TABLE pets ADD COLUMN action_until TEXT',
  'ALTER TABLE pets ADD COLUMN last_fed_at TEXT',
  'ALTER TABLE pets ADD COLUMN last_watered_at TEXT',
  'ALTER TABLE pets ADD COLUMN last_slept_at TEXT',
  'ALTER TABLE pets ADD COLUMN last_played_at TEXT',
  'ALTER TABLE pets ADD COLUMN last_cleaned_at TEXT',
  'ALTER TABLE pets ADD COLUMN last_medicated_at TEXT',
  'ALTER TABLE pets ADD COLUMN death_notified INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE pets ADD COLUMN last_pushed_at TEXT',
  'ALTER TABLE pets ADD COLUMN death_pushed INTEGER NOT NULL DEFAULT 0'
];

for (const sql of extraColumns) {
  try {
    db.exec(sql);
  } catch {
    // Coloana există deja
  }
}

export default db;