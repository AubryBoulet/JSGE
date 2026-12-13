// Script of the scene "level2": its settings, see level.js for the rules. The ground is a tile map (with slopes), the moving
// platforms follow the paths rail1, rail2...: everything is in project.json.
import { createLevel } from './level.js';
import { run } from './game.js';

const GROUND = 313;     // Top of the main ground

export const { init, enter, leave, update } = createLevel({
    title: 'MISSION 2 - THE IRON YARDS',
    music: 'level2_music',
    floor: GROUND - 101,
    pit: 262,           // In the acid, up to the belt
    arena: { left: 4480, right: 5120 },
    waves: [
        [['enemyShield', 1], ['enemyPistol', -1]],
        [['enemyShield', -1], ['enemyShield', 1]],
        [['enemyShield', -1], ['enemyShield', 1], ['enemySmg', 1], ['enemyPistol', -1]],
    ],
    next: 'level3',
    help: (key) => `SHIELDS STOP BULLETS.\nJUMP OVER THEM, SHOOT THEIR BACK\nOR BREAK THEIR GUARD: ${key('knife')}`,
    light: { color: 'rgba(6, 10, 34, 0.5)', zOrder: 4.5 },  // Under the bullets and the explosions, which glow
});

// ============ Acid (handler of the objects acid1...) =====================================
export function acid(pool) {
    pool.home ??= pool.position.x;
    pool.frames = (pool.frames ?? 0) + 1;
    pool.position.x = pool.home + Math.round(Math.sin(pool.frames / 40) * 8);
}
/** A lamp that flickers now and then */
export function flicker(light) {
    light.frames = (light.frames ?? Math.floor(light.position.x)) + 1;
    light.visible = light.frames % 300 > 24 || light.frames % 7 > 2;
}
/** Light carried by Jack: off with him */
export function torch(light) {
    if (run.jack?.dying) light.visible = false;
}
