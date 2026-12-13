// Script of the enemies of the road: templates "biker", "buggy", "truck", "helicopter" and "drone". They wait at their place of
// the road; once the view is there, they ride in it: x is their place in the view. The obstacles do nothing to them.
// State (assigns): kind, life, feet (from the top of the picture to the road), wide (the wheels), vehicle (see hurtEnemy),
// move ("hold": stays on its lane, "weave": from a lane to the other, "follow": goes where Jack is),
// stay (place in the view), from (1: comes from the right, -1: from behind), time (frames before it leaves), drops (bonus)
import { run, spawn, centerOf, hurtJack, blast } from './game.js';
import { play } from './common.js';
import { ROAD, WIDTH, depth } from './ride.js';
import { feetOf } from './rider.js';
import { touches, dropBomb } from './road.js';

// gun: its end in the picture. every: frames between two attacks. shots: of one attack, gap: frames between them,
// fan: directions of one shot (degrees, 0: to Jack), bombs: every other attack. climb: pixels per frame from a lane to the other
const KINDS = {
    biker: { gun: { x: 6, y: 28 }, every: 110, shots: 3, gap: 9, fan: [0], climb: 1.1 },
    buggy: { gun: { x: 2, y: 23 }, every: 125, shots: 2, gap: 24, fan: [-26, -13, 0, 13, 26], climb: 0.9 },
    truck: { gun: { x: 15, y: 10 }, every: 115, shots: 3, gap: 20, fan: [-36, -24, -12, 0, 12, 24, 36], bombs: 3, climb: 0.5 },
    helicopter: { gun: { x: 2, y: 44 }, every: 95, shots: 4, gap: 8, fan: [0], bombs: 2, climb: 0.8 },
};
const BULLET_SPEED = 3.1;
const WARNING = 60;             // Frames of the mark on the left for the ones coming from behind
const BEHIND = -190;            // Where they wait, in the view
const SKY = { top: 14, bottom: 92 };    // Position y of the helicopters
const DRONE = { speed: 2.7, wave: 20, height: 34 };

export function update(enemy) {
    if (enemy.dying) return fall(enemy);
    if (!enemy.started && !start(enemy)) return;
    enemy.frames++;
    if (enemy.hit > 0) enemy.hit--;
    enemy.opacity = enemy.hit > 3 ? 0.65 : 1;    // A short flash: under a long burst it stays visible
    if (enemy.kind === 'drone') return flyDrone(enemy);
    const kind = KINDS[enemy.kind];
    const flying = enemy.kind === 'helicopter';

    // Along the road: it takes its place, then it leaves by the right
    const leaves = enemy.frames > enemy.time || run.jack.safe;
    if (leaves) enemy.x += Math.min(5, (enemy.frames - enemy.time) / 12 + 1);
    else enemy.x += Math.max(-3, Math.min(3.4, (enemy.stay - enemy.x) * 0.05));
    if (enemy.x > WIDTH + 40 && leaves) return remove(enemy);

    // Across the road
    let y = enemy.home;
    if (enemy.move === 'weave') y += Math.sin(enemy.frames / 48) * 46;
    else if (enemy.move === 'follow') y = flying ? centerOf(run.jack).y - 62 : feetOf(run.jack) - enemy.feet;
    const [top, bottom] = flying ? [SKY.top, SKY.bottom] : [ROAD.top - enemy.feet, ROAD.bottom - enemy.feet];
    y = Math.min(bottom, Math.max(top, y));
    const step = Math.max(-kind.climb, Math.min(kind.climb, y - enemy.position.y));
    enemy.position = { x: run.scroll + enemy.x, y: enemy.position.y + step };
    if (flying) {
        enemy.shadow ??= spawn('roadShadow', { x: 0, y: 0 });
        enemy.shadow.position = { x: enemy.position.x + 10, y: 232 + enemy.position.y / 3 };
        enemy.rotate(Math.sin(enemy.frames / 30) * 3, { relative: false });
    } else {
        run.scene.zOrder(enemy, depth(feetOf(enemy)));
        if (touches(enemy, 16)) hurtJack(run.jack, 1);
    }
    if (!leaves && Math.abs(enemy.stay - enemy.x) < 60 && !run.jack.dying) attack(enemy, kind);
}

