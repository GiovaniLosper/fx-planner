# FX Planner

Plan a special effects sequence in 3D before anyone sets foot on the floor: place effects, people and cameras on a virtual set, time each cue, then play it back.

**[Try the live demo](https://giovanilosper.github.io/fx-planner/)**

![A fireball cue with the standoff check on the right](docs/screenshots/fireball.png)

## What it does

- Seven effects: squib hit, blood hit, fire, fireball, smoke or haze, rain and wind fan
- Build the set with walls, doorways, trees, crates, barrels and cars, each resizable and rotatable (visual only: scenery does not block effects, wind or the standoff check)
- A cue timeline you can play, scrub and retime by dragging
- Wind fans push the smoke, fire and rain in front of them
- A standoff check that lists anyone inside a hazard ring, with distance and time
- Orbit, top-down and through-the-camera views
- A printable cue sheet, plus scene export and import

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
| `app.js` | Editing, timeline, playback and files |

Particles are calculated from the time on the clock instead of being simulated frame by frame, so scrubbing backwards shows exactly what playing forwards showed. Scenes are saved in your browser's local storage. Imported files are validated and rebuilt field by field.

## Tested

Logic tests with Node, and a scripted run in headless Chrome covering placing, dragging, playback, saving, printing and a phone-width layout. Not yet tried on a physical phone, Safari or Firefox.

## Credits

Built by Giovani Losper with Claude (Anthropic).
