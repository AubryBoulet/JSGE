// What the levels seen from above share (level4.js, level5.js): the laboratory of Krall in the hangar, and waves of the people
// he changed. Not the rules of level.js: no checkpoint but the waves. Jack: commando.js, the crowd: zombie.js. The room is in
// project.json. It is not the script of an item of project.json (no handler in it).
import { Input, Time } from 'jsge';
import { reachLevel, play, controlName, keyName, isKey, touchShown } from './common.js';
import { run, spawn, levelMusic, setupGame, LIFE } from './game.js';
import { finishLevel } from './level.js';
import { pauseGame } from './pause.js';
import { middle, aimsWithMouse } from './commando.js';
import { spread, hurtZombie } from './zombie.js';
import { drawBonusBars } from './bonus.js';

const ROOM = { left: 72, top: 72, right: 1464, bottom: 1080 }, SIZE = { width: 1536, height: 1152 };   // Without the walls
// Where they come from: the middle of each door, way: to the inside
const DOORS = [
    { x: 384, y: 30, way: { x: 0, y: 1 } }, { x: 1152, y: 30, way: { x: 0, y: 1 } },
    { x: 576, y: 1122, way: { x: 0, y: -1 } }, { x: 1008, y: 1122, way: { x: 0, y: -1 } },
    { x: 30, y: 576, way: { x: 1, y: 0 } }, { x: 1506, y: 576, way: { x: -1, y: 0 } },
];
const DOOR_DISTANCE = 430;      // They do not come out right next to Jack
const GROUP = 4;
const FIRST = 210, BETWEEN = 190;   // Frames before the first wave, between two waves
const HELP = 720;

let project;

/** @returns {object} The handlers of the scene of a level: {init, enter, leave, update}
 * @param {object} level
 * @param {string} level.title - Shown at the start
 * @param {string} level.music - Name of the sound
 * @param {string} level.night - Color of the night
 * @param {Array} level.waves - {count: number of zombies, most: at the same time, every: frames between two groups, kinds:
 *   chances of each one, brutes: number, boss: template of the boss, warning: text shown, music: from this wave}
 *   With a boss, the zombies come again and again until it is destroyed (count: Infinity)
 * @param {string} level.next - The level after this one (null: none yet)
 * @param {boolean} level.help - Show the controls at the start
 */
