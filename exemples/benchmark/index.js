/*** Performance benchmark of JSGE: a very basic "survivor" game
 A player in the middle of the screen shoots projectiles in every direction, enemies of 4 kinds walk to it.
 The test starts with 100 enemies and 20 projectiles on screen, then adds 100 enemies (and 20 projectiles) at each
 step, as long as the game keeps 30 frames per second or more.
 Each step is measured twice: with the collisions (projectiles x enemies, player x enemies), then with the
 collisions off (collidesWith emptied), to see what the collisions cost.
 The counts stay constant during a step: a hit enemy goes back to a random place, a projectile that hits or leaves
 the screen is shot again from the player (no object is created or destroyed while measuring).
 With ?blocking=1 the enemies block each other and are blocked by the player (elevation / blockedAt): the second
 measure of each step then turns the blocking off instead of the collisions, to see what the blocking costs.
 Results: table on the screen at the end, and window.benchmark.results (read by automated runs).
 URL options: ?start=100&step=100&ratio=5&seconds=3&max=20000&blocking=1
 */

import { Camera, Sprite, Scene, Entity } from "../../JSGE/jsge.js";

const params = new URLSearchParams(location.search);
const START = Number(params.get("start") ?? 100);      // Enemies of the first step
const STEP = Number(params.get("step") ?? 100);        // Enemies added at each step
const RATIO = Number(params.get("ratio") ?? 5);        // Enemies per projectile (100 enemies: 20 projectiles)
const SECONDS = Number(params.get("seconds") ?? 3);    // Measure with collisions (then half of it without)
const WARMUP = 1;                                      // Seconds before each measure
const MAX = Number(params.get("max") ?? 20000);         // Safety limit
const MIN_FPS = 30;
const BLOCKING = params.get("blocking") === "1";       // Enemies blocking each other (see above)

const WIDTH = 960, HEIGHT = 540;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const BULLET_SPEED = 7;
const SAFE_RADIUS = 140;     // Enemies come back at least this far from the player

// ============ Sprites, drawn on canvases =============================
function picture(width, height, frames, draw) {
    const c = document.createElement("canvas");
    c.width = width * frames;
    c.height = height;
    const ctx = c.getContext("2d");
    for (let f = 0; f < frames; f++) {
        ctx.save();
        ctx.translate(f * width, 0);
        draw(ctx, f);
        ctx.restore();
    }
    return c.toDataURL();
}
const disc = (size, color, eye) => (ctx, f) => {
    const r = size / 2 - (f ? 2 : 1);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(size / 2, size / 2 + (f ? 1 : 0), r, 0, Math.PI * 2); ctx.fill();
    if (eye) { ctx.fillStyle = "#fff"; ctx.fillRect(size / 2 - 4, size / 2 - 3, 3, 3); ctx.fillRect(size / 2 + 2, size / 2 - 3, 3, 3); }
};
const square = (size, color) => (ctx) => {
    ctx.fillStyle = color; ctx.fillRect(1, 1, size - 2, size - 2);
    ctx.strokeStyle = "#000"; ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
};
// Kinds of enemies: size, speed, animated (2 frames) or not
const KINDS = [
    { name: "bat", size: 16, speed: 1.8, color: "#9b5de5", frames: 2 },
    { name: "slime", size: 24, speed: 1.0, color: "#00bb77", frames: 2 },
    { name: "golem", size: 40, speed: 0.5, color: "#8d6e63", frames: 1 },
    { name: "ghost", size: 28, speed: 1.3, color: "#e0e0ff", frames: 1 },
];
const walk = (frames) => frames > 1 ? { column: frames, list: [{ name: "walk", start: 0, end: frames - 1, frameRate: 8 }] } : undefined;
const [playerSprite, bulletSprite, ...kindSprites] = await Promise.all([
    Sprite.load({ src: picture(32, 32, 1, square(32, "#ffd166")) }),
    Sprite.load({ src: picture(8, 8, 1, disc(8, "#ff6b6b")) }),
    ...KINDS.map((k) => Sprite.load({ src: picture(k.size, k.size, k.frames, k.frames > 1 ? disc(k.size, k.color, true) : square(k.size, k.color)), animations: walk(k.frames) })),
]);

