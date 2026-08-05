import { Game } from "./game/Game.js";
import { loadState, saveState, PRESETS } from "./state.js";
import { defaultBrain } from "./game/ClaudeBrain.js";

const canvas = document.getElementById("game-canvas");
const state = loadState();
if (!state.brain) state.brain = defaultBrain();
else state.brain = { ...defaultBrain(), ...state.brain };

const screens = {
  menu: document.getElementById("screen-menu"),
  briefing: document.getElementById("screen-briefing"),
  workshop: document.getElementById("screen-workshop"),
  brain: document.getElementById("screen-brain"),
  tutorial: document.getElementById("screen-tutorial"),
  results: document.getElementById("screen-results"),
};

const hud = document.getElementById("hud");
const countdownEl = document.getElementById("countdown");
const brainHud = document.getElementById("brain-hud");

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
  brainHudTarget: document.getElementById("brain-hud-target"),
  brainHudStatus: document.getElementById("brain-hud-status"),
  brainHudVision: document.getElementById("brain-hud-vision"),
  brainHudReason: document.getElementById("brain-hud-reason"),
  brainStatusLine: document.getElementById("brain-status-line"),
  brainSaveBadge: document.getElementById("brain-save-badge"),
};

let saveBadgeTimer = 0;
function flashSaved(text = "Saved") {
  const badge = els.brainSaveBadge;
  if (!badge) return;
  badge.textContent = text;
  badge.classList.remove("hidden");
  clearTimeout(saveBadgeTimer);
  saveBadgeTimer = setTimeout(() => badge.classList.add("hidden"), 1800);
}

/* —— Build Intelligence form (wired before Game so UI works even if WebGL fails) —— */
const brainFields = {
  enabled: document.getElementById("brain-enabled"),
  target: document.getElementById("brain-target"),
  apiKey: document.getElementById("brain-api-key"),
  model: document.getElementById("brain-model"),
  thinkInterval: document.getElementById("brain-thinkInterval"),
  temperature: document.getElementById("brain-temperature"),
  visionEnabled: document.getElementById("brain-vision"),
  visionInterval: document.getElementById("brain-visionInterval"),
  historyLength: document.getElementById("brain-historyLength"),
  systemPrompt: document.getElementById("brain-system"),
  skill: document.getElementById("brain-skill"),
};

function readBrainForm() {
  return {
    enabled: !!brainFields.enabled.checked,
    target: brainFields.target.value || "you",
    apiKey: brainFields.apiKey.value || "",
    model: brainFields.model.value || "claude-sonnet-4-20250514",
    thinkInterval: Number(brainFields.thinkInterval.value),
    temperature: Number(brainFields.temperature.value),
    visionEnabled: !!brainFields.visionEnabled.checked,
    visionInterval: Number(brainFields.visionInterval.value),
    historyLength: Number(brainFields.historyLength.value),
    systemPrompt: brainFields.systemPrompt.value,
    skill: brainFields.skill.value,
  };
}

function updateBrainStatusLine(flash) {
  if (!els.brainStatusLine) return;
  if (flash) {
    els.brainStatusLine.textContent = flash;
    return;
  }
  const b = { ...defaultBrain(), ...state.brain, ...readBrainForm() };
  if (!b.enabled) {
    els.brainStatusLine.textContent =
      "Brain offline — enable and add an API key to race autonomously.";
  } else if (!b.apiKey?.trim()) {
    els.brainStatusLine.textContent =
      "Enabled, but missing API key — Claude cannot reason yet.";
  } else {
    const who =
      b.target === "alpha" ? "α Alpha" : b.target === "bravo" ? "β Bravo" : "your drone";
    els.brainStatusLine.textContent = `Ready — Claude will pilot ${who} using your system prompt + skill.`;
  }
}

function syncBrainForm() {
  const b = { ...defaultBrain(), ...state.brain };
  brainFields.enabled.checked = !!b.enabled;
  brainFields.target.value = b.target || "you";
  brainFields.apiKey.value = b.apiKey || "";
  if (b.model && ![...brainFields.model.options].some((o) => o.value === b.model)) {
    const opt = document.createElement("option");
    opt.value = b.model;
    opt.textContent = b.model;
    brainFields.model.appendChild(opt);
  }
  brainFields.model.value = b.model || "claude-sonnet-4-20250514";
  brainFields.thinkInterval.value = b.thinkInterval ?? 0.85;
  brainFields.temperature.value = b.temperature ?? 0.2;
  brainFields.visionEnabled.checked = b.visionEnabled !== false;
  brainFields.visionInterval.value = b.visionInterval ?? 2;
  brainFields.historyLength.value = b.historyLength ?? 6;
  document.getElementById("val-thinkInterval").textContent = Number(
    brainFields.thinkInterval.value,
  ).toFixed(2);
  document.getElementById("val-temperature").textContent = Number(
    brainFields.temperature.value,
  ).toFixed(2);
  document.getElementById("val-visionInterval").textContent = Number(
    brainFields.visionInterval.value,
  ).toFixed(2);
  document.getElementById("val-historyLength").textContent = String(
    Math.round(Number(brainFields.historyLength.value)),
  );
  brainFields.systemPrompt.value = b.systemPrompt || "";
  brainFields.skill.value = b.skill || "";
  updateBrainStatusLine();
}

function persistBrainFromForm() {
  const brain = readBrainForm();
  state.brain = { ...defaultBrain(), ...brain };
  if (game) game.applyBrainConfig(state.brain);
  saveState(state);
  updateBrainStatusLine();
}

syncBrainForm();

