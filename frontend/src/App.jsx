import React, { useEffect, useState, useCallback, useRef, memo } from 'react';

// Local (npm run dev) folosește serverul de pe portul 4000; online, serverul servește și pagina
const API_URL =
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000/api' : '/api');
const TOKEN_KEY = 'tamagotchi_token';
const OWNER_KEY = 'tamagotchi_owner';
let authToken = null;

function loadSession() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const savedOwner = JSON.parse(localStorage.getItem(OWNER_KEY) || 'null');
    if (token && savedOwner) {
      authToken = token;
      return savedOwner;
    }
  } catch {
    // localStorage indisponibil
  }
  return null;
}

function saveSession(token, savedOwner) {
  authToken = token || null;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    localStorage.setItem(OWNER_KEY, JSON.stringify(savedOwner));
  } catch {
    // localStorage indisponibil
  }
}

function clearSession() {
  authToken = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(OWNER_KEY);
  } catch {
    // localStorage indisponibil
  }
}

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
      }
    });
  } catch {
    throw new Error('Nu mă pot conecta la server. Încearcă din nou.');
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    // răspuns fără JSON
  }

  if (!res.ok) {
    const err = new Error(data.error || 'A apărut o eroare. Încearcă din nou.');
    err.status = res.status;
    throw err;
  }
  return data;
}
function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function subscribePush() {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api('/push/public-key');
  const appKey = urlBase64ToUint8Array(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Dacă serverul s-a repornit și are alte chei, abonamentul vechi din browser nu mai e valid: îl refacem
    const cur = sub.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    const same = cur && cur.length === appKey.length && cur.every((v, i) => v === appKey[i]);
    if (!same) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  }
  await api('/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
}

async function unsubscribePush() {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    await api('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  }
}

const AVATAR_OPTIONS = [
  { id: 'dust_bunny', label: 'Fir de praf' },
  { id: 'snowflake', label: 'Fulg de nea' },
  { id: 'cloud', label: 'Noruleț' },
  { id: 'plant', label: 'Plăntuță' }
];

const ACCESSORIES = [
  { id: 'none', label: 'Fără accesoriu' },
  { id: 'beanie', label: 'Căciulă' },
  { id: 'hat', label: 'Pălărie' },
  { id: 'scarf', label: 'Fular' },
  { id: 'headband', label: 'Bentiță' },
  { id: 'crown', label: 'Coroniță' },
  { id: 'sunglasses', label: 'Ochelari de soare' },
  { id: 'bow', label: 'Fundiță' },
  { id: 'cap', label: 'Șapcă' },
  { id: 'flower', label: 'Floricică' },
  { id: 'headphones', label: 'Căști' }
];

const WEATHER_OPTIONS = [
  { id: 'spring_sun', label: 'Primăvară' },
  { id: 'summer_sun', label: 'Vară' },
  { id: 'autumn_rain', label: 'Toamnă' },
  { id: 'winter_snow', label: 'Iarnă' }
];

const FAQ_ITEMS = [
  {
    q: 'Cum am grijă ca Tamagotchi-ul meu să fie sănătos și fericit?',
    a: 'Hrănește-l cu „Hrănește”, hidratează-l cu „Apă”, lasă-l să se odihnească prin „Dormi”, joacă-te „X și 0” pentru fericire, curăță mizeria cu „Curăță” și oferă-i „Medicament” dacă se îmbolnăvește.'
  },
  {
    q: 'Ce se întâmplă dacă apeși „Oprește” în timpul unei acțiuni?',
    a: 'Acțiunea activă (mâncat, băut sau somn) se întrerupe imediat și se aplică o mică penalizare (-1 la statistica respectivă).'
  },
  {
    q: 'La ce ajută butonul cu becul 💡 (sus, în dreapta)?',
    a: 'Comută modul zi / seară, întunecă ușor culorile pastelate ale paginii și face somnul mai eficient pentru refacerea energiei.'
  },
  {
    q: 'De ce se schimbă culorile paginii și butoanelor?',
    a: 'Fiecare anotimp (Primăvară, Vară, Toamnă, Iarnă) are propria paletă pastelată, iar când lumina este stinsă culorile devin puțin mai închise, ca pe timp de noapte.'
  },
  {
    q: 'Cum crește Tamagotchi-ul și ce înseamnă viteza timpului?',
    a: 'Statisticile se actualizează în fiecare secundă pe x1. Cu cât îngrijești mai bine Tamagotchi-ul, cu atât trece mai frumos prin cele 5 stadii de creștere.'
  },
  {
    q: 'Ce se întâmplă dacă o statistică ajunge la 0%?',
    a: 'Dacă statisticile esențiale ajung la 0, Tamagotchi-ul moare, dar poți apăsa „Începe de la început” pentru a-i da o nouă șansă cu toate statisticile la 100% (10/10) și viteza x1.'
  }
];

const SEASON_THEMES = {
  spring_sun: {
    day: {
      pageBg: '#fdf2f8',
      cardBg: '#ffffff',
      panelBg: '#fce7f3',
      btnBg: '#fbcfe8',
      btnActiveBg: '#bbf7d0',
      text: '#0f172a',
      border: '#334155'
    },
    night: {
      pageBg: '#3b2838',
      cardBg: '#4a3347',
      panelBg: '#5b3f57',
      btnBg: '#6d4b68',
      btnActiveBg: '#4d7c6f',
      text: '#f8fafc',
      border: '#cbd5e1'
    }
  },
  summer_sun: {
    day: {
      pageBg: '#fefce8',
      cardBg: '#ffffff',
      panelBg: '#fef9c3',
      btnBg: '#fde68a',
      btnActiveBg: '#bae6fd',
      text: '#0f172a',
      border: '#334155'
    },
    night: {
      pageBg: '#383424',
      cardBg: '#47422e',
      panelBg: '#575139',
      btnBg: '#6b6346',
      btnActiveBg: '#3b6e8c',
      text: '#f8fafc',
      border: '#cbd5e1'
    }
  },
  autumn_rain: {
    day: {
      pageBg: '#fff7ed',
      cardBg: '#ffffff',
      panelBg: '#ffedd5',
      btnBg: '#fed7aa',
      btnActiveBg: '#fde68a',
      text: '#0f172a',
      border: '#334155'
    },
    night: {
      pageBg: '#3a2b22',
      cardBg: '#4a372c',
      panelBg: '#5c4538',
      btnBg: '#705444',
      btnActiveBg: '#7c6538',
      text: '#f8fafc',
      border: '#cbd5e1'
    }
  },
  winter_snow: {
    day: {
      pageBg: '#eff6ff',
      cardBg: '#ffffff',
      panelBg: '#e0f2fe',
      btnBg: '#bae6fd',
      btnActiveBg: '#ddd6fe',
      text: '#0f172a',
      border: '#334155'
    },
    night: {
      pageBg: '#233044',
      cardBg: '#2c3d57',
      panelBg: '#364b6b',
      btnBg: '#425b82',
      btnActiveBg: '#5b5282',
      text: '#f8fafc',
      border: '#cbd5e1'
    }
  }
};

function createSoundEngine() {
  let ctx = null;
  let bgTimer = null;
  let actionLoopTimer = null;
  let currentLoopAction = null;

  function ensureCtx() {
    if (!ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration = 0.2, type = 'sine', gainVal = 0.06, delay = 0, slideToFreq = null) {
    const audio = ensureCtx();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playActionPulse(kind) {
    if (kind === 'feed') {
      playTone(340, 0.09, 'triangle', 0.065, 0, 460);
      playTone(480, 0.09, 'triangle', 0.055, 0.11, 360);
    } else if (kind === 'water') {
      playTone(420, 0.11, 'sine', 0.065, 0, 680);
      playTone(540, 0.1, 'sine', 0.05, 0.13, 760);
    } else if (kind === 'sleep') {
      playTone(392.0, 0.42, 'sine', 0.04, 0, 349.23);
      playTone(329.63, 0.45, 'sine', 0.032, 0.42, 293.66);
    }
  }

  function startActionLoop(kind, muted) {
    stopActionLoop();
    if (muted || !['feed', 'water', 'sleep'].includes(kind)) return;

    currentLoopAction = kind;
    playActionPulse(kind);

    const intervalMs = kind === 'sleep' ? 1100 : 340;
    actionLoopTimer = setInterval(() => {
      if (currentLoopAction !== kind) return;
      playActionPulse(kind);
    }, intervalMs);
  }

  function stopActionLoop() {
    currentLoopAction = null;
    if (actionLoopTimer) {
      clearInterval(actionLoopTimer);
      actionLoopTimer = null;
    }
  }

  function playEffect(kind, muted) {
    if (muted) return;
    if (kind === 'play') {
      playTone(523.25, 0.12, 'triangle', 0.06, 0);
      playTone(659.25, 0.12, 'triangle', 0.06, 0.11);
      playTone(783.99, 0.18, 'triangle', 0.06, 0.22);
    } else if (kind === 'clean') {
      playTone(659.25, 0.12, 'sine', 0.06, 0);
      playTone(880.0, 0.16, 'sine', 0.06, 0.1);
    } else if (kind === 'medicine') {
      playTone(523.25, 0.15, 'triangle', 0.07, 0);
      playTone(783.99, 0.2, 'triangle', 0.07, 0.14);
    } else if (kind === 'stop') {
      playTone(293.66, 0.18, 'sine', 0.05, 0);
    } else if (kind === 'alert') {
      playTone(349.23, 0.2, 'triangle', 0.06, 0);
      playTone(293.66, 0.24, 'triangle', 0.06, 0.2);
    }
  }

  const melody = [
    { note: 523.25, bass: 261.63 },
    { note: 659.25, bass: null },
    { note: 783.99, bass: 329.63 },
    { note: 659.25, bass: null },
    { note: 698.46, bass: 349.23 },
    { note: 880.0,  bass: null },
    { note: 783.99, bass: 392.0 },
    { note: 659.25, bass: null },
    { note: 587.33, bass: 293.66 },
    { note: 659.25, bass: null },
    { note: 523.25, bass: 261.63 },
    { note: 392.0,  bass: null }
  ];
  let step = 0;

  function startMusic(onToggleCheck) {
    stopMusic();
    bgTimer = setInterval(() => {
      if (!onToggleCheck()) return;
      const item = melody[step % melody.length];
      playTone(item.note, 0.55, 'sine', 0.024, 0);
      if (item.bass) {
        playTone(item.bass, 0.75, 'triangle', 0.015, 0);
      }
      step += 1;
    }, 620);
  }

  function stopMusic() {
    if (bgTimer) {
      clearInterval(bgTimer);
      bgTimer = null;
    }
  }

  return { playEffect, startActionLoop, stopActionLoop, startMusic, stopMusic };
}

function getGrowthStage(ageHours) {
  const age = Number(ageHours) || 0;
  if (age >= 180) return 4;
  if (age >= 90) return 3;
  if (age >= 40) return 2;
  if (age >= 12) return 1;
  return 0;
}

function getStageLabel(avatar, stage) {
  const namesByAvatar = {
    plant: [
      'Stadiul 1/5 (0h — Sămânță)',
      'Stadiul 2/5 (12h — Mugur)',
      'Stadiul 3/5 (40h — Lăstar cu frunze)',
      'Stadiul 4/5 (90h — Bulb și frunze bogate)',
      'Stadiul 5/5 (180h — Floare înflorită)'
    ],
    dust_bunny: [
      'Stadiul 1/5 (0h — Puf mic)',
      'Stadiul 2/5 (12h — Puf ușor mai mare)',
      'Stadiul 3/5 (40h — Bulgăre pufos)',
      'Stadiul 4/5 (90h — Puf bogat)',
      'Stadiul 5/5 (180h — Puf mare și închis)'
    ],
    snowflake: [
      'Stadiul 1/5 (0h — Cristal mic)',
      'Stadiul 2/5 (12h — Fulg tânăr)',
      'Stadiul 3/5 (40h — Fulg conturat)',
      'Stadiul 4/5 (90h — Fulg detaliat)',
      'Stadiul 5/5 (180h — Fulg complet)'
    ],
    cloud: [
      'Stadiul 1/5 (0h — Noruleț mic)',
      'Stadiul 2/5 (12h — Noruleț pufos)',
      'Stadiul 3/5 (40h — Nor în creștere)',
      'Stadiul 4/5 (90h — Nor bogat)',
      'Stadiul 5/5 (180h — Nor complet)'
    ]
  };

  const list = namesByAvatar[avatar] || namesByAvatar.dust_bunny;
  return list[stage] || list[0];
}

function checkTttWinner(board) {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6]
  ];
  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  if (board.every((cell) => cell !== null)) {
    return 'draw';
  }
  return null;
}

function AccessoryOverlay({ accessory, offsetY = 7 }) {
  if (!accessory || accessory === 'none') return null;

  return (
    <g transform={`translate(0, ${offsetY})`}>
      {accessory === 'beanie' && (
        <g>
          <path d="M62 56 Q85 28 108 56 Z" fill="#fca5a5" stroke="#334155" strokeWidth="2" />
          <rect x="60" y="53" width="50" height="8" rx="4" fill="#fde68a" stroke="#334155" strokeWidth="1.8" />
          <circle cx="85" cy="34" r="5" fill="#fef08a" stroke="#334155" strokeWidth="1.6" />
        </g>
      )}
      {accessory === 'hat' && (
        <g>
          <ellipse cx="85" cy="56" rx="34" ry="6" fill="#fed7aa" stroke="#334155" strokeWidth="2" />
          <path d="M67 55 L72 34 L98 34 L103 55 Z" fill="#fdba74" stroke="#334155" strokeWidth="2" />
        </g>
      )}
      {accessory === 'scarf' && (
        <g>
          <rect x="64" y="103" width="42" height="9" rx="4" fill="#fbcfe8" stroke="#334155" strokeWidth="1.8" />
          <path d="M92 111 L90 127 L98 127 L99 111 Z" fill="#f9a8d4" stroke="#334155" strokeWidth="1.8" />
        </g>
      )}
      {accessory === 'headband' && (
        <path d="M62 66 Q85 46 108 66" fill="none" stroke="#f9a8d4" strokeWidth="5" strokeLinecap="round" />
      )}
      {accessory === 'crown' && (
        <polygon
          points="64,56 68,36 78,48 85,33 92,48 102,36 106,56"
          fill="#fef08a"
          stroke="#334155"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {accessory === 'sunglasses' && (
        <g>
          <rect x="64" y="74" width="18" height="11" rx="3" fill="#cbd5e1" stroke="#334155" strokeWidth="1.8" />
          <rect x="88" y="74" width="18" height="11" rx="3" fill="#cbd5e1" stroke="#334155" strokeWidth="1.8" />
          <line x1="82" y1="78" x2="88" y2="78" stroke="#334155" strokeWidth="2.2" />
        </g>
      )}
      {accessory === 'bow' && (
        <g>
          <polygon points="85,54 68,45 71,62" fill="#fbcfe8" stroke="#334155" strokeWidth="1.8" />
          <polygon points="85,54 102,45 99,62" fill="#fbcfe8" stroke="#334155" strokeWidth="1.8" />
          <circle cx="85" cy="54" r="4.5" fill="#fde68a" stroke="#334155" strokeWidth="1.6" />
        </g>
      )}
      {accessory === 'cap' && (
        <g>
          <path d="M64 56 Q85 36 105 56 Z" fill="#bfdbfe" stroke="#334155" strokeWidth="2" />
          <path d="M64 56 L116 58" stroke="#93c5fd" strokeWidth="4.5" strokeLinecap="round" />
        </g>
      )}
      {accessory === 'flower' && (
        <g transform="translate(106, 56)">
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx="0" cy="-6" r="4" fill="#f9a8d4" transform={`rotate(${a})`} />
          ))}
          <circle cx="0" cy="0" r="3.5" fill="#fef08a" />
        </g>
      )}
      {accessory === 'headphones' && (
        <g>
          <path d="M58 82 Q58 42 85 42 Q112 42 112 82" fill="none" stroke="#334155" strokeWidth="4" />
          <rect x="52" y="73" width="9" height="18" rx="4" fill="#ddd6fe" stroke="#334155" strokeWidth="1.8" />
          <rect x="109" y="73" width="9" height="18" rx="4" fill="#ddd6fe" stroke="#334155" strokeWidth="1.8" />
        </g>
      )}
    </g>
  );
}

const PetAvatar = memo(function PetAvatar({
  avatar,
  age,
  isDead,
  isSleeping,
  isSick,
  dirtyCount,
  happiness,
  activeAction,
  lowStat,
  accessory,
  weather,
  textColor
}) {
  const stage = getGrowthStage(age);
  const scale = avatar === 'plant' && stage === 0 ? 1.02 : 0.72 + stage * 0.07;
  const mood = isDead
    ? 'dead'
    : isSick
      ? 'sick'
      : isSleeping
        ? 'sleep'
        : happiness >= 6.5
          ? 'happy'
          : happiness >= 3.5
            ? 'soso'
            : 'sad';

  const palettes = {
    dust_bunny: {
      stages: ['#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b'],
      stroke: '#334155'
    },
    snowflake: {
      stages: ['#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0284c7'],
      stroke: '#1e293b'
    },
    cloud: {
      stages: ['#f8fafc', '#e0f2fe', '#bae6fd', '#93c5fd', '#60a5fa'],
      stroke: '#1e293b'
    },
    plant: {
      stages: ['#fde68a', '#dcfce7', '#bbf7d0', '#86efac', '#4ade80'],
      stroke: '#1e293b'
    }
  };

  const chosen = palettes[avatar] || palettes.dust_bunny;
  // Bolnav → se îngălbenește (inclusiv frunzele și floarea plantei)
  const fillColor = isDead ? '#cbd5e1' : isSick ? '#facc15' : lowStat ? '#fde68a' : chosen.stages[stage];
  const SICK_PLANT = {
    '#4ade80': '#c9b92a',
    '#22c55e': '#b5a31f',
    '#86efac': '#e2d25a',
    '#f9a8d4': '#fde047',
    '#ec4899': '#ca8a04',
    '#fbcfe8': '#fef08a',
    '#fef08a': '#facc15'
  };
  const sk = (c) => (isSick && !isDead && SICK_PLANT[c]) || c;

  const animClass =
    activeAction === 'feed'
      ? 'pet-anim-eat'
      : activeAction === 'water'
        ? 'pet-anim-drink'
        : activeAction === 'play'
          ? 'pet-anim-play'
          : isSleeping
            ? 'pet-anim-sleep'
            : '';

  const isPlantStage2 = avatar === 'plant' && stage === 1;
  const accessoryOffsetY =
    avatar === 'plant' && stage >= 4 ? -18 : avatar === 'plant' && stage === 3 ? -14 : isPlantStage2 ? 4 : 8;

  return (
    <div style={{ textAlign: 'center', position: 'relative', maxWidth: 260, margin: '0 auto' }}>
      {weather === 'summer_sun' && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            left: 8,
            fontSize: 22,
            lineHeight: 1,
            pointerEvents: 'none',
            zIndex: 3
          }}
          title="Vară — Soare"
        >
          ☀️
        </div>
      )}

      {weather === 'spring_sun' && (
        <div className="weather-spring" aria-hidden="true">
          <span>🌸</span>
          <span>🌷</span>
          <span>🌼</span>
          <span>🌸</span>
        </div>
      )}

      {weather === 'autumn_rain' && (
        <div className="weather-rain" aria-hidden="true">
          <span>💧</span><span>💧</span><span>💧</span><span>💧</span>
        </div>
      )}

      {weather === 'winter_snow' && (
        <div className="weather-snow" aria-hidden="true">
          <span>❄️</span><span>❄️</span><span>❄️</span><span>❄️</span>
        </div>
      )}

      {isSleeping && !isDead && (
        <div style={{ fontWeight: 'bold', color: textColor, fontSize: 14, marginBottom: 2 }}>
          Zzz...
        </div>
      )}

      <div style={{ position: 'relative', display: 'inline-block' }}>
        <svg
          width="175"
          height="175"
          viewBox="0 0 170 170"
          className={animClass}
          style={{
            display: 'block',
            margin: '0 auto',
            transform: `scale(${scale})`,
            transformOrigin: 'center center',
            transition: 'transform 0.3s ease'
          }}
        >
          {avatar === 'dust_bunny' && (() => {
            // Fir de praf: 0 bilă netedă → 1 puf cu smocuri → 2 mai pufos + urechi → 3 picioare + obrajori → 4 stea + mărit
            const bodyR = 22 + stage * 3.6;
            const tufts = [0, 6, 8, 10, 12][stage];
            const tuftR = 4.5 + stage * 1.5;
            const sw = 2 + stage * 0.25;
            return (
              <g fill={fillColor} stroke={chosen.stroke} strokeWidth={sw} strokeLinejoin="round">
                {stage >= 2 && (
                  <>
                    <ellipse cx={85 - bodyR * 0.55} cy={86 - bodyR * 0.92} rx={5 + stage} ry={8 + stage * 1.5} transform={`rotate(-18 ${85 - bodyR * 0.55} ${86 - bodyR * 0.92})`} />
                    <ellipse cx={85 + bodyR * 0.55} cy={86 - bodyR * 0.92} rx={5 + stage} ry={8 + stage * 1.5} transform={`rotate(18 ${85 + bodyR * 0.55} ${86 - bodyR * 0.92})`} />
                  </>
                )}
                {stage >= 3 && (
                  <>
                    <ellipse cx={85 - bodyR * 0.5} cy={86 + bodyR * 0.95} rx={9} ry={5.5} />
                    <ellipse cx={85 + bodyR * 0.5} cy={86 + bodyR * 0.95} rx={9} ry={5.5} />
                  </>
                )}
                {Array.from({ length: tufts }).map((_, i) => {
                  const ang = (i / tufts) * Math.PI * 2 + (stage % 2) * 0.25;
                  return (
                    <circle
                      key={i}
                      cx={85 + (bodyR - 1) * Math.cos(ang)}
                      cy={86 + (bodyR - 1) * Math.sin(ang)}
                      r={tuftR}
                    />
                  );
                })}
                <circle cx="85" cy="86" r={bodyR} />
                {stage >= 3 && (
                  <g stroke="none" fill="#f9a8d4" opacity="0.75">
                    <ellipse cx={85 - bodyR * 0.5} cy="94" rx="6" ry="3.6" />
                    <ellipse cx={85 + bodyR * 0.5} cy="94" rx="6" ry="3.6" />
                  </g>
                )}
                {stage >= 4 && (
                  <polygon
                    points="85,22 88,31 97,34 88,37 85,46 82,37 73,34 82,31"
                    fill="#fde047"
                    stroke={chosen.stroke}
                    strokeWidth="1.6"
                  />
                )}
              </g>
            );
          })()}

          {avatar === 'snowflake' && (() => {
            // Fulg: 0 cristal mic cu spițe → 1 ramuri → 2 ramuri duble → 3 vârfuri de cristal → 4 inel și scântei
            const coreR = 9 + stage * 2;
            const outer = 25 + stage * 7;
            const pairs = [0, 1, 2, 2, 3][stage];
            const branchLen = 7 + stage * 1.6;
            const w = 2 + stage * 0.35;
            const spokes = Array.from({ length: pairs }).map((_, k) => coreR + (outer - coreR) * (0.38 + 0.22 * k));
            return (
              <g strokeLinecap="round" strokeLinejoin="round">
                {stage >= 4 && (
                  <polygon
                    points={Array.from({ length: 6 }).map((_, i) => {
                      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
                      const r = outer * 0.62;
                      return `${(85 + r * Math.cos(a)).toFixed(1)},${(85 + r * Math.sin(a)).toFixed(1)}`;
                    }).join(' ')}
                    fill="none"
                    stroke={fillColor}
                    strokeWidth="2"
                    opacity="0.8"
                  />
                )}
                {[0, 60, 120, 180, 240, 300].map((angle) => (
                  <g key={angle} transform={`rotate(${angle} 85 85)`}>
                    <line x1="85" y1={85 - coreR} x2="85" y2={85 - outer} stroke={fillColor} strokeWidth={w} />
                    {spokes.map((d, k) => (
                      <g key={k}>
                        <line x1="85" y1={85 - d} x2={85 - branchLen * 0.75} y2={85 - d - branchLen * 0.8} stroke={fillColor} strokeWidth={w * 0.75} />
                        <line x1="85" y1={85 - d} x2={85 + branchLen * 0.75} y2={85 - d - branchLen * 0.8} stroke={fillColor} strokeWidth={w * 0.75} />
                      </g>
                    ))}
                    {stage >= 3 && (
                      <polygon
                        points={`85,${85 - outer - 7} 89,${85 - outer} 85,${85 - outer + 4} 81,${85 - outer}`}
                        fill={fillColor}
                        stroke={chosen.stroke}
                        strokeWidth="1.2"
                      />
                    )}
                  </g>
                ))}
                <circle cx="85" cy="85" r={coreR} fill="#e0f2fe" stroke={chosen.stroke} strokeWidth="2.2" />
                {stage >= 4 && (
                  <g fill="#fde047" stroke={chosen.stroke} strokeWidth="1.2">
                    <polygon points="30,34 32,40 38,42 32,44 30,50 28,44 22,42 28,40" />
                    <polygon points="140,126 142,131 147,133 142,135 140,140 138,135 133,133 138,131" />
                  </g>
                )}
              </g>
            );
          })()}

          {avatar === 'cloud' && (() => {
            // Nor: 0 un singur puf → 1 doi → 2 trei → 3 patru + picături → 4 cinci + curcubeu și soare
            const puffsByStage = [
              [[85, 92, 18]],
              [[73, 94, 16], [98, 92, 17]],
              [[62, 93, 16], [85, 82, 20], [108, 93, 16]],
              [[55, 96, 14], [73, 85, 18], [98, 83, 20], [117, 96, 14]],
              [[48, 98, 12], [66, 88, 17], [88, 78, 21], [110, 88, 17], [124, 99, 12]]
            ];
            const puffs = puffsByStage[stage];
            const first = puffs[0];
            const last = puffs[puffs.length - 1];
            const base = 110;
            return (
              <g>
                {stage >= 4 && (
                  <g fill="none" strokeWidth="4.5" strokeLinecap="round" opacity="0.9">
                    <path d="M42 66 A43 43 0 0 1 128 66" stroke="#f87171" />
                    <path d="M48 66 A37 37 0 0 1 122 66" stroke="#fde047" />
                    <path d="M54 66 A31 31 0 0 1 116 66" stroke="#60a5fa" />
                  </g>
                )}
                {/* Două treceri: întâi conturul (gros), apoi umplerea peste el, ca silueta să nu aibă linii prin interior */}
                <g fill={fillColor} stroke={chosen.stroke} strokeWidth={2 * (2 + stage * 0.2)} strokeLinejoin="round">
                  {puffs.map(([cx, cy, r], i) => (
                    <circle key={i} cx={cx} cy={cy} r={r} />
                  ))}
                  <rect x={first[0]} y="88" width={Math.max(1, last[0] - first[0])} height={base - 88} />
                </g>
                <g fill={fillColor} stroke="none">
                  {puffs.map(([cx, cy, r], i) => (
                    <circle key={i} cx={cx} cy={cy} r={r} />
                  ))}
                  <rect x={first[0]} y="88" width={Math.max(1, last[0] - first[0])} height={base - 88} />
                </g>
                {stage >= 3 && (
                  <g fill="#60a5fa" stroke={chosen.stroke} strokeWidth="1.2">
                    <path d="M70 118 q-4 7 0 9 q4 -2 0 -9 z" />
                    <path d="M92 122 q-4 7 0 9 q4 -2 0 -9 z" />
                    <path d="M112 118 q-4 7 0 9 q4 -2 0 -9 z" />
                  </g>
                )}
                {stage >= 4 && (
                  <polygon
                    points="140,26 143,34 151,37 143,40 140,48 137,40 129,37 137,34"
                    fill="#fde047"
                    stroke={chosen.stroke}
                    strokeWidth="1.4"
                  />
                )}
              </g>
            );
          })()}

          {avatar === 'plant' && (
            <g>
              {stage === 0 && (
                <ellipse cx="85" cy="86" rx="22" ry="26" fill={fillColor} stroke={chosen.stroke} strokeWidth="2.4" />
              )}
              {stage === 1 && (
                <g>
                  <path d="M85 124 L85 78" stroke={sk('#4ade80')} strokeWidth="4.5" strokeLinecap="round" />
                  <ellipse cx="66" cy="86" rx="17" ry="10" fill={fillColor} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="104" cy="86" rx="17" ry="10" fill={fillColor} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="85" cy="76" rx="15" ry="13" fill={fillColor} stroke={chosen.stroke} strokeWidth="2" />
                </g>
              )}
              {stage === 2 && (
                <g>
                  {/* Lăstar: tulpină, două frunze și un căpșor verde */}
                  <path d="M85 126 L85 90" stroke={sk('#4ade80')} strokeWidth="4.5" strokeLinecap="round" />
                  <ellipse cx="66" cy="108" rx="15" ry="7" transform="rotate(-20 66 108)" fill={sk('#86efac')} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="104" cy="108" rx="15" ry="7" transform="rotate(20 104 108)" fill={sk('#86efac')} stroke={chosen.stroke} strokeWidth="2" />
                  <circle cx="85" cy="84" r="17" fill={fillColor} stroke={chosen.stroke} strokeWidth="2.2" />
                </g>
              )}
              {stage === 3 && (
                <g>
                  {/* Bulb: tulpină înaltă, patru frunze mari și un boboc roz închis */}
                  <path d="M85 130 L85 76" stroke={sk('#22c55e')} strokeWidth="5.5" strokeLinecap="round" />
                  <ellipse cx="62" cy="116" rx="20" ry="8" transform="rotate(-18 62 116)" fill={sk('#4ade80')} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="108" cy="116" rx="20" ry="8" transform="rotate(18 108 116)" fill={sk('#4ade80')} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="67" cy="95" rx="16" ry="7" transform="rotate(-30 67 95)" fill={sk('#86efac')} stroke={chosen.stroke} strokeWidth="2" />
                  <ellipse cx="103" cy="95" rx="16" ry="7" transform="rotate(30 103 95)" fill={sk('#86efac')} stroke={chosen.stroke} strokeWidth="2" />
                  <path d="M85 30 C108 40 110 72 85 84 C60 72 62 40 85 30 Z" fill={sk('#f9a8d4')} stroke={chosen.stroke} strokeWidth="2.2" strokeLinejoin="round" />
                  <path d="M85 32 C80 46 80 66 85 82" fill="none" stroke={sk('#ec4899')} strokeWidth="1.5" opacity="0.6" />
                  <path d="M68 76 Q76 70 85 84 Q94 70 102 76 Q96 86 85 86 Q74 86 68 76 Z" fill={sk('#4ade80')} stroke={chosen.stroke} strokeWidth="2" strokeLinejoin="round" />
                </g>
              )}
              {stage >= 4 && (
                <g>
                  <path d="M85 126 L85 64" stroke={sk('#4ade80')} strokeWidth="5.5" strokeLinecap="round" />
                  {[0, 60, 120, 180, 240, 300].map((deg) => (
                    <ellipse
                      key={deg}
                      cx="85"
                      cy="34"
                      rx="11"
                      ry="18"
                      transform={`rotate(${deg} 85 54)`}
                      fill={sk('#fbcfe8')}
                      stroke={sk('#334155')}
                      strokeWidth="2"
                    />
                  ))}
                  <circle cx="85" cy="54" r="13" fill={sk('#fef08a')} stroke={sk('#334155')} strokeWidth="2" />
                </g>
              )}
            </g>
          )}

          {(() => {
            const faceY =
              avatar === 'plant' && stage >= 4 ? 54 : avatar === 'plant' && stage === 3 ? 60 : isPlantStage2 ? 77 : 86;
            const eyeLeftX = isPlantStage2 ? 80 : 77;
            const eyeRightX = isPlantStage2 ? 90 : 93;
            const eyeR = isPlantStage2 ? 2.1 : 2.8;

            if (isDead) {
              return (
                <g stroke="#1e293b" strokeWidth="2" strokeLinecap="round">
                  <line x1={eyeLeftX - 2.5} y1={faceY - 4} x2={eyeLeftX + 2.5} y2={faceY + 1} />
                  <line x1={eyeLeftX + 2.5} y1={faceY - 4} x2={eyeLeftX - 2.5} y2={faceY + 1} />
                  <line x1={eyeRightX - 2.5} y1={faceY - 4} x2={eyeRightX + 2.5} y2={faceY + 1} />
                  <line x1={eyeRightX + 2.5} y1={faceY - 4} x2={eyeRightX - 2.5} y2={faceY + 1} />
                </g>
              );
            }

            if (isSleeping) {
              return (
                <g stroke="#1e293b" strokeWidth="2" strokeLinecap="round" fill="none">
                  <path d={`M${eyeLeftX - 3} ${faceY - 1} Q${eyeLeftX} ${faceY + 2} ${eyeLeftX + 3} ${faceY - 1}`} />
                  <path d={`M${eyeRightX - 3} ${faceY - 1} Q${eyeRightX} ${faceY + 2} ${eyeRightX + 3} ${faceY - 1}`} />
                  <path d={`M81 ${faceY + 5} Q85 ${faceY + 8} 89 ${faceY + 5}`} />
                </g>
              );
            }

            return (
              <g fill="#1e293b">
                <circle cx={eyeLeftX} cy={faceY - 1} r={eyeR} />
                <circle cx={eyeRightX} cy={faceY - 1} r={eyeR} />
                {mood === 'happy' && (
                  <path
                    d={isPlantStage2 ? `M81 ${faceY + 4} Q85 ${faceY + 8} 89 ${faceY + 4}` : `M78 ${faceY + 5} Q85 ${faceY + 12} 92 ${faceY + 5}`}
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth={isPlantStage2 ? '1.8' : '2.2'}
                    strokeLinecap="round"
                  />
                )}
                {mood === 'soso' && (
                  <line
                    x1={isPlantStage2 ? 81 : 79}
                    y1={faceY + 5}
                    x2={isPlantStage2 ? 89 : 91}
                    y2={faceY + 5}
                    stroke="#1e293b"
                    strokeWidth={isPlantStage2 ? '1.8' : '2.2'}
                    strokeLinecap="round"
                  />
                )}
                {(mood === 'sad' || mood === 'sick') && (
                  <path
                    d={isPlantStage2 ? `M81 ${faceY + 7} Q85 ${faceY + 3} 89 ${faceY + 7}` : `M78 ${faceY + 9} Q85 ${faceY + 3} 92 ${faceY + 9}`}
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth={isPlantStage2 ? '1.8' : '2.2'}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })()}

          <AccessoryOverlay accessory={accessory} offsetY={accessoryOffsetY} />
        </svg>

        {dirtyCount > 0 && (
          <div style={{ marginTop: 2, fontSize: 15 }}>
            {Array.from({ length: Math.min(5, dirtyCount) }).map((_, idx) => (
              <span key={idx} style={{ margin: '0 2px' }}>💩</span>
            ))}
          </div>
        )}
      </div>

      <div style={{ fontSize: 12, color: textColor, marginTop: 4 }}>
        {getStageLabel(avatar, stage)} {isSick ? '• 🤒 Bolnav' : ''}
      </div>
    </div>
  );
});

const GreenStatBar = memo(function GreenStatBar({ label, value }) {
  const pct = Math.max(0, Math.min(100, Math.round((Number(value) / 10) * 100)));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
      <span style={{ width: 78, fontSize: 12, fontWeight: 600, color: '#0f172a' }}>
        {label}
      </span>
      <div
        style={{
          flex: 1,
          height: 12,
          backgroundColor: '#e2e8f0',
          border: '1px solid #cbd5e1',
          borderRadius: 999,
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            backgroundColor: pct >= 60 ? '#4ade80' : pct >= 30 ? '#facc15' : '#f87171',
            borderRadius: 999,
            transition: 'width 0.25s ease, background-color 0.25s ease'
          }}
        />
      </div>
      <span style={{ width: 42, textAlign: 'right', fontSize: 12, fontWeight: 600, color: '#0f172a' }}>
        {pct}%
      </span>
    </div>
  );
});

