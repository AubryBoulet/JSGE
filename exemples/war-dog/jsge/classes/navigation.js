/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Menus with the keyboard or a gamepad (internal module, see Scene navigation): the gadgets of a scene are selected with
// the directions and pressed with a key. The mouse still works: the last device used decides what is highlighted.
import { Gadget } from "./gadget.js";
import { Input } from "./input.js";

// Keys of the menus. Binding an action with the same name replaces them: Input.bind('menuUp', ['ArrowUp', 'KeyW'])
const KEYS = {
    menuUp: ['ArrowUp', 'PadUp', 'PadLStickUp'],
    menuDown: ['ArrowDown', 'PadDown', 'PadLStickDown'],
    menuLeft: ['ArrowLeft', 'PadLeft', 'PadLStickLeft'],
    menuRight: ['ArrowRight', 'PadRight', 'PadLStickRight'],
    menuConfirm: ['Enter', 'NumpadEnter', 'Space', 'PadSouth'],
    menuCancel: ['Escape', 'PadEast'],
};
const DIRECTIONS = { menuUp: { axis: 'y', sign: -1 }, menuDown: { axis: 'y', sign: 1 }, menuLeft: { axis: 'x', sign: -1 }, menuRight: { axis: 'x', sign: 1 } };
const REPEAT_DELAY = 400; // A direction held: ms before the second move, then between two moves
const REPEAT_INTERVAL = 130;
const ACROSS = 3; // A gadget aside of the direction is as far as one this many times further in the direction

const keysOf = (action) => Input.keysOf(action) ?? KEYS[action];

let owner = null;   // Main camera whose scene has the menu
let current = null; // Scene navigated during the last frame
let held = null;    // Gadget pressed with the confirm key, clicked when the key is released
let repeat = null;  // Direction held: {action, time of its next move}

/** What a scene keeps for its navigation */
export function navigationState() {
    return { focused: null, box: null, camera: null, frameId: 0 };
}

// Rectangle of a gadget in pixels of the camera (world and screen space gadgets can be mixed)
function boxOf(gadget, cam) {
    const { x, y } = gadget.position, { width, height } = gadget.dimensions;
    const start = gadget.space === 'screen' ? { x, y } : cam.worldToScreen({ x, y });
    const end = gadget.space === 'screen' ? { x: x + width, y: y + height } : cam.worldToScreen({ x: x + width, y: y + height });
    return { x: [start.x, end.x], y: [start.y, end.y] };
}
const center = ([start, end]) => (start + end) / 2;
const gap = (a, b) => Math.max(0, b[0] - a[1], a[0] - b[1]); // 0 when they overlap

// Gadgets that can be selected now: seen by the camera and not destroyed, [{gadget, box}]
function candidates(scene, cam) {
    const { width, height } = cam.dimensions;
    return scene._items.filter(({ el }) => el instanceof Gadget && el.focusable && Gadget.gadgets.includes(el))
        .map(({ el }) => ({ gadget: el, box: boxOf(el, cam) }))
        .filter(({ box }) => box.x[1] > 0 && box.x[0] < width && box.y[1] > 0 && box.y[0] < height);
}
const lowest = (list, score) => list.reduce((best, item) => best === null || score(item) < score(best) ? item : best, null);

// The nearest gadget in a direction: its center is beyond the edge of the selected one
function neighbour(list, from, { axis, sign }) {
    const other = axis === 'x' ? 'y' : 'x';
    const edge = from[axis][sign > 0 ? 1 : 0];
    return lowest(list.filter(({ box }) => (center(box[axis]) - edge) * sign > 0), ({ box }) =>
        gap(from[axis], box[axis]) + gap(from[other], box[other]) * ACROSS + Math.abs(center(box[other]) - center(from[other])) / 100);
}

function firstOf(scene, list) {
    return list.find(({ gadget }) => scene.firstFocus !== null && gadget.name === scene.firstFocus)
        ?? lowest(list, ({ box }) => box.y[0] + box.x[0] / 1000);
}

function drop() {
    if (held) held._release(false);
    held = null;
    repeat = null;
}

