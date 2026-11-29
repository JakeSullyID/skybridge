// Input for Skybridge: mouse (drag to place, click to drop or erase) and
// keyboard (tool hotkeys, drive, reset). Pointer positions are mapped from
// the scaled canvas back into world coordinates, so the game plays the same
// at any window size. Nothing here knows about physics or drawing.

export function createInput(canvas, hooks) {
  const state = {
    mouseDown: false,
    keys: {},
  };

  function toWorld(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    return { x, y };
  }

  function onPointerDown(ev) {
    ev.preventDefault();
    hooks.audioUnlock();
    const p = toWorld(ev);
    state.mouseDown = true;
    hooks.pointerDown(p.x, p.y, ev.button);
  }

  function onPointerMove(ev) {
    const p = toWorld(ev);
    hooks.pointerMove(p.x, p.y);
  }

  function onPointerUp(ev) {
    if (!state.mouseDown) return;
    state.mouseDown = false;
    const p = toWorld(ev);
    hooks.pointerUp(p.x, p.y);
  }

  function onKeyDown(ev) {
    const k = ev.key.toLowerCase();
    if (k === ' ' || k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') {
      ev.preventDefault();
    }
    if (ev.repeat) return;
    state.keys[k] = true;
    hooks.keyDown(k);
  }

  function onKeyUp(ev) {
    state.keys[ev.key.toLowerCase()] = false;
  }

  function onContextMenu(ev) {
    ev.preventDefault();
    hooks.cancelDrag();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('contextmenu', onContextMenu);

  return {
    state,
    detach() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
