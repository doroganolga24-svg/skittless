import * as webpush from 'web-push';
import db from './db.js';
import { buildNotification } from './simulation.js';

const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');

// Cheile VAPID se generează o singură dată și se păstrează în baza de date
function loadVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const pub = getSetting.get('vapid_public');
  const priv = getSetting.get('vapid_private');
  if (pub && priv) return { publicKey: pub.value, privateKey: priv.value };
  const keys = webpush.generateVAPIDKeys();
  setSetting.run('vapid_public', keys.publicKey);
  setSetting.run('vapid_private', keys.privateKey);
  return keys;
}

const vapid = loadVapidKeys();
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:tamagotchi@example.com', vapid.publicKey, vapid.privateKey);

export const vapidPublicKey = vapid.publicKey;

export function saveSubscription(ownerId, sub) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return false;
  db.prepare(
    `INSERT INTO push_subscriptions (owner_id, endpoint, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth`
  ).run(ownerId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, new Date().toISOString());
  return true;
}

export function removeSubscription(ownerId, endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE owner_id = ? AND endpoint = ?').run(ownerId, endpoint);
}

async function sendToOwner(ownerId, payload) {
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE owner_id = ?').all(ownerId);
  const body = JSON.stringify(payload);
  const results = [];
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
        { TTL: 3600 }
      );
      results.push({ ok: true });
    } catch (err) {
      results.push({ ok: false, status: err.statusCode || null, error: String(err.body || err.message || '').slice(0, 200) });
      // Abonament expirat sau anulat din browser: îl ștergem
      if (err.statusCode === 404 || err.statusCode === 410) {
        db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      } else {
        console.error('Push failed:', err.statusCode || err.message, String(err.body || '').slice(0, 200));
      }
    }
  }
  return results;
}

// Trimite o notificare de test proprietarului (butonul „Test" din pagină)
export async function sendTestPush(ownerId) {
  const results = await sendToOwner(ownerId, {
    title: 'Test notificare ✅',
    body: 'Dacă vezi asta, notificările push funcționează.',
    type: 'test'
  });
  return { subscriptions: results.length, sent: results.filter((r) => r.ok).length, results };
}

// Verifică periodic animăluții și trimite push proprietarilor când o statistică scade sub prag
// (funcționează și când pagina e închisă). Reutilizează aceeași regulă ca notificările din pagină.
export async function checkAndSendPushes(nowMs = Date.now()) {
  const rows = db
    .prepare(
      `SELECT p.* FROM pets p
       WHERE p.owner_id IN (SELECT DISTINCT owner_id FROM push_subscriptions)
         AND (p.is_dead = 0 OR p.death_pushed = 0)`
    )
    .all();

  for (const pet of rows) {
    const n = buildNotification({ ...pet, last_notified_at: pet.last_pushed_at, death_notified: pet.death_pushed }, nowMs);
    if (!n) continue;
    if (n.type === 'death') {
      db.prepare('UPDATE pets SET death_pushed = 1 WHERE id = ?').run(pet.id);
    } else {
      db.prepare('UPDATE pets SET last_pushed_at = ? WHERE id = ?').run(new Date(nowMs).toISOString(), pet.id);
    }
    await sendToOwner(pet.owner_id, { title: n.title, body: n.body, petId: pet.id, type: n.type });
  }
}
