// Scripts of the templates "robot" (the boss of level5), "missile" and "targetTop". The robot walks to Jack and crushes what is
// in its way (see breakAt), stops to shoot: long bursts of its two machine guns, or missiles (a red target shows where each one
// falls). Under half of its life it is faster and shoots more.
// State (assigns): life, armor (full life), step (walk, aim, guns, pods), frames (in this step), phase, boss, size and push (see zombie.js)
import { Time } from 'jsge';
import { run, spawn, centerOf, hurtJack } from './game.js';
import { play } from './common.js';
import { middle } from './commando.js';
import { hurtZombie } from './zombie.js';

const SPEED = 1, FAST = 1.45;
const WALK = 110;               // Frames walked between two attacks
const NEAR = 150, SIGHT = 590;  // It does not walk on Jack when it sees him at NEAR; its missiles go as far as SIGHT
const AIM = 45;                 // Frames of warning: the barrels turn
const BURST = { shots: 26, every: 4, shotsAngry: 40, everyAngry: 3 };
const TURN = { walk: 3, aim: 4, guns: 0.95, gunsAngry: 1.25 };     // Degrees per frame: Jack can run around it during a burst
const GUNS = [{ x: 64, y: -46 }, { x: 64, y: 46 }];     // Ends of the guns, from its middle
const PODS = [{ x: -8, y: -22 }, { x: -8, y: 22 }];
const BULLET_SPEED = 4.6, SPREAD = 9;
const MISSILES = { count: 5, countAngry: 8, every: 9, frames: 80 };
const BLAST = 56;               // Radius of the explosion of a missile
const WALL = 3;                 // Elevation of what it does not break
const DEGREES = 180 / Math.PI;
// Tiles of the objects it can break: first tile, size in tiles, what is left (see the tileset tiles4, 16 tiles per row)
const BREAKABLE = [
    { tile: 64, w: 2, h: 2, debris: 'debris_wood' }, { tile: 66, w: 2, h: 2, debris: 'debris_metal' },
    { tile: 74, w: 3, h: 2, debris: 'debris_wood' }, { tile: 77, w: 2, h: 3, debris: 'debris_bed' },
];
const COLUMNS = 16;

const turnTo = (robot, angle, most) => {
    const turn = ((angle - robot.angle + 540) % 360) - 180;
    robot.rotate(Math.max(-most, Math.min(most, turn)));
    return Math.abs(turn);
};
const at = (robot, { x, y }) => {
    const center = middle(robot), angle = robot.angle / DEGREES;
    return { x: center.x + x * Math.cos(angle) - y * Math.sin(angle), y: center.y + x * Math.sin(angle) + y * Math.cos(angle) };
};
const isAngry = (robot) => robot.life < robot.armor / 2;

export function update(robot) {
    if (robot.dying) return explodeSlowly(robot);
    const { jack } = run;
    if (!robot.followedPath) robot.followField(run.fields.robot, { speed: walkSpeed });
    robot.frames++;
    if (robot.hit > 0) robot.hit--;
    robot.opacity = robot.hit > 0 ? 0.75 : 1;
    const from = middle(robot), to = middle(jack);
    robot.distance = Math.hypot(to.x - from.x, to.y - from.y);
    robot.sees = isClear(from, to);
    const toJack = Math.atan2(to.y - from.y, to.x - from.x) * DEGREES;
    const angry = isAngry(robot);
    if (angry && robot.frames % 10 === 0) spawn('smoke', { x: from.x - 13 + (Math.random() - 0.5) * 40, y: from.y - 13 + (Math.random() - 0.5) * 40 });
    if (robot.distance < robot.size / 2 + 16 && !jack.dying) hurtJack(jack, 1);

    if (robot.step === 'walk') walk(robot, toJack, angry);
    else if (robot.step === 'aim') {
        turnTo(robot, toJack, TURN.aim);
        if (robot.frames > AIM) change(robot, 'guns', 'shoot');
    } else if (robot.step === 'guns') guns(robot, toJack, angry);
    else pods(robot, toJack, angry);
    crush(robot);
}

/** In the picture, with a margin: it never shoots bursts from a place the player does not see */
function isShown(robot) {
    const { camera } = run.scene, { x, y } = camera.worldToScreen(middle(robot));
    return x > 20 && y > 20 && x < camera.dimensions.width - 20 && y < camera.dimensions.height - 20;
}
const walkSpeed = (robot) => (robot.step !== 'walk' || (robot.sees && robot.distance < NEAR) ? 0 : isAngry(robot) ? FAST : SPEED);

