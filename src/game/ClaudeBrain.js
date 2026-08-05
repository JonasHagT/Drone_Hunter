/**
 * Claude-powered race intelligence.
 * Rich telemetry (+ optional sparse vision) drives periodic control decisions.
 */

const DEFAULT_SYSTEM = `You are the flight computer for a racing drone in Otto's voxel AI challenge.
Fly the course, collect every gold ring in order of the rings list, then land gently on the gold finish pad.
Use telemetry first: rings[].to (body-relative), clearance, hazards, and trail. The optional camera frame is a sparse visual check only.
Respond ONLY with compact JSON — no markdown, no prose.`;

const DEFAULT_SKILL = `# Racing skill
- Steer toward rings[0].to (f=forward, r=right, u=up in body frame).
- Prefer clear air: if clearance.f is low, yaw toward the more open of clearance.l / clearance.r and climb if needed.
- Brake (lower forward) near movers/fans and when approaching the finish pad.
- Cut corners only when clearance.f is high and the next ring is close in yaw.
- After rings is empty, approach finish.to slowly and land (climb negative near pad).`;

export function defaultBrain() {
  return {
    enabled: false,
    target: "you", // you | alpha | bravo
    apiKey: "",
    model: "claude-sonnet-4-20250514",
    temperature: 0.2,
    thinkInterval: 0.85,
    visionEnabled: true,
    visionInterval: 2.0,
    historyLength: 6,
    systemPrompt: DEFAULT_SYSTEM,
    skill: DEFAULT_SKILL,
  };
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function parseIntent(text) {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    return {
      forward: clamp(Number(obj.forward) || 0, -1, 1),
      yaw: clamp(Number(obj.yaw) || 0, -1, 1),
      climb: clamp(Number(obj.climb) || 0, -1, 1),
      reason: typeof obj.reason === "string" ? obj.reason.slice(0, 120) : "",
    };
  } catch {
    return null;
  }
}

/** Compact trail entry — enough to detect stuck / oscillation. */
function trailEntry(snapshot) {
  const c = snapshot.clearance || {};
  const n = snapshot.rings?.[0]?.to || snapshot.toNext || {};
  return {
    t: snapshot.time,
    p: snapshot.pos,
    spd: snapshot.speed,
    yaw: snapshot.yaw,
    cf: c.f ?? c.forward,
    nd: n.d ?? null,
    intent: snapshot.lastIntent
      ? {
          f: snapshot.lastIntent.forward,
          y: snapshot.lastIntent.yaw,
          c: snapshot.lastIntent.climb,
        }
      : null,
  };
}

export class ClaudeBrain {
  constructor(config = {}) {
    this.config = { ...defaultBrain(), ...config };
    this.intent = { forward: 0.55, yaw: 0, climb: 0, reason: "idle" };
    this.status = "idle"; // idle | thinking | ready | error | offline
    this.lastError = "";
    this.lastReason = "";
    this._timer = 0;
    this._visionAge = 999;
    this._inflight = false;
    this._abort = null;
    this._trail = [];
    this._cachedVision = null; // { data, mediaType, age }
    this.visionStatus = "off"; // off | waiting | attached | skipped
  }

  setConfig(config = {}) {
    this.config = { ...this.config, ...config };
  }

  reset() {
    this.intent = { forward: 0.55, yaw: 0, climb: 0, reason: "reset" };
    this.status = this.config.enabled ? "ready" : "offline";
    this.lastError = "";
    this.lastReason = "";
    this._timer = 0;
    this._visionAge = 999;
    this._trail = [];
    this._cachedVision = null;
    this.visionStatus = this.config.visionEnabled ? "waiting" : "off";
    if (this._abort) {
      this._abort.abort();
      this._abort = null;
    }
    this._inflight = false;
  }

  /** Axis shape matching Input.axis() for the player drone. */
  axis() {
    return {
      x: this.intent.yaw,
      y: this.intent.climb,
      z: -this.intent.forward,
    };
  }

  /** World-space steer hint for AI competitors. */
  steerHint(yaw) {
    const f = this.intent.forward;
    const turn = this.intent.yaw;
    const climb = this.intent.climb;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const sx = fx * f + Math.cos(yaw) * turn * 0.85;
    const sz = fz * f + Math.sin(yaw) * turn * 0.85;
    const sy = climb * 0.9 + 0.05;
    const len = Math.hypot(sx, sy, sz) || 1;
    return { x: sx / len, y: sy / len, z: sz / len };
  }

