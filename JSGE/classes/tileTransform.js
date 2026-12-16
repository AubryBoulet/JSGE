/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// ---- Transforms of the cells: a code from 0 to 15, flippedX 1 + flippedY 2 + quarter turns (clockwise) x 4.
// The flips are applied first, then the rotation.
const FLIP_X = 1, FLIP_Y = 2;
const ROTATIONS = [0, 90, 180, 270];
const NO_TRANSFORM = { flippedX: false, flippedY: false, rotation: 0 };

// Code of a transform given as {flippedX, flippedY, rotation} (each optional), checked
function transformCode(transform, what) {
    if (transform === undefined || transform === null) return 0;
    if (typeof transform !== 'object' || Array.isArray(transform))
        throw new Error(`${what}: invalid transform, must be an object {flippedX, flippedY, rotation}`);
    Object.keys(transform).forEach((key) => {
        if (!['flippedX', 'flippedY', 'rotation'].includes(key)) console.warn(`[JSGE] ${what}: unknown transform option "${key}" ignored`);
    });
    const { flippedX = false, flippedY = false, rotation = 0 } = transform;
    if (typeof flippedX !== 'boolean' || typeof flippedY !== 'boolean')
        throw new Error(`${what}: invalid transform, flippedX and flippedY must be booleans`);
    if (!ROTATIONS.includes(rotation))
        throw new Error(`${what}: invalid rotation ${rotation}, must be 0, 90, 180 or 270`);
    return (flippedX ? FLIP_X : 0) | (flippedY ? FLIP_Y : 0) | (ROTATIONS.indexOf(rotation) << 2);
}
// {flippedX, flippedY, rotation} of a code
function transformOf(code) {
    if (code === 0) return { ...NO_TRANSFORM };
    return { flippedX: (code & FLIP_X) !== 0, flippedY: (code & FLIP_Y) !== 0, rotation: ROTATIONS[code >> 2] };
}
// A quarter or three quarter turn needs square tiles (a turned tile must fit its cell)
function checkTurn(code, tileset, what) {
    const { width, height } = tileset.tiles;
    if ((code >> 2) % 2 === 1 && width !== height)
        throw new Error(`${what}: rotation 90 / 270 needs square tiles, the tiles are ${width}x${height}`);
    return code;
}
// Check a code of a transforms array
function checkCode(code, what) {
    if (!Number.isInteger(code) || code < 0 || code > 15)
        throw new Error(`Invalid ${what} ${code}, must be an integer from 0 to 15 (flippedX 1 + flippedY 2 + quarter turns x 4)`);
    return code;
}

// Side a one-way tile blocks from, once transformed (a side is a direction: top is (0, -1), y going down)
const SIDE_VECTORS = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
function transformSide(side, code) {
    if (side === null || code === 0) return side;
    let [x, y] = SIDE_VECTORS[side];
    if (code & FLIP_X) x = -x;
    if (code & FLIP_Y) y = -y;
    for (let turn = code >> 2; turn > 0; turn--) [x, y] = [-y, x]; // A quarter turn clockwise
    return Object.keys(SIDE_VECTORS).find((key) => SIDE_VECTORS[key][0] === x && SIDE_VECTORS[key][1] === y);
}

// Slope of a tile once transformed (see Sprite tileSlope): flippedX swaps the heights, flippedY turns a floor into a
// ceiling (same heights: a ceiling measures them from the top), a half turn does both. A quarter turn would give a
// slanted wall, which slopes cannot be: null (the tile blocks as a full square), with a warning once per tile.
// The transformed slopes are cached: the same object for the same slope and code (cells compared by identity).
const turnedSlopes = new WeakMap(); // slope -> [slope of each code]
const warnedTurns = new WeakMap(); // tileset -> Set of the tiles warned about
function transformSlope(slope, code, tileset, tile) {
    if (slope === null || code === 0) return slope;
    let cache = turnedSlopes.get(slope);
    if (!cache) turnedSlopes.set(slope, cache = []);
    if (code in cache) return cache[code];
    const turns = code >> 2;
    let result = null;
    if (turns % 2 === 1) {
        let warned = warnedTurns.get(tileset);
        if (!warned) warnedTurns.set(tileset, warned = new Set());
        if (!warned.has(tile)) {
            warned.add(tile);
            console.warn(`[JSGE] TileMap: tile ${tile} of "${tileset.name}" is a slope turned by 90 / 270 degrees, it blocks as a full square`);
        }
    } else {
        const flipX = ((code & FLIP_X) !== 0) !== (turns === 2), flipY = ((code & FLIP_Y) !== 0) !== (turns === 2);
        const kind = flipY ? (slope.kind === 'floor' ? 'ceiling' : 'floor') : slope.kind;
        result = flipX ? { kind, left: slope.right, right: slope.left } : { kind, left: slope.left, right: slope.right };
    }
    cache[code] = result;
    return result;
}

export { FLIP_X, FLIP_Y, transformCode, transformOf, checkTurn, checkCode, transformSide, transformSlope };
