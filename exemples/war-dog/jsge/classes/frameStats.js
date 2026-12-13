/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Counters of a game frame for the developer tools (the Stats overlay of the JSGEE editor). Off by default: a game
// pays one boolean test at each counting place. Internal use: Camera._stats gives this class.
// The tool calls reset() before a frame and reads snapshot() after it. Times are exclusive: a script called during the
// physics of an entity (its onCollision) counts as scripts, not as physics.
class FrameStats {
    static enabled = false;
    static objects = {};  // Objects of the scenes drawn this frame, by kind
    static drawn = {};    // Of them, those drawn in the view of a camera
    static particles = 0; // Particles alive in the emitters drawn
    static tests = 0;     // Collision tests of the entities (collidesWith groups, elements with an onCollision)
    static contacts = 0;  // onCollision calls (entities and elements)
    static blocking = 0;  // Entities stopped by an obstacle on a side (standing on the ground included)
    static obstacles = 0; // Objects that can block an entity (elements, tile maps, entities with an elevation)
    static rays = 0;      // Rays cast for the shadows of the lights (only when a shadow is computed again)
    static times = {};    // Exclusive times in ms: scripts, physics
    static #stack = [];   // Kinds being timed: the time of a nested one is taken from its parent
    static #seen = new Set(); // Objects already counted this frame (several cameras can draw the same scene)
    static #seenObstacles = new Set();

    /** Clear the counters (before a frame) */
    static reset() {
        FrameStats.objects = { entities: 0, elements: 0, gadgets: 0, emitters: 0, lights: 0, tilemaps: 0 };
        FrameStats.drawn = { entities: 0, elements: 0, gadgets: 0, tilemaps: 0 };
        FrameStats.particles = FrameStats.tests = FrameStats.contacts = FrameStats.blocking = FrameStats.obstacles = FrameStats.rays = 0;
        FrameStats.times = { scripts: 0, physics: 0 };
        FrameStats.#stack = [];
        FrameStats.#seen.clear();
        FrameStats.#seenObstacles.clear();
    }
    /** The counters of the frame (a copy) */
    static snapshot() {
        return {
            objects: { ...FrameStats.objects }, drawn: { ...FrameStats.drawn }, particles: FrameStats.particles,
            tests: FrameStats.tests, contacts: FrameStats.contacts, blocking: FrameStats.blocking, obstacles: FrameStats.obstacles, rays: FrameStats.rays,
            times: { ...FrameStats.times },
        };
    }
    /** Run fn(...args) and add its time to a kind ("scripts", "physics"), minus the time of the kinds run inside it */
    static run(kind, fn, ...args) {
        const start = performance.now();
        FrameStats.#stack.push(0); // Time of the nested runs
        try {
            return fn(...args);
        } finally {
            const elapsed = performance.now() - start;
            const nested = FrameStats.#stack.pop();
            FrameStats.times[kind] = (FrameStats.times[kind] ?? 0) + elapsed - nested;
            if (FrameStats.#stack.length) FrameStats.#stack[FrameStats.#stack.length - 1] += elapsed;
        }
    }
    /** Call a game script fn(...args): timed as "scripts" when the counters are on (internal use) */
    static script(fn, ...args) {
        return FrameStats.enabled ? FrameStats.run('scripts', fn, ...args) : fn(...args);
    }
    /** Count an object of a scene drawn this frame (internal use: Camera) */
    static countObject(el) {
        if (!el || FrameStats.#seen.has(el)) return;
        FrameStats.#seen.add(el);
        const kind = el?.constructor?.jsonType;
        const key = { Entity: 'entities', GameElement: 'elements', Button: 'gadgets', TextArea: 'gadgets',
            ParticleEmitter: 'emitters', Light: 'lights', TileMap: 'tilemaps' }[kind];
        if (key) FrameStats.objects[key]++;
    }
    /** Count an object that can block an entity this frame (internal use: Camera) */
    static countObstacle(el) {
        if (FrameStats.#seenObstacles.has(el)) return;
        FrameStats.#seenObstacles.add(el);
        FrameStats.obstacles++;
    }
    /** Count an object drawn in the view of a camera: kind is a key of drawn (internal use) */
    static countDrawn(kind) {
        FrameStats.drawn[kind]++;
    }
}
FrameStats.reset();

export { FrameStats };