  /**
   * Call each frame while racing.
   * @param {() => object} snapshotFn telemetry builder
   * @param {() => ({data:string, mediaType:string}|null)} [visionFn] optional frame grabber
   */
  update(dt, snapshotFn, visionFn = null) {
    if (!this.config.enabled) {
      this.status = "offline";
      this.visionStatus = "off";
      return this.intent;
    }
    if (!this.config.apiKey?.trim()) {
      this.status = "error";
      this.lastError = "Add a Claude API key in Build Intelligence.";
      return this.intent;
    }

    this._timer += dt;
    this._visionAge += dt;

    const visionInterval = clamp(Number(this.config.visionInterval) || 2, 1, 8);
    if (
      this.config.visionEnabled &&
      typeof visionFn === "function" &&
      this._visionAge >= visionInterval
    ) {
      const frame = visionFn();
      if (frame?.data) {
        this._cachedVision = frame;
        this._visionAge = 0;
        this.visionStatus = "waiting";
      }
    }

    const interval = clamp(Number(this.config.thinkInterval) || 0.85, 0.35, 3);
    if (!this._inflight && this._timer >= interval) {
      this._timer = 0;
      const snap = snapshotFn();
      this._pushTrail(snap);
      this._request(snap);
    }
    return this.intent;
  }

  _pushTrail(snapshot) {
    const max = clamp(Math.round(Number(this.config.historyLength) || 6), 0, 12);
    if (max <= 0) {
      this._trail = [];
      return;
    }
    this._trail.push(trailEntry(snapshot));
    while (this._trail.length > max) this._trail.shift();
  }

  async _request(snapshot) {
    this._inflight = true;
    this.status = "thinking";
    if (this._abort) this._abort.abort();
    this._abort = new AbortController();

    const payload = {
      ...snapshot,
      trail: this._trail.slice(0, -1), // prior ticks only (current is the live fields)
      visionNote: this.config.visionEnabled
        ? "A single downscaled chase-cam JPEG may be attached when a fresh frame is due (~every visionInterval)."
        : "Vision disabled — trust telemetry.",
    };
    // Never put raw image bytes into the JSON telemetry blob
    delete payload._vision;

    const system = [
      this.config.systemPrompt?.trim() || DEFAULT_SYSTEM,
      "",
      "## Skill",
      this.config.skill?.trim() || DEFAULT_SKILL,
      "",
      "## Telemetry legend",
      "pos/vel/yaw/speed: craft state. yaw=0 faces -Z world.",
      "rings: remaining gold rings in course order. Each has xyz world + to:{f,r,u,d} body-relative (forward/right/up/dist).",
      "path: next waypoints. finish.to: body-relative to landing pad.",
      "clearance {f,l,r,u,d}: free meters before obstacle.",
      "hazards.movers / hazards.fans: nearby threats (world xyz, body to{}, fan dir).",
      "trail: recent compact history for stuck/oscillation detection.",
      "goal: collect all rings then land on finish (low speed).",
      "",
      "## Control schema",
      'Return JSON: {"forward":-1..1,"yaw":-1..1,"climb":-1..1,"reason":"short"}',
      "forward: +thrust along facing, -brake/reverse",
      "yaw: -left +right",
      "climb: +up -down",
    ].join("\n");

    const textBlock = {
      type: "text",
      text: [
        "Telemetry for one control tick (JSON):",
        JSON.stringify(payload),
        "Choose the next control intent.",
      ].join("\n"),
    };

    const content = [textBlock];
    const attachVision =
      this.config.visionEnabled &&
      this._cachedVision?.data &&
      this._visionAge < clamp(Number(this.config.visionInterval) || 2, 1, 8) + 0.05;

    if (attachVision) {
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: this._cachedVision.mediaType || "image/jpeg",
          data: this._cachedVision.data,
        },
      });
      this.visionStatus = "attached";
      // Consume frame so we don't re-send the same image every think tick
      this._cachedVision = null;
    } else {
      this.visionStatus = this.config.visionEnabled ? "skipped" : "off";
    }

    try {
      const res = await fetch("/api/claude/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.config.apiKey.trim(),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: this.config.model || "claude-sonnet-4-20250514",
          max_tokens: 180,
          temperature: clamp(Number(this.config.temperature) || 0.2, 0, 1),
          system,
          messages: [{ role: "user", content }],
        }),
        signal: this._abort.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`Claude ${res.status}: ${errText.slice(0, 160) || res.statusText}`);
      }

      const data = await res.json();
      const text = (data.content || [])
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      const intent = parseIntent(text);
      if (!intent) throw new Error("Could not parse Claude control JSON.");

      this.intent = intent;
      this.lastReason = intent.reason || "";
      this.status = "ready";
      this.lastError = "";
    } catch (err) {
      if (err?.name === "AbortError") return;
      this.status = "error";
      this.lastError = err?.message || "Claude request failed";
      this.intent = {
        forward: 0.35,
        yaw: 0,
        climb: 0.05,
        reason: "fallback",
      };
    } finally {
      this._inflight = false;
    }
  }

  dispose() {
    if (this._abort) this._abort.abort();
    this._inflight = false;
  }
}
