/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// A line drawn in a scene, followed by the entities (Entity followPath / path): patrols, moving platforms, waves of
// enemies. It is an object of its scene (exported, made from a template), never drawn in the game: only with the debug
// drawing of the hitboxes and in the visual editor.
import { applyOptions, checkOptions, checkName, defineObjectMeta, exportAssigns, compact, cloneState } from "./options.js";

const SMOOTH_STEP = 4; // Pixels between two points of a smooth line
const MAX_STEPS = 200; // Points of a smooth line between two points of the path, at most

const isPoint = (point) => point !== null && typeof point === 'object' && Number.isFinite(point.x) && Number.isFinite(point.y);

// Points of a curve going through p1 then p2 (p1 left out, p2 included), p0 and p3 being the points around them:
// centripetal Catmull-Rom, which makes no loop nor cusp between two points
function curve(p0, p1, p2, p3) {
    const knot = (a, b) => Math.max(Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)), 1e-6);
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
    const mix = (a, b, ta, tb, t) => ({
        x: ((tb - t) * a.x + (t - ta) * b.x) / (tb - ta),
        y: ((tb - t) * a.y + (t - ta) * b.y) / (tb - ta),
    });
    const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / SMOOTH_STEP)));
    const points = [];
    for (let i = 1; i < steps; i++) {
        const t = t1 + (t2 - t1) * i / steps;
        const a1 = mix(p0, p1, 0, t1, t), a2 = mix(p1, p2, t1, t2, t), a3 = mix(p2, p3, t2, t3, t);
        points.push(mix(mix(a1, a2, 0, t2, t), mix(a2, a3, t1, t3, t), t1, t2, t));
    }
    points.push({ x: p2.x, y: p2.y });
    return points;
}

class Path {
    #points = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    #closed = false;
    #smooth = false;
    #name = null;
    #scenes = new Set();
    #line = null; // The line followed, computed when it is needed: {points, distances (from the start), length}

    static jsonType = 'Path'; // Type written in the exported scenes
    static #optionKeys = ['points', 'closed', 'smooth', 'script', 'name'];

    // Use Path.create()
    constructor() {}

