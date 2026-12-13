// Script of the templates "zombieDoctor", "zombieWoman", "zombieWorker" and "zombieBrute": they walk to Jack and bite him.
// They follow a flow field of the tile map: the way around the walls is computed once for all of them (run.fields, see level4.js).
// State (assigns): life, speed, damage, reach (distance of the bite), size, look (name of its picture), big (the brute); hit, rest (frames left);
// push: {x, y}, away from the others, not to be all at the same place (see spread).
import { run, spawn, centerOf } from './game.js';
import { bitten } from './commando.js';
import { drop } from './bonus.js';
import { play } from './common.js';

const REST = 45;            // Frames without moving after a bite
const TURN = 0.15;
const KNOCK = 2.2;          // Pushed by a bullet
const DEGREES = 180 / Math.PI;
const CORPSES = 45;         // The oldest ones disappear

export function update(zombie) {
    const { jack } = run;
    if (!zombie.followedPath) zombie.followField(run.fields[zombie.big ? 'big' : 'small'], { speed: walkSpeed });
    if (zombie.hit > 0) zombie.hit--;
    zombie.opacity = zombie.hit > 0 ? 0.6 : 1;
    const me = centerOf(zombie), to = centerOf(jack);
    zombie.distance = Math.hypot(to.x - me.x, to.y - me.y);
    if (zombie.rest > 0) zombie.rest--;
    else if (zombie.distance < zombie.reach && !jack.dying && !jack.safe) {
        bitten(jack, zombie.damage);
        zombie.rest = REST;
    }
    const { push } = zombie;
    shift(zombie, push.x, 0);
    shift(zombie, 0, push.y);
    push.x *= 0.7;
    push.y *= 0.7;
    const look = (walkSpeed(zombie) && zombie.pathDirection) || { x: to.x - me.x, y: to.y - me.y };
    const turn = ((Math.atan2(look.y, look.x) * DEGREES - zombie.angle + 540) % 360) - 180;
    zombie.rotate(turn * TURN);
}
/** Pixels per frame on the way to Jack (0: bites, or close enough) */
const walkSpeed = (zombie) => (zombie.rest > 0 || zombie.distance < zombie.reach * 0.7 ? 0 : zombie.speed);

/** Pushed aside, but not into a wall */
function shift(zombie, x, y) {
    if (Math.abs(x) + Math.abs(y) < 0.05) return;
    const { left, right, top, bottom } = zombie.hitBox;
    for (const [px, py] of [[left, top], [right, top], [left, bottom], [right, bottom]]) {
        const cell = run.map.cellAt(px + x, py + y);
        if (!cell || run.map.elevationAt(cell.column, cell.row) >= zombie.blockedAt) return;
    }
    zombie.position.x += x;
    zombie.position.y += y;
}

/** Once per frame: the ones that are too close to each other move apart */
export function spread(zombies) {
    for (let i = 0; i < zombies.length; i++) {
        const a = zombies[i], from = centerOf(a);
        for (let j = i + 1; j < zombies.length; j++) {
            const b = zombies[j], to = centerOf(b);
            const room = (a.size + b.size) / 2;
            const dx = to.x - from.x, dy = to.y - from.y;
            if (Math.abs(dx) >= room || Math.abs(dy) >= room) continue;
            const distance = Math.hypot(dx, dy) || 1;
            if (distance >= room) continue;
            const force = (room - distance) / room * 0.5, total = a.size + b.size;  // The heaviest one moves less
            const x = dx / distance * force * 2, y = dy / distance * force * 2;
            a.push.x -= x * b.size / total; a.push.y -= y * b.size / total;
            b.push.x += x * a.size / total; b.push.y += y * a.size / total;
        }
    }
}

/** silent: no sound, no bonus */
export function hurtZombie(zombie, bullet, { silent = false } = {}) {
    if (zombie.dead) return;
    const { x, y } = bullet.velocity, speed = Math.hypot(x, y) || 1;
    const at = centerOf(zombie);
    spawn('blood', { x: at.x - 6, y: at.y - 14 }).rotate(Math.atan2(y, x) * DEGREES);
    zombie.hit = 4;
    if (!zombie.big) zombie.push = { x: x / speed * KNOCK, y: y / speed * KNOCK };
    zombie.life -= bullet.damage;
    if (zombie.life > 0) return;
    zombie.dead = true;
    run.kills++;
    if (!silent) play(zombie.big ? 'brute' : 'enemy_down');
    // Lying on its back, its head away from Jack
    const size = zombie.big ? { x: 72, y: 50 } : { x: 40, y: 28 };
    const corpse = spawn('corpse', { x: at.x - size.x, y: at.y - size.y }, { sprite: run.sprite(`${zombie.look}_dead`), origin: size });
    corpse.rotate(Math.atan2(y, x) * DEGREES + 180 + (Math.random() - 0.5) * 50);
    const corpses = run.scene.getGroup('corpse');
    for (const old of corpses.slice(0, Math.max(0, corpses.length - CORPSES))) if (old.life > 60) old.life = 60;
    if (!silent) drop(at, zombie);
    zombie.destroy();
}

/** Template "corpse": fades at the end of its life (frames) */
export function lie(corpse) {
    if (--corpse.life < 60) corpse.opacity = Math.max(0, corpse.life / 60);
    if (corpse.life <= 0) corpse.destroy();
}
