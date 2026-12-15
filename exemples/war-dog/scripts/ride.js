// What the levels on the road share (level6.js, level7.js): the view moves by itself, Jack rides in it (rider.js). Everything
// waiting on the road is in project.json, at the place where the view will find it: obstacles and bonuses (road.js), enemies
// (roadEnemy.js). It is not the script of an item of project.json (no handler in it).
// The road is seen from the side with some depth: "feet" is the position y where something touches it, two things meet only
// when their feet are close (see sameLane).
import { Input, Time } from 'jsge';
import { reachLevel, play, controlName, keyName, isKey, touchShown } from './common.js';
import { run, levelMusic, setupGame, LIFE } from './game.js';
import { finishLevel } from './level.js';
import { pauseGame } from './pause.js';
import { drawBonusBars } from './bonus.js';

export const WIDTH = 640;
export const ROAD = { top: 184, bottom: 344 };      // Limits of the feet
const WARNING = 62;             // Frames between the mark on the edge and the obstacle
const HELP = 420;
const END = 150;                // Frames between the end of the road and the results

let project;

/** The zOrder of what stands on the road: the closer, the later it is drawn */
export const depth = (feet) => 3 + feet / 400;
/** Where something is in the view, from its left side */
export const inView = (x) => x - run.scroll;

/** @returns {object} The handlers of the scene of a level: {init, enter, leave, update}
 * @param {object} level
 * @param {string} level.title - Shown at the start
 * @param {string} level.music - Name of the sound
 * @param {number} level.length - Pixels of road before the end
 * @param {Array} level.speed - Pixels per frame at the start and at the end
 * @param {Array} level.checkpoints - Distances
 * @param {boolean} level.help - Show the controls at the start
 * @param {boolean} level.endless - The road goes on until run.won is true (a boss)
 * @param {Function} level.draw - Draws over the picture: draw(ctx)
 * @param {string} level.next - The level after this one (null: none yet)
 */
export function createRide({ title, music, length, speed, checkpoints, help: helped = false, endless = false, draw = null, next = null }) {
    let banner, helpTime, ending;

    function init(loaded) {
        project = loaded;
        setupGame(project);
    }

    function enter(scene) {
        const jack = scene.get('jack');
        const start = run.checkpoint?.distance ?? 0;
        Object.assign(run, { scene, jack, length, checkpoints, scroll: start, speed: speed[0], warnings: [], boss: null, draw, sprite: (name) => project.sprite(name), say: (text, time) => say(scene, text, time) });
        run.total = scene.getGroup('enemy').length;
        run.kills = run.checkpoint?.kills ?? 0;
        ending = 0;
        if (start) { // Jack died: what he left behind does not come back, and the road in front of him is clear
            for (const group of ['enemy', 'obstacle', 'barrel', 'bonus']) for (const object of scene.getGroup(group)) if (object.position.x < start + WIDTH) object.destroy();
            jack.invincible = 150;
        }
        helpTime = start || !helped ? 0 : HELP;
        scene.get('help').value = help();
        if (!helpTime) scene.remove(scene.get('help'));
        scene.camera.follow(null);
        scene.camera.scrollX(start, 'absolute');
        scene.camera.scrollY(0, 'absolute');
        scene.camera.postProcess = drawOver;
        say(scene, start ? '' : title, 150);
        levelMusic(music);
        play('bike');
        reachLevel(scene.name);
    }

    function leave(scene) {
        scene.camera.postProcess = null;
        scene.camera.scrollX(0, 'absolute');
    }

    function help() {
        if (touchShown()) return 'STICK: RIDE\nHOLD THE BUTTON TO SHOOT\nSTAY AWAY FROM THE WRECKS';
        if (Input.gamepads.length) return `LEFT STICK: RIDE\n${controlName('shoot', true)}: HOLD TO SHOOT\nSTAY AWAY FROM THE WRECKS`;
        const keys = ['up', 'left', 'down', 'right'].map((action) => keyName(Input.keysOf(action).filter(isKey).at(-1) ?? '-')).join(' ');
        return `RIDE: ${keys} OR ARROWS\n${controlName('shoot')} OR CLICK: HOLD TO SHOOT\nSTAY AWAY FROM THE WRECKS`;
    }
    function say(scene, text, time = 90) {
        scene.get('banner').value = text;
        banner = time;
    }

    function update(scene) {
        if (Input.wasPressed('pause')) return pauseGame();
        const { jack } = run;
        if (!jack.safe) run.time += Time.delta;
        for (let i = 1; i <= LIFE; i++) scene.get(`life${i}`).tile = i <= jack.life ? 0 : 1;
        if (banner > 0 && --banner === 0) scene.get('banner').value = '';
        if (helpTime > 0 && --helpTime === 0) scene.remove(scene.get('help'));

        // Faster and faster; without Jack the view slows down
        if (jack.dying) run.speed *= 0.97;
        else run.speed = speed[0] + (speed[1] - speed[0]) * Math.min(1, run.scroll / length);
        run.scroll += run.speed;
        scene.camera.scrollX(run.scroll, 'absolute');
        warn(scene);
        if (jack.dying) return;

        const reached = checkpoints.findLast((distance) => run.scroll >= distance);
        if (reached && reached > (run.checkpoint?.distance ?? 0)) {
            run.checkpoint = { distance: reached, kills: run.kills };
            say(scene, 'CHECKPOINT', 80);
            play('checkpoint');
        }
        if (endless ? !run.won : run.scroll < length) return;
        jack.safe = true;       // It is over: no more damage, he rides away
        if (++ending === END) finishLevel(scene, next);
    }

    return { init, enter, leave, update };
}