// Bannerul de atenție se calculează din starea curentă a animăluților, deci apare și dispare imediat
function buildAlertBanner(pets, activeId) {
  const describe = (pet) => {
    if (pet.is_dead) {
      return {
        type: 'death',
        title: `${pet.name} a murit!`,
        body:
          Number(pet.energy) <= 0
            ? `${pet.name} a murit din cauza epuizării.`
            : Number(pet.happiness) <= 0
              ? `${pet.name} a murit de tristețe (fericirea a ajuns la 0).`
              : `Statisticile lui ${pet.name} au ajuns la 0.`
      };
    }
    const low = [];
    if (pet.food < 3) low.push(`food (${Math.round(pet.food * 10)}%)`);
    if (pet.water < 3) low.push(`water (${Math.round(pet.water * 10)}%)`);
    if (pet.energy < 3) low.push(`energy (${Math.round(pet.energy * 10)}%)`);
    if (pet.happiness < 3) low.push(`happiness (${Math.round(pet.happiness * 10)}%)`);
    if (Number(pet.is_sick) === 1) low.push('bolnav');
    if (Number(pet.dirty_count) >= 3) low.push(`mizerie (${pet.dirty_count})`);
    if (low.length === 0) return null;
    return { type: 'low_stat', title: `Atenție la ${pet.name}!`, body: `Stare: ${low.join(', ')}.` };
  };
  const active = pets.find((p) => p.id === activeId) || pets[0];
  const first = active ? describe(active) : null;
  if (first) return first;
  for (const pet of pets) {
    if (pet.is_dead) continue;
    const d = describe(pet);
    if (d) return d;
  }
  return null;
}

