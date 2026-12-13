// Script of the scene "title": the title picture, "press any key", then the main menu over it
import { Input, Sound } from 'jsge';
import { setup, play } from './common.js';
import { openMainMenu } from './mainMenu.js';

let project;
let started = false;    // A key was pressed: browsers play no sound before, hence this first screen
let pressed = false;
let frames = 0;

export function init(loaded) {
    project = loaded;
    setup(project);
}

export function enter(scene) {
    Sound.playMusic(project.sound('title_music'));
    if (!started) return;
    scene.remove(scene.get('pressKey')); // Back from the game: the menu at once
    openMainMenu();
}

export function update(scene) {
    if (started) return;
    scene.get('pressKey').color = Math.floor(frames++ / 30) % 2 ? '#ffffff00' : '#fff';
    // Opened once the key is released: the end of this click must not press a button of the menu
    if (Input.pressed.length) pressed = true;
    if (!pressed || Input.down.length) return;
    started = true;
    play('menu_select');
    scene.remove(scene.get('pressKey'));
    openMainMenu();
}
