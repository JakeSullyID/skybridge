// Rendering for Skybridge: everything the player sees of the world is drawn
// on one canvas with plain 2D shapes — sky, cliffs, the chasm, every part,
// the truck, the goal flag and the dust. No images, no fonts from the
// network; the palette is Skybridge's own.

import { WORLD_W, WORLD_H, GROUND_Y } from './world.js';

const PALETTE = {
  skyTop: '#7ec3e8',
  skyBottom: '#dceffb',
  sun: '#ffd94d',
  cloud: 'rgba(255,255,255,0.92)',
  cliffGrass: '#5da24a',
  cliffDirt: '#8a5a33',
  cliffRock: '#6f4525',
  chasm: '#1d2b3a',
  beam: '#5b6b7c',
  beamEdge: '#33404f',
  plank: '#d9a066',
  plankEdge: '#a06c33',
  block: '#c98f4e',
  wheel: '#2e3440',
  ball: '#3a3f4a',
  cable: '#e8e4d8',
  truckBody: '#e4572e',
  truckCab: '#f2a541',
  flag: '#e4572e',
  ghostOk: 'rgba(93,162,74,0.75)',
  ghostBad: 'rgba(228,87,46,0.75)',
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  function drawSky(state) {
    const g = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    g.addColorStop(0, PALETTE.skyTop);
    g.addColorStop(1, PALETTE.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    // Sun with a soft halo.
    ctx.fillStyle = 'rgba(255,217,77,0.25)';
    ctx.beginPath();
    ctx.arc(1080, 96, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath();
    ctx.arc(1080, 96, 38, 0, Math.PI * 2);
    ctx.fill();
    for (const c of state.clouds) {
      ctx.fillStyle = PALETTE.cloud;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 46 * c.s, 15 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + 30 * c.s, c.y + 4, 32 * c.s, 12 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - 32 * c.s, c.y + 5, 28 * c.s, 11 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Birds: two-stroke chevrons drifting across.
    ctx.strokeStyle = 'rgba(40,60,80,0.7)';
    ctx.lineWidth = 2;
    for (const b of state.birds) {
      const flap = Math.sin(b.p) * 4;
      ctx.beginPath();
      ctx.moveTo(b.x - 8 * b.s, b.y);
      ctx.quadraticCurveTo(b.x - 3 * b.s, b.y - 4 - flap, b.x, b.y);
      ctx.quadraticCurveTo(b.x + 3 * b.s, b.y - 4 - flap, b.x + 8 * b.s, b.y);
      ctx.stroke();
    }
  }

  function drawCliffs(state, level) {
    // The chasm: a dark drop between the cliffs.
    ctx.fillStyle = PALETTE.chasm;
    ctx.fillRect(level.gapStart, GROUND_Y, level.gapEnd - level.gapStart, WORLD_H - GROUND_Y);
    // Cliff bodies: dirt with a grass lip, drawn as trapezoids with a rocky face.
    for (const side of ['left', 'right']) {
      const x0 = side === 'left' ? 0 : level.gapEnd;
      const x1 = side === 'left' ? level.gapStart : WORLD_W;
      ctx.fillStyle = PALETTE.cliffDirt;
      ctx.beginPath();
      ctx.moveTo(x0, GROUND_Y);
      ctx.lineTo(x1, GROUND_Y);
      ctx.lineTo(x1 + (side === 'left' ? -14 : 14), WORLD_H);
      ctx.lineTo(x0 + (side === 'left' ? 14 : -14), WORLD_H);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.cliffGrass;
      ctx.fillRect(x0, GROUND_Y - 8, x1 - x0, 12);
      ctx.fillStyle = PALETTE.cliffRock;
      for (const r of state.rocks) {
        if (r.x < x0 || r.x > x1) continue;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Grass tufts along the lip.
      ctx.strokeStyle = '#3f7a33';
      ctx.lineWidth = 2;
      for (const t of state.tufts) {
        if (t.x < x0 || t.x > x1) continue;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x - 3, t.y - t.h);
        ctx.moveTo(t.x + 2, t.y);
        ctx.lineTo(t.x + 4, t.y - t.h * 0.8);
        ctx.stroke();
      }
    }
    // Anchor posts: brass pins the player can joint to.
    for (const a of state.anchors) {
      ctx.fillStyle = '#c9a227';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7a5c10';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The true long-axis length of a beam/plank body: the max projection of
  // its vertices onto its long axis, doubled. (Do NOT use vertices[0]/[1]:
  // with a chamfer they are two corners of the same short edge, ~1px
  // apart, and every beam drew at the 100px fallback instead of its real
  // length.)
  function bodyLength(body) {
    const c = Math.cos(body.angle);
    const s = Math.sin(body.angle);
    let half = 0;
    for (const v of body.vertices) {
      const along = Math.abs((v.x - body.position.x) * c + (v.y - body.position.y) * s);
      if (along > half) half = along;
    }
    return half * 2;
  }

  function drawPart(part) {
    const b = part.body;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    if (part.kind === 'beam') {
      const w = bodyLength(b);
      const h = 10;
      ctx.fillStyle = PALETTE.beam;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = PALETTE.beamEdge;
      ctx.fillRect(-w / 2, -h / 2, w, 2);
      ctx.fillRect(-w / 2, h / 2 - 2, w, 2);
      // Rivets along the beam.
      ctx.fillStyle = '#8fa3b8';
      for (let x = -w / 2 + 8; x < w / 2 - 4; x += 18) {
        ctx.beginPath();
        ctx.arc(x, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (part.kind === 'plank') {
      const w = bodyLength(b);
      const h = 8;
      ctx.fillStyle = PALETTE.plank;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = PALETTE.plankEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 6, 0);
      ctx.lineTo(w / 2 - 6, 0);
      ctx.stroke();
    } else if (part.kind === 'block') {
      ctx.fillStyle = PALETTE.block;
      ctx.fillRect(-22, -22, 44, 44);
      ctx.strokeStyle = '#8a5a2a';
      ctx.lineWidth = 2;
      ctx.strokeRect(-22, -22, 44, 44);
      ctx.beginPath();
      ctx.moveTo(-22, -22);
      ctx.lineTo(22, 22);
      ctx.moveTo(22, -22);
      ctx.lineTo(-22, 22);
      ctx.stroke();
    } else if (part.kind === 'wheel') {
      ctx.fillStyle = PALETTE.wheel;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7d8590';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d7dce3';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(20, 0);
      ctx.stroke();
    } else if (part.kind === 'ball') {
      ctx.fillStyle = PALETTE.ball;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#565d6b';
      ctx.beginPath();
      ctx.arc(-8, -8, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawJoints(state) {
    // Pin points are body-local, so they are rotated by the body's angle
    // to their true world positions before drawing.
    const worldPoint = (body, point) => {
      if (!body) return point;
      const c = Math.cos(body.angle);
      const s = Math.sin(body.angle);
      return {
        x: body.position.x + point.x * c - point.y * s,
        y: body.position.y + point.x * s + point.y * c,
      };
    };
    for (const item of state.breakables) {
      const c = item.constraint;
      if (!c.bodyA && !c.bodyB) continue;
      const a = c.bodyA ? worldPoint(c.bodyA, c.pointA || { x: 0, y: 0 }) : c.pointA;
      const b = c.bodyB ? worldPoint(c.bodyB, c.pointB || { x: 0, y: 0 }) : c.pointB;
      if (item.kind === 'cable') {
        ctx.strokeStyle = PALETTE.cable;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (item.kind === 'pin') {
        ctx.fillStyle = '#2e3440';
        ctx.beginPath();
        ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d7dce3';
        ctx.beginPath();
        ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawTruck(truck) {
    if (!truck) return;
    const ch = truck.chassis;
    ctx.save();
    ctx.translate(ch.position.x, ch.position.y);
    ctx.rotate(ch.angle);
    ctx.fillStyle = PALETTE.truckBody;
    ctx.fillRect(-48, -12, 96, 24);
    ctx.fillStyle = PALETTE.truckCab;
    ctx.fillRect(6, -30, 34, 22);
    ctx.fillStyle = '#bfe3f5';
    ctx.fillRect(12, -26, 14, 12);
    ctx.fillStyle = '#2e3440';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SKY', -14, 4);
    ctx.restore();
    for (const w of truck.wheels) {
      ctx.save();
      ctx.translate(w.position.x, w.position.y);
      ctx.rotate(w.angle);
      ctx.fillStyle = '#1f242e';
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8b939e';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d7dce3';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(13, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawGoal(state) {
    const x = state.goalX;
    const y = GROUND_Y;
    ctx.strokeStyle = '#5b4636';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 74);
    ctx.stroke();
    ctx.fillStyle = PALETTE.flag;
    ctx.beginPath();
    ctx.moveTo(x, y - 74);
    ctx.lineTo(x + 42, y - 62);
    ctx.lineTo(x, y - 50);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2e3440';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GOAL', x + 2, y - 82);
  }

  function drawParticles(state) {
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawGhost(ghost) {
    if (!ghost) return;
    ctx.save();
    ctx.strokeStyle = ghost.ok ? PALETTE.ghostOk : PALETTE.ghostBad;
    ctx.fillStyle = ghost.ok ? PALETTE.ghostOk : PALETTE.ghostBad;
    ctx.lineWidth = ghost.kind === 'cable' ? 2.5 : 8;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(ghost.x1, ghost.y1);
    ctx.lineTo(ghost.x2, ghost.y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`$${ghost.cost}`, ghost.x2 + 8, ghost.y2 - 8);
    ctx.restore();
  }

  function draw(state, level, ghost) {
    ctx.clearRect(0, 0, WORLD_W, WORLD_H);
    drawSky(state);
    drawCliffs(state, level);
    drawGoal(state);
    drawJoints(state);
    for (const p of state.parts) drawPart(p);
    drawTruck(state.truck);
    drawParticles(state);
    drawGhost(ghost);
  }

  return { draw, palette: PALETTE };
}
