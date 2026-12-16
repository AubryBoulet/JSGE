/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Inputs: keyboard keys, mouse buttons (and touches), mouse wheel, gamepads, touch controls, read once per game frame.
// The events only collect what happens: at the start of each game frame (Input._frame, called by the camera) the keys
// pressed and released since the previous frame become the ones of this frame. A press shorter than a frame is not
// missed, and it is seen during one frame only.
// Keys are KeyboardEvent.code values ("KeyA", "Space", "ArrowUp"...): the physical key, whatever the keyboard layout.
// Actions are names bound to several keys / buttons (Input.bind): an action is down when one of its keys is.
// Gamepads have no button events: they are polled at the start of each game frame (navigator.getGamepads). Their
// buttons are named by position ("PadSouth" is the bottom face button: A on Xbox, Cross on PlayStation, B on Nintendo),
// the sticks also act as buttons ("PadLStickLeft"...). Each gamepad keeps its own state (index of the browser), the
// codes without index merge all of them.
// Players (Input.player(1) to Input.player(4)): each one reads the gamepad given to it, with the same methods as
// Input. The gamepads go to the players in the order they are connected; a disconnected gamepad keeps its player, the
// same gamepad (same id) takes it back when it comes again. The keyboard, the mouse, the touch controls and the gestures
// are player 1's (player.keyboard); a player can have its own bindings (player.bind), whose keys always count for it.
// Touch controls (camera.touchControls) give their codes ("TouchA", "TouchLStickLeft"...) through Input._virtual: a
// finger on a control is not a MouseLeft.
// Gestures (tap, double tap, swipe) of a finger or of the mouse left button over a camera give codes pressed during one
// frame ("Tap", "SwipeLeft"...) and their details (Input.gesture: camera, start and end in its world). A camera with
// touch controls gives no gesture, whether they are shown or not (touch controls OR gestures: the same on every device).

// Names of the mouse buttons (MouseEvent.button) and their bit in MouseEvent.buttons
const MOUSE_BUTTONS = ['MouseLeft', 'MouseMiddle', 'MouseRight', 'MouseBack', 'MouseForward'];
const MOUSE_BITS = [1, 4, 2, 8, 16];
// Keys whose default action of the browser (page scrolling) is prevented by default
const DEFAULT_PREVENTED = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
// Size of a wheel "line" in pixels (WheelEvent.deltaMode 1)
const WHEEL_LINE = 16;
// A camera that has not started a frame for this long (ms) is no longer the clock of the inputs
const CLOCK_TIMEOUT = 1000;
// Buttons of the standard gamepad layout, by index (https://w3c.github.io/gamepad/#remapping)
const PAD_BUTTONS = ['PadSouth', 'PadEast', 'PadWest', 'PadNorth', 'PadL1', 'PadR1', 'PadL2', 'PadR2', 'PadSelect', 'PadStart',
    'PadL3', 'PadR3', 'PadUp', 'PadDown', 'PadLeft', 'PadRight', 'PadHome'];
const PAD_TRIGGERS = [6, 7]; // Analog buttons: down from Input.padThreshold
// Sticks: axes [x, y] (y > 0: down) and their directions as buttons
const PAD_STICKS = {
    left: { axes: [0, 1], codes: ['PadLStickLeft', 'PadLStickRight', 'PadLStickUp', 'PadLStickDown'] },
    right: { axes: [2, 3], codes: ['PadRStickLeft', 'PadRStickRight', 'PadRStickUp', 'PadRStickDown'] },
};
const PAD_CODES = [...PAD_BUTTONS, ...PAD_STICKS.left.codes, ...PAD_STICKS.right.codes];
const GESTURE_CODES = { tap: 'Tap', doubletap: 'DoubleTap', left: 'SwipeLeft', right: 'SwipeRight', up: 'SwipeUp', down: 'SwipeDown' };
const GESTURE_DEFAULTS = { mouse: true, swipeDistance: 30, tapDistance: 10, tapDuration: 300, doubleTapDelay: 300 };
const MAX_PLAYERS = 4;

function checkRatio(value, where) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 1)) throw new Error(`${where} must be a number between 0 and 1`);
    return value;
}
function checkCallback(value, where) {
    if (value !== null && typeof value !== 'function') throw new Error(`${where} must be a function or null`);
    return value;
}
// Radial dead zone: a stick inside it is at rest, outside the length goes again from 0 to 1
function deadzoned(x, y, deadzone) {
    const length = Math.hypot(x, y);
    if (length <= deadzone || length === 0) return { x: 0, y: 0 };
    const scale = Math.min(1, (length - deadzone) / (1 - deadzone)) / length;
    return { x: x * scale, y: y * scale };
}
function browserPads() {
    try {
        return typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()] : [];
    } catch {
        return []; // Not allowed (insecure context, permissions policy)
    }
}

function checkCodes(codes, where) {
    if (typeof codes === 'string') codes = [codes];
    if (!Array.isArray(codes) || !codes.every((code) => typeof code === 'string' && code !== ''))
        throw new Error(`${where}: keys must be a key name or an array of key names ("Space", "KeyA", "MouseLeft"...)`);
    return [...new Set(codes)];
}

