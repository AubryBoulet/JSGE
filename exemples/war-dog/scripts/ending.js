// Script of the scene "ending", after the last radio call: Jack rides away, some words, then the title screen.
import { Input } from 'jsge';
import { goTo, isLeaving } from './common.js';
import { levelMusic, setupGame } from './game.js';

const WORDS = ['', 'GENERAL KRALL IS DEAD.', 'THE IRON VEIL NO LONGER EXISTS.', 'OFFICIALLY, NOBODY WAS EVER THERE.', 'THE END', 'MADE WITH JSGE', 'THANK YOU FOR PLAYING'];
const TIME = 190;               // Frames of each one
const SPEED = 3;

let frames;

export function init(project) {
    setupGame(project);
}
export function enter() {
    frames = 0;
    levelMusic('title_music');
}
export function leave(scene) {
    scene.camera.scrollX(0, 'absolute');
}
export function update(scene) {
    frames++;
    scene.camera.scrollX(frames * SPEED, 'absolute');
    const jack = scene.get('jack'), last = WORDS.length * TIME;
    // He goes away slowly, then for good
    jack.position = { x: frames * SPEED + 130 + Math.sin(frames / 90) * 26 + Math.max(0, frames - last + TIME) * 2.2, y: jack.position.y };
    const word = WORDS[Math.min(WORDS.length - 1, Math.floor(frames / TIME))];
    if (scene.get('words').value !== word) scene.get('words').value = word;
    if (isLeaving()) return;
    if (frames > last + 120 || (frames > 150 && Input.wasPressed('Space', 'Enter', 'Escape', 'MouseLeft', 'PadSouth', 'PadStart'))) goTo('title', { duration: 1.2 });
}
