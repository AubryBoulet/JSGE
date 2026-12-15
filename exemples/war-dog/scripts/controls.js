// Script of the scene "controls": the keys of the actions. Select an action, then press its new key or gamepad button.
import { Input } from 'jsge';
import { column, closeMenu, play, controlName, setControl, resetControls } from './common.js';

const ACTIONS = { left: 'LEFT', right: 'RIGHT', up: 'UP', down: 'DOWN', jump: 'JUMP', crouch: 'CROUCH', shoot: 'SHOOT', knife: 'KNIFE', pause: 'PAUSE' };
let scene;
let waiting = null;     // Action waiting for its new key

export function init(project) {
    scene = project.scene('controls');
    for (const action of Object.keys(ACTIONS)) scene.get(action).onClick = () => askKey(action);
    show();
}

function show() {
    for (const [action, label] of Object.entries(ACTIONS))
        scene.get(action).value = column(label, 9) +
            (action === waiting ? 'PRESS A KEY OR A BUTTON' : column(controlName(action), 13) + controlName(action, true));
}
function askKey(action) {
    if (waiting) return;
    play('menu_select');
    waiting = action;
    scene.navigation = false; // The next key is for the action, not for the menu
    show();
}

export function update() {
    if (!waiting || !Input.pressed.length) return;
    const code = Input.pressed.find((name) => !/^(Mouse|Wheel|Touch)/.test(name));
    // Escape or a click: no change. Escape stays the key of the pause
    const cancelled = !code || (code === 'Escape' && waiting !== 'pause');
    if (!cancelled) setControl(waiting, code);
    play(cancelled ? 'menu_back' : 'menu_select');
    waiting = null;
    scene.navigation = true;
    show();
}

export function focus() {
    play('menu_move');
}
export function reset() {
    if (waiting) return;
    play('menu_select');
    resetControls();
    show();
}
export function back() {
    if (waiting) return;
    play('menu_back');
    closeMenu();
}
