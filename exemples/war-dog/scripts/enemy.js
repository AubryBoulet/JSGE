// Script of the templates "enemyPistol" and "enemySmg": they patrol, stop to aim when they see Jack, then shoot.
// State of each one (assigns, see the templates): life, patrol (distance walked on each side of its place), direction,
// hunter (it comes to Jack instead of patrolling, and stops at this distance to shoot).
import { run, spawn, centerOf, fallDown } from './game.js';
import { play } from './common.js';

const WALK_SPEED = 0.9, RUN_SPEED = 1.8;
const SIGHT = 300, SIGHT_HEIGHT = 170;  // Jack is seen closer than this
const AIM_FRAMES = 32;                  // Time to aim: it shows that a shot is coming
const BULLET_SPEED = 4.5;               // Slower than the bullets of Jack (see jack.js)
const MAX_SLOPE = 0.6;                  // Shots up and down: 0.6 pixel for one pixel forward at most
// Frames of the attack when a bullet leaves, place of the gun in the picture, rest after the attack.
// rise: slope of the shots straight ahead, a gun held low shoots a little up (over a crouched Jack)
const WEAPONS = {
    enemyPistol: { length: 40, shots: [15], gun: { x: 106, y: 40 }, rest: 70 },
    enemySmg: { length: 30, shots: [6, 13, 20], gun: { x: 106, y: 52 }, rest: 95, rise: 0.04 },
};

export function update(enemy) {
    if (enemy.dying) return die(enemy);
    enemy.home ??= enemy.position.x;
    blink(enemy);
    if (enemy.rest > 0) enemy.rest--;

    if (enemy.attack > 0) return shoot(enemy);
    const jack = run.jack;
    const from = centerOf(enemy), to = centerOf(jack);
    const distance = Math.abs(to.x - from.x);
    const toJack = Math.sign(to.x - from.x) || 1;
    const ahead = toJack === enemy.direction || enemy.alert || enemy.hunter || distance < 90;
    const seen = !jack.dying && ahead && distance < SIGHT && Math.abs(to.y - from.y) < SIGHT_HEIGHT;

    if (enemy.aim > 0) {
        stand(enemy, toJack);
        if (--enemy.aim === 0) {
            enemy.attack = WEAPONS[enemy.template].length;
            enemy.currentAnimation = 'attack';
            enemy.restartAnimation();
        }
    } else if (enemy.hunter && distance > enemy.hunter) {
        walk(enemy, toJack, RUN_SPEED);
    } else if (seen) {
        stand(enemy, toJack);
        if (!enemy.rest) enemy.aim = AIM_FRAMES;
    } else {
        patrol(enemy);
    }
}

// ============ Shared with shield.js =====================================
export function die(enemy) {
    fallDown(enemy);
    if (enemy.dying > 40) enemy.opacity = Math.floor(enemy.dying / 4) % 2 ? 0.3 : 1;
    if (enemy.dying > 75) enemy.destroy();
}
/** A moment after a hit */
export function blink(enemy) {
    if (enemy.hit > 0) enemy.hit--;
    enemy.opacity = enemy.hit > 0 ? 0.5 : 1;
}
export function stand(enemy, direction) {
    enemy.velocity = { x: 0, y: 0 };
    enemy.direction = direction;
    enemy.flippedX = direction < 0;     // The sprites look to the right
    enemy.currentAnimation = 'aim';
}
export function walk(enemy, direction, speed) {
    enemy.velocity = { x: direction * speed, y: 0 };
    enemy.direction = direction;
    enemy.flippedX = direction < 0;
    enemy.currentAnimation = 'walk';
}
export function patrol(enemy) {
    if (!enemy.patrol) return stand(enemy, enemy.direction);
    const away = enemy.position.x - enemy.home;
    let { direction } = enemy;
    if (Math.abs(away) > enemy.patrol) direction = -Math.sign(away);
    else if ((direction < 0 && enemy.blocked.left) || (direction > 0 && enemy.blocked.right)) direction = -direction;
    walk(enemy, direction, WALK_SPEED);
}

// ============ Shots =====================================
function shoot(enemy) {
    const weapon = WEAPONS[enemy.template];
    enemy.velocity = { x: 0, y: 0 };
    const frame = weapon.length - enemy.attack;
    if (weapon.shots.includes(frame)) {
        const direction = enemy.flippedX ? -1 : 1;
        const gun = { x: enemy.position.x + (direction > 0 ? weapon.gun.x : 128 - weapon.gun.x), y: enemy.position.y + weapon.gun.y };
        const to = centerOf(run.jack);
        // Straight ahead at the same height (Jack can jump over it), else toward him
        const high = Math.abs(to.y - centerOf(enemy).y) > 45;
        const slope = high ? Math.min(MAX_SLOPE, Math.max(-MAX_SLOPE, (to.y - gun.y) / Math.max(1, Math.abs(to.x - gun.x)))) : -(weapon.rise ?? 0);
        const speed = BULLET_SPEED / Math.hypot(1, slope);
        spawn('enemyBullet', { x: gun.x - 10, y: gun.y - 10 }, { velocity: { x: direction * speed, y: slope * speed } });
        play('enemy_shot');
    }
    if (--enemy.attack === 0) {
        enemy.rest = weapon.rest;
        enemy.currentAnimation = 'aim';
    }
}