    /**
     * Create a path: a line followed by entities (see Entity followPath and path), not drawn in the game
     * @param {object} options
     * @param {object[]} options.points - Points of the world {x, y} it goes through in order, 2 at least
     *   (default [{x: 0, y: 0}, {x: 100, y: 0}])
     * @param {boolean} options.closed - The last point is joined to the first one (default false)
     * @param {boolean} options.smooth - A curve going through the points, instead of straight lines (default false)
     * @param {string} options.name - Name of the path (default null), needed by the entities following it in an export
     * @param {Array} assigns - Objects holding your own properties / methods (optional)
     * @returns {Path}
     */
    static create(options, assigns, { overwrite = false } = {}) {
        options = checkOptions(options, 'Path');
        if (assigns !== undefined && assigns !== null && !Array.isArray(assigns)) throw new Error('Invalid assigns, must be an Array of objects');
        const path = applyOptions(new Path(), options, Path.#optionKeys, 'Path');
        if (assigns) path.assign(assigns, { overwrite });
        return path;
    }
    /**
     * Copy of the path, added to no scene, with a deep copy of its state
     * @param {object} options - Options of Path.create() replacing the copied ones
     * @param {Array} assigns - Objects whose properties replace the copied state
     * @returns {Path}
     */
    clone(options, assigns) {
        options = checkOptions(options, 'Path');
        const base = { points: this.points, closed: this.#closed, smooth: this.#smooth, script: this.script, name: this.#name };
        return cloneState(this, Path.create({ ...base, ...options }), assigns);
    }
    /**
     * Export the path: the options of Path.create() and its state (assigns)
     * @returns {object}
     */
    toJSON() {
        return compact({
            name: this.#name,
            points: this.points,
            closed: this.#closed,
            smooth: this.#smooth,
            assigns: exportAssigns(this, 'Path'),
        });
    }
    /** Add your own properties / methods (see GameElement assign) */
    assign(assigns, { overwrite = false } = {}) {
        assigns.forEach((assign) => {
            if (typeof assign !== 'object' || assign === null) throw new Error(`Path.assign: ${assign} is not an object`);
            for (const key of Object.keys(assign)) {
                if (key in this && !overwrite) console.warn(`assign: "${key}" already exists, ignored. Use overwrite: true to force.`);
                else this[key] = assign[key];
            }
        });
    }
    /** Remove the path from every scene it was placed in (the entities following it go on) */
    destroy() {
        [...this.#scenes].forEach((scene) => scene.remove(this));
        this.#scenes.clear();
    }
    _addScene(scene) {
        this.#scenes.add(scene);
    }
    _removeScene(scene) {
        this.#scenes.delete(scene);
    }
    // Called by the camera on each frame, like the other objects of a scene: nothing to draw
    _processDraw() {}

    /**
     * Point of the path at a distance from its start, along the line
     * @param {number} distance - In pixels. Out of the path: its nearest end, or the following turns of a closed path
     * @returns {object} {x, y, angle}, angle: direction of the line there in degrees (0: right, 90: down)
     */
    pointAt(distance) {
        if (typeof distance !== 'number' || !Number.isFinite(distance)) throw new Error('Path.pointAt: distance must be a number');
        const { points, distances, length } = this._line;
        if (!length) return { x: points[0].x, y: points[0].y, angle: 0 };
        distance = this.#closed ? ((distance % length) + length) % length : Math.min(length, Math.max(0, distance));
        // Last point of the line at or before the distance (the end of the path: the last segment)
        let low = 0, high = points.length - 2;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (distances[middle] <= distance) low = middle; else high = middle - 1;
        }
        const a = points[low], b = points[low + 1];
        const ratio = (distance - distances[low]) / (distances[low + 1] - distances[low]);
        return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio, angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
    }
    /**
     * Point of the path the nearest to a point of the world
     * @param {object} point - {x, y}
     * @returns {object} {x, y, distance, gap}, distance: from the start of the path along the line (see pointAt),
     *   gap: between the two points
     */
    nearest(point) {
        const { x, y, distance, gap } = this._nearest(point);
        return { x, y, distance, gap };
    }
    // nearest(), with the index of the point of the line before it (internal use: Entity)
    _nearest(point) {
        if (!isPoint(point)) throw new Error('Path.nearest: point must be {x, y}');
        const { points, distances } = this._line;
        const first = points[0];
        let best = { x: first.x, y: first.y, distance: 0, gap: Math.hypot(point.x - first.x, point.y - first.y), index: 0 };
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i], dx = points[i + 1].x - a.x, dy = points[i + 1].y - a.y;
            const ratio = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
            const x = a.x + dx * ratio, y = a.y + dy * ratio, gap = Math.hypot(point.x - x, point.y - y);
            if (gap < best.gap - 1e-6) best = { x, y, distance: distances[i] + (distances[i + 1] - distances[i]) * ratio, gap, index: i };
        }
        return best;
    }
    /** Length of the path in pixels, along the line (the way back to the start included when it is closed) */
    get length() {
        return this._line.length;
    }
    // The line followed (internal use, not to be changed): straight segments, the curve of a smooth path included, back
    // to the first point when closed, without points at the same place in a row
    get _line() {
        if (this.#line) return this.#line;
        const source = this.#points.filter((point, i, all) => !i || point.x !== all[i - 1].x || point.y !== all[i - 1].y);
        const last = source[source.length - 1];
        const loop = this.#closed && source.length > 1;
        if (loop && last.x === source[0].x && last.y === source[0].y) source.pop(); // Closed by hand too
        const count = source.length;
        const points = [{ ...source[0] }];
        // Point i, beyond the ends: the other side of a closed path, or the mirror of the next point
        const at = (i) => {
            if (loop) return source[(i + count) % count];
            if (i >= 0 && i < count) return source[i];
            const end = i < 0 ? source[0] : source[count - 1], next = i < 0 ? source[1] : source[count - 2];
            return { x: 2 * end.x - next.x, y: 2 * end.y - next.y };
        };
        for (let i = 0; count > 1 && i < (loop ? count : count - 1); i++) {
            if (this.#smooth && count > 2) points.push(...curve(at(i - 1), at(i), at(i + 1), at(i + 2)));
            else points.push({ ...at(i + 1) });
        }
        const distances = [0];
        for (let i = 1; i < points.length; i++)
            distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
        this.#line = { points, distances, length: distances[distances.length - 1] };
        return this.#line;
    }

    /**
     * Points of the world {x, y} the path goes through (a copy: set the whole array to change them). The entities
     * already following the path keep the line it had when they started.
     */
    get points() { return this.#points.map(({ x, y }) => ({ x, y })); }
    set points(points) {
        if (!Array.isArray(points) || points.length < 2 || !points.every(isPoint))
            throw new Error('Invalid Path points, must be an array of at least 2 points {x, y}');
        this.#points = points.map(({ x, y }) => ({ x, y }));
        this.#line = null;
    }
    /** The last point is joined to the first one */
    get closed() { return this.#closed; }
    set closed(closed) {
        if (typeof closed !== 'boolean') throw new Error('Invalid Path closed, must be a boolean');
        this.#closed = closed;
        this.#line = null;
    }
    /** A curve going through the points, instead of straight lines */
    get smooth() { return this.#smooth; }
    set smooth(smooth) {
        if (typeof smooth !== 'boolean') throw new Error('Invalid Path smooth, must be a boolean');
        this.#smooth = smooth;
        this.#line = null;
    }
    get name() { return this.#name; }
    set name(name) { this.#name = checkName(name); }
}
defineObjectMeta(Path);

export { Path };
