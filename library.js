// Several saved scenes in one browser. Pure logic: the caller supplies the storage.
import { exampleScene, newId, parseScene } from './core.js';

export const MAX_SCENES = 20;
export const LIBRARY = 'fx-planner-library', BACKUP = 'fx-planner-library-backup', OLD = 'fx-planner-scene';

const json = text => { try { return JSON.parse(text); } catch { return null; } };

export function openLibrary(storage) {
  // Always read afresh, so two open tabs do not wipe each other's scenes.
  const read = () => {
    const raw = storage.getItem(LIBRARY), data = json(raw), list = [];
    let lost = false;
    for (const entry of Array.isArray(data?.list) ? data.list : []) {
      try { list.push({ id: String(entry.id), scene: parseScene(entry.scene) }); } catch { lost = true; }
    }
    if (raw && (lost || !Array.isArray(data?.list))) storage.setItem(BACKUP, raw); // keep what could not be read
    return { active: data?.active, list };
  };
  const write = lib => storage.setItem(LIBRARY, JSON.stringify(lib));

  let first = read();
  if (!first.list.length) {
    let scene;
    try { scene = parseScene(json(storage.getItem(OLD))); } catch { scene = exampleScene(); } // carries over the single saved scene
    first = { list: [{ id: newId(), scene }] };
  }
  let id = (first.list.find(e => e.id === first.active) ?? first.list[0]).id;
  let current = first.list.find(e => e.id === id).scene;

  const put = (lib, scene) => {
    const entry = lib.list.find(e => e.id === id);
    if (entry) entry.scene = scene; else lib.list.push({ id, scene });
    lib.active = id; current = scene;
  };
  return {
    get id() { return id; },
    get current() { return current; },
    list() { return read().list.map(e => ({ id: e.id, title: e.id === id ? current.title : e.scene.title })); },
    all() { const lib = read(); put(lib, current); return lib.list.map(e => e.scene); },
    save(scene) { current = scene; const lib = read(); put(lib, scene); write(lib); },
    switchTo(next) {
      const lib = read(), entry = lib.list.find(e => e.id === next);
      if (!entry) return null;
      id = next; put(lib, entry.scene); write(lib); return entry.scene;
    },
    add(scene) {
      const lib = read(); put(lib, current);
      if (lib.list.length >= MAX_SCENES) throw new Error(`You can keep ${MAX_SCENES} scenes. Delete one first.`);
      id = newId(); put(lib, scene); write(lib); return scene;
    },
    remove(replacement) {
      const lib = read(), at = Math.max(0, lib.list.findIndex(e => e.id === id));
      lib.list = lib.list.filter(e => e.id !== id);
      const next = lib.list[Math.min(at, lib.list.length - 1)];
      if (next) { id = next.id; put(lib, next.scene); } else { id = newId(); put(lib, replacement); }
      write(lib); return current;
    },
  };
}
