// Shared by the scripts of the game: fonts, settings (volumes, controls), menus, screens.
// It is not the script of an item of project.json (no handler in it): the other scripts import it.
import { Camera, Input, Save, Sound, Time } from 'jsge';

// The fonts are loaded before the project: this file is imported first, the texts are drawn once with the right font
await Promise.all([['Black Ops One', 'BlackOpsOne-Regular.ttf'], ['VT323', 'VT323-Regular.ttf']].map(async ([family, file]) => {
    const font = new FontFace(family, `url(${new URL(`../assets/fonts/${file}`, import.meta.url)})`);
    document.fonts.add(await font.load());
}));

let project;
let camera;

/** Called once by the script of the first scene */
export function setup(loaded) {
    project = loaded;
    camera = project.camera('main');
    applySettings();
    // The game draws the current scene only (main.js): the open menu is drawn over it, just before the picture is shown.
    // The objects of the menus have a zOrder of 10 or more: above the night of the levels (light of the camera)
    camera.flipBuffer = () => {
        openMenus.at(-1)?.draw(camera);
        return Camera.prototype.flipBuffer.call(camera);
    };
}

// ============ Sounds =====================================
export function play(name) {
    project.sound(name).play();
}

// ============ Menus =====================================
// A menu is a scene with navigation drawn over the current one. Opening another one hides it until this one is closed.
const openMenus = [];

export function openMenu(name) {
    const menu = project.scene(name);
    openMenus.push(menu);
    return menu;
}
export function closeMenu() {
    openMenus.pop();
}
export function closeMenus() {
    openMenus.length = 0;
}

/** Texts in columns: spaces that are kept (several normal spaces are drawn as one) */
export const column = (text, length, fill = '\u00a0') => text.replaceAll(' ', '\u00a0').padEnd(length, fill);

// ============ Screens =====================================
let leaving = false;

/** Leave the current scene for another one, through black. delay: seconds before the fade */
export function goTo(name, { duration = 0.6, delay = 0 } = {}) {
    if (leaving) return; // A second click during the fade
    leaving = true;
    if (delay) Time.after(delay, () => fadeTo(name, duration));
    else fadeTo(name, duration);
}
function fadeTo(name, duration) {
    camera.fadeOut({
        duration,
        onEnd: () => queueMicrotask(() => { // After this frame: the current scene is still running
            leaving = false;
            closeMenus();
            Time.resume();
            project.goTo(name, { reset: true });
            camera.fadeIn({ duration });
        }),
    });
}
export const isLeaving = () => leaving;

// ============ Settings =====================================
// Volumes from 0 to 10. controls: the keys changed by the player {action: [codes]}, the others are in project.json
const settings = { music: 7, sfx: 8, controls: {} };
const defaultControls = {};

function applySettings() {
    Object.assign(settings, Save.get('settings', {}));
    for (const [action, codes] of Object.entries(project.inputs)) defaultControls[action] = codes;
    for (const [action, codes] of Object.entries(settings.controls)) if (action in defaultControls) Input.bind(action, codes);
    for (const group of ['music', 'sfx']) Sound.group(group).volume = settings[group] / 10;
}
function saveSettings() {
    Save.set('settings', settings);
}

export const volume = (group) => settings[group];
export function setVolume(group, value) {
    settings[group] = value;
    Sound.group(group).volume = value / 10;
    saveSettings();
}

const isPad = (code) => code.startsWith('Pad');
/**
 * Give a key or a gamepad button to an action: it replaces its keys of the same device. An action that had this key
 * takes the old ones in exchange, no action is left without a key.
 */
export function setControl(action, code) {
    const sameDevice = (other) => isPad(other) === isPad(code);
    const old = Input.keysOf(action).filter(sameDevice);
    for (const other of Object.keys(defaultControls)) {
        const codes = Input.keysOf(other);
        if (other === action || !codes.includes(code)) continue;
        const left = codes.filter((c) => c !== code);
        changeControl(other, left.some(sameDevice) ? left : [...left, ...old]);
    }
    changeControl(action, [...Input.keysOf(action).filter((other) => !sameDevice(other)), code]);
    saveSettings();
}
function changeControl(action, codes) {
    settings.controls[action] = codes;
    Input.bind(action, codes);
}
export function resetControls() {
    settings.controls = {};
    for (const [action, codes] of Object.entries(defaultControls)) Input.bind(action, codes);
    saveSettings();
}

// Names of the keys: the letter written on the keyboard of the player when the browser knows it (AZERTY, QWERTZ...)
const layout = await navigator.keyboard?.getLayoutMap?.().catch(() => null);
const NAMES = {
    ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', ArrowUp: 'UP', ArrowDown: 'DOWN', Escape: 'ESC',
    PadSouth: 'A', PadEast: 'B', PadWest: 'X', PadNorth: 'Y', PadLeft: 'D-PAD LEFT', PadRight: 'D-PAD RIGHT', PadUp: 'D-PAD UP',
    PadDown: 'D-PAD DOWN', PadLStickLeft: 'STICK LEFT', PadLStickRight: 'STICK RIGHT', PadLStickUp: 'STICK UP', PadLStickDown: 'STICK DOWN',
};
export function keyName(code) {
    const letter = layout?.get(code);
    if (NAMES[code]) return NAMES[code];
    return (letter ?? code.replace(/^(Key|Digit|Pad)/, '')).toUpperCase();
}
/** First key of an action on the keyboard, or on the gamepad */
export function controlName(action, pad = false) {
    const code = Input.keysOf(action)?.find((other) => isPad(other) === pad);
    return code ? keyName(code) : '-';
}

// ============ Progress =====================================
const LEVELS = ['level1', 'level2', 'level3', 'level4', 'level5', 'level6', 'level7'];
/** The level reached, kept for Continue */
export function reachLevel(name) {
    if (LEVELS.indexOf(name) <= LEVELS.indexOf(savedLevel())) return; // Playing an old level again loses nothing
    Save.set('progress', { level: name });
}
export const savedLevel = () => Save.get('progress')?.level ?? null;