/** What is about to enter the view: run.warnings, {x, y} of the marks */
function warn(scene) {
    run.warnings = [];
    const right = run.scroll + WIDTH;
    for (const group of ['obstacle', 'barrel']) {
        for (const { position, feet } of scene.getGroup(group)) {
            if (position.x > right && position.x < right + WARNING * run.speed) run.warnings.push({ x: WIDTH - 20, y: position.y + feet - 14 });
        }
    }
    for (const enemy of scene.getGroup('enemy')) if (enemy.warning > 0) run.warnings.push({ x: 20, y: enemy.position.y + enemy.feet - 14 });
}

// ============ Over the picture (postProcess of the camera) =====================================
function drawOver(camera) {
    if (Time.paused) return;
    const ctx = camera.cameraCtx;
    ctx.save();
    if (Math.floor(run.scroll / 40) % 2) for (const { x, y } of run.warnings) drawMark(ctx, x, y);
    run.draw?.(ctx);
    drawBonusBars(ctx);
    if (run.boss?.duel) return ctx.restore();
    // The road done and the checkpoints
    const left = 470, width = 156, y = 20;
    ctx.fillStyle = '#140d10cc';
    ctx.fillRect(left - 4, y - 6, width + 8, 12);
    ctx.fillStyle = '#5d4a46';
    ctx.fillRect(left, y - 1, width, 3);
    ctx.fillStyle = '#ff9d52';
    ctx.fillRect(left, y - 1, Math.round(width * Math.min(1, run.scroll / run.length)), 3);
    for (const distance of run.checkpoints) {
        ctx.fillStyle = run.scroll >= distance ? '#ff9d52' : '#b7a49a';
        ctx.fillRect(left + Math.round(width * distance / run.length) - 1, y - 4, 3, 8);
    }
    ctx.restore();
}
function drawMark(ctx, x, y) {
    ctx.beginPath();
    ctx.moveTo(x, y - 14); ctx.lineTo(x + 15, y + 11); ctx.lineTo(x - 15, y + 11);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5; ctx.strokeStyle = '#140d10'; ctx.stroke();
    ctx.fillStyle = '#ffd23e'; ctx.fill();
    ctx.fillStyle = '#140d10';
    ctx.fillRect(x - 1.5, y - 6, 3, 9);
    ctx.fillRect(x - 1.5, y + 5, 3, 3);
}
