// Rough cue sounds, generated in the browser. They help judge timing; they are not effect audio.
let ctx = null, master, tape, noise;
const live = new Set();

export const soundOn = () => !!ctx && master.gain.value > 0;
export function setSound(on) {
  if (!ctx) {
    if (!on) return;
    ctx = new AudioContext(); master = ctx.createGain(); tape = ctx.createMediaStreamDestination();
    master.connect(ctx.destination); master.connect(tape);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  master.gain.value = on ? 0.6 : 0;
  if (on) ctx.resume(); else stopSounds();
}
export const soundTrack = () => (soundOn() ? tape.stream.getAudioTracks()[0] : null);

//            filter,    Hz,   level, attack, seconds (null means as long as the cue)
const VOICES = {
  squib:    ['bandpass', 1800, 1,    0.002, 0.18],
  blood:    ['lowpass',  700,  0.9,  0.004, 0.22],
  fireball: ['lowpass',  260,  1.4,  0.03,  2.2],
  fire:     ['bandpass', 500,  0.22, 0.4,   null],
  smoke:    ['highpass', 3500, 0.07, 0.3,   null],
  rain:     ['highpass', 1500, 0.12, 0.4,   null],
  fan:      ['lowpass',  180,  0.35, 0.8,   null],
};

export function playCue(cue) {
  if (!soundOn()) return;
  const [type, hz, level, attack, fixed] = VOICES[cue.type], length = fixed ?? Math.min(cue.duration, 120), now = ctx.currentTime;
  const src = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true }), filter = new BiquadFilterNode(ctx, { type, frequency: hz }), gain = new GainNode(ctx, { gain: 0 });
  const peak = level * (0.3 + 0.7 * cue.intensity);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(peak, now + Math.min(attack, length / 2));
  if (fixed) gain.gain.exponentialRampToValueAtTime(0.001, now + length);
  else { gain.gain.setValueAtTime(peak, now + Math.max(length / 2, length - 0.4)); gain.gain.linearRampToValueAtTime(0, now + length); }
  src.connect(filter).connect(gain).connect(master);
  src.start(now, Math.random()); src.stop(now + length + 0.05);
  live.add(src); src.onended = () => { live.delete(src); gain.disconnect(); };
}
export function stopSounds() { for (const s of live) s.stop(); live.clear(); }