// ============ Scene ==================================================
const canvas = document.querySelector("#gameCanvas");
let engineFrames = 0;        // Frames the camera really ran (onUpdate), the FPS of the game
const cam = Camera.create({ canvas, dimensions: { width: WIDTH, height: HEIGHT }, backgroundColor: "#1b2838", targetFPS: 60,
    onUpdate: () => { engineFrames++; frameRan = true; }, postProcess: drawHud });
const scene = Scene.create({ camera: cam });

let hits = 0, touches = 0;
const player = Entity.create({ sprite: playerSprite, position: { x: CENTER.x - 16, y: CENTER.y - 16 }, physic: true,
    elevation: BLOCKING ? 1 : null, group: "player", collidesWith: ["enemy"], onCollision: (p, enemy) => { touches++; respawn(enemy); } });
scene.add(player, 2);

const enemies = [], bullets = [];
function respawn(enemy) {
    let x, y;
    do {
        x = Math.random() * (WIDTH - enemy.kind.size);
        y = Math.random() * (HEIGHT - enemy.kind.size);
    } while (Math.hypot(x - CENTER.x, y - CENTER.y) < SAFE_RADIUS);
    enemy.position = { x, y };
}
// Walks to the player
function chase(enemy) {
    const dx = CENTER.x - (enemy.position.x + enemy.kind.size / 2), dy = CENTER.y - (enemy.position.y + enemy.kind.size / 2);
    const d = Math.hypot(dx, dy) || 1;
    enemy.velocity = { x: dx / d * enemy.kind.speed, y: dy / d * enemy.kind.speed };
}
function addEnemy() {
    const kind = KINDS[enemies.length % KINDS.length];
    const enemy = Entity.create({ sprite: kindSprites[KINDS.indexOf(kind)], physic: true, group: "enemy", onUpdate: chase,
        ...(BLOCKING ? { elevation: 1, blockedAt: 1 } : {}),
        ...(kind.frames > 1 ? { currentAnimation: "walk" } : {}) });
    enemy.kind = kind;
    respawn(enemy);
    enemies.push(enemy);
    scene.add(enemy, 1);
}
// Projectiles leave the player one after the other, turning around it
let shotAngle = 0;
function shoot(bullet) {
    shotAngle += 2.39996;    // Golden angle: every direction, evenly
    bullet.position = { x: CENTER.x - 4, y: CENTER.y - 4 };
    bullet.velocity = { x: Math.cos(shotAngle) * BULLET_SPEED, y: Math.sin(shotAngle) * BULLET_SPEED };
}
function fly(bullet) {
    const { x, y } = bullet.position;
    if (x < -8 || y < -8 || x > WIDTH || y > HEIGHT) shoot(bullet);
}
function addBullet() {
    const bullet = Entity.create({ sprite: bulletSprite, physic: true, group: "bullet", collidesWith: ["enemy"], onUpdate: fly,
        onCollision: (b, enemy) => { hits++; respawn(enemy); shoot(b); } });
    shoot(bullet);
    // Spread the first positions along the way out
    const t = Math.random() * 60;
    bullet.position = { x: bullet.position.x + bullet.velocity.x * t, y: bullet.position.y + bullet.velocity.y * t };
    bullets.push(bullet);
    scene.add(bullet, 3);
}
function setCollisions(on) {
    player.collidesWith = on ? ["enemy"] : [];
    bullets.forEach((b) => { b.collidesWith = on ? ["enemy"] : []; });
}
// Blocking mode: the enemies stop blocking (and being blocked), the collisions stay
function setBlocking(on) {
    enemies.forEach((e) => { e.blockedAt = on ? 1 : null; e.elevation = on ? 1 : null; });
}
const toggle = BLOCKING ? setBlocking : setCollisions;
const OFF = BLOCKING ? "without blocking" : "without collisions";

