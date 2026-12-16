/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Pathfinding on the grid of a TileMap (see TileMap.findPath and Entity.followPath)
import { checkOptions } from "./options.js";
import { transformSide } from "./tileTransform.js";

// Bits of a cell in a passability mask: blocked from every side, or from one side only (one-way tiles)
const FULL = 1, TOP = 2, BOTTOM = 4, LEFT = 8, RIGHT = 16;
const SIDE_BITS = { top: TOP, bottom: BOTTOM, left: LEFT, right: RIGHT };
const EPSILON = 1e-6; // Rounding margin: an obstacle exactly touching the way does not block it
const MAX_MASKS = 8; // Masks kept per map (one per blockedAt / plane asked), the oldest one dropped first

// Steps to the 8 neighbours (the 4 first ones along the rows and columns)
const STEP_COLUMNS = [1, -1, 0, 0, 1, 1, -1, -1];
const STEP_ROWS = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * Passability of the cells of a map, cached for each blockedAt / plane asked (internal use: TileMap, findPath).
 * A mask holds a byte per cell (FULL or side bits, 0: free); the connected areas of the free cells are computed when
 * first needed. TileMap calls invalidate() when the layers change and cellChanged() for a single cell.
 */
class Navigation {
    #map;
    #layers; // () => the layers of the map
    #version = 0; // Increased on each change of the layers (the masks built before are dropped)
    #masks = new Map(); // "blockedAt|plane" -> {version, tilesVersion, mask, areas}
    constructor(map, layers) {
        this.#map = map;
        this.#layers = layers;
    }
    invalidate() {
        this.#version++;
        this.#masks.clear();
    }
    // A tile changed: patch the masks (the areas are computed again when needed)
    cellChanged(index) {
        const tilesVersion = this.#tilesVersion();
        this.#masks.forEach((entry, key) => {
            // Masks of blocks are built again from their base when needed
            if (entry.base || entry.tilesVersion !== tilesVersion) { this.#masks.delete(key); return; }
            entry.mask[index] = this.#cellBits(index, entry.blockedAt, entry.plane);
            entry.areas = null;
            entry.changes++;
        });
    }
    // Versions of the tilesets of the layers (their elevations and oneWay can change): a sum that only grows
    #tilesVersion() {
        let sum = 0;
        for (const layer of this.#layers()) sum += layer.drawnTileset._tilesVersion;
        return sum;
    }
    #counts(layer, plane) {
        return layer.blocking && (layer.plane === null || layer.plane === plane);
    }
    // Sides a tile blocks from, with the transform of its cell (a one-way side turns with the tile)
    static #bits(tileset, tile, code, blockedAt) {
        if (tileset.tileElevation(tile) < blockedAt) return 0;
        return SIDE_BITS[transformSide(tileset.tileOneWay(tile), code)] ?? FULL;
    }
    #cellBits(index, blockedAt, plane) {
        if (blockedAt === null) return 0;
        let bits = 0;
        for (const layer of this.#layers()) {
            if (!this.#counts(layer, plane)) continue;
            const tile = layer._cells[index];
            if (tile >= 0) bits |= Navigation.#bits(layer.drawnTileset, tile, layer._transforms[index], blockedAt);
        }
        return bits;
    }
    /**
     * The cached mask of a blockedAt / plane: {mask, areas: null until areas() is called, changes: cells patched since
     * it was built}. The same entry is returned as long as the layers do not change.
     * With a block size (entities bigger than a cell), each place of the mask is a block of blockColumns x blockRows
     * cells whose top left cell is that place (see blockMask), and the entry has the cell mask in base.mask.
     */
    get(blockedAt, plane, blockColumns = 1, blockRows = 1) {
        const base = this.#base(blockedAt, plane);
        if (blockColumns === 1 && blockRows === 1) return base;
        const key = `${blockedAt}|${plane}|${blockColumns}x${blockRows}`;
        let entry = this.#masks.get(key);
        if (!entry || entry.base !== base || entry.baseChanges !== base.changes) {
            const mask = blockMask(base.mask, this.#map.columns, this.#map.rows, blockColumns, blockRows);
            entry = { base, baseChanges: base.changes, blockedAt, plane, mask, areas: null, changes: 0 };
        }
        this.#remember(key, entry);
        return entry;
    }
    // Most recently used last in the order of the map, the oldest one dropped
    #remember(key, entry) {
        this.#masks.delete(key);
        this.#masks.set(key, entry);
        if (this.#masks.size > MAX_MASKS) this.#masks.delete(this.#masks.keys().next().value);
    }
    #base(blockedAt, plane) {
        const key = `${blockedAt}|${plane}`, tilesVersion = this.#tilesVersion();
        let entry = this.#masks.get(key);
        if (entry && entry.version === this.#version && entry.tilesVersion === tilesVersion) {
            this.#masks.delete(key); // Most recently used: last in the order of the map
            this.#masks.set(key, entry);
            return entry;
        }
        const count = this.#map.columns * this.#map.rows, mask = new Uint8Array(count);
        if (blockedAt !== null) {
            for (const layer of this.#layers()) {
                if (!this.#counts(layer, plane)) continue;
                const tileset = layer.drawnTileset, cells = layer._cells, transforms = layer._transforms, bitsOf = [];
                for (let i = 0; i < count; i++) {
                    const tile = cells[i];
                    if (tile < 0) continue;
                    const key = tile * 16 + transforms[i]; // A tile and its transform code (0 to 15)
                    let bits = bitsOf[key];
                    if (bits === undefined) bits = bitsOf[key] = Navigation.#bits(tileset, tile, transforms[i], blockedAt);
                    mask[i] |= bits;
                }
            }
        }
        entry = { version: this.#version, tilesVersion, blockedAt, plane, mask, areas: null, changes: 0 };
        this.#remember(key, entry);
        return entry;
    }
    /**
     * Connected areas of the cells not blocked from every side (4 neighbours, the one-way cells counted open both ways:
     * two cells of different areas can never be joined), -1 for a blocked cell
     */
    areas(entry) {
        if (entry.areas) return entry.areas;
        const columns = this.#map.columns, rows = this.#map.rows, mask = entry.mask, count = columns * rows;
        const areas = new Int32Array(count).fill(-1), queue = new Int32Array(count);
        let area = 0;
        for (let first = 0; first < count; first++) {
            if (areas[first] !== -1 || mask[first] & FULL) continue;
            let head = 0, tail = 0;
            queue[tail++] = first;
            areas[first] = area;
            while (head < tail) {
                const cell = queue[head++], column = cell % columns;
                if (column > 0 && areas[cell - 1] === -1 && !(mask[cell - 1] & FULL)) { areas[cell - 1] = area; queue[tail++] = cell - 1; }
                if (column < columns - 1 && areas[cell + 1] === -1 && !(mask[cell + 1] & FULL)) { areas[cell + 1] = area; queue[tail++] = cell + 1; }
                if (cell >= columns && areas[cell - columns] === -1 && !(mask[cell - columns] & FULL)) { areas[cell - columns] = area; queue[tail++] = cell - columns; }
                if (cell + columns < count && areas[cell + columns] === -1 && !(mask[cell + columns] & FULL)) { areas[cell + columns] = area; queue[tail++] = cell + columns; }
            }
            area++;
        }
        entry.areas = areas;
        return areas;
    }
}

/**
 * Mask of the blocks of blockColumns x blockRows cells (the place of an entity bigger than a cell), each one at the index
 * of its top left cell: FULL when one of its cells is blocked from every side or when it goes out of the map; a side bit
 * when one of the cells it covers first by entering from that side has it (moving right, its right column is entered
 * through the left side of its cells: LEFT)
 */
function blockMask(mask, columns, rows, blockColumns, blockRows) {
    const count = columns * rows, blocks = new Uint8Array(count);
    // Number of fully blocked cells above and left of each corner: a block is free when its count is 0
    const stride = columns + 1, full = new Int32Array(stride * (rows + 1));
    for (let row = 0; row < rows; row++)
        for (let column = 0, line = 0; column < columns; column++) {
            line += mask[row * columns + column] & FULL ? 1 : 0;
            full[(row + 1) * stride + column + 1] = full[row * stride + column + 1] + line;
        }
    for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++) {
            const index = row * columns + column, right = column + blockColumns, bottom = row + blockRows;
            if (right > columns || bottom > rows ||
                full[bottom * stride + right] - full[row * stride + right] - full[bottom * stride + column] + full[row * stride + column]) {
                blocks[index] = FULL;
                continue;
            }
            let bits = 0;
            for (let r = row; r < bottom; r++) bits |= (mask[r * columns + right - 1] & LEFT) | (mask[r * columns + column] & RIGHT);
            for (let c = column; c < right; c++) bits |= (mask[(bottom - 1) * columns + c] & TOP) | (mask[row * columns + c] & BOTTOM);
            blocks[index] = bits;
        }
    return blocks;
}

