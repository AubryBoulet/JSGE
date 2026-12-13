// Script of the scene "level3": its settings, see level.js for the rules. The rain, the artillery and the silhouettes are here,
// the rest is in project.json. The boss: tank.js.
import { Time } from 'jsge';
import { createLevel } from './level.js';
import { run, centerOf } from './game.js';
import { fireShell } from './shell.js';
import { play } from './common.js';

const GROUND = 313;     // Top of the main ground
// Where the artillery shoots at Jack. The roofs (footbridges) stop the shells
const ARTILLERY = [{ left: 2230, right: 3010 }];
const ARTILLERY_RATE = 95, SHELL_FRAMES = 75;
const STORM = 900;      // Frames between two lightnings, about

const level = createLevel({
    title: 'MISSION 3 - THE LAST GATE',
    music: 'level3_music',
    bossMusic: 'boss_music',
    warning: 'THEY HAVE A TANK!',
    floor: GROUND - 101,
    pit: 262,
    arena: { left: 4352, right: 4992 },
    waves: [[['enemyTank', 1]]],
    next: 'level4',
    help: () => 'RED TARGETS ON THE GROUND:\nSHELLS ARE COMING.\nMOVE, OR STAY UNDER A ROOF',
});
export const { init } = level;

let frames;
export function enter(scene) {
    frames = 0;
    level.enter(scene);
    scene.camera.postProcess = drawBossLife;
}
export function leave(scene) {
    scene.camera.postProcess = null;
    level.leave(scene);
}
export function update(scene) {
    level.update(scene);
    const { jack } = run;
    frames++;
    if (frames % STORM === STORM - 200) {
        scene.camera.flash({ duration: 0.5, color: '#cfd8ff', opacity: 0.45 });
        play('thunder');
    }
    const { x } = centerOf(jack);
    if (jack.dying || frames % ARTILLERY_RATE || !ARTILLERY.some((zone) => x > zone.left && x < zone.right)) return;
    const aim = x + jack.velocity.x * 22; // A little ahead of him when he runs
    fireShell({ x: aim + 160, y: -230 }, aim, SHELL_FRAMES);
    play('whistle');
}

/** Life of the tank, at the bottom of the screen (postProcess of the camera: drawn over everything, but not over a menu) */
function drawBossLife(camera) {
    const tank = run.scene.getGroup('enemy').find((enemy) => enemy.boss);
    if (!tank || Time.paused) return;
    const ctx = camera.cameraCtx;
    const x = 170, y = 338, width = 300, height = 10;
    ctx.save();
    ctx.fillStyle = '#140d10';
    ctx.fillRect(x - 3, y - 3, width + 6, height + 6);
    ctx.fillStyle = '#4a2320';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = tank.hit > 0 ? '#ffe9c9' : '#d8452e';
    ctx.fillRect(x, y, Math.round(width * Math.max(0, tank.life) / tank.armor), height);
    ctx.restore();
}

/** The rain: a picture that loops every 360 pixels, over the whole screen (speed: assign of the object) */
export function rain(layer) {
    layer.fallen = ((layer.fallen ?? 0) + layer.speed) % 360;
    layer.position = { x: -Math.round(layer.fallen * 0.2), y: Math.round(layer.fallen) - 360 };
}
/** Someone behind the windows of the laboratory: walks from a side to the other, slowly */
export function silhouette(person) {
    person.home ??= person.position.x;
    person.way ??= 1;
    if (Math.abs(person.position.x - person.home) > person.range) person.way = -Math.sign(person.position.x - person.home);
    person.flippedX = person.way < 0;
    person.velocity = { x: person.way * 0.35, y: 0 };
}
