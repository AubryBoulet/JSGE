// Script of the scene "mainMenu": the buttons of the title screen, drawn over the scene "title"
import { newRun, run } from './game.js';
import { openMenu, goTo, play, savedLevel } from './common.js';

const TOP = 196;        // Position of the first button
const SPACING = 34;

let menu;
let buttons;            // { continue, play, options }

export function init(project) {
    menu = project.scene('mainMenu');
    buttons = Object.fromEntries(['continue', 'play', 'options'].map((name) => [name, menu.get(name)]));
}

/** Open the menu: Continue is there only once a level was reached */
export function openMainMenu() {
    const saved = savedLevel() !== null;
    menu.remove(buttons.continue);
    if (saved) menu.add(buttons.continue, 11);
    buttons.play.value = saved ? 'NEW GAME' : 'PLAY';
    menu.firstFocus = saved ? 'continue' : 'play';
    const shown = saved ? [buttons.continue, buttons.play, buttons.options] : [buttons.play, buttons.options];
    shown.forEach((button, i) => { button.position = { x: button.position.x, y: TOP + i * SPACING }; });
    openMenu('mainMenu');
}

export function focus() {
    play('menu_move');
}
export function continueGame() {
    newRun();
    play('menu_select');
    goTo(savedLevel());
}
export function newGame() {
    play('menu_select');
    run.next = 'level1';
    goTo('briefing');
}
export function options() {
    play('menu_select');
    openMenu('options');
}
