/*** Flappy sample for JSGE V0.1
 A small "tap to fly" game: keep the bird in the air and fly between the pipes.
 Shows: animated sprite sheets, entity collisions, object pooling, a scrolling ground,
 particle emitters, Text effects and a simple game state machine.
 Controls: click / tap / Space / Arrow up.
 All the graphics in ./assets were generated locally with ComfyUI.
 */

import { Camera, Sprite, Scene, Entity, Text, ParticleEmitter } from "../../JSGE/jsge.js";

// ============ Settings ===============================================
const WIDTH = 480;
const HEIGHT = 720;
const GROUND_HEIGHT = 112;               // Height of the ground tile (see assets/ground.png)
const GROUND_Y = HEIGHT - GROUND_HEIGHT; // Top of the ground
const GRAVITY = 0.45;                    // Added to the bird vertical speed every frame
const FLAP_FORCE = -7.8;                 // Vertical speed given by a flap
const MAX_FALL_SPEED = 11;
const SCROLL_SPEED = 2.6;                // Pipes and ground speed (pixels per frame)
const PIPE_GAP = 170;                    // Vertical space between a top and a bottom pipe
const PIPE_SPACING = 240;                // Horizontal distance between two pipe pairs
const PIPE_PAIRS = 3;                    // Pairs in the pool (enough to fill the screen)
const GAP_MARGIN = 110;                  // Minimum distance between the gap and the top / the ground
const BIRD_SCALE = 0.8;
const BIRD_X = 110;
const BEST_KEY = "jsge-flappy-best";

// ============ Camera =================================================
const canvas = document.querySelector("#gameCanvas");
const cam = new Camera({ canvas, position: { x: 0, y: 0 }, dimensions: { width: WIDTH, height: HEIGHT }, backgroundColor: "#7ec8e3" });

// ============ Sprites ================================================
// Sprite.load returns a promise resolved once the image is loaded.
// The bird is a sprite sheet: 1 row, 4 columns (wing up, middle, down, middle).
const [birdSprite, pipeSprite, groundSprite] = await Promise.all([
    Sprite.load("./assets/bird.png", true),
    Sprite.load("./assets/pipe.png"),
    Sprite.load("./assets/ground.png"),
]);
birdSprite.animations.column = 4;                       // Recomputes the frame size (75x64)
birdSprite.animations.createAnimationFrames(0, 3, "flap", 5);
// The wing takes a lot of room in the frame: keep the hitbox on the body only (frame coordinates, before scaling)
birdSprite.animations.setAnimationFrameHitBox("flap", 38, 70, 24, 56);

// ============ Entities ===============================================
const bird = Entity.create({ sprite: birdSprite, position: { x: BIRD_X, y: HEIGHT / 2 }, scale: BIRD_SCALE, physic: true });
bird.currentAnimation = "flap";
let birdSpeedY = 0; // We handle the bird physic ourselves (simple and frame based)

// Pipes pool: instead of creating / deleting pipes, the same entities are moved back to the right
// side of the screen once they leave it on the left.
// The pipe sprite has its cap on top: the top pipe is the same sprite, flipped vertically.
const pipePairs = [];
for (let i = 0; i < PIPE_PAIRS; i++) {
    const top = Entity.create({ sprite: pipeSprite, position: { x: 0, y: 0 } });
    top.flippedY = true;
    const bottom = Entity.create({ sprite: pipeSprite, position: { x: 0, y: 0 } });
    pipePairs.push({ top, bottom, scored: false });
}

// Ground: enough tiles to cover the screen width + one, moved together and wrapped around
const groundTiles = [];
for (let i = 0; i < Math.ceil(WIDTH / groundSprite.width) + 1; i++) {
    groundTiles.push(Entity.create({ sprite: groundSprite, position: { x: i * groundSprite.width, y: GROUND_Y } }));
}

