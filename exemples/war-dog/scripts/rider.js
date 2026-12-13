// Script of the object "jack" of the levels on the road: he rides a motorbike, its machine gun shoots straight ahead. Only Jack
// can be shot (hitbox of his animation): the bullets go through the motorbike, the wheels are what meets the obstacles.
// State (assigns): life, invincible, cooldown, triple and rapid (shots left of the bonuses, see bonus.js), feet (from the top of the picture
// to the road), wide (the wheels), fromAbove (see hurtJack). Set here: x (in the view)
// Also the script of the template "bikeShot", his bullets. State: damage, life (frames)
import { Input } from 'jsge';
import { run, spawn, hurtEnemy, lightFuse, blast } from './game.js';
import { play } from './common.js';
import { useBonuses } from './bonus.js';
import { ROAD, WIDTH, depth } from './ride.js';

const SPEED = { x: 3.8, y: 3.1 };
const LIMITS = { left: 6, right: WIDTH - 180 };
const RATE = { normal: 6, rapid: 3 };   // Frames between two shots
const TRIPLE = [-9, 0, 9];
const SPREAD = 1.5;                     // Degrees
const GUN = { x: 118, y: 26 };          // End of the gun, in the picture
const BULLET_SPEED = 9;
const LEAN = { forward: -4, back: 3 };  // Degrees: the front wheel goes up when he speeds up

export const feetOf = (object) => object.position.y + object.feet;

export function update(jack) {
    if (jack.dying) return crash(jack);
    jack.x ??= jack.position.x;
    if (jack.invincible > 0) jack.invincible--;
    jack.opacity = jack.invincible > 0 && Math.floor(jack.invincible / 5) % 2 ? 0.35 : 1;
    if (jack.cooldown > 0) jack.cooldown--;

    const ride = jack.safe ? { x: 1.4, y: 0 } : { x: Input.axis('left', 'right'), y: Input.axis('up', 'down') };
    const length = Math.max(1, Math.hypot(ride.x, ride.y));     // Not faster diagonally
    jack.x += ride.x / length * SPEED.x;
    if (!jack.safe) jack.x = Math.min(LIMITS.right, Math.max(LIMITS.left, jack.x));
    const feet = Math.min(ROAD.bottom, Math.max(ROAD.top, feetOf(jack) + ride.y / length * SPEED.y));
    jack.position = { x: run.scroll + jack.x, y: feet - jack.feet };
    const lean = ride.x > 0.1 ? LEAN.forward : ride.x < -0.1 ? LEAN.back : 0;
    jack.lean = (jack.lean ?? 0) + (lean - (jack.lean ?? 0)) * 0.2;
    jack.rotate(jack.lean, { relative: false });
    run.scene.zOrder(jack, depth(feet));
    if (!jack.safe && !jack.cooldown && Input.isDown('shoot', 'MouseLeft')) shoot(jack);
}

function shoot(jack) {
    jack.cooldown = jack.rapid > 0 ? RATE.rapid : RATE.normal;
    play('smg');
    const gun = { x: jack.position.x + GUN.x, y: jack.position.y + GUN.y };
    for (const side of jack.triple > 0 ? TRIPLE : [0]) {
        const angle = side + (Math.random() - 0.5) * SPREAD, radians = angle * Math.PI / 180;
        // The bullets leave a gun that moves: the speed of the view is added
        spawn('bikeShot', { x: gun.x - 11, y: gun.y - 4 }, { angle, velocity: { x: Math.cos(radians) * BULLET_SPEED + run.speed, y: Math.sin(radians) * BULLET_SPEED } });
    }
    useBonuses(jack);
}

function crash(jack) {
    if (jack.dying++ > 1) return;
    jack.velocity = { x: 0, y: 0 };
    jack.visible = false;
    blast({ x: jack.position.x + 60, y: feetOf(jack) }, { big: true });
}

// ============ His bullets =====================================
export function fly(bullet) {
    if (--bullet.life <= 0 || bullet.position.x > run.scroll + WIDTH) bullet.destroy();
}
export function hit(bullet, other) {
    if (bullet.used) return; // One target for each bullet
    if (other.position.x > run.scroll + WIDTH - 12) return; // Not in the view yet
    bullet.used = true;
    spawn('spark', { x: bullet.position.x + 6, y: bullet.position.y - 12 });
    if (other.group === 'barrel') lightFuse(other, 2);
    else hurtEnemy(other, bullet.damage);
    bullet.destroy();
}