function change(robot, step, animation) {
    robot.step = step;
    robot.frames = 0;
    robot.currentAnimation = animation;
}

function walk(robot, toJack, angry) {
    const speed = walkSpeed(robot), way = speed ? robot.pathDirection : null;
    turnTo(robot, way && !robot.sees ? Math.atan2(way.y, way.x) * DEGREES : toJack, TURN.walk);
    robot.currentAnimation = speed ? 'walk' : 'still';
    if (speed && robot.frames % (angry ? 22 : 28) === 0) {
        play('step');
        run.scene.camera.shake({ intensity: 2, duration: 0.12 });
    }
    if (run.jack.dying || robot.frames < (angry ? WALK * 0.6 : WALK)) return;
    // The missiles go over the walls, the guns need to see him
    const guns = robot.sees && isShown(robot) && robot.phase++ % 2 === 0;
    if (guns) {
        change(robot, 'aim', 'spin');
        play('spin');
    } else if (robot.distance < SIGHT) change(robot, 'pods', 'still');
}

function guns(robot, toJack, angry) {
    turnTo(robot, toJack, angry ? TURN.gunsAngry : TURN.guns);
    const every = angry ? BURST.everyAngry : BURST.every, shot = robot.frames / every;
    if (shot > (angry ? BURST.shotsAngry : BURST.shots)) return change(robot, 'walk', 'still');
    if (!Number.isInteger(shot)) return;
    const gun = at(robot, GUNS[shot % 2]);
    const angle = (robot.angle + (Math.random() - 0.5) * SPREAD) / DEGREES;
    if (elevationAt(gun) < 2) spawn('enemyBullet', { x: gun.x - 10, y: gun.y - 10 }, { velocity: { x: Math.cos(angle) * BULLET_SPEED, y: Math.sin(angle) * BULLET_SPEED } });
    if (shot % 2) play('enemy_shot');
}

function pods(robot, toJack, angry) {
    turnTo(robot, toJack, TURN.walk);
    const shot = (robot.frames - 25) / MISSILES.every;
    if (shot > (angry ? MISSILES.countAngry : MISSILES.count) + 4) return change(robot, 'walk', 'still');
    if (shot < 0 || !Number.isInteger(shot) || shot >= (angry ? MISSILES.countAngry : MISSILES.count)) return;
    // The first one where he is, the next ones where he goes, then around
    const { jack } = run, to = middle(jack);
    const ahead = shot % 3 === 0 ? 0 : 45, around = shot % 3 === 2 ? 150 : 30;
    const aim = {
        x: Math.min(Math.max(to.x + jack.velocity.x * ahead + (Math.random() - 0.5) * around, run.room.left + 20), run.room.right - 20),
        y: Math.min(Math.max(to.y + jack.velocity.y * ahead + (Math.random() - 0.5) * around, run.room.top + 20), run.room.bottom - 20),
    };
    const from = at(robot, PODS[shot % 2]);
    spawn('missile', { x: from.x - 17, y: from.y - 8 }, {}, { from, aim, life: MISSILES.frames, frames: MISSILES.frames });
    spawn('targetTop', { x: aim.x - 40, y: aim.y - 40 }, {}, { life: MISSILES.frames });
    play('missile');
}

// ============ Missiles =====================================
/** It goes up then down: bigger when it is high */
export function fly(missile) {
    const { from, aim } = missile, t = 1 - --missile.life / missile.frames;
    const high = Math.sin(Math.PI * t);
    const x = from.x + (aim.x - from.x) * t, y = from.y + (aim.y - from.y) * t - high * 70;
    missile.rotate(Math.atan2(y - (missile.last?.y ?? y), x - (missile.last?.x ?? x - 1)) * DEGREES, { relative: false });
    missile.last = { x, y };
    missile.scale = 1 + high * 0.9;
    missile.position = { x: x - 17 * missile.scale, y: y - 8 * missile.scale };
    if (missile.life > 0) return;
    missile.destroy();
    burst(aim);
    const { jack } = run, to = middle(jack);
    if (Math.hypot(to.x - aim.x, to.y - aim.y) < BLAST) hurtJack(jack, 1);
    for (const zombie of run.scene.getGroup('enemy')) {
        const me = centerOf(zombie), dx = me.x - aim.x, dy = me.y - aim.y;
        if (!zombie.boss && Math.hypot(dx, dy) < BLAST) hurtZombie(zombie, { velocity: { x: dx, y: dy }, damage: 20 });
    }
    for (let dx = -24; dx <= 24; dx += 24) for (let dy = -24; dy <= 24; dy += 24) breakAt(aim.x + dx, aim.y + dy);
}
export function target(mark) {
    if (--mark.life <= 0) return mark.destroy();
    mark.opacity = Math.floor(mark.life / (mark.life < 30 ? 3 : 6)) % 2 ? 0.45 : 1;
}

