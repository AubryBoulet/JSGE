/*** Fox platformer sample for JSGE
 A small side-scrolling platformer: run, jump on the slimes, avoid the spikes and the pits, pick up the coins
 and reach the flag.
 Shows: a TileMap with tile elevations and one-way wooden platforms, gravity / jump / grounded / onLand, entities blocking each other
 (stomping the slimes), a moving platform carrying the player, scene bounds (falling into a pit), a camera following the player with a dead zone,
 smoothing and bounds, a parallax background, animated sprite sheets and a HUD drawn in postProcess.
 Controls: Left / Right (or A / D) to run, Space / Up / W to jump (hold for a higher jump), Down (or S) + jump to drop
 through a wooden platform, Enter to start.
 All the graphics in ./assets were generated locally with ComfyUI.
 */

import { Camera, Sprite, Scene, Entity, GameElement, TileMap } from "../../JSGE/jsge.js";

// ============ Settings ===============================================
const WIDTH = 960;
const HEIGHT = 540;
const TILE = 32;
const ROWS = 17;                 // 544 pixels: the level is as high as the screen
const COLUMNS = 120;
const GRAVITY = 0.55;
const MAX_FALL_SPEED = 12;
const JUMP_FORCE = 11;
const JUMP_CUT = 4;              // Fall speed kept when the jump key is released early (lower jump)
const STOMP_FORCE = 8;           // Bounce on a slime
const RUN_SPEED = 4;
const SLIME_SPEED = 1;
const LIVES = 3;
const INVINCIBLE_FRAMES = 90;
const KNOCKBACK_FRAMES = 14;
const PARALLAX = 0.25;           // Background speed compared to the world

// Tiles of assets/tiles.png (32 x 32): every terrain tile blocks the entities (elevation 1), the wooden platforms only
// from the top (oneWay): the fox jumps through them from below
const GRASS = 0, DIRT = 1, STONE = 2, WOOD = 3;

// ============ Assets =================================================
const canvas = document.querySelector("#gameCanvas");
// Hit box of the fox in its 64 x 64 frames, shared by every animation
const HERO_BOX = { startWidth: 20, endWidth: 44, startHeight: 14, endHeight: 64 };
const heroAnimations = {
    column: 8,   // idle, run cycle (5 pictures), jump, landing
    list: ["idle:0:0:1", "run:1:5:5", "jump:6:6:1", "land:7:7:6"].map((text) => {
        const [name, start, end, frameRate] = text.split(":");
        return { name, start: +start, end: +end, frameRate: +frameRate, hitBox: HERO_BOX };
    })
};
const SLIME_BOX = { startWidth: 8, endWidth: 40, startHeight: 10, endHeight: 40 };
const [tiles, heroSprite, slimeSprite, coinSprite, spikesSprite, flagSprite, heartIcon, coinIcon] = await Promise.all([
    Sprite.load({ src: "assets/tiles.png", tiles: { width: TILE, height: TILE, elevations: { [GRASS]: 1, [DIRT]: 1, [STONE]: 1, [WOOD]: 1 }, oneWay: { [WOOD]: "top" } } }),
    Sprite.load({ src: "assets/hero.png", animations: heroAnimations }),
    Sprite.load({ src: "assets/slime.png", animations: { column: 3, list: [
        { name: "walk", start: 0, end: 1, frameRate: 12, hitBox: SLIME_BOX },
        { name: "flat", start: 2, end: 2, frameRate: 1, hitBox: SLIME_BOX }] } }),
    Sprite.load({ src: "assets/coin.png", animations: { column: 4, list: [{ name: "spin", start: 0, end: 3, frameRate: 6 }] } }),
    Sprite.load({ src: "assets/spikes.png" }),
    Sprite.load({ src: "assets/flag.png" }),
    Sprite.load({ src: "assets/heart.png" }),
    Sprite.load({ src: "assets/coin_icon.png" }),
]);

// ============ Camera =================================================
const cam = Camera.create({
    canvas, dimensions: { width: WIDTH, height: HEIGHT },
    backgroundImage: "assets/sky.png", backgroundImageFillStyle: "imageSize", backgroundImageLoop: true,
    smoothing: false,                 // Pixel art: sharp pixels
    onUpdate: update, postProcess: drawHud
});

// ============ Level ==================================================
// The level is described with a few helpers: ground(from, to, height) fills columns from the bottom,
// block(column, row, length, tile) puts a horizontal line of tiles, the objects are placed on cells.
// A jump goes about 110 pixels high: a platform is at most 3 tiles above the ground (or platform) it is reached from.
const map = TileMap.create({ tileset: tiles, columns: COLUMNS, rows: ROWS, layers: [{ name: "terrain" }] });
const groundTop = new Array(COLUMNS).fill(ROWS);   // First ground row of each column (ROWS: pit)
const objects = [];                                 // [type, column, row]

