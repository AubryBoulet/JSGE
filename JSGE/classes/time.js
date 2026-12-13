/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { FrameStats } from "./frameStats.js";

// The game clock: the time of the game, moved by the frames of the cameras by a whole frame duration (not by the real
// time, like the rest of the engine: a slow game slows everything together, a hidden tab stops it). Paused, the time
// stops: transitions, timers and the objects of the scenes in pauseMode "pause" stop, the frames are still drawn.
class Time {
    static #now = 0;       // Game time in ms
    static #delta = 0;     // Game time added by the last frame in ms (0 while paused)
    static #frame = 0;     // Number of game frames (not counted while paused)
    static #paused = false;
    static #timers = new Map(); // id -> {due (ms), interval (ms, null: once), fn}
    static #nextId = 1;
    static #stamp = undefined;      // Display frame of the last tick (document.timeline.currentTime)
    static #tickers = new Set();    // Cameras that started a frame during this display frame
    static #systems = [];           // Engine systems updated on each frame (Transition)

    /** Game time in seconds since the start (stops while paused) */
    static get now() { return Time.#now / 1000; }
    /** Game time added by the current frame in seconds (0 while paused) */
    static get delta() { return Time.#delta / 1000; }
    /** Number of game frames since the start (not counted while paused) */
    static get frame() { return Time.#frame; }
    /** Pause of the game: the time, the transitions, the timers and the objects of the scenes in pauseMode "pause" stop */
    static get paused() { return Time.#paused; }
    static set paused(value) {
        if (typeof value !== 'boolean') throw new Error('Invalid paused, must be a boolean');
        Time.#paused = value;
    }
    static pause() { Time.#paused = true; }
    static resume() { Time.#paused = false; }

    /**
     * Call a function once after a delay of game time (stopped by the pause)
     * @param {number} seconds - Delay in seconds (>= 0)
     * @param {Function} fn - Called with no argument
     * @returns {number} The id of the timer (see Time.cancel)
     */
    static after(seconds, fn) {
        Time.#check(seconds, fn, 'after', false);
        return Time.#add(seconds, null, fn);
    }
    /**
     * Call a function regularly, every interval of game time (stopped by the pause), the first time after one interval
     * @param {number} seconds - Interval in seconds (> 0)
     * @param {Function} fn - Called with no argument
     * @returns {number} The id of the timer (see Time.cancel)
     */
    static every(seconds, fn) {
        Time.#check(seconds, fn, 'every', true);
        return Time.#add(seconds, seconds * 1000, fn);
    }
    /**
     * Stop a timer of Time.after / Time.every
     * @param {number} id
     * @returns {boolean} true if the timer was running
     */
    static cancel(id) {
        return Time.#timers.delete(id);
    }
    static #check(seconds, fn, name, strict) {
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0 || (strict && seconds === 0))
            throw new Error(`Time.${name}: invalid seconds, must be a number ${strict ? '> 0' : '>= 0'}`);
        if (typeof fn !== 'function') throw new Error(`Time.${name}: invalid callback, must be a function`);
    }
    static #add(seconds, interval, fn) {
        const id = Time.#nextId++;
        Time.#timers.set(id, { due: Time.#now + seconds * 1000, interval, fn });
        return id;
    }

    // Game time in ms (internal use)
    static get _ms() { return Time.#now; }
    // An engine system updated on each frame, paused or not (internal use: Transition)
    static _addSystem(fn) {
        if (!Time.#systems.includes(fn)) Time.#systems.push(fn);
    }
    /**
     * A main camera starts a game frame (internal use: Camera.flipBuffer). The clock moves once per display frame
     * whatever the number of main cameras; a camera starting a second frame in the same display frame (a loop that is
     * not driven by requestAnimationFrame) moves it again.
     */
    static _tick(cam, duration) {
        const stamp = typeof document !== 'undefined' ? document.timeline?.currentTime : undefined;
        if (stamp === Time.#stamp && stamp != null && !Time.#tickers.has(cam)) {
            Time.#tickers.add(cam);
            return;
        }
        Time.#stamp = stamp;
        Time.#tickers.clear();
        Time.#tickers.add(cam);
        if (Time.#paused) {
            Time.#delta = 0;
        } else {
            Time.#delta = duration;
            Time.#now += duration;
            Time.#frame++;
            Time.#runTimers();
        }
        for (const system of Time.#systems) system();
    }
    // Timers due, in the order of their due time. A timer is rescheduled / removed before its call: a callback that
    // throws does not run again, a callback can cancel or create timers.
    static #runTimers() {
        const now = Time.#now;
        for (;;) {
            let id = null, next = null;
            for (const [key, timer] of Time.#timers) {
                if (timer.due <= now && (!next || timer.due < next.due)) { id = key; next = timer; }
            }
            if (!next) return;
            if (next.interval === null) Time.#timers.delete(id);
            else next.due += next.interval;
            FrameStats.script(next.fn);
            if (Time.#paused) return; // Paused by the callback: the next ones wait for the resume
        }
    }
}

export { Time };
