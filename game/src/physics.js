// Physics for Skybridge: the matter-js engine, a fixed-step runner, the
// part materials and the breakable joints that let a bad bridge fail.
// The simulation never reads the clock: every step is exactly 1/60 s, so a
// scene replayed from the same seed plays the same way every time.

const STEP_MS = 1000 / 60;

export function createPhysics() {
  const engine = Matter.Engine.create({
    enableSleeping: false,
    // More solver passes than Matter's default (6/4): a bridge under the
    // truck's weight sags less, so the deck stays flat enough for the
    // truck to roll across without launching off an uneven joint.
    positionIterations: 12,
    velocityIterations: 8,
  });
  engine.gravity.y = 1;
  engine.gravity.x = 0;
  return engine;
}

// One simulation tick. After the engine step, every breakable joint is
// checked: a joint stretched past its limit snaps (the constraint is
// removed and reported), which is what makes an overloaded bridge collapse.
// The pin points are body-local, so they are rotated by the body's angle
// to get their true world positions — without the rotation the check
// measures the wrong distance on any body that has turned.
function worldPoint(body, point) {
  if (!body) return point;
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return {
    x: body.position.x + point.x * c - point.y * s,
    y: body.position.y + point.x * s + point.y * c,
  };
}

export function stepPhysics(engine, breakables, onBreak) {
  Matter.Engine.update(engine, STEP_MS);
  for (let i = breakables.length - 1; i >= 0; i--) {
    const item = breakables[i];
    // breakAt >= 10 means unbreakable (the truck's axles): the solver's
    // residual alone must never detach a wheel.
    if (item.breakAt >= 10) continue;
    const c = item.constraint;
    const a = c.bodyA ? worldPoint(c.bodyA, c.pointA || { x: 0, y: 0 }) : c.pointA;
    const b = c.bodyB ? worldPoint(c.bodyB, c.pointB || { x: 0, y: 0 }) : c.pointB;
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const rest = c.length || 0;
    // A pin's rest length is ~0 (its points coincide), so a pure ratio
    // threshold is sub-pixel and the joint snaps from the solver's own
    // residual on the first step. The 9px absolute slack absorbs that
    // noise and the few px a taut chain sags under its own weight (it
    // creeps over hundreds of steps); only a real overload — the truck —
    // stretches a joint past it.
    if (len > rest * item.breakAt + 9) {
      Matter.Composite.remove(engine.world, c);
      breakables.splice(i, 1);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      onBreak(item, mid);
    }
  }
}

// A pin joint between two bodies (or a body and a fixed world point).
// Returns a record the stepper watches for overstretch.
export function pinJoint(engine, breakables, bodyA, pointA, bodyB, pointB, opts) {
  const rest = Math.hypot(
    (bodyB ? bodyB.position.x + pointB.x : pointB.x) - (bodyA ? bodyA.position.x + pointA.x : pointA.x),
    (bodyB ? bodyB.position.y + pointB.y : pointB.y) - (bodyA ? bodyA.position.y + pointA.y : pointA.y),
  );
  const c = Matter.Constraint.create({
    bodyA: bodyA || undefined,
    pointA,
    bodyB: bodyB || undefined,
    pointB,
    length: rest,
    stiffness: 1,
    damping: 0.08,
    render: { visible: false },
  });
  Matter.Composite.add(engine.world, c);
  const item = {
    constraint: c,
    breakAt: opts && opts.breakAt ? opts.breakAt : 1.12,
    kind: opts && opts.kind ? opts.kind : 'pin',
    owner: opts && opts.owner ? opts.owner : null,
  };
  breakables.push(item);
  return item;
}

// A cable: a long constraint that only pulls (it goes slack instead of
// pushing). Matter constraints are rigid, so a cable is modelled as a
// stiff constraint with a slightly longer rest length; it still snaps.
export function cableJoint(engine, breakables, bodyA, pointA, bodyB, pointB, opts) {
  const item = pinJoint(engine, breakables, bodyA, pointA, bodyB, pointB, {
    breakAt: opts && opts.breakAt ? opts.breakAt : 1.16,
    kind: 'cable',
    owner: opts && opts.owner ? opts.owner : null,
  });
  item.constraint.stiffness = 0.92;
  return item;
}

// --- Part factories. Each returns { body, cost, kind, label }. ---

export function makeBeam(x, y, angle, len) {
  const body = Matter.Bodies.rectangle(x, y, len, 10, {
    angle,
    density: 0.0022,
    friction: 0.6,
    frictionStatic: 0.8,
    restitution: 0.05,
    chamfer: { radius: 2 },
  });
  body.label = 'beam';
  return { body, cost: Math.max(6, Math.round(len / 9)), kind: 'beam', label: 'Steel beam' };
}