export default function App() {
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [owner, setOwner] = useState(loadSession);
  const [pets, setPets] = useState([]);
  const [selectedPetId, setSelectedPetId] = useState(null);

  const [newPetName, setNewPetName] = useState('');
  const [newPetAvatar, setNewPetAvatar] = useState('dust_bunny');
  const [showOnboardingGuide, setShowOnboardingGuide] = useState(false);

  const [reviveName, setReviveName] = useState('');
  const [reviveAvatar, setReviveAvatar] = useState('dust_bunny');

  const [tttOpen, setTttOpen] = useState(false);
  const [tttBoard, setTttBoard] = useState(Array(9).fill(null));
  const [tttStatus, setTttStatus] = useState('Rândul tău (X)');

  const [activityLog, setActivityLog] = useState([]);

  const [muted, setMuted] = useState(false);
  const [musicOn, setMusicOn] = useState(false);

  const [alertBanner, setAlertBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [nowTick, setNowTick] = useState(Date.now());
  const [helpOpen, setHelpOpen] = useState(false);
  const [welcomeName, setWelcomeName] = useState(null);
  const [pushState, setPushState] = useState('off'); // unsupported | off | on | denied
  const pushOnRef = useRef(false);
  const [permTick, setPermTick] = useState(0);

  const soundRef = useRef(null);
  // Performanță: evită cereri de sondaj suprapuse și răspunsuri vechi care
  // suprascriu rezultatul unei acțiuni tocmai apăsate.
  const pollInFlightRef = useRef(false);
  const mutationSeqRef = useRef(0);
  const pendingMutationsRef = useRef(0);
  const pendingActionsRef = useRef(new Set());
  if (!soundRef.current) {
    soundRef.current = createSoundEngine();
  }

  const pushLog = useCallback((text) => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setActivityLog((prev) => [`[${timeStr}] ${text}`, ...prev.slice(0, 6)]);
  }, []);

  const logout = useCallback(() => {
  soundRef.current.stopActionLoop();
  clearSession();
  setOwner(null);
  setPasswordInput('');
  setPets([]);
  setSelectedPetId(null);
  setShowOnboardingGuide(false);
  setAlertBanner(null);
  setWelcomeName(null);
}, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    soundRef.current.startMusic(() => musicOn && !muted);
    return () => soundRef.current.stopMusic();
  }, [musicOn, muted]);

  const activePet = pets.find((p) => p.id === selectedPetId) || pets[0] || null;
  const activeAction =
    activePet && !activePet.is_dead && activePet.action_until && new Date(activePet.action_until).getTime() > nowTick
      ? activePet.active_action
      : activePet && !activePet.is_dead && activePet.is_sleeping
        ? 'sleep'
        : null;

   useEffect(() => {
  if (activePet) {
    setReviveAvatar(activePet.avatar);
    setReviveName('');
  }
}, [activePet?.id, activePet?.avatar]);     

  useEffect(() => {
    if (activeAction && ['feed', 'water', 'sleep'].includes(activeAction) && !muted) {
      soundRef.current.startActionLoop(activeAction, muted);
    } else {
      soundRef.current.stopActionLoop();
    }
    return () => soundRef.current.stopActionLoop();
  }, [activeAction, muted]);

  const triggerBrowserNotification = useCallback((notif) => {
    if (!notif) return;
    setAlertBanner(notif);
    soundRef.current.playEffect('alert', muted);
    // Cât pagina e deschisă o arătăm și local; are același „tag" ca push-ul, deci nu apare dublat
    if ('Notification' in window && Notification.permission === 'granted') {
      const options = { body: notif.body, icon: '/favicon.svg', tag: notif.petId ? `tamagotchi-${notif.petId}` : 'tamagotchi' };
      const fallback = () => {
        try {
          new Notification(notif.title, options);
        } catch {
          /* ignorat */
        }
      };
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration('/sw.js')
          .then((reg) => (reg ? reg.showNotification(notif.title, options) : fallback()))
          .catch(fallback);
      } else {
        fallback();
      }
    }
  }, [muted]);

  const fetchPets = useCallback(
  async (ownerId) => {
    if (!ownerId) return;
    if (pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    const seqAtStart = mutationSeqRef.current;
    try {
      const data = await api(`/owners/${ownerId}/pets`);
      // Dacă între timp s-a apăsat un buton, datele sunt depășite — le ignorăm
      if (pendingMutationsRef.current > 0 || seqAtStart !== mutationSeqRef.current) {
        if (data.notifications?.length > 0) {
          triggerBrowserNotification(data.notifications[0]);
        }
        return;
      }
      setPets(data.pets || []);
      if (data.pets?.length > 0) {
        setSelectedPetId((prev) => prev || data.pets[0].id);
      }
      if (data.notifications?.length > 0) {
        triggerBrowserNotification(data.notifications[0]);
      }
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        logout();
        return;
      }
      setErrorMsg(err.message);
    } finally {
      pollInFlightRef.current = false;
    }
  },
  [triggerBrowserNotification, logout]
);

  useEffect(() => {
    if (!owner) return;
    fetchPets(owner.id);
    const interval = setInterval(() => {
      // Nu interoga serverul cât timp fila nu este vizibilă
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchPets(owner.id);
    }, 1000);
    const onVisible = () => {
      if (!document.hidden) fetchPets(owner.id);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [owner, fetchPets]);

  // Notificări push: se activează automat dacă browserul a dat deja permisiunea.
  // Dacă permisiunea se schimbă din setările browserului, starea se actualizează imediat.
  useEffect(() => {
    if (!owner) return;
    if (!pushSupported()) {
      setPushState('unsupported');
      return;
    }
    let cancelled = false;
    let permStatus = null;
    navigator.permissions
      ?.query({ name: 'notifications' })
      .then((st) => {
        if (cancelled) return;
        permStatus = st;
        st.onchange = () => setPermTick((t) => t + 1);
      })
      .catch(() => {});

    if (Notification.permission === 'denied') {
      pushOnRef.current = false;
      setPushState('denied');
    } else if (Notification.permission !== 'granted') {
      pushOnRef.current = false;
      setPushState('off');
    } else {
      subscribePush()
        .then(() => {
          if (!cancelled) {
            pushOnRef.current = true;
            setPushState('on');
          }
        })
        .catch(() => {
          if (!cancelled) setPushState('off');
        });
    }
    return () => {
      cancelled = true;
      if (permStatus) permStatus.onchange = null;
    };
  }, [owner, permTick]);

  const togglePush = async () => {
    setErrorMsg('');
    if (Notification.permission === 'denied') {
      setErrorMsg(
        'Notificările sunt blocate de browser pentru acest site. Apasă pe lacătul 🔒 din stânga adresei → „Notificări” → „Permite”, apoi revino aici (se activează singure).'
      );
      return;
    }
    try {
      if (pushState === 'on') {
        await unsubscribePush();
        pushOnRef.current = false;
        setPushState('off');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      await subscribePush();
      pushOnRef.current = true;
      setPushState('on');
    } catch {
      setErrorMsg('Nu am putut activa notificările push în acest browser.');
    }
  };

  useEffect(() => {
    const next = buildAlertBanner(pets, selectedPetId);
    setAlertBanner((prev) =>
      prev && next && prev.title === next.title && prev.body === next.body && prev.type === next.type
        ? prev
        : next
    );
  }, [pets, selectedPetId]);

  const currentWeather = activePet?.weather || 'spring_sun';
  const lightsOff = activePet ? Number(activePet.lights_off) === 1 : false;

  const seasonSet = SEASON_THEMES[currentWeather] || SEASON_THEMES.spring_sun;
  const theme = lightsOff ? seasonSet.night : seasonSet.day;

  useEffect(() => {
    document.body.style.backgroundColor = theme.pageBg;
    document.body.style.color = theme.text;
    document.body.style.transition = 'background-color 0.35s ease, color 0.35s ease';
    return () => {
      document.body.style.backgroundColor = '';
      document.body.style.color = '';
    };
  }, [theme]);

  const handleLogin = async (e) => {
  e.preventDefault();
  setErrorMsg('');
  if (!usernameInput.trim() || !passwordInput.trim()) {
    setErrorMsg('Completează atât chenarul Nume de utilizator, cât și chenarul Parolă.');
    return;
  }

  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }

  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: usernameInput.trim(), password: passwordInput })
    });
    saveSession(data.token, data.owner);
    setPasswordInput('');
    setOwner(data.owner);
    setShowOnboardingGuide(false);
    setWelcomeName(data.isNew ? data.owner.username : null);
    pushLog(data.isNew ? `Cont nou creat: ${data.owner.username}` : `Autentificat ca ${data.owner.username}`);
  } catch (err) {
    setErrorMsg(err.message);
  }
};

