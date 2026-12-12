import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './db.js';
import { simulatePet, getMaxEnergy, buildNotification } from './simulation.js';

// Performanță: instrucțiunile SQL sunt pregătite o singură dată și refolosite
const stmtCache = new Map();
function stmt(sql) {
  let st = stmtCache.get(sql);
  if (!st) {
    st = db.prepare(sql);
    stmtCache.set(sql, st);
  }
  return st;
}

const app = express();

// Fiecare acțiune a proprietarului (hrănește, apă, somn etc.) face mai multe scrieri; le grupăm
// într-o singură tranzacție, deci o singură scriere pe disc în loc de 2–3.
function inTransaction(handler) {
  return function (req, res, next) {
    return db.transaction(() => handler(req, res, next))();
  };
}
const originalPost = app.post.bind(app);
app.post = (path, ...handlers) =>
  originalPost(
    path,
    ...handlers.map((h) => (typeof path === 'string' && path.startsWith('/api/pets') ? inTransaction(h) : h))
  );
const PORT = process.env.PORT || 4000;

const ACTION_COOLDOWN_MS = {
  feed: 6000,
  water: 6000,
  sleep: 8000,
  play: 5000,
  clean: 4000,
  medicine: 5000
};

const BUSY_DURATION_MS = {
  water: 1500,
  play: 2200,
  feed: 3500
};

const SLEEP_GAME_HOURS = 3;

// Câtă fericire dă fiecare acțiune (10 = 100%). Joaca și curățenia dau mai multă fericire decât
// mâncarea și apa. Jocul dă aceeași fericire indiferent cine câștigă. Medicament: nimic.
const HAPPINESS_GAIN = {
  feed: 0.5,
  water: 0.5,
  win: 1.5,
  draw: 1.5,
  lose: 1.5,
  clean: 1.5,
  medicine: 0
};

function addHappiness(pet, gain) {
  return Math.min(10, Math.round((Number(pet.happiness ?? 8) + gain) * 100) / 100);
}
const SECONDS_PER_GAME_HOUR = 60;

const ALLOWED_ACCESSORIES = [
  'none',
  'beanie',
  'hat',
  'scarf',
  'headband',
  'crown',
  'sunglasses',
  'bow',
  'cap',
  'flower',
  'headphones'
];

const ALLOWED_WEATHERS = [
  'spring_sun',
  'summer_sun',
  'autumn_rain',
  'winter_snow'
];

const ALLOWED_AVATARS = ['dust_bunny', 'snowflake', 'cloud', 'plant'];

app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN ? process.env.FRONTEND_ORIGIN.split(',') : true
  })
);
app.use(express.json());

