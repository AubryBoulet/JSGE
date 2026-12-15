// Script of the scene "level1": its settings, see level.js for the rules. The road, the platforms, the enemies and the items
// are in project.json: move them in the scene view. The kinds of objects are templates, each one with its script.
import { createLevel } from './level.js';

const ROAD = 313;       // Top of the road

export const { init, enter, leave, update } = createLevel({
    title: 'MISSION 1 - THE RUINS OF VARKOV',
    music: 'level_music',
    floor: ROAD - 101,
    pit: 400,
    arena: { left: 4640, right: 5280 },
    waves: [
        [['enemyPistol', -1], ['enemyPistol', 1]],
        [['enemySmg', 1], ['enemyPistol', -1], ['enemyPistol', 1]],
        [['enemySmg', -1], ['enemySmg', 1], ['enemyPistol', -1], ['enemyPistol', 1], ['enemyPistol', 1]],
    ],
    next: 'level2',
    help: (key, touch) => touch ? 'STICK: MOVE AND CROUCH\nBUTTONS: JUMP, SHOOT\nSHOOT UP CLOSE: KNIFE' : `${key('left')} / ${key('right')}: MOVE\n${key('jump')}: JUMP\n${key('crouch')}: CROUCH\n${key('shoot')}: SHOOT\n${key('knife')}: KNIFE`,
});
