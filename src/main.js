import { Game } from "./game/Game.js";
import { loadState, saveState, PRESETS } from "./state.js";

const canvas = document.getElementById("game-canvas");
const state = loadState();
const game = new Game(canvas, state);

const screens = {
  menu: document.getElementById("screen-menu"),
  briefing: document.getElementById("screen-briefing"),
  workshop: document.getElementById("screen-workshop"),
  tutorial: document.getElementById("screen-tutorial"),
  results: document.getElementById("screen-results"),
};

const hud = document.getElementById("hud");
const countdownEl = document.getElementById("countdown");

const els = {
  time: document.getElementById("hud-time"),
  speed: document.getElementById("hud-speed"),
  energy: document.getElementById("hud-energy"),
  hp: document.getElementById("hud-hp"),
  gates: document.getElementById("hud-gates"),
  hits: document.getElementById("hud-hits"),
  wind: document.getElementById("hud-wind"),
  best: document.getElementById("hud-best"),
  alpha: document.getElementById("rival-alpha"),
  bravo: document.getElementById("rival-bravo"),
  menuBest: document.getElementById("menu-best"),
  briefBest: document.getElementById("brief-best"),
};

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) {
    el.classList.toggle("hidden", key !== name);
  }
  const inFlight = name === "fly";
  hud.classList.toggle("hidden", !inFlight);
  if (inFlight) {
    for (const el of Object.values(screens)) el.classList.add("hidden");
  }

  if (name === "menu") {
    game.setPhase("menu");
    els.menuBest.textContent = state.bestScore || 0;
  } else if (name === "briefing") {
    game.setPhase("briefing");
    els.briefBest.textContent = state.bestScore || 0;
  } else if (name === "workshop" || name === "tutorial") {
    game.setPhase("menu");
  } else if (name === "results") {
    game.setPhase("finished");
  }

  saveState(state);
}

function startFlight() {
  for (const el of Object.values(screens)) el.classList.add("hidden");
  hud.classList.remove("hidden");
  game.startMission();
}

document.querySelectorAll("[data-go]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const go = btn.dataset.go;
    if (go === "fly") startFlight();
    else showScreen(go);
  });
});

document.getElementById("btn-launch").addEventListener("click", startFlight);

window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && (game.phase === "racing" || game.phase === "countdown")) {
    showScreen("menu");
  }
});

const droneKeys = ["maxSpeed", "thrust", "agility", "drag", "lift"];

function formatVal(key, value) {
  if (key === "drag" || key === "agility" || key === "lift") return Number(value).toFixed(2);
  return String(Math.round(value));
}

function syncSliders() {
  for (const key of droneKeys) {
    const input = document.getElementById(key);
    const label = document.getElementById(`val-${key}`);
    input.value = state.drone[key];
    label.textContent = formatVal(key, state.drone[key]);
  }
}

function readDrone() {
  const params = {};
  for (const key of droneKeys) params[key] = Number(document.getElementById(key).value);
  return params;
}

for (const key of droneKeys) {
  document.getElementById(key).addEventListener("input", () => {
    const params = readDrone();
    document.getElementById(`val-${key}`).textContent = formatVal(key, params[key]);
    game.applyDroneParams(params);
    saveState(state);
  });
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    game.applyDroneParams(preset);
    syncSliders();
    saveState(state);
  });
});

function rivalStatus(r) {
  if (r.crashed) return "CRASH";
  if (r.finished) return `${r.time.toFixed(1)}s`;
  if (game.phase === "racing" || game.phase === "countdown") return "RACING";
  return "READY";
}

game.onHud = (h) => {
  const flying = h.phase === "countdown" || h.phase === "racing";
  hud.classList.toggle("hidden", !flying && h.phase !== "finished");
  if (h.phase === "finished") hud.classList.add("hidden");

  countdownEl.classList.toggle("hidden", h.phase !== "countdown");
  if (h.phase === "countdown") {
    countdownEl.textContent = h.countdown > 0 ? String(h.countdown) : "GO";
  }

  els.time.textContent = h.time.toFixed(1);
  els.speed.textContent = Math.round(h.speed);
  els.energy.textContent = Math.round(h.energy);
  els.energy.parentElement.classList.toggle("warn", h.energy < 25);
  els.hp.textContent = Math.round(h.integrity);
  els.hp.parentElement.classList.toggle("warn", h.integrity < 35);
  els.gates.textContent = `${h.gates}/${h.gatesTotal}`;
  els.hits.textContent = h.collisions;
  els.wind.textContent = Math.round(h.wind);
  els.best.textContent = h.best;
  els.alpha.textContent = rivalStatus(h.alpha);
  els.bravo.textContent = rivalStatus(h.bravo);

  const objective = document.getElementById("objective");
  if (objective && h.phase === "racing") {
    if (h.onPadBlocked) {
      objective.textContent = `Need ${h.gatesLeft} more ring${h.gatesLeft === 1 ? "" : "s"} before finish counts!`;
    } else if (h.gatesLeft === 0) {
      objective.textContent = "All rings collected — land on the gold finish pad!";
    } else {
      objective.textContent = `Collect ALL gold rings (${h.gates}/${h.gatesTotal}) · then land to win`;
    }
  }
};

game.onResult = (r) => {
  saveState(state);
  document.getElementById("res-place").textContent = String(r.place);
  document.getElementById("res-score").textContent = String(r.score);
  document.getElementById("res-time").textContent = r.time.toFixed(1);
  document.getElementById("res-gates").textContent = `${r.gates}/${r.gatesTotal}`;
  document.getElementById("res-hits").textContent = String(r.collisions);
  document.getElementById("res-energy").textContent = String(r.energy);
  document.getElementById("res-alpha").textContent = r.alphaCrashed
    ? "CRASH"
    : r.alphaTime
      ? `${r.alphaTime.toFixed(1)}s`
      : "DNF";
  document.getElementById("res-bravo").textContent = r.bravoTime
    ? `${r.bravoTime.toFixed(1)}s`
    : "DNF";
  document.getElementById("res-best-msg").classList.toggle("hidden", !r.isBest);
  showScreen("results");
};

syncSliders();
els.menuBest.textContent = state.bestScore || 0;
showScreen("menu");
window.addEventListener("beforeunload", () => saveState(state));
