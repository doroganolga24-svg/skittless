const SECONDS_PER_GAME_HOUR = 60;
const LOW_STAT_THRESHOLD = 3;
const MAX_DELTA_HOURS = 5;
const NOTIFY_COOLDOWN_MS = 60000;
const MAX_DIRTY = 5;
// Cât de des face caca singur (în medie, de câte ori pe oră de joc cât e treaz)
const POOP_PER_GAME_HOUR = 0.4;
// Cât crește fericirea pe oră de joc când toate nevoile sunt îndeplinite
const HAPPINESS_GAIN_WELL_CARED = 0.6;

function clamp(val, min = 0, max = 10) {
  return Math.min(max, Math.max(min, val));
}

// Rotunjim doar la final, nu la fiecare pas (altfel schimbările mici se pierd pe x1)
function round4(val) {
  return Math.round(val * 10000) / 10000;
}

export function getMaxEnergy(food, water) {
  const f = Number(food);
  const w = Number(water);

  // Bine hrănit și hidratat → poate dormi până la 100%
  if (f >= 8 && w >= 8) return 10;
  if (f >= 5 && w >= 5) return 8.5;
  return 7;
}

export function simulatePet(pet, nowMs = Date.now()) {
  if (!pet || pet.is_dead) {
    return { pet };
  }

  const lastMs = new Date(pet.last_simulated_at).getTime();
  if (!Number.isFinite(lastMs) || nowMs <= lastMs) {
    const actionUntilMs = pet.action_until ? new Date(pet.action_until).getTime() : 0;
    const sleepUntilMs = pet.sleep_until ? new Date(pet.sleep_until).getTime() : 0;
    const stillActiveAction = pet.active_action && actionUntilMs > nowMs ? pet.active_action : null;
    const stillSleepingNow =
      stillActiveAction === 'sleep' || (Number(pet.is_sleeping) === 1 && sleepUntilMs > nowMs);

    const updatedWithoutStep = {
      ...pet,
      is_sleeping: stillSleepingNow ? 1 : 0,
      sleep_until: stillSleepingNow ? pet.sleep_until : null,
      active_action: stillActiveAction,
      action_until: stillActiveAction ? pet.action_until : null
    };

    return { pet: updatedWithoutStep };
  }

  const elapsedSec = (nowMs - lastMs) / 1000;
  const speed = Math.max(1, Number(pet.time_speed) || 1);
  const totalGameHours = Math.min(MAX_DELTA_HOURS, (elapsedSec * speed) / SECONDS_PER_GAME_HOUR);

  let food = Number(pet.food ?? 10);
  let water = Number(pet.water ?? 10);
  let energy = Number(pet.energy ?? 10);
  let happiness = Number(pet.happiness ?? 8);
  let dirtyCount = Number(pet.dirty_count ?? 0);
  let isSick = Number(pet.is_sick ?? 0);
  let age = Number(pet.age ?? 0);
  let isDead = Number(pet.is_dead ?? 0);

  const actionUntilMs = pet.action_until ? new Date(pet.action_until).getTime() : 0;
  const sleepUntilMs = pet.sleep_until ? new Date(pet.sleep_until).getTime() : 0;

  if (totalGameHours > 0 && !isDead) {
    const steps = Math.max(1, Math.min(120, Math.ceil(totalGameHours * 20)));
    const dt = totalGameHours / steps;

    for (let i = 0; i < steps; i++) {
      const stepTimeMs = lastMs + ((i + 1) / steps) * (nowMs - lastMs);
      const isSleepingStep =
        (pet.active_action === 'sleep' && actionUntilMs > stepTimeMs) ||
        (Number(pet.is_sleeping) === 1 && sleepUntilMs > stepTimeMs);

      const foodDrain = isSleepingStep ? 0.12 : 0.25;
      const waterDrain = isSleepingStep ? 0.15 : 0.32;
      const happinessDrain = dirtyCount > 0 ? 0.18 + dirtyCount * 0.05 : 0.08;

      food = clamp(food - foodDrain * dt, 0, 10);
      water = clamp(water - waterDrain * dt, 0, 10);
      // Bine îngrijit (sătul, hidratat, odihnit, curat, sănătos) → fericirea crește singură
      const wellCared = food >= 7 && water >= 7 && energy >= 7 && dirtyCount === 0 && !isSick;
      if (wellCared) {
        happiness = clamp(happiness + HAPPINESS_GAIN_WELL_CARED * dt, 0, 10);
      } else {
        happiness = clamp(happiness - happinessDrain * dt, 0, 10);
      }

      if (isSleepingStep) {
        const sleepRate = Number(pet.lights_off) === 1 ? 1.8 : 1.1;
        // Plafonul limitează doar creșterea prin somn; nu mai trage energia în jos
        const maxEnergy = getMaxEnergy(food, water);
        if (energy < maxEnergy) {
          energy = clamp(Math.min(maxEnergy, energy + sleepRate * dt), 0, 10);
        }
      } else {
        energy = clamp(energy - 0.16 * dt, 0, 10);
      }

      // Face caca și singur, în timp (nu doar după masă)
      if (!isSleepingStep && dirtyCount < MAX_DIRTY && Math.random() < POOP_PER_GAME_HOUR * dt) {
        dirtyCount += 1;
        // La 5 caca se îmbolnăvește
        if (dirtyCount >= MAX_DIRTY) isSick = 1;
      }

      if (food >= 4 && water >= 4 && energy > 0 && !isSick) {
        age = Math.round((age + dt) * 10000) / 10000;
      }

      if (food <= 0 || water <= 0 || energy <= 0 || happiness <= 0) {
        isDead = 1;
        break;
      }
    }
  }

  const stillActiveAction = !isDead && pet.active_action && actionUntilMs > nowMs ? pet.active_action : null;
  const stillSleepingNow =
    !isDead &&
    (stillActiveAction === 'sleep' || (Number(pet.is_sleeping) === 1 && sleepUntilMs > nowMs));

  const updatedPet = {
    ...pet,
    age,
    food: round4(food),
    water: round4(water),
    energy: round4(energy),
    happiness: round4(happiness),
    dirty_count: dirtyCount,
    is_sick: isSick,
    is_dead: isDead ? 1 : 0,
    is_sleeping: stillSleepingNow ? 1 : 0,
    sleep_until: stillSleepingNow ? pet.sleep_until : null,
    active_action: stillActiveAction,
    action_until: stillActiveAction ? pet.action_until : null,
    last_simulated_at: new Date(nowMs).toISOString()
  };

  return { pet: updatedPet };
}

export function buildNotification(pet, nowMs = Date.now()) {
  if (!pet) return null;

  if (pet.is_dead) {
    if (Number(pet.death_notified) === 1) return null;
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

  if (pet.last_notified_at && nowMs - new Date(pet.last_notified_at).getTime() < NOTIFY_COOLDOWN_MS) {
    return null;
  }

  const low = [];
  if (pet.food < LOW_STAT_THRESHOLD) low.push(`food (${Math.round(pet.food * 10)}%)`);
  if (pet.water < LOW_STAT_THRESHOLD) low.push(`water (${Math.round(pet.water * 10)}%)`);
  if (pet.energy < LOW_STAT_THRESHOLD) low.push(`energy (${Math.round(pet.energy * 10)}%)`);
  if (pet.happiness < LOW_STAT_THRESHOLD) low.push(`happiness (${Math.round(pet.happiness * 10)}%)`);
  if (Number(pet.is_sick) === 1) low.push('bolnav');
  if (Number(pet.dirty_count) >= 3) low.push(`mizerie (${pet.dirty_count})`);

  if (low.length === 0) return null;
  return {
    type: 'low_stat',
    title: `Atenție la ${pet.name}!`,
    body: `Stare: ${low.join(', ')}.`
  };
}