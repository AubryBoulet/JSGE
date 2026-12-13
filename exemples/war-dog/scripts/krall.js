// Script of the last boss, template "krall": the vehicle of the general. Two parts (see level7.js):
// - the chase: he is behind Jack, out of reach. He charges on two lanes, shown in red before, and crushes what is on them;
// - the duel: he passes, turns round and drives backwards in front of Jack. The less life he has, the more he shoots.
// State (assigns): life, boss (see hurtEnemy), feet, wide, deep (see road.js), step, frames. Set here: x (in the view), duel,
// armor (full life), phase (0 to 2, each one is a checkpoint), helped (the first aid kit came), turn (number of the attack), lane (feet of this charge)
// Also the script of the bullets of the duel, templates "hellCyan", "hellGold" and "hellBig".
import { run, spawn, centerOf, hurtJack, hurtEnemy, blast } from './game.js';
import { play } from './common.js';
import { WIDTH, depth } from './ride.js';
import { feetOf } from './rider.js';
import { touches, dropBomb } from './road.js';

const LANES = [222, 262, 306];          // His feet when he is on two lanes
const LURK = -262;                      // His place in the view during the chase: only the end of the cannon is seen
const CHARGE = { wait: 80, warn: 58, speed: 11, stop: 14, back: 4.2 };
const DUEL = { x: 345, y: 285, out: WIDTH + 30 };
const RAM = { warn: 60, speed: 7.5, left: -6, back: 4 };
const ATTACK = { length: 430, rest: 55 };
const GIFT = 620;                       // Frames between two bonuses on the road
const GIFTS = ['rideRapid', 'rideTriple', 'rideLife'];
const FIRST_AID = 5 / 6;                // Part of his life left when a first aid kit comes: the middle of the first phase
const MUZZLE = { x: 8, y: 66 };         // End of the cannon, top of the exhausts
const EXHAUSTS = [{ x: 238, y: 25 }, { x: 264, y: 25 }, { x: 286, y: 25 }];
const LEFT = Math.PI, TURN = Math.PI * 2;

export function update(krall) {
    krall.frames++;
    if (krall.hit > 0) krall.hit--;
    krall.opacity = krall.hit > 3 ? 0.88 : 1;
    if (krall.dying) return explodeSlowly(krall);
    STEPS[krall.step](krall);
    place(krall);
    if (touches(krall, krall.deep - 6)) hurtJack(run.jack, krall.step === 'charge' || krall.step === 'ram' ? 2 : 1);
    if (krall.duel && krall.phase === 2 && krall.frames % 9 === 0) spawn('smoke', { x: krall.position.x + 200 + Math.random() * 40, y: krall.position.y + 10 });
}
function place(krall) {
    const shake = krall.frames % 4 < 2 ? 0.5 : -0.5;    // The engine
    krall.position = { x: run.scroll + krall.x, y: krall.road - krall.feet + shake };
    run.scene.zOrder(krall, depth(krall.road));
}
function go(krall, step) {
    krall.step = step;
    krall.frames = 0;
}
/** Towards a place, at most this number of pixels */
const toward = (from, to, most) => from + Math.max(-most, Math.min(most, to - from));

