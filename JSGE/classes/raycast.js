/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Rays (internal use: Camera raycast / raycastAll / lineOfSight, Entity raycast / canSee).
// A ray is a segment from a point to another one. It meets:
//   - the walls (option blockedAt, plane): what would block an entity with this blockedAt on this plane, with the
//     same boxes (the hitBox of the elements and entities, the cells of the tile maps, the real line of a slope). A one
//     way obstacle stops only the rays coming from its blocking side.
//   - the objects of groups (option groups): their collision shape (box, turned box, circle).
// A shape holding the start of the ray is not met (the eye is in it), a ray touching a shape without entering it does
// not meet it (touching is not overlapping, as for the collisions). The objects given as start and end are ignored.
// A hit is {object, x, y, distance, normal, cell}: normal is the unit vector of the side met (pointing out of it,
// toward the start of the ray), cell {column, row} for a tile map (null otherwise).
import { hitBoxOf, shapeOf } from "./shapes.js";
import { isDecorLayer } from "./options.js";

const EPSILON = 1e-9;
const OPTIONS = ['blockedAt', 'plane', 'groups', 'ignore'];
const SIDE_VECTORS = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

// Entering a convex polygon (points in order, either way round): {t, nx, ny} or null (Cyrus-Beck). The segment goes
// from (x0, y0) to (x0 + dx, y0 + dy), t in [0, 1].
function enterPolygon(x0, y0, dx, dy, points) {
    let cx = 0, cy = 0;
    points.forEach((p) => { cx += p.x; cy += p.y; });
    cx /= points.length; cy /= points.length;
    let tEnter = -Infinity, tLeave = Infinity, nx = 0, ny = 0;
    for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const ex = b.x - a.x, ey = b.y - a.y, length = Math.hypot(ex, ey);
        if (!(length > EPSILON)) continue; // A corner given twice (slope of height 0 on a side)
        let ox = ey / length, oy = -ex / length; // Normal of the side, turned outward
        if (ox * (cx - a.x) + oy * (cy - a.y) > 0) { ox = -ox; oy = -oy; }
        const inside = ox * (a.x - x0) + oy * (a.y - y0); // > 0: the start is on the inner side of this edge
        const toward = ox * dx + oy * dy;
        if (Math.abs(toward) < EPSILON) {
            if (inside <= EPSILON) return null; // Parallel, out of the polygon or along its side
            continue;
        }
        const t = inside / toward;
        if (toward < 0) {
            if (t > tEnter) { tEnter = t; nx = ox; ny = oy; }
        } else if (t < tLeave) tLeave = t;
    }
    if (!(tEnter < tLeave - EPSILON)) return null; // Missed, or only a corner touched
    if (tEnter < 0 || tEnter > 1) return null; // Start inside (or polygon behind) / end before it
    return { t: tEnter, nx, ny };
}
function enterBox(x0, y0, dx, dy, box) {
    return enterPolygon(x0, y0, dx, dy, [{ x: box.left, y: box.top }, { x: box.right, y: box.top }, { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }]);
}
function enterCircle(x0, y0, dx, dy, c) {
    if (!(c.radius > 0)) return null;
    const fx = x0 - c.x, fy = y0 - c.y;
    const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), k = fx * fx + fy * fy - c.radius * c.radius;
    if (k <= 0 || !(a > 0)) return null; // Start inside
    const disc = b * b - 4 * a * k;
    if (!(disc > EPSILON)) return null; // Missed or touched
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0 || t > 1) return null;
    const x = x0 + dx * t, y = y0 + dy * t;
    return { t, nx: (x - c.x) / c.radius, ny: (y - c.y) / c.radius };
}
// Solid part of a slope cell (see slopes.js) as a polygon
function slopePolygon(cell) {
    const { kind, left, right } = cell.slope, h = cell.bottom - cell.top;
    return kind === 'floor'
        ? [{ x: cell.left, y: cell.bottom }, { x: cell.left, y: cell.bottom - left * h }, { x: cell.right, y: cell.bottom - right * h }, { x: cell.right, y: cell.bottom }]
        : [{ x: cell.left, y: cell.top }, { x: cell.right, y: cell.top }, { x: cell.right, y: cell.top + right * h }, { x: cell.left, y: cell.top + left * h }];
}
// Entering a wall rectangle (an obstacle box or a tile map cell), with its one way side and slope
function enterWall(x0, y0, dx, dy, rect, oneWay) {
    let hit;
    if (rect.slope) {
        const { left, right } = rect.slope;
        if (!(left > 0) && !(right > 0)) return null; // No solid part
        hit = enterPolygon(x0, y0, dx, dy, slopePolygon(rect));
    } else hit = enterBox(x0, y0, dx, dy, rect);
    if (!hit || !oneWay) return hit;
    const side = SIDE_VECTORS[oneWay];
    return hit.nx * side.x + hit.ny * side.y > EPSILON ? hit : null; // Met through its blocking side only
}
// Entering a collision shape (see shapes.js shapeOf)
function enterShape(x0, y0, dx, dy, shape) {
    if (shape.type === 'circle') return enterCircle(x0, y0, dx, dy, shape);
    return shape.aligned ? enterBox(x0, y0, dx, dy, shape) : enterPolygon(x0, y0, dx, dy, shape.points);
}