/** An explosion seen from above, it hurts nobody by itself */
export function burst({ x, y }, { scorch = true } = {}) {
    if (scorch) spawn('corpse', { x: x - 32, y: y - 32 }, { sprite: run.sprite('scorch'), group: 'decor', origin: { x: 32, y: 32 } }, { life: 1200 }).rotate(Math.random() * 360);
    spawn('explosionTop', { x: x - 70, y: y - 70 }).rotate(Math.random() * 360);
    play('blast');
    run.scene.camera.shake({ intensity: 5, duration: 0.25 });
}

// ============ The room falls apart =====================================
function elevationAt({ x, y }) {
    const cell = run.map.cellAt(x, y);
    return cell ? run.map.elevationAt(cell.column, cell.row) : WALL;
}
/** Is there nothing to stop a bullet between two points? */
function isClear(from, to) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 12);
    for (let i = 1; i < steps; i++) if (elevationAt({ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }) >= 2) return false;
    return true;
}
function crush(robot) {
    const { left, right, top, bottom } = robot.hitBox;
    for (let x = left - 4; x <= right + 4; x += 19) for (let y = top - 4; y <= bottom + 4; y += 19) breakAt(x, y);
}
/** The crate, the bed... at this point of the room is destroyed: its tiles are removed */
export function breakAt(x, y) {
    const { map } = run, cell = map.cellAt(x, y);
    const tile = cell ? map.getTile(cell.column, cell.row) : -1;
    if (tile < 0) return;
    for (const { tile: first, w, h, debris } of BREAKABLE) {
        const column = tile % COLUMNS - first % COLUMNS, row = Math.floor(tile / COLUMNS) - Math.floor(first / COLUMNS);
        if (column < 0 || row < 0 || column >= w || row >= h) continue;
        const left = cell.column - column, top = cell.row - row;
        for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) map.setTile(left + c, top + r, -1);
        const corner = map.cellRect(left, top);
        const center = { x: corner.x + w * corner.width / 2, y: corner.y + h * corner.height / 2 };
        spawn('corpse', { x: center.x - 32, y: center.y - 32 }, { sprite: run.sprite(debris), group: 'decor', origin: { x: 32, y: 32 } }, { life: 3600 }).rotate(Math.random() * 360);
        play('crush');
        return;
    }
}

// ============ Its life =====================================
export function hurtRobot(robot, bullet) {
    if (robot.dying) return;
    spawn('spark', { x: bullet.position.x - 5, y: bullet.position.y - 12 });
    robot.hit = 4;
    robot.life -= bullet.damage;
    if (robot.life > 0) return;
    robot.dying = 1;
    robot.stopPath();
    robot.currentAnimation = 'still';
    run.kills++;
}
function explodeSlowly(robot) {
    const center = middle(robot);
    robot.dying++;
    robot.rotate(Math.sin(robot.dying) * 2);
    if (robot.dying % 13 === 2) burst({ x: center.x + (Math.random() - 0.5) * 100, y: center.y + (Math.random() - 0.5) * 100 }, { scorch: false });
    if (robot.dying < 130) return;
    for (const [x, y] of [[0, 0], [-40, -30], [44, 20], [-20, 46], [26, -48]]) burst({ x: center.x + x, y: center.y + y }, { scorch: !x });
    play('explosion');
    run.scene.camera.shake({ intensity: 14, duration: 0.9 });
    spawn('corpse', { x: center.x - 70, y: center.y - 70 }, { sprite: run.sprite('robot_wreck'), group: 'decor', origin: { x: 70, y: 70 } }, { life: 99999 }).rotate(robot.angle);
    robot.destroyed = true;     // Read by horde.js
    robot.destroy();
}

/** Its life at the bottom of the screen (postProcess of the camera, see level5.js) */
export function drawRobotLife(camera) {
    const robot = run.boss;
    if (!robot || robot.destroyed || Time.paused) return;
    const ctx = camera.cameraCtx, x = 190, y = 338, width = 300, height = 10;
    ctx.save();
    ctx.fillStyle = '#140d10';
    ctx.fillRect(x - 3, y - 3, width + 6, height + 6);
    ctx.fillStyle = '#4a2320';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = robot.hit > 0 ? '#ffe9c9' : '#d8452e';
    ctx.fillRect(x, y, Math.round(width * Math.max(0, robot.life) / robot.armor), height);
    ctx.restore();
}