// Secretul se salvează în baza de date: după repornirea serverului nu ești deconectat
function loadTokenSecret() {
  if (process.env.TOKEN_SECRET) return process.env.TOKEN_SECRET;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'token_secret'").get();
  if (row) return row.value;
  const secret = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('token_secret', ?)").run(secret);
  return secret;
}
const TOKEN_SECRET = loadTokenSecret();
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function signToken(ownerId) {
  const payload = Buffer.from(
    JSON.stringify({ ownerId, exp: Date.now() + TOKEN_TTL_MS })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

// Cât timp proprietarul e plecat de pe site (nicio cerere de 20 de secunde), animăluțul nu poate muri:
// statisticile continuă să scadă, dar rămân la minimum 5%. Moartea se poate întâmpla doar cât ești conectat.
const AWAY_AFTER_MS = 20000;
const lastSeenMs = new Map();
function isOwnerAway(ownerId, nowMs) {
  const seen = lastSeenMs.get(ownerId);
  return !seen || nowMs - seen > AWAY_AFTER_MS;
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const data = verifyToken(header.startsWith('Bearer ') ? header.slice(7) : '');
  if (!data) return res.status(401).json({ error: 'Neautentificat' });
  req.ownerId = data.ownerId;
  lastSeenMs.set(data.ownerId, Date.now());
  next();
}

app.use('/api/owners', requireAuth);
app.use('/api/pets', requireAuth);

// Verifică automat că ownerId/petId din URL aparțin utilizatorului conectat
app.param('ownerId', (req, res, next, id) => {
  if (id !== req.ownerId) return res.status(403).json({ error: 'Acces interzis' });
  next();
});
app.param('id', (req, res, next, id) => {
  const row = stmt('SELECT owner_id FROM pets WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Pet not found' });
  if (row.owner_id !== req.ownerId) return res.status(403).json({ error: 'Acces interzis' });
  next();
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function sanitizeOwner(ownerRow) {
  if (!ownerRow) return null;
  const { password_hash, ...safeOwner } = ownerRow;
  return safeOwner;
}

function getRemainingCooldownSec(isoTimestamp, cooldownMs, nowMs = Date.now()) {
  if (!isoTimestamp) return 0;
  const elapsed = nowMs - new Date(isoTimestamp).getTime();
  return Math.max(0, Math.ceil((cooldownMs - elapsed) / 1000));
}

function getBusyAction(pet, nowMs = Date.now()) {
  if (!pet || pet.is_dead) return null;
  const actionUntilMs = pet.action_until ? new Date(pet.action_until).getTime() : 0;
  if (pet.active_action && actionUntilMs > nowMs) {
    return pet.active_action;
  }
  const sleepUntilMs = pet.sleep_until ? new Date(pet.sleep_until).getTime() : 0;
  if (Number(pet.is_sleeping) === 1 && sleepUntilMs > nowMs) {
    return 'sleep';
  }
  return null;
}

// ---- Istoricul evoluției (salvat în baza de date) ----
const HISTORY_MAX_ROWS_PER_PET = 10000;

function recordHistory(pet, event = 'snapshot') {
  if (!pet) return;
  stmt(`
    INSERT INTO pet_history
      (pet_id, recorded_at, event, age, food, water, energy, happiness, dirty_count, is_sick, is_dead)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    pet.id,
    new Date().toISOString(),
    event,
    pet.age,
    pet.food,
    pet.water,
    pet.energy,
    pet.happiness,
    pet.dirty_count,
    pet.is_sick,
    pet.is_dead
  );
}

function recordHistoryById(petId, event) {
  const row = stmt('SELECT * FROM pets WHERE id = ?').get(petId);
  if (row) recordHistory(row, event);
}

function pruneHistory(petId) {
  stmt(`
    DELETE FROM pet_history
    WHERE pet_id = ? AND id NOT IN (
      SELECT id FROM pet_history WHERE pet_id = ? ORDER BY id DESC LIMIT ${HISTORY_MAX_ROWS_PER_PET}
    )
  `).run(petId, petId);
}

// După fiecare acțiune reușită a proprietarului, înregistrăm starea în istoric
app.use('/api/pets', (req, res, next) => {
  if (req.method === 'POST') {
    const m = req.path.match(/^\/([^/]+)\/(feed|water|sleep|play|clean|medicine|lights|stop|speed|revive)$/);
    if (m) {
      res.on('finish', () => {
        if (res.statusCode < 300) {
          try {
            recordHistoryById(m[1], m[2]);
          } catch (err) {
            console.error('History failed:', err);
          }
        }
      });
    }
  }
  next();
});

function saveSimulatedPet(petRow, nowMs = Date.now()) {
  const { pet } = simulatePet(petRow, nowMs, { protect: isOwnerAway(petRow.owner_id, nowMs) });
  if (
    pet.food !== petRow.food ||
    pet.water !== petRow.water ||
    pet.energy !== petRow.energy ||
    pet.happiness !== petRow.happiness ||
    pet.dirty_count !== petRow.dirty_count ||
    pet.is_sick !== petRow.is_sick ||
    pet.age !== petRow.age ||
    pet.is_dead !== petRow.is_dead ||
    pet.is_sleeping !== petRow.is_sleeping ||
    pet.sleep_until !== petRow.sleep_until ||
    pet.active_action !== petRow.active_action ||
    pet.action_until !== petRow.action_until ||
    pet.last_simulated_at !== petRow.last_simulated_at
  ) {
    stmt(`
      UPDATE pets
      SET age = ?, food = ?, water = ?, energy = ?, happiness = ?,
          dirty_count = ?, is_sick = ?, is_dead = ?,
          is_sleeping = ?, sleep_until = ?, active_action = ?, action_until = ?,
          last_simulated_at = ?
      WHERE id = ?
    `).run(
      pet.age,
      pet.food,
      pet.water,
      pet.energy,
      pet.happiness,
      pet.dirty_count,
      pet.is_sick,
      pet.is_dead,
      pet.is_sleeping,
      pet.sleep_until,
      pet.active_action,
      pet.action_until,
      pet.last_simulated_at,
      pet.id
    );
    // Evenimente importante apărute în timp: se îmbolnăvește / moare
    if (!Number(petRow.is_dead) && Number(pet.is_dead)) recordHistory(pet, 'died');
    else if (!Number(petRow.is_sick) && Number(pet.is_sick)) recordHistory(pet, 'sick');
  }
  return { pet };
}

const simulationTick = db.transaction(() => {
  const nowMs = Date.now();
  const livePets = stmt('SELECT * FROM pets WHERE is_dead = 0').all();
  for (const row of livePets) {
    saveSimulatedPet(row, nowMs);
  }
});

// La pornirea serverului (ex. după ce Render îl trezește) recuperăm imediat timpul scurs, protejat,
// înainte să apară prima cerere a vreunui proprietar. Altfel animăluțul putea muri chiar la revenire.
try {
  simulationTick();
} catch (err) {
  console.error('Initial simulation failed:', err);
}

setInterval(() => {
  try {
    simulationTick();
  } catch (err) {
    console.error('Simulation tick failed:', err);
  }
}, 1000);

// Instantaneu al evoluției pentru fiecare animăluț viu, o dată pe minut
setInterval(() => {
  try {
    const live = stmt('SELECT * FROM pets WHERE is_dead = 0').all();
    for (const row of live) {
      recordHistory(row, 'snapshot');
      pruneHistory(row.id);
    }
  } catch (err) {
    console.error('History snapshot failed:', err);
  }
}, 60000);

app.post('/api/auth/login', (req, res) => {
  const rawUsername = (req.body?.username || '').trim();
  const rawPassword = String(req.body?.password || '');

  if (!rawUsername || !rawPassword) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  let owner = stmt('SELECT * FROM owners WHERE username = ?').get(rawUsername);
  if (!owner) {
    const passwordHash = hashPassword(rawPassword);
    owner = {
      id: crypto.randomUUID(),
      username: rawUsername,
      password_hash: passwordHash,
      created_at: new Date().toISOString()
    };
    stmt('INSERT INTO owners (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)').run(
      owner.id,
      owner.username,
      owner.password_hash,
      owner.created_at
    );
    return res.json({ owner: sanitizeOwner(owner), token: signToken(owner.id), isNew: true });
  }

  if (!owner.password_hash) {
    const passwordHash = hashPassword(rawPassword);
    stmt('UPDATE owners SET password_hash = ? WHERE id = ?').run(passwordHash, owner.id);
    owner = { ...owner, password_hash: passwordHash };
  } else if (!verifyPassword(rawPassword, owner.password_hash)) {
    return res.status(401).json({ error: 'Parolă incorectă pentru acest utilizator.' });
  }

  res.json({ owner: sanitizeOwner(owner), token: signToken(owner.id) });
});

app.get('/api/owners/:ownerId/pets', (req, res) => {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const rows = stmt('SELECT * FROM pets WHERE owner_id = ?').all(req.params.ownerId);

  const pets = [];
  const notifications = [];

  for (const row of rows) {
    // Ciclul de simulare de o secundă a actualizat deja animăluțul: dacă starea e proaspătă,
    // o citim ca atare, fără să mai scriem pe disc la fiecare cerere (important pe x50 / mai multe tab-uri)
    const ageMs = nowMs - new Date(row.last_simulated_at).getTime();
    const { pet } = row.is_dead || (ageMs >= 0 && ageMs < 1500) ? { pet: row } : saveSimulatedPet(row, nowMs);
    const n = buildNotification(pet, nowMs);
    if (n) {
      notifications.push(n);
      if (n.type === 'death') {
        stmt('UPDATE pets SET death_notified = 1 WHERE id = ?').run(pet.id);
        pet.death_notified = 1;
      } else {
        stmt('UPDATE pets SET last_notified_at = ? WHERE id = ?').run(nowIso, pet.id);
        pet.last_notified_at = nowIso;
      }
    }
    pets.push(pet);
  }

  res.json({ pets, notifications });
});

// Jurnalul de activitate: salvat în baza de date, per proprietar
app.get('/api/owners/:ownerId/journal', (req, res) => {
  const rows = stmt('SELECT created_at, text FROM journal WHERE owner_id = ? ORDER BY id DESC LIMIT 50').all(req.ownerId);
  res.json({ entries: rows });
});

app.post('/api/owners/:ownerId/journal', (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Text lipsă' });
  const at = new Date(req.body?.at);
  const createdAt = Number.isFinite(at.getTime()) ? at.toISOString() : new Date().toISOString();
  stmt('INSERT INTO journal (owner_id, created_at, text) VALUES (?, ?, ?)').run(req.ownerId, createdAt, text);
  stmt('DELETE FROM journal WHERE owner_id = ? AND id NOT IN (SELECT id FROM journal WHERE owner_id = ? ORDER BY id DESC LIMIT 500)').run(
    req.ownerId,
    req.ownerId
  );
  res.json({ ok: true });
});

app.post('/api/pets', (req, res) => {
  const ownerId = req.ownerId; const { name, avatar, accessory, weather } = req.body || {};
  if (!ownerId || !name?.trim()) {
    return res.status(400).json({ error: 'ownerId and pet name are required' });
  }

  const allowedAvatars = ['dust_bunny', 'snowflake', 'cloud', 'plant'];
  const chosenAvatar = ALLOWED_AVATARS.includes(avatar) ? avatar : 'dust_bunny';
  const chosenAccessory = ALLOWED_ACCESSORIES.includes(accessory) ? accessory : 'none';
  const chosenWeather = ALLOWED_WEATHERS.includes(weather) ? weather : 'spring_sun';

  const pet = {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    name: name.trim(),
    avatar: chosenAvatar,
    age: 0,
    food: 10,
    water: 10,
    energy: 10,
    happiness: 10,
    dirty_count: 0,
    is_sick: 0,
    lights_off: 0,
    accessory: chosenAccessory,
    weather: chosenWeather,
    is_dead: 0,
    is_sleeping: 0,
    sleep_until: null,
    active_action: null,
    action_until: null,
    last_fed_at: null,
    last_watered_at: null,
    last_slept_at: null,
    last_played_at: null,
    last_cleaned_at: null,
    last_medicated_at: null,
    time_speed: 1,
    last_simulated_at: new Date().toISOString(),
    last_notified_at: null
  };

  stmt(`
    INSERT INTO pets (
      id, owner_id, name, avatar, age, food, water, energy, happiness,
      dirty_count, is_sick, lights_off, accessory, weather,
      is_dead, is_sleeping, sleep_until, active_action, action_until,
      last_fed_at, last_watered_at, last_slept_at, last_played_at, last_cleaned_at, last_medicated_at,
      time_speed, last_simulated_at, last_notified_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    pet.id,
    pet.owner_id,
    pet.name,
    pet.avatar,
    pet.age,
    pet.food,
    pet.water,
    pet.energy,
    pet.happiness,
    pet.dirty_count,
    pet.is_sick,
    pet.lights_off,
    pet.accessory,
    pet.weather,
    pet.is_dead,
    pet.is_sleeping,
    pet.sleep_until,
    pet.active_action,
    pet.action_until,
    pet.last_fed_at,
    pet.last_watered_at,
    pet.last_slept_at,
    pet.last_played_at,
    pet.last_cleaned_at,
    pet.last_medicated_at,
    pet.time_speed,
    pet.last_simulated_at,
    pet.last_notified_at
  );

  recordHistory(pet, 'created');
  res.status(201).json({ pet });
});

app.post('/api/pets/:id/feed', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });
  if (Number(pet.is_sick) === 1) {
    return res.status(400).json({ error: `${pet.name} este bolnav! Dă-i Medicine întâi.` });
  }

  const busy = getBusyAction(pet);
  if (busy) {
    return res.status(400).json({ error: `${pet.name} este ocupat cu ${busy} și nu poate mânca acum.` });
  }
  if (pet.food >= 9) return res.status(400).json({ error: `${pet.name} este deja aproape sătul (food >= 9).` });

  const waitSec = getRemainingCooldownSec(pet.last_fed_at, ACTION_COOLDOWN_MS.feed);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să îi mai dai de mâncare.` });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const actionUntilIso = new Date(nowMs + BUSY_DURATION_MS.feed).toISOString();
  const nextFood = Math.min(10, Math.round((pet.food + 3.5) * 10) / 10);
  const nextHappinessFeed = addHappiness(pet, HAPPINESS_GAIN.feed);
  const prevDirty = Number(pet.dirty_count || 0);
  const nextDirty = Math.min(5, prevDirty + (Math.random() < 0.75 ? 1 : 0));
  // La a 5-a caca se îmbolnăvește
  const nextSick = nextDirty >= 5 && prevDirty < 5 ? 1 : Number(pet.is_sick || 0);

  stmt(`
    UPDATE pets
    SET food = ?, happiness = ?, dirty_count = ?, is_sick = ?, active_action = 'feed', action_until = ?, last_fed_at = ?
    WHERE id = ?
  `).run(nextFood, nextHappinessFeed, nextDirty, nextSick, actionUntilIso, nowIso, pet.id);

  res.json({
    pet: {
      ...pet,
      food: nextFood,
      happiness: nextHappinessFeed,
      dirty_count: nextDirty,
      is_sick: nextSick,
      active_action: 'feed',
      action_until: actionUntilIso,
      last_fed_at: nowIso
    }
  });
});

app.post('/api/pets/:id/water', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  const busy = getBusyAction(pet);
  if (busy) {
    return res.status(400).json({ error: `${pet.name} este ocupat cu ${busy} și nu poate bea apă acum.` });
  }
  if (pet.water >= 9) return res.status(400).json({ error: `${pet.name} este deja bine hidratat (water >= 9).` });

  const waitSec = getRemainingCooldownSec(pet.last_watered_at, ACTION_COOLDOWN_MS.water);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să îi mai dai apă.` });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const actionUntilIso = new Date(nowMs + BUSY_DURATION_MS.water).toISOString();
  const nextWater = Math.min(10, Math.round((pet.water + 3.5) * 10) / 10);
  const nextEnergy = pet.energy; // apa nu mai scade energia
  const nextHappinessWater = addHappiness(pet, HAPPINESS_GAIN.water);

  stmt(`
    UPDATE pets
    SET water = ?, energy = ?, happiness = ?, active_action = 'water', action_until = ?, last_watered_at = ?
    WHERE id = ?
  `).run(nextWater, nextEnergy, nextHappinessWater, actionUntilIso, nowIso, pet.id);

  res.json({
    pet: {
      ...pet,
      water: nextWater,
      energy: nextEnergy,
      happiness: nextHappinessWater,
      active_action: 'water',
      action_until: actionUntilIso,
      last_watered_at: nowIso
    }
  });
});

