// Script of the template "enemyTank": the boss of level 3. He stays on the right of the arena and repeats his attacks:
// shells in the air (a target on the ground shows where they fall), machine gun, charge (the high platforms are safe).
// The less life he has, the faster he is; soldiers come to help him.
// The first charge always brakes before the left side; then each one is, at random, the same or goes to the end: nothing tells which.
// State (assigns): life, boss (limits the damage of the explosions, see hurtEnemy), armor (full life), phase, step, frames.
// Set here: charged (a first charge was done), stop (where this charge brakes), ran (Jack was run over by this charge),
// short (the last charge drawn was a half one)
import { run, spawn, centerOf, hurtJack, blast } from './game.js';
import { play } from './common.js';
import { blink } from './enemy.js';
import { fireShell } from './shell.js';

const WIDTH = 212;                      // The picture looks to the right, the tank to the left (flippedX)
const GUN = { x: 6, y: 27 };            // End of the cannon, of the machine gun
const MACHINE_GUN = { x: 64, y: 8 };
const BULLET_SPEED = 4;
const CHARGE = { warn: 55, speed: 4.2, back: 1.6, half: 190, full: 12 };   // half, full: distance to the left side where he brakes
const FULL_CHARGE = 0.65;               // Chance of a full charge, after the first one
const PUSH = 16;
const HELP = [[0.66, 'enemyPistol'], [0.33, 'enemyShield']];     // Part of his life left: who comes
const STEPS = ['shells', 'gun', 'charge'];

export function update(tank) {
    if (tank.dying) return explodeSlowly(tank);
    const { jack } = run;
    tank.home ??= run.arena.right - WIDTH - 12;
    blink(tank);
    tank.frames++;
    const left = tank.life / tank.armor;
    if (tank.helped < HELP.length && left <= HELP[tank.helped][0]) callHelp(tank);
    if (left < 0.5 && tank.frames % 24 === 0) spawn('smoke', { x: tank.position.x + 120 + Math.random() * 20, y: tank.position.y - 6 });
    touch(tank, jack);

    if (tank.step === 'enter') { // He comes from the right
        drive(tank, -1.5);
        if (tank.position.x <= tank.home) next(tank);
    } else if (tank.step === 'shells') shells(tank, jack, left);
    else if (tank.step === 'gun') machineGun(tank, jack);
    else if (tank.step === 'charge') charge(tank);
    else { // rest
        drive(tank, 0);
        if (tank.frames > (left < 0.5 ? 35 : 60)) next(tank);
    }
}

function next(tank) {
    tank.step = STEPS[tank.phase++ % STEPS.length];
    tank.frames = 0;
    drive(tank, 0);
}
function rest(tank) {
    tank.step = 'rest';
    tank.frames = 0;
}
function drive(tank, speed) {
    tank.velocity = { x: speed, y: 0 };
    tank.currentAnimation = speed ? 'move' : 'still';   // The tracks turn only when he moves
}

function shells(tank, jack, left) {
    const count = left < 0.5 ? 4 : 3, wait = left < 0.5 ? 38 : 50;
    drive(tank, 0);
    const shot = (tank.frames - 20) / wait;
    if (Number.isInteger(shot) && shot >= 0 && shot < count) {
        const from = { x: tank.position.x + GUN.x, y: tank.position.y + GUN.y };
        fireShell(from, centerOf(jack).x, 62);
        spawn('flash', { x: from.x - 22, y: from.y - 18 });
        play('cannon');
    }
    if (shot > count + 0.6) rest(tank);
}

function machineGun(tank, jack) {
    if (tank.frames < 25) return;       // The gun turns to Jack
    const shot = (tank.frames - 25) / 7;
    if (shot >= 12) return rest(tank);
    if (!Number.isInteger(shot)) return;
    const from = { x: tank.position.x + MACHINE_GUN.x, y: tank.position.y + MACHINE_GUN.y };
    const to = centerOf(jack);
    tank.target ??= to.x;
    if (shot === 0) tank.target = to.x;
    // The burst sweeps the ground toward Jack then beyond him: jump over it, or go up
    const x = Math.min(from.x - 60, tank.target + 130 - shot * 22), y = jack.hitBox.bottom - 12;
    const length = Math.hypot(x - from.x, y - from.y) || 1;
    spawn('enemyBullet', { x: from.x - 10, y: from.y - 10 }, { velocity: { x: (x - from.x) / length * BULLET_SPEED, y: (y - from.y) / length * BULLET_SPEED } });
    play('enemy_shot');
}

/** Where this charge brakes: the first one half way, then two out of three go to the end, and never two short ones in a row */
function chooseStop(tank) {
    if (!tank.charged) return CHARGE.half;
    const full = tank.short || Math.random() < FULL_CHARGE;
    tank.short = !full;
    return full ? CHARGE.full : CHARGE.half;
}
function charge(tank) {
    if (tank.frames < CHARGE.warn) { // The engine roars, he shakes
        if (tank.frames === 1) play('engine');
        drive(tank, tank.frames % 4 < 2 ? 1 : -1);
        return;
    }
    if (!tank.back) {
        tank.stop ??= chooseStop(tank);
        drive(tank, -CHARGE.speed);
        if (tank.position.x < run.arena.left + tank.stop) tank.back = true;
        return;
    }
    drive(tank, CHARGE.back);
    if (tank.position.x >= tank.home) {
        tank.position.x = tank.home;
        tank.back = tank.ran = false;
        tank.stop = null;
        tank.charged = true;
        rest(tank);
    }
}

/** Jack against the tank: hurt and pushed away. A full charge runs over him once: against the left side, he could not get out */
function touch(tank, jack) {
    const a = tank.hitBox, b = jack.hitBox;
    if (jack.dying || a.left > b.right || a.right < b.left || a.top > b.bottom - 6 || a.bottom < b.top) return;
    if (tank.ran) return;
    if (tank.stop === CHARGE.full) tank.ran = true;
    hurtJack(jack, 1, -1);
    if (!jack.dying) jack.push = -PUSH;
}

function callHelp(tank) {
    const [, template] = HELP[tank.helped++];
    run.total++;
    spawn(template, { x: run.arena.left - 110, y: tank.position.y + tank.feet - 101 }, {}, { hunter: 170, direction: 1 });
}

function explodeSlowly(tank) {
    tank.dying++;
    drive(tank, 0);
    if (tank.dying < 100 && tank.dying % 14 === 2) blast({ x: tank.hitBox.left + Math.random() * 150, y: tank.hitBox.top + Math.random() * 70 });
    if (tank.dying < 100) return;
    const { left, right } = tank.hitBox;
    const floor = tank.position.y + tank.feet;
    blast({ x: (left + right) / 2, y: floor }, { big: true });
    const wreck = spawn('tankWreck', { x: (left + right) / 2, y: floor });
    wreck.position = { x: (left + right) / 2 - wreck.sprite.width / 2, y: floor + 3 - wreck.sprite.height };
    tank.destroy();
}