function ground(from, to, height) {
    for (let column = from; column <= to; column++) {
        groundTop[column] = ROWS - height;
        map.fill(GRASS, { column, row: ROWS - height, columns: 1, rows: 1 });
        if (height > 1) map.fill(DIRT, { column, row: ROWS - height + 1, columns: 1, rows: height - 1 });
    }
}
function block(column, row, length, tile) {
    map.fill(tile, { column, row, columns: length, rows: 1 });
}
// Objects standing on the ground of their column
const onGround = (type, column, above = 1) => objects.push([type, column, groundTop[column] - above]);

ground(0, 18, 3);
ground(22, 40, 3);
ground(41, 46, 5);
ground(51, 70, 3);
ground(79, 100, 4);
ground(101, 104, 3);
ground(114, COLUMNS - 1, 3);   // Between them, a pit too wide to jump: a moving platform takes the player across
map.fill(STONE, { column: 0, row: 0, columns: 1, rows: ROWS - 3 });   // Wall at the start of the level
block(26, 11, 5, WOOD);
block(44, 9, 2, STONE);
block(48, 10, 3, STONE);
block(58, 11, 5, WOOD);
block(64, 8, 4, WOOD);      // Reached from the previous platform
[[72, 12], [74, 11], [76, 10]].forEach(([column, row]) => block(column, row, 2, STONE));   // Stairs over the pit
for (let i = 0; i < 4; i++) map.fill(STONE, { column: 95 + i, row: ROWS - 5 - i, columns: 4 - i, rows: 1 });
block(86, 10, 4, WOOD);

[8, 9, 10, 11, 12].forEach((column) => objects.push(["coin", column, 10]));
[26, 27, 28, 29, 30].forEach((column) => objects.push(["coin", column, 9]));
[48, 49].forEach((column) => objects.push(["coin", column, 8]));
[64, 65, 66, 67].forEach((column) => objects.push(["coin", column, 6]));
[72, 74, 76].forEach((column, i) => objects.push(["coin", column, 10 - i]));
[86, 87, 88, 89].forEach((column) => objects.push(["coin", column, 8]));
[106, 107, 108, 109, 110, 111].forEach((column) => objects.push(["coin", column, 12]));   // Picked up on the moving platform
objects.push(["coin", 20, 10]);   // Over the first pit
[34, 56, 64, 84, 92, 102].forEach((column) => onGround("slime", column));
[36, 37, 61, 62, 90, 91].forEach((column) => onGround("spikes", column));
onGround("flag", 116, 3);
// Moving platform over the last pit: a wooden plank of 3 tiles (one-way from the top, like the wooden tiles), going from
// one edge of the pit to the other
const PLANK = { row: ROWS - 3, from: 105 * TILE, to: 114 * TILE - 3 * TILE, speed: 1.5 };
const plankSprite = Sprite.create({ dimensions: { width: 3 * TILE, height: TILE } });
for (let i = 0; i < 3; i++) {
    const { x, y, width, height } = tiles.tileRect(WOOD);
    plankSprite.ctx.drawImage(tiles.image, x, y, width, height, i * TILE, 0, TILE, TILE);
}
const START = { x: 3 * TILE, y: (groundTop[3] - 2) * TILE };
const LEVEL = { x: 0, y: 0, width: COLUMNS * TILE, height: ROWS * TILE };

// ============ Game state =============================================
let scene, player, slimes, coins;
let state = "title";             // title, play, win, over
let lives, coinCount, coinTotal, invincible, knockback, landing;

