// Script of the scene "level4": its settings, see horde.js for the rules. The room is in project.json.
import { createHorde } from './horde.js';

export const { init, enter, leave, update } = createHorde({
    title: 'MISSION 4 - THE HANGAR',
    music: 'level4_music',
    night: 'rgba(5, 8, 22, 0.66)',
    help: true,
    next: 'level5',
    waves: [
        { count: 16, most: 12, every: 70, kinds: { zombieDoctor: 1 } },
        { count: 28, most: 18, every: 60, kinds: { zombieDoctor: 3, zombieWoman: 1 } },
        { count: 36, most: 24, every: 55, kinds: { zombieDoctor: 2, zombieWoman: 2, zombieWorker: 1 } },
        { count: 40, most: 26, every: 55, kinds: { zombieDoctor: 1, zombieWorker: 1 }, brutes: 1 },
        { count: 50, most: 32, every: 40, kinds: { zombieDoctor: 1, zombieWoman: 3 } },
        { count: 64, most: 40, every: 40, kinds: { zombieDoctor: 2, zombieWoman: 2, zombieWorker: 2 }, brutes: 2, warning: 'THE LAST ONES!' },
    ],
});
