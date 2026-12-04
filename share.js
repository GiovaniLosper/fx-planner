// A whole scene packed into the part of a link after "#", which browsers never send to a server.
import { parseScene } from './core.js';

const MAX_LINK = 20000, MAX_BYTES = 100000;

async function pipe(bytes, transform, cap) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader(), parts = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > cap) { await reader.cancel(); throw new Error('That shared scene is too large.'); }
    parts.push(r.value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function encodeScene(scene) {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(scene)), new CompressionStream('deflate-raw'), MAX_BYTES);
  const out = btoa(String.fromCharCode(...packed)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (out.length > MAX_LINK) throw new Error('This scene is too large for a link. Use Export instead.');
  return out;
}

// Links are untrusted input: size is capped and the result goes through the same checks as Import.
export async function decodeScene(code) {
  try {
    if (code.length > MAX_LINK) throw new Error('too long');
    const packed = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    return parseScene(JSON.parse(new TextDecoder().decode(await pipe(packed, new DecompressionStream('deflate-raw'), MAX_BYTES))));
  } catch { throw new Error('That share link is damaged or incomplete.'); }
}