const handleCreatePet = async (e) => {
  e.preventDefault();
  setErrorMsg('');
  if (!newPetName.trim() || !owner) return;

  const isFirstPet = pets.length === 0;
  mutationSeqRef.current += 1;

  try {
    const data = await api('/pets', {
      method: 'POST',
      body: JSON.stringify({
        ownerId: owner.id,
        name: newPetName.trim(),
        avatar: newPetAvatar
      })
    });
    setNewPetName('');
    setPets((prev) => [...prev, data.pet]);
    setSelectedPetId(data.pet.id);
    if (isFirstPet) {
      setShowOnboardingGuide(true);
    }
    setWelcomeName(null);
    soundRef.current.playEffect('play', muted);
    pushLog(`A apărut ${data.pet.name} (viteză x1)!`);
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      logout();
      return;
    }
    setErrorMsg(err.message);
  }
};

const handlePetAction = async (petId, endpoint, body = null, logAction = true) => {
  // Previne trimiterea aceleiași acțiuni de mai multe ori la click-uri repetate
  const actionKey = `${petId}:${endpoint}`;
  if (endpoint !== 'appearance' && pendingActionsRef.current.has(actionKey)) return null;
  pendingActionsRef.current.add(actionKey);
  pendingMutationsRef.current += 1;
  mutationSeqRef.current += 1;

  setErrorMsg('');
  let data;
  try {
    data = await api(`/pets/${petId}/${endpoint}`, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      logout();
      return null;
    }
    setErrorMsg(err.message);
    return null;
  } finally {
    pendingActionsRef.current.delete(actionKey);
    pendingMutationsRef.current -= 1;
    mutationSeqRef.current += 1;
  }

  setPets((prev) => prev.map((p) => (p.id === data.pet.id ? data.pet : p)));

  if (logAction) {
    if (endpoint === 'clean') {
      pushLog('Ai curățat mizeria');
    } else if (endpoint === 'medicine') {
      pushLog('Ai administrat medicament');
    } else if (endpoint === 'lights') {
      pushLog(data.pet.lights_off ? 'Ai stins lumina (mod seară)' : 'Ai aprins lumina (mod zi)');
    } else if (endpoint === 'stop') {
      soundRef.current.stopActionLoop();
      pushLog('Ai oprit acțiunea activă');
    } else if (endpoint === 'revive') {
      setAlertBanner(null);
      setTttOpen(false);
      pushLog(`${data.pet.name} a început din nou cu 10/10 pe x1!`);
    } else if (!['feed', 'water', 'sleep'].includes(endpoint)) {
      pushLog(`Acțiune efectuată: ${endpoint}`);
    }
    if (!['feed', 'water', 'sleep'].includes(endpoint)) {
      soundRef.current.playEffect(endpoint, muted);
    }
  }

  return data;
};

  const openTicTacToe = () => {
    setTttBoard(Array(9).fill(null));
    setTttStatus('Rândul tău (X) — alege o căsuță');
    setTttOpen(true);
  };

  const finishTicTacToeRound = async (petId, outcome) => {
  const result = outcome === 'X' ? 'win' : outcome === '0' ? 'lose' : 'draw';
  const data = await handlePetAction(petId, 'play', { result }, false);

  if (!data) {
    setTttStatus('Runda nu a putut fi înregistrată (vezi mesajul de eroare).');
    return;
  }

  soundRef.current.playEffect('play', muted);
  const gainPct = Math.round(Number(data.happinessGain) * 10);
  const gainText = gainPct > 0 ? `+${gainPct}% fericire` : 'fără fericire';

  if (result === 'win') {
    setTttStatus(`Ai câștigat (X)! ${gainText}`);
    pushLog(`X și 0: Ai câștigat (X)! ${gainText}`);
  } else if (result === 'lose') {
    setTttStatus(`A câștigat calculatorul (0). ${gainText}`);
    pushLog(`X și 0: A câștigat calculatorul (0). ${gainText}`);
  } else {
    setTttStatus(`Egalitate! ${gainText}`);
    pushLog(`X și 0: Egalitate. ${gainText}`);
  }
};
  const handleTttClick = (index, petId) => {
    if (tttBoard[index] !== null || checkTttWinner(tttBoard)) return;

    const next = [...tttBoard];
    next[index] = 'X';

    const afterPlayer = checkTttWinner(next);
    if (afterPlayer) {
      setTttBoard(next);
      finishTicTacToeRound(petId, afterPlayer);
      return;
    }

    const emptyIndices = next.map((v, i) => (v === null ? i : null)).filter((i) => i !== null);
    if (emptyIndices.length > 0) {
      const cpuIdx = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
      next[cpuIdx] = '0';
    }

    setTttBoard(next);
    const afterCpu = checkTttWinner(next);
    if (afterCpu) {
      finishTicTacToeRound(petId, afterCpu);
    } else {
      setTttStatus('Rândul tău (X)');
    }
  };

  const pastelBtnStyle = {
    padding: '7px 12px',
    backgroundColor: theme.btnBg,
    color: theme.text,
    border: `1px solid ${theme.border}`,
    borderRadius: 10,
    fontWeight: 600,
    cursor: 'pointer',
    boxShadow: '0 2px 0 rgba(15, 23, 42, 0.18)',
    transition: 'background-color 0.25s ease, color 0.25s ease, transform 0.08s ease, filter 0.15s ease'
  };

  const helpWidget = (
    <div style={{ position: 'fixed', bottom: 18, right: 18, zIndex: 50, maxWidth: 340 }}>
      {helpOpen && (
        <div
          style={{
            marginBottom: 10,
            padding: 14,
            borderRadius: 12,
            backgroundColor: theme.cardBg,
            color: theme.text,
            border: `1px solid ${theme.border}`,
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.16)',
            maxHeight: 380,
            overflowY: 'auto',
            fontSize: 12.5,
            lineHeight: 1.45
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: 14 }}>Întrebări frecvente (Ajutor)</strong>
            <button onClick={() => setHelpOpen(false)} style={{ ...pastelBtnStyle, padding: '3px 8px', fontSize: 12 }}>
              ✕
            </button>
          </div>
          {FAQ_ITEMS.map((item, idx) => (
            <div
              key={idx}
              style={{
                paddingTop: idx === 0 ? 0 : 8,
                marginTop: idx === 0 ? 0 : 8,
                borderTop: idx === 0 ? 'none' : `1px solid ${theme.border}`
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 3 }}>{item.q}</div>
              <div>{item.a}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ textAlign: 'right' }}>
        <button
          onClick={() => setHelpOpen((prev) => !prev)}
          aria-expanded={helpOpen}
          style={{
            ...pastelBtnStyle,
            backgroundColor: helpOpen ? theme.btnActiveBg : theme.btnBg,
            borderRadius: 999,
            padding: '9px 14px',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.14)'
          }}
        >
          {helpOpen ? '✕ Închide ajutorul' : '❓ Ajutor'}
        </button>
      </div>
    </div>
  );

  if (!owner) {
    return (
      <div
        style={{
          maxWidth: 500,
          margin: '48px auto',
          fontFamily: 'inherit',
          padding: '0 16px 64px',
          color: '#0f172a'
        }}
      >
        <div
          style={{
            padding: 20,
            borderRadius: 12,
            backgroundColor: '#ffffff',
            color: '#0f172a',
            border: '1px solid #334155',
            marginBottom: 16,
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)'
          }}
        >
          <h1 style={{ marginTop: 0, fontSize: 24, color: '#0f172a' }}>
            Bun venit în lumea Tamagotchi! 🌸
          </h1>
          <p style={{ margin: '0 0 10px', lineHeight: 1.55, fontSize: 14, color: '#1e293b' }}>
            Aici îți poți adopta și îngriji propriul prieten virtual — un <strong>Fir de praf</strong>, un{' '}
            <strong>Fulg de nea</strong>, un <strong>Noruleț</strong> sau o <strong>Plantuță</strong>.
          </p>
          <p style={{ margin: 0, lineHeight: 1.55, fontSize: 13.5, color: '#1e293b' }}>
            Hrănește-l, oferă-i apă, lasă-l să doarmă, joacă-te „X și 0” cu el, alege-i accesorii drăguțe și
            descoperă culorile pastelate ale fiecărui anotimp, zi și noapte!
          </p>
        </div>

        <div
          style={{
            padding: 18,
            borderRadius: 12,
            backgroundColor: '#fce7f3',
            color: '#0f172a',
            border: '1px solid #334155',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)'
          }}
        >
          <h2 style={{ marginTop: 0, marginBottom: 14, fontSize: 18, color: '#0f172a' }}>
            Autentificare îngrijitor
          </h2>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#ffffff',
                border: '1.5px solid #334155',
                display: 'flex',
                flexDirection: 'column',
                gap: 6
              }}
            >
              <label
                htmlFor="login-username"
                style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}
              >
                Nume de utilizator
              </label>
              <input
                id="login-username"
                type="text"
                placeholder="Ex: andrei"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                style={{
                  padding: 8,
                  border: '1px solid #64748b',
                  borderRadius: 6,
                  backgroundColor: '#f8fafc',
                  color: '#0f172a',
                  fontWeight: 500
                }}
              />
            </div>

            <div
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#ffffff',
                border: '1.5px solid #334155',
                display: 'flex',
                flexDirection: 'column',
                gap: 6
              }}
            >
              <label
                htmlFor="login-password"
                style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}
              >
                Parolă
              </label>
              <input
                id="login-password"
                type="password"
                placeholder="Introdu parola..."
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                style={{
                  padding: 8,
                  border: '1px solid #64748b',
                  borderRadius: 6,
                  backgroundColor: '#f8fafc',
                  color: '#0f172a',
                  fontWeight: 500
                }}
              />
            </div>

            <button
              type="submit"
              style={{
                ...pastelBtnStyle,
                backgroundColor: '#f9a8d4',
                color: '#0f172a',
                padding: '9px 14px'
              }}
            >
              Intră
            </button>
          </form>
          {errorMsg && <p style={{ color: '#991b1b', marginBottom: 0, marginTop: 10, fontWeight: 600 }}>{errorMsg}</p>}
        </div>

        {helpWidget}
      </div>
    );
  }

  const hasLowStat =
    activePet &&
    !activePet.is_dead &&
    (activePet.food < 3 || activePet.water < 3 || activePet.energy < 3);

  const isSleeping = activeAction === 'sleep';
  const isBusy = Boolean(activeAction);
  const isSick = activePet ? Number(activePet.is_sick) === 1 : false;
  const dirtyCount = activePet ? Number(activePet.dirty_count || 0) : 0;

  const cooldownLeft = (iso, ms) =>
  iso ? Math.max(0, Math.ceil((ms - (nowTick - new Date(iso).getTime())) / 1000)) : 0;

