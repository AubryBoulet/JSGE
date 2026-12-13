// Script of the object "jack": the player. Its own state is in its assigns: life, attack, landing, invincible (frames left),
// crouch (frames since he is down), push (knocked back by a shield).
// The keys are actions of project.json (Inputs in the editor), the player can change them in the options.
import { Input } from 'jsge';
import { run, spawn, centerOf, hurtEnemy, hurtJack, fallDown } from './game.js';
import { play } from './common.js';

const RUN_SPEED = 2.6;
const JUMP_FORCE = 9.5;
const JUMP_CUT = 3;         // Fall speed kept when the jump key is released early (lower jump)
const ATTACKS = { shoot: 18, knife: 15 };   // Frames of the animations
const CANCEL = 8;           // Last frames of an attack: Jack can already walk
const LANDING = 8;
const CROUCHING = 4;        // Frames to go down
const SHIELD = 40;          // Jack does not walk through a shield: distance to its owner
const GUN = { x: 104, y: 34 };              // End of the gun in the picture
const BULLET_SPEED = 6;
// The blade hits while it is stretched out in the picture: from, to are the frames left. reach: from the middle of Jack to its tip, a little more
const KNIFE = { damage: 3, from: 9, to: 2, reach: 70 };
const CLOSE = 30;           // Shoot key: the knife is used instead of the gun when an enemy is this close
const STEPS = 30;           // Frames walked back after a fall

export function update(jack) {
    if (jack.dying) return fallDown(jack);
    const direction = jack.safe ? 0 : (Input.isDown('right') ? 1 : 0) - (Input.isDown('left') ? 1 : 0);
    if (jack.attack > 0) jack.attack--;
    if (jack.invincible > 0) jack.invincible--;
    if (jack.push) return pushed(jack);
    jack.opacity = jack.invincible > 0 && Math.floor(jack.invincible / 5) % 2 ? 0.35 : 1;

    // Crouched: the bullets shot at his height go over him. He can turn, not walk nor attack
    const crouching = !jack.safe && jack.grounded && Input.isDown('crouch') && !Input.isDown('jump');
    jack.crouch = crouching ? jack.crouch + 1 : 0;
    if (crouching) {
        jack.attack = 0;
        jack.landing = 0;
        jack.velocity = { x: 0, y: 0 };
        if (direction) jack.flippedX = direction < 0;
        jack.currentAnimation = jack.crouch <= CROUCHING ? 'crouchDown' : 'crouch';
        return comeBack(jack);
    }

    if (!jack.safe && jack.attack <= 0) {
        if (Input.wasPressed('knife')) attack(jack, 'knife');
        // Held: one shot after the other. Too close to an enemy: the knife
        else if (Input.isDown('shoot')) attack(jack, useKnife(jack) ? 'knife' : 'shoot');
    }
    if (jack.weapon === 'knife' && jack.attack <= KNIFE.from && jack.attack >= KNIFE.to) stab(jack);

    const attacking = jack.attack > 0 && !(direction && jack.attack <= CANCEL && !Input.isDown('shoot'));
    if (!attacking) jack.attack = 0;
    jack.velocity = { x: attacking && jack.grounded ? 0 : direction * RUN_SPEED, y: 0 };
    if (direction && !attacking) jack.flippedX = direction < 0;
    if (facesShield(jack, direction)) jack.velocity.x = 0;
    jack.position.x = Math.min(Math.max(jack.position.x, jack.limits.left - 45), jack.limits.right - 83);

    if (!jack.safe && Input.wasPressed('jump') && jack.grounded) jack.jump(JUMP_FORCE);
    if (!Input.isDown('jump') && jack.fallSpeed < -JUMP_CUT) jack.fallSpeed = -JUMP_CUT;
    comeBack(jack);

    if (jack.landing > 0) jack.landing--;
    if (attacking) return;
    // Two poses for the jump: going up, going down
    if (!jack.grounded) jack.currentAnimation = jack.fallSpeed < 0 ? 'jump' : 'fall';
    else jack.currentAnimation = direction ? 'walk' : jack.landing > 0 ? 'land' : 'idle';
}

