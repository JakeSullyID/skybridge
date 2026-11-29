// Skybridge entry point: boots the engine, wires the toolbar and HUD, runs
// the fixed-step game loop, and sets up the deterministic screenshot modes
// (?shot=cover|start|tools|result). The game is original: a 2D physics
// sandbox where the player builds a bridge across a chasm from beams,
// planks, cables, blocks, wheels and a wrecking ball, then drives a truck
// across it. Real collapse physics — a bad bridge fails.

import { createPhysics, stepPhysics, makeBlock, makeWheel } from './physics.js';
import { createWorld, LEVELS, WORLD_W, WORLD_H, GROUND_Y } from './world.js';
import { createTools, TOOLS } from './tools.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const STEP = 1 / 60;

function qs(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function buildGame() {
  const canvas = document.getElementById('scene');
  canvas.width = WORLD_W;
  canvas.height = WORLD_H;
  const audio = createAudio();
  const engine = createPhysics();
  const seed = Number(qs('seed') || '7');
  const world = createWorld(engine, seed);
  const tools = createTools(world, audio);
  const renderer = createRenderer(canvas);

  const hud = {
    budget: document.getElementById('budget'),
    score: document.getElementById('score'),
    level: document.getElementById('level-name'),
    mode: document.getElementById('mode'),
    hint: document.getElementById('hint'),
    result: document.getElementById('result'),
    resultTitle: document.getElementById('result-title'),
    resultBody: document.getElementById('result-body'),
    driveBtn: document.getElementById('drive-btn'),
    clearBtn: document.getElementById('clear-btn'),
    soundBtn: document.getElementById('sound-btn'),
    toolbar: document.getElementById('toolbar'),
    levels: document.getElementById('levels'),
  };

  let frozen = false;
  let acc = 0;
  let last = performance.now();
  let shotMode = qs('shot') || '';

  // --- toolbar ---
  for (const tool of TOOLS) {
    const btn = document.createElement('button');
    btn.className = 'tool';
    btn.dataset.tool = tool.id;
    btn.title = `${tool.name} [${tool.key}] — ${tool.hint}`;
    btn.innerHTML = `<span class="t-ico">${toolIcon(tool.id)}</span><span class="t-name">${tool.name}</span><span class="t-key">${tool.key}</span>`;
    btn.addEventListener('click', () => {
      tools.select(tool.id);
      refreshToolbar();
    });
    hud.toolbar.appendChild(btn);
  }

  function toolIcon(id) {
    const icons = { beam: '▬', plank: '▭', cable: '⌒', block: '▣', wheel: '◉', ball: '●', erase: '✕' };
    return icons[id] || '?';
  }

  for (const lv of LEVELS) {
    const btn = document.createElement('button');
    btn.className = 'level-btn';
    btn.dataset.level = String(lv.id - 1);
    btn.textContent = `${lv.id}. ${lv.name}`;
    btn.addEventListener('click', () => {
      world.loadLevel(lv.id - 1);
      refreshAll();
    });
    hud.levels.appendChild(btn);
  }

  hud.driveBtn.addEventListener('click', toggleDrive);
  hud.clearBtn.addEventListener('click', () => {
    if (world.state.mode !== 'build') return;
    world.clearParts();
    world.spawnTruck();
    audio.erase();
    refreshAll();
  });
  hud.soundBtn.addEventListener('click', () => {
    audio.setMuted(!audio.isMuted());
    hud.soundBtn.textContent = audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  });
  document.getElementById('rebuild-btn').addEventListener('click', () => {
    world.stopDriveToBuild();
    refreshAll();
  });
  document.getElementById('retry-btn').addEventListener('click', () => {
    world.clearParts();
    world.loadLevel(world.state.levelIndex);
    refreshAll();
  });
  document.getElementById('next-btn').addEventListener('click', () => {
    const next = Math.min(LEVELS.length - 1, world.state.levelIndex + 1);
    world.loadLevel(next);
    refreshAll();
  });

  function toggleDrive() {
    const s = world.state;
    if (s.mode === 'build') {
      if (world.startDrive()) {
        audio.engineStart();
        hud.driveBtn.textContent = '■ Stop truck';
      }
    } else if (s.mode === 'drive') {
      audio.engineStop();
      world.stopDriveToBuild();
      hud.driveBtn.textContent = '▶ Drive the truck';
    }
    refreshAll();
  }

  function refreshToolbar() {
    for (const btn of hud.toolbar.querySelectorAll('.tool')) {
      btn.classList.toggle('active', btn.dataset.tool === tools.state.selected);
    }
    const tool = TOOLS.find((t) => t.id === tools.state.selected);
    hud.hint.textContent = tool ? tool.hint : '';
  }

  function refreshAll() {
    const s = world.state;
    const lv = world.level();
    hud.level.textContent = `${lv.id}. ${lv.name} — gap ${lv.gapEnd - lv.gapStart}px`;
    hud.budget.textContent = `$${Math.max(0, s.budget - s.spent)} left of $${s.budget}`;
    hud.score.textContent = `Score ${s.score}`;
    hud.mode.textContent = s.mode === 'build' ? 'BUILD' : s.mode === 'drive' ? 'DRIVING' : 'RESULT';
    hud.hint.textContent = s.mode === 'build'
      ? (TOOLS.find((t) => t.id === tools.state.selected) || {}).hint || ''
      : s.mode === 'drive' ? 'The truck is rolling — watch the bridge hold… or not.' : '';
    for (const btn of hud.levels.querySelectorAll('.level-btn')) {
      btn.classList.toggle('active', Number(btn.dataset.level) === s.levelIndex);
    }
    hud.driveBtn.textContent = s.mode === 'drive' ? '■ Stop truck' : '▶ Drive the truck';
    hud.driveBtn.disabled = s.mode === 'result';
    if (s.mode === 'result' && s.result) {
      hud.result.hidden = false;
      hud.resultTitle.textContent = s.result.crossed ? '🎉 CROSSED!' : '💥 BRIDGE FAILED';
      hud.resultTitle.className = s.result.crossed ? 'good' : 'bad';
      hud.resultBody.innerHTML =
        `Score <b>${s.result.score}</b> &nbsp;·&nbsp; Time ${s.result.time.toFixed(1)}s &nbsp;·&nbsp; ` +
        `Budget left $${s.result.budgetLeft} &nbsp;·&nbsp; Joints snapped: ${s.result.snaps}` +
        (s.result.crossed ? '<br>Your bridge held. The truck made it across!' : '<br>Reason: ' + resultReason(s.result.reason));
      document.getElementById('next-btn').style.display = s.result.crossed && s.levelIndex < LEVELS.length - 1 ? '' : 'none';
    } else {
      hud.result.hidden = true;
    }
    refreshToolbar();
  }

  function resultReason(reason) {
    if (reason === 'lost') return 'the truck fell into the chasm.';
    if (reason === 'stalled') return 'the truck never made it — stuck or too slow.';
    return 'the bridge gave way.';
  }

  // --- input ---
  createInput(canvas, {
    audioUnlock() { audio.unlock(); },
    pointerDown(x, y) {
      if (world.state.mode !== 'build') return;
      audio.unlock();
      tools.beginDrag(x, y);
      refreshAll();
    },
    pointerMove(x, y) {
      tools.moveDrag(x, y);
    },
    pointerUp(x, y) {
      void x; void y;
      tools.endDrag();
      refreshAll();
    },
    cancelDrag() {
      tools.state.dragging = false;
      tools.state.ghost = null;
    },
    keyDown(k) {
      const tool = TOOLS.find((t) => t.key === k);
      if (tool) { tools.select(tool.id); refreshToolbar(); return; }
      if (k === ' ') { toggleDrive(); return; }
      if (k === 'r') {
        if (world.state.mode !== 'result') {
          world.clearParts();
          world.spawnTruck();
          refreshAll();
        }
        return;
      }
      if (k === 'escape') {
        tools.state.dragging = false;
        tools.state.ghost = null;
      }
    },
  });

  // --- collisions: thuds when things hit hard ---
  let lastThud = 0;
  Matter.Events.on(engine, 'collisionStart', (ev) => {
    const now = performance.now();
    if (now - lastThud < 120) return;
    for (const pair of ev.pairs) {
      const rel = Math.hypot(
        pair.bodyA.velocity.x - pair.bodyB.velocity.x,
        pair.bodyA.velocity.y - pair.bodyB.velocity.y,
      );
      if (rel > 3.5) {
        lastThud = now;
        audio.thud(Math.min(1, rel / 9));
        const x = (pair.bodyA.position.x + pair.bodyB.position.x) / 2;
        const y = (pair.bodyA.position.y + pair.bodyB.position.y) / 2;
        if (rel > 6) world.burst(x, y, 4, '#c9c2b4');
        break;
      }
    }
  });

  // --- fixed-step loop ---
  let announcedResult = false;
  function tick(now) {
    if (frozen) return;
    const frameDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += frameDt;
    let steps = 0;
    while (acc >= STEP && steps < 5) {
      stepPhysics(engine, world.state.breakables, (item, at) => {
        world.onJointBreak(item, at);
        audio.snap();
      });
      world.update(STEP);
      acc -= STEP;
      steps++;
      if (world.state.mode === 'result' && !announcedResult) {
        announcedResult = true;
        audio.engineStop();
        refreshAll();
        if (world.state.result && world.state.result.crossed) audio.chime();
        else if (world.state.result) audio.fail();
      }
      if (world.state.mode === 'build') announcedResult = false;
    }
    if (acc >= STEP) acc = 0;
    renderer.draw(world.state, world.level(), tools.state.ghost);
    refreshHudLight();
    requestAnimationFrame(tick);
  }

  function refreshHudLight() {
    const s = world.state;
    hud.budget.textContent = `$${Math.max(0, s.budget - s.spent)} left of $${s.budget}`;
    hud.score.textContent = `Score ${s.score}`;
  }

  // --- deterministic screenshot modes ---
  function runShotSteps(maxSteps, stopWhen) {
    let n = 0;
    while (n < maxSteps) {
      stepPhysics(engine, world.state.breakables, (item, at) => world.onJointBreak(item, at));
      world.update(STEP);
      n++;
      if (stopWhen && stopWhen()) break;
    }
    return n;
  }

  function setupShot() {
    if (!shotMode) return false;
    if (shotMode === 'cover') {
      world.loadLevel(1);
      world.buildScriptedBridge('weak');
      world.startDrive();
      // Freeze the moment the bridge gives way and the truck is actually
      // falling into the chasm. (Stopping on the first snapped joint
      // froze the shot while the truck was still on the cliff — the pins
      // can snap as the bridge starts to give, before the truck drops.)
      const steps = runShotSteps(500, () => world.state.truck && world.state.truck.chassis.position.y > GROUND_Y + 20);
      void steps;
    } else if (shotMode === 'start') {
      world.loadLevel(0);
      world.buildScriptedBridge('sturdy');
    } else if (shotMode === 'tools') {
      world.loadLevel(0);
      tools.select('plank');
      world.placeBeamBetween(430, GROUND_Y - 6, 560, GROUND_Y - 6, 'beam');
      world.placeBeamBetween(560, GROUND_Y - 6, 690, GROUND_Y - 6, 'plank');
      world.placeBeamBetween(430, GROUND_Y - 6, 560, GROUND_Y - 52, 'beam');
      // A block and a wheel dropped on the structure, to show the
      // click-to-drop tools as well as the drag tools.
      world.addPart(makeBlock(500, GROUND_Y - 40));
      world.addPart(makeWheel(640, GROUND_Y - 40));
      runShotSteps(60); // let the block and wheel settle onto the deck
      tools.state.ghost = { kind: 'plank', x1: 560, y1: GROUND_Y - 52, x2: 690, y2: GROUND_Y - 52, cost: 9, ok: true };
    } else if (shotMode === 'result') {
      world.loadLevel(0);
      world.buildScriptedBridge('sturdy');
      world.startDrive();
      runShotSteps(1500, () => world.state.mode === 'result');
      runShotSteps(45); // let the truck settle upright on the far cliff
      if (world.state.result && world.state.result.crossed) {
        for (let i = 0; i < 5; i++) {
          world.burst(world.state.goalX + (i - 2) * 30, GROUND_Y - 120, 12, ['#e4572e', '#f2a541', '#5da24a', '#7ec3e8', '#ffd94d'][i]);
        }
      }
    }
    frozen = true;
    renderer.draw(world.state, world.level(), shotMode === 'tools' ? tools.state.ghost : null);
    refreshAll();
    return true;
  }

  // --- boot ---
  refreshAll();
  const isShot = setupShot();
  window.__sky = {
    world,
    engine,
    tools,
    get mode() { return world.state.mode; },
    get parts() { return world.state.parts.length; },
    get spent() { return world.state.spent; },
    get snaps() { return world.state.snaps; },
    get truckX() { return world.state.truck ? world.state.truck.chassis.position.x : null; },
    get truckY() { return world.state.truck ? world.state.truck.chassis.position.y : null; },
    get result() { return world.state.result; },
    partPositions() {
      return world.state.parts.map((p) => ({ kind: p.kind, x: p.body.position.x, y: p.body.position.y }));
    },
    stepOnce() {
      stepPhysics(engine, world.state.breakables, (item, at) => world.onJointBreak(item, at));
      world.update(STEP);
    },
  };
  if (!isShot) requestAnimationFrame(tick);
  return { world, engine, tools, audio };
}

// Module scripts run after the document is parsed, so the DOM is ready.
buildGame();
