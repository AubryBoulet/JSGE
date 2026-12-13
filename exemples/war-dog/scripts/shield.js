// Script of the template "enemyShield": he walks to Jack behind his shield, shoots beside it, and knocks back whoever comes close.
// The bullets that hit the shield are lost (see hurtEnemy in game.js). He turns back slowly: jump over him and shoot his back.
// The knife breaks his guard for a moment. State (assigns): life, patrol (he does not go farther from his place), direction,
// hunter (no limit), guard (false: the shield protects nothing), broken (frames left without guard)
import { run, spawn, centerOf, hurtJack } from './game.js';
import { play } from './common.js';
import { die, blink, stand, walk, patrol } from './enemy.js';

const SPEED = 0.75;
const SIGHT = 340, SIGHT_HEIGHT = 130;
const CONTACT = 42;                     // Distance kept by the shield
const BASH = { wait: 32, reach: 58, push: 12, rest: 70 };   // wait: frames with Jack against the shield before the blow
const TURN_FRAMES = 38;                 // To turn back: the time to shoot him
const AIM_FRAMES = 30;
const ATTACK = { length: 32, shots: [8, 24], rest: 130 };
const GUN = { x: 94, y: 53 };
const BULLET_SPEED = 4.5, RISE = 0.05;  // Shoots a little up: over a crouched Jack

export function update(enemy) {
    if (enemy.dying) return die(enemy);
    enemy.home ??= enemy.position.x;
    blink(enemy);
    if (enemy.rest > 0) enemy.rest--;
    if (enemy.broken > 0) { // Off balance
        enemy.broken--;
        enemy.velocity = { x: enemy.broken > 30 ? -enemy.direction * 1.5 : 0, y: 0 };
        enemy.rotate(enemy.broken > 6 ? -enemy.direction * 14 : 0, { relative: false });
        return;
    }
    if (enemy.attack > 0) return shoot(enemy);

    const { jack } = run;
    const from = centerOf(enemy), to = centerOf(jack);
    const distance = Math.abs(to.x - from.x);
    const toJack = Math.sign(to.x - from.x) || 1;
    const seen = !jack.dying && distance < SIGHT && Math.abs(to.y - from.y) < SIGHT_HEIGHT;
    if (!seen && !enemy.hunter) {
        enemy.turn = enemy.aim = enemy.contact = 0;
        return patrol(enemy);
    }
    if (toJack !== enemy.direction) { // Jack is behind him
        enemy.aim = enemy.contact = 0;
        stand(enemy, enemy.direction);
        if (++enemy.turn > TURN_FRAMES) stand(enemy, toJack);
        return;
    }
    enemy.turn = 0;
    const level = Math.abs(jack.hitBox.bottom - enemy.hitBox.bottom) < 40;
    if (level && distance < BASH.reach) {
        stand(enemy, toJack);
        enemy.aim = 0;
        if (++enemy.contact > BASH.wait && enemy.rest < ATTACK.rest - 30) bash(enemy, jack);
        return;
    }
    enemy.contact = 0;
    if (enemy.aim > 0) {
        stand(enemy, toJack);
        if (--enemy.aim === 0) {
            enemy.attack = ATTACK.length;
            enemy.currentAnimation = 'attack';
            enemy.restartAnimation();
        }
    } else if (level && !enemy.rest && distance < 270) {
        enemy.aim = AIM_FRAMES;
    } else if (distance > CONTACT && (enemy.hunter || (enemy.position.x + toJack * 10 - enemy.home) * toJack < enemy.patrol)) {
        walk(enemy, toJack, SPEED);
    } else {
        stand(enemy, toJack);
    }
}

function shoot(enemy) {
    enemy.velocity = { x: 0, y: 0 };
    if (ATTACK.shots.includes(ATTACK.length - enemy.attack)) {
        const x = enemy.position.x + (enemy.direction > 0 ? GUN.x : 128 - GUN.x);
        spawn('enemyBullet', { x: x - 10, y: enemy.position.y + GUN.y - 10 }, { velocity: { x: enemy.direction * BULLET_SPEED, y: -RISE * BULLET_SPEED } });
        play('enemy_shot');
    }
    if (--enemy.attack === 0) {
        enemy.rest = ATTACK.rest;
        enemy.currentAnimation = 'aim';
    }
}
function bash(enemy, jack) {
    enemy.contact = 0;
    enemy.rest = BASH.rest;
    play('bash');
    jack.push = BASH.push * enemy.direction;
    hurtJack(jack, 1, enemy.direction);
}
