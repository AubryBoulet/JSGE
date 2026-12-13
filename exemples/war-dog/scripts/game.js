// Shared by the levels: the run in progress, damage, explosions.
// It is not the script of an item of project.json (no handler in it): the other scripts import it.
import { Sound } from 'jsge';
import { goTo, play } from './common.js';

export const LIFE = 5;                  // Health points of Jack
const INVINCIBLE = 90;                  // Frames without damage after a hit
const KILL = 99;                        // Damage of an explosion: whatever is close to it dies, Jack included
const EXPLOSION_RADIUS = 95;
const BOSS_DAMAGE = 8;                 // Damage of an explosion to a boss
const GUARD_BROKEN = 50;               // Frames without guard after a knife blow on a shield

let project;
export function setupGame(loaded) {
    project = loaded;
}

// ============ The run =====================================
// Kept when Jack dies: he starts again from the last checkpoint. newRun() starts the level from its beginning.
export const run = {
    checkpoint: null,   // { name, x, y: position of Jack, kills when he reached it }
    kills: 0,
    total: 0,
    deaths: 0,
    time: 0,            // Seconds
    jack: null,
    arena: null,        // {left, right} of the fight at the end of the level
    pit: 400,           // Position y of Jack when a fall costs him a health point
    next: 'level1',     // Level of the next briefing
};
export function newRun() {
    Object.assign(run, { checkpoint: null, kills: 0, total: 0, deaths: 0, time: 0 });
}

/** A new object made from a template, added to the current scene with the zOrder of its template */
export function spawn(template, position, options = {}, assigns = {}) {
    const object = project.fromTemplate(template, { position, ...options }, [assigns]);
    project.currentScene.add(object, project.template(template).zOrder ?? 0);
    return object;
}
export const centerOf = ({ hitBox }) => ({ x: (hitBox.left + hitBox.right) / 2, y: (hitBox.top + hitBox.bottom) / 2 });

// ============ Damage =====================================
/** direction: where the hit comes from goes to, -1 to the left, 1 to the right */
export function hurtJack(jack, damage, direction = 0) {
    if (jack.dying || jack.safe || (jack.invincible > 0 && damage < KILL)) return;
    jack.life = Math.max(0, jack.life - damage);
    play('jack_hurt');
    project.camera('main').shake({ intensity: 4, duration: 0.15 });
    if (jack.life > 0) {
        jack.invincible = INVINCIBLE;
        return;
    }
    if (jack.fromAbove) jack.dying = 1;     // Seen from above: its script does the rest (commando.js)
    else collapse(jack, direction);
    run.deaths++;
    goTo(project.currentScene.name, { delay: 1.2 });
}
/** at: where it is hit (the blood comes from there), its center by default */
export function hurtEnemy(enemy, damage, direction = 0, { knife = false, at = centerOf(enemy) } = {}) {
    if (enemy.dying) return;
    if (enemy.guard && !enemy.broken && damage < KILL && direction === -enemy.direction) { // On the shield
        if (!knife) {
            const { left, right, top } = enemy.hitBox;
            spawn('spark', { x: (direction < 0 ? right : left) - 16, y: top + 2 });
            return play('shield_hit');
        }
        enemy.broken = GUARD_BROKEN;
        enemy.attack = enemy.aim = 0;
        enemy.currentAnimation = 'aim';
        play('guard_broken');
    }
    enemy.life -= enemy.boss ? Math.min(damage, BOSS_DAMAGE) : damage;
    enemy.alert = true;     // Shot from behind: it turns back
    enemy.hit = 6;
    if (enemy.blood && damage < KILL) bleed(enemy.blood, at, direction);
    if (enemy.life > 0) return play('enemy_hit');
    play('enemy_down');
    run.kills++;
    if (!enemy.boss && !enemy.vehicle) return collapse(enemy, direction);
    enemy.dying = 1;        // Its script does the rest
    enemy.group = 'dying';  // The bullets no longer touch it, the level waits for its end
}

/** One burst of blood, thrown the way the bullet goes. emitter: name of its template, made for a hit to the right */
function bleed(emitter, at, direction) {
    const { min, max } = project.template(emitter).angleRange;
    const blood = spawn(emitter, { ...at }, direction < 0 ? { angleRange: { min: 180 - max, max: 180 - min } } : {});
    blood.startEmission(() => blood.destroy());
}

const SINK = 15;    // Pixels between the feet of a standing character and its back once it lies down
// ============ Dying: thrown back, then lying on what is under it =====================================
function collapse(entity, direction) {
    const facing = entity.flippedX ? -1 : 1;
    entity.dying = 1;
    entity.side = direction || -facing;
    entity.fallSpeed = -4.5;
    entity.group = null;    // The bullets no longer touch it
    entity.currentAnimation = entity === run.jack ? 'fall' : 'aim';     // One still picture: the attack in progress stops
    entity.opacity = 1;
    // It turns around the center of its hitbox, which stays in place: the ground still stops it
    const center = centerOf(entity);
    entity.origin = { x: center.x - entity.position.x, y: center.y - entity.position.y };
    entity.sink = SINK;
}
/** Called on each frame while the entity is dying (entity.dying: number of frames) */
export function fallDown(entity) {
    entity.dying++;
    if (entity.physic && entity.grounded && entity.dying > 3) entity.physic = false;   // Back on the ground: it stays there
    entity.velocity = { x: entity.physic ? entity.side * 1.6 : 0, y: 0 };
    if (!entity.physic && entity.sink > 0) {
        const step = Math.min(4, entity.sink);
        entity.sink -= step;
        entity.position.y += step;
    }
    entity.rotate(entity.side * Math.min(90, entity.dying * 5), { relative: false });
}

// ============ Explosions =====================================
/** A barrel explodes: everything close to it dies, the other barrels explode in turn */
export function explode(barrel) {
    const scene = project.currentScene;
    const center = centerOf(barrel);
    const bottom = barrel.position.y + barrel.sprite.height;
    spawn('explosion', { x: center.x - 168, y: bottom - 335 });
    spawn('barrelWreck', { x: center.x - 21, y: bottom - 64 });
    barrel.destroy();
    play('explosion');
    project.camera('main').shake({ intensity: 10, duration: 0.5 });
    const near = (object) => {
        if (object.boss) return object.hitBox.left < center.x + 60 && object.hitBox.right > center.x - 60;
        const other = centerOf(object);
        return Math.hypot(other.x - center.x, other.y - center.y) < EXPLOSION_RADIUS;
    };
    const side = (object) => Math.sign(centerOf(object).x - center.x) || 1;
    for (const enemy of scene.getGroup('enemy')) if (near(enemy)) hurtEnemy(enemy, KILL, side(enemy));
    for (const other of scene.getGroup('barrel')) if (other !== barrel && near(other)) lightFuse(other, 9);
    if (run.jack && near(run.jack)) hurtJack(run.jack, KILL, side(run.jack));
}
/** An explosion that hurts nobody by itself (shells, tank). at: middle of its bottom */
export function blast(at, { big = false } = {}) {
    if (big) spawn('explosion', { x: at.x - 168, y: at.y - 335 });
    else spawn('explosionSmall', { x: at.x - 81, y: at.y - 166 });
    play(big ? 'explosion' : 'blast');
    project.camera('main').shake(big ? { intensity: 14, duration: 0.8 } : { intensity: 4, duration: 0.2 });
}
export function lightFuse(barrel, frames) {
    if (!barrel.fuse) barrel.fuse = frames;
}

// ============ Music =====================================
export function levelMusic(name = 'level_music') {
    Sound.playMusic(project.sound(name));
}
