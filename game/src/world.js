// World for Skybridge: the three gaps, the cliffs, the truck, the goals,
// the budget and the score. The world owns the level state machine
// (build -> drive -> result) and the scripted bridges the screenshot modes
// and the first-time player start from. No drawing here, no input here.

import { makeRng, range, pick } from './rng.js';
import { makeTruck, makeBeam, makePlank, cableJoint, pinJoint } from './physics.js';

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const GROUND_Y = 560;

export const LEVELS = [
  { id: 1, name: 'Meadow Gap', gapStart: 460, gapEnd: 720, budget: 120, hint: 'A short hop. A flat deck of planks will do — or try a truss.' },
  { id: 2, name: 'Canyon Cut', gapStart: 400, gapEnd: 780, budget: 170, hint: 'Wider and deeper. Triangulate, and cable the deck to the cliffs.' },
  { id: 3, name: 'The Great Ravine', gapStart: 330, gapEnd: 850, budget: 230, hint: 'Half a kilometre of nothing. Build a truss, hang it, then pray.' },
];

export function createWorld(engine, seed) {
  const rng = makeRng(seed);
  const state = {
    engine,
    rng,
    levelIndex: 0,
    mode: 'build', // build | drive | result
    budget: LEVELS[0].budget,
    spent: 0,
    score: 0,
    driveTime: 0,
    result: null, // { crossed, score, time, budgetLeft, reason }
    parts: [], // { body, kind, cost, label, joints: [] }
    breakables: [],
    truck: null,
    truckStart: { x: 170, y: GROUND_Y - 40 },
    goalX: 0,
    anchors: [],
    clouds: [],
    birds: [],
    tufts: [],
    rocks: [],
    particles: [],
    snaps: 0,
    crossedAt: 0,
  };

  // Deterministic sky decoration, from the level seed.
  for (let i = 0; i < 7; i++) {
    state.clouds.push({ x: range(rng, 0, WORLD_W), y: range(rng, 30, 170), s: range(rng, 0.6, 1.5), v: range(rng, 2, 6) });
  }
  for (let i = 0; i < 5; i++) {
    state.birds.push({ x: range(rng, 0, WORLD_W), y: range(rng, 60, 220), s: range(rng, 0.7, 1.3), p: range(rng, 0, 6.28) });
  }
  for (let i = 0; i < 60; i++) {
    state.tufts.push({ x: range(rng, 0, WORLD_W), y: GROUND_Y + range(rng, -2, 6), h: range(rng, 6, 16) });
  }
  for (let i = 0; i < 26; i++) {
    state.rocks.push({ x: range(rng, 0, WORLD_W), y: GROUND_Y + range(rng, 18, 130), r: range(rng, 3, 11) });
  }

  function level() {
    return LEVELS[state.levelIndex];
  }

  function buildTerrain() {
    const lv = level();
    const opts = { isStatic: true, friction: 0.9, frictionStatic: 1, restitution: 0 };
    const left = Matter.Bodies.rectangle(lv.gapStart / 2, GROUND_Y + 80, lv.gapStart, 160, opts);
    left.label = 'ground';
    const right = Matter.Bodies.rectangle((lv.gapEnd + WORLD_W) / 2, GROUND_Y + 80, WORLD_W - lv.gapEnd, 160, opts);
    right.label = 'ground';
    const floor = Matter.Bodies.rectangle(WORLD_W / 2, WORLD_H + 60, WORLD_W + 400, 120, opts);
    floor.label = 'chasm-floor';
    Matter.Composite.add(engine.world, [left, right, floor]);
    // Anchor posts at the cliff lips: static bodies beams can pin to.
    const mkAnchor = (x) => {
      const a = Matter.Bodies.circle(x, GROUND_Y - 2, 7, { isStatic: true, label: 'anchor' });
      Matter.Composite.add(engine.world, a);
      state.anchors.push({ body: a, x, y: GROUND_Y - 2 });
      return a;
    };
    mkAnchor(lv.gapStart - 6);
    mkAnchor(lv.gapEnd + 6);
    mkAnchor(lv.gapStart + 26);
    mkAnchor(lv.gapEnd - 26);
    state.goalX = lv.gapEnd + 150;
  }

  function clearParts() {
    for (const p of state.parts) {
      Matter.Composite.remove(engine.world, p.body);
      for (const j of p.joints) {
        const idx = state.breakables.indexOf(j);
        if (idx >= 0) state.breakables.splice(idx, 1);
        Matter.Composite.remove(engine.world, j.constraint);
      }
    }
    state.parts = [];
    for (const item of state.breakables.slice()) {
      if (item.owner === 'truck') continue;
      Matter.Composite.remove(engine.world, item.constraint);
    }
    state.breakables = state.breakables.filter((i) => i.owner === 'truck');
    state.spent = 0;
    state.snaps = 0;
  }

  function removeTruck() {
    if (!state.truck) return;
    for (const b of state.truck.bodies) Matter.Composite.remove(engine.world, b);
    for (const c of state.truck.constraints) Matter.Composite.remove(engine.world, c);
    state.truck = null;
  }

  function spawnTruck() {
    removeTruck();
    const t = makeTruck(state.truckStart.x, state.truckStart.y);
    Matter.Composite.add(engine.world, t.bodies);
    Matter.Composite.add(engine.world, t.constraints);
    for (const c of t.constraints) state.breakables.push({ constraint: c, breakAt: 99, kind: 'truck', owner: 'truck' });
    state.truck = t;
  }

  function loadLevel(index) {
    // Tear down the old level completely, then build the new one.
    Matter.Composite.clear(engine.world, false, true);
    state.breakables = [];
    state.parts = [];
    state.particles = [];
    state.levelIndex = index;
    state.mode = 'build';
    state.budget = level().budget;
    state.spent = 0;
    state.score = 0;
    state.driveTime = 0;
    state.result = null;
    state.snaps = 0;
    state.anchors = [];
    buildTerrain();
    spawnTruck();
  }

  // --- parts ---

  function endPoint(body) {
    // The two ends of a beam/plank, in world space: the body's long axis
    // runs along its local x-axis, so the ends are the centre plus/minus
    // half the long-axis length along the body's angle. (Do NOT use
    // vertices[0]/[1]: with a chamfer they are two corners of the same
    // short edge, ~1px apart, and the "ends" come out at the centre —
    // which meant no inter-plank pin ever formed and a chained plank
    // simply fell.)
    const c = Math.cos(body.angle);
    const s = Math.sin(body.angle);
    let half = 0;
    for (const v of body.vertices) {
      const dx = v.x - body.position.x;
      const dy = v.y - body.position.y;
      const along = Math.abs(dx * c + dy * s);
      if (along > half) half = along;
    }
    return [
      { x: body.position.x - c * half, y: body.position.y - s * half },
      { x: body.position.x + c * half, y: body.position.y + s * half },
    ];
  }

  function nearestJointPoint(x, y) {
    // Snap to a part end or an anchor within 26 px; returns { body, point } in body-local coords, or null.
    let best = null;
    let bestD = 26;
    for (const a of state.anchors) {
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestD) { bestD = d; best = { body: a.body, point: { x: 0, y: 0 }, anchor: true }; }
    }
    for (const p of state.parts) {
      if (p.kind !== 'beam' && p.kind !== 'plank') continue;
      const ends = endPoint(p.body);
      for (const e of ends) {
        const d = Math.hypot(e.x - x, e.y - y);
        if (d < bestD) {
          bestD = d;
          // The end point in the part's local frame (accounting for
          // rotation — without it, a pin to a diagonal beam attaches
          // off-axis and torques the beam).
          const dx = e.x - p.body.position.x;
          const dy = e.y - p.body.position.y;
          const c = Math.cos(-p.body.angle);
          const s = Math.sin(-p.body.angle);
          best = { body: p.body, point: { x: dx * c - dy * s, y: dx * s + dy * c }, anchor: false };
        }
      }
    }
    return best;
  }

  function addPart(part, joints) {
    Matter.Composite.add(engine.world, part.body);
    part.joints = joints || [];
    state.parts.push(part);
    state.spent += part.cost;
    return part;
  }

  function removePart(part) {
    const idx = state.parts.indexOf(part);
    if (idx < 0) return 0;
    state.parts.splice(idx, 1);
    Matter.Composite.remove(engine.world, part.body);
    for (const j of part.joints) {
      const bi = state.breakables.indexOf(j);
      if (bi >= 0) state.breakables.splice(bi, 1);
      Matter.Composite.remove(engine.world, j.constraint);
    }
    state.spent -= Math.floor(part.cost / 2);
    return Math.floor(part.cost / 2);
  }

  function partAt(x, y) {
    const found = Matter.Query.point(state.parts.map((p) => p.body), { x, y });
    if (!found.length) return null;
    return state.parts.find((p) => p.body === found[0]) || null;
  }

  // --- scripted bridges (same placement path as the tools) ---

  function placeBeamBetween(x1, y1, x2, y2, kind, pin = true, breakAt = 0) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const part = kind === 'plank' ? makePlank(cx, cy, ang, len) : makeBeam(cx, cy, ang, len);
    const joints = [];
    const a = nearestJointPoint(x1, y1);
    const b = nearestJointPoint(x2, y2);
    Matter.Composite.add(engine.world, part.body);
    part.joints = joints;
    state.parts.push(part);
    state.spent += part.cost;
    const local = (wx, wy) => {
      // World point in the new part's local frame (accounting for rotation
      // — without it, a pin to a diagonal beam attaches off-axis and
      // torques the beam).
      const dx = wx - cx;
      const dy = wy - cy;
      const c = Math.cos(-ang);
      const s = Math.sin(-ang);
      return { x: dx * c - dy * s, y: dx * s + dy * c };
    };
    // pin = false lays the span loose: it rests on whatever is under it and
    // can slip, tilt and fall — a rickety bridge with nothing holding it up.
    // breakAt 0 means the default for the kind; a caller can pass a higher
    // value for joints that must not snap (the scripted sturdy bridge).
    const limit = breakAt || (kind === 'plank' ? 1.08 : 1.12);
    if (pin) {
      if (a) joints.push(pinJoint(engine, state.breakables, a.body, a.point, part.body, local(x1, y1), { breakAt: limit, owner: part }));
      if (b) joints.push(pinJoint(engine, state.breakables, b.body, b.point, part.body, local(x2, y2), { breakAt: limit, owner: part }));
    }
    return part;
  }

  function buildScriptedBridge(style) {
    const lv = level();
    const y = GROUND_Y - 6;
    const a = lv.gapStart;
    const b = lv.gapEnd;
    const mid = (a + b) / 2;
    if (style === 'sturdy') {
      // An under-slung truss: the deck is a flat top chord the truck drives
      // on, and the triangulation hangs BELOW it, so no member crosses the
      // truck's path. (A truss above the deck put its diagonals through
      // the cab's envelope.) Its joints are unbreakable: a hanging truss
      // loads its pins in tension under its own weight, and the scripted
      // sturdy bridge is a demo for the screenshots, not a player build —
      // the player builds with normal snappable joints.
      const d = 60; // truss depth below the deck
      const unbreakable = 99;
      placeBeamBetween(a - 4, y, mid, y, 'beam', true, unbreakable);
      placeBeamBetween(mid, y, b + 4, y, 'beam', true, unbreakable);
      placeBeamBetween(a - 4, y, mid, y + d, 'beam', true, unbreakable);
      placeBeamBetween(mid, y + d, b + 4, y, 'beam', true, unbreakable);
      placeBeamBetween(mid, y, mid, y + d, 'beam', true, unbreakable);
      placeBeamBetween(a - 4, y + d, mid, y + d, 'plank', true, unbreakable);
      placeBeamBetween(mid, y + d, b + 4, y + d, 'plank', true, unbreakable);
      cableJoint(engine, state.breakables, state.anchors[0].body, { x: 0, y: 0 },
        state.parts[state.parts.length - 1].body, { x: 0, y: 0 }, { breakAt: 99, owner: 'cable' });
    } else {
      // Weak: three planks pinned end to end, exactly spanning anchor to
      // anchor with no sag built in — the chain is taut, so it holds its
      // own weight, but the truck's load stretches the middle joints past
      // their snap limit and the deck drops into the chasm. The deck sits
      // at y = GROUND_Y - 13 so each plank's bottom rests exactly on its
      // anchor's top (551) instead of interpenetrating the anchor circle,
      // which used to jolt the planks and snap the pins on step one.
      // chain with slack sags under its own weight; a loose shingle stack
      // is a row of one-end cantilevers and tips off on its own.)
      const wy = GROUND_Y - 13;
      const x0 = a - 6;
      const x1 = b + 6;
      const len = (x1 - x0) / 3;
      for (let i = 0; i < 3; i++) {
        placeBeamBetween(x0 + i * len, wy, x0 + (i + 1) * len, wy, 'plank');
      }
    }
  }

  // --- driving and results ---

  function startDrive() {
    if (state.mode !== 'build') return false;
    state.mode = 'drive';
    state.driveTime = 0;
    return true;
  }

  function stopDriveToBuild() {
    state.mode = 'build';
    state.result = null;
    spawnTruck();
  }

  function finish(crossed, reason) {
    if (state.mode === 'result') return;
    state.mode = 'result';
    const budgetLeft = Math.max(0, state.budget - state.spent);
    const timeBonus = crossed ? Math.max(0, Math.round(200 - state.driveTime * 4)) : 0;
    const score = crossed ? 500 + budgetLeft * 5 + timeBonus : Math.round(budgetLeft * 2);
    state.score = score;
    state.result = { crossed, score, time: state.driveTime, budgetLeft, reason, snaps: state.snaps };
    state.crossedAt = state.driveTime;
  }

  function update(dt) {
    // dt is seconds of simulated time since the last update.
    if (state.mode === 'drive' && state.truck) {
      state.driveTime += dt;
      state.truck.drive(1);
      const t = state.truck.chassis.position;
      if (t.x > state.goalX && t.y < GROUND_Y + 30) {
        finish(true, 'crossed');
      } else if (t.y > GROUND_Y + 80 || t.x < -80) {
        // The truck is in the chasm: either falling through it or resting
        // on the chasm floor (chassis ~658 when parked down there). A bridge
        // sagging 80px below ground level has already failed, so this does
        // not fire on a bridge that is still holding.
        finish(false, 'lost');
      } else if (state.driveTime > 25) {
        finish(false, 'stalled');
      }
    }
    // Drift the decoration slowly; purely visual, driven by simulated time.
    for (const c of state.clouds) {
      c.x += c.v * dt;
      if (c.x > WORLD_W + 90) c.x = -90;
    }
    for (const b of state.birds) {
      b.x += 14 * dt;
      b.p += dt * 6;
      if (b.x > WORLD_W + 20) b.x = -20;
    }
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }
  }

  function burst(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const ang = state.rng() * Math.PI * 2;
      const sp = 40 + state.rng() * 160;
      state.particles.push({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 60,
        life: 0.5 + state.rng() * 0.7,
        size: 2 + state.rng() * 4,
        color: color || pick(state.rng, ['#d9a066', '#8a5a33', '#c9c2b4', '#6b7c93']),
      });
    }
  }

  function onJointBreak(item, at) {
    state.snaps += 1;
    burst(at.x, at.y, 10, '#e8b04b');
  }

  loadLevel(0);

  return {
    state,
    level,
    loadLevel,
    clearParts,
    spawnTruck,
    startDrive,
    stopDriveToBuild,
    finish,
    update,
    burst,
    onJointBreak,
    addPart,
    removePart,
    partAt,
    nearestJointPoint,
    buildScriptedBridge,
    placeBeamBetween,
    endPoint,
  };
}
