// Tools for Skybridge: the build toolbar's seven tools, drag-to-place with
// a ghost preview and snap-to-joint, and erase with a partial refund.
// Tools never touch the DOM; main.js wires the toolbar buttons to selectTool.

import { makeBeam, makePlank, makeBlock, makeWheel, makeWreckingBall, pinJoint, cableJoint } from './physics.js';

export const TOOLS = [
  { id: 'beam', name: 'Beam', key: '1', hint: 'Drag to lay a steel beam. Strong joints, costs by length.' },
  { id: 'plank', name: 'Plank', key: '2', hint: 'Drag to lay a wood plank. Long and cheap, weaker joints.' },
  { id: 'cable', name: 'Cable', key: '3', hint: 'Drag from a joint to another point to hang a cable.' },
  { id: 'block', name: 'Block', key: '4', hint: 'Click to drop a crate. Stack them as piers.' },
  { id: 'wheel', name: 'Wheel', key: '5', hint: 'Click to drop a wheel. It rolls — use it as a roller.' },
  { id: 'ball', name: 'Wrecking ball', key: '6', hint: 'Click to drop a heavy ball. Smash what you built.' },
  { id: 'erase', name: 'Erase', key: '7', hint: 'Click a part to remove it. Half its cost comes back.' },
];

export function createTools(world, audio) {
  const state = {
    selected: 'beam',
    dragging: false,
    dragStart: null,
    dragNow: null,
    ghost: null, // { kind, x1, y1, x2, y2, cost, ok }
  };

  function select(id) {
    const found = TOOLS.find((t) => t.id === id);
    if (!found) return;
    state.selected = id;
    state.dragging = false;
    state.ghost = null;
    audio.click();
  }

  function costOf(kind, len) {
    if (kind === 'beam') return Math.max(6, Math.round(len / 9));
    if (kind === 'plank') return Math.max(4, Math.round(len / 14));
    if (kind === 'cable') return 6;
    if (kind === 'block') return 8;
    if (kind === 'wheel') return 10;
    if (kind === 'ball') return 12;
    return 0;
  }

  function canAfford(cost) {
    return world.state.budget - world.state.spent >= cost;
  }

  function beginDrag(x, y) {
    if (world.state.mode !== 'build') return;
    const tool = state.selected;
    if (tool === 'block' || tool === 'wheel' || tool === 'ball') {
      placePoint(tool, x, y);
      return;
    }
    if (tool === 'erase') {
      const part = world.partAt(x, y);
      if (part) {
        const refund = world.removePart(part);
        world.burst(x, y, 8, '#9aa5b1');
        audio.erase();
        void refund;
      }
      return;
    }
    state.dragging = true;
    state.dragStart = { x, y };
    state.dragNow = { x, y };
    updateGhost();
  }

  function moveDrag(x, y) {
    if (!state.dragging) return;
    state.dragNow = { x, y };
    updateGhost();
  }

  function updateGhost() {
    const s = state.dragStart;
    const n = state.dragNow;
    if (!s || !n) { state.ghost = null; return; }
    const len = Math.hypot(n.x - s.x, n.y - s.y);
    const kind = state.selected;
    const minLen = kind === 'cable' ? 20 : 40;
    const maxLen = kind === 'beam' ? 180 : kind === 'plank' ? 230 : 320;
    const clamped = Math.min(maxLen, Math.max(minLen, len));
    const ang = Math.atan2(n.y - s.y, n.x - s.x);
    const x2 = s.x + Math.cos(ang) * clamped;
    const y2 = s.y + Math.sin(ang) * clamped;
    const cost = costOf(kind, clamped);
    state.ghost = { kind, x1: s.x, y1: s.y, x2, y2, cost, ok: canAfford(cost) && len >= minLen };
  }

  function endDrag() {
    if (!state.dragging) return;
    const g = state.ghost;
    state.dragging = false;
    state.dragStart = null;
    state.dragNow = null;
    state.ghost = null;
    if (!g || !g.ok) return;
    placeSpan(g.kind, g.x1, g.y1, g.x2, g.y2);
  }

  function placePoint(kind, x, y) {
    const cost = costOf(kind, 0);
    if (!canAfford(cost)) return false;
    let part;
    if (kind === 'block') part = makeBlock(x, y);
    else if (kind === 'wheel') part = makeWheel(x, y);
    else part = makeWreckingBall(x, y);
    world.addPart(part, []);
    world.burst(x, y, 6, '#c9c2b4');
    audio.place();
    return true;
  }

  function placeSpan(kind, x1, y1, x2, y2) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const cost = costOf(kind, len);
    if (!canAfford(cost)) return false;
    const w = world.state;
    if (kind === 'cable') {
      // A cable pins between two existing joints (or anchors) only.
      const a = world.nearestJointPoint(x1, y1);
      const b = world.nearestJointPoint(x2, y2);
      if (!a || !b) return false;
      cableJoint(w.engine, w.breakables, a.body, a.point, b.body, b.point, { owner: 'cable' });
      w.spent += 6;
      audio.place();
      return true;
    }
    const part = kind === 'beam' ? makeBeam(cx, cy, ang, len) : makePlank(cx, cy, ang, len);
    const joints = [];
    const local = (wx, wy) => {
      // World point in the new part's local frame (accounting for rotation).
      const dx = wx - cx;
      const dy = wy - cy;
      const c = Math.cos(-ang);
      const s = Math.sin(-ang);
      return { x: dx * c - dy * s, y: dx * s + dy * c };
    };
    const a = world.nearestJointPoint(x1, y1);
    const b = world.nearestJointPoint(x2, y2);
    Matter.Composite.add(w.engine.world, part.body);
    part.joints = joints;
    w.parts.push(part);
    w.spent += part.cost;
    const breakAt = kind === 'beam' ? 1.12 : 1.08;
    if (a) joints.push(pinJoint(w.engine, w.breakables, a.body, a.point, part.body, local(x1, y1), { breakAt, owner: part }));
    if (b) joints.push(pinJoint(w.engine, w.breakables, b.body, b.point, part.body, local(x2, y2), { breakAt, owner: part }));
    audio.place();
    return true;
  }

  return {
    state,
    select,
    beginDrag,
    moveDrag,
    endDrag,
    placePoint,
    placeSpan,
    costOf,
    canAfford,
  };
}