app.post('/api/pets/:id/sleep', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  const busy = getBusyAction(pet);
  if (busy) {
    return res.status(400).json({ error: `${pet.name} este deja ocupat cu ${busy}.` });
  }

  const waitSec = getRemainingCooldownSec(pet.last_slept_at, ACTION_COOLDOWN_MS.sleep);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să îl pui iar la somn.` });
  }

  const speed = Math.max(1, Number(pet.time_speed) || 1);
  const sleepRealMs = ((SLEEP_GAME_HOURS * SECONDS_PER_GAME_HOUR) / speed) * 1000;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sleepUntilIso = new Date(nowMs + sleepRealMs).toISOString();

  const maxEnergy = getMaxEnergy(pet.food, pet.water);
  const sleepBoost = Number(pet.lights_off) === 1 ? 3.2 : 2.0;
  const nextEnergy =
    pet.energy < maxEnergy
      ? Math.min(maxEnergy, Math.round((pet.energy + sleepBoost) * 10) / 10)
      : pet.energy;

  stmt(`
    UPDATE pets
    SET energy = ?, is_sleeping = 1, sleep_until = ?, active_action = 'sleep', action_until = ?, last_slept_at = ?
    WHERE id = ?
  `).run(nextEnergy, sleepUntilIso, sleepUntilIso, nowIso, pet.id);

  res.json({
    pet: {
      ...pet,
      energy: nextEnergy,
      is_sleeping: 1,
      sleep_until: sleepUntilIso,
      active_action: 'sleep',
      action_until: sleepUntilIso,
      last_slept_at: nowIso
    }
  });
});

app.post('/api/pets/:id/play', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });
  if (Number(pet.is_sick) === 1) {
    return res.status(400).json({ error: `${pet.name} este bolnav și nu are chef de joacă. Dă-i Medicine.` });
  }

  const busy = getBusyAction(pet);
  if (busy) {
    return res.status(400).json({ error: `${pet.name} este ocupat cu ${busy}.` });
  }

  const waitSec = getRemainingCooldownSec(pet.last_played_at, ACTION_COOLDOWN_MS.play);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să vă jucați iar.` });
  }

  // Rezultatul vine din jocul X și 0 de pe client: win | draw | lose
  const result = ['win', 'draw', 'lose'].includes(req.body?.result) ? req.body.result : 'lose';
  const happinessGain = HAPPINESS_GAIN[result];

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const actionUntilIso = new Date(nowMs + BUSY_DURATION_MS.play).toISOString();

  const nextHappiness = addHappiness(pet, happinessGain);
  const nextFood = Math.max(0, Math.round((Number(pet.food) - 0.5) * 10) / 10);
  const nextEnergy = Math.max(0, Math.round((Number(pet.energy) - 0.5) * 10) / 10);
  const isDead = nextFood <= 0 || nextEnergy <= 0 ? 1 : 0;

  stmt(`
    UPDATE pets
    SET happiness = ?, food = ?, energy = ?, is_dead = ?,
        active_action = 'play', action_until = ?, last_played_at = ?
    WHERE id = ?
  `).run(nextHappiness, nextFood, nextEnergy, isDead, actionUntilIso, nowIso, pet.id);

  res.json({
    result,
    happinessGain,
    pet: {
      ...pet,
      happiness: nextHappiness,
      food: nextFood,
      energy: nextEnergy,
      is_dead: isDead,
      active_action: 'play',
      action_until: actionUntilIso,
      last_played_at: nowIso
    }
  });
});

