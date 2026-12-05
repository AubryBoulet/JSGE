// Inputs: keyboard keys, mouse buttons (and touches), mouse wheel, read once per game frame.
// The events only collect what happens: at the start of each game frame (Input._frame, called by the camera) the keys
// pressed and released since the previous frame become the ones of this frame. A press shorter than a frame is not
// missed, and it is seen during one frame only.
// Keys are KeyboardEvent.code values ("KeyA", "Space", "ArrowUp"...): the physical key, whatever the keyboard layout.
// Actions are names bound to several keys / buttons (Input.bind): an action is down when one of its keys is.

// Names of the mouse buttons (MouseEvent.button) and their bit in MouseEvent.buttons
const MOUSE_BUTTONS = ['MouseLeft', 'MouseMiddle', 'MouseRight', 'MouseBack', 'MouseForward'];
const MOUSE_BITS = [1, 4, 2, 8, 16];
// Keys whose default action of the browser (page scrolling) is prevented by default
const DEFAULT_PREVENTED = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
// Size of a wheel "line" in pixels (WheelEvent.deltaMode 1)
const WHEEL_LINE = 16;
// A camera that has not started a frame for this long (ms) is no longer the clock of the inputs
const CLOCK_TIMEOUT = 1000;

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
 * Keyboard, mouse buttons and wheel, read once per game frame. Static class: Input.isDown("ArrowLeft"),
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

    constructor() {
        throw new Error('Input is a static class: use Input.isDown(), Input.wasPressed()...');
    }

    /**
     * A key, a button or an action is held (one of them)
     * @param {...string} names - Key codes ("KeyA", "Space", "ArrowUp"), mouse buttons ("MouseLeft", "MouseMiddle",
     * "MouseRight", "MouseBack", "MouseForward") or action names (see bind)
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
        Input.#pressed = Input.#collectedPressed;
        Input.#released = Input.#collectedReleased;
        Input.#collectedPressed = new Set();
        Input.#collectedReleased = new Set();
        Input.#wheel = Input.#collectedWheel;
        Input.#collectedWheel = { x: 0, y: 0 };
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
        [...Input.#down].forEach((code) => Input.#release(code));
        Input.#touches.clear();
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
            if (Input.#prevented.has('MouseRight')) e.preventDefault();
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
        window.addEventListener('blur', () => Input.#releaseAll());
        document.addEventListener('visibilitychange', () => { if (document.hidden) Input.#releaseAll(); });
    }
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
}

export { Input };