export function createHorde({ title, music, night, waves, next: nextLevel = null, help: helped = false }) {
    let wave, waiting, left, brutes, boss, next, banner, helpTime, frames;

    function init(loaded) {
        project = loaded;
        setupGame(project);
    }

    function enter(scene) {
        const jack = scene.get('jack'), map = scene.get('room');
        Object.assign(run, {
            scene, jack, map, room: ROOM, withoutBonus: 0, sprite: (name) => project.sprite(name),
            fields: { small: map.flowField(jack, { size: { width: 22, height: 22 } }), big: map.flowField(jack, { size: { width: 40, height: 40 } }),
                robot: map.flowField(jack, { size: { width: 68, height: 68 }, blockedAt: 3 }),
            },
        });
        run.total = waves.reduce((sum, { count, brutes = 0, boss }) => sum + (boss ? 1 : count + brutes), 0);
        wave = (run.checkpoint?.wave ?? 0) - 1;     // Jack died: back to the wave he had reached
        run.kills = run.checkpoint?.kills ?? 0;
        left = brutes = frames = 0;
        boss = null;
        Object.assign(run, { wave: -1, boss: null });
        waiting = FIRST;
        helpTime = run.checkpoint || !helped ? 0 : HELP;
        scene.get('help').value = help();
        if (!helpTime) scene.remove(scene.get('help'));
        scene.camera.light = { color: night, zOrder: 8 };
        scene.camera.follow(jack, { deadZone: { width: 20, height: 20 }, lerp: 0.14, bounds: { x: 0, y: 0, ...SIZE } });
        scene.camera.postProcess = drawOver;
        say(scene, run.checkpoint ? '' : title, 150);
        levelMusic(waves[Math.max(0, wave + 1)].music ?? music);
        reachLevel(scene.name);
        light(scene, jack);
    }

    function leave(scene) {
        scene.camera.canvas.style.cursor = '';
        scene.camera.postProcess = null;
        scene.camera.light = null;
        scene.camera.follow(null);
        scene.camera.scrollX(0, 'absolute');
        scene.camera.scrollY(0, 'absolute');
    }

    function help() {
        if (Input.gamepads.length || touchShown()) return 'LEFT STICK: WALK\nRIGHT STICK: AIM AND SHOOT';
        // The last key of each direction: the letters, the arrows are the first ones
        const walk = ['up', 'left', 'down', 'right'].map((action) => keyName(Input.keysOf(action).filter(isKey).at(-1) ?? '-')).join(' ');
        return `WALK: ${walk} OR ARROWS\nMOUSE: AIM, CLICK: SHOOT\n${controlName('shoot')}: SHOOT STRAIGHT AHEAD`;
    }
    function say(scene, text, time = 90) {
        scene.get('banner').value = text;
        banner = time;
    }

    function update(scene) {
        if (Input.wasPressed('pause')) return pauseGame();
        const { jack } = run;
        const zombies = scene.getGroup('enemy');
        frames++;
        if (!jack.safe) run.time += Time.delta;
        for (let i = 1; i <= LIFE; i++) scene.get(`life${i}`).tile = i <= jack.life ? 0 : 1;
        if (banner > 0 && --banner === 0) scene.get('banner').value = '';
        if (helpTime > 0 && --helpTime === 0) scene.remove(scene.get('help'));
        const alive = waves[wave]?.boss ? '!' : zombies.length + left + brutes;
        const text = wave >= 0 && wave < waves.length ? `WAVE ${wave + 1}/${waves.length}  -  ${alive}` : '';
        if (scene.get('count').value !== text) scene.get('count').value = text;
        if (zombies.length && frames % 140 === 0) play(Math.random() < 0.5 ? 'zombie1' : 'zombie2');
        spread(zombies);
        light(scene, jack);
        if (!jack.dying) updateWave(scene, jack, zombies);
    }

    // ============ Waves =====================================
    function updateWave(scene, jack, zombies) {
        if (waiting > 0) {
            if (--waiting > 0) return;
            if (++wave === waves.length) return finishLevel(scene, nextLevel);
            const { warning, boss: comes = null, music: change } = waves[wave];
            ({ count: left, brutes = 0 } = waves[wave]);
            boss = comes;
            run.wave = wave;
            if (change && change !== music) levelMusic(change);
            next = 0;
            run.checkpoint = { wave, kills: run.kills };
            say(scene, warning ?? `WAVE ${wave + 1}`);
            return play('alarm');
        }
        if (boss) { // It comes in first, then it decides of the end
            run.boss = put(boss, farDoor(jack), 0);
            boss = null;
        }
        if (run.boss?.destroyed) { // It took its army with it
            left = 0;
            for (const zombie of zombies) hurtZombie(zombie, { velocity: { x: Math.random() - 0.5, y: Math.random() - 0.5 }, damage: 999 }, { silent: true });
            run.boss = null;
            return;
        }
        if (left + brutes > 0) {
            if (--next <= 0 && zombies.length < waves[wave].most) release(jack);
            return;
        }
        if (zombies.length || jack.safe) return;
        if (wave === waves.length - 1) jack.safe = true;    // It is over: no more damage, the player no longer moves him
        waiting = wave === waves.length - 1 ? 100 : BETWEEN;
        if (!jack.safe) say(scene, 'CLEAR', 80);
    }

    function farDoor(jack) {
        const far = DOORS.filter((door) => Math.hypot(door.x - middle(jack).x, door.y - middle(jack).y) > DOOR_DISTANCE);
        const door = far[Math.floor(Math.random() * far.length)];
        door.alarm = 70;
        return door;
    }
    /** A group comes out of a door */
    function release(jack) {
        const { kinds, every, count } = waves[wave];
        const door = farDoor(jack);
        next = every;
        if (brutes && left < count / 2) { // In the middle of the wave
            brutes--;
            play('brute');
            return put('zombieBrute', door, 0);
        }
        const names = Object.entries(kinds).flatMap(([name, chances]) => Array(chances).fill(name));
        for (let i = 0; i < GROUP && left > 0; i++, left--) put(names[Math.floor(Math.random() * names.length)], door, (i - (GROUP - 1) / 2) * 22);
    }
    function put(template, { x, y, way }, aside) {
        const { assigns, origin } = project.template(template);
        const inside = assigns.boss ? 45 : 0;
        const at = { x: x + way.y * aside + way.x * inside, y: y + way.x * aside + way.y * inside };
        if (waves[wave].boss && !assigns.boss) run.total++;   // Not known before the end
        const zombie = spawn(template, { x: at.x - origin.x, y: at.y - origin.y }, {}, { speed: assigns.speed * (0.85 + Math.random() * 0.3), push: { x: 0, y: 0 } });
        zombie.rotate(Math.atan2(way.y, way.x) * 180 / Math.PI);
        return zombie;
    }

    return { init, enter, leave, update };
}

// ============ Lights =====================================
/** The lamp of Jack (torch: a cone, halo: around him), the red lights over the doors in use */
function light(scene, jack) {
    const at = middle(jack);
    for (const name of ['torch', 'halo']) scene.get(name).position = at;
    scene.get('torch').direction = jack.angle;
    scene.get('torch').visible = !jack.dying;
    DOORS.forEach((door, i) => {
        if (door.alarm > 0) door.alarm--;
        scene.get(`alarm${i + 1}`).visible = door.alarm > 0 && door.alarm % 24 > 8;
    });
}

// ============ Over the picture (postProcess of the camera) =====================================
function drawOver(camera) {
    const mouse = aimsWithMouse() && !Time.paused && !run.jack.dying;
    camera.canvas.style.cursor = mouse ? 'none' : '';
    if (Time.paused) return;
    const ctx = camera.cameraCtx;
    ctx.save();
    drawBonusBars(ctx);
    if (mouse) {
        const { x, y } = camera.cameraMousePosition;
        for (const [color, width] of [['#140d10', 4], ['#ffe9c9', 2]]) {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.arc(x, y, 8, 0, Math.PI * 2);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 5, y + dy * 5); ctx.lineTo(x + dx * 12, y + dy * 12); }
            ctx.stroke();
        }
    }
    ctx.restore();
}