export function makePlank(x, y, angle, len) {
  const body = Matter.Bodies.rectangle(x, y, len, 8, {
    angle,
    density: 0.0011,
    friction: 0.7,
    frictionStatic: 0.9,
    restitution: 0.08,
    chamfer: { radius: 2 },
  });
  body.label = 'plank';
  return { body, cost: Math.max(4, Math.round(len / 14)), kind: 'plank', label: 'Wood plank' };
}

export function makeBlock(x, y) {
  const body = Matter.Bodies.rectangle(x, y, 44, 44, {
    density: 0.0016,
    friction: 0.8,
    frictionStatic: 1.0,
    restitution: 0.05,
    chamfer: { radius: 4 },
  });
  body.label = 'block';
  return { body, cost: 8, kind: 'block', label: 'Crate block' };
}

export function makeWheel(x, y) {
  const body = Matter.Bodies.circle(x, y, 26, {
    density: 0.0012,
    friction: 0.25,
    frictionStatic: 0.4,
    restitution: 0.45,
  });
  body.label = 'wheel';
  return { body, cost: 10, kind: 'wheel', label: 'Wheel' };
}

export function makeWreckingBall(x, y) {
  const body = Matter.Bodies.circle(x, y, 30, {
    density: 0.006,
    friction: 0.4,
    frictionStatic: 0.6,
    restitution: 0.15,
  });
  body.label = 'ball';
  return { body, cost: 12, kind: 'ball', label: 'Wrecking ball' };
}

// The truck: a chassis, a cab and two wheels joined by axle constraints.
// drive() spins the wheels and pushes the chassis; it returns nothing.
export function makeTruck(x, y) {
  const chassis = Matter.Bodies.rectangle(x, y, 96, 24, {
    density: 0.0028,
    friction: 0.4,
    frictionStatic: 0.6,
    restitution: 0.05,
    chamfer: { radius: 5 },
  });
  chassis.label = 'truck-chassis';
  const cab = Matter.Bodies.rectangle(x + 22, y - 22, 34, 30, {
    density: 0.0022,
    friction: 0.4,
    restitution: 0.05,
    chamfer: { radius: 4 },
  });
  cab.label = 'truck-cab';
  const wheelA = Matter.Bodies.circle(x - 30, y + 14, 18, {
    density: 0.002,
    friction: 0.9,
    frictionStatic: 1.0,
    restitution: 0.1,
  });
  wheelA.label = 'truck-wheel';
  const wheelB = Matter.Bodies.circle(x + 32, y + 14, 18, {
    density: 0.002,
    friction: 0.9,
    frictionStatic: 1.0,
    restitution: 0.1,
  });
  wheelB.label = 'truck-wheel';
  const weld = Matter.Constraint.create({
    bodyA: chassis, pointA: { x: 22, y: -12 },
    bodyB: cab, pointB: { x: 0, y: 12 },
    length: 0, stiffness: 1, render: { visible: false },
  });
  const axleA = Matter.Constraint.create({
    bodyA: chassis, pointA: { x: -30, y: 10 },
    bodyB: wheelA, pointB: { x: 0, y: 0 },
    length: 0, stiffness: 0.9, damping: 0.2, render: { visible: false },
  });
  const axleB = Matter.Constraint.create({
    bodyA: chassis, pointA: { x: 32, y: 10 },
    bodyB: wheelB, pointB: { x: 0, y: 0 },
    length: 0, stiffness: 0.9, damping: 0.2, render: { visible: false },
  });
  return {
    bodies: [chassis, cab, wheelA, wheelB],
    constraints: [weld, axleA, axleB],
    chassis,
    wheels: [wheelA, wheelB],
    drive(power) {
      // Wheel speed sets the road speed: 0.09 rad/step on an 18px wheel is
      // about 100 px/s. Faster than that and the truck can jump a gap
      // instead of needing a bridge to carry it across, and it bounces
      // and tips off a deck that sags under it — so the speed is capped
      // here, not just by the wheels.
      const target = 0.09 * power;
      for (const w of [wheelA, wheelB]) {
        const next = w.angularVelocity + (target - w.angularVelocity) * 0.12;
        Matter.Body.setAngularVelocity(w, next);
      }
      Matter.Body.applyForce(chassis, chassis.position, { x: 0.0016 * power * chassis.mass, y: 0 });
      if (chassis.velocity.x > 1.9) {
        Matter.Body.setVelocity(chassis, { x: 1.9, y: chassis.velocity.y });
      }
    },
    speed() {
      return Math.hypot(chassis.velocity.x, chassis.velocity.y);
    },
  };
}
