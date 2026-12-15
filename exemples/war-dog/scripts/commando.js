// Script of the object "jack" of the level seen from above (level4): he walks in all directions and turns to where he aims.
// Three ways to aim: the mouse (its left button shoots), the right stick of a gamepad (pushed: it shoots), or the keys only:
// he looks where he walks, and the shoot key keeps this direction, to walk backwards while shooting.
// State (assigns): life, invincible, aim (degrees), cooldown, triple and rapid (shots left of the bonuses, see bonus.js), fromAbove (see hurtJack).
import { Input } from 'jsge';
import { run, spawn, hurtJack } from './game.js';
import { play, touchShown } from './common.js';
import { useBonuses } from './bonus.js';

const SPEED = 2.3;
const TURN = 0.4;               // Part of the angle left covered on each frame
const RATE = { normal: 6, rapid: 3 };   // Frames between two shots
const SPREAD = 4;               // Degrees, the shots are not perfectly straight
const TRIPLE = [-11, 0, 11];
const GUN = { x: 40, y: 6.5 };  // End of the gun, from the middle of Jack
const BULLET_SPEED = 9;
const WALL = 2;                 // Elevation of what stops the bullets
const DEGREES = 180 / Math.PI;

let keysOnly = true;            // false: the mouse aims. It takes over as soon as it moves
let lastMouse = null;

/** Where he is: the point he turns around */
export const middle = (jack) => ({ x: jack.position.x + jack.origin.x, y: jack.position.y + jack.origin.y });
export const aimsWithMouse = () => !keysOnly;

export function update(jack) {
    if (jack.dying) return fall(jack);
    if (jack.invincible > 0) jack.invincible--;
    jack.opacity = jack.invincible > 0 && Math.floor(jack.invincible / 5) % 2 ? 0.35 : 1;
    if (jack.cooldown > 0) jack.cooldown--;

    const walk = jack.safe ? { x: 0, y: 0 } : { x: Input.axis('left', 'right'), y: Input.axis('up', 'down') };
    const length = Math.hypot(walk.x, walk.y);
    const speed = SPEED / Math.max(1, length);      // Not faster diagonally
    jack.velocity = { x: walk.x * speed, y: walk.y * speed };

    const shooting = !jack.safe && takeAim(jack, walk, length);
    const turn = ((jack.aim - jack.angle + 540) % 360) - 180;
    jack.rotate(turn * TURN);
    jack.currentAnimation = length > 0.1 ? (shooting ? 'walkShoot' : 'walk') : (shooting ? 'shoot' : 'idle');
    if (shooting && !jack.cooldown) shoot(jack);

    // The doors are for the others
    const { room } = run, { hitBox } = jack;
    if (hitBox.left < room.left) jack.position.x += room.left - hitBox.left;
    else if (hitBox.right > room.right) jack.position.x += room.right - hitBox.right;
    if (hitBox.top < room.top) jack.position.y += room.top - hitBox.top;
    else if (hitBox.bottom > room.bottom) jack.position.y += room.bottom - hitBox.bottom;
}

/** Turns jack.aim. @returns {boolean} Is he shooting? */
function takeAim(jack, walk, length) {
    const stick = Input.stick('right');
    if (Math.hypot(stick.x, stick.y) > 0.3) {
        keysOnly = true;
        jack.aim = Math.atan2(stick.y, stick.x) * DEGREES;
        return true;
    }
    const mouse = run.scene.camera.cameraMousePosition;
    // On a touch screen the fingers on the sticks move the "mouse": it never aims there
    if (!touchShown() && (lastMouse && Math.hypot(mouse.x - lastMouse.x, mouse.y - lastMouse.y) > 2 || Input.wasPressed('MouseLeft'))) keysOnly = false;
    lastMouse = { x: mouse.x, y: mouse.y };
    const key = Input.isDown('shoot');
    if (key && Input.wasPressed('shoot')) keysOnly = true;
    if (keysOnly) {
        if (!key && length > 0.1) jack.aim = Math.atan2(walk.y, walk.x) * DEGREES;
        return key;
    }
    const target = run.scene.camera.worldMousePosition, from = middle(jack);
    jack.aim = Math.atan2(target.y - from.y, target.x - from.x) * DEGREES;
    return key || Input.isDown('MouseLeft');
}

function shoot(jack) {
    jack.cooldown = jack.rapid > 0 ? RATE.rapid : RATE.normal;
    play('smg');
    const from = middle(jack);
    const radians = jack.aim / DEGREES, cos = Math.cos(radians), sin = Math.sin(radians);
    const gun = { x: from.x + GUN.x * cos - GUN.y * sin, y: from.y + GUN.x * sin + GUN.y * cos };
    const cell = run.map.cellAt(gun.x, gun.y);
    if (!cell || run.map.elevationAt(cell.column, cell.row) >= WALL) return void spawn('spark', { x: gun.x - 16, y: gun.y - 16 }); // The gun touches a wall
    for (const side of jack.triple > 0 ? TRIPLE : [0]) {
        const angle = jack.aim + side + (Math.random() - 0.5) * SPREAD;
        const bullet = spawn('tracer', { x: gun.x - 11, y: gun.y - 4 }, {
            velocity: { x: Math.cos(angle / DEGREES) * BULLET_SPEED, y: Math.sin(angle / DEGREES) * BULLET_SPEED },
        });
        bullet.rotate(angle);
    }
    useBonuses(jack);
}

function fall(jack) {
    if (jack.dying++ > 1) return;
    jack.velocity = { x: 0, y: 0 };
    jack.visible = false;
    const at = middle(jack);
    spawn('corpse', { x: at.x - 40, y: at.y - 28 }, { sprite: run.sprite('top_hero_dead') }, { life: 9999 }).rotate(jack.angle);
}

/** A zombie caught him */
export function bitten(jack, damage) {
    hurtJack(jack, damage);
}
