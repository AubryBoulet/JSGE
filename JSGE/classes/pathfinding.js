// Pathfinding on the grid of a TileMap (see TileMap.findPath and Entity.followPath)
import { checkOptions } from "./options.js";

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
            if (entry.tilesVersion !== tilesVersion) { this.#masks.delete(key); return; }
            entry.mask[index] = this.#cellBits(index, entry.blockedAt, entry.plane);
            entry.areas = null;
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
    static #bits(tileset, tile, blockedAt) {
        if (tileset.tileElevation(tile) < blockedAt) return 0;
        return SIDE_BITS[tileset.tileOneWay(tile)] ?? FULL;
    }
    #cellBits(index, blockedAt, plane) {
        if (blockedAt === null) return 0;
        let bits = 0;
        for (const layer of this.#layers()) {
            if (!this.#counts(layer, plane)) continue;
            const tile = layer._cells[index];
            if (tile >= 0) bits |= Navigation.#bits(layer.drawnTileset, tile, blockedAt);
        }
        return bits;
    }
    /** The cached mask of a blockedAt / plane: {mask, areas: null until areas() is called} */
    get(blockedAt, plane) {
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
                const tileset = layer.drawnTileset, cells = layer._cells, bitsOf = [];
                for (let i = 0; i < count; i++) {
                    const tile = cells[i];
                    if (tile < 0) continue;
                    let bits = bitsOf[tile];
                    if (bits === undefined) bits = bitsOf[tile] = Navigation.#bits(tileset, tile, blockedAt);
                    mask[i] |= bits;
                }
            }
        }
        entry = { version: this.#version, tilesVersion, blockedAt, plane, mask, areas: null };
        this.#masks.delete(key);
        this.#masks.set(key, entry);
        if (this.#masks.size > MAX_MASKS) this.#masks.delete(this.#masks.keys().next().value);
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

    const startCell = map.cellAt(start.x, start.y), goalCell = map.cellAt(goal.x, goal.y);
    if (!startCell || !goalCell) return null;
    const columns = map.columns, rows = map.rows, width = map.cellWidth, height = map.cellHeight, diagonalCost = Math.hypot(width, height);
    const startIndex = startCell.row * columns + startCell.column, goalIndex = goalCell.row * columns + goalCell.column;
    const entry = navigation.get(blockedAt, plane), mask = entry.mask;
    if (mask[goalIndex] & FULL) return null;
    // Different areas: no way, without searching (a start inside a wall has no area: searched)
    const areas = navigation.areas(entry);
    if (areas[startIndex] !== -1 && areas[startIndex] !== areas[goalIndex]) return null;

    // A*
    const goalColumn = goalCell.column, goalRow = goalCell.row;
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
    heapPush(startIndex, heuristic(startCell.column, startCell.row), 0);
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
    const origin = map.cellRect(0, 0);
    const center = (index) => {
        const column = index % columns, row = (index - column) / columns;
        return { x: origin.x + (column + 0.5) * width, y: origin.y + (row + 0.5) * height };
    };
    // The points: the centers of the cells after the start one, the goal point instead of the center of its cell
    const points = [start, ...way.slice(1, -1).map(center), goal];
    if (!smooth) return points.slice(1);

    // Smoothing: skip the points the entity can reach in a straight line from the previous kept one
    const halfWidth = size ? size.width / 2 : 0, halfHeight = size ? size.height / 2 : 0;
    const clear = (a, b) => {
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
    const smoothed = [];
    let anchor = 0;
    for (let k = 2; k < points.length; k++) {
        if (clear(points[anchor], points[k])) continue;
        anchor = k - 1;
        smoothed.push(points[anchor]);
    }
    smoothed.push(goal);
    return smoothed;
}

export { findPath, Navigation };
