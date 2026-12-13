// Script of the scene "options": volumes, fullscreen and controls, opened from the title or the pause menu.
// The panel is the last object of the scene, behind the others by its zOrder: the clicks go to the first gadget created.
import { Display, Input } from 'jsge';
import { column, openMenu, closeMenu, play, volume, setVolume } from './common.js';

const VOLUMES = { music: 'MUSIC', sfx: 'SOUNDS' };
let scene;

export function init(project) {
    scene = project.scene('options');
    showVolumes();
}

function showVolumes() {
    for (const [group, label] of Object.entries(VOLUMES))
        scene.get(group).value = `${column(label, 13)}< ${column('|'.repeat(volume(group)), 10, '.')} >`;
}
function change(group, value) {
    if (value < 0 || value > 10) return;
    setVolume(group, value);
    showVolumes();
    play('menu_move'); // Heard at the new volume
}

/** On every frame: left and right change the selected volume (the menu does not use them, the buttons are in a column) */
export function update() {
    const group = scene.focused?.name;
    if (group in VOLUMES) {
        if (Input.wasPressed('ArrowLeft', 'PadLeft', 'PadLStickLeft')) change(group, volume(group) - 1);
        if (Input.wasPressed('ArrowRight', 'PadRight', 'PadLStickRight')) change(group, volume(group) + 1);
    }
    const text = `${column('FULLSCREEN', 13)}${Display.isFullscreen ? 'ON' : 'OFF'}`;
    const button = scene.get('fullscreen');
    if (button.value !== text) button.value = text; // It also changes with Escape or F11
}

// A click on a volume: one more, then back to 0 (mouse, touch screen)
export function clickMusic() { change('music', (volume('music') + 1) % 11); }
export function clickSounds() { change('sfx', (volume('sfx') + 1) % 11); }

export async function fullscreen() {
    play('menu_select');
    const wanted = !Display.isFullscreen;
    const done = await Display.toggleFullscreen();
    // Browsers accept it from a key or a click, not from a gamepad button
    scene.get('note').value = wanted && !done ? 'FULLSCREEN NEEDS A KEY OR THE MOUSE' : '';
}
export function controls() {
    play('menu_select');
    openMenu('controls');
}
export function focus() {
    scene.get('note').value = '';
    play('menu_move');
}
export function back() {
    scene.get('note').value = '';
    play('menu_back');
    closeMenu();
}
