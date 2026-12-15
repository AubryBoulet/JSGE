# 🎮 JSGE - Lightweight 2D JavaScript Game Engine

[![Version](https://img.shields.io/badge/version-1.0.0--beta.1.1-blue.svg)](https://github.com/AubryBoulet/JSGE)
[![License: MPL 2.0](https://img.shields.io/badge/license-MPL%202.0-blue.svg)](LICENSE)
[![Documentation](https://img.shields.io/badge/docs-online-brightgreen)](https://jsgedocumentation.netlify.app/)
![JavaScript](https://img.shields.io/badge/javascript-ES6%2B-yellow.svg)
![No Dependencies](https://img.shields.io/badge/dependencies-0-lightgrey.svg)

---

**JSGE** is a **lightweight 2D game engine** written in **pure JavaScript (ES6+)** with **zero dependencies**.
It draws on an HTML canvas and runs in any modern browser, without a build step. It is made for:

✅ **Quick prototyping** of game mechanics
✅ **Learning** game development
✅ **Personal projects** and small HTML5 games
✅ **Experiments** with canvas, particles and lights

🐕 **See it in action: [play War Dog](https://war-dog.netlify.app/)**, a game of seven levels made with JSGE, directly in your browser ([source code](exemples/war-dog)).

🛠️ **Prefer a visual editor? [Download JSGEE](https://bobybobe.itch.io/jsgee)**, free for Windows and Linux.

---

## ⚡ Key Features

| Feature | Description | Docs |
|---------|-------------|------|
| 🎮 **Entities** | Game objects with sprites, animations, velocity, rotation, scale, opacity and their own behaviour (`onUpdate`). They can be cloned, and anchored to another entity (a hat on a player, a torch in its hand). | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 💥 **Collisions** | Objects belong to a `group`, entities list the groups they collide with (`collidesWith`) and receive `onCollision`. Turning boxes and circles. Big groups use a spatial grid (thousands of objects at 60 FPS). | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 🧱 **Blocking and gravity** | Terrain heights, entities blocked by walls, floors and other entities, gravity on any axis, jumps, landing, slopes and planes (bridges). One-way platforms crossed from below, moving platforms carrying the entities. | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 🗺️ **Tile maps** | Tilesets and maps with several layers, only the visible cells are drawn. Pathfinding around the walls, flow fields for hordes. | [View](https://jsgedocumentation.netlify.app/pages/tileMap.html) |
| 🛤️ **Paths** | Lines, straight or curved, followed by the entities: patrols, moving platforms, waves of enemies. | [View](https://jsgedocumentation.netlify.app/pages/path.html) |
| 🖼️ **Sprites and animations** | Sprite sheets, named animations, hitboxes per frame. | [View](https://jsgedocumentation.netlify.app/pages/sprite.html) |
| 📹 **Cameras** | Scrolling, an entity followed with a dead zone and smoothing, zoom, shake, flash and fades, parallax layers, nested cameras, animated backgrounds. | [View](https://jsgedocumentation.netlify.app/pages/camera.html) |
| 🎭 **Scenes** | Objects sorted by z-order, scene changes (`project.goTo`), menus and dialogs over the game (`project.openScene`), bounds of the level. | [View](https://jsgedocumentation.netlify.app/pages/scene.html) |
| 📦 **Projects** | A whole game (sprites, sounds, input actions, cameras, scenes, templates) saved to and loaded from JSON. | [View](https://jsgedocumentation.netlify.app/pages/project.html) |
| 🔊 **Sounds** | Sound effects and music: several playbacks at once, loops, fades, pause and resume, end callback, volumes by group and mute, audio unlocked at the first click of the player. | [View](https://jsgedocumentation.netlify.app/pages/sound.html) |
| 🎮 **Input** | Keyboard, mouse buttons, touches, wheel and gamepads read once per frame (held, just pressed, just released), actions bound to several keys, analog sticks and triggers, gamepad vibration, up to 4 players with their own gamepad, on-screen touch buttons and sticks, gestures (tap, double tap, swipe), keys released when the window loses the focus. | [View](https://jsgedocumentation.netlify.app/pages/input.html) |
| 🎇 **Particles** | Fire, smoke, explosions, with control over speed, color, lifetime and trails. | [View](https://jsgedocumentation.netlify.app/pages/particleEmitter.html) |
| 💡 **Lights** | Night on a camera and lights as scene objects: circles and cones, tint, gradient, soft edge, following an entity, shadows cast by the obstacles, saved in projects. | [View](https://jsgedocumentation.netlify.app/pages/light.html) |
| 🔤 **Texts and buttons** | Texts with effects (wave, shake, blink, colors), buttons and text areas. | [View](https://jsgedocumentation.netlify.app/pages/text.html) |
| 🕹️ **Menus** | Title screens, options and pause menus used with the keyboard, a gamepad or the mouse. | [View](https://jsgedocumentation.netlify.app/pages/menus.html) |
| 🔄 **Transitions** | A large library of easing functions. | [View](https://jsgedocumentation.netlify.app/pages/transition.html) |
| ⏱️ **Game clock** | Game time, timers and a pause in one line. | [View](https://jsgedocumentation.netlify.app/pages/time.html) |
| 🖥️ **Display** | The game fills the window keeping its ratio, whole scales for sharp pixel art, fullscreen on a key. | [View](https://jsgedocumentation.netlify.app/pages/display.html) |
| 💾 **Save** | Options, best scores and save slots kept by the browser, older saves migrated. | [View](https://jsgedocumentation.netlify.app/pages/save.html) |

The game keeps its frame rate (`targetFPS`, 60 by default) on every screen: a game runs at the same speed on a 60 Hz, 75 Hz or 144 Hz screen.

---

## 🚀 Installation

### Via CDN (recommended for quick testing)

```html
<!DOCTYPE html>
<html>
<head>
    <title>My JSGE Game</title>
</head>
<body>
    <canvas id="gameCanvas" width="800" height="600"></canvas>

    <script type="module">
        import { Camera, Sprite, Scene, Entity } from "https://cdn.jsdelivr.net/gh/AubryBoulet/JSGE@main/JSGE/jsge.js";

        // A camera draws on the canvas
        const camera = Camera.create({
            canvas: document.getElementById("gameCanvas"),
            dimensions: { width: 800, height: 600 },
            backgroundColor: "#166088"
        });

        // A sprite drawn with the canvas API (Sprite.load({ src }) loads an image)
        const square = Sprite.create({ dimensions: { width: 40, height: 40 } });
        square.ctx.fillStyle = "#ffd166";
        square.ctx.fillRect(0, 0, 40, 40);

        // An entity that bounces on the edges of the screen
        const box = Entity.create({
            sprite: square,
            position: { x: 100, y: 100 },
            velocity: { x: 3, y: 2 },
            onUpdate: (entity) => {
                if (entity.position.x < 0 || entity.position.x > 760) entity.velocity.x *= -1;
                if (entity.position.y < 0 || entity.position.y > 560) entity.velocity.y *= -1;
            }
        });

        // Objects are drawn through a scene
        const scene = Scene.create();
        scene.add(box);

        // Game loop
        function gameLoop() {
            camera.clear();        // ⚠️ Starts a new frame
            scene.draw(camera);    // Adds the scene to the frame
            camera.flipBuffer();   // ⚠️ Renders the frame: MUST be called after the draw calls
            requestAnimationFrame(gameLoop);
        }
        gameLoop();
    </script>
</body>
</html>
```

`@main` always serves the latest stable version. To keep a game on a fixed version, put its tag instead of `main` in the URL: `JSGE@v1.0.0-beta.1.1`. The [changelog](CHANGELOG.md) lists what each version changes.

### Via GitHub (for development)

```
git clone https://github.com/AubryBoulet/JSGE.git
```

```js
// From a page next to the JSGE folder of the repository
import { Camera, Scene, Entity } from "./JSGE/jsge.js";
```

The engine uses ES modules: open your page through a local web server (for example `npx serve`), not as a `file://` page.

### With the visual editor

[**JSGEE**](https://bobybobe.itch.io/jsgee) is the editor I make for JSGE: place the objects of a scene, paint tile maps, set the lights, write the scripts and preview the game in one window. War Dog comes with it as an example to open.

It is free, for Windows and Linux. Unlike the engine, it is not open source, but the games you make with it are yours.

## 🔥 Example: Fire Effect

```js
import { Camera, Scene, ParticleEmitter } from "./JSGE/jsge.js";

// 1. A camera
const camera = Camera.create({
    canvas: document.getElementById("gameCanvas"),
    dimensions: { width: 800, height: 600 },
    backgroundColor: "#000000"
});

// 2. A particle emitter for the fire
const fire = ParticleEmitter.create({
    position: { x: 400, y: 500 },
    speed: { min: 1, max: 3 },
    dimensions: { width: 6, height: 6 },
    colorRange: { startColor: "#ff4400", endColor: "#ffff00" },
    colorChangeRate: { r: -1, g: 0, b: 0 },  // Fade to red
    lifetime: { min: 0.5, max: 1.5 },        // Seconds
    acceleration: { x: 0, y: -0.1 },         // Particles go up
    emissionRate: 20,
    angleRange: { min: 80, max: 100 },
    direction: { x: 0, y: -1 }
});
fire.startEmission();

const scene = Scene.create();
scene.add(fire);

// 3. Game loop
function gameLoop() {
    camera.clear();
    scene.draw(camera);
    camera.flipBuffer();
    requestAnimationFrame(gameLoop);
}
gameLoop();
```

## 🕹️ Samples

The [exemples](exemples) folder holds small games and tests, to run through a local web server:

| Sample | Shows |
|--------|-------|
| [War Dog](exemples/war-dog) ([play online](https://war-dog.netlify.app/)) | A complete game of seven levels in several genres: menus, pause menu over the game, bosses, sounds, saved progress |
| [platformer](exemples/platformer) | Tile map, gravity and jumps, blocking, one-way and moving platforms, groups and collisions, scene bounds, camera following the player |
| [flappy](exemples/flappy) | A game described in a JSON project (`Project.load`), animated sprites, collisions, particles, texts |
| [brick break](exemples/brick%20break) | The first game tutorial of the documentation: collisions, particles, mouse |
| [benchmark](exemples/benchmark) | Performance test: a "survivor" scene with thousands of enemies |

## 📖 Documentation

👉 [Read the full documentation](https://jsgedocumentation.netlify.app/)

It holds a page per class with live demos, a first game tutorial and a migration guide from version 0.1.

## 💡 Best Practices & Pitfalls

✅ **Do**

- **Draw through scenes**: entities and elements are drawn by a scene. `scene.draw(camera)` followed by `camera.flipBuffer()` is mandatory.
- **Start each frame with `camera.clear()`** and end it with `camera.flipBuffer()`: nothing is shown without it.
- **Put the game code in `onUpdate`** (of an entity, a scene or the camera): it runs once per frame of the game, at `targetFPS`, whatever the refresh rate of the screen.
- **Scroll with the camera**: `camera.follow(entity)` follows a player, `camera.scrollX()` / `scrollY()` move the view.
- **Limit the lights**: the night is drawn again on each frame when the scenes have lights, each light in view adds a small drawing.

❌ **Avoid**

- **Private members**: methods and properties starting with `_` or `#` are internal. They can change at any time and misusing them can break the engine.
- **`moveCamera()` for scrolling**: it moves the camera on the canvas, not the view of the world.
- **Deprecated APIs**: they still work and log a warning (for example `addColisionWithEntity()`, replaced by `group` / `collidesWith` / `onCollision`). The [migration guide](https://jsgedocumentation.netlify.app/pages/migration.html) lists them.

## 🗺️ Roadmap

| Version | Content | Status |
| :--- | :--- | :--- |
| **0.1** | Core engine: particles, basic lighting, cameras, scenes | ✅ Done |
| **0.2 alpha** | Options API (`create({...})`), tile maps, blocking and gravity, groups and collisions with a spatial grid, camera following, templates and JSON projects, same speed on every screen | ✅ Done |
| **1.0 beta 1** | Sound, input (keyboard, mouse, touch, gamepads), saves, game clock, screen scaling, menus, scenes over the game, paths and pathfinding, slopes, one-way and moving platforms, collision shapes, lights with shadows, camera effects, parallax | ✅ Current |
| **1.0 beta 2** | Loading progress and fonts in projects, sound speed and position, raycasts and line of sight, fast objects that no longer jump over thin targets, animated, flipped and turned tiles. *JSGEE: export of the game as a web zip* | 🚧 Next |
| **1.0 beta 3** | Slow motion and slow devices, sharper drawing on high density screens, text field and translations, TypeScript types, tests in Firefox. *JSGEE: export as a desktop application (Windows, Linux)* | ⏳ Future |
| **1.0 beta 4** | Tiled and Aseprite import, pathfinding around the objects, polygon shapes and slanted walls. *JSGEE: export as an installable web page* | ⏳ Future |
| **1.0** | Stable version: the API no longer changes | ⏳ Future |

> The next betas come from the [known limitations](https://jsgedocumentation.netlify.app/pages/limitations.html) of the engine, and also bring fixes. [JSGEE](https://bobybobe.itch.io/jsgee) is the visual editor. This roadmap has no dates: it is flexible and may change based on community feedback and contributions.

## ⚠️ Version 1.0 - Beta 1

- JSGE is in **beta**: the main features are there and a complete game was made with it. The API may still change a little before 1.0 (deprecated APIs log a warning before they are removed).
- For a game you publish, use the URL of a fixed version rather than `@main`.
- The [known limitations](https://jsgedocumentation.netlify.app/pages/limitations.html) tell what is still missing.
- I develop JSGE alone, in my free time: an answer to an issue can take some time.

## 🤝 Contributing

All contributions are welcome!

🐞 **Report a bug**: open an [issue](https://github.com/AubryBoulet/JSGE/issues) with the steps to reproduce, the expected and the actual behaviour, and your browser and its version.

💻 **Contribute code**:

1. Fork the project
2. Create a branch (`git checkout -b feature/my-feature`)
3. Commit your changes (`git commit -m "Add my feature"`)
4. Push to the branch (`git push origin feature/my-feature`)
5. Open a pull request

The engine tests run in a browser: see [JSGE/tests/README.md](JSGE/tests/README.md).

📝 **Improve the documentation**: fix errors, add examples, translate.

## 📜 License

JSGE is licensed under the **Mozilla Public License 2.0**: see the [LICENSE](LICENSE) file. In short:

- **Your game is yours**: make it free or paid, open or closed, under the license you want.
- **The engine stays open**: if you change the files of JSGE and distribute them, in a game for example, the changed files stay under the MPL 2.0 and their source must be available.
- Keep the license notices at the top of the files of the engine, and tell the players where to find its source, with a link to this repository for example.

This summary does not replace the license. Contributions to this repository are accepted under the same license. Version 1.0.0-beta.1 and the older ones were published under the GPL v3.

The easing functions ([bezier.js](JSGE/classes/bezier.js)) are by [Robert Penner](http://robertpenner.com/easing/), under the MIT License. The images and sounds of the samples are not covered by the MPL: most were generated with AI models, listed in [ASSETS.md](exemples/ASSETS.md) with their licenses.

## 🙏 Acknowledgments

- To all the contributors who help improve JSGE
- To the game development community for its support
- To you, for using JSGE!

## 📢 Stay in Touch

- GitHub: [AubryBoulet/JSGE](https://github.com/AubryBoulet/JSGE)
- Visual editor: [JSGEE on itch.io](https://bobybobe.itch.io/jsgee)
- Documentation: [jsgedocumentation.netlify.app](https://jsgedocumentation.netlify.app/)
- Questions: open an [issue](https://github.com/AubryBoulet/JSGE/issues)

⭐ If you like JSGE, don't hesitate to ⭐ the project to support it!