/** A scene is no longer shown (Project.closeScene...): its menu loses the keys and its highlight */
export function leaveMenu(scene) {
    if (current !== scene) return;
    drop();
    owner = current = null;
    Gadget._focus(null);
}

/**
 * One frame of the menus
 * @param {Camera} root - Main camera starting its frame
 * @param {object[]} scenes - Scenes with a navigation drawn by this camera and its child cameras, from the bottom to the
 *   top: [{scene, cam}]. Only the last one receives the keys, none under a modal scene (see Project.openScene).
 */
export function navigate(root, scenes) {
    for (const { scene } of scenes) {
        const state = scene._navigation;
        // The menu opens: not drawn during the previous frame
        if (scene.firstFocus !== null && (state.camera !== root || root._frameId - state.frameId > 1)) state.focused = state.box = null;
        state.camera = root;
        state.frameId = root._frameId;
    }
    const top = scenes.findLast(({ scene }) => !scene._blocked);
    if (!top) {
        if (owner === root) leaveMenu(current); // No menu any more
        return;
    }
    const { scene, cam } = top;
    const state = scene._navigation;
    if (current !== scene || owner !== root) drop();
    owner = root;
    current = scene;

    const list = candidates(scene, cam);
    let item = list.find(({ gadget }) => gadget === state.focused) ?? null;
    if (!item) { // The menu opens, or the selected gadget is gone: the nearest one to its place
        const { box } = state;
        item = box ? lowest(list, (other) => Math.hypot(center(other.box.x) - center(box.x), center(other.box.y) - center(box.y))) : firstOf(scene, list);
    }
    const hovered = Gadget._device === 'mouse' ? list.findLast(({ gadget }) => gadget.mouseOver) : undefined;
    const before = item;
    if (hovered) item = hovered;
    const select = (next) => {
        item = next;
        state.focused = next?.gadget ?? null;
        state.box = next?.box ?? state.box;
    };
    select(item);
    const moved = (from) => { if (item && item.gadget !== from?.gadget) scene.onFocus?.(item.gadget, scene); };
    // With the mouse, only the gadget under it is highlighted
    const highlight = () => Gadget._focus(item && (Gadget._device !== 'mouse' || item.gadget.mouseOver) ? item.gadget : null);
    highlight();
    if (hovered) moved(before);

    // The confirm key: pressed, then clicked when it is released over the same gadget, like a mouse button
    const confirm = keysOf('menuConfirm');
    const release = () => {
        const gadget = held;
        held = null;
        Input._consume(confirm);
        gadget._release(gadget === state.focused);
    };
    if (held && !Input.isDown(...confirm)) return release();
    const hidden = Gadget._device === 'mouse' && !item?.gadget.mouseOver; // The first key only shows the selection again
    const wake = (keys) => {
        Input._consume(keys);
        Gadget._device = 'keys';
        highlight();
    };
    if (item && Input.wasPressed(...confirm)) {
        wake(confirm);
        if (hidden) return;
        held = item.gadget;
        held._press();
        if (held && !Input.isDown(...confirm)) release(); // A press shorter than a frame
        return;
    }
    const cancel = keysOf('menuCancel');
    if (scene.onCancel && Input.wasPressed(...cancel)) {
        Input._consume(cancel);
        drop();
        scene.onCancel(scene);
        return;
    }
    if (!item) return;

    const now = performance.now();
    let action = Object.keys(DIRECTIONS).find((name) => Input.wasPressed(...keysOf(name)));
    if (action) repeat = { action, time: now + REPEAT_DELAY };
    else if (repeat && !Input.isDown(...keysOf(repeat.action))) repeat = null;
    else if (repeat && now >= repeat.time) {
        action = repeat.action;
        repeat.time = now + REPEAT_INTERVAL;
    }
    if (!action) return;
    if (hidden) return wake(keysOf(action));
    const next = neighbour(list.filter((other) => other !== item), item.box, DIRECTIONS[action]);
    if (!next) return; // Not consumed: the game can use it, e.g. left / right to change the selected option
    if (held) { held._release(false); held = null; }
    const from = item;
    select(next);
    wake(keysOf(action));
    moved(from);
}