// ============ Particles ==============================================
// Feathers burst when the bird hits something
const featherEmitter = new ParticleEmitter(0, 0);
featherEmitter.particleSize = { width: 5, height: 5 };
featherEmitter.emissionRate = 80;
featherEmitter.emissionDuration = 0.25;
featherEmitter.particleLifetime = { min: 400, max: 1000 };
featherEmitter.particleEmissionSpeed = { min: 1, max: 4 };
featherEmitter.particleAcceleration = { x: 0, y: 0.08 };
featherEmitter.particleEmitterAngleRange = { rangeMin: 0, rangeMax: 360 };
featherEmitter.particleColorRange = { startColor: "#ffd23f", endColor: "#f7882f" };

// ============ Scene ==================================================
// zOrder: pipes (0) < bird (1) < ground (2, hides the bottom of the pipes) < particles (3)
const scene = new Scene();
pipePairs.forEach(pair => scene.addArray([pair.top, pair.bottom], 0));
scene.add(bird, 1);
scene.addArray(groundTiles, 2);
scene.add(featherEmitter, 3);

// ============ Texts ==================================================
const scoreText = new Text("${white 0}", 200, 70);
scoreText.font = "bold 56px Arial";
scoreText.textAlign = "center";

const messageText = new Text("", 440, 60);
messageText.font = "bold 46px Arial";
messageText.textAlign = "center";

const infoText = new Text("", 440, 40);
infoText.font = "bold 26px Arial";
infoText.textAlign = "center";

const hintText = new Text("", 440, 40);
hintText.font = "bold 22px Arial";
hintText.textAlign = "center";

// ============ Game state =============================================
// "ready" -> "playing" -> "dying" (falls to the ground) -> "over" -> "ready" ...
let state = "ready";
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let frame = 0;       // Frame counter, used for the idle bobbing
let flash = 0;       // White flash opacity after a hit
let restartDelay = 0; // Frames before a restart is allowed

function randomGapCenter() {
    return GAP_MARGIN + PIPE_GAP / 2 + Math.random() * (GROUND_Y - 2 * GAP_MARGIN - PIPE_GAP);
}

function placePair(pair, x) {
    const gapCenter = randomGapCenter();
    pair.top.position.x = x;
    pair.top.position.y = gapCenter - PIPE_GAP / 2 - pipeSprite.height;
    pair.bottom.position.x = x;
    pair.bottom.position.y = gapCenter + PIPE_GAP / 2;
    pair.scored = false;
}

function setScore(value) {
    score = value;
    // Small wave effect each time the score changes (amplitude, frequency, speed, duration)
    scoreText.value = "${wave(6,2,4,0.4) ${white " + score + "}}";
}

function showMessage(title = "", info = "", hint = "") {
    messageText.value = title;
    infoText.value = info;
    hintText.value = hint;
}

function reset() {
    state = "ready";
    birdSpeedY = 0;
    bird.position.x = BIRD_X;
    bird.position.y = HEIGHT / 2 - 40;
    bird.frameRate = 5;
    // First pair starts outside the screen, on the right
    pipePairs.forEach((pair, i) => placePair(pair, WIDTH + 120 + i * PIPE_SPACING));
    setScore(0);
    showMessage("${white Ready?}", "", "${wave(4,3,3,0) ${white Click or press Space to fly}}");
}

function flap() {
    if (state === "ready") {
        state = "playing";
        showMessage();
    }
    if (state === "playing") {
        birdSpeedY = FLAP_FORCE;
        bird.frameRate = 3; // Faster wing beat right after a flap
    } else if (state === "over" && restartDelay === 0) {
        reset();
    }
}

function hit() {
    if (state !== "playing") return;
    state = "dying";
    flash = 0.8;
    birdSpeedY = Math.min(birdSpeedY, -3); // Small bounce before falling
    bird.frameRate = 1000;                 // Freeze the animation
    featherEmitter.x = bird.position.x + 54 * BIRD_SCALE;
    featherEmitter.y = bird.position.y + 40 * BIRD_SCALE;
    featherEmitter.startEmission();
}

