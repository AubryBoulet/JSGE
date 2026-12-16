/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Sprite } from "./sprites.js";
import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName, exportAssigns, compact, defineObjectMeta, checkOpacity, checkParallax, parallaxJSON } from "./options.js";
import { FrameStats } from "./frameStats.js";
import { findPath, Navigation, FlowField } from "./pathfinding.js";
import { FLIP_X, FLIP_Y, transformCode, transformOf, checkTurn, checkCode, transformSide, transformSlope } from "./tileTransform.js";

// Number of a cell without tile
const EMPTY = -1;

// Check a tileset: a sprite cut into tiles
function checkTileset(tileset, what) {
    if (!(tileset instanceof Sprite) || !tileset.tiles)
        throw new Error(`Invalid ${what}, must be a Sprite cut into tiles (see Sprite tiles)`);
    return tileset;
}

// Check a tile number of a tileset: -1 (empty) or a tile of the tileset (the count is only known once it is loaded)
function checkTile(tile, tileset, what = 'tile') {
    if (!Number.isInteger(tile) || tile < EMPTY)
        throw new Error(`Invalid ${what} ${tile}, must be an integer >= 0, or -1 for an empty cell`);
    if (tile !== EMPTY && tileset.imageLoaded && tile >= tileset.tileCount)
        throw new Error(`Invalid ${what} ${tile}, the tileset has ${tileset.tileCount} tiles`);
    return tile;
}

/**
 * A layer of a TileMap: a tile number for each cell of the grid of the map. Get it with tileMap.layer().
 * The layers are drawn in their order: the first one at the bottom.
 */
class TileLayer {
    #map;
    #tiles;
    #transforms; // Transform code of each cell (see transformCode), 0: none
    #name = null;
    #tileset = null;
    #visible = true;
    #opacity = 1;
    #blocking = true;
    #plane = null; // Plane of the entities the layer blocks, null: every plane