function isEditable(target) {
    return !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/**
 * Keyboard, mouse buttons and wheel, gamepads, read once per game frame. Static class: Input.isDown("ArrowLeft"),
 * Input.wasPressed("jump")... The mouse position is given by the cameras (camera.worldMousePosition).
 */
class Input {
    static #listening = false;
    static #down = new Set();            // Keys and buttons held now
    static #collectedPressed = new Set(); // Pressed / released since the start of the current frame
    static #collectedReleased = new Set();
    static #pressed = new Set();          // Pressed / released during the current frame
    static #released = new Set();
    static #collectedWheel = { x: 0, y: 0 };
    static #wheel = { x: 0, y: 0 };
    static #touches = new Set();         // Touch / pen pointers down (any of them makes MouseLeft down)
    static #bindings = new Map();        // Action -> [codes]
    static #prevented = new Set(DEFAULT_PREVENTED);
    static #clock = null;                // Camera whose frames are the frames of the inputs
    static #clockTime = 0;
    static #pads = new Map();            // Gamepad index -> its state (see #readPad)
    static #padIgnored = new Set();      // Pad codes held when the focus was lost: not pressed again until released
    static #deadzone = 0.15;
    static #padThreshold = 0.5;
    static #onGamepadConnected = null;
    static #onGamepadDisconnected = null;
    static #touchLayers = () => [];      // Touch controls of the cameras (set by Camera: Input._setTouchLayers)
    static #claimed = new Map();         // Pointer id -> touch controls holding it
    static #touchScreen = null;          // A touch screen is used (null: not known yet, see _touchScreen)
    static #cameras = () => [];          // The cameras (set by Camera: Input._setCameras), for the gestures
    static #tracked = new Map();         // Pointer id -> gesture in progress { camera, x, y (client), time, swiped }
    static #lastTap = null;              // { camera, x, y, time } of the last tap (double tap)
    static #collectedGestures = [];
    static #gestures = [];               // Gestures of the current frame
    static #gestureOptions = { ...GESTURE_DEFAULTS };
    // Players: { padId (gamepad kept, null: none), padIndex (connected: its browser index, else null), bindings, keyboard, view }
    static #slots = Array.from({ length: MAX_PLAYERS }, (_, i) => ({ padId: null, padIndex: null, bindings: new Map(), keyboard: i === 0, view: null }));

    // The object of a player (see Input.player): the reading methods of Input, for its gamepad (and its keys)
    static #Player = class {
        #slot;
        #number;
        constructor(slot, number) { this.#slot = slot; this.#number = number; }
        /** Number of the player, 1 to 4 */
        get number() { return this.#number; }
        /** Its gamepad is connected */
        get connected() { return this.#slot.padIndex !== null; }
        /** Its gamepad {index, id, standard, vibration, player}, null when it has none connected */
        get gamepad() {
            const pad = Input.#slotPad(this.#slot);
            return pad ? Input.#padInfo(pad) : null;
        }
        /** Index of its gamepad (Input.gamepads), null: none. Set it to give it another gamepad (taken from its player), null to free it */
        get pad() { return this.#slot.padIndex; }
        set pad(index) { Input.#assign(this.#slot, index); }
        /** The keyboard, the mouse, the touch controls and the gestures count for this player (default: player 1 only) */
        get keyboard() { return this.#slot.keyboard; }
        set keyboard(value) {
            if (typeof value !== 'boolean') throw new Error('Input.player().keyboard must be a boolean');
            this.#slot.keyboard = value;
        }
        /** Actions of this player only, replacing the actions of Input for it: their keys always count for it */
        bind(action, codes) {
            if (typeof action !== 'string' || action === '') throw new Error('Input.player().bind: the action must be a non-empty string');
            this.#slot.bindings.set(action, checkCodes(codes, `Input.player(${this.#number}).bind("${action}")`));
        }
        /** Remove an action of this player (the action of Input is used again) */
        unbind(action) { this.#slot.bindings.delete(action); }
        /** Keys of an action of this player (a copy), null if it has none of its own */
        keysOf(action) {
            const codes = this.#slot.bindings.get(action);
            return codes ? [...codes] : null;
        }
        /** See Input.isDown: its gamepad, its own keys, the keyboard... when keyboard is true */
        isDown(...names) { return Input.#playerHas(this.#slot, names, 'down', 'isDown'); }
        /** See Input.wasPressed */
        wasPressed(...names) { return Input.#playerHas(this.#slot, names, 'pressed', 'wasPressed'); }
        /** See Input.wasReleased */
        wasReleased(...names) { return Input.#playerHas(this.#slot, names, 'released', 'wasReleased'); }
        /** See Input.value */
        value(name) { return Input.#playerValue(this.#slot, name); }
        /** See Input.axis */
        axis(negative, positive) { return this.value(positive) - this.value(negative); }
        /** See Input.stick: its gamepad (and the touch sticks when keyboard is true) */
        stick(name = 'left') {
            Input.#listen();
            if (!PAD_STICKS[name]) throw new Error('Input.player().stick: the stick must be "left" or "right"');
            let best = Input.#slotPad(this.#slot)?.sticks[name] ?? { x: 0, y: 0 };
            if (this.#slot.keyboard) {
                for (const layer of Input.#touchLayers()) {
                    const stick = layer._stick(name);
                    if (stick && Math.hypot(stick.x, stick.y) > Math.hypot(best.x, best.y)) best = stick;
                }
            }
            return { x: best.x, y: best.y };
        }
        /** See Input.vibrate: its gamepad. Returns 1 when it was asked to vibrate, else 0 */
        vibrate(options) { return this.#slot.padIndex === null ? 0 : Input.vibrate(options, this.#slot.padIndex); }
        /** Stop the vibration of its gamepad */
        stopVibration() { if (this.#slot.padIndex !== null) Input.stopVibration(this.#slot.padIndex); }
    };

    constructor() {
        throw new Error('Input is a static class: use Input.isDown(), Input.wasPressed()...');
    }

    /**
     * A key, a button or an action is held (one of them)
     * @param {...string} names - Key codes ("KeyA", "Space", "ArrowUp"), mouse buttons ("MouseLeft", "MouseMiddle",
     * "MouseRight", "MouseBack", "MouseForward"), gamepad buttons ("PadSouth", "PadEast", "PadWest", "PadNorth", "PadL1",
     * "PadR1", "PadL2", "PadR2", "PadSelect", "PadStart", "PadL3", "PadR3", "PadUp", "PadDown", "PadLeft", "PadRight",
     * "PadHome", "PadLStickLeft" / Right / Up / Down, "PadRStickLeft"...: any gamepad), touch controls (the code of a
     * button "TouchA", "TouchLStickLeft" / Right / Up / Down, "TouchRStickLeft"...: see camera.touchControls) or action
     * names (see bind)
     * @returns {boolean}
     */
    static isDown(...names) {
        Input.#listen();
        return Input.#codes(names, 'isDown').some((code) => Input.#down.has(code));
    }
    /**
     * A key, a button or an action was pressed during the current frame (one of them): true during one frame only,
     * even for a press shorter than a frame. Auto-repeat of a held key is not a press.
     * Wheel: "WheelUp", "WheelDown", "WheelLeft", "WheelRight" are pressed during the frame the wheel turned.
     * Gestures: "Tap", "DoubleTap", "SwipeLeft", "SwipeRight", "SwipeUp", "SwipeDown" too (see gesture).
     * @param {...string} names - Key codes, mouse buttons, wheel directions or action names (see isDown)
     * @returns {boolean}
     */
    static wasPressed(...names) {
        Input.#listen();
        return Input.#codes(names, 'wasPressed').some((code) => Input.#pressed.has(code));
    }
    /**
     * A key, a button or an action was released during the current frame (one of them)
     * @param {...string} names - Key codes, mouse buttons or action names (see isDown)
     * @returns {boolean}
     */
    static wasReleased(...names) {
        Input.#listen();
        return Input.#codes(names, 'wasReleased').some((code) => Input.#released.has(code));
    }

    /**
     * Bind an action to keys / buttons: the action can then be used instead of the keys (isDown("jump")).
     * Binding an action again replaces its keys.
     * @param {string} action - Name of the action
     * @param {string|string[]} codes - Key codes, mouse buttons or wheel directions
     */
    static bind(action, codes) {
        if (typeof action !== 'string' || action === '') throw new Error('Input.bind: the action must be a non-empty string');
        Input.#bindings.set(action, checkCodes(codes, `Input.bind("${action}")`));
    }
    /** Remove an action */
    static unbind(action) {
        Input.#bindings.delete(action);
    }
    /** Keys of an action (a copy), null if it is not bound */
    static keysOf(action) {
        const codes = Input.#bindings.get(action);
        return codes ? [...codes] : null;
    }

    /** Keys handled by the engine (internal use: menus): no longer pressed nor released during this frame, for every player */
    static _consume(codes) {
        const sets = [Input.#pressed, Input.#released];
        for (const pad of Input.#pads.values()) sets.push(pad.pressed, pad.released);
        sets.forEach((set) => codes.forEach((code) => set.delete(code)));
    }

    /** Validate actions {action: [codes]} (internal use: Project), returns a clean copy */
    static _checkBindings(bindings, where) {
        if (bindings === null || typeof bindings !== 'object' || Array.isArray(bindings))
            throw new Error(`${where}: must be an object {action: [keys]}`);
        const clean = {};
        for (const [action, codes] of Object.entries(bindings)) {
            if (action === '') throw new Error(`${where}: an action name cannot be empty`);
            clean[action] = checkCodes(codes, `${where}.${action}`);
        }
        return clean;
    }

    /**
     * Start of a game frame (internal use: called by the cameras when they start a new frame). The first camera that
     * draws is the clock of the inputs; another one takes its place when it stops drawing frames.
     */
    static _frame(camera) {
        Input.#listen();
        const now = performance.now();
        if (Input.#clock !== camera) {
            if (Input.#clock !== null && now >= Input.#clockTime && now - Input.#clockTime < CLOCK_TIMEOUT) return;
            Input.#clock = camera;
        }
        Input.#clockTime = now;
        const changes = Input.#pollPads();
        Input.#pressed = Input.#collectedPressed;
        Input.#released = Input.#collectedReleased;
        Input.#collectedPressed = new Set();
        Input.#collectedReleased = new Set();
        Input.#wheel = Input.#collectedWheel;
        Input.#collectedWheel = { x: 0, y: 0 };
        Input.#gestures = Input.#collectedGestures;
        Input.#collectedGestures = [];
        // After the swap: the callbacks can read the inputs of this frame
        changes.forEach(([connected, info]) => {
            const callback = connected ? Input.#onGamepadConnected : Input.#onGamepadDisconnected;
            if (callback) callback(info);
        });
    }

    // ---- Gamepads
    // Read the gamepads of the browser, update their state and the merged pad codes. Returns the connections and
    // disconnections [[connected, info]] (the callbacks are called once the frame inputs are ready).
    static #pollPads() {
        const changes = [];
        const seen = new Set();
        for (const gamepad of browserPads()) {
            if (!gamepad || !gamepad.connected) continue;
            seen.add(gamepad.index);
            let pad = Input.#pads.get(gamepad.index);
            if (pad && pad.id !== gamepad.id) { // Another gamepad took the index
                changes.push([false, Input.#padInfo(pad)]);
                Input.#padGone(pad);
                pad = null;
            }
            if (!pad) {
                pad = { index: gamepad.index, id: gamepad.id, standard: gamepad.mapping === 'standard', vibration: false,
                    values: new Map(), sticks: {}, down: new Set(), pressed: new Set(), released: new Set(), ignored: new Set() };
                Input.#pads.set(gamepad.index, pad);
                Input.#padCame(pad);
                changes.push([true, null, pad]);
            }
            Input.#readPad(pad, gamepad);
        }
        for (const [index, pad] of Input.#pads) {
            if (seen.has(index)) continue;
            changes.push([false, Input.#padInfo(pad)]); // With its player
            Input.#padGone(pad);
        }
        // Merged codes: down when one gamepad holds them
        for (const code of PAD_CODES) {
            let held = false;
            for (const pad of Input.#pads.values()) if (pad.down.has(code)) { held = true; break; }
            if (!held) Input.#padIgnored.delete(code);
            if (held && !Input.#padIgnored.has(code)) Input.#press(code); else Input.#release(code);
        }
        // Infos of the new gamepads once read (vibration known)
        return changes.map(([connected, info, pad]) => [connected, info ?? Input.#padInfo(pad)]);
    }
    static #readPad(pad, gamepad) {
        const threshold = Input.#padThreshold;
        const down = new Set();
        pad.vibration = !!(gamepad.vibrationActuator || gamepad.hapticActuators?.length);
        const buttons = gamepad.buttons ?? [];
        PAD_BUTTONS.forEach((code, i) => {
            const button = buttons[i];
            if (!button) return pad.values.set(code, 0);
            const value = typeof button === 'number' ? button : (button.value || (button.pressed ? 1 : 0));
            pad.values.set(code, value);
            if (PAD_TRIGGERS.includes(i) ? value >= threshold : (button.pressed ?? value >= threshold)) down.add(code);
        });
        const axes = gamepad.axes ?? [];
        for (const [name, stick] of Object.entries(PAD_STICKS)) {
            const { x, y } = deadzoned(axes[stick.axes[0]] || 0, axes[stick.axes[1]] || 0, Input.#deadzone);
            pad.sticks[name] = { x, y };
            [-x, x, -y, y].forEach((value, i) => {
                const code = stick.codes[i];
                pad.values.set(code, Math.max(0, value));
                if (value >= threshold) down.add(code);
            });
        }
        // Held when the focus was lost: not pressed again until released
        for (const code of pad.ignored) if (down.has(code)) down.delete(code); else pad.ignored.delete(code);
        pad.pressed = new Set([...down].filter((code) => !pad.down.has(code)));
        pad.released = new Set([...pad.down].filter((code) => !down.has(code)));
        pad.down = down;
    }
    static #padInfo(pad) {
        const slot = Input.#slots.findIndex((s) => s.padIndex === pad.index);
        return { index: pad.index, id: pad.id, standard: pad.standard, vibration: pad.vibration, player: slot < 0 ? null : slot + 1 };
    }
    // ---- Players
    // A gamepad connected: back to the player that had it (same id, disconnected), else to the first player without one
    static #padCame(pad) {
        const slot = Input.#slots.find((s) => s.padIndex === null && s.padId === pad.id) ?? Input.#slots.find((s) => s.padId === null);
        if (slot) { slot.padId = pad.id; slot.padIndex = pad.index; }
    }
    // A gamepad disconnected: its player keeps it (padId) until another one is given to it
    static #padGone(pad) {
        Input.#pads.delete(pad.index);
        for (const slot of Input.#slots) if (slot.padIndex === pad.index) slot.padIndex = null;
    }
    static #slotPad(slot) {
        return slot.padIndex === null ? null : Input.#pads.get(slot.padIndex) ?? null;
    }
    // Give a connected gamepad to a player (taken from its player), or none (null)
    static #assign(slot, index) {
        Input.#listen();
        if (index === null) { slot.padId = null; slot.padIndex = null; return; }
        if (!Number.isInteger(index) || index < 0) throw new Error('Input.player().pad must be the index of a gamepad (Input.gamepads) or null');
        const pad = Input.#pads.get(index);
        if (!pad) throw new Error(`Input.player().pad: no gamepad connected at index ${index}`);
        for (const other of Input.#slots) if (other !== slot && other.padIndex === index) { other.padId = null; other.padIndex = null; }
        slot.padId = pad.id;
        slot.padIndex = index;
    }
    // Codes of names for a player: [code, own] (own: from its own bindings, always its)
    static #playerCodes(slot, names, where) {
        const codes = [];
        for (const name of names) {
            if (typeof name !== 'string') throw new Error(`Input.player().${where}: names must be strings (keys, buttons or actions)`);
            const own = slot.bindings.get(name);
            if (own) { own.forEach((code) => codes.push([code, true])); continue; }
            const bound = Input.#bindings.get(name);
            if (bound) bound.forEach((code) => codes.push([code, false])); else codes.push([name, false]);
        }
        return codes;
    }
    static #playerHas(slot, names, kind, where) {
        Input.#listen();
        const pad = Input.#slotPad(slot);
        const global = kind === 'down' ? Input.#down : kind === 'pressed' ? Input.#pressed : Input.#released;
        return Input.#playerCodes(slot, names, where).some(([code, own]) => PAD_CODES.includes(code)
            ? !!pad && pad[kind].has(code)
            : (own || slot.keyboard) && global.has(code));
    }
    static #playerValue(slot, name) {
        Input.#listen();
        const pad = Input.#slotPad(slot);
        let best = 0;
        for (const [code, own] of Input.#playerCodes(slot, [name], 'value')) {
            if (PAD_CODES.includes(code)) {
                if (pad) best = Math.max(best, pad.values.get(code) ?? 0);
            } else if (own || slot.keyboard) {
                let touch = null;
                for (const layer of Input.#touchLayers()) {
                    const value = layer._value(code);
                    if (value !== null) touch = Math.max(touch ?? 0, value);
                }
                best = Math.max(best, touch ?? (Input.#down.has(code) ? 1 : 0));
            }
        }
        return best;
    }
    /**
     * A player, 1 to 4: the methods of Input (isDown, wasPressed, wasReleased, value, axis, stick, vibrate...) for its
     * gamepad only, and its keys. The gamepads go to the players in the order they are connected (see player.pad).
     * @param {number} number - 1 to 4
     */
    static player(number) {
        if (!Number.isInteger(number) || number < 1 || number > MAX_PLAYERS) throw new Error(`Input.player: the player must be 1 to ${MAX_PLAYERS}`);
        Input.#listen();
        const slot = Input.#slots[number - 1];
        slot.view ??= new Input.#Player(slot, number);
        return slot.view;
    }
    /** The 4 players (see Input.player) */
    static get players() { return Input.#slots.map((_, i) => Input.player(i + 1)); }
    static #padsOf(pad, where) {
        if (pad === undefined) return [...Input.#pads.values()];
        if (!Number.isInteger(pad) || pad < 0) throw new Error(`${where}: the gamepad must be an index (0, 1...)`);
        return Input.#pads.has(pad) ? [Input.#pads.get(pad)] : [];
    }

    /**
     * Value of a key, a button or an action between 0 and 1: analog for the gamepad triggers ("PadL2", "PadR2") and
     * the stick directions ("PadLStickLeft"..., "TouchLStickLeft"...), 0 or 1 for the other keys and buttons. An action gives the highest
     * value of its keys.
     * @param {string} name - Key code, button or action
     * @param {number} [pad] - Index of a gamepad (Input.gamepads): only its value. Every gamepad, key and touch control by default
     * @returns {number}
     */
    static value(name, pad) {
        Input.#listen();
        const pads = Input.#padsOf(pad, 'Input.value');
        let best = 0;
        for (const code of Input.#codes([name], 'value')) {
            if (PAD_CODES.includes(code)) {
                for (const state of pads) best = Math.max(best, state.values.get(code) ?? 0);
            } else if (pad === undefined) {
                let touch = null;
                for (const layer of Input.#touchLayers()) {
                    const value = layer._value(code);
                    if (value !== null) touch = Math.max(touch ?? 0, value);
                }
                best = Math.max(best, touch ?? (Input.#down.has(code) ? 1 : 0));
            }
        }
        return best;
    }
    /**
     * Value of a direction between -1 and 1: value(positive) - value(negative). Works with keys and sticks alike:
     * Input.axis("left", "right") with actions bound to ["ArrowLeft", "PadLStickLeft"] and ["ArrowRight", "PadLStickRight"].
     * @param {string} negative - Key, button or action of the negative direction
     * @param {string} positive - Key, button or action of the positive direction
     * @param {number} [pad] - Index of a gamepad: only its values. All the gamepads by default
     * @returns {number}
     */
    static axis(negative, positive, pad) {
        return Input.value(positive, pad) - Input.value(negative, pad);
    }
    /**
     * Position of a stick, dead zone applied: {x, y} between -1 and 1 (y > 0: down), {x: 0, y: 0} at rest
     * @param {"left"|"right"} [name="left"]
     * @param {number} [pad] - Index of a gamepad. By default the stick pushed the most among the gamepads and the
     * touch sticks of the cameras (camera.touchControls)
     * @returns {{x: number, y: number}}
     */
    static stick(name = 'left', pad) {
        Input.#listen();
        if (!PAD_STICKS[name]) throw new Error('Input.stick: the stick must be "left" or "right"');
        let best = { x: 0, y: 0 };
        for (const state of Input.#padsOf(pad, 'Input.stick')) {
            const stick = state.sticks[name];
            if (stick && Math.hypot(stick.x, stick.y) > Math.hypot(best.x, best.y)) best = stick;
        }
        if (pad === undefined) {
            for (const layer of Input.#touchLayers()) {
                const stick = layer._stick(name);
                if (stick && Math.hypot(stick.x, stick.y) > Math.hypot(best.x, best.y)) best = stick;
            }
        }
        return { ...best };
    }
    /**
     * Make the gamepads vibrate (when the browser and the gamepad support it: see Input.gamepads, vibration)
     * @param {object} [options]
     * @param {number} [options.duration=200] - In milliseconds
     * @param {number} [options.strong=1] - Strength of the strong (low frequency) motor, 0 to 1
     * @param {number} [options.weak=1] - Strength of the weak (high frequency) motor, 0 to 1
     * @param {number} [pad] - Index of a gamepad. All the gamepads by default
     * @returns {number} Count of gamepads asked to vibrate
     */
    static vibrate({ duration = 200, strong = 1, weak = 1 } = {}, pad) {
        if (typeof duration !== 'number' || !(duration >= 0) || duration === Infinity) throw new Error('Input.vibrate: duration must be a positive number of milliseconds');
        checkRatio(strong, 'Input.vibrate: strong');
        checkRatio(weak, 'Input.vibrate: weak');
        return Input.#actuators(pad, 'Input.vibrate', (gamepad) => {
            if (gamepad.vibrationActuator?.playEffect)
                return gamepad.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration, strongMagnitude: strong, weakMagnitude: weak });
            if (gamepad.hapticActuators?.[0]?.pulse) return gamepad.hapticActuators[0].pulse(Math.max(strong, weak), duration);
            return false;
        });
    }
    /**
     * Stop the vibration of the gamepads
     * @param {number} [pad] - Index of a gamepad. All the gamepads by default
     */
    static stopVibration(pad) {
        Input.#actuators(pad, 'Input.stopVibration', (gamepad) => {
            if (gamepad.vibrationActuator?.reset) return gamepad.vibrationActuator.reset();
            if (gamepad.hapticActuators?.[0]?.pulse) return gamepad.hapticActuators[0].pulse(0, 0);
            return false;
        });
    }
    static #actuators(pad, where, run) {
        const indexes = new Set(Input.#padsOf(pad, where).map((state) => state.index));
        let count = 0;
        for (const gamepad of browserPads()) {
            if (!gamepad || !indexes.has(gamepad.index)) continue;
            const result = run(gamepad);
            if (result === false) continue;
            count++;
            Promise.resolve(result).catch(() => {}); // Refused by the browser (no user gesture yet...): silent
        }
        return count;
    }

    static #codes(names, where) {
        const codes = [];
        for (const name of names) {
            if (typeof name !== 'string') throw new Error(`Input.${where}: names must be strings (keys, buttons or actions)`);
            const bound = Input.#bindings.get(name);
            if (bound) codes.push(...bound); else codes.push(name);
        }
        return codes;
    }
    static #press(code) {
        if (Input.#down.has(code)) return;
        Input.#down.add(code);
        Input.#collectedPressed.add(code);
    }
    static #release(code) {
        if (!Input.#down.delete(code)) return;
        Input.#collectedReleased.add(code);
    }
    // Everything is released (the window lost the focus: its key up events will never come)
    static #releaseAll() {
        [...Input.#down].forEach((code) => {
            if (PAD_CODES.includes(code)) Input.#padIgnored.add(code);
            Input.#release(code);
        });
        // Their held buttons: released at the next frame, not pressed again until released (see #readPad)
        for (const pad of Input.#pads.values()) pad.down.forEach((code) => pad.ignored.add(code));
        Input.#touches.clear();
        Input.#claimed.clear();
        Input.#touchLayers().forEach((layer) => layer._releaseAll());
        Input.#tracked.clear();
    }

    static #listen() {
        if (Input.#listening || typeof window === 'undefined') return;
        Input.#listening = true;
        window.addEventListener('keydown', (e) => {
            if (isEditable(e.target)) return;
            if (Input.#prevented.has(e.code)) e.preventDefault();
            if (!e.repeat) Input.#press(e.code);
        });
        window.addEventListener('keyup', (e) => {
            if (Input.#prevented.has(e.code)) e.preventDefault();
            Input.#release(e.code);
        });
        // Mouse: a second button pressed while another one is held only fires a pointermove, the state of each
        // button is read from e.buttons. Touch / pen: each finger is a pointer, MouseLeft is down while one is.
        const pointer = (e) => {
            if (e.pointerType === 'touch') Input.#touchScreen = true;
            if (Input.#touchPointer(e)) return; // Taken by the touch controls
            Input.#gesturePointer(e);
            if (e.pointerType === 'mouse') {
                if (e.type === 'pointercancel') return Input.#releaseMouse();
                const code = MOUSE_BUTTONS[e.button];
                if (!code) return; // pointermove without a button change: e.button is -1
                if (e.buttons & MOUSE_BITS[e.button]) Input.#press(code); else Input.#release(code);
                return;
            }
            if (e.type === 'pointerdown') {
                Input.#touches.add(e.pointerId);
                Input.#press('MouseLeft');
            } else if ((e.type === 'pointerup' || e.type === 'pointercancel') && Input.#touches.delete(e.pointerId) && !Input.#touches.size) {
                Input.#release('MouseLeft');
            }
        };
        ['pointerdown', 'pointerup', 'pointermove', 'pointercancel'].forEach((type) => window.addEventListener(type, pointer, { capture: true }));
        window.addEventListener('contextmenu', (e) => {
            // A long press on a touch control opens no menu
            if (Input.#prevented.has('MouseRight') || Input.#claimed.size) e.preventDefault();
        });
        window.addEventListener('wheel', (e) => {
            const scale = e.deltaMode === 1 ? WHEEL_LINE : e.deltaMode === 2 ? window.innerHeight : 1;
            const x = e.deltaX * scale, y = e.deltaY * scale;
            Input.#collectedWheel.x += x;
            Input.#collectedWheel.y += y;
            const codes = [y < 0 && 'WheelUp', y > 0 && 'WheelDown', x < 0 && 'WheelLeft', x > 0 && 'WheelRight'].filter(Boolean);
            codes.forEach((code) => Input.#collectedPressed.add(code));
            if (codes.some((code) => Input.#prevented.has(code))) e.preventDefault();
        }, { passive: false });
        window.addEventListener('gamepadconnected', () => {}); // Some browsers only expose the gamepads to listening pages
        window.addEventListener('blur', () => Input.#releaseAll());
        document.addEventListener('visibilitychange', () => { if (document.hidden) Input.#releaseAll(); });
    }
    /** A finger (or pen) is down, on the game or on a touch control (internal use: Display retries the fullscreen at its release) */
    static get _touchDown() {
        return Input.#touches.size > 0 || Input.#claimed.size > 0;
    }
    // A pointer event for the touch controls: true when they take it (it is then not a mouse button / touch)
    static #touchPointer(e) {
        const layer = Input.#claimed.get(e.pointerId);
        if (layer) {
            const up = e.type === 'pointerup' || e.type === 'pointercancel' || (e.pointerType === 'mouse' && !(e.buttons & 1));
            if (up) {
                Input.#claimed.delete(e.pointerId);
                layer._pointerUp(e.pointerId);
            } else if (e.type === 'pointermove') {
                layer._pointerMove(e.pointerId, layer._local(e));
            }
            return true;
        }
        if (e.type !== 'pointerdown' || (e.pointerType === 'mouse' && e.button !== 0)) return false;
        const layers = Input.#touchLayers();
        for (let i = layers.length - 1; i >= 0; i--) { // The last camera is drawn on top
            if (layers[i]._pointerDown(e.pointerId, layers[i]._local(e))) {
                Input.#claimed.set(e.pointerId, layers[i]);
                return true;
            }
        }
        return false;
    }
    // ---- Gestures
    // The camera under a pointer event (the last one drawn on top) and the point in its world, null: none
    static #cameraAt(e) {
        const cameras = Input.#cameras();
        for (let i = cameras.length - 1; i >= 0; i--) {
            const cam = cameras[i];
            const rect = cam.canvas?.getBoundingClientRect?.();
            if (!rect || !rect.width || !rect.height) continue;
            const origin = cam.canvasPosition;
            const x = (e.clientX - rect.left) * (cam.canvas.width / rect.width) - origin.x;
            const y = (e.clientY - rect.top) * (cam.canvas.height / rect.height) - origin.y;
            if (x < 0 || y < 0 || x > cam.dimensions.width || y > cam.dimensions.height) continue;
            return { camera: cam, ...cam.screenToWorld({ x, y }) };
        }
        return null;
    }
    // The point of a gesture in the world of its camera (also out of the camera: a swipe may end outside)
    static #worldPoint(camera, e) {
        const rect = camera.canvas.getBoundingClientRect();
        const origin = camera.canvasPosition;
        return camera.screenToWorld({
            x: (e.clientX - rect.left) * (camera.canvas.width / (rect.width || 1)) - origin.x,
            y: (e.clientY - rect.top) * (camera.canvas.height / (rect.height || 1)) - origin.y,
        });
    }
    static #gesturePointer(e) {
        const options = Input.#gestureOptions;
        const mouse = e.pointerType === 'mouse';
        if (e.type === 'pointerdown') {
            if (mouse && (!options.mouse || e.button !== 0)) return;
            const at = Input.#cameraAt(e);
            // A camera with touch controls gives no gesture, even when they are hidden (visible "auto" on a computer,
            // "never"): the game behaves the same on every device
            if (!at || at.camera.touchControls) return;
            Input.#tracked.set(e.pointerId, { camera: at.camera, start: { x: at.x, y: at.y }, x: e.clientX, y: e.clientY, time: performance.now(), swiped: false });
            return;
        }
        const tracked = Input.#tracked.get(e.pointerId);
        if (!tracked) return;
        if (e.type === 'pointercancel') return Input.#tracked.delete(e.pointerId);
        const dx = e.clientX - tracked.x, dy = e.clientY - tracked.y;
        const distance = Math.hypot(dx, dy); // CSS pixels: the same gesture whatever the size of the canvas
        if (e.type === 'pointermove' && !tracked.swiped && distance >= options.swipeDistance) {
            // A swipe as soon as the finger went far enough (once per touch), in its main direction
            tracked.swiped = true;
            const direction = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
            Input.#gesture({ type: 'swipe', direction, camera: tracked.camera, start: tracked.start, end: Input.#worldPoint(tracked.camera, e) });
        }
        const up = e.type === 'pointerup' || (mouse && e.type === 'pointermove' && !(e.buttons & 1));
        if (!up) return;
        Input.#tracked.delete(e.pointerId);
        const now = performance.now();
        if (tracked.swiped || distance > options.tapDistance || now - tracked.time > options.tapDuration) return;
        Input.#gesture({ type: 'tap', camera: tracked.camera, start: tracked.start, end: tracked.start });
        const last = Input.#lastTap;
        if (last && last.camera === tracked.camera && now - last.time <= options.doubleTapDelay &&
            Math.hypot(e.clientX - last.x, e.clientY - last.y) <= options.swipeDistance) {
            Input.#gesture({ type: 'doubletap', camera: tracked.camera, start: tracked.start, end: tracked.start });
            Input.#lastTap = null; // A third tap is a tap again
        } else {
            Input.#lastTap = { camera: tracked.camera, x: e.clientX, y: e.clientY, time: now };
        }
    }
    static #gesture(gesture) {
        Input.#collectedGestures.push(gesture);
        Input.#collectedPressed.add(GESTURE_CODES[gesture.type === 'swipe' ? gesture.direction : gesture.type]);
    }
    /** The cameras (internal use: Camera), a function returning them */
    static _setCameras(provider) {
        Input.#cameras = provider;
        Input.#listen();
    }

    /** The touch controls of the cameras (internal use: Camera), a function returning them */
    static _setTouchLayers(provider) {
        Input.#touchLayers = provider;
        Input.#listen();
    }
    /** A code of a touch control pressed / released (internal use: TouchControls) */
    static _virtual(code, down) {
        if (down) Input.#press(code); else Input.#release(code);
    }
    /** A touch screen is used: a touch was seen, or the main pointer of the device is a finger (internal use) */
    static get _touchScreen() {
        if (Input.#touchScreen === null)
            Input.#touchScreen = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        return Input.#touchScreen;
    }
    /** Internal use (tests): forget whether a touch screen was seen */
    static _resetTouchScreen() { Input.#touchScreen = null; }
    static #releaseMouse() {
        MOUSE_BUTTONS.forEach((code) => Input.#release(code));
    }

    /** Actions and their keys (a copy): {action: [codes]}. Set: replaces every action */
    static get bindings() {
        return Object.fromEntries([...Input.#bindings].map(([action, codes]) => [action, [...codes]]));
    }
    static set bindings(bindings) {
        const clean = Input._checkBindings(bindings, 'Input.bindings');
        Input.#bindings = new Map(Object.entries(clean));
    }
    /**
     * Keys and buttons whose default action of the browser is prevented (a copy): page scrolling by the arrows and
     * Space by default. Add "MouseRight" to stop the context menu, "WheelUp" / "WheelDown" to stop the page scrolling.
     */
    static get preventDefault() { return [...Input.#prevented]; }
    static set preventDefault(codes) {
        Input.#prevented = new Set(checkCodes(codes, 'Input.preventDefault'));
    }
    /** Keys and buttons held now (codes) */
    static get down() { Input.#listen(); return [...Input.#down]; }
    /** Keys and buttons pressed during the current frame (codes): to wait for any key, or to choose a key */
    static get pressed() { Input.#listen(); return [...Input.#pressed]; }
    /** Wheel movement during the current frame, in pixels: {x, y} (y > 0: down) */
    static get wheel() { Input.#listen(); return { ...Input.#wheel }; }
    /**
     * Gesture of the current frame, null: none (the last one when there were several, see gestures).
     * {type: "tap" | "doubletap" | "swipe", direction ("left", "right", "up", "down": swipe only), camera (the camera
     * touched), start {x, y}, end {x, y}}: positions in the world of the camera (like camera.worldMousePosition).
     * The codes "Tap", "DoubleTap", "SwipeLeft", "SwipeRight", "SwipeUp", "SwipeDown" are pressed during this frame.
     */
    static get gesture() {
        Input.#listen();
        const gesture = Input.#gestures[Input.#gestures.length - 1];
        return gesture ? Input.#copyGesture(gesture) : null;
    }
    /** Gestures of the current frame, in their order (several fingers, a double tap comes after its tap) */
    static get gestures() { Input.#listen(); return Input.#gestures.map((gesture) => Input.#copyGesture(gesture)); }
    static #copyGesture(gesture) {
        return { ...gesture, start: { ...gesture.start }, end: { ...gesture.end } };
    }
    /**
     * Settings of the gestures (a copy). Set: the keys given are changed.
     * mouse: the mouse left button makes gestures too (default true); swipeDistance: CSS pixels a finger moves for a
     * swipe (30); tapDistance: a tap moves less (10); tapDuration: a tap is shorter, in ms (300); doubleTapDelay:
     * most time between the two taps of a double tap, in ms (300).
     */
    static get gestureOptions() { return { ...Input.#gestureOptions }; }
    static set gestureOptions(options) {
        if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('Input.gestureOptions must be an object');
        const next = { ...Input.#gestureOptions };
        for (const [key, value] of Object.entries(options)) {
            if (!(key in GESTURE_DEFAULTS)) throw new Error(`Input.gestureOptions: unknown key "${key}" (${Object.keys(GESTURE_DEFAULTS).join(', ')})`);
            if (key === 'mouse' ? typeof value !== 'boolean' : (typeof value !== 'number' || !(value > 0) || value === Infinity))
                throw new Error(`Input.gestureOptions: ${key} must be ${key === 'mouse' ? 'a boolean' : 'a number > 0'}`);
            next[key] = value;
        }
        Input.#gestureOptions = next;
    }

    /**
     * Connected gamepads: [{index, id, standard, vibration}]. A gamepad only appears once one of its buttons was
     * pressed in the page (privacy rule of the browsers). standard: false when the browser does not know its layout
     * (its buttons and sticks are read as the standard layout, they may be mixed up); vibration: it can vibrate; player: the player it is given to (1 to 4, see Input.player), null: none.
     */
    static get gamepads() { Input.#listen(); return [...Input.#pads.values()].map((pad) => Input.#padInfo(pad)); }
    /** Called at the start of the frame when a gamepad is connected: (info) => {} (info: see Input.gamepads). null: none */
    static get onGamepadConnected() { return Input.#onGamepadConnected; }
    static set onGamepadConnected(callback) { Input.#onGamepadConnected = checkCallback(callback, 'Input.onGamepadConnected'); Input.#listen(); }
    /** Called at the start of the frame when a gamepad is disconnected: (info) => {}. null: none */
    static get onGamepadDisconnected() { return Input.#onGamepadDisconnected; }
    static set onGamepadDisconnected(callback) { Input.#onGamepadDisconnected = checkCallback(callback, 'Input.onGamepadDisconnected'); Input.#listen(); }
    /** Dead zone of the sticks, 0 to 1 (0.15 by default): a stick pushed less than this is at rest */
    static get deadzone() { return Input.#deadzone; }
    static set deadzone(value) {
        if (checkRatio(value, 'Input.deadzone') === 1) throw new Error('Input.deadzone must be lower than 1');
        Input.#deadzone = value;
    }
    /** Value from which a stick direction or a trigger is down as a button, 0 to 1 (0.5 by default) */
    static get padThreshold() { return Input.#padThreshold; }
    static set padThreshold(value) {
        if (checkRatio(value, 'Input.padThreshold') === 0) throw new Error('Input.padThreshold must be greater than 0');
        Input.#padThreshold = value;
    }
}

export { Input };