function gameOver() {
    state = "over";
    if (score > best) {
        best = score;
        localStorage.setItem(BEST_KEY, best);
    }
    showMessage("${shake(3,2,2,0.6) ${white Game over}}", "${white Score " + score + "   Best " + best + "}");
    restartDelay = 30; // Ignore inputs for half a second, to avoid restarting by accident
}

// The bird collides with every pipe of the pool (the hitboxes follow the entities positions)
pipePairs.forEach(pair => bird.addColisionWithArrayOfEntities([pair.top, pair.bottom], hit));

// ============ Update (called once per new frame) =====================
function updateScrolling() {
    for (const pair of pipePairs) {
        pair.top.position.x -= SCROLL_SPEED;
        pair.bottom.position.x -= SCROLL_SPEED;
        // Leaving the screen on the left: recycle the pair after the last one
        if (pair.top.position.x < -pipeSprite.width) {
            const lastX = Math.max(...pipePairs.map(p => p.top.position.x));
            placePair(pair, lastX + PIPE_SPACING);
        }
        // Passing a pair gives one point
        if (!pair.scored && pair.top.position.x + pipeSprite.width < bird.position.x) {
            pair.scored = true;
            setScore(score + 1);
        }
    }
}

function updateGround() {
    for (const tile of groundTiles) {
        tile.position.x -= SCROLL_SPEED;
        if (tile.position.x <= -groundSprite.width) tile.position.x += groundTiles.length * groundSprite.width;
    }
}

function updateBird() {
    birdSpeedY = Math.min(birdSpeedY + GRAVITY, MAX_FALL_SPEED);
    bird.position.y += birdSpeedY;
    if (birdSpeedY > 0 && state === "playing") bird.frameRate = 5;
    // Ceiling
    if (bird.position.y < -20) { bird.position.y = -20; birdSpeedY = 0; }
    // Ground: bottom of the hitbox touches the ground
    const birdBottom = bird.position.y + bird.currentAnimation.frameHitBox.endHeight * BIRD_SCALE;
    if (birdBottom >= GROUND_Y) {
        bird.position.y = GROUND_Y - bird.currentAnimation.frameHitBox.endHeight * BIRD_SCALE;
        if (state === "playing") hit();
        if (state === "dying") gameOver();
    }
}

cam.onUpdate = () => {
    frame++;
    switch (state) {
        case "ready": // Idle: the bird floats, the ground scrolls
            bird.position.y = HEIGHT / 2 - 40 + Math.sin(frame / 12) * 8;
            updateGround();
            break;
        case "playing":
            updateBird();
            updateScrolling();
            updateGround();
            break;
        case "dying":
            updateBird();
            break;
    }
    if (flash > 0) flash = Math.max(0, flash - 0.05);
    if (restartDelay > 0 && --restartDelay === 0) hintText.value = "${blink(0,30) ${white Click to restart}}";
};

// ============ HUD (drawn on top of everything) =======================
cam.postProcess = (camera) => {
    const ctx = camera.cameraCtx;
    scoreText._update();   // Needed to animate the text effects
    messageText._update();
    infoText._update();
    hintText._update();
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 3;
    if (state !== "ready") ctx.drawImage(scoreText.canvas, (WIDTH - 200) / 2, 40);
    if (state === "ready" || state === "over") {
        ctx.drawImage(messageText.canvas, (WIDTH - 440) / 2, HEIGHT / 2 - 190);
        ctx.drawImage(infoText.canvas, (WIDTH - 440) / 2, HEIGHT / 2 + 40);
        ctx.drawImage(hintText.canvas, (WIDTH - 440) / 2, HEIGHT / 2 + 90);
    }
    ctx.restore();
    if (flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${flash})`;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
};

// ============ Inputs =================================================
canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); flap(); });
window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); if (!e.repeat) flap(); }
});

// ============ Main loop ==============================================
function mainLoop() {
    cam.clear();
    scene.draw(cam);
    cam.flipBuffer();
    requestAnimationFrame(mainLoop);
}
reset();
mainLoop();
