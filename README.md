# 🎮 JSGE - Lightweight 2D JavaScript Game Engine

[![Version](https://img.shields.io/badge/version-0.2%20alpha-orange.svg)](https://github.com/AubryBoulet/JSGE)
[![License: GPL v3](https://img.shields.io/badge/license-GPL%20v3-blue.svg)](LICENSE)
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

---

## ⚡ Key Features

| Feature | Description | Docs |
|---------|-------------|------|
| 🎮 **Entities** | Game objects with sprites, animations, velocity, rotation, scale, opacity and their own behaviour (`onUpdate`). They can be cloned, and anchored to another entity (a hat on a player, a torch in its hand). | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 💥 **Collisions** | Objects belong to a `group`, entities list the groups they collide with (`collidesWith`) and receive `onCollision`. Big groups use a spatial grid (thousands of objects at 60 FPS). | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 🧱 **Blocking and gravity** | Terrain heights, entities blocked by walls, floors and other entities, gravity on any axis, jumps, landing and planes (bridges). One-way platforms crossed from below, moving platforms carrying the entities. | [View](https://jsgedocumentation.netlify.app/pages/entity.html) |
| 🗺️ **Tile maps** | Tilesets and maps with several layers, only the visible cells are drawn. | [View](https://jsgedocumentation.netlify.app/pages/tileMap.html) |
| 🖼️ **Sprites and animations** | Sprite sheets, named animations, hitboxes per frame. | [View](https://jsgedocumentation.netlify.app/pages/sprite.html) |
| 📹 **Cameras** | Scrolling, an entity followed with a dead zone and smoothing, nested cameras for parallax and filters, animated backgrounds. | [View](https://jsgedocumentation.netlify.app/pages/camera.html) |
| 🎭 **Scenes** | Objects sorted by z-order, scene changes (`project.goTo`), bounds of the level. | [View](https://jsgedocumentation.netlify.app/pages/scene.html) |
| 📦 **Projects** | A whole game (sprites, sounds, input actions, cameras, scenes, templates) saved to and loaded from JSON. | [View](https://jsgedocumentation.netlify.app/pages/project.html) |
| 🔊 **Sounds** | Sound effects and music: several playbacks at once, loops, pause and resume, end callback, volumes and mute, audio unlocked at the first click of the player. | [View](https://jsgedocumentation.netlify.app/pages/sound.html) |
| 🎮 **Input** | Keyboard, mouse buttons, touches, wheel and gamepads read once per frame (held, just pressed, just released), actions bound to several keys, analog sticks and triggers, gamepad vibration, up to 4 players with their own gamepad, on-screen touch buttons and sticks, gestures (tap, double tap, swipe), keys released when the window loses the focus. | [View](https://jsgedocumentation.netlify.app/pages/input.html) |
| 🎇 **Particles** | Fire, smoke, explosions, with control over speed, color, lifetime and trails. | [View](https://jsgedocumentation.netlify.app/pages/particleEmitter.html) |
| 💡 **Lights** | Night on a camera and lights as scene objects: circles and cones, tint, gradient, soft edge, following an entity, saved in projects. Mask-based, without shadow casting yet. | [View](https://jsgedocumentation.netlify.app/pages/light.html) |
| 🔤 **Texts and buttons** | Texts with effects (wave, shake, blink, colors), buttons and text areas. | [View](https://jsgedocumentation.netlify.app/pages/text.html) |
| 🔄 **Transitions** | A large library of easing functions. | [View](https://jsgedocumentation.netlify.app/pages/transition.html) |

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

`@main` always serves the latest version. To keep a game on a fixed version, use a commit or a tag instead of `main` in the URL.

### Via GitHub (for development)

```
git clone https://github.com/AubryBoulet/JSGE.git
```

```js
// From a page next to the JSGE folder of the repository
import { Camera, Scene, Entity } from "./JSGE/jsge.js";
```

The engine uses ES modules: open your page through a local web server (for example `npx serve`), not as a `file://` page.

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
- **Deprecated APIs**: they still work in 0.2 and log a warning (for example `addColisionWithEntity()`, replaced by `group` / `collidesWith` / `onCollision`). The [migration guide](https://jsgedocumentation.netlify.app/pages/migration.html) lists them.

## 🗺️ Roadmap

| Version | Content | Status |
| :--- | :--- | :--- |
| **0.1** | Core engine: particles, basic lighting, cameras, scenes | ✅ Done |
| **0.2 alpha** | Options API (`create({...})`), tile maps, blocking and gravity, groups and collisions with a spatial grid, camera following, templates and JSON projects, same speed on every screen | ✅ Done |
| **0.2.x alpha** | One-way platforms crossed from below (`dropThrough()`), anchoring (`attachTo()`: an object attached to another), moving platforms carrying entities | ✅ Current |
| **Beta** | Sound, input (keyboard, mouse, touch, gamepads, touch controls, gestures) | 🚧 In progress |
| **Later** | Lighting with raycast shadows, particle improvements | ⏳ Future |
| **1.0** | Stable version with the full feature set | ⏳ Future |

> This roadmap is flexible and may change based on community feedback and contributions.

## ⚠️ Version 0.2 - Alpha

- JSGE is in **alpha**: the main features are there, the API may still change before 1.0 (deprecated APIs log a warning before they are removed).
- Use it for prototypes, game jams and personal projects. It is not recommended for production yet.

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

This project is licensed under the **GNU General Public License v3.0**: see the [LICENSE](LICENSE) file.

## 🙏 Acknowledgments

- To all the contributors who help improve JSGE
- To the game development community for its support
- To you, for using JSGE!

## 📢 Stay in Touch

- GitHub: [AubryBoulet/JSGE](https://github.com/AubryBoulet/JSGE)
- Documentation: [jsgedocumentation.netlify.app](https://jsgedocumentation.netlify.app/)
- Questions: open an [issue](https://github.com/AubryBoulet/JSGE/issues)

⭐ If you like JSGE, don't hesitate to ⭐ the project to support it!