let game = null;
try {
  game = new Game(canvas, state);
} catch (err) {
  console.error("Game failed to start (WebGL?)", err);
  els.brainStatusLine.textContent =
    "3D view failed to start, but Build Intelligence settings still save.";
}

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
    if (game) game.setPhase("menu");
    els.menuBest.textContent = state.bestScore || 0;
  } else if (name === "briefing") {
    if (game) game.setPhase("briefing");
    els.briefBest.textContent = state.bestScore || 0;
  } else if (name === "workshop" || name === "tutorial" || name === "brain") {
    if (game) game.setPhase("menu");
    if (name === "brain") syncBrainForm();
  } else if (name === "results") {
    if (game) game.setPhase("finished");
  }

  saveState(state);
}

function startFlight() {
  persistBrainFromForm();
  if (!game) {
    alert("Game renderer is not available in this browser.");
    return;
  }
  for (const el of Object.values(screens)) el.classList.add("hidden");
  hud.classList.remove("hidden");
  game.startMission();
}

document.querySelectorAll("[data-go]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const go = btn.dataset.go;
    if (go === "fly") startFlight();
    else {
      if (!screens.brain.classList.contains("hidden")) persistBrainFromForm();
      showScreen(go);
    }
  });
});

document.getElementById("btn-launch").addEventListener("click", startFlight);

window.addEventListener("keydown", (e) => {
  if (!game) return;
  const tag = e.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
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
    if (game) game.applyDroneParams(params);
    saveState(state);
  });
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    if (game) game.applyDroneParams(preset);
    else state.drone = { ...state.drone, ...preset };
    syncSliders();
    saveState(state);
  });
});

brainFields.thinkInterval.addEventListener("input", () => {
  document.getElementById("val-thinkInterval").textContent = Number(
    brainFields.thinkInterval.value,
  ).toFixed(2);
});
brainFields.temperature.addEventListener("input", () => {
  document.getElementById("val-temperature").textContent = Number(
    brainFields.temperature.value,
  ).toFixed(2);
});
brainFields.visionInterval.addEventListener("input", () => {
  document.getElementById("val-visionInterval").textContent = Number(
    brainFields.visionInterval.value,
  ).toFixed(2);
});
brainFields.historyLength.addEventListener("input", () => {
  document.getElementById("val-historyLength").textContent = String(
    Math.round(Number(brainFields.historyLength.value)),
  );
});

for (const key of [
  "enabled",
  "target",
  "model",
  "apiKey",
  "systemPrompt",
  "skill",
  "visionEnabled",
]) {
  brainFields[key].addEventListener("change", () => persistBrainFromForm());
}
brainFields.thinkInterval.addEventListener("change", () => persistBrainFromForm());
brainFields.temperature.addEventListener("change", () => persistBrainFromForm());
brainFields.visionInterval.addEventListener("change", () => persistBrainFromForm());
brainFields.historyLength.addEventListener("change", () => persistBrainFromForm());

// Autosave while typing so long prompts survive a reload or accidental navigation
let autosaveTimer = 0;
for (const key of ["apiKey", "systemPrompt", "skill"]) {
  brainFields[key].addEventListener("input", () => {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      persistBrainFromForm();
      flashSaved("Draft saved");
    }, 600);
  });
}

const brainDefaults = defaultBrain();
document.getElementById("btn-reset-system").addEventListener("click", () => {
  brainFields.systemPrompt.value = brainDefaults.systemPrompt;
  persistBrainFromForm();
  flashSaved("Prompt reset");
});
document.getElementById("btn-reset-skill").addEventListener("click", () => {
  brainFields.skill.value = brainDefaults.skill;
  persistBrainFromForm();
  flashSaved("Skill reset");
});

document.getElementById("btn-brain-save").addEventListener("click", () => {
  clearTimeout(autosaveTimer);
  persistBrainFromForm();
  flashSaved("Brain saved");
});

function rivalStatus(r) {
  if (r.crashed) return "CRASH";
  if (r.finished) return `${r.time.toFixed(1)}s`;
  if (game && (game.phase === "racing" || game.phase === "countdown")) return "RACING";
  return "READY";
}

if (game) {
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

    const showBrain = flying && h.brain?.enabled;
    brainHud.classList.toggle("hidden", !showBrain);
    if (showBrain) {
      const t = h.brain.target;
      els.brainHudTarget.textContent =
        t === "alpha" ? "α ALPHA" : t === "bravo" ? "β BRAVO" : "YOU";
      els.brainHudStatus.textContent = (h.brain.status || "—").toUpperCase();
      const v = h.brain.vision;
      els.brainHudVision.textContent =
        v === "attached" ? "CAM+" : v === "skipped" ? "CAM-" : v === "waiting" ? "CAM…" : "";
      els.brainHudReason.textContent = h.brain.error || h.brain.reason || "";
      brainHud.classList.toggle("err", h.brain.status === "error");
    }

    const objective = document.getElementById("objective");
    if (objective && h.phase === "racing") {
      if (h.onPadBlocked) {
        objective.textContent = `Need ${h.gatesLeft} more ring${h.gatesLeft === 1 ? "" : "s"} before finish counts!`;
      } else if (h.gatesLeft === 0) {
        objective.textContent = "All rings collected — land on the gold finish pad!";
      } else if (h.brain?.enabled && h.brain.target === "you") {
        objective.textContent = `Claude piloting · rings ${h.gates}/${h.gatesTotal}`;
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
}

syncSliders();
els.menuBest.textContent = state.bestScore || 0;
showScreen("menu");
window.addEventListener("beforeunload", () => {
  persistBrainFromForm();
  saveState(state);
});
