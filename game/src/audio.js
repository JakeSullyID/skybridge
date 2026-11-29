// Synthesised sound for Skybridge: every effect is built with the WebAudio
// API at run time, no audio files. The context is created lazily on the first
// user gesture (browsers block audio before one). Mute toggles everything.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let engineNodes = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, vol, lowFreq) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowFreq;
    const gain = c.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(c.destination);
    src.start(t0);
  }

  return {
    unlock() { ensure(); },
    setMuted(m) { muted = m; },
    isMuted() { return muted; },
    click() { tone(660, 0.06, 'square', 0.05); },
    place() { tone(320, 0.09, 'triangle', 0.12, 180); },
    erase() { tone(220, 0.12, 'sawtooth', 0.07, 90); },
    snap() { noise(0.14, 0.28, 2400); tone(140, 0.12, 'square', 0.1, 60); },
    thud(strength) {
      const v = Math.min(0.5, 0.08 + strength * 0.35);
      noise(0.18, v, 420);
      tone(70, 0.16, 'sine', v, 38);
    },
    creak() { tone(190, 0.3, 'sawtooth', 0.035, 120); },
    splash() { noise(0.4, 0.22, 900); },
    chime() {
      [523, 659, 784, 1047].forEach((f, i) => {
        setTimeout(() => tone(f, 0.35, 'sine', 0.12), i * 90);
      });
    },
    fail() { tone(220, 0.5, 'sawtooth', 0.1, 55); },
    engineStart() {
      if (muted) return;
      const c = ensure();
      if (!c || engineNodes) return;
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      const lfo = c.createOscillator();
      lfo.frequency.value = 11;
      const lfoGain = c.createGain();
      lfoGain.gain.value = 8;
      lfo.connect(lfoGain).connect(osc.frequency);
      const gain = c.createGain();
      gain.gain.value = 0.0;
      gain.gain.linearRampToValueAtTime(0.045, c.currentTime + 0.4);
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      osc.connect(filter).connect(gain).connect(c.destination);
      osc.start();
      lfo.start();
      engineNodes = { osc, lfo, gain };
    },
    engineStop() {
      if (!engineNodes || !ctx) return;
      const nodes = engineNodes;
      engineNodes = null;
      nodes.gain.gain.linearRampToValueAtTime(0.0, ctx.currentTime + 0.25);
      setTimeout(() => {
        try { nodes.osc.stop(); nodes.lfo.stop(); } catch { /* already stopped */ }
      }, 300);
    },
  };
}