function checkOptions(options, where, extra = []) {
    if (options === undefined) return {};
    if (options === null || typeof options !== 'object' || Array.isArray(options)) throw new Error(`${where}: invalid options, must be an object`);
    const unknown = Object.keys(options).filter((key) => !OPTIONS.includes(key) && !extra.includes(key));
    if (unknown.length) throw new Error(`${where}: unknown option ${unknown.join(', ')}`);
    const { blockedAt, plane, groups, ignore } = options;
    if (blockedAt !== undefined && blockedAt !== null && (typeof blockedAt !== 'number' || !(blockedAt > 0) || !Number.isFinite(blockedAt)))
        throw new Error(`${where}: invalid blockedAt, must be a number > 0 or null`);
    if (plane !== undefined && plane !== null && (typeof plane !== 'number' || !Number.isFinite(plane))) throw new Error(`${where}: invalid plane, must be a number or null`);
    if (groups !== undefined && (!Array.isArray(groups) || groups.some((g) => typeof g !== 'string'))) throw new Error(`${where}: invalid groups, must be an array of group names`);
    if (ignore !== undefined && ignore !== null && typeof ignore !== 'object') throw new Error(`${where}: invalid ignore, must be an object or an array of objects`);
    return options;
}
function isObject(value) {
    return value?.constructor?.jsonType === 'Entity' || value?.constructor?.jsonType === 'GameElement';
}
/** A point {x, y}, or the center of the hitBox of an entity / element (from and to of a ray) */
function pointOf(value, where, name) {
    if (isObject(value)) {
        const box = hitBoxOf(value);
        return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    }
    if (value === null || typeof value !== 'object' || !Number.isFinite(value.x) || !Number.isFinite(value.y))
        throw new Error(`${where}: invalid ${name}, must be a point {x, y}, an Entity or a GameElement`);
    return { x: value.x, y: value.y };
}

// An object can still be met: not destroyed nor removed from its scenes during the frame, not a decor
function alive(obj) {
    if (obj.constructor?.jsonType === 'Entity') return !obj._destroyed && !isDecorLayer(obj);
    return obj._inScene !== false && !isDecorLayer(obj);
}

/**
 * Cast a ray in the scenes drawn by cameras
 * @param {Camera[]} cameras
 * @param {object} from, to - Points {x, y} (already read with pointOf)
 * @param {object} options - {blockedAt, plane, groups, ignore} (checked)
 * @param {boolean} all - Every object met (each once, a tile map at its first cell), else only the first one
 * @param {object[]} skip - Objects never met (the start and end objects)
 * @returns {object[]} The hits, nearest first
 */
function castRay(cameras, from, to, options, all, skip = []) {
    const { blockedAt = null, plane, groups = [], ignore } = options;
    const ignored = new Set(skip);
    if (Array.isArray(ignore)) ignore.forEach((obj) => ignored.add(obj)); else if (ignore) ignored.add(ignore);
    const x0 = from.x, y0 = from.y, dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const hits = new Map(); // object -> its nearest hit
    let limit = 1; // Only the first hit wanted: the objects farther than the nearest one are not tested
    const keep = (object, hit, cell = null) => {
        if (!hit || hit.t > limit) return;
        const old = hits.get(object);
        if (old && old.t <= hit.t) return;
        hits.set(object, { object, t: hit.t, nx: hit.nx, ny: hit.ny, cell });
        if (!all) limit = hit.t;
    };
    const area = { left: Math.min(x0, to.x), right: Math.max(x0, to.x), top: Math.min(y0, to.y), bottom: Math.max(y0, to.y) };
    if (length > 0) for (const cam of cameras) {
        if (blockedAt !== null) {
            for (const obstacle of cam._obstacleCandidates(area)) {
                if (ignored.has(obstacle)) continue;
                const kind = obstacle.constructor?.jsonType;
                if (kind === 'TileMap') {
                    const found = obstacle._raycast(x0, y0, dx, dy, blockedAt, plane ?? undefined, limit, enterWall);
                    if (found) keep(obstacle, found, found.cell);
                    continue;
                }
                if (!alive(obstacle)) continue;
                if (kind === 'Entity') {
                    if (obstacle.elevation === null || obstacle.elevation < blockedAt) continue;
                    if (plane !== undefined && plane !== null && obstacle.plane !== plane) continue;
                } else {
                    if (obstacle.elevation < blockedAt) continue;
                    if (plane !== undefined && plane !== null && obstacle.plane !== null && obstacle.plane !== plane) continue;
                }
                keep(obstacle, enterWall(x0, y0, dx, dy, hitBoxOf(obstacle), obstacle.oneWay));
            }
        }
        for (const group of groups) {
            for (const obj of cam._groupCandidates(group, area)) {
                if (ignored.has(obj) || !alive(obj)) continue;
                keep(obj, enterShape(x0, y0, dx, dy, shapeOf(obj)));
            }
        }
    }
    const list = [...hits.values()].sort((a, b) => a.t - b.t).map(({ object, t, nx, ny, cell }) =>
        ({ object, x: x0 + dx * t, y: y0 + dy * t, distance: length * t, normal: { x: nx || 0, y: ny || 0 }, cell }));
    const result = all ? list : list.slice(0, 1);
    cameras.forEach((cam) => cam._debugRay?.(from, to, result.length ? result[0] : null));
    return result;
}

export { checkOptions as checkRayOptions, pointOf as rayPoint, castRay, enterWall, enterShape };
