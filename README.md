# Drone Hunter

*A voxel sky-race where your airframe, your path, and your patience all get graded.*

Otto’s Drone Hunter is a browser-based AI challenge course: Minecraft-inspired blocks, gold rings that actually matter, industrial fans that shove you around, and two rival drones with the same stats you tuned — but very different brains.

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) · stack is **Vite + Three.js** (vanilla ES modules, no React).

---

## The pitch

You don’t “explore an open world.” You run a mission:

1. Sit on the charging pad  
2. Survive the countdown  
3. Collect **every** gold ring on a long, hairpin course  
4. Land clean on the gold finish pad  

Miss a ring and the pad won’t count. Nail them all and two confetti cannons go off like you stole the podium.

---

## Controls

| Keys | Action |
|------|--------|
| **W / S** | Forward / back |
| **A / D** | Turn |
| **Space / Shift** | Climb / descend |
| **Esc** | Abort to menu |

Camera is a fixed chase cam — no mouse look, no pointer lock. Face the course, fly the course.

---

## How the game is built

### Architecture (mental map)

```
index.html + main.js     UI screens, HUD, workshop sliders
        │
        ▼
     Game.js             Race loop, phases, scoring, camera
        │
        ├── Drone.js           Player physics + energy
        ├── AICompetitor.js    α Alpha / β Bravo
        ├── Course.js          Track layout, rings, fans, movers
        ├── voxel.js           Instanced block world
        ├── ConfettiCannons.js Finish celebration + sound
        └── Input.js           Keyboard only
```

`state.js` persists drone presets and best score in `localStorage`.

### Race phases

`Game` runs a simple state machine:

`menu → briefing → countdown → racing → finished`

- **Countdown** — drone locked to the pad  
- **Racing** — physics, rings, wind, rivals, corridor bounds  
- **Finished** — score, confetti, results overlay  

Win condition is strict on purpose:

```text
all rings collected  AND  soft landing on the finish pad
```

### Player drone

`Drone.js` is arcade-sim hybrid:

- Thrust along facing (W/S), yaw from A/D  
- Energy drains while you work the sticks, regenerates when you coast  
- Low energy slows you — it doesn’t brick you mid-air  
- Soft corridor walls keep you from flying into the void  

Workshop sliders (speed, thrust, agility, drag, lift) rewrite the same param object the AI reads.

### The rivals — same wings, different egos

Both **α Alpha** and **β Bravo** use **your** drone settings (`maxSpeed`, `thrust`, `agility`, `drag`).

What changes is *navigation style*:

| | α Alpha | β Bravo |
|--|---------|---------|
| Path | Tighter, riskier shortcuts | Centered, look-ahead path |
| Obstacles | Aggressive | Clears space, brakes near walls |
| Personality | Cuts corners, can crash | Steady, boringly competent |

They steer with multi-direction probes (“is forward clear? left? climb?”), blend toward upcoming waypoints, and unstick if they wedge into geometry. You’re not racing cheats — you’re racing two policies.

### The course

`Course.js` builds a **~2× long** voxel track along +Z:

- Warm-up straight → sharp hairpins → river bridge → cave → zigzag canyon  
- Moving stone slabs, multi-axis industrial fans, lava shoulders  
- Finish beacon + pad  

Rings (gates) sit on the racing line. Terrain is mostly visual; collision focuses on structures, movers, and soft lane bounds so the frame rate stays friendly.

### Voxels without melting your laptop

`voxel.js` batches cubes into `InstancedMesh`es by material. Grass/dirt are decorative; solid colliders are reserved for things that should actually *thud*. Sphere-vs-AABB checks keep hits cheap.

### Wind & chaos

Fans publish directional force fields (up, down, left, right, forward, reverse). Some pulse on timers. Player and AI sample `getWindAt(position)` every frame — same physics soup, different reactions.

### Victory theater

Cross the line clean and `ConfettiCannons` fires two ground cannons aimed at ~half course max height, with a synthesized boom (Web Audio — no asset pack required). Results wait a beat so you can enjoy the mess.

---

## Scoring (the honest math)

Roughly:

```text
score ≈ finish bonus
      + rings × points
      + energy remaining
      − time
      − collisions
```

Best score sticks in local storage. Beat yourself. Then beat Alpha. Then pretend Bravo wasn’t judging you.

---

## Project layout

```text
Otto-drone-hunter / Drone_Hunter
├── index.html          Screens + HUD chrome
├── src/
│   ├── main.js         UI wiring
│   ├── state.js        Persist drone + best score
│   ├── style.css       Voxel-panel UI
│   └── game/
│       ├── Game.js
│       ├── Drone.js
│       ├── AICompetitor.js
│       ├── Course.js
│       ├── voxel.js
│       ├── ConfettiCannons.js
│       └── Input.js
├── package.json
└── vite.config.js
```

---

## Why this design

- **Clear start / clear end** — it’s a challenge, not a sandbox fog walk  
- **Rings gate the win** — you can’t cheese the pad  
- **Shared airframe** — AI difficulty is *behavior*, not secret speed hacks  
- **Readable voxels** — landmarks you can learn, then invent better lines  

Tune it. Break a hairpin. Blame the fan. Fire the cannons.

*Built for curiosity, kept for the rematch.*