// ============ Measure ================================================
// Frame time: the time of the frames where the camera really ran (updates + collisions + drawing)
let frameRan = false, measuring = null;
function mainLoop() {
    const t0 = performance.now();
    frameRan = false;
    cam.clear();
    scene.draw(cam);
    cam.flipBuffer();
    const time = performance.now() - t0;
    if (measuring && frameRan) measuring.times.push(time);
    requestAnimationFrame(mainLoop);
}
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function measure(seconds) {
    await wait(WARMUP);
    measuring = { times: [] };
    const frames0 = engineFrames, hits0 = hits + touches, start = performance.now();
    await wait(seconds);
    const elapsed = (performance.now() - start) / 1000;
    const times = measuring.times.sort((a, b) => a - b);
    measuring = null;
    const avg = times.reduce((s, t) => s + t, 0) / (times.length || 1);
    return {
        fps: (engineFrames - frames0) / elapsed,
        avgMs: avg,
        p95Ms: times[Math.floor(times.length * 0.95)] ?? 0,
        maxMs: times[times.length - 1] ?? 0,
        hitsPerSecond: (hits + touches - hits0) / elapsed,
    };
}

const results = [];
window.benchmark = { results, done: false, status: "starting" };
let status = "";
async function run() {
    for (let count = START; count <= MAX; count += STEP) {
        while (enemies.length < count) addEnemy();
        while (bullets.length < Math.round(count / RATIO)) addBullet();
        status = `${count} enemies, ${bullets.length} projectiles: with collisions${BLOCKING ? " and blocking" : ""}…`;
        window.benchmark.status = status;
        toggle(true);
        const withCollisions = await measure(SECONDS);
        status = `${count} enemies, ${bullets.length} projectiles: ${OFF}…`;
        toggle(false);
        const without = await measure(SECONDS / 2);
        toggle(true);
        results.push({ enemies: count, projectiles: bullets.length, with: withCollisions, without });
        console.log(`[benchmark] ${count} enemies, ${bullets.length} projectiles: ${withCollisions.fps.toFixed(1)} FPS, ` +
            `${withCollisions.avgMs.toFixed(2)} ms/frame (p95 ${withCollisions.p95Ms.toFixed(2)}), ${OFF} ` +
            `${without.fps.toFixed(1)} FPS, ${without.avgMs.toFixed(2)} ms/frame`);
        if (withCollisions.fps < MIN_FPS) break;
    }
    status = "done";
    window.benchmark.status = status;
    window.benchmark.done = true;
    showTable();
}

// ============ HUD and results ========================================
function drawHud(camera) {
    const ctx = camera.cameraCtx;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillRect(0, 0, WIDTH, 28);
    ctx.font = "16px monospace";
    ctx.fillStyle = "#fff";
    const last = results[results.length - 1];
    ctx.fillText(`${status}   last: ${last ? `${last.enemies} enemies ${last.with.fps.toFixed(1)} FPS` : "-"}`, 10, 19);
    ctx.restore();
}
function showTable() {
    const rows = results.map((r) => `<tr><td>${r.enemies}</td><td>${r.projectiles}</td><td>${r.with.fps.toFixed(1)}</td>` +
        `<td>${r.with.avgMs.toFixed(2)}</td><td>${r.with.p95Ms.toFixed(2)}</td><td>${r.without.fps.toFixed(1)}</td>` +
        `<td>${r.without.avgMs.toFixed(2)}</td><td>${Math.round(100 * (1 - r.without.avgMs / r.with.avgMs))} %</td></tr>`).join("");
    document.querySelector("#results").innerHTML = `<table><tr><th>Enemies</th><th>Projectiles</th><th>FPS</th>` +
        `<th>ms / frame</th><th>p95 ms</th><th>FPS ${OFF}</th><th>ms without</th><th>${BLOCKING ? "Blocking" : "Collisions"} share</th></tr>${rows}</table>`;
}

mainLoop();
run();