/**
 * Places of an entity of the given size ({width, height}, null: a point) on a map: blocks of cells big enough for its
 * hitbox (1 x 1 for an entity no bigger than a cell), the entity centered on its block
 */
function blocksOf(map, size) {
    const width = map.cellWidth, height = map.cellHeight, origin = map.cellRect(0, 0);
    const columns = size ? Math.max(1, Math.ceil(size.width / width - EPSILON)) : 1;
    const rows = size ? Math.max(1, Math.ceil(size.height / height - EPSILON)) : 1;
    return {
        columns, rows,
        // Center of the entity on the block at this index
        center(index) {
            const column = index % map.columns, row = (index - column) / map.columns;
            return { x: origin.x + (column + columns / 2) * width, y: origin.y + (row + rows / 2) * height };
        },
        // Block whose center is the closest to a point of the map, -1 outside the map or when no block fits in it
        at(x, y) {
            if (!map.cellAt(x, y) || columns > map.columns || rows > map.rows) return -1;
            const column = Math.min(map.columns - columns, Math.max(0, Math.floor((x - origin.x) / width - columns / 2 + 0.5)));
            const row = Math.min(map.rows - rows, Math.max(0, Math.floor((y - origin.y) / height - rows / 2 + 0.5)));
            return row * map.columns + column;
        },
    };
}

// The target point when the entity fits there, else the center of its block (reached from it in a straight line)
function finalPoint(blocks, index, target, clear) {
    const center = blocks.center(index);
    return clear(center, target) ? { x: target.x, y: target.y } : center;
}

// Search arrays shared by every search (grown to the largest map), a cell being "open" when state === generation and
// "closed" when state === generation + 1: nothing to clear between two searches
const work = {
    size: 0, generation: 0, cost: null, parent: null, state: null,
    heapCells: new Int32Array(1024), heapF: new Float64Array(1024), heapH: new Float64Array(1024), heapSize: 0,
};
function prepare(count) {
    if (work.size < count) {
        work.size = count;
        work.cost = new Float32Array(count);
        work.parent = new Int32Array(count);
        work.state = new Uint32Array(count);
        work.generation = 0;
    }
    work.generation += 2;
    if (work.generation > 0xFFFFFFF0) { work.state.fill(0); work.generation = 2; }
    work.heapSize = 0;
}
// Min-heap of cells ordered by their estimated total cost, then by their estimated cost to the goal
function heapPush(cell, f, h) {
    if (work.heapSize === work.heapCells.length) {
        const grow = (array) => { const bigger = new array.constructor(array.length * 2); bigger.set(array); return bigger; };
        work.heapCells = grow(work.heapCells); work.heapF = grow(work.heapF); work.heapH = grow(work.heapH);
    }
    const cells = work.heapCells, fs = work.heapF, hs = work.heapH;
    let i = work.heapSize++;
    while (i > 0) {
        const parent = (i - 1) >> 1;
        if (fs[parent] < f || (fs[parent] === f && hs[parent] <= h)) break;
        cells[i] = cells[parent]; fs[i] = fs[parent]; hs[i] = hs[parent];
        i = parent;
    }
    cells[i] = cell; fs[i] = f; hs[i] = h;
}
function heapPop() {
    const cells = work.heapCells, fs = work.heapF, hs = work.heapH, top = cells[0];
    const size = --work.heapSize;
    if (!size) return top;
    const cell = cells[size], f = fs[size], h = hs[size];
    let i = 0;
    for (;;) {
        let child = 2 * i + 1;
        if (child >= size) break;
        if (child + 1 < size && (fs[child + 1] < fs[child] || (fs[child + 1] === fs[child] && hs[child + 1] < hs[child]))) child++;
        if (f < fs[child] || (f === fs[child] && h <= hs[child])) break;
        cells[i] = cells[child]; fs[i] = fs[child]; hs[i] = hs[child];
        i = child;
    }
    cells[i] = cell; fs[i] = f; hs[i] = h;
    return top;
}

// An entity (or any object with a hitbox and a blockedAt): duck typing, the tile map does not import Entity
function isEntity(value) {
    return value !== null && typeof value === 'object' && 'hitBox' in value && 'blockedAt' in value;
}

// A point of the world {x, y}, or the center of the hitbox of an entity
function toPoint(value, what) {
    if (isEntity(value)) {
        const box = value.hitBox;
        return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    }
    if (value === null || typeof value !== 'object' || !Number.isFinite(value.x) || !Number.isFinite(value.y))
        throw new Error(`Invalid ${what}, must be a point {x, y} or an entity`);
    return { x: value.x, y: value.y };
}

// Does the segment a -> b go through the inside of a rectangle (touching its sides does not count)
function segmentHits(ax, ay, bx, by, left, top, right, bottom) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) < 1e-12) {
        if (ax <= left || ax >= right) return false;
    } else {
        let ta = (left - ax) / dx, tb = (right - ax) / dx;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 >= t1) return false;
    }
    if (Math.abs(dy) < 1e-12) return ay > top && ay < bottom;
    let ta = (top - ay) / dy, tb = (bottom - ay) / dy;
    if (ta > tb) [ta, tb] = [tb, ta];
    return Math.max(t0, ta) < Math.min(t1, tb);
}

/**
 * Test of a straight move on a map: clear(a, b) is true when a hitbox of the given size ({width, height}, null: a point)
 * goes from the point a to the point b without touching a cell that is not free in the mask (one-way cells included)
 */
function straightLine(map, mask, size) {
    const columns = map.columns, rows = map.rows, width = map.cellWidth, height = map.cellHeight, origin = map.cellRect(0, 0);
    const halfWidth = size ? size.width / 2 : 0, halfHeight = size ? size.height / 2 : 0;
    return (a, b) => {
        // Cells the hitbox can touch along the segment, each blocking one tested against the segment (the box moving
        // along a segment touches a cell when the segment crosses the cell grown by half the box)
        const top = Math.min(a.y, b.y) - halfHeight, bottom = Math.max(a.y, b.y) + halfHeight;
        const firstRow = Math.max(0, Math.floor((top - origin.y) / height)), lastRow = Math.min(rows - 1, Math.floor((bottom - origin.y) / height));
        const dx = b.x - a.x, dy = b.y - a.y;
        for (let row = firstRow; row <= lastRow; row++) {
            // Part of the segment whose box can reach the row: only the columns under it
            let fromX = Math.min(a.x, b.x), toX = Math.max(a.x, b.x);
            if (Math.abs(dy) >= 1e-12) {
                const bandTop = origin.y + row * height - halfHeight, bandBottom = bandTop + height + 2 * halfHeight;
                let t0 = (bandTop - a.y) / dy, t1 = (bandBottom - a.y) / dy;
                if (t0 > t1) [t0, t1] = [t1, t0];
                t0 = Math.max(0, t0); t1 = Math.min(1, t1);
                if (t0 > t1) continue;
                fromX = a.x + dx * t0; toX = a.x + dx * t1;
                if (fromX > toX) [fromX, toX] = [toX, fromX];
            }
            const firstColumn = Math.max(0, Math.floor((fromX - halfWidth - origin.x) / width));
            const lastColumn = Math.min(columns - 1, Math.floor((toX + halfWidth - origin.x) / width));
            for (let column = firstColumn; column <= lastColumn; column++) {
                if (!mask[row * columns + column]) continue;
                const cellLeft = origin.x + column * width, cellTop = origin.y + row * height;
                if (segmentHits(a.x, a.y, b.x, b.y, cellLeft - halfWidth + EPSILON, cellTop - halfHeight + EPSILON,
                    cellLeft + width + halfWidth - EPSILON, cellTop + height + halfHeight - EPSILON)) return false;
            }
        }
        return true;
    };
}

/**
 * Shortest way between two points of a tile map (A* on its cells): see TileMap.findPath
 * @param {TileMap} map
 * @param {Navigation} navigation - The passability cache of the map
 */
function findPath(map, navigation, from, to, options) {
    options = checkOptions(options, 'TileMap.findPath');
    for (const key of Object.keys(options))
        if (!['blockedAt', 'plane', 'diagonal', 'smooth', 'size', 'maxNodes'].includes(key))
            throw new Error(`TileMap.findPath: unknown option "${key}"`);
    const entity = isEntity(from) ? from : null;
    const start = toPoint(from, 'from'), goal = toPoint(to, 'to');
    const box = entity?.hitBox;
    const {
        blockedAt = entity ? entity.blockedAt : 1,
        plane = entity ? entity.plane : 0,
        diagonal = true,
        smooth = true,
        size = box ? { width: box.right - box.left, height: box.bottom - box.top } : null,
        maxNodes = null,
    } = options;
    if (blockedAt !== null && !Number.isFinite(blockedAt)) throw new Error('Invalid blockedAt, must be a number or null');
    if (!Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer');
    if (typeof diagonal !== 'boolean') throw new Error('Invalid diagonal, must be a boolean');
    if (typeof smooth !== 'boolean') throw new Error('Invalid smooth, must be a boolean');
    if (size !== null && (typeof size !== 'object' || !(size.width >= 0) || !(size.height >= 0)))
        throw new Error('Invalid size, must be {width, height} or null');
    if (maxNodes !== null && (!Number.isInteger(maxNodes) || maxNodes < 1)) throw new Error('Invalid maxNodes, must be an integer > 0 or null');

    // The search goes over the places of the entity: cells, or blocks of cells for an entity bigger than a cell
    const blocks = blocksOf(map, size);
    const startIndex = blocks.at(start.x, start.y), goalIndex = blocks.at(goal.x, goal.y);
    if (startIndex < 0 || goalIndex < 0) return null;
    const columns = map.columns, rows = map.rows, width = map.cellWidth, height = map.cellHeight, diagonalCost = Math.hypot(width, height);
    const entry = navigation.get(blockedAt, plane, blocks.columns, blocks.rows), mask = entry.mask;
    if (mask[goalIndex] & FULL) return null;
    // Different areas: no way, without searching (a start inside a wall has no area: searched)
    const areas = navigation.areas(entry);
    if (areas[startIndex] !== -1 && areas[startIndex] !== areas[goalIndex]) return null;

    // A*
    const goalColumn = goalIndex % columns, goalRow = (goalIndex - goalColumn) / columns;
    const heuristic = (column, row) => {
        const dc = Math.abs(column - goalColumn), dr = Math.abs(row - goalRow);
        if (!diagonal) return dc * width + dr * height;
        const both = dc < dr ? dc : dr;
        return both * diagonalCost + (dc - both) * width + (dr - both) * height;
    };
    prepare(columns * rows);
    const cost = work.cost, parent = work.parent, state = work.state, open = work.generation, closed = open + 1;
    const stepCount = diagonal ? 8 : 4;
    cost[startIndex] = 0;
    parent[startIndex] = -1;
    state[startIndex] = open;
    heapPush(startIndex, heuristic(startIndex % columns, Math.floor(startIndex / columns)), 0);
    let found = startIndex === goalIndex, expanded = 0;
    while (!found && work.heapSize) {
        const current = heapPop();
        if (state[current] === closed) continue;
        if (current === goalIndex) { found = true; break; }
        if (maxNodes !== null && ++expanded > maxNodes) return null;
        state[current] = closed;
        const column = current % columns, row = (current - column) / columns, currentCost = cost[current];
        for (let s = 0; s < stepCount; s++) {
            const dc = STEP_COLUMNS[s], dr = STEP_ROWS[s];
            const nextColumn = column + dc, nextRow = row + dr;
            if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
            const next = current + dr * columns + dc;
            if (state[next] === closed) continue;
            // Entering a cell against one of its sides: a one-way cell only blocks from its side
            const sideX = dc > 0 ? LEFT : RIGHT, sideY = dr > 0 ? TOP : BOTTOM;
            let stepCost;
            if (dc && dr) {
                // Diagonal: no corner cut, both cells beside the move must let the entity in
                if (mask[current + dc] & (FULL | sideX) || mask[current + dr * columns] & (FULL | sideY)) continue;
                if (mask[next] & (FULL | sideX | sideY)) continue;
                stepCost = diagonalCost;
            } else {
                if (mask[next] & (FULL | (dc ? sideX : sideY))) continue;
                stepCost = dc ? width : height;
            }
            const nextCost = currentCost + stepCost;
            if (state[next] === open && nextCost >= cost[next]) continue;
            cost[next] = nextCost;
            parent[next] = current;
            state[next] = open;
            const h = heuristic(nextColumn, nextRow);
            heapPush(next, nextCost + h, h);
        }
    }
    if (!found) return null;

    // Cells of the way, from the start to the goal
    const way = [];
    for (let cell = goalIndex; cell !== startIndex; cell = parent[cell]) way.push(cell);
    way.push(startIndex);
    way.reverse();
    // Straight moves are tested on the cells themselves, with the size of the hitbox
    const clear = straightLine(map, entry.base?.mask ?? mask, size);
    // The last point: the goal, unless the entity does not fit there (bigger than a cell, against a wall): then the
    // center of its block, the closest place where it fits
    const end = blocks.columns === 1 && blocks.rows === 1 ? goal : finalPoint(blocks, goalIndex, goal, clear);
    // The points: the centers of the places after the start one, the end instead of the center of the goal place
    const points = [start, ...way.slice(1, -1).map(blocks.center), end];
    // A start off the center of its place may not reach the next point in a straight line (a corner): its center first
    if (startIndex !== goalIndex && !clear(start, points[1])) {
        const own = blocks.center(startIndex);
        if (Math.hypot(own.x - start.x, own.y - start.y) > EPSILON) points.splice(1, 0, own);
    }
    if (!smooth) return points.slice(1);

    // Smoothing: skip the points the entity can reach in a straight line from the previous kept one
    const smoothed = [];
    let anchor = 0;
    for (let k = 2; k < points.length; k++) {
        if (clear(points[anchor], points[k])) continue;
        anchor = k - 1;
        smoothed.push(points[anchor]);
    }
    smoothed.push(end);
    return smoothed;
}

const LOOKAHEAD = 8; // Cells of a flow field looked ahead for a straight move (see FlowField._waypoint)
const REACHED = 1e-3; // Distance under which a point is reached (rounding of the moves)

/**
 * Directions toward a target from every cell of a tile map, for many entities at once: made by TileMap.flowField.
 * One search from the target (Dijkstra) gives each cell its distance to the target and the next cell toward it; reading
 * a cell then costs nothing. It is computed again only when the target changes cell or the blocking cells of the map
 * change, when the field is read (directionAt, distanceAt, update, the entities following it).
 */
class FlowField {
    #map;
    #navigation;
    #target; // Entity, or point {x, y}
    #blockedAt;
    #plane;
    #diagonal;
    #size; // Hitbox size {width, height} of the entities, null: no bigger than a cell
    #blocks; // Places of these entities (see blocksOf)
    #entry = null; // Mask the field was computed with, and its changes then
    #changes = -1;
    #targetIndex = -2; // Cell of the target when computed (-1: out of the map)
    #point = null; // Target point read at the last refresh, moved to the center of its block when the entities do not fit there
    #maxDistance; // Cells farther from the target are not searched (null: no limit)
    // Search arrays: a cell is reached by the last computation when stamp === generation (distance and next set), done
    // when stamp === generation + 1; any other stamp: no way. Nothing to clear between two computations, so a computation
    // costs the cells it reaches only (maxDistance)
    #distance = null; // Float32Array: distance to the target along the cells
    #next = null; // Int32Array: next cell toward the target (-1: the target cell)
    #stamp = null; // Uint32Array
    #generation = 0;
    #version = 0; // Increased on each computation
    #warned = false;
    /** Made by TileMap.flowField (internal use) */
    constructor(map, navigation, target, options) {
        options = checkOptions(options, 'TileMap.flowField');
        for (const key of Object.keys(options))
            if (!['blockedAt', 'plane', 'diagonal', 'size', 'maxDistance'].includes(key)) throw new Error(`TileMap.flowField: unknown option "${key}"`);
        const { blockedAt = 1, plane = 0, diagonal = true, size = null, maxDistance = null } = options;
        if (blockedAt !== null && !Number.isFinite(blockedAt)) throw new Error('Invalid blockedAt, must be a number or null');
        if (!Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer');
        if (typeof diagonal !== 'boolean') throw new Error('Invalid diagonal, must be a boolean');
        if (size !== null && (typeof size !== 'object' || !(size.width >= 0) || !(size.height >= 0)))
            throw new Error('Invalid size, must be {width, height} or null');
        this.#size = size && { width: size.width, height: size.height };
        if (maxDistance !== null && !(typeof maxDistance === 'number' && maxDistance >= 0))
            throw new Error('Invalid maxDistance, must be a number >= 0 or null');
        this.#maxDistance = maxDistance;
        this.#map = map;
        this.#navigation = navigation;
        this.#blockedAt = blockedAt;
        this.#plane = plane;
        this.#diagonal = diagonal;
        this.#setTarget(target);
    }
    #setTarget(target) {
        toPoint(target, 'target');
        this.#target = isEntity(target) ? target : { x: target.x, y: target.y };
    }
    /**
     * Change the target, or check the current one (no argument): the field is computed again when the target is in
     * another cell, or the blocking cells of the map changed. Not needed for an entity target: the field follows it.
     * @param {object|Entity} target - Point of the world {x, y}, or an entity (the center of its hitbox), optional
     * @returns {boolean} true when the field was computed again
     */
    update(target) {
        if (target !== undefined) this.#setTarget(target);
        return this.#refresh();
    }
    /**
     * Direction to go from a point of the world toward the target: a unit vector {x, y} toward the farthest of the next
     * cells reachable in a straight line (the target point itself once in sight), null when the point is out of the
     * map, no way leads to the target, or the point is the target. For your own moves; entity.followField uses it with
     * the hitbox of the entity.
     * @param {number} x
     * @param {number} y
     * @returns {object|null}
     */
    directionAt(x, y) {
        const waypoint = this._waypoint({ x, y }, null);
        if (!waypoint) return null;
        const dx = waypoint.x - x, dy = waypoint.y - y, length = Math.hypot(dx, dy);
        if (length <= REACHED) return null;
        return { x: dx / length, y: dy / length };
    }
    /**
     * Distance in pixels from a point of the world to the target, along the cells (from cell center to cell center, 0
     * in the cell of the target), Infinity when the point is out of the map or no way leads to the target
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    distanceAt(x, y) {
        this.#refresh();
        const index = this.#blocks.at(x, y);
        return index < 0 ? Infinity : this.#distanceOf(index);
    }
    /** blockedAt, plane and size of the field (internal use: Entity.followField) */
    get _settings() {
        return { blockedAt: this.#blockedAt, plane: this.#plane, size: this.#size };
    }
    /** Does a hitbox of this size fit in the blocks of the field (internal use: Entity.followField) */
    _fits(size) {
        const blocks = blocksOf(this.#map, this.#size), needed = blocksOf(this.#map, size);
        return needed.columns <= blocks.columns && needed.rows <= blocks.rows;
    }
    /** Warn once about an entity blocked differently from the field (internal use: Entity.followField) */
    _warnOnce(message) {
        if (this.#warned) return;
        this.#warned = true;
        console.warn(message);
    }
    /**
     * Point to walk to from a point of the world (internal use: directionAt, Entity.followField): the farthest of the
     * next cell centers (at most LOOKAHEAD) that a hitbox of this size ({width, height}, null: a point) reaches in a
     * straight line; {x, y, final: true} for the target point; null when out of the map or without a way
     */
    _waypoint(point, size) {
        this.#refresh();
        const map = this.#map, blocks = this.#blocks, index = blocks.at(point.x, point.y);
        if (index < 0 || this.#distanceOf(index) === Infinity) return null;
        const goal = this.#point, targetIndex = this.#targetIndex, next = this.#next;
        if (index === targetIndex) return { x: goal.x, y: goal.y, final: true };
        const pointOf = (i) => i === targetIndex ? { x: goal.x, y: goal.y, final: true } : { ...blocks.center(i), final: false };
        const mask = this.#entry.mask;
        if (mask[index] & FULL) return pointOf(next[index]); // Inside a blocking place: out of it first
        const clear = straightLine(map, this.#entry.base?.mask ?? mask, size);
        let best = null;
        for (let k = 0, i = index; k < LOOKAHEAD; k++) {
            i = next[i];
            if (i < 0) break;
            const candidate = pointOf(i);
            if (!clear(point, candidate)) break;
            best = candidate;
            if (candidate.final) break;
        }
        if (best) return best;
        // The next cell is not in a straight line from here (a corner on the way): the center of this cell first, from
        // which the next one always is
        const own = pointOf(index);
        if (Math.hypot(own.x - point.x, own.y - point.y) > REACHED) return own;
        return pointOf(next[index]);
    }
    // Compute the field again when the target changed cell or the map changed
    #refresh() {
        const map = this.#map;
        // Measured on each refresh: the map may have moved, or its cells changed size (tileset, scale)
        this.#blocks = blocksOf(map, this.#size);
        const blocks = this.#blocks, entry = this.#navigation.get(this.#blockedAt, this.#plane, blocks.columns, blocks.rows);
        const point = toPoint(this.#target, 'target'), index = blocks.at(point.x, point.y);
        this.#point = index < 0 || (blocks.columns === 1 && blocks.rows === 1) ? point :
            finalPoint(blocks, index, point, straightLine(map, entry.base.mask, this.#size));
        if (entry === this.#entry && entry.changes === this.#changes && index === this.#targetIndex &&
            this.#distance?.length === map.columns * map.rows) return false;
        this.#entry = entry;
        this.#changes = entry.changes;
        this.#targetIndex = index;
        this.#compute(entry.mask, index);
        this.#version++;
        return true;
    }
    // Distance of a place found by the last computation, Infinity when it found none
    #distanceOf(index) {
        const stamp = this.#stamp[index];
        return stamp === this.#generation || stamp === this.#generation + 1 ? this.#distance[index] : Infinity;
    }
    // Dijkstra from the target, along the moves reversed: a cell gets the neighbour it can move into toward the target
    #compute(mask, targetIndex) {
        const map = this.#map, columns = map.columns, rows = map.rows, count = columns * rows;
        const width = map.cellWidth, height = map.cellHeight, diagonalCost = Math.hypot(width, height);
        const maxDistance = this.#maxDistance ?? Infinity;
        if (this.#distance?.length !== count) {
            this.#distance = new Float32Array(count);
            this.#next = new Int32Array(count);
            this.#stamp = new Uint32Array(count);
            this.#generation = 0;
        }
        this.#generation += 2;
        if (this.#generation > 0xFFFFFFF0) { this.#stamp.fill(0); this.#generation = 2; }
        const distance = this.#distance, next = this.#next, stamp = this.#stamp, reached = this.#generation, done = reached + 1;
        if (targetIndex < 0 || mask[targetIndex] & FULL) return;
        distance[targetIndex] = 0;
        next[targetIndex] = -1;
        stamp[targetIndex] = reached;
        work.heapSize = 0;
        heapPush(targetIndex, 0, 0);
        const stepCount = this.#diagonal ? 8 : 4;
        while (work.heapSize) {
            const cell = heapPop();
            if (stamp[cell] === done) continue;
            stamp[cell] = done;
            const column = cell % columns, row = (cell - column) / columns, cellDistance = distance[cell];
            for (let s = 0; s < stepCount; s++) {
                // The neighbour moving into this cell: its move goes the other way (-dc, -dr)
                const dc = STEP_COLUMNS[s], dr = STEP_ROWS[s];
                const fromColumn = column + dc, fromRow = row + dr;
                if (fromColumn < 0 || fromRow < 0 || fromColumn >= columns || fromRow >= rows) continue;
                const from = cell + dr * columns + dc;
                if (stamp[from] === done) continue;
                // Entering this cell against one of its sides (a one-way cell only blocks from its side); a blocking
                // neighbour can still leave toward it (an entity inside a wall gets out)
                const sideX = dc < 0 ? LEFT : RIGHT, sideY = dr < 0 ? TOP : BOTTOM;
                let stepCost;
                if (dc && dr) {
                    // Diagonal: no corner cut, both cells beside the move must let the entity in
                    if (mask[cell + dr * columns] & (FULL | sideX) || mask[cell + dc] & (FULL | sideY)) continue;
                    if (mask[cell] & (FULL | sideX | sideY)) continue;
                    stepCost = diagonalCost;
                } else {
                    if (mask[cell] & (FULL | (dc ? sideX : sideY))) continue;
                    stepCost = dc ? width : height;
                }
                const fromDistance = cellDistance + stepCost;
                if (fromDistance > maxDistance || (stamp[from] === reached && fromDistance >= distance[from])) continue;
                distance[from] = fromDistance;
                next[from] = cell;
                stamp[from] = reached;
                heapPush(from, fromDistance, 0);
            }
        }
    }
}

export { findPath, Navigation, FlowField };
