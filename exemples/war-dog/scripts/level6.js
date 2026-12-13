// Script of the scene "level6": its settings, see ride.js for the rules. The road is in project.json.
import { createRide } from './ride.js';

export const { init, enter, leave, update } = createRide({
    title: 'MISSION 6 - HIGHWAY',
    music: 'level6_music',
    length: 31000,
    speed: [4.6, 5.9],
    checkpoints: [7600, 15200, 23000],
    help: true,
    next: 'level7',
});
