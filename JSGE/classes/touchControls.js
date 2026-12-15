/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Touch controls of a camera: round buttons and virtual sticks drawn over the camera, pressed with the fingers (or with
// the mouse when they are shown on a computer, to try them). They give input codes like the keys: a button its code
// ("TouchA"), the sticks "TouchLStickLeft"... (see Input). Positions are given from an anchor of the camera (a corner,
// an edge or the center) so that the controls stay at their place whatever the size of the camera.
import { Input } from "./input.js";
import { checkOpacity } from "./options.js";

// Anchor -> [x, y] part of the camera size
const ANCHORS = {
    'top-left': [0, 0], 'top': [0.5, 0], 'top-right': [1, 0],
    'left': [0, 0.5], 'center': [0.5, 0.5], 'right': [1, 0.5],
    'bottom-left': [0, 1], 'bottom': [0.5, 1], 'bottom-right': [1, 1],
};
const VISIBLE = ['auto', 'always', 'never'];
const MODES = ['floating', 'fixed'];
const HIT = 1.25;   // The touch area of a control is a bit larger than its drawing (a finger is not precise)
const KNOB = 0.45;  // Radius of the knob of a stick / radius of the stick
const STICK_CODES = {
    left: ['TouchLStickLeft', 'TouchLStickRight', 'TouchLStickUp', 'TouchLStickDown'],
    right: ['TouchRStickLeft', 'TouchRStickRight', 'TouchRStickUp', 'TouchRStickDown'],
};
const DEFAULTS = { visible: 'auto', opacity: 0.5 };
const BUTTON_DEFAULTS = { label: '', anchor: 'bottom-right', offset: { x: 80, y: 80 }, radius: 40, color: '#ffffff', visible: true };
const STICK_DEFAULTS = { mode: 'floating', offset: { x: 120, y: 120 }, radius: 60, color: '#ffffff', visible: true };
const STICK_ANCHORS = { left: 'bottom-left', right: 'bottom-right' };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Check a control and return it complete (default values filled in)
function checkControl(control, index) {
    const where = `Invalid touchControls.controls[${index}]`;
    if (!control || typeof control !== 'object' || Array.isArray(control)) throw new Error(`${where}, must be an object {type: "button" | "stick", ...}`);
    const { type, ...rest } = control;
    let keys, result;
    if (type === 'button') {
        keys = ['code', 'label', 'anchor', 'offset', 'radius', 'color', 'visible'];
        result = { type, code: rest.code, ...structuredClone(BUTTON_DEFAULTS), ...rest };
        if (typeof result.code !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(result.code))
            throw new Error(`${where}: code must be a name made of letters and digits ("TouchA")`);
        if (Object.values(STICK_CODES).flat().includes(result.code)) throw new Error(`${where}: the code "${result.code}" is a code of the sticks`);
        if (typeof result.label !== 'string') throw new Error(`${where}: label must be a string`);
    } else if (type === 'stick') {
        keys = ['side', 'mode', 'anchor', 'offset', 'radius', 'color', 'visible'];
        const side = rest.side ?? 'left';
        result = { type, side, ...structuredClone(STICK_DEFAULTS), anchor: STICK_ANCHORS[side], ...rest };
        if (!STICK_CODES[side]) throw new Error(`${where}: side must be "left" or "right"`);
        if (!MODES.includes(result.mode)) throw new Error(`${where}: mode must be "floating" or "fixed"`);
    } else {
        throw new Error(`${where}: type must be "button" or "stick"`);
    }
    const unknown = Object.keys(rest).find((key) => !keys.includes(key));
    if (unknown) throw new Error(`${where}: unknown key "${unknown}" (${keys.join(', ')})`);
    if (!ANCHORS[result.anchor]) throw new Error(`${where}: anchor must be one of ${Object.keys(ANCHORS).join(', ')}`);
    const { offset } = result;
    if (!offset || typeof offset !== 'object' || !Number.isFinite(offset.x) || !Number.isFinite(offset.y) || Object.keys(offset).length !== 2)
        throw new Error(`${where}: offset must be {x, y} (numbers)`);
    if (typeof result.radius !== 'number' || !(result.radius > 0) || result.radius === Infinity) throw new Error(`${where}: radius must be a number > 0`);
    if (typeof result.color !== 'string' || result.color.trim() === '') throw new Error(`${where}: color must be a CSS color`);
    if (typeof result.visible !== 'boolean') throw new Error(`${where}: visible must be a boolean`);
    result.offset = { x: offset.x, y: offset.y };
    return result;
}

// Named layouts (Camera.touchLayout): name -> checked config, a copy
const layouts = new Map();

/**
 * Touch controls of a camera (camera.touchControls): round buttons and virtual sticks. Made by the touchControls option
 * of the camera: {visible, opacity, controls: [...]}.
 */
class TouchControls {
    #camera;
    #visible = DEFAULTS.visible;
    #opacity = DEFAULTS.opacity;
    #controls = [];    // Complete controls (see checkControl), each with its state in #states
    #states = new Map(); // control -> state: button {pointers: Set}, stick {pointer, base, knob, vector}
    #pointers = new Map(); // Pointer id -> control it holds
    #touchAction = null;   // touch-action of the canvas before the controls were shown

    /** Internal use: made by the camera (camera.touchControls = {...}) */
    constructor(camera, config) {
        if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid touchControls, must be {visible, opacity, controls} or null');
        const { visible = DEFAULTS.visible, opacity = DEFAULTS.opacity, controls = [], ...unknown } = config;
        if (Object.keys(unknown).length) throw new Error(`Invalid touchControls, unknown key "${Object.keys(unknown)[0]}" (visible, opacity, controls)`);
        this.#camera = camera;
        this.visible = visible;
        this.opacity = opacity;
        this.controls = controls;
    }

    /** "auto": shown on the touch screens only (default), "always": also on a computer (the mouse presses them), "never" */
    get visible() { return this.#visible; }
    set visible(value) {
        if (!VISIBLE.includes(value)) throw new Error('Invalid touchControls visible, must be "auto", "always" or "never"');
        if (value === this.#visible) return;
        this.#visible = value;
        if (!this._shown) this._releaseAll();
    }
    /** Opacity of the controls, 0 to 1 (default 0.5, a value out of range is clamped, with a warning). A pressed control is drawn more opaque. */
    get opacity() { return this.#opacity; }
    set opacity(value) {
        this.#opacity = checkOpacity(value, 'touchControls');
    }
    /**
     * The controls (copies, default values filled in). Set: replaces every control.
     * A button: {type: "button", code, label, anchor, offset, radius, color, visible}.
     * A stick: {type: "stick", side: "left" | "right", mode: "floating" | "fixed", anchor, offset, radius, color, visible}.
     */
    get controls() { return this.#controls.map((control) => structuredClone(control)); }
    set controls(list) {
        if (!Array.isArray(list)) throw new Error('Invalid touchControls controls, must be an array');
        const controls = list.map(checkControl);
        const codes = new Set(), sides = new Set();
        for (const control of controls) {
            const [set, id] = control.type === 'button' ? [codes, control.code] : [sides, control.side];
            if (set.has(id)) throw new Error(control.type === 'button' ? `Invalid touchControls: two buttons have the code "${id}"` : `Invalid touchControls: two sticks on the side "${id}"`);
            set.add(id);
        }
        this._releaseAll();
        this.#controls = controls;
        this.#states = new Map(controls.map((control) => [control, control.type === 'button' ? { pointers: new Set() } :
            { pointer: null, base: null, knob: null, vector: { x: 0, y: 0 }, down: new Set() }]));
    }
    /**
     * Show or hide one control (a hidden control does not react)
     * @param {string} id - Code of a button ("TouchA") or side of a stick ("left", "right")
     * @param {boolean} visible
     */
    setVisible(id, visible) {
        if (typeof visible !== 'boolean') throw new Error('touchControls.setVisible: visible must be a boolean');
        const control = this.#find(id);
        if (!control) throw new Error(`touchControls.setVisible: no button with the code "${id}" and no stick on the side "${id}"`);
        control.visible = visible;
        if (!visible) this.#releaseControl(control);
    }
    /** Center of a control in the camera {x, y} (a floating stick: its place at rest), null when there is no such control */
    positionOf(id) {
        const control = this.#find(id);
        return control ? this.#home(control) : null;
    }
    /** Shown now: visible "always", or "auto" on a touch screen */
    get shown() { return this._shown; }

    /** Export: the values that differ from the defaults */
    toJSON() {
        const json = {};
        if (this.#visible !== DEFAULTS.visible) json.visible = this.#visible;
        if (this.#opacity !== DEFAULTS.opacity) json.opacity = this.#opacity;
        json.controls = this.#controls.map((control) => {
            const defaults = control.type === 'button' ? BUTTON_DEFAULTS : { ...STICK_DEFAULTS, side: 'left', anchor: STICK_ANCHORS[control.side] };
            const out = { type: control.type };
            for (const [key, value] of Object.entries(control)) if (key !== 'type' && !same(value, defaults[key])) out[key] = structuredClone(value);
            return out;
        });
        return json;
    }

    // ---- Internal use (Input, Camera, Scene, Project)
    /** Check a config {visible, opacity, controls}: an error naming where it is, a config without the default values */
    static _check(config, where) {
        try {
            return new TouchControls(null, config).toJSON();
        } catch (error) {
            throw new Error(`${where}: ${error.message}`);
        }
    }
    /** A value of camera.touchControls / scene.touchControls: a registered layout name or a config (checked) */
    static _checkValue(value, where) {
        if (typeof value === 'string') {
            if (!layouts.has(value)) throw new Error(`${where}: no touch layout named "${value}" (see Camera.touchLayout)`);
            return value;
        }
        return TouchControls._check(value, where);
    }
    /** Named layouts (Camera.touchLayout) */
    static _setLayout(name, config) {
        if (config === null) return layouts.delete(name);
        layouts.set(name, config);
        return true;
    }
    static _layout(name) { return layouts.has(name) ? structuredClone(layouts.get(name)) : null; }
    static _layoutNames() { return [...layouts.keys()]; }
    get _shown() {
        return this.#visible === 'always' || (this.#visible === 'auto' && Input._touchScreen);
    }
    /** Codes given by the controls */
    _hasCode(code) {
        return this.#controls.some((control) => control.type === 'button' ? control.code === code : STICK_CODES[control.side].includes(code));
    }
    /** Value of a code 0..1, null when no control gives it */
    _value(code) {
        for (const control of this.#controls) {
            const state = this.#states.get(control);
            if (control.type === 'button') {
                if (control.code === code) return state.pointers.size ? 1 : 0;
            } else {
                const i = STICK_CODES[control.side].indexOf(code);
                if (i >= 0) return Math.max(0, [-state.vector.x, state.vector.x, -state.vector.y, state.vector.y][i]);
            }
        }
        return null;
    }
    /** Position of a stick {x, y} (dead zone applied), null without such a stick */
    _stick(side) {
        const control = this.#controls.find((other) => other.type === 'stick' && other.side === side);
        return control ? { ...this.#states.get(control).vector } : null;
    }
    /** Position of a pointer event in the camera, null outside of its canvas */
    _local(e) {
        const cam = this.#camera;
        const rect = cam.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const origin = cam.canvasPosition;
        return {
            x: (e.clientX - rect.left) * (cam.canvas.width / rect.width) - origin.x,
            y: (e.clientY - rect.top) * (cam.canvas.height / rect.height) - origin.y,
        };
    }
    /** A finger (or the mouse) is put down: true when a control takes it (it is then not a MouseLeft) */
    _pointerDown(id, point) {
        if (!this._shown || !point) return false;
        const { width, height } = this.#camera.dimensions;
        if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) return false;
        const visible = this.#controls.filter((control) => control.visible);
        // A button first (over a floating stick zone), the last one drawn on top
        for (const control of [...visible].reverse()) {
            if (control.type !== 'button') continue;
            const home = this.#home(control);
            if (Math.hypot(point.x - home.x, point.y - home.y) > control.radius * HIT) continue;
            const state = this.#states.get(control);
            if (!state.pointers.size) Input._virtual(control.code, true);
            state.pointers.add(id);
            this.#pointers.set(id, control);
            return true;
        }
        const sticks = visible.filter((control) => control.type === 'stick');
        for (const control of sticks) {
            const state = this.#states.get(control);
            if (state.pointer !== null) continue;
            const home = this.#home(control);
            if (control.mode === 'fixed') {
                if (Math.hypot(point.x - home.x, point.y - home.y) > control.radius * HIT) continue;
                state.base = home;
            } else {
                // Floating: the whole camera for one stick, its half with two sticks
                const both = sticks.length > 1;
                if (both && (control.side === 'left') !== (point.x < width / 2)) continue;
                state.base = { x: point.x, y: point.y };
            }
            state.pointer = id;
            this.#pointers.set(id, control);
            this.#moveStick(control, point);
            return true;
        }
        return false;
    }
    /** A pointer held by a control moved */
    _pointerMove(id, point) {
        const control = this.#pointers.get(id);
        if (control?.type === 'stick' && point) this.#moveStick(control, point);
    }
    /** A pointer held by a control is lifted */
    _pointerUp(id) {
        const control = this.#pointers.get(id);
        if (!control) return;
        this.#pointers.delete(id);
        const state = this.#states.get(control);
        if (control.type === 'button') {
            state.pointers.delete(id);
            if (!state.pointers.size) Input._virtual(control.code, false);
        } else if (state.pointer === id) {
            this.#resetStick(control);
        }
    }
    /** Does this pointer belong to a control */
    _holds(id) { return this.#pointers.has(id); }
    /** Release every control (focus lost, controls hidden or replaced) */
    _releaseAll() {
        this.#controls.forEach((control) => this.#releaseControl(control));
    }
    /** Draw the controls on the camera (internal use: end of the camera frame) */
    _draw(ctx) {
        const canvas = this.#camera.canvas;
        if (this.#touchAction === null) { // The browser must not scroll or zoom the page under the fingers
            this.#touchAction = canvas.style.touchAction;
            canvas.style.touchAction = 'none';
        }
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const control of this.#controls) {
            if (!control.visible) continue;
            const state = this.#states.get(control);
            ctx.fillStyle = ctx.strokeStyle = control.color;
            ctx.lineWidth = Math.max(2, control.radius / 15);
            if (control.type === 'button') {
                const { x, y } = this.#home(control);
                const pressed = state.pointers.size > 0;
                ctx.globalAlpha = this.#opacity * (pressed ? 0.8 : 0.35);
                circle(ctx, x, y, control.radius, true);
                ctx.globalAlpha = Math.min(1, this.#opacity * (pressed ? 1.6 : 1.2));
                circle(ctx, x, y, control.radius, false);
                if (control.label) {
                    ctx.font = `bold ${Math.round(control.radius * 0.8)}px sans-serif`;
                    ctx.fillText(control.label, x, y + control.radius * 0.05);
                }
            } else {
                const held = state.pointer !== null;
                const base = held ? state.base : this.#home(control);
                const knob = held ? { x: base.x + state.knob.x, y: base.y + state.knob.y } : base;
                ctx.globalAlpha = this.#opacity * (held ? 0.35 : 0.2);
                circle(ctx, base.x, base.y, control.radius, true);
                ctx.globalAlpha = Math.min(1, this.#opacity * (held ? 1.2 : 0.8));
                circle(ctx, base.x, base.y, control.radius, false);
                ctx.globalAlpha = Math.min(1, this.#opacity * (held ? 1.6 : 1));
                circle(ctx, knob.x, knob.y, control.radius * KNOB, true);
            }
        }
        ctx.restore();
    }
    /** The controls are no longer drawn (hidden): the canvas gets its touch-action back */
    _hidden() {
        if (this.#touchAction === null) return;
        this.#camera.canvas.style.touchAction = this.#touchAction;
        this.#touchAction = null;
    }

    #find(id) {
        return this.#controls.find((control) => control.type === 'button' ? control.code === id : control.side === id);
    }
    // Center of a control in the camera (a floating stick: its place at rest)
    #home(control) {
        const { width, height } = this.#camera.dimensions;
        const [ax, ay] = ANCHORS[control.anchor];
        const along = (part, size, offset) => part === 0 ? offset : part === 1 ? size - offset : size * part + offset;
        return { x: along(ax, width, control.offset.x), y: along(ay, height, control.offset.y) };
    }
    #moveStick(control, point) {
        const state = this.#states.get(control);
        let dx = point.x - state.base.x, dy = point.y - state.base.y;
        const length = Math.hypot(dx, dy);
        if (length > control.radius) { dx *= control.radius / length; dy *= control.radius / length; }
        state.knob = { x: dx, y: dy };
        // Same dead zone and threshold as the gamepad sticks: the strength goes from 0 (dead zone) to 1 (edge)
        const deadzone = Input.deadzone;
        const clamped = Math.min(length, control.radius);
        const ratio = clamped / control.radius;
        const strength = ratio <= deadzone ? 0 : (ratio - deadzone) / (1 - deadzone);
        state.vector = strength ? { x: dx / clamped * strength, y: dy / clamped * strength } : { x: 0, y: 0 };
        this.#updateStickCodes(control);
    }
    #updateStickCodes(control) {
        const state = this.#states.get(control);
        const { x, y } = state.vector;
        const threshold = Input.padThreshold;
        [-x, x, -y, y].forEach((value, i) => {
            const code = STICK_CODES[control.side][i];
            const down = value >= threshold;
            if (down === state.down.has(code)) return;
            if (down) state.down.add(code); else state.down.delete(code);
            Input._virtual(code, down);
        });
    }
    #resetStick(control) {
        const state = this.#states.get(control);
        if (state.pointer !== null) this.#pointers.delete(state.pointer);
        state.pointer = null;
        state.base = state.knob = null;
        state.vector = { x: 0, y: 0 };
        this.#updateStickCodes(control);
    }
    #releaseControl(control) {
        const state = this.#states.get(control);
        if (!state) return;
        if (control.type === 'button') {
            state.pointers.forEach((id) => this.#pointers.delete(id));
            if (state.pointers.size) Input._virtual(control.code, false);
            state.pointers.clear();
        } else {
            this.#resetStick(control);
        }
    }
}

function circle(ctx, x, y, radius, fill) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (fill) ctx.fill(); else ctx.stroke();
}

export { TouchControls, STICK_CODES as TOUCH_STICK_CODES };
