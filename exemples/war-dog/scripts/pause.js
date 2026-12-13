// Script of the scene "pause": the menu of a paused level (pauseMode "always": it runs while the game is paused)
import { Input, Time } from 'jsge';
import { newRun } from './game.js';
import { openMenu, closeMenu, closeMenus, goTo, play, isLeaving } from './common.js';

let project;
export function init(loaded) {
    project = loaded;
}

/** Called by the levels when the pause key is pressed */
export function pauseGame() {
    if (isLeaving()) return;
    Time.pause();
    play('menu_select');
    openMenu('pause');
}

export function update() {
    if (Input.wasPressed('pause')) resume();
}
export function focus() {
    play('menu_move');
}
export function resume() {
    if (isLeaving()) return;
    play('menu_back');
    closeMenus();
    Time.resume();
}
export function options() {
    play('menu_select');
    openMenu('options');
}
export function restart() {
    newRun();
    play('menu_select');
    goTo(project.currentScene.name);
}
export function quit() {
    play('menu_select');
    goTo('title');
}