const feedCd = cooldownLeft(activePet?.last_fed_at, 6000);
const waterCd = cooldownLeft(activePet?.last_watered_at, 6000);
const sleepCd = cooldownLeft(activePet?.last_slept_at, 8000);
const playCd = cooldownLeft(activePet?.last_played_at, 5000);
const cleanCd = cooldownLeft(activePet?.last_cleaned_at, 4000);

  return (
    <div style={{ maxWidth: 800, margin: '28px auto', fontFamily: 'inherit', padding: '0 16px 68px', color: theme.text }}>
      <style>{`
        @keyframes petEat {
          0%, 100% { transform: scale(1) translateY(0); }
          50% { transform: scale(1.08) translateY(-4px); }
        }
        @keyframes petDrink {
          0%, 100% { transform: rotate(0deg); }
          35% { transform: rotate(-10deg); }
          70% { transform: rotate(10deg); }
        }
        @keyframes petPlay {
          0%, 100% { transform: translateY(0) scale(1); }
          50% { transform: translateY(-10px) scale(1.05); }
        }
        @keyframes petSleep {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(0.96); }
        }
        @keyframes fallDrop {
          0% { transform: translateY(-6px) rotate(0deg); opacity: 0.95; }
          100% { transform: translateY(115px) rotate(140deg); opacity: 0; }
        }
        .pet-anim-eat { animation: petEat 0.55s ease-in-out infinite; }
        .pet-anim-drink { animation: petDrink 0.5s ease-in-out infinite; }
        .pet-anim-play { animation: petPlay 0.45s ease-in-out infinite; }
        .pet-anim-sleep { animation: petSleep 1.8s ease-in-out infinite; }
        .weather-spring, .weather-rain, .weather-snow {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          display: flex;
          justify-content: space-around;
          pointer-events: none;
          z-index: 2;
        }
        .weather-spring span { animation: fallDrop 2s linear infinite; font-size: 14px; }
        .weather-spring span:nth-child(2) { animation-delay: 0.5s; }
        .weather-spring span:nth-child(3) { animation-delay: 1s; }
        .weather-spring span:nth-child(4) { animation-delay: 1.5s; }
        .weather-rain span { animation: fallDrop 0.9s linear infinite; font-size: 13px; }
        .weather-snow span { animation: fallDrop 2.2s linear infinite; font-size: 14px; }
      `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <h2 style={{ color: theme.text, margin: '0 0 8px', fontWeight: 700, transition: 'color 0.35s ease' }}>
          🐣 Îngrijitor: {owner.username}
        </h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {activePet && (
            <button onClick={() => setShowOnboardingGuide((g) => !g)} style={pastelBtnStyle}>
              {showOnboardingGuide ? 'Ascunde ghidul' : 'ℹ️ Ghid statistici & pagină'}
            </button>
          )}
          {pushState !== 'unsupported' && (
            <button
              onClick={togglePush}
              title={
                pushState === 'denied'
                  ? 'Blocate în browser — apasă pentru instrucțiuni'
                  : 'Primești notificări și când pagina e închisă'
              }
              style={pastelBtnStyle}
            >
              {pushState === 'on' ? '🔔 Notificări PORNITE' : pushState === 'denied' ? '🔕 Notificări blocate' : '🔕 Notificări OPRITE'}
            </button>
          )}
          {pushState === 'on' && (
            <button
              onClick={async () => {
                try {
                  const r = await api('/push/test', { method: 'POST' });
                  if (!r.subscriptions) {
                    window.alert('Serverul nu are niciun abonament pentru contul tău. Apasă „Notificări” de două ori (oprește și pornește) și încearcă din nou.');
                  } else if (r.sent === 0) {
                    window.alert(`Trimiterea a eșuat (cod ${r.results?.[0]?.status ?? '?'}). Oprește și pornește „Notificări”, apoi încearcă din nou.`);
                  } else {
                    window.alert('Test trimis. Dacă nu vezi notificarea în câteva secunde, verifică setările de notificări ale sistemului (Focus assist / Nu deranja).');
                  }
                } catch {
                  window.alert('Nu am putut contacta serverul.');
                }
              }}
              style={pastelBtnStyle}
              title="Trimite o notificare de test"
            >
              🔔 Test notificare
            </button>
          )}
          <button onClick={() => setMuted((m) => !m)} style={pastelBtnStyle}>
            {muted ? '🔇 Sunete oprite' : '🔊 Sunete pornite'}
          </button>
          <button onClick={() => setMusicOn((x) => !x)} style={pastelBtnStyle}>
            {musicOn ? '🎵 Muzică PORNITĂ' : '🎶 Muzică OPRITĂ'}
          </button>
          <button
            onClick={() => {
              soundRef.current.stopActionLoop();
              setOwner(null);
              setPasswordInput('');
              setPets([]);
              setSelectedPetId(null);
              setShowOnboardingGuide(false);
            }}
            style={pastelBtnStyle}
          >
            Schimbă utilizatorul
          </button>
        </div>
      </div>

      {welcomeName && (
        <div
          style={{
            padding: '14px 16px',
            marginBottom: 16,
            borderRadius: 14,
            backgroundColor: '#dcfce7',
            border: '1px solid #86efac',
            color: '#0f172a',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            textAlign: 'left',
            boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)'
          }}
        >
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 2 }}>🎉 Bine ai venit, {welcomeName}!</div>
            <div style={{ fontSize: 13.5 }}>
              Contul tău a fost creat. Scrie mai jos un nume, alege un avatar și apasă „+ Adaugă Tamagotchi” ca să-ți
              adopți primul prieten.
            </div>
          </div>
          <button onClick={() => setWelcomeName(null)} style={{ ...pastelBtnStyle, backgroundColor: '#bbf7d0' }}>
            ✕
          </button>
        </div>
      )}

      {alertBanner && (
        <div
          style={{
            padding: 12,
            marginBottom: 16,
            borderRadius: 8,
            backgroundColor: alertBanner.type === 'death' ? '#fecaca' : '#fef08a',
            border: `1px solid ${theme.border}`,
            color: '#0f172a',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div>
            <strong>{alertBanner.title}</strong> — {alertBanner.body}
          </div>
          <button onClick={logout} style={pastelBtnStyle}>
  Schimbă utilizatorul
</button>
        </div>
      )}

      {errorMsg && <p style={{ color: lightsOff ? '#fca5a5' : '#991b1b', fontWeight: 600 }}>{errorMsg}</p>}

      <form
        onSubmit={handleCreatePet}
        style={{
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          marginBottom: 16,
          padding: 12,
          backgroundColor: theme.panelBg,
          border: `1px solid ${theme.border}`,
          borderRadius: 8,
          transition: 'background-color 0.35s ease'
        }}
      >
        <input
          type="text"
          placeholder="Numele noului Tamagotchi..."
          value={newPetName}
          onChange={(e) => setNewPetName(e.target.value)}
          style={{
            padding: 8,
            flex: 1,
            minWidth: 180,
            border: `1px solid ${theme.border}`,
            borderRadius: 6,
            backgroundColor: '#ffffff',
            color: '#0f172a'
          }}
        />
        <select
          value={newPetAvatar}
          onChange={(e) => setNewPetAvatar(e.target.value)}
          style={{
            padding: 8,
            border: `1px solid ${theme.border}`,
            borderRadius: 6,
            backgroundColor: '#ffffff',
            color: '#0f172a'
          }}
        >
          {AVATAR_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <button type="submit" style={pastelBtnStyle}>
          + Adaugă Tamagotchi
        </button>
      </form>

      {showOnboardingGuide && activePet && (
        <div
          style={{
            marginBottom: 16,
            padding: 14,
            borderRadius: 10,
            backgroundColor: theme.panelBg,
            border: `1px solid ${theme.border}`,
            color: theme.text,
            fontSize: 13,
            lineHeight: 1.5
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Bine ai venit, {owner.username}! Ce înseamnă fiecare element de pe pagina lui {activePet.name}:</strong>
            <button onClick={() => setShowOnboardingGuide(false)} style={pastelBtnStyle}>✕</button>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li><strong>Foame:</strong> nivelul de sațietate (butonul „Hrănește” crește foamea; dacă ajunge la 0%, Tamagotchi-ul moare).</li>
            <li><strong>Apă:</strong> nivelul de hidratare (butonul „Apă” îl hidratează; la 0% este critic).</li>
            <li><strong>Energie:</strong> energia pentru activități (butonul „Dormi” reface energia; somnul este mai eficient când lumina este stinsă).</li>
            <li><strong>Fericire:</strong> starea de spirit și bucuria. Scade în timp, și cu cât are mai multă mizerie (1-5 caca), cu atât mai repede. O cresc: „Hrănește” și „Apă” (+5% fiecare), iar mai mult jocul „X și 0” (+15% câștigat, +10% egal, +7,5% pierdut) și „Curăță” (+15%). Expresia feței se schimbă în funcție de ea, iar dacă ajunge la 0%, Tamagotchi-ul moare de tristețe.</li>
            <li><strong>Mizerie (0/5):</strong> crește în timp sau după masă; se curăță apăsând „Curăță”. La 5 caca, Tamagotchi-ul se îmbolnăvește: curăță mai întâi mizeria, apoi dă-i „Medicament”.</li>
            <li><strong>Vârstă și stadii (0h–180h+):</strong> crește în ore de joc și trece prin 5 stadii vizuale când îngrijirea este bună.</li>
            <li><strong>Butoane și „Oprește”:</strong> fiecare acțiune are durată și timp de așteptare, iar „Oprește” întrerupe acțiunea activă aplicând o mică penalizare (-1).</li>
            <li><strong>Lumină, Accesoriu, Vreme și Viteză timp:</strong> comută modul zi/noapte, schimbă accesoriul și anotimpul (care actualizează culorile pastelate ale paginii) și ajustează viteza (x1 la început, x10, x50).</li>
          </ul>
        </div>
      )}

      {pets.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {pets.map((pet) => (
            <button
              key={pet.id}
              onClick={() => setSelectedPetId(pet.id)}
              style={{
                ...pastelBtnStyle,
                backgroundColor: pet.id === activePet?.id ? theme.btnActiveBg : theme.cardBg
              }}
            >
              {pet.name} {pet.is_dead ? '💀' : pet.is_sleeping ? '💤' : ''}
            </button>
          ))}
        </div>
      )}

      {activePet && (
        <div
          style={{
            position: 'relative',
            border: `1px solid ${theme.border}`,
            borderRadius: 18,
            padding: 20,
            boxShadow: '0 10px 30px rgba(15, 23, 42, 0.10)',
            backgroundColor: theme.cardBg,
            color: theme.text,
            transition: 'background-color 0.35s ease, color 0.35s ease'
          }}
        >
          <button
            onClick={() => handlePetAction(activePet.id, 'lights')}
            title={lightsOff ? 'Aprinde lumina' : 'Stinge lumina'}
            aria-label={lightsOff ? 'Aprinde lumina' : 'Stinge lumina'}
            style={{
              position: 'absolute',
              top: 12,
              right: 12,
              width: 44,
              height: 44,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              backgroundColor: lightsOff ? '#1e293b' : '#fef9c3',
              border: `1px solid ${theme.border}`,
              borderRadius: 999,
              fontSize: 22,
              cursor: 'pointer',
              boxShadow: lightsOff ? 'none' : '0 0 14px rgba(250, 204, 21, 0.7)',
              transition: 'background-color 0.25s ease, box-shadow 0.25s ease'
            }}
          >
            <span style={{ filter: lightsOff ? 'grayscale(1) brightness(0.7)' : 'none', transition: 'filter 0.25s ease' }}>
              💡
            </span>
          </button>

          <h3 style={{ marginTop: 0, textAlign: 'center' }}>
            {activePet.name} — Vârstă: {Math.floor(activePet.age)}h
          </h3>

          <PetAvatar
            avatar={activePet.avatar}
            age={activePet.age}
            isDead={Boolean(activePet.is_dead)}
            isSleeping={isSleeping}
            isSick={isSick}
            dirtyCount={dirtyCount}
            happiness={Number(activePet.happiness ?? 8)}
            activeAction={activeAction}
            lowStat={hasLowStat}
            accessory={activePet.accessory || 'none'}
            weather={currentWeather}
            textColor={theme.text}
          />

          {activePet.is_dead ? (
            <div style={{ textAlign: 'center', marginTop: 16 }}>
              <p style={{ color: lightsOff ? '#fca5a5' : '#991b1b', fontWeight: 'bold', fontSize: 16 }}>
                {activePet.name} a murit deoarece statisticile au ajuns la 0!
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                <input
                  type="text"
                  placeholder={`Nume nou (opțional: ${activePet.name})`}
                  value={reviveName}
                  onChange={(e) => setReviveName(e.target.value)}
                  style={{
                    padding: 8,
                    border: `1px solid ${theme.border}`,
                    borderRadius: 6,
                    backgroundColor: '#ffffff',
                    color: '#0f172a'
                  }}
                />
                <select
                  value={reviveAvatar}
                  onChange={(e) => setReviveAvatar(e.target.value)}
                  style={{
                    padding: 8,
                    border: `1px solid ${theme.border}`,
                    borderRadius: 6,
                    backgroundColor: '#ffffff',
                    color: '#0f172a'
                  }}
                >
                  {AVATAR_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={() =>
                  handlePetAction(activePet.id, 'revive', {
                    name: reviveName.trim() || activePet.name,
                    avatar: reviveAvatar
                  })
                }
                style={{
                  ...pastelBtnStyle,
                  backgroundColor: theme.btnActiveBg
                }}
              >
                Începe de la început (10/10 la toate)
              </button>
            </div>
          ) : (
            <>
              <div
                style={{
                  maxWidth: 340,
                  margin: '12px auto',
                  padding: '10px 14px',
                  backgroundColor: '#f8fafc',
                  border: `1px solid ${theme.border}`,
                  borderRadius: 12
                }}
              >
                <GreenStatBar label="Foame" value={activePet.food} />
                <GreenStatBar label="Apă" value={activePet.water} />
                <GreenStatBar label="Energie" value={activePet.energy} />
                <GreenStatBar label="Fericire" value={activePet.happiness ?? 8} />
                <div style={{ fontSize: 12, fontWeight: 600, color: '#0f172a', marginTop: 4 }}>
                  Mizerie: {dirtyCount}/5
                  {dirtyCount > 0 && (
                    <span style={{ color: '#b91c1c', marginLeft: 8 }}>📉 fericirea scade din cauza mizeriei</span>
                  )}
                </div>
              </div>

              {activeAction && (
                <p style={{ textAlign: 'center', color: theme.text, fontWeight: 'bold', fontSize: 13 }}>
                  {activeAction === 'sleep' && `💤 ${activePet.name} doarme...`}
                  {activeAction === 'feed' && `🍖 ${activePet.name} mănâncă acum...`}
                  {activeAction === 'water' && `💧 ${activePet.name} bea apă acum...`}
                  {activeAction === 'play' && `🎮 ${activePet.name} se joacă acum...`}
                </p>
              )}

              {tttOpen && (
                <div
                  style={{
                    maxWidth: 260,
                    margin: '12px auto',
                    padding: 12,
                    backgroundColor: theme.panelBg,
                    border: `1px solid ${theme.border}`,
                    borderRadius: 8,
                    textAlign: 'center'
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                    Tu: X • Calculator: 0
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 64px)',
                      gap: 6,
                      justifyContent: 'center',
                      marginBottom: 8
                    }}
                  >
                    {tttBoard.map((cell, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleTttClick(idx, activePet.id)}
                        style={{
                          width: 64,
                          height: 44,
                          fontSize: 18,
                          fontWeight: 700,
                          backgroundColor: cell ? theme.btnActiveBg : '#ffffff',
                          color: '#0f172a',
                          border: `1px solid ${theme.border}`,
                          borderRadius: 6,
                          cursor: 'pointer'
                        }}
                      >
                        {cell || ''}
                      </button>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>{tttStatus}</div>
<div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
  <button onClick={openTicTacToe} disabled={playCd > 0} style={pastelBtnStyle}>
    Rundă nouă {playCd > 0 ? `(${playCd}s)` : ''}
  </button>
  <button onClick={() => setTttOpen(false)} style={pastelBtnStyle}>Închide</button>
</div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    disabled={isBusy || isSick || feedCd > 0 || activePet.food >= 9.5}
                    onClick={() => handlePetAction(activePet.id, 'feed')}
                    style={pastelBtnStyle}
                  >
                    🍖 Hrănește (+3,5 foame)
                    {activeAction === 'feed' ? ' (Mănâncă...)' : feedCd > 0 ? ` (${feedCd}s)` : ''}
                  </button>
                  {activeAction === 'feed' && (
                    <button
                      onClick={() => handlePetAction(activePet.id, 'stop')}
                      style={{ ...pastelBtnStyle, backgroundColor: '#fecaca', color: '#0f172a' }}
                    >
                      ⏹ Oprește (-1 foame)
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    disabled={isBusy || waterCd > 0 || activePet.water >= 9.5}
                    onClick={() => handlePetAction(activePet.id, 'water')}
                    style={pastelBtnStyle}
                  >
                    💧 Apă (+3,5 apă)
                    {activeAction === 'water' ? ' (Bea...)' : waterCd > 0 ? ` (${waterCd}s)` : ''}
                  </button>
                  {activeAction === 'water' && (
                    <button
                      onClick={() => handlePetAction(activePet.id, 'stop')}
                      style={{ ...pastelBtnStyle, backgroundColor: '#fecaca', color: '#0f172a' }}
                    >
                      ⏹ Oprește (-1 apă)
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    disabled={isBusy || sleepCd > 0}
                    onClick={() => handlePetAction(activePet.id, 'sleep')}
                    style={pastelBtnStyle}
                  >
                    😴 Dormi
                    {activeAction === 'sleep' ? ' (Doarme)' : sleepCd > 0 ? ` (${sleepCd}s)` : ''}
                  </button>
                  {activeAction === 'sleep' && (
                    <button
                      onClick={() => handlePetAction(activePet.id, 'stop')}
                      style={{ ...pastelBtnStyle, backgroundColor: '#fef08a', color: '#0f172a' }}
                    >
                      ⏹ Oprește (-1 energie)
                    </button>
                  )}
                </div>

                <button
                  disabled={isBusy || isSick || playCd > 0}
                  onClick={openTicTacToe}
                  style={pastelBtnStyle}
                >
                  🎮 Joacă (X / 0) {playCd > 0 ? `(${playCd}s)` : ''}
                </button>

                <button
                  disabled={isBusy || cleanCd > 0 || dirtyCount === 0}
                  onClick={() => handlePetAction(activePet.id, 'clean')}
                  style={pastelBtnStyle}
                >
                  🧹 Curăță {cleanCd > 0 ? `(${cleanCd}s)` : ''}
                </button>

                {isSick && (
                  <button
                    disabled={dirtyCount > 0}
                    title={dirtyCount > 0 ? 'Curăță mai întâi mizeria' : 'Dă-i medicament'}
                    onClick={() => handlePetAction(activePet.id, 'medicine')}
                    style={{ ...pastelBtnStyle, backgroundColor: '#bbf7d0', color: '#0f172a' }}
                  >
                    💊 Medicament {dirtyCount > 0 ? '(curăță întâi)' : ''}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  Accesoriu:{' '}
                  <select
                    value={activePet.accessory || 'none'}
                    onChange={(e) => handlePetAction(activePet.id, 'appearance', { accessory: e.target.value }, false)}
                    style={{
                      padding: 6,
                      border: `1px solid ${theme.border}`,
                      borderRadius: 6,
                      backgroundColor: '#ffffff',
                      color: '#0f172a'
                    }}
                  >
                    {ACCESSORIES.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  Vreme / Sezon:{' '}
                  <select
                    value={currentWeather}
                    onChange={(e) => handlePetAction(activePet.id, 'appearance', { weather: e.target.value }, false)}
                    style={{
                      padding: 6,
                      border: `1px solid ${theme.border}`,
                      borderRadius: 6,
                      backgroundColor: '#ffffff',
                      color: '#0f172a'
                    }}
                  >
                    {WEATHER_OPTIONS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Viteză timp (update la 1s pe x1):</span>
                {[1, 10, 50].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => handlePetAction(activePet.id, 'speed', { timeSpeed: spd })}
                    style={{
                      ...pastelBtnStyle,
                      backgroundColor: activePet.time_speed === spd ? theme.btnActiveBg : theme.btnBg
                    }}
                  >
                    x{spd}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {activityLog.length > 0 && (
        <div
          style={{
            marginTop: 16,
            padding: 12,
            borderRadius: 8,
            backgroundColor: theme.panelBg,
            border: `1px solid ${theme.border}`,
            color: theme.text,
            transition: 'background-color 0.35s ease'
          }}
        >
          <strong style={{ fontSize: 13 }}>Jurnal recent:</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, textAlign: 'left' }}>
            {activityLog.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {helpWidget}
    </div>
  );
}