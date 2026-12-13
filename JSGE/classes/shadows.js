/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Shadows of the lights (Light shadows): the part of the light's square that the light reaches, as a visibility
// polygon. The obstacles are the objects of the scenes drawn by the camera whose elevation reaches the blockedAt of
// the light (as for an entity): GameElements, entities with an elevation, blocking cells of the tile maps (one-way ones
// too). Rays are cast from the light to the ends of the edges of the obstacles (and just beside them), the nearest hit
// of each ray makes a point of the polygon.
import { FrameStats } from "./frameStats.js";

const EPSILON = 0.0001; // Angle of the rays cast beside a corner (radians)

// The root of the anchor chain of an entity (the entity itself when it is not anchored)
function anchorRoot(entity) {
    let count = 0;
    while (entity.anchor?.to && count++ < 100) entity = entity.anchor.to;
    return entity;
}

// Edges of a set of cells of a tile map: the sides between a blocking cell and a cell that is not, merged along a line
function cellEdges(map, cells, edges) {
    const columns = map.columns, solid = new Set(cells.map((cell) => cell.cell));
    const rows = new Map(), cols = new Map(); // Unit edges by line: 'y:side' -> [x...], 'x:side' -> [y...]
    const add = (lines, key, value) => { if (!lines.has(key)) lines.set(key, []); lines.get(key).push(value); };
    for (const cell of cells) {
        const column = cell.cell % columns;
        if (!solid.has(cell.cell - columns)) add(rows, `${cell.top}:t`, [cell.left, cell.right]);
        if (!solid.has(cell.cell + columns)) add(rows, `${cell.bottom}:b`, [cell.left, cell.right]);
        if (column === 0 || !solid.has(cell.cell - 1)) add(cols, `${cell.left}:l`, [cell.top, cell.bottom]);
        if (column === columns - 1 || !solid.has(cell.cell + 1)) add(cols, `${cell.right}:r`, [cell.top, cell.bottom]);
    }
    const merge = (lines, horizontal) => lines.forEach((spans, key) => {
        const at = Number(key.split(':')[0]);
        spans.sort((a, b) => a[0] - b[0]);
        let [start, end] = spans[0];
        const push = () => edges.push(horizontal ? [start, at, end, at] : [at, start, at, end]);
        for (let i = 1; i < spans.length; i++) {
            if (spans[i][0] <= end + 0.001) end = Math.max(end, spans[i][1]);
            else { push(); [start, end] = spans[i]; }
        }
        push();
    });
    merge(rows, true);
    merge(cols, false);
}

/**
 * Obstacles of a light in a camera: the edges [x1, y1, x2, y2] and the solid rectangles {left, top, right, bottom} in
 * the world, in the square of the light (internal use: Light)
 * @param {Camera} cam
 * @param {object} area - {left, top, right, bottom}: the square of the light
 * @param {number} blockedAt - Elevation from which an object stops the light
 * @param {Entity|null} parent - Entity the light is anchored to: its anchor tree does not stop the light
 */
function lightObstacles(cam, area, blockedAt, parent) {
    const edges = [], solids = [];
    const root = parent ? anchorRoot(parent) : null;
    const overlaps = (box) => box.right > area.left && box.left < area.right && box.bottom > area.top && box.top < area.bottom;
    for (const obj of cam._obstacleCandidates(area)) {
        if (typeof obj._obstaclesIn === 'function') { // TileMap
            const seen = new Set();
            const cells = obj._obstaclesIn(area.left, area.top, area.right, area.bottom, blockedAt, undefined)
                .filter((cell) => !seen.has(cell.cell) && seen.add(cell.cell));
            if (!cells.length) continue;
            cellEdges(obj, cells, edges);
            solids.push(...cells);
            continue;
        }
        if (obj.constructor?.jsonType === 'Entity') {
            if (obj.elevation === null || obj.elevation < blockedAt || obj._destroyed) continue;
            if (root && anchorRoot(obj) === root) continue; // The light passes in front of its parent
        } else if (!(obj.elevation >= blockedAt) || obj._inScene === false) continue;
        const box = obj.hitBox;
        if (!overlaps(box) || box.right <= box.left || box.bottom <= box.top) continue;
        solids.push(box);
        edges.push([box.left, box.top, box.right, box.top], [box.right, box.top, box.right, box.bottom],
            [box.right, box.bottom, box.left, box.bottom], [box.left, box.bottom, box.left, box.top]);
    }
    return { edges, solids };
}

/**
 * Visibility polygon of a point among edges, inside a square of half size r around it
 * @param {number} x - The light, in the world
 * @param {number} y
 * @param {number} r - Half size of the square
 * @param {Array} edges - [x1, y1, x2, y2] in the world
 * @returns {Array} Points [x, y] relative to the light, sorted by angle
 */
function visibilityPolygon(x, y, r, edges) {
    // Relative to the light, with the square around it (every ray hits something)
    const segments = edges.map(([x1, y1, x2, y2]) => [x1 - x, y1 - y, x2 - x, y2 - y]);
    segments.push([-r, -r, r, -r], [r, -r, r, r], [r, r, -r, r], [-r, r, -r, -r]);
    const angles = [];
    const seen = new Set();
    for (const [x1, y1, x2, y2] of segments) {
        for (const [px, py] of [[x1, y1], [x2, y2]]) {
            const key = px + ',' + py;
            if (seen.has(key)) continue;
            seen.add(key);
            const angle = Math.atan2(py, px);
            angles.push(angle - EPSILON, angle, angle + EPSILON);
        }
    }
    angles.sort((a, b) => a - b);
    if (FrameStats.enabled) FrameStats.rays += angles.length;
    const points = [];
    for (const angle of angles) {
        const dx = Math.cos(angle), dy = Math.sin(angle);
        let nearest = Infinity;
        for (const [x1, y1, x2, y2] of segments) {
            // Ray t * (dx, dy), segment (x1, y1) + s * (ex, ey), s in [0, 1]
            const ex = x2 - x1, ey = y2 - y1;
            const denominator = dx * ey - dy * ex;
            if (Math.abs(denominator) < 1e-12) continue; // Parallel
            const t = (x1 * ey - y1 * ex) / denominator;
            const s = (x1 * dy - y1 * dx) / denominator;
            if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < nearest) nearest = t;
        }
        if (nearest < Infinity) points.push([dx * nearest, dy * nearest]);
    }
    return points;
}

export { lightObstacles, visibilityPolygon };