function buildLevel() {
    // The scene bounds: what falls into a pit leaves the level (the top is open for the jumps)
    scene = Scene.create({ bounds: { x: 0, y: -HEIGHT, width: LEVEL.width, height: LEVEL.height + HEIGHT }, onLeaveBounds: leftLevel });
    scene.add(map);
    player = Entity.create({
        sprite: heroSprite, currentAnimation: "idle", position: { ...START }, physic: true,
        blockedAt: 1, elevation: 1,                   // Stopped by the terrain, stops the slimes (and stands on them)
        gravity: { y: GRAVITY }, maxFallSpeed: MAX_FALL_SPEED,
        onLand: (entity, speed) => { if (speed > 6) landing = 6; },
        // Touching a slime (blocked against it, or standing on it) counts as a collision
        collidesWith: ["slime", "coin"],
        onCollision: (entity, other) => { if (other.group === "slime") touchSlime(other); else pickCoin(other); }
    });
    slimes = []; coins = [];
    objects.forEach(([type, column, row]) => {
        const x = column * TILE, y = row * TILE;
        if (type === "coin") {
            coins.push(Entity.create({ sprite: coinSprite, currentAnimation: "spin", position: { x: x + 2, y: y + 4 }, group: "coin" }));
        } else if (type === "slime") {
            slimes.push(Entity.create({
                sprite: slimeSprite, currentAnimation: "walk", position: { x: x - 8, y: y - 8 }, physic: true,
                blockedAt: 1, elevation: 1, gravity: { y: GRAVITY }, maxFallSpeed: MAX_FALL_SPEED,
                velocity: { x: -SLIME_SPEED, y: 0 }, group: "slime"
            }, [{ dead: 0 }]));
        } else if (type === "spikes") {
            const spikes = GameElement.create({ sprite: spikesSprite, elevation: 0, onCollision: (entity) => { if (entity === player) hurt(); } });
            spikes.position = { x, y: y + TILE - spikesSprite.height };
            scene.add(spikes, 1);
        } else if (type === "flag") {
            scene.add(GameElement.create({ sprite: flagSprite, elevation: 0, position: { x, y: y + 3 * TILE - flagSprite.height },
                onCollision: (entity) => { if (entity === player && state === "play") state = "win"; } }), 1);
        }
    });
    // The player standing on it moves with it (carries, true by default)
    scene.add(Entity.create({
        sprite: plankSprite, position: { x: PLANK.from, y: PLANK.row * TILE }, elevation: 1, oneWay: "top",
        velocity: { x: PLANK.speed, y: 0 },
        onUpdate: (plank) => {
            if (plank.position.x >= PLANK.to) plank.velocity.x = -PLANK.speed;
            else if (plank.position.x <= PLANK.from) plank.velocity.x = PLANK.speed;
        }
    }), 1);
    coins.forEach((coin) => scene.add(coin, 2));
    slimes.forEach((slime) => scene.add(slime, 3));
    scene.add(player, 4);
    lives = LIVES; coinCount = 0; coinTotal = coins.length; invincible = 0; knockback = 0; landing = 0;
    followPlayer();
}

function followPlayer() {
    cam.follow(player, { deadZone: { width: 160, height: 120 }, lerp: 0.15, bounds: LEVEL });   // Jumps to the player (snap)
}

// ============ Rules ==================================================
function pickCoin(coin) {
    coin.destroy();      // A destroyed object is not tested any more
    coinCount++;
}

function touchSlime(slime) {
    if (slime.dead) return;
    if (player.hitBox.bottom <= slime.hitBox.top + 1) {   // Landed on it: stomp
        slime.dead = 1;
        slime.currentAnimation = "flat";
        slime.velocity = { x: 0, y: 0 };
        slime.elevation = null;                // No more blocking
        player.jump(STOMP_FORCE);
    } else {
        hurt(slime.position.x > player.position.x ? -1 : 1);
    }
}

function hurt(direction = player.flippedX ? 1 : -1) {
    if (invincible > 0 || state !== "play") return;
    lives--;
    if (lives <= 0) { state = "over"; return; }
    invincible = INVINCIBLE_FRAMES;
    knockback = KNOCKBACK_FRAMES;
    player.velocity = { x: direction * 3, y: 0 };
    player.jump(6);
}

// Scene bounds: the player fell into a pit (kept and moved back to the start), anything else is removed
function leftLevel(object) {
    if (object !== player) return;
    lives--;
    if (lives <= 0) { state = "over"; return false; }
    player.position = { ...START };
    player.fallSpeed = 0;
    invincible = INVINCIBLE_FRAMES;
    followPlayer();
    return false;
}

// ============ Inputs =================================================
// Keys held, and keys pressed since the last game frame (a press shorter than a frame is not missed)
const held = new Set(), pressed = new Set();
window.addEventListener("keydown", (e) => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    held.add(e.code);
});
window.addEventListener("keyup", (e) => held.delete(e.code));
const isHeld = (...codes) => codes.some((code) => held.has(code));
const wasPressed = (...codes) => codes.some((code) => pressed.has(code));

// ============ Update (camera onUpdate: once per game frame) =========
function update() {
    if (state === "title" || state === "win" || state === "over") {
        if (wasPressed("Enter", "Space")) {
            if (state !== "title") buildLevel();
            state = "play";
        }
        player.velocity = { x: 0, y: 0 };
    } else {
        updatePlayer();
    }
    updateSlimes();
    cam.backgroundImagePosition = { x: -cam.scroll.x * PARALLAX, y: 0 };
    pressed.clear();
}

