// What the levels share: start and checkpoints, HUD, ambush, end. Each level has its own script (level1.js...) which calls
// createLevel with its settings. It is not the script of an item of project.json (no handler in it).
import { Input, Save, Sound, Time } from 'jsge';
import { reachLevel, openMenu, play, controlName, column, touchShown } from './common.js';
import { run, spawn, levelMusic, setupGame, LIFE } from './game.js';
import { pauseGame } from './pause.js';

const VIEW = { top: -160, height: 520 };    // The camera can go up to -160

let project;

// The actions on the touch controls of the levels 1 to 3 (touch layout "platform" of project.json): the shots of Jack use
// the knife by themselves up close (see jack.js)
const TOUCH_NAMES = { left: 'STICK', right: 'STICK', up: 'STICK UP', down: 'STICK DOWN', crouch: 'STICK DOWN',
    jump: 'JUMP BUTTON', shoot: 'SHOOT BUTTON', knife: 'SHOOT UP CLOSE', pause: '-' };

/** @returns {object} The handlers of the scene of a level: {init, enter, leave, update}
 * @param {object} level
 * @param {string} level.title - Shown at the start
 * @param {string} level.music - Name of the sound
 * @param {number} level.floor - Position y of a character standing on the main ground
 * @param {number} level.pit - Position y of Jack when a fall costs him a health point
 * @param {object} level.arena - {left, right}: the ambush, the camera and Jack stay between these limits
 * @param {Array} level.waves - Enemies of the ambush, wave after wave: [[template, side]...], they come from the sides (-1: left)
 * @param {string} level.bossMusic - Music of the ambush (null: the same)
 * @param {string} level.warning - Text shown when it starts
 * @param {string} level.next - The level after this one (null: none yet)
 * @param {Function} level.help - Returns the text of the panel at the start: help(key, touch), key(action) names its key,
 *   touch: the touch controls are shown
 * @param {object} level.light - Light option of the camera (the night), null: day
 */

export function createLevel({ title, music, bossMusic = null, warning = 'AMBUSH!', floor, pit, arena, waves, next = null, help, light = null }) {
    let ambush;     // Number of the wave, -1: not started
    let waiting;    // Frames before the next wave, or before the end
    let banner;     // Frames left for the text in the middle

    function init(loaded) {
        project = loaded;
        setupGame(project);
    }

    function enter(scene) {
        const jack = scene.get('jack');
        Object.assign(run, { scene, jack, pit, arena });
        ambush = -1;
        waiting = 0;
        const enemies = scene.getGroup('enemy');
        run.total = enemies.length + waves.flat().length;
        run.kills = 0;
        if (run.checkpoint) { // Jack died: the enemies left behind do not come back
            run.kills = run.checkpoint.kills;
            jack.position = { x: run.checkpoint.x - 20, y: run.checkpoint.y };
            for (const enemy of enemies) if (enemy.position.x < run.checkpoint.x) enemy.destroy();
        }
        jack.assign([{ limits: { left: 0, right: arena.right }, steps: [{ ...jack.position }] }], { overwrite: true });
        scene.camera.light = light;
        scene.camera.follow(jack, { deadZone: { width: 60, height: 90 }, lerp: 0.12, bounds: { x: 0, y: VIEW.top, width: arena.right, height: VIEW.height } });
        scene.get('help').value = touchShown() ? help((action) => TOUCH_NAMES[action], true) : help(controlName);
        say(scene, run.checkpoint ? '' : title, 150);
        levelMusic(music);
        reachLevel(scene.name);
    }

    function leave(scene) {
        scene.camera.light = null;
        scene.camera.follow(null);
        scene.camera.scrollX(0, 'absolute');
        scene.camera.scrollY(0, 'absolute');
    }

    function say(scene, text, frames = 90) {
        scene.get('banner').value = text;
        banner = frames;
    }

    function update(scene) {
        if (Input.wasPressed('pause')) return pauseGame();
        const { jack } = run;
        if (!jack.safe) run.time += Time.delta;
        for (let i = 1; i <= LIFE; i++) scene.get(`life${i}`).tile = i <= jack.life ? 0 : 1;
        if (banner > 0 && --banner === 0) scene.get('banner').value = '';
        for (const radio of scene.getGroup('checkpoint')) {
            if (radio.lit === 120) say(scene, 'CHECKPOINT', 80);
            if (radio.lit > 0) radio.lit--;
        }
        if (!jack.dying) updateAmbush(scene, jack);
    }

    function updateAmbush(scene, jack) {
        if (ambush < 0) {
            if (jack.hitBox.left < arena.left + 170) return;
            ambush = 0;
            waiting = 50;
            jack.limits = { ...arena };
            // The enemies left behind, out of the view: a wave ends when there is no enemy left
            for (const enemy of scene.getGroup('enemy')) enemy.destroy();
            scene.camera.follow(jack, { lerp: 0.08, snap: false, bounds: { x: arena.left, y: VIEW.top, width: arena.right - arena.left, height: VIEW.height } });
            say(scene, warning);
            play('codec_call');
            if (bossMusic) levelMusic(bossMusic);
            return;
        }
        if (waiting > 0) {
            if (--waiting > 0) return;
            if (ambush < waves.length) return startWave();
            return finishLevel(scene, next);
        }
        if (jack.safe || scene.getGroup('enemy').length || scene.getGroup('dying').length) return;
        ambush++;
        waiting = ambush < waves.length ? 45 : 90;
        if (ambush === waves.length) jack.safe = true; // It is over: no more damage, the player no longer moves him
    }
    function startWave() {
        const count = { '-1': 0, 1: 0 };
        waves[ambush].forEach(([template, side]) => {
            const rank = count[side]++; // One behind the other, they do not stop at the same place
            // The ground goes on a little on the right, out of the view
            const x = side < 0 ? arena.left - 110 - rank * 70 : arena.right - 10 + rank * 70;
            const { feet = 101 } = project.template(template).assigns; // Height of the feet in the picture
            spawn(template, { x, y: floor + 101 - feet }, {}, { hunter: 170 + rank * 50, direction: -side });
        });
    }

    return { init, enter, leave, update };
}

/** The results, at the end of a level. next: name of the level after it (null: none yet) */
export function finishLevel(scene, next) {
    Sound.stopMusic({ fade: 0.2 });
    play('mission_complete');
    const key = `${scene.name}Time`;
    const best = Save.best(key, Math.round(run.time), { lower: true });
    if (next) reachLevel(next);
    const time = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
    const menu = openMenu('complete', { pause: true });
    menu.get('results').value = [
        ['TIME', time(run.time)], ['BEST TIME', time(Save.get(key)) + (best ? ' NEW!' : '')],
        ['ENEMIES', `${run.kills} / ${run.total}`], ['DEATHS', String(run.deaths)],
    ].map(([label, value]) => column(label, 14) + column(value, 9)).join('\n');
    menu.get('next').value = next === 'ending' ? 'CONTINUE' : next ? 'NEXT MISSION' : 'TITLE SCREEN';
    run.next = next;
}
