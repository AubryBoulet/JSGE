// Script of the scene "complete": the results at the end of a level, drawn over it
import { goTo, play } from './common.js';
import { newRun, run } from './game.js';

let project;
export function init(loaded) {
    project = loaded;
}

export function focus() {
    play('menu_move');
}
export function again() {
    play('menu_select');
    newRun();
    goTo(project.currentScene.name);
}
/** The next mission, or the last radio call after the last level (see finishLevel in level.js) */
export function next() {
    play('menu_select');
    goTo(run.next ? 'briefing' : 'title');
}