/** @returns {boolean} Is it in the view? */
function start(enemy) {
    if (enemy.position.x > run.scroll + WIDTH) return false;
    if (enemy.from < 0) {
        enemy.warning ??= WARNING;
        enemy.position.x = run.scroll + BEHIND;     // It waits out of the view, not at its place on the road
        if (--enemy.warning > 0) return false;
    }
    enemy.started = true;
    enemy.frames = 0;
    enemy.home = enemy.position.y;
    enemy.x = enemy.from < 0 ? BEHIND : WIDTH;
    return true;
}

// ============ Attacks =====================================
function attack(enemy, { gun, every, shots, gap, fan, bombs = 0 }) {
    enemy.clock = (enemy.clock ?? every - 45) + 1;
    if (enemy.clock < every) return;
    const turn = enemy.turn ?? 0, frames = enemy.clock - every;
    const from = { x: enemy.position.x + gun.x, y: enemy.position.y + gun.y };
    const bombing = bombs && turn % 2;
    const count = bombing ? bombs : shots, wait = bombing ? 26 : gap;
    if (frames % wait === 0) {
        if (bombing) {
            const { jack } = run;
            dropBomb(from, jack.x + 60 + (frames / wait) * 34 * (frames / wait % 2 ? 1 : -1), feetOf(jack));
            play('missile');
        } else shootAt(from, frames ? enemy.aim : enemy.aim = aimAt(from), fan);
    }
    if (frames < (count - 1) * wait) return;
    enemy.clock = 0;
    enemy.turn = turn + 1;
}
function aimAt(from) {
    const to = centerOf(run.jack);
    return Math.atan2(to.y - from.y, to.x - from.x);
}
/** Bullets around a direction (radians). The speed of the view is added: they come at the same speed at any moment */
export function shootAt(from, aim, fan = [0], speed = BULLET_SPEED) {
    for (const side of fan) {
        const angle = aim + side * Math.PI / 180;
        spawn('roadBullet', { x: from.x - 10, y: from.y - 10 }, { velocity: { x: Math.cos(angle) * speed + run.speed, y: Math.sin(angle) * speed } });
    }
    play('enemy_shot');
}
export function flyBullet(bullet) {
    const x = bullet.position.x - run.scroll;
    if (--bullet.life <= 0 || x < -20 || x > WIDTH || bullet.position.y > 360 || bullet.position.y < -20) bullet.destroy();
}

// ============ Drones: one behind the other, in waves =====================================
function flyDrone(drone) {
    drone.x -= DRONE.speed;
    if (drone.x < -50) return drone.destroy();
    drone.position = { x: run.scroll + drone.x, y: drone.home + Math.sin(drone.frames / DRONE.wave) * DRONE.height };
    if (drone.shoots && drone.frames === 60) {
        const from = centerOf(drone);
        shootAt(from, aimAt(from));
    }
}
/** A drone against Jack */
export function crash(enemy, jack) {
    if (enemy.kind !== 'drone' || enemy.dying || jack !== run.jack || jack.dying) return;
    hurtJack(jack, 1);
    enemy.dying = 1;
    enemy.group = 'dying';
}

// ============ The end =====================================
function fall(enemy) {
    const at = centerOf(enemy), feet = feetOf(enemy);
    if (enemy.kind === 'helicopter') { // It falls on the road, turning
        if (enemy.dying++ === 1) boom(at);
        enemy.opacity = 1;
        enemy.position = { x: enemy.position.x + run.speed * 0.8, y: enemy.position.y + enemy.dying / 9 };
        enemy.rotate(-1.6);
        if (enemy.dying % 5 === 0) spawn('smoke', { x: at.x - 10, y: at.y - 14 });
        if (at.y < 250) return;
        blast({ x: at.x, y: at.y + 30 }, { big: true });
    } else if (enemy.kind === 'drone') boom(at);
    else blast({ x: at.x, y: feet + 4 }, { big: enemy.kind === 'truck' });
    if (enemy.drops) spawn(enemy.drops, { x: at.x - 16, y: Math.min(ROAD.bottom, Math.max(ROAD.top, feet)) - 32 });
    remove(enemy);
}
function remove(enemy) {
    enemy.shadow?.destroy();
    enemy.destroy();
}
function boom(at) {
    spawn('explosionTop', { x: at.x - 70, y: at.y - 70 });
    play('blast');
}