    // Use tileMap.addLayer()
    constructor(map, options) {
        this.#map = map;
        options = checkOptions(options, 'TileLayer');
        Object.keys(options).forEach((key) => {
            if (!['name', 'tileset', 'visible', 'opacity', 'blocking', 'plane', 'tiles', 'transforms'].includes(key))
                console.warn(`[JSGE] TileMap layer: unknown option "${key}" ignored`);
        });
        const { name = null, tileset = null, visible = true, opacity = 1, blocking = true, plane = null, tiles = null, transforms = null } = options;
        this.blocking = blocking;
        this.plane = plane;
        this.name = name;
        this.tileset = tileset;
        this.visible = visible;
        this.opacity = opacity;
        this.#tiles = new Int32Array(map.columns * map.rows).fill(EMPTY);
        this.#transforms = new Uint8Array(map.columns * map.rows);
        if (tiles !== null) this.tiles = tiles;
        if (transforms !== null) this.transforms = transforms;
    }
    /**
     * Export the layer: {name, tileset, visible, opacity, blocking, plane, tiles, transforms}, the tileset given by its name (null:
     * the tileset of the map), tiles being the tile numbers of the cells row by row (-1: empty cell), transforms their
     * transform codes (see transforms), left out when no cell is flipped or turned
     */
    toJSON() {
        const json = { name: this.#name, tileset: this.#tileset?.name ?? null, visible: this.#visible, opacity: this.#opacity, blocking: this.#blocking, plane: this.#plane, tiles: this.tiles };
        if (this.#transforms.some((code) => code !== 0)) json.transforms = this.transforms;
        return json;
    }
    /** Name of the layer (string or null), used by tileMap.layer(name) */
    set name(name) { this.#name = checkName(name); }
    get name() { return this.#name; }
    /**
     * Tileset of the layer, null to use the tileset of the map. Its tiles must have the size of the tiles of the map.
     */
    set tileset(tileset) {
        if (tileset !== null) {
            checkTileset(tileset, 'layer tileset');
            const own = tileset.tiles, map = this.#map.tileset.tiles;
            if (own.width !== map.width || own.height !== map.height)
                throw new Error(`Invalid layer tileset, its tiles (${own.width}x${own.height}) must have the size of the tiles of the map (${map.width}x${map.height})`);
        }
        this.#tileset = tileset;
        this.#map._blockingChanged();
    }
    get tileset() { return this.#tileset; }
    /** Draw the layer (default true) */
    set visible(visible) {
        if (typeof visible !== 'boolean') throw new Error('Invalid visible, must be a boolean');
        this.#visible = visible;
    }
    get visible() { return this.#visible; }
    /** Opacity of the layer, from 0 (transparent) to 1 (default 1) (a value out of range is clamped, with a warning) */
    set opacity(opacity) {
        this.#opacity = checkOpacity(opacity, 'TileMap layer');
    }
    get opacity() { return this.#opacity; }
    /**
     * The tiles of the layer block the entities (see Entity blockedAt and Sprite tiles elevations), false for a layer
     * nothing bumps into (roofs drawn over the player...) (default true)
     */
    set blocking(blocking) {
        if (typeof blocking !== 'boolean') throw new Error('Invalid blocking, must be a boolean');
        this.#blocking = blocking;
        this.#map._blockingChanged();
    }
    get blocking() { return this.#blocking; }
    /**
     * Plane of the entities the tiles of the layer block (see Entity plane): a bridge layer on plane 1 and a water layer
     * on plane 0 let the player cross the bridge. null: every plane (default null)
     */
    set plane(plane) {
        if (plane !== null && !Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer or null');
        this.#plane = plane;
        this.#map._blockingChanged();
    }
    get plane() { return this.#plane; }
    /**
     * Tile numbers of the cells, row by row (columns x rows numbers, -1: empty cell). The getter returns a copy:
     * change a cell with tileMap.setTile()
     */
    set tiles(tiles) {
        const count = this.#map.columns * this.#map.rows;
        if (!Array.isArray(tiles) && !ArrayBuffer.isView(tiles))
            throw new Error('Invalid tiles, must be an array of tile numbers');
        if (tiles.length !== count)
            throw new Error(`Invalid tiles, ${tiles.length} numbers given for ${count} cells (columns x rows)`);
        const tileset = this.drawnTileset;
        tiles.forEach((tile, i) => checkTile(tile, tileset, `tile (cell ${i})`));
        this.#tiles = Int32Array.from(tiles);
        this.#tiles.forEach((tile, i) => { if (tile === EMPTY) this.#transforms[i] = 0; }); // An empty cell has no transform
        this.#map._blockingChanged();
    }
    get tiles() { return Array.from(this.#tiles); }
    /**
     * Transforms of the cells, row by row (columns x rows codes from 0 to 15: flippedX 1 + flippedY 2 + quarter turns
     * clockwise x 4, the flips applied first; 0: as in the tileset). The getter returns a copy: change a cell with
     * tileMap.setTile(), read it with tileMap.getTileTransform(). An empty cell keeps no transform.
     */
    set transforms(transforms) {
        const count = this.#map.columns * this.#map.rows;
        if (!Array.isArray(transforms) && !ArrayBuffer.isView(transforms))
            throw new Error('Invalid transforms, must be an array of transform codes');
        if (transforms.length !== count)
            throw new Error(`Invalid transforms, ${transforms.length} codes given for ${count} cells (columns x rows)`);
        const tileset = this.drawnTileset;
        transforms.forEach((code, i) => checkTurn(checkCode(code, `transform (cell ${i})`), tileset, `TileMap layer transforms (cell ${i})`));
        this.#transforms = Uint8Array.from(transforms);
        this.#tiles.forEach((tile, i) => { if (tile === EMPTY) this.#transforms[i] = 0; });
        this.#map._blockingChanged();
    }
    get transforms() { return Array.from(this.#transforms); }
    /** Tileset the layer is drawn with: its own tileset, or the tileset of the map */
    get drawnTileset() { return this.#tileset ?? this.#map.tileset; }

    // Internal use (TileMap)
    get _cells() { return this.#tiles; }
    get _transforms() { return this.#transforms; }
    _resize(columns, rows) {
        const previous = this.#tiles, previousTransforms = this.#transforms, oldColumns = this.#map.columns, oldRows = this.#map.rows;
        this.#tiles = new Int32Array(columns * rows).fill(EMPTY);
        this.#transforms = new Uint8Array(columns * rows);
        for (let row = 0; row < Math.min(rows, oldRows); row++)
            for (let column = 0; column < Math.min(columns, oldColumns); column++) {
                this.#tiles[row * columns + column] = previous[row * oldColumns + column];
                this.#transforms[row * columns + column] = previousTransforms[row * oldColumns + column];
            }
    }
}

class TileMap {
    #tileset;
    #columns;
    #rows;
    #position = { x: 0, y: 0 };
    #scale = 1;
    #layers = [];
    #navigation = new Navigation(this, () => this.#layers); // Passability cache of findPath
    #name = null;
    #smoothing = false;
    #parallax = { x: 1, y: 1 }; // Part of the scrolling the map follows (see parallax), other than 1: decor
    static jsonType = 'TileMap'; // Type written in the exported scenes

    // Use TileMap.create()
    constructor(tileset, columns, rows) {
        this.#tileset = checkTileset(tileset, 'tileset');
        TileMap.#checkSize(columns, rows);
        this.#columns = columns;
        this.#rows = rows;
    }
    /**
     * Create a tile map: a grid of tiles drawn as one object of a scene, with one or several layers (ground, then
     * the objects on top of it...). Only the cells in view are drawn.
     * @param {object} options
     * @param {Sprite} options.tileset - Sprite cut into tiles (see Sprite tiles): its tile size is the size of a cell
     * @param {number} options.columns - Number of columns of the grid
     * @param {number} options.rows - Number of rows of the grid
     * @param {object} options.position - Top left corner of the map in the world {x,y} (default {x:0,y:0})
     * @param {number} options.scale - Scale of the tiles (default 1)
     * @param {boolean} options.smoothing - Smooth the tiles drawn scaled, when the camera smoothing is on too (default
     *   false: sharp tiles, without the lines a smoothed tile edge leaves between two tiles)
     * @param {number|object} options.parallax - Part of the scrolling of the camera the map follows: a number or {x, y}
     *   (default 1: moves with the world; 0.5: far decor, 1.5: foreground). Other than 1, the map is a decor: it
     *   blocks nothing (see parallax)
     * @param {object[]} options.layers - The layers, from the bottom one: [{name, tileset, visible, opacity, tiles}],
     *   see addLayer (default: one empty layer)
     * @param {string} options.name - Name of the map (default null)
     * @param {Array} assigns - Array of objects holding your own properties / methods (optional)
     * @returns {TileMap}
     */
    static create(options, assigns, { overwrite = false } = {}) {
        options = checkOptions(options, 'TileMap');
        if (assigns && !Array.isArray(assigns))
            throw new Error('Error creating tile map, assigns must be an Array of objects');
        const map = new TileMap(options.tileset, options.columns, options.rows);
        applyOptions(map, options, ['position', 'scale', 'smoothing', 'parallax', 'script', 'name'], 'TileMap', ['tileset', 'columns', 'rows', 'layers']);
        const layers = options.layers ?? [{}];
        if (!Array.isArray(layers)) throw new Error('TileMap.create: layers must be an array of layer options');
        layers.forEach((layer, i) => {
            try { map.addLayer(layer); }
            catch (error) { throw new Error(`TileMap.create: layers[${i}]: ${error.message}`); }
        });
        if (assigns) map.assign(assigns, { overwrite });
        return map;
    }
    static #checkSize(columns, rows) {
        if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns <= 0 || rows <= 0)
            throw new Error('Invalid tile map size, columns and rows must be integers > 0');
    }
    /**
     * Export the map: the options of TileMap.create(), the tilesets given by their name.
     * The properties added with assign() are exported in `assigns` (JSON values only).
     * @returns {object}
     */
    toJSON() {
        return compact({
            name: this.#name,
            tileset: this.#tileset.name,
            columns: this.#columns,
            rows: this.#rows,
            position: { x: this.#position.x, y: this.#position.y },
            scale: this.#scale,
            smoothing: this.#smoothing,
            parallax: parallaxJSON(this.#parallax),
            layers: this.#layers.map((layer) => layer.toJSON()),
            assigns: exportAssigns(this, 'TileMap'),
        });
    }
    assign(assigns, { overwrite = false } = {}) {
        assigns.forEach((assign) => {
            if (typeof assign !== 'object' || assign === null)
                throw new Error(`Error creating tile map, ${assign} is not an object!`);
            const safeAssign = {};
            for (const key of Object.keys(assign)) {
                if (key in this && !overwrite) {
                    console.warn(`assign: "${key}" already exists, ignored. Use overwrite: true to force.`);
                } else {
                    safeAssign[key] = assign[key];
                }
            }
            Object.assign(this, safeAssign);
        });
    }

    // ---- Layers
    /**
     * Add a layer
     * @param {object} options
     * @param {string} options.name - Name of the layer (default null)
     * @param {Sprite} options.tileset - Tileset of the layer, with the tile size of the map (default null: the
     *   tileset of the map)
     * @param {boolean} options.visible - Draw the layer (default true)
     * @param {number} options.opacity - Opacity from 0 to 1 (default 1)
     * @param {boolean} options.blocking - The tiles of the layer block the entities (default true)
     * @param {number} options.plane - The layer blocks only the entities of this plane (default null: every plane)
     * @param {number[]} options.tiles - Tile numbers of the cells row by row, -1 for an empty cell (default: empty)
     * @param {number[]} options.transforms - Transform codes of the cells row by row, see TileLayer transforms (default:
     *   none)
     * @param {number} index - Position of the layer, 0 being the bottom one (default: on top of the others)
     * @returns {TileLayer}
     */
    addLayer(options = {}, index = this.#layers.length) {
        if (!Number.isInteger(index) || index < 0 || index > this.#layers.length)
            throw new Error(`Invalid layer index ${index}, must be from 0 to ${this.#layers.length}`);
        const layer = new TileLayer(this, options);
        if (layer.name !== null && this.#layers.some((other) => other.name === layer.name))
            throw new Error(`Invalid layer name, the map already has a layer named "${layer.name}"`);
        this.#layers.splice(index, 0, layer);
        this.#navigation.invalidate();
        return layer;
    }
    /**
     * Get a layer
     * @param {number|string} layer - Index of the layer (0: the bottom one) or its name
     * @returns {TileLayer}
     */
    layer(layer) {
        const found = typeof layer === 'string' ? this.#layers.find((other) => other.name === layer) : this.#layers[layer];
        if (!found) throw new Error(`TileMap: layer ${typeof layer === 'string' ? `"${layer}"` : layer} not found`);
        return found;
    }
    /**
     * Remove a layer
     * @param {number|string} layer - Index or name of the layer
     */
    removeLayer(layer) {
        const found = this.layer(layer);
        this.#layers.splice(this.#layers.indexOf(found), 1);
        this.#navigation.invalidate();
    }
    /**
     * Move a layer to another position (0: the bottom one)
     * @param {number|string} layer - Index or name of the layer
     * @param {number} index - New position
     */
    moveLayer(layer, index) {
        const found = this.layer(layer);
        if (!Number.isInteger(index) || index < 0 || index >= this.#layers.length)
            throw new Error(`Invalid layer index ${index}, must be from 0 to ${this.#layers.length - 1}`);
        this.#layers.splice(this.#layers.indexOf(found), 1);
        this.#layers.splice(index, 0, found);
    }

    // ---- Cells
    #checkCell(column, row) {
        if (!Number.isInteger(column) || !Number.isInteger(row) || column < 0 || row < 0 || column >= this.#columns || row >= this.#rows)
            throw new Error(`Invalid cell (${column}, ${row}), the map has ${this.#columns} columns and ${this.#rows} rows`);
    }
    /**
     * Tile number of a cell, -1 for an empty cell
     * @param {number} column
     * @param {number} row
     * @param {number|string} layer - Index or name of the layer (default 0)
     */
    getTile(column, row, layer = 0) {
        this.#checkCell(column, row);
        return this.layer(layer)._cells[row * this.#columns + column];
    }
    /**
     * Flips and rotation of a cell (see setTile)
     * @param {number} column
     * @param {number} row
     * @param {number|string} layer - Index or name of the layer (default 0)
     * @returns {object} {flippedX, flippedY, rotation}, no flip and rotation 0 for an empty cell
     */
    getTileTransform(column, row, layer = 0) {
        this.#checkCell(column, row);
        return transformOf(this.layer(layer)._transforms[row * this.#columns + column]);
    }
    /**
     * Change the tile of a cell
     * @param {number} column
     * @param {number} row
     * @param {number} tile - Tile number, -1 to empty the cell
     * @param {number|string} layer - Index or name of the layer (default 0)
     * @param {object} transform - How the tile is drawn, flipped first then turned (default: as in the tileset). The
     *   collisions follow: a one-way side turns with the tile, a slope flips (flippedX swaps its heights, flippedY makes
     *   a floor a ceiling); a slope turned by 90 / 270 blocks as a full square (with a warning)
     * @param {boolean} transform.flippedX - Mirror the tile from left to right (default false)
     * @param {boolean} transform.flippedY - Mirror the tile from top to bottom (default false)
     * @param {number} transform.rotation - Turn the tile clockwise: 0, 90, 180 or 270 degrees (default 0), 90 and 270
     *   only with square tiles
     */
    setTile(column, row, tile, layer = 0, transform) {
        this.#checkCell(column, row);
        const found = this.layer(layer);
        const tileset = found.drawnTileset;
        const code = checkTurn(transformCode(transform, 'TileMap.setTile'), tileset, 'TileMap.setTile');
        const index = row * this.#columns + column;
        found._cells[index] = checkTile(tile, tileset);
        found._transforms[index] = tile === EMPTY ? 0 : code;
        this.#navigation.cellChanged(index);
    }
    /**
     * Put a tile in a rectangle of cells (the whole map by default)
     * @param {number} tile - Tile number, -1 to empty the cells
     * @param {object} options
     * @param {number|string} options.layer - Index or name of the layer (default 0)
     * @param {number} options.column - First column (default 0)
     * @param {number} options.row - First row (default 0)
     * @param {number} options.columns - Number of columns (default: up to the right edge)
     * @param {number} options.rows - Number of rows (default: up to the bottom edge)
     * @param {boolean} options.flippedX, options.flippedY - Mirror the tiles (default false), see setTile
     * @param {number} options.rotation - Turn the tiles clockwise: 0, 90, 180 or 270 (default 0), see setTile
     */
    fill(tile, { layer = 0, column = 0, row = 0, columns = this.#columns - column, rows = this.#rows - row, flippedX = false, flippedY = false, rotation = 0 } = {}) {
        const found = this.layer(layer);
        checkTile(tile, found.drawnTileset);
        const code = tile === EMPTY ? 0 : checkTurn(transformCode({ flippedX, flippedY, rotation }, 'TileMap.fill'), found.drawnTileset, 'TileMap.fill');
        if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1)
            throw new Error('TileMap.fill: columns and rows must be integers > 0');
        this.#checkCell(column, row);
        this.#checkCell(column + columns - 1, row + rows - 1);
        const cells = found._cells, transforms = found._transforms;
        for (let r = row; r < row + rows; r++) {
            cells.fill(tile, r * this.#columns + column, r * this.#columns + column + columns);
            transforms.fill(code, r * this.#columns + column, r * this.#columns + column + columns);
        }
        this.#navigation.invalidate();
    }
    /**
     * Change the size of the grid: the cells keep their place from the top left corner, the new cells are empty
     * @param {number} columns
     * @param {number} rows
     */
    resize(columns, rows) {
        TileMap.#checkSize(columns, rows);
        this.#layers.forEach((layer) => layer._resize(columns, rows));
        this.#columns = columns;
        this.#rows = rows;
        this.#navigation.invalidate();
    }
    /**
     * Elevation of a cell: the highest elevation of its tiles in the blocking layers (see Sprite tiles elevations),
     * 0 for a cell without tile
     * @param {number} column
     * @param {number} row
     * @param {number} plane - Only the layers blocking the entities of this plane (default: every layer)
     */
    elevationAt(column, row, plane) {
        this.#checkCell(column, row);
        if (plane !== undefined && !Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer');
        return this.#cellElevation(row * this.#columns + column, plane);
    }
    #cellElevation(index, plane) {
        let elevation = 0;
        this.#layers.forEach((layer) => {
            if (!layer.blocking) return;
            if (plane !== undefined && layer.plane !== null && layer.plane !== plane) return;
            const tile = layer._cells[index];
            if (tile >= 0) elevation = Math.max(elevation, layer.drawnTileset.tileElevation(tile));
        });
        return elevation;
    }
    // Sides the blocking tiles of a cell block from (null: every side), for an entity of a plane blocked at blockedAt
    // A blocking layer has slopes (internal use: Entity, see Sprite tiles slopes)
    get _hasSlopes() {
        return this.#layers.some((layer) => layer.blocking && layer.drawnTileset?._hasSlopes);
    }
    // Blocking tiles of a cell for an entity: [{oneWay, slope}] (slope: see Sprite tileSlope, null for a full square)
    #cellBlocks(index, blockedAt, plane) {
        const blocks = [];
        this.#layers.forEach((layer) => {
            if (!layer.blocking) return;
            if (plane !== undefined && layer.plane !== null && layer.plane !== plane) return;
            const tile = layer._cells[index];
            const tileset = layer.drawnTileset;
            if (tile < 0 || tileset.tileElevation(tile) < blockedAt) return;
            const code = layer._transforms[index];
            const oneWay = transformSide(tileset.tileOneWay(tile), code), slope = transformSlope(tileset._tileSlope(tile), code, tileset, tile);
            if (!blocks.some((b) => b.oneWay === oneWay && b.slope === slope)) blocks.push({ oneWay, slope });
        });
        return blocks;
    }
    // Cells blocking an entity of a plane (elevation >= blockedAt) overlapping a rectangle of the world, as rectangles
    // {left, right, top, bottom, oneWay, slope, cell} (internal use: Entity). A cell with a full square tile blocking
    // from every side gives one rectangle (oneWay and slope null); else a rectangle per blocking tile, with its side
    // (Sprite tiles oneWay) and its slope (Sprite tileSlope: {kind, left, right}, the solid part of the rectangle).
    _obstaclesIn(left, top, right, bottom, blockedAt, plane) {
        const cellWidth = this.cellWidth, cellHeight = this.cellHeight, obstacles = [];
        if (!this.#layers.some((layer) => layer.blocking)) return obstacles;
        const x = this.#position.x, y = this.#position.y;
        const first = Math.max(0, Math.floor((left - x) / cellWidth)), last = Math.min(this.#columns - 1, Math.ceil((right - x) / cellWidth) - 1);
        const firstRow = Math.max(0, Math.floor((top - y) / cellHeight)), lastRow = Math.min(this.#rows - 1, Math.ceil((bottom - y) / cellHeight) - 1);
        for (let row = firstRow; row <= lastRow; row++) {
            for (let column = first; column <= last; column++) {
                const cell = row * this.#columns + column;
                const blocks = this.#cellBlocks(cell, blockedAt, plane);
                if (!blocks.length) continue;
                const cellLeft = x + column * cellWidth, cellTop = y + row * cellHeight;
                const rect = { left: cellLeft, right: cellLeft + cellWidth, top: cellTop, bottom: cellTop + cellHeight, cell };
                if (blocks.some((b) => b.oneWay === null && b.slope === null)) obstacles.push({ ...rect, oneWay: null, slope: null });
                else blocks.forEach(({ oneWay, slope }) => obstacles.push({ ...rect, oneWay, slope }));
            }
        }
        return obstacles;
    }
    /**
     * First blocking cell met by a segment (internal use: rays, see raycast.js), visiting the cells along it in order
     * @param {number} x0, y0, dx, dy - The segment, from (x0, y0) to (x0 + dx, y0 + dy)
     * @param {number} blockedAt, plane - As for _obstaclesIn
     * @param {number} limit - Part of the segment to search (0..1)
     * @param {function} enter - enter(x0, y0, dx, dy, rect, oneWay): {t, nx, ny} or null
     * @returns {object|null} {t, nx, ny, cell: {column, row}}
     */
    _raycast(x0, y0, dx, dy, blockedAt, plane, limit, enter) {
        if (!this.#layers.some((layer) => layer.blocking)) return null;
        const w = this.cellWidth, h = this.cellHeight, mx = this.#position.x, my = this.#position.y;
        // Part of the segment over the map (slabs)
        let t0 = 0, t1 = limit;
        for (const [o, d, min, max] of [[x0, dx, mx, mx + this.#columns * w], [y0, dy, my, my + this.#rows * h]]) {
            if (d === 0) {
                if (o < min || o > max) return null;
                continue;
            }
            let a = (min - o) / d, b = (max - o) / d;
            if (a > b) [a, b] = [b, a];
            t0 = Math.max(t0, a);
            t1 = Math.min(t1, b);
        }
        if (t0 > t1) return null;
        // Walk the cells from the one at t0 (Amanatides & Woo)
        const clamp = (v, n) => Math.min(n - 1, Math.max(0, v));
        let column = clamp(Math.floor((x0 + dx * t0 - mx) / w), this.#columns);
        let row = clamp(Math.floor((y0 + dy * t0 - my) / h), this.#rows);
        const stepX = Math.sign(dx), stepY = Math.sign(dy);
        const nextX = (c) => stepX ? ((mx + (c + (stepX > 0 ? 1 : 0)) * w) - x0) / dx : Infinity;
        const nextY = (r) => stepY ? ((my + (r + (stepY > 0 ? 1 : 0)) * h) - y0) / dy : Infinity;
        let tx = nextX(column), ty = nextY(row);
        for (let guard = this.#columns + this.#rows + 2; guard > 0; guard--) {
            const index = row * this.#columns + column;
            const blocks = this.#cellBlocks(index, blockedAt, plane);
            if (blocks.length) {
                const left = mx + column * w, top = my + row * h;
                const rect = { left, right: left + w, top, bottom: top + h };
                const full = blocks.some((b) => b.oneWay === null && b.slope === null);
                let best = null;
                for (const { oneWay, slope } of full ? [{ oneWay: null, slope: null }] : blocks) {
                    const hit = enter(x0, y0, dx, dy, { ...rect, slope }, oneWay);
                    if (hit && hit.t <= limit && (!best || hit.t < best.t)) best = hit;
                }
                if (best) return { ...best, cell: { column, row } };
            }
            // Next cell: across the nearest grid line (both at a corner)
            const t = Math.min(tx, ty);
            if (t > t1) return null;
            if (tx <= ty) { column += stepX; tx = nextX(column); }
            if (ty <= t) { row += stepY; ty = nextY(row); }
            if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) return null;
        }
        return null;
    }
    /**
     * Cell under a point of the world
     * @returns {object|null} {column, row}, null outside the map
     */
    cellAt(x, y) {
        const column = Math.floor((x - this.#position.x) / this.cellWidth);
        const row = Math.floor((y - this.#position.y) / this.cellHeight);
        if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) return null;
        return { column, row };
    }
    /**
     * Rectangle of a cell in the world {x, y, width, height}
     */
    cellRect(column, row) {
        this.#checkCell(column, row);
        return { x: this.#position.x + column * this.cellWidth, y: this.#position.y + row * this.cellHeight, width: this.cellWidth, height: this.cellHeight };
    }
    /**
     * Shortest way between two points of the map, around the cells that block the entity (A* on the cells, see
     * blockedAt and plane; a one-way tile is only entered from its open sides). Give an entity as `from` to use its
     * blockedAt, plane and hitbox size, and start from the center of its hitbox. Then make it walk the way with
     * entity.followPath(path). Example: enemy.followPath(map.findPath(enemy, player), {speed: 2})
     * Without smooth, the way goes from cell center to cell center; with diagonal, it never cuts the corner of a
     * blocking cell. An entity bigger than a cell gets a way where its whole hitbox passes (corridors wide enough), its
     * center going from block center to block center (blocks of the cells its hitbox needs); when it does not fit
     * centered on `to` (against a wall), the way ends at the closest place where it fits.
     * @param {object|Entity} from - Starting point of the world {x, y}, or an entity (the center of its hitbox)
     * @param {object|Entity} to - Point of the world {x, y} to reach, or an entity (the center of its hitbox)
     * @param {object} options
     * @param {number} options.blockedAt - Cells of elevation >= blockedAt block the way, null: no cell blocks it
     *   (default: the blockedAt of the entity given as from, else 1)
     * @param {number} options.plane - Only the layers blocking the entities of this plane count (default: the plane of
     *   the entity given as from, else 0)
     * @param {boolean} options.diagonal - Also move diagonally (default true), false: only along the rows and columns
     * @param {boolean} options.smooth - Remove the points that can be skipped in a straight line, giving a natural way
     *   (default true)
     * @param {object} options.size - Hitbox size {width, height}: the way avoids the corridors too narrow for it, and a corner
     *   skipped by the smoothing does not catch the entity (default: the hitbox of the entity given as from, else null: a point)
     * @param {number} options.maxNodes - Most cells explored before giving up (null returned), to keep the time of a
     *   search bounded on a large map (default null: no limit)
     * @returns {object[]|null} The points of the world {x, y} to go through, the last one being `to` (the start point not
     *   included; the center of its place first when the next point cannot be reached in a straight line from it), or null when `from` or `to` is outside the map, no way leads there, or maxNodes is reached.
     * The cells blocking each blockedAt / plane are cached: the first search after a change of the layers (fill, layer
     * options, tilesets...) reads the whole map again; setTile only updates its cell. A target out of reach is found at once.
     */
    findPath(from, to, options) {
        return findPath(this, this.#navigation, from, to, options);
    }
    /**
     * Directions toward a target from every cell of the map, for many entities chasing the same target: one search
     * from the target instead of one findPath per entity. Make the entities walk it with entity.followField(field), or
     * read field.directionAt(x, y) / field.distanceAt(x, y). Example:
     * const field = map.flowField(player);
     * for(const enemy of scene.getGroup('enemies')) enemy.followField(field, {speed: (e) => e.speed});
     * The field follows an entity target by itself: it is computed again only when the target changes cell, or when the
     * blocking cells of the map change (as findPath, a one-way tile is only entered from its open sides, a diagonal
     * never cuts a corner). It suits the entities of the given blockedAt / plane: one field for each kind of entity
     * (walking, flying...), and the size of the biggest of them (entities bigger than a cell).
     * Cost: a search over the reachable cells of the map each time it is computed, 1 to 2 times a findPath crossing the
     * map (random walls: 200x200 cells 9 ms, 500x500 35 ms, 1000x1000 140 ms), or over the cells within maxDistance only;
     * reading it then costs a few microseconds per entity.
     * @param {object|Entity} target - Point of the world {x, y}, or an entity (the center of its hitbox), followed as it moves
     * @param {object} options
     * @param {number} options.blockedAt - Cells of elevation >= blockedAt block the way, null: no cell blocks it (default 1)
     * @param {number} options.plane - Only the layers blocking the entities of this plane count (default 0)
     * @param {boolean} options.diagonal - Also move diagonally (default true), false: only along the rows and columns
     * @param {object} options.size - Hitbox size {width, height} of the entities following the field: the ways avoid the
     *   corridors too narrow for it (default null: entities no bigger than a cell)
     * @param {number} options.maxDistance - Places farther from the target than this distance in pixels, along the way (not
     *   in a straight line), are left out: no direction, Infinity as distance; their entities wait until the target comes
     *   closer. A computation then costs the cells within this distance only, whatever the size of the map (default null:
     *   no limit)
     * @returns {FlowField}
     */
    flowField(target, options) {
        return new FlowField(this, this.#navigation, target, options);
    }
    // A layer changed in a way that changes the cells blocking the entities (internal use: TileLayer)
    _blockingChanged() {
        this.#navigation.invalidate();
    }

    // ---- Drawing (called by the camera)
    _processDraw(cam) {
        if (!(cam instanceof Camera)) throw new Error('Invalid camera object');
        const cellWidth = this.cellWidth, cellHeight = this.cellHeight;
        if (!(cellWidth > 0) || !(cellHeight > 0)) return;
        // Cells in view only
        const { x: scrollX, y: scrollY, width, height } = cam._drawView; // Part of the world seen (scroll, zoom, shake, parallax)
        const left = Math.max(0, Math.floor((scrollX - this.#position.x) / cellWidth));
        const top = Math.max(0, Math.floor((scrollY - this.#position.y) / cellHeight));
        const right = Math.min(this.#columns - 1, Math.floor((scrollX + width - this.#position.x) / cellWidth));
        const bottom = Math.min(this.#rows - 1, Math.floor((scrollY + height - this.#position.y) / cellHeight));
        if (left > right || top > bottom) return;
        if (FrameStats.enabled) FrameStats.countDrawn('tilemaps');
        const ctx = cam.cameraCtx;
        ctx.save();
        ctx.imageSmoothingEnabled = cam.smoothing && this.#smoothing;
        // Cell edges rounded to whole pixels: no gap between two tiles
        const xs = [], ys = [];
        for (let column = left; column <= right + 1; column++) xs.push(Math.round(this.#position.x + column * cellWidth));
        for (let row = top; row <= bottom + 1; row++) ys.push(Math.round(this.#position.y + row * cellHeight));
        this.#layers.forEach((layer) => {
            if (!layer.visible || layer.opacity === 0) return;
            const tileset = layer.drawnTileset;
            if (!tileset.imageLoaded) return;
            const { width: tileWidth, height: tileHeight, margin, spacing } = tileset.tiles;
            const tileColumns = tileset.tileColumns, count = tileset.tileCount, image = tileset.image;
            const cells = layer._cells, transforms = layer._transforms;
            const alpha = layer.opacity < 1;
            if (alpha) { ctx.save(); ctx.globalAlpha *= layer.opacity; }
            for (let row = top; row <= bottom; row++) {
                const y = ys[row - top], h = ys[row - top + 1] - y;
                for (let column = left; column <= right; column++) {
                    const tile = cells[row * this.#columns + column];
                    if (tile < 0 || tile >= count) continue;
                    const x = xs[column - left], w = xs[column - left + 1] - x;
                    const sx = margin + (tile % tileColumns) * (tileWidth + spacing), sy = margin + Math.floor(tile / tileColumns) * (tileHeight + spacing);
                    const code = transforms[row * this.#columns + column];
                    if (code === 0) {
                        ctx.drawImage(image, sx, sy, tileWidth, tileHeight, x, y, w, h);
                        continue;
                    }
                    // Flipped / turned: drawn around the center of the cell (turned by a quarter, its sides swap)
                    const turns = code >> 2;
                    ctx.save();
                    ctx.translate(x + w / 2, y + h / 2);
                    if (turns) ctx.rotate(turns * Math.PI / 2);
                    ctx.scale(code & FLIP_X ? -1 : 1, code & FLIP_Y ? -1 : 1);
                    const dw = turns % 2 ? h : w, dh = turns % 2 ? w : h;
                    ctx.drawImage(image, sx, sy, tileWidth, tileHeight, -dw / 2, -dh / 2, dw, dh);
                    ctx.restore();
                }
            }
            if (alpha) ctx.restore();
        });
        ctx.restore();
    }

    // Setters
    /** Tileset of the map (its tile size is the size of a cell): the layers with their own tileset must keep the same tile size */
    set tileset(tileset) {
        checkTileset(tileset, 'tileset');
        const { width, height } = tileset.tiles;
        if (this.#layers.some((layer) => layer.tileset && (layer.tileset.tiles.width !== width || layer.tileset.tiles.height !== height)))
            throw new Error('Invalid tileset, its tiles must have the size of the tiles of the layer tilesets');
        this.#tileset = tileset;
        this.#navigation.invalidate();
    }
    set position(position) {
        if (!(position instanceof Object) || typeof position.x !== 'number' || typeof position.y !== 'number')
            throw new Error('Invalid position, must be {x, y}');
        this.#position = position;
    }
    set scale(scale) {
        if (typeof scale !== 'number' || !(scale > 0)) throw new Error('Invalid scale, must be a number > 0');
        this.#scale = scale;
    }
    set name(name) {
        this.#name = checkName(name);
    }
    /**
     * Smooth the tiles drawn scaled (only when the camera smoothing is on too). Default false: a smoothed tile edge
     * blends with the next tile of the tileset, leaving thin lines between the tiles of the map.
     */
    set smoothing(smoothing) {
        if (typeof smoothing !== 'boolean') throw new Error('Invalid smoothing, must be a boolean');
        this.#smoothing = smoothing;
    }

    /**
     * Part of the scrolling of the camera the map follows, {x, y} (set a number or {x, y}): 1 (default) moves with
     * the world, between 0 and 1 a far decor (a background of tiles), above 1 a foreground passing in front faster.
     * The position stays in world coordinates: the map is drawn moved by (1 - parallax) times the scrolling. Other
     * than 1 the map is a decor: it blocks no entity.
     */
    set parallax(parallax) {
        this.#parallax = checkParallax(parallax);
    }
    get parallax() { return { ...this.#parallax }; }

    // Getters
    get tileset() { return this.#tileset; }
    get position() { return this.#position; }
    get scale() { return this.#scale; }
    get name() { return this.#name; }
    get smoothing() { return this.#smoothing; }
    /** Number of columns of the grid (see resize()) */
    get columns() { return this.#columns; }
    /** Number of rows of the grid (see resize()) */
    get rows() { return this.#rows; }
    /** The layers, from the bottom one (a copy of the list: see addLayer / removeLayer / moveLayer) */
    get layers() { return [...this.#layers]; }
    /** Size of a cell in the world: the tile size of the tileset multiplied by the scale */
    get cellWidth() { return this.#tileset.tiles.width * this.#scale; }
    get cellHeight() { return this.#tileset.tiles.height * this.#scale; }
    /** Size of the whole map in the world */
    get width() { return this.#columns * this.cellWidth; }
    get height() { return this.#rows * this.cellHeight; }
}

defineObjectMeta(TileMap);

export { TileMap, TileLayer };
