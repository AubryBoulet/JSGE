// Script of the scene "level7", the last one: the same road as level6 (see ride.js), then the duel with Krall (krall.js).
import { createRide } from './ride.js';
import { run, spawn, levelMusic } from './game.js';
import { play } from './common.js';
import { startDuel, drawDanger, drawLife } from './krall.js';

const CHASE = 19500;            // Pixels of road before the duel: one minute
const LANDSCAPE = 5200;         // The landscape comes back after this distance: nobody knows how long the duel will be

const ride = createRide({
    title: 'LAST MISSION - WAR DOG',
    music: 'chase_music',
    length: CHASE,
    endless: true,              // It ends when Krall is beaten (run.won)
    speed: [5, 5.6],
    checkpoints: [9500],
    next: 'ending',
    draw(ctx) {
        if (!run.boss || run.won) return;
        drawDanger(ctx, run.boss);
        drawLife(ctx, run.boss);
    },
});
export const { init, leave } = ride;
let dueling;

export function enter(scene) {
    ride.enter(scene);
    run.passing = run.won = false;
    run.boss = spawn('krall', { x: run.scroll - 340, y: 60 });
    run.boss.assign([{ x: -340, road: 262 }], { overwrite: true });
    run.total++;
    dueling = !!run.checkpoint?.duel;
    if (dueling) {
        startDuel(run.boss, run.checkpoint.phase);
        levelMusic('final_music');
    }
}

export function update(scene) {
    ride.update(scene);
    for (const object of scene.getGroup('landscape')) while (object.position.x < run.scroll - 300) object.position.x += LANDSCAPE;
    if (run.scroll > CHASE) run.passing = true; // He ends his charge, then he passes
    if (dueling || !run.boss.duel) return;
    dueling = true;
    run.checkpoint = { distance: run.scroll, kills: run.kills, duel: true };
    run.say('GENERAL KRALL', 120);
    play('checkpoint');
    levelMusic('final_music');
}
