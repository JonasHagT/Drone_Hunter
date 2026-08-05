/**
 * Claude-powered race intelligence.
 * User-authored system prompt + skills drive periodic control decisions.
 */

const DEFAULT_SYSTEM = `You are the flight computer for a racing drone in Otto's voxel AI challenge.
Fly the course, collect every gold ring, then land gently on the gold finish pad.
Respond ONLY with compact JSON — no markdown, no prose.`;

const DEFAULT_SKILL = `# Racing skill
- Prefer clear air over raw speed near walls, fans, and movers.
- Cut corners only when forward clearance is high.
- Climb early for bridges and caves; descend for low rings.
- After all rings, approach the finish pad slowly and land.`;

export function defaultBrain() {
  return {
    enabled: false,
    target: "you", // you | alpha | bravo
    apiKey: "",
    model: "claude-sonnet-4-20250514",
    temperature: 0.2,
    thinkInterval: 0.85,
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

export class ClaudeBrain {
  constructor(config = {}) {
    this.config = { ...defaultBrain(), ...config };
    this.intent = { forward: 0.55, yaw: 0, climb: 0, reason: "idle" };
    this.status = "idle"; // idle | thinking | ready | error | offline
    this.lastError = "";
    this.lastReason = "";
    this._timer = 0;
    this._inflight = false;
    this._abort = null;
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
    // yaw intent bends left/right relative to facing
    const sx = fx * f + Math.cos(yaw) * turn * 0.85;
    const sz = fz * f + Math.sin(yaw) * turn * 0.85;
    const sy = climb * 0.9 + 0.05;
    const len = Math.hypot(sx, sy, sz) || 1;
    return { x: sx / len, y: sy / len, z: sz / len };
  }

  /**
   * Call each frame while racing. Triggers Claude on thinkInterval.
   * @param {() => object} snapshotFn sensor / telemetry builder
   */
  update(dt, snapshotFn) {
    if (!this.config.enabled) {
      this.status = "offline";
      return this.intent;
    }
    if (!this.config.apiKey?.trim()) {
      this.status = "error";
      this.lastError = "Add a Claude API key in Build Intelligence.";
      return this.intent;
    }

    this._timer += dt;
    const interval = clamp(Number(this.config.thinkInterval) || 0.85, 0.35, 3);
    if (!this._inflight && this._timer >= interval) {
      this._timer = 0;
      this._request(snapshotFn());
    }
    return this.intent;
  }

  async _request(snapshot) {
    this._inflight = true;
    this.status = "thinking";
    if (this._abort) this._abort.abort();
    this._abort = new AbortController();

    const system = [
      this.config.systemPrompt?.trim() || DEFAULT_SYSTEM,
      "",
      "## Skill",
      this.config.skill?.trim() || DEFAULT_SKILL,
      "",
      "## Control schema",
      'Return JSON: {"forward":-1..1,"yaw":-1..1,"climb":-1..1,"reason":"short"}',
      "forward: +thrust along facing, -brake/reverse",
      "yaw: -left +right",
      "climb: +up -down",
    ].join("\n");

    const user = [
      "Telemetry snapshot for one control tick:",
      JSON.stringify(snapshot),
      "Choose the next control intent.",
    ].join("\n");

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
          messages: [{ role: "user", content: user }],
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
      // Soft fallback: keep mild forward so the craft does not stall mid-course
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