function updatePlayer() {
    if (knockback > 0) {
        knockback--;
    } else {
        const direction = (isHeld("ArrowRight", "KeyD") ? 1 : 0) - (isHeld("ArrowLeft", "KeyA") ? 1 : 0);
        player.velocity = { x: direction * RUN_SPEED, y: 0 };
        if (direction !== 0) player.flippedX = direction < 0;
    }
    if (player.position.x < 0) player.position.x = 0;
    if (wasPressed("Space", "ArrowUp", "KeyW") && player.grounded) {
        // Down + jump on a wooden platform: drop through it (on a solid ground: a normal jump)
        if (!(isHeld("ArrowDown", "KeyS") && player.dropThrough())) player.jump(JUMP_FORCE);
    }
    // Released early: a lower jump
    if (!isHeld("Space", "ArrowUp", "KeyW") && player.fallSpeed < -JUMP_CUT) player.fallSpeed = -JUMP_CUT;

    // Blinking while invincible
    player.opacity = invincible > 0 && Math.floor(invincible / 5) % 2 ? 0.35 : 1;
    if (invincible > 0) invincible--;
    if (landing > 0) landing--;
    const animation = !player.grounded ? "jump" : landing > 0 ? "land" : player.velocity.x !== 0 ? "run" : "idle";
    player.currentAnimation = animation;   // Setting the animation already playing does not restart it
}

function updateSlimes() {
    slimes.forEach((slime) => {
        if (slime.dead) {
            if (++slime.dead > 40) slime.destroy();   // Stays flat for a moment
            return;
        }
        // Turn back against a wall, or at the edge of a platform
        let direction = Math.sign(slime.velocity.x) || -1;
        if ((direction < 0 && slime.blocked.left) || (direction > 0 && slime.blocked.right)) direction = -direction;
        else if (slime.grounded) {
            const box = slime.hitBox;
            const cell = map.cellAt(direction < 0 ? box.left - 2 : box.right + 2, box.bottom + 4);
            if (!cell || map.elevationAt(cell.column, cell.row) === 0) direction = -direction;
        }
        slime.velocity = { x: direction * SLIME_SPEED, y: 0 };
        slime.flippedX = direction > 0;               // The sprite looks to the left
    });
}

// ============ HUD (postProcess: screen coordinates) ================
function drawHud(camera) {
    const ctx = camera.cameraCtx;
    ctx.save();
    for (let i = 0; i < LIVES; i++) {
        ctx.globalAlpha = i < lives ? 1 : 0.25;
        ctx.drawImage(heartIcon.image, 20 + i * 34, 18);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(coinIcon.image, WIDTH - 150, 18);
    ctx.font = "bold 26px monospace";
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#1b2838";
    ctx.lineWidth = 5;
    const text = `${coinCount}/${coinTotal}`;
    ctx.strokeText(text, WIDTH - 116, 40);
    ctx.fillText(text, WIDTH - 116, 40);
    if (state !== "play") {
        ctx.fillStyle = "rgba(10, 20, 40, 0.55)";
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        ctx.textAlign = "center";
        const title = { title: "FOX RUN", win: "YOU WIN!", over: "GAME OVER" }[state];
        const info = { title: "Arrows to run, Space to jump. Stomp the slimes!", win: `Coins: ${coinCount} / ${coinTotal}`, over: `Coins: ${coinCount} / ${coinTotal}` }[state];
        const hint = state === "title" ? "Press Enter to start" : "Press Enter to play again";
        ctx.font = "bold 72px monospace";
        ctx.lineWidth = 8;
        ctx.strokeText(title, WIDTH / 2, HEIGHT / 2 - 40);
        ctx.fillStyle = state === "over" ? "#ff6b6b" : "#ffd166";
        ctx.fillText(title, WIDTH / 2, HEIGHT / 2 - 40);
        ctx.font = "bold 24px monospace";
        ctx.fillStyle = "#fff";
        ctx.lineWidth = 5;
        ctx.strokeText(info, WIDTH / 2, HEIGHT / 2 + 20);
        ctx.fillText(info, WIDTH / 2, HEIGHT / 2 + 20);
        if (Math.floor(performance.now() / 500) % 2) {
            ctx.strokeText(hint, WIDTH / 2, HEIGHT / 2 + 70);
            ctx.fillText(hint, WIDTH / 2, HEIGHT / 2 + 70);
        }
    }
    ctx.restore();
}

// ============ Main loop ==============================================
function mainLoop() {
    cam.clear();
    scene.draw(cam);
    cam.flipBuffer();
    requestAnimationFrame(mainLoop);
}
buildLevel();
mainLoop();
