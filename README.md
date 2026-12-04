# FX Planner

Plan a special effects sequence in 3D before anyone sets foot on the floor: place effects, people and cameras on a virtual set, time each cue, then play it back.

**[Try the live demo](https://giovanilosper.github.io/fx-planner/)**

![A fireball cue with the standoff check on the right](docs/screenshots/fireball.png)

## What it does

- Seven effects: squib hit, blood hit, fire, fireball, smoke or haze, rain and wind fan
- Build the set with walls, doorways, trees, crates, barrels and cars, each resizable and rotatable (walls never clear a standoff warning, and other scenery blocks nothing)
- A cue timeline you can play, scrub and retime by dragging
- Give actors and crew timed moves, and attach squib or blood hits to the person wearing them
- Undo and redo for edits
- A show-call screen for rehearsals, with countdown, stand by and go (display only)
- Share a scene as a link, with the scene stored in the link itself
- Keep up to 20 scenes in the browser and print them as one pack
- Optional generated cue sounds, and video recording of the 3D view
- Wind fans push the smoke, fire and rain in front of them, and walls and doorways stop wind and smoke
- A standoff check that lists who is inside a hazard ring and when, following people as they move
- Orbit, top-down and through-the-camera views
- A printable cue sheet with a floor plan, plus scene export and import

> **Planning and preview only.** It does not control any hardware. Ring sizes are whatever you type in; they are not safety standards and do not replace a qualified effects supervisor or a risk assessment. The effects are visual impressions, not physics simulations.

## Run it

It is a static page with no build step. It loads [three.js](https://threejs.org) from the jsDelivr CDN, so it needs an internet connection and a browser with WebGL.

```sh
npm start      # serves http://127.0.0.1:8796
npm test       # tests the planning logic (Node 18 or newer)
```

See the [walkthrough](docs/WALKTHROUGH.md).

## How it is put together

| File | Job |
|---|---|
| `core.js` | Scene rules: validation, standoff check, wind and particle maths. No browser APIs, fully testable. |
| `scene3d.js` | Draws the set and particles with three.js |
| `library.js` | Keeps several saved scenes |
| `sound.js` | Generates the cue sounds |
| `plan.js` | Draws the floor plan for the printed sheet |
| `share.js` | Packs a scene into a link and unpacks it safely |
| `app.js` | Editing, timeline, playback and files |

Particles are calculated from the time on the clock instead of being simulated frame by frame, so scrubbing backwards shows exactly what playing forwards showed. Scenes are saved in your browser's local storage. Imported files are validated and rebuilt field by field.

## Tested

Logic tests with Node, and a scripted run in headless Chrome covering placing, dragging, undo, playback, switching saved scenes, video recording and a phone-width layout. Not yet tried on a physical phone, Safari or Firefox.

## Credits

Built by Giovani Losper with Claude (Anthropic).