function attack(jack, weapon) {
    jack.weapon = weapon;
    jack.attack = ATTACKS[weapon];
    const direction = (Input.isDown('right') ? 1 : 0) - (Input.isDown('left') ? 1 : 0);
    if (direction) jack.flippedX = direction < 0;
    jack.currentAnimation = weapon;
    jack.restartAnimation();
    play(weapon === 'knife' ? 'knife' : 'shot');
    if (weapon === 'knife') return;
    const side = jack.flippedX ? -1 : 1;
    const x = jack.position.x + (side > 0 ? GUN.x : 128 - GUN.x);
    spawn('jackBullet', { x: x - 10, y: jack.position.y + GUN.y - 10 }, { velocity: { x: side * BULLET_SPEED, y: 0 } });
}

/** The closest enemy in front of Jack whose body (hitbox) is at this distance of the middle of Jack at most */
function target(jack, reach) {
    const side = jack.flippedX ? -1 : 1;
    const from = centerOf(jack).x;
    const ahead = ({ hitBox }) => (side > 0 ? hitBox.left - from : from - hitBox.right);
    const behind = ({ hitBox }) => (side > 0 ? hitBox.right - from : from - hitBox.left) < 10;
    return run.scene.getGroup('enemy')
        .filter((enemy) => !behind(enemy) && ahead(enemy) < reach && enemy.hitBox.bottom > jack.hitBox.top && enemy.hitBox.top < jack.hitBox.bottom)
        .sort((a, b) => ahead(a) - ahead(b))[0];
}
/** The bullets are useless on a shield: the knife as soon as it can reach it */
function useKnife(jack) {
    const enemy = target(jack, KNIFE.reach);
    const shielded = enemy?.guard && !enemy.broken && enemy.direction === (jack.flippedX ? 1 : -1);
    return shielded || !!target(jack, CLOSE);
}
function stab(jack) {
    const enemy = target(jack, KNIFE.reach);
    if (!enemy) return;
    hurtEnemy(enemy, KNIFE.damage, jack.flippedX ? -1 : 1, { knife: true });
    jack.weapon = null;     // One hit for each blow
}

/** Jack walks into the shield of an enemy. He can jump over it */
function facesShield(jack, direction) {
    const from = centerOf(jack);
    return direction !== 0 && run.scene.getGroup('enemy').some((enemy) => {
        const ahead = (centerOf(enemy).x - from.x) * direction;
        return enemy.guard && !enemy.broken && enemy.direction === -direction && ahead > 0 && ahead < SHIELD
            && jack.hitBox.bottom > enemy.hitBox.top + 35 && jack.hitBox.top < enemy.hitBox.bottom;
    });
}
/** Knocked back by a shield. push: frames left, negative to the left */
function pushed(jack) {
    const side = Math.sign(jack.push);
    jack.push -= side;
    jack.attack = 0;
    jack.velocity = { x: side * 5, y: 0 };
    jack.currentAnimation = 'fall';
    jack.position.x = Math.min(Math.max(jack.position.x, jack.limits.left - 45), jack.limits.right - 83);
    comeBack(jack);
}

/** A fall in a pit: one health point, then back where Jack was standing a moment before */
function comeBack(jack) {
    // Not on a moving platform: it would no longer be there
    const moving = run.scene.getGroup('lift').some(({ hitBox }) => Math.abs(hitBox.top - jack.hitBox.bottom) < 4 && hitBox.left < jack.hitBox.right && hitBox.right > jack.hitBox.left);
    if (jack.grounded && !moving) {
        jack.steps.push({ ...jack.position });
        if (jack.steps.length > STEPS) jack.steps.shift();
    }
    if (jack.position.y < run.pit) return;
    jack.invincible = 0;
    hurtJack(jack, 1);
    if (jack.dying) return;
    jack.position = { ...jack.steps[0] };
    jack.fallSpeed = 0;
    jack.attack = 0;
    jack.push = 0;
}

export function land(jack) {
    jack.landing = LANDING;
}
