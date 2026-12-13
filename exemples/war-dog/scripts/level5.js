// Script of the scene "level5": the same room as level4 after the fight, see horde.js for the rules. Here: the lamps that fail,
// the steps heard behind the walls. The machine: robot.js.
import { createHorde } from './horde.js';
import { run } from './game.js';
import { play } from './common.js';
import { middle } from './commando.js';
import { drawRobotLife } from './robot.js';

const NIGHT = { on: 'rgba(3, 4, 14, 0.82)', off: 'rgba(1, 1, 6, 0.95)' };
const LAMPS = 5, VATS = 7;
const DARK_EVERY = 820, DARK = 210;     // Frames between two blackouts, about, and how long they last
const STEPS = [200, 120, 75];           // Frames between two steps of the machine, wave after wave: it comes closer

const horde = createHorde({
    title: 'MISSION 5 - NO SIGNAL',
    music: 'level5_music',
    night: NIGHT.on,
    next: 'level6',
    waves: [
        { count: 34, most: 22, every: 60, kinds: { zombieDoctor: 2, zombieWoman: 1, zombieWorker: 1 }, warning: '...' },
        { count: 70, most: 36, every: 38, kinds: { zombieDoctor: 2, zombieWoman: 3, zombieWorker: 2 }, brutes: 2, warning: 'THEY ARE EVERYWHERE!' },
        { count: Infinity, most: 7, every: 420, kinds: { zombieDoctor: 3, zombieWoman: 1 }, boss: 'robot', warning: 'WHAT IS THAT THING?!', music: 'boss_music' },
    ],
});
export const { init } = horde;

let frames, darkness, untilDark, step;

export function enter(scene) {
    frames = darkness = 0;
    untilDark = 420;
    step = 260;
    horde.enter(scene);
    const { postProcess } = scene.camera;
    scene.camera.postProcess = (camera) => {
        postProcess(camera);
        drawRobotLife(camera);
    };
}
export function leave(scene) {
    horde.leave(scene);
}

export function update(scene) {
    horde.update(scene);
    frames++;
    lamps(scene);
    steps(scene);
}

// ============ The lamps =====================================
function lamps(scene) {
    if (darkness > 0) {
        if (--darkness === 0) play('buzz');
    } else if (--untilDark <= 0) {
        darkness = DARK;
        untilDark = DARK_EVERY * (0.7 + Math.random() * 0.6);
        play('power_off');
    }
    // They come back one after the other, hesitating
    for (let i = 1; i <= LAMPS; i++) scene.get(`lamp${i}`).visible = !darkness && isLit(i, untilDark < 60);
    for (let i = 1; i <= VATS; i++) scene.get(`vatLight${i}`).radius = 80 + Math.sin(frames / 30 + i * 2) * 14 - (darkness ? 25 : 0);
    const color = darkness ? NIGHT.off : NIGHT.on;
    if (scene.camera.light.color !== color) scene.camera.light = { color, zOrder: 8 };
    // His own lamp blinks when the power goes off
    if (darkness > DARK - 24 && darkness % 8 < 4) scene.get('torch').visible = false;
    // The red lights of the laboratory turn while the machine is there
    // The red eye of the machine shows where it looks
    const eye = scene.get('eye');
    eye.visible = !!run.boss && !run.boss.dying;
    if (eye.visible) {
        eye.position = middle(run.boss);
        eye.direction = run.boss.angle;
    }
    if (run.boss) for (let i = 1; i <= 6; i++) scene.get(`alarm${i}`).visible = (Math.floor(frames / 14) + i) % 3 === 0;
}
/** Is the lamp lit? Each one fails in its own way. failing: the power is about to go off */
function isLit(i, failing) {
    const slow = Math.sin(frames / (37 + i * 11) + i * 3), fast = Math.sin(frames * (0.9 + i * 0.13));
    return slow > (failing ? 0.55 : -0.35) || fast > 0.2;
}

// ============ Something walks behind the walls =====================================
function steps(scene) {
    if (run.boss || run.wave < 0 || run.wave >= STEPS.length || run.jack.safe || --step > 0) return;
    step = STEPS[run.wave];
    play('thud');
    scene.camera.shake({ intensity: 2 + run.wave * 2, duration: 0.3 });
}