const STEPS = {
    // ============ The chase =====================================
    lurk(krall) {
        krall.x = toward(krall.x, LURK, 3);
        krall.road = toward(krall.road, Math.min(LANES[2], Math.max(LANES[0], feetOf(run.jack))), 1.2);
        if (run.jack.dying || krall.frames < CHARGE.wait) return;
        if (run.passing) return go(krall, 'pass');
        aim(krall);
        go(krall, 'warn');
    },
    warn(krall) { // Where he will go
        krall.road = toward(krall.road, krall.lane, 4);
        if (krall.frames < CHARGE.warn) return;
        play('roar');
        go(krall, 'charge');
    },
    charge(krall) {
        krall.x += CHARGE.speed;
        crush(krall);
        if (krall.x < WIDTH - 332) return;
        run.scene.camera.shake({ intensity: 5, duration: 0.3 });
        go(krall, 'stop');
    },
    stop(krall) {
        if (krall.frames > CHARGE.stop) go(krall, 'back');
    },
    back(krall) {
        krall.x -= CHARGE.back;
        if (krall.x > LURK) return;
        go(krall, 'lurk');
        // The longer the chase, the less he waits
        krall.frames = Math.round(CHARGE.wait * 0.9 * Math.min(1, run.scroll / run.length));
    },
    pass(krall) { // He goes in front of Jack
        if (krall.frames === 1) {
            aim(krall);
            play('roar');
        }
        if (krall.frames < CHARGE.warn) return void (krall.road = toward(krall.road, krall.lane, 4));
        krall.x += 7;
        crush(krall);
        if (krall.x > DUEL.out) startDuel(krall);
    },

    // ============ The duel =====================================
    enter(krall) {
        krall.x += (DUEL.x - krall.x) * 0.04;
        krall.road = toward(krall.road, DUEL.y, 1);
        if (krall.frames < 110) return;
        krall.group = 'enemy';  // The bullets touch him from now on
        go(krall, 'attack');
    },
    attack(krall) {
        gifts(krall);
        krall.x = toward(krall.x, DUEL.x, 2);
        krall.road = toward(krall.road, DUEL.y + Math.sin(krall.clock++ / 70) * 24, 0.8);
        const phase = 2 - Math.floor(Math.max(0, krall.life - 1) / krall.armor * 3);
        if (phase > krall.phase) return breakDown(krall, phase);
        if (!krall.helped && krall.life <= krall.armor * FIRST_AID) {
            krall.helped = true;
            give('rideLife');
        }
        if (run.jack.dying) return;
        const attacks = ATTACKS[krall.phase];
        if (krall.frames <= ATTACK.length) attacks[krall.turn % attacks.length](krall, krall.frames - 1);
        if (krall.frames < ATTACK.length + ATTACK.rest) return;
        krall.turn++;
        if (krall.turn % attacks.length) return go(krall, 'attack');
        aim(krall);
        go(krall, 'aim');
    },
    aim(krall) {
        krall.road = toward(krall.road, krall.lane, 3);
        if (krall.frames < RAM.warn) return;
        play('roar');
        go(krall, 'ram');
    },
    ram(krall) { // Backwards on Jack
        krall.x -= RAM.speed;
        if (krall.x < RAM.left) go(krall, 'return');
    },
    return(krall) {
        krall.x += RAM.back;
        if (krall.x >= DUEL.x) go(krall, 'attack');
    },
    hurt(krall) { // A part of his armor is gone: some quiet
        krall.x = toward(krall.x, DUEL.x + 30, 2);
        if (krall.frames < 70 && krall.frames % 11 === 1) somewhere(krall);
        if (krall.frames > 120) go(krall, 'attack');
    },
};

/** The two lanes of the next charge: Jack is on one of them */
function aim(krall) {
    const feet = feetOf(run.jack);
    const around = LANES.filter((lane) => Math.abs(lane - feet) < krall.deep);
    krall.lane = around[Math.floor(Math.random() * around.length)] ?? LANES[1];
    play('engine');
}
/** The lanes in danger, drawn by level7.js: {feet, deep} or null */
export function danger(krall) {
    const warned = krall.step === 'warn' || krall.step === 'aim' || (krall.step === 'pass' && krall.frames < CHARGE.warn);
    return warned ? { feet: krall.lane, deep: krall.deep } : null;
}

/** Everything under his wheels: obstacles, his own men */
function crush(krall) {
    const under = (other) => Math.abs(feetOf(other) - krall.road) < krall.deep && other.position.x < krall.position.x + 290 && other.position.x + other.wide.right > krall.position.x;
    for (const group of ['obstacle', 'barrel']) {
        for (const object of run.scene.getGroup(group)) {
            if (object.position.x > run.scroll + WIDTH || object.sprite.height < 40 || !under(object)) continue;   // Not the holes
            blast({ x: object.position.x + object.sprite.width / 2, y: feetOf(object) + 4 });
            object.destroy();
        }
    }
    for (const enemy of run.scene.getGroup('enemy')) if (enemy.started && enemy.kind !== 'drone' && enemy.kind !== 'helicopter' && under(enemy)) hurtEnemy(enemy, 99);
}

/** phase: the one Jack had reached, when he starts again from a checkpoint of the duel */
export function startDuel(krall, phase = 0) {
    const armor = krall.life;
    Object.assign(krall, { duel: true, x: DUEL.out, road: DUEL.y, armor, life: armor * (3 - phase) / 3, phase, helped: phase > 0, turn: 0, clock: 0, gift: 260, gifts: 0, spin: 0, gap: 200 });
    krall.sprite = run.sprite('krall_duel');
    krall.currentAnimation = 'ride';
    krall.wide = { left: 44, right: 300 };
    go(krall, 'enter');
}

