import { defaultBrain } from "./game/ClaudeBrain.js";

const STORAGE_KEY = "otto-drone-ai-challenge-v1";

export const PRESETS = {
  scout: { maxSpeed: 48, thrust: 38, agility: 2.0, drag: 0.91, lift: 1.25 },
  racer: { maxSpeed: 70, thrust: 55, agility: 2.4, drag: 0.94, lift: 1.0 },
  tank: { maxSpeed: 40, thrust: 45, agility: 1.2, drag: 0.88, lift: 1.4 },
};

export function defaultDrone() {
  return { maxSpeed: 55, thrust: 42, agility: 1.6, drag: 0.93, lift: 1.1 };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { drone: defaultDrone(), bestScore: 0, brain: defaultBrain() };
    const parsed = JSON.parse(raw);
    return {
      drone: { ...defaultDrone(), ...(parsed.drone || {}) },
      bestScore: parsed.bestScore || 0,
      brain: { ...defaultBrain(), ...(parsed.brain || {}) },
    };
  } catch {
    return { drone: defaultDrone(), bestScore: 0, brain: defaultBrain() };
  }
}

export function saveState(state) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      drone: state.drone,
      bestScore: state.bestScore || 0,
      brain: state.brain || defaultBrain(),
    }),
  );
}
