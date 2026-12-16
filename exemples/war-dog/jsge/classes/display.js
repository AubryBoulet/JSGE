/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Camera } from "./camera.js";
import { Input } from "./input.js";
import { Time } from "./time.js";

// The game in the window: the canvas keeps its resolution (the size of the game), Display sets its size on the page
// (CSS) to fill the window, and handles the fullscreen. Only the CSS size changes: the mouse, touch and input
// conversions of the cameras use the size of the canvas on the page, they stay right in every mode.
const MODES = ['fit', 'pixel', 'stretch', 'none'];
const OPTIONS = ['mode', 'background', 'smoothing', 'fullscreenKey'];

class Display {
    static #canvas = null;
    static #mode = 'fit';
    static #background = '#000';
    static #smoothing = null;      // null: auto (false in pixel mode, else the smoothing of the camera of the canvas)
    static #saved = null;          // Styles of the page before fit(), restored by release() / mode "none"
    static #rect = { x: 0, y: 0, width: 0, height: 0 };
    static #onResize = null;
    static #fullscreenKey = null; // Key, button or action that toggles the fullscreen (checked once per game frame)
    static #observer = null;       // Watches the width / height attributes of the canvas
    static #media = null;          // Media query of the current devicePixelRatio (its change: zoom, other screen)
    static #listening = false;