function gifts(krall) {
    if (--krall.gift > 0) return;
    krall.gift = GIFT;
    give(GIFTS[krall.gifts++ % GIFTS.length]);
}
function give(template) {
    spawn(template, { x: run.scroll + WIDTH + 5, y: [196, 240, 284, 328][Math.floor(Math.random() * 4)] - 30 });
}
function breakDown(krall, phase) {
    krall.phase = phase;
    run.checkpoint = { ...run.checkpoint, phase, kills: run.kills };
    run.say('CHECKPOINT', 80);
    krall.turn = 0;
    clearBullets();
    play('explosion');
    run.scene.camera.shake({ intensity: 10, duration: 0.5 });
    give('rideLife');
    go(krall, 'hurt');
}
function somewhere(krall) {
    blast({ x: krall.position.x + 70 + Math.random() * 190, y: krall.position.y + 60 + Math.random() * 110 });
}
export function clearBullets() {
    for (const bullet of run.scene.getGroup('hell')) bullet.destroy();
}

function explodeSlowly(krall) {
    if (krall.dying++ === 1) {
        clearBullets();
        krall.frames = 0;
    }
    krall.x += 0.25;
    krall.road = toward(krall.road, 262, 0.4);
    place(krall);
    krall.rotate(Math.sin(krall.dying / 2) * 1.5, { relative: false });
    if (krall.dying % (krall.dying < 120 ? 13 : 6) === 2) somewhere(krall);
    if (krall.dying < 210) return;
    for (const x of [60, 150, 240]) blast({ x: krall.position.x + x, y: krall.road + 8 }, { big: true });
    run.won = true;     // Read by ride.js
    krall.destroy();
}

// ============ The bullets of the duel =====================================
function fire(from, angle, speed, kind = 'hellCyan') {
    const half = kind === 'hellBig' ? 16 : 10;
    return spawn(kind, { x: from.x - half, y: from.y - half }, { velocity: { x: Math.cos(angle) * speed + run.speed, y: Math.sin(angle) * speed } });
}
const muzzle = (krall) => ({ x: krall.position.x + MUZZLE.x, y: krall.position.y + MUZZLE.y });
function toJack(from) {
    const to = centerOf(run.jack);
    return Math.atan2(to.y - from.y, to.x - from.x);
}
function ring(from, count, speed, start = 0, kind) {
    for (let i = 0; i < count; i++) fire(from, start + i * TURN / count, typeof speed === 'function' ? speed(i) : speed, kind);
}
function fan(from, count, step, angle, speed, kind) {
    for (let i = 0; i < count; i++) fire(from, angle + (i - (count - 1) / 2) * step, speed, kind);
}
export function fly(bullet) {
    const x = bullet.position.x - run.scroll, { y } = bullet.position;
    if (bullet.turn > 0 && --bullet.turn === 0) bullet.velocity = { x: run.speed - bullet.then, y: 0 };
    if (x < -32 || x > WIDTH || y < -32 || y > 360) bullet.destroy();
}
export function hit(bullet, jack) {
    if (jack.dying) return;
    hurtJack(jack, 1);
    bullet.destroy();
}