app.post('/api/pets/:id/clean', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  const busy = getBusyAction(pet);
  if (busy) {
    return res.status(400).json({ error: `${pet.name} este ocupat cu ${busy}.` });
  }

  const waitSec = getRemainingCooldownSec(pet.last_cleaned_at, ACTION_COOLDOWN_MS.clean);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să cureți iar.` });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextHappiness = addHappiness(pet, HAPPINESS_GAIN.clean);

  stmt(`
    UPDATE pets
    SET dirty_count = 0, happiness = ?, last_cleaned_at = ?
    WHERE id = ?
  `).run(nextHappiness, nowIso, pet.id);

  res.json({
    pet: {
      ...pet,
      dirty_count: 0,
      happiness: nextHappiness,
      last_cleaned_at: nowIso
    }
  });
});

app.post('/api/pets/:id/medicine', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  if (Number(pet.dirty_count) > 0) {
    return res.status(400).json({ error: `Curăță mai întâi mizeria lui ${pet.name}, apoi dă-i medicament.` });
  }

  const waitSec = getRemainingCooldownSec(pet.last_medicated_at, ACTION_COOLDOWN_MS.medicine);
  if (waitSec > 0) {
    return res.status(429).json({ error: `Așteaptă ${waitSec}s înainte să îi mai dai medicament.` });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextHappiness = addHappiness(pet, HAPPINESS_GAIN.medicine);

  stmt(`
    UPDATE pets
    SET is_sick = 0, happiness = ?, last_medicated_at = ?
    WHERE id = ?
  `).run(nextHappiness, nowIso, pet.id);

  res.json({
    pet: {
      ...pet,
      is_sick: 0,
      happiness: nextHappiness,
      last_medicated_at: nowIso
    }
  });
});

app.post('/api/pets/:id/lights', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  const nextLightsOff = Number(pet.lights_off) === 1 ? 0 : 1;
  stmt('UPDATE pets SET lights_off = ? WHERE id = ?').run(nextLightsOff, pet.id);
  res.json({ pet: { ...pet, lights_off: nextLightsOff } });
});

app.post('/api/pets/:id/appearance', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  const nextAccessory =
    req.body?.accessory && ALLOWED_ACCESSORIES.includes(req.body.accessory)
      ? req.body.accessory
      : pet.accessory;
  const nextWeather =
    req.body?.weather && ALLOWED_WEATHERS.includes(req.body.weather)
      ? req.body.weather
      : pet.weather;

  stmt('UPDATE pets SET accessory = ?, weather = ? WHERE id = ?').run(
    nextAccessory,
    nextWeather,
    pet.id
  );
  res.json({ pet: { ...pet, accessory: nextAccessory, weather: nextWeather } });
});

app.post('/api/pets/:id/stop', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const { pet } = saveSimulatedPet(existing);
  if (pet.is_dead) return res.status(400).json({ error: 'Pet is dead. Revive it first.' });

  const busy = getBusyAction(pet);
  if (!busy) {
    return res.status(400).json({ error: `${pet.name} nu are nicio acțiune activă de oprit.` });
  }

  let nextFood = Number(pet.food);
  let nextWater = Number(pet.water);
  let nextEnergy = Number(pet.energy);

  let clearFed = pet.last_fed_at;
  let clearWatered = pet.last_watered_at;
  let clearSlept = pet.last_slept_at;
  let clearPlayed = pet.last_played_at;

  if (busy === 'feed') {
    nextFood = Math.max(0, Math.round((nextFood - 1) * 10) / 10);
    clearFed = null;
  } else if (busy === 'water') {
    nextWater = Math.max(0, Math.round((nextWater - 1) * 10) / 10);
    clearWatered = null;
  } else if (busy === 'sleep') {
    nextEnergy = Math.max(0, Math.round((nextEnergy - 1) * 10) / 10);
    clearSlept = null;
  } else if (busy === 'play') {
    clearPlayed = null;
  }

  const isDead = nextFood <= 0 || nextWater <= 0 || nextEnergy <= 0 ? 1 : 0;

  stmt(`
    UPDATE pets
    SET food = ?, water = ?, energy = ?, is_dead = ?, is_sleeping = 0, sleep_until = NULL,
        active_action = NULL, action_until = NULL,
        last_fed_at = ?, last_watered_at = ?, last_slept_at = ?, last_played_at = ?
    WHERE id = ?
  `).run(
    nextFood,
    nextWater,
    nextEnergy,
    isDead,
    clearFed,
    clearWatered,
    clearSlept,
    clearPlayed,
    pet.id
  );

  const updated = stmt('SELECT * FROM pets WHERE id = ?').get(pet.id);
  res.json({ pet: updated });
});

app.post('/api/pets/:id/speed', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });

  const speed = Number(req.body?.timeSpeed);
  if (![1, 10, 50].includes(speed)) {
    return res.status(400).json({ error: 'timeSpeed must be 1, 10, or 50' });
  }

  const { pet } = saveSimulatedPet(existing);
  stmt('UPDATE pets SET time_speed = ? WHERE id = ?').run(speed, pet.id);
  res.json({ pet: { ...pet, time_speed: speed } });
});

app.post('/api/pets/:id/revive', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });
  if (!existing.is_dead) {
    return res.status(400).json({ error: `${existing.name} este în viață.` });
  }

  const nextName = req.body?.name?.trim() || existing.name;
  const nextAvatar = ALLOWED_AVATARS.includes(req.body?.avatar) ? req.body.avatar : existing.avatar;
  const nowIso = new Date().toISOString();

  stmt(`
    UPDATE pets
    SET name = ?, avatar = ?, age = 0, food = 10, water = 10, energy = 10, happiness = 10,
        dirty_count = 0, is_sick = 0, lights_off = 0, time_speed = 1,
        is_dead = 0, death_notified = 0, is_sleeping = 0, sleep_until = NULL,
        active_action = NULL, action_until = NULL,
        last_fed_at = NULL, last_watered_at = NULL, last_slept_at = NULL,
        last_played_at = NULL, last_cleaned_at = NULL, last_medicated_at = NULL,
        last_simulated_at = ?, last_notified_at = NULL
    WHERE id = ?
  `).run(nextName, nextAvatar, nowIso, existing.id);

  const updated = stmt('SELECT * FROM pets WHERE id = ?').get(existing.id);
  res.json({ pet: updated });
});

app.delete('/api/pets/:id', (req, res) => {
  const existing = stmt('SELECT * FROM pets WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Pet not found' });
  if (!existing.is_dead) {
    return res.status(400).json({ error: `${existing.name} este în viață și nu poate fi șters.` });
  }

  stmt('DELETE FROM pet_history WHERE pet_id = ?').run(existing.id);
  stmt('DELETE FROM pets WHERE id = ?').run(existing.id);
  res.json({ ok: true });
});

// Istoricul evoluției unui animăluț (cele mai recente înregistrări, în ordine cronologică)
app.get('/api/pets/:id/history', (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 120));
  const rows = stmt(
    `SELECT recorded_at, event, age, food, water, energy, happiness, dirty_count, is_sick, is_dead
     FROM pet_history WHERE pet_id = ? ORDER BY id DESC LIMIT ?`
  ).all(req.params.id, limit);
  res.json({ history: rows.reverse() });
});

app.get('/api/leaderboard', (req, res) => {
  const rows = stmt(`
    SELECT p.id, p.name, p.avatar, p.age, o.username
    FROM pets p
    JOIN owners o ON o.id = p.owner_id
    WHERE p.is_dead = 0
    ORDER BY p.age DESC
    LIMIT 10
  `).all();

  res.json({ leaderboard: rows });
});

// Online: serverul afișează și pagina aplicației (frontend/dist), dacă a fost construită
const frontendDist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get(/^\/(?!api\/).*/, (req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

const server = app.listen(PORT, () => {
  console.log(`Tamagotchi API running on http://localhost:${PORT}`);
});

// Oprire sigură (Ctrl+C sau oprirea serverului): salvăm starea și închidem curat baza de date,
// ca să nu se piardă nimic. La repornire, animăluții continuă de unde au rămas.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal}: salvez datele și închid...`);
  try {
    simulationTick();
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
  } catch (err) {
    console.error('Shutdown error:', err);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));