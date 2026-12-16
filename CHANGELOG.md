# Changelog

What changes for the games made with JSGE, version by version. The [migration guide](https://jsgedocumentation.netlify.app/pages/migration.html) tells how to adapt older code.

## Unreleased (beta 2)

### Added

- **Loading screen**: `Project.load()` takes a `loadingImage`, loaded first, and an `onProgress` function called after each file, to show a progress bar.
- **Fonts**: `Font.load({ family, src, weight, style })` loads a font file, then its family can be used in the `font` of the texts. A project file can list its `fonts`, loaded by `Project.load()`.
- **Touch controls per screen**: `Camera.touchLayout(name, config)` names a layout of touch buttons and sticks; a scene gets `touchControls` (a layout name, its own controls, or `false` for none) that replace those of its camera while it is shown (`goTo`, `openScene`). A project file lists its `touchLayouts`.
- **Sound speed and place**: `play()` takes a `speed` (0.1 to 10, the pitch changes too, or `[min, max]` for a random one), a `pan` (-1 left to 1 right), or `at`: an entity or a point of the world whose sound gets lower with the distance and moves from left to right with its place (`range`, `falloff`). `Sound.listener` tells who hears them, the main camera by default. `speed` and `pan` can be changed while the sound plays.
- **Rays and line of sight**: `camera.raycast(from, to, options)` gives the first wall or object met on a line (`{object, x, y, distance, normal, cell}`), `camera.raycastAll()` every one, `camera.lineOfSight()` whether nothing stops it. The walls are those of a `blockedAt` (tile cells with their slopes, elements, entities), the objects those of `groups`. On an entity: `entity.raycast(to, options)` and `entity.canSee(target, { range })`, with its own `blockedAt` and `plane`.
- **Fast objects**: an entity with `fast: true` has its overlaps tested along its whole way in each frame, so a fast bullet no longer jumps over a thin target; its `contact.at` tells where it touched.
- **Flipped and turned tiles**: a cell of a tile map can show its tile mirrored and turned: `map.setTile(column, row, tile, layer, { flippedX, flippedY, rotation })`, `map.getTileTransform()`, the same options in `fill()`. The collisions follow: a one-way side turns with the tile, a slope is mirrored (a floor flipped from top to bottom becomes a ceiling). A slope turned by a quarter blocks as a full square. Saved in the `transforms` of a layer.

### Fixed

- **Fullscreen from a touch button**: the first tap did nothing, because browsers do not count a finger pressing down as an action of the player. When the fullscreen is refused while a finger is down, it is now asked again when the finger is lifted.

## 1.0.0-beta.1.1 (2026-12-13)

### Changed

- **License**: JSGE is now under the [Mozilla Public License 2.0](LICENSE) instead of the GPL v3. A game made with JSGE can have the license you want, closed or sold; the changes made to the files of the engine stay open when they are distributed.

### Fixed

- The `easeInOutBack` transition threw an error.

## 1.0.0-beta.1 (2026-12-13)

First beta. [War Dog](https://war-dog.netlify.app/), a complete game of seven levels, was made with it.

To keep a game on this version, import `https://cdn.jsdelivr.net/gh/AubryBoulet/JSGE@v1.0.0-beta.1/JSGE/jsge.js`.

### Added

**Game**

- **Sound**: effects and music, loops, pause, fades, volume by group of sounds, unlocked at the first action of the player.
- **Input**: keyboard, mouse, touch, wheel and up to 4 gamepads, actions bound to several keys, on-screen touch controls, gestures (tap, double tap, swipe).
- **Save**: options, best scores and save slots, kept by the browser or by a storage of your own.
- **Time**: a game clock with timers (`Time.after()`, `Time.every()`) and pause.
- **Display**: the game fills the window keeping its ratio, whole scales for pixel art, fullscreen.
- **Scenes over the game**: `project.openScene()` and `closeScene()` for pause menus and dialogs, `project.draw()` to draw them all.
- **Menus** used with the keyboard or a gamepad: the `navigation` option of a scene.

**World**

- **Path**: lines, straight or curved, followed by the entities.
- **Pathfinding** on the tile maps: `findPath()`, `flowField()`, and the entities that follow them.
- **Slopes** on the tiles, **one-way** platforms (`dropThrough()` to go down), moving platforms carrying the entities.
- **Collision shapes**: turning box, fixed box or circle, `overlaps()`, and the details of a contact given to `onCollision`.
- **Anchoring**: `attachTo()` fixes an object to an entity.

**Picture**

- **Light**: lights as objects of the scenes, with shadows cast by the obstacles.
- **Camera**: zoom, shake, flash, fades.
- **Parallax** and repeated layers, objects fixed on the screen (`space: "screen"`).
- Particles with a tail.

### Changed

- The collisions of a turned object now use a box turning with it. `shape: "fixedBox"` gives the former behavior.
- Durations (transitions, timers, effects) follow the game clock: they stop while the game is paused.
- `path` and `onArrive` are now names of the entities: rename your own properties using them.
- The blocking uses a spatial grid: faster with many obstacles.

### Fixed

- Objects skipped for a frame when a script added others to the scene while it was drawn.
- The mouse zone of the buttons is exactly their rectangle: it went over their edges.
- The space between the lines of a text no longer depends on its baseline.
- Invalid values of `opacity`.

### Deprecated

- Nothing new. The former API of the lights (`camera.initMaskLightEngine()`) still works, prefer `Light`.

## 0.2 alpha (2026-12-05)

- Options API: every class is created with `create({ ... })`. The former calls still work and log a warning, except `Element`, renamed `GameElement`.
- Projects: a whole game saved to and loaded from JSON, templates, scene changes.
- Tile maps, blocking by elevation, gravity.
- Collision groups (`group`, `collidesWith`, `onCollision`) with a spatial grid. `addColisionWithEntity()` is deprecated.
- Camera following an entity, rotation and opacity of the objects, clones, text areas.
- Same game speed on every screen, whatever its refresh rate.

## 0.1

- Core engine: cameras, scenes, entities, sprites and animations, texts and buttons, particles, basic lighting, transitions.