// ============ His attacks: called on each frame, f: frame of the attack =====================================
// What makes them playable: between two bullets there is always more than the size of Jack, or the time to go around
function fans(krall, f) {
    if (f % 38) return;
    const from = muzzle(krall), odd = f / 38 % 2;
    fan(from, odd ? 8 : 9, 0.23, LEFT, 2.3);
    if (f / 38 % 3 === 2) fan(from, 3, 0.07, toJack(from), 3.2, 'hellGold');
    play('enemy_shot');
}
/** Walls with one opening, never far from the one before. The bullets leave the cannon, then take their place */
function walls(krall, f) {
    if (f % 66 || f > 380) return;
    const from = muzzle(krall), frames = 26, speed = 2.7;
    krall.gap = Math.min(272, Math.max(128, krall.gap + (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 36)));
    for (let y = 74; y < 345; y += 15) {
        if (Math.abs(y - krall.gap) < 37) continue;
        const bullet = fire(from, LEFT, 0);
        bullet.velocity = { x: run.speed - 1.4, y: (y - from.y) / frames };
        bullet.assign([{ turn: frames, then: speed }], { overwrite: true });
    }
    play('cannon');
}
function spiral(krall, f) {
    if (f % 6) return;
    krall.spin += 0.19;
    ring(muzzle(krall), 3, 2, krall.spin);
    if (f % 90 === 60) fan(muzzle(krall), 2, 0.1, toJack(muzzle(krall)), 3, 'hellGold');
    if (f % 12 === 0) play('enemy_shot');
}
/** One speed for all the rings: a faster one would close the openings of the one before when it passes it */
function rings(krall, f) {
    if (f % 30) return;
    const odd = f / 30 % 2;
    ring(muzzle(krall), 26, 2.2, odd ? TURN / 52 : 0, odd ? 'hellGold' : 'hellCyan');
    play('cannon');
}
function cross(krall, f) {
    if (f % 9) return;
    krall.spin += 0.21;
    ring(muzzle(krall), 3, 2.1, krall.spin);
    ring(muzzle(krall), 3, 2.1, -krall.spin, 'hellGold');
    if (f % 18 === 0) play('enemy_shot');
}
/** Rockets from the exhausts, and large bullets */
function rockets(krall, f) {
    const { jack } = run;
    if (f % 34 === 0) {
        const exhaust = EXHAUSTS[f / 34 % 3];
        dropBomb({ x: krall.position.x + exhaust.x, y: krall.position.y + exhaust.y }, jack.x + 60 + (Math.random() - 0.5) * 60, feetOf(jack));
        play('missile');
    }
    if (f % 56 === 20) {
        fan(muzzle(krall), 5, 0.3, LEFT + (Math.random() - 0.5) * 0.3, 2, 'hellBig');
        play('cannon');
    }
}
function flower(krall, f) {
    if (f % 44) return;
    const start = f / 44 * 0.15;
    ring(muzzle(krall), 30, (i) => 1.5 + 0.9 * Math.abs(Math.sin(i * Math.PI / 6)), start, f / 44 % 2 ? 'hellGold' : 'hellCyan');
    play('cannon');
}
/** Beams all around, turning slowly from one side to the other: Jack stays between two of them */
function beams(krall, f) {
    const angle = LEFT + Math.PI / 14 + Math.sin(f / 80) * 0.24;
    if (f % 4 === 0) ring(muzzle(krall), 14, 2.6, angle);
    if (f % 80 === 70) fan(muzzle(krall), 1, 0, toJack(muzzle(krall)), 2.4, 'hellBig');
    if (f % 12 === 0) play('enemy_shot');
}
function everything(krall, f) {
    if (f % 12 === 0) {
        krall.spin += 0.23;
        ring(muzzle(krall), 4, 1.9, krall.spin);
        play('enemy_shot');
    }
    if (f % 70 === 50) fan(muzzle(krall), 5, 0.2, toJack(muzzle(krall)), 2.8, 'hellGold');
    if (f % 110 === 90) {
        const { jack } = run;
        dropBomb({ x: krall.position.x + EXHAUSTS[1].x, y: krall.position.y + EXHAUSTS[1].y }, jack.x + 60, feetOf(jack));
        play('missile');
    }
}
/** The last one: denser beams, and golden bullets at the same speed in the middle of the openings */
function storm(krall, f) {
    const angle = LEFT + Math.sin(f / 80) * 0.24;
    if (f % 3 === 0) ring(muzzle(krall), 12, 2.5, angle + TURN / 24);
    if (f % 64 === 40) ring(muzzle(krall), 12, 2.5, angle, 'hellGold');
    if (f % 12 === 0) play('enemy_shot');
}
const ATTACKS = [[fans, walls, spiral], [rings, rockets, cross, walls], [beams, flower, everything, storm]];

// ============ Over the picture (see level7.js) =====================================
export function drawDanger(ctx, krall) {
    const lanes = danger(krall);
    if (!lanes || Math.floor(krall.frames / 6) % 2) return;
    const top = Math.max(172, lanes.feet - lanes.deep), bottom = Math.min(350, lanes.feet + lanes.deep);
    ctx.fillStyle = 'rgba(255, 40, 30, 0.32)';
    ctx.fillRect(0, top, WIDTH, bottom - top);
    ctx.fillStyle = 'rgba(255, 214, 90, 0.75)';
    const way = krall.duel ? -1 : 1, middle = (top + bottom) / 2;
    for (let x = 60; x < WIDTH; x += 130) {
        ctx.beginPath();
        ctx.moveTo(x - 12 * way, middle - 18); ctx.lineTo(x + 4 * way, middle - 18); ctx.lineTo(x + 20 * way, middle);
        ctx.lineTo(x + 4 * way, middle + 18); ctx.lineTo(x - 12 * way, middle + 18); ctx.lineTo(x + 4 * way, middle);
        ctx.fill();
    }
}
export function drawLife(ctx, krall) {
    if (!krall.duel) return;
    const x = 190, y = 338, width = 300, height = 10;
    ctx.fillStyle = '#140d10';
    ctx.fillRect(x - 3, y - 3, width + 6, height + 6);
    ctx.fillStyle = '#4a2320';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = krall.hit > 3 ? '#ffe9c9' : '#d8452e';
    ctx.fillRect(x, y, Math.round(width * Math.max(0, krall.life) / krall.armor), height);
    ctx.fillStyle = '#140d10';
    for (const part of [1, 2]) ctx.fillRect(x + width * part / 3 - 1, y, 2, height);
}