    /**
     * Make the game fill the window: the canvas is sized and centered on the page (its resolution does not change)
     * @param {HTMLCanvasElement} canvas - The canvas of the game (the one of the main cameras)
     * @param {object} options
     * @param {string} options.mode - "fit" (default): as big as possible keeping the ratio, centered, bands around;
     *   "pixel": the same with a whole scale only (each pixel of the game is N pixels of the screen: sharp pixel art);
     *   "stretch": fills the whole window, ratio not kept; "none": the canvas is left as it is
     * @param {string|null} options.background - Color of the page around the game (default "#000"), null: unchanged
     * @param {boolean|null} options.smoothing - Smooth the game when it is scaled (default null: false in "pixel" mode,
     *   else the smoothing of the main camera of the canvas)
     * @param {string|null} options.fullscreenKey - A key, a button or an action (see Input.wasPressed) that enters / leaves
     *   the fullscreen when it is pressed (default null: none)
     */
    static fit(canvas, options = {}) {
        if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) throw new Error('Display.fit: invalid canvas');
        Display._checkOptions(options ?? {}, 'Display.fit');
        const { mode = 'fit', background = '#000', smoothing = null, fullscreenKey = null } = options ?? {};
        if (Display.#canvas !== canvas) Display.release();
        if (!Display.#saved) Display.#saved = { canvas: canvas.style.cssText, background: document.documentElement.style.background };
        Display.#canvas = canvas;
        Display.#mode = mode;
        Display.#background = background;
        Display.#smoothing = smoothing;
        Display.#fullscreenKey = fullscreenKey;
        Time._addSystem(Display.#checkKey);
        Display.#listen();
        Display.update();
    }
    /** Stop handling the canvas: its styles and the background of the page are restored */
    static release() {
        Display.#unlisten();
        if (Display.#canvas && Display.#saved) {
            Display.#canvas.style.cssText = Display.#saved.canvas;
            document.documentElement.style.background = Display.#saved.background;
        }
        Display.#canvas = null;
        Display.#saved = null;
        Display.#rect = { x: 0, y: 0, width: 0, height: 0 };
    }
    /** Size the canvas again (done by itself when the window, the zoom, the fullscreen or the canvas size changes) */
    static update() {
        const canvas = Display.#canvas;
        if (!canvas) return;
        const style = canvas.style;
        style.cssText = Display.#saved.canvas;
        document.documentElement.style.background = Display.#saved.background;
        if (Display.#mode === 'none') {
            Display.#setRect(canvas.getBoundingClientRect());
            return;
        }
        if (Display.#background !== null) document.documentElement.style.background = Display.#background;
        const width = canvas.width || 1, height = canvas.height || 1;
        const areaW = window.innerWidth, areaH = window.innerHeight;
        const dpr = window.devicePixelRatio || 1;
        const device = (value) => Math.round(value * dpr) / dpr; // Sizes and places on whole pixels of the screen
        let w, h;
        if (Display.#mode === 'stretch') {
            w = areaW; h = areaH;
        } else {
            // pixel: the biggest whole scale in pixels of the screen; fit when the game is bigger than the window
            const whole = Display.#mode === 'pixel' ? Math.floor(Math.min(areaW * dpr / width, areaH * dpr / height)) : 0;
            if (whole >= 1) {
                w = width * whole / dpr; h = height * whole / dpr;
            } else {
                const scale = Math.min(areaW / width, areaH / height);
                w = device(width * scale); h = device(height * scale);
            }
        }
        const x = device((areaW - w) / 2), y = device((areaH - h) / 2);
        Object.assign(style, { position: 'fixed', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
            margin: '0', maxWidth: 'none', maxHeight: 'none', imageRendering: Display.#sharp() ? 'pixelated' : 'auto' });
        Display.#setRect({ x, y, width: w, height: h });
    }

    /**
     * Show the game in fullscreen. Browsers only allow it in an action of the player (a click, a key): call it in an
     * event listener or an input check. The game keeps its mode in fullscreen.
     * @returns {Promise<boolean>} true if the game is in fullscreen
     */
    static async fullscreen() {
        const page = document.documentElement;
        const request = page.requestFullscreen ?? page.webkitRequestFullscreen;
        if (!request) return false; // Not supported (iPhone)
        try {
            await request.call(page, { navigationUI: 'hide' });
        } catch {
            // A finger pressing down is not an action of the player for the browsers, lifting it is: ask again then
            return Input._touchDown ? Display.#fullscreenAtRelease(page, request) : false;
        }
        return Display.isFullscreen;
    }
    // Asks the fullscreen again when a finger is lifted (the next pointerup), false if the touch is cancelled
    static #fullscreenAtRelease(page, request) {
        return new Promise((resolve) => {
            const done = (e) => {
                window.removeEventListener('pointerup', done, true);
                window.removeEventListener('pointercancel', done, true);
                if (e.type === 'pointercancel') return resolve(false);
                Promise.resolve(request.call(page, { navigationUI: 'hide' })).then(() => resolve(Display.isFullscreen), () => resolve(false));
            };
            window.addEventListener('pointerup', done, true);
            window.addEventListener('pointercancel', done, true);
        });
    }
    /** Leave the fullscreen */
    static async exitFullscreen() {
        if (!Display.isFullscreen) return;
        const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
        try { await exit?.call(document); } catch { /* Already left */ }
    }
    /** Enter or leave the fullscreen (in an action of the player, see fullscreen()) */
    static toggleFullscreen() {
        return Display.isFullscreen ? Display.exitFullscreen().then(() => false) : Display.fullscreen();
    }
    /** The page is in fullscreen */
    static get isFullscreen() {
        return !!(document.fullscreenElement ?? document.webkitFullscreenElement);
    }
    /** The fullscreen can be asked on this browser */
    static get fullscreenEnabled() {
        return !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);
    }

    /** The canvas handled by fit(), null: none */
    static get canvas() { return Display.#canvas; }
    /** Mode: "fit", "pixel", "stretch" or "none" (see fit()) */
    static get mode() { return Display.#mode; }
    static set mode(mode) {
        Display.#checkMode(mode);
        Display.#mode = mode;
        Display.update();
    }
    /** Color of the page around the game, null: unchanged */
    static get background() { return Display.#background; }
    static set background(color) {
        Display.#checkBackground(color);
        Display.#background = color;
        Display.update();
    }
    /** Smoothing of the scaled game: true, false, null (auto, see fit()) */
    static get smoothing() { return Display.#smoothing; }
    static set smoothing(smoothing) {
        Display.#checkSmoothing(smoothing);
        Display.#smoothing = smoothing;
        Display.update();
    }
    /** Key, button or action that toggles the fullscreen, null: none (see fit()) */
    static get fullscreenKey() { return Display.#fullscreenKey; }
    static set fullscreenKey(key) {
        Display.#checkKey(key, true);
        Display.#fullscreenKey = key;
        Time._addSystem(Display.#checkKey);
    }
    /** Place and size of the canvas on the page, in CSS pixels {x, y, width, height} (a copy) */
    static get rect() { return { ...Display.#rect }; }
    /** Size of a pixel of the game on the page, in CSS pixels (horizontally; 1: not scaled) */
    static get scale() {
        return Display.#canvas?.width ? Display.#rect.width / Display.#canvas.width : 1;
    }
    /** Called after the canvas changed its place or size on the page: onResize(Display), null: none */
    static get onResize() { return Display.#onResize; }
    static set onResize(callback) {
        if (callback !== null && typeof callback !== 'function') throw new Error('Invalid onResize, must be a function or null');
        Display.#onResize = callback;
    }

    /**
     * Check the options of fit() (internal use: also Project, for its display settings)
     * @returns {object} The options
     */
    static _checkOptions(options, where) {
        if (options === null || typeof options !== 'object' || Array.isArray(options)) throw new Error(`${where}: invalid options, must be an object`);
        const unknown = Object.keys(options).filter((key) => !OPTIONS.includes(key));
        if (unknown.length) throw new Error(`${where}: unknown option ${unknown.join(', ')}`);
        try {
            if (options.mode !== undefined) Display.#checkMode(options.mode);
            if (options.background !== undefined) Display.#checkBackground(options.background);
            if (options.smoothing !== undefined) Display.#checkSmoothing(options.smoothing);
            if (options.fullscreenKey !== undefined) Display.#checkKey(options.fullscreenKey, true);
        } catch (error) {
            throw new Error(`${where}: ${error.message}`);
        }
        return options;
    }
    static #checkMode(mode) {
        if (!MODES.includes(mode)) throw new Error(`Invalid display mode "${mode}", must be one of ${MODES.join(', ')}`);
    }
    static #checkBackground(color) {
        if (color !== null && typeof color !== 'string') throw new Error('Invalid display background, must be a color string or null');
    }
    static #checkSmoothing(smoothing) {
        if (smoothing !== null && typeof smoothing !== 'boolean') throw new Error('Invalid display smoothing, must be a boolean or null');
    }
    // Checks a fullscreenKey value (check), or toggles the fullscreen when it was pressed in this game frame (Time system:
    // after the inputs of the frame, once per game frame, also while paused). A key press is an action of the player:
    // the browser allows the fullscreen for a moment after it.
    static #checkKey = (key, check = false) => {
        if (check) {
            if (key !== null && (typeof key !== 'string' || key === '')) throw new Error('Invalid fullscreenKey, must be a key, a button, an action name or null');
            return;
        }
        if (Display.#canvas && Display.#fullscreenKey && Input.wasPressed(Display.#fullscreenKey)) Display.toggleFullscreen();
    };
    // Sharp pixels when scaled
    static #sharp() {
        if (Display.#smoothing !== null) return !Display.#smoothing;
        if (Display.#mode === 'pixel') return true;
        const camera = Camera.cameras.find((cam) => cam.canvas === Display.#canvas); // The first one: a main camera (children inherit its smoothing)
        return camera ? !camera.smoothing : false;
    }
    static #setRect({ x, y, width, height }) {
        const changed = x !== Display.#rect.x || y !== Display.#rect.y || width !== Display.#rect.width || height !== Display.#rect.height;
        Display.#rect = { x, y, width, height };
        if (changed && Display.#onResize) Display.#onResize(Display);
    }
    static #resize = () => Display.update();
    // devicePixelRatio changes with the zoom of the page or when the window goes to another screen
    static #watchRatio = () => {
        Display.#media?.removeEventListener('change', Display.#watchRatio);
        Display.#media = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) ?? null;
        Display.#media?.addEventListener('change', Display.#watchRatio);
        if (Display.#listening) Display.update();
    };
    static #listen() {
        if (Display.#listening) return;
        Display.#listening = true;
        window.addEventListener('resize', Display.#resize);
        document.addEventListener('fullscreenchange', Display.#resize);
        document.addEventListener('webkitfullscreenchange', Display.#resize);
        Display.#watchRatio();
        if (typeof MutationObserver !== 'undefined') {
            Display.#observer = new MutationObserver(Display.#resize);
            Display.#observer.observe(Display.#canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        }
    }
    static #unlisten() {
        if (!Display.#listening) return;
        Display.#listening = false;
        window.removeEventListener('resize', Display.#resize);
        document.removeEventListener('fullscreenchange', Display.#resize);
        document.removeEventListener('webkitfullscreenchange', Display.#resize);
        Display.#media?.removeEventListener('change', Display.#watchRatio);
        Display.#media = null;
        Display.#observer?.disconnect();
        Display.#observer = null;
    }
}

export { Display };
