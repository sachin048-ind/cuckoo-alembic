// storage.js — best score per level and the mute setting, kept in localStorage.
// Every access is wrapped in try/catch: storage can be unavailable (private
// mode, blocked site data, quota). The game then simply doesn't remember.

const KEY = 'cuckoo-alembic-best-v1';

/** { [levelId]: { score, stars, purity } } */
export function loadBest() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) ?? {};
  } catch { /* unavailable or corrupt: start fresh */ }
  return {};
}

/** Saves `result` for the level if it beats the stored score. Returns true if it was a new best. */
export function saveBest(levelId, result) {
  const best = loadBest();
  const prev = best[levelId];
  if (prev && prev.score >= result.score) return false;
  best[levelId] = { score: result.score, stars: result.stars, purity: result.avgPurity };
  try { localStorage.setItem(KEY, JSON.stringify(best)); } catch { /* ignore */ }
  return true;
}

// The mute choice, remembered across visits.
const MUTE_KEY = 'cuckoo-alembic-muted-v1';

export function loadMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

export function saveMuted(muted) {
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* ignore */ }
}
