/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {Animation} from "./animation.js";
import { applyOptions, checkOptions, deprecate, checkName, checkOneWay } from "./options.js";
class Sprite {
    #image;
    #imageLoaded = false;
    #animate;
    #animations;
    #width;
    #height;
    #ctx;
    #name = null;
    #src = null; // Path given to Sprite.load() (image.src returns an absolute URL), null for Sprite.create()
    #tilesVersion = 0; // Increased on each change of tiles (internal use: TileMap pathfinding cache)
    #tiles = null; // Tileset grid {width, height, margin, spacing, elevations, oneWay, slopes}, null when the sprite is not cut into tiles
    #slopes = {}; // Slopes of the tiles {tile: {kind: 'floor' | 'ceiling', left, right}} (see tiles slopes)
    // Use Sprite.create() or Sprite.load()
    constructor(imageSrc,animate,width,height) {
        if(!imageSrc) {
            this.image = document.createElement('canvas');
            this.#ctx = this.image.getContext('2d');
            this.image.width = width;
            this.image.height = height;
            this.imageLoaded = true;
            this.width = width;
            this.height = height;
        }else {
            this.image = new Image();
        }
        this.image.src = imageSrc;
        this.animate = animate;
        this.animations = new Animation({image:this.image,row:1,column:1,frameRate:1});
    }
    /**
     * Load a sprite from an image (asynchronous)
     * @param {object} options
     * @param {string} options.src - Path of the image
     * @param {boolean} options.animate - The image is a sprite sheet (default false, true if animations is given)
     * @param {object} options.animations - Sprite sheet layout and animations, applied once the image is loaded:
     *   {column, row, frameRate, list:[{name, start, end, frameRate, frameWidth, frameHeight, hitBox:{startWidth,endWidth,startHeight,endHeight}}]}
     *   (column / row / frameRate default 1, list default [], in list only name / start / end are required)
     * @param {object} options.tiles - Cut the image into tiles (tileset) {width, height, margin, spacing}, see tiles
     *   (default null: not a tileset, cannot be animated)
     * @param {string} options.name - Name of the sprite (default null)
     * @returns {Promise<Sprite>} Resolved once the image is loaded
     */
    static async load(options, legacyAnimate) {
        if(typeof options === 'string') {
            deprecate('Sprite.load(src, animate), use Sprite.load({src, animate})');
            options = {src: options, animate: legacyAnimate};
        }
        options = checkOptions(options, 'Sprite');
        const {src} = options;
        if(typeof src !== 'string' || src === '')
            throw new Error('Sprite.load: src must be a non empty string');
        const animations = Sprite.#checkAnimations(options.animations, 'load');
        const animate = Sprite.#checkAnimate(options.animate, animations, 'load');
        const sprite = new Sprite(src,animate);
        sprite.#src = src;
        applyOptions(sprite, options, ['name', 'tiles'], 'Sprite', ['src', 'animate', 'animations']);
        return new Promise((resolve, reject) => {
            sprite.image.onload = () => {
                sprite.#imageLoaded = true;
                sprite.initSpriteSheet(); // Size of the whole image, sprite sheet or not (like Sprite.create)
                if(sprite.animate)
                    sprite.animations.initSpritSheet();
                if(animations) {
                    try { sprite.#applyAnimations(animations); }
                    catch(error) { reject(error); return; }
                }
                resolve(sprite);
            }
            sprite.image.onerror = () => {
                reject(new Error(`Failed to load image ${src}`));
            }
        }
    )}
    /**
     * Create an empty sprite (a canvas to draw on, see sprite.ctx)
     * @param {object} options
     * @param {object} options.dimensions - Dimensions of the sprite {width,height}
     * @param {boolean} options.animate - The sprite is a sprite sheet (default false, true if animations is given)
     * @param {object} options.animations - Sprite sheet layout and animations, see Sprite.load
     * @param {object} options.tiles - Cut the sprite into tiles (tileset), see tiles (default null)
     * @param {string} options.name - Name of the sprite (default null)
     * @returns {Sprite}
     */
    static create(options, legacyHeight, legacyAnimate) {
        if(typeof options === 'number') {
            deprecate('Sprite.create(width, height, animate), use Sprite.create({dimensions:{width,height}, animate})');
            options = {dimensions: {width: options, height: legacyHeight}, animate: legacyAnimate};
        }
        options = checkOptions(options, 'Sprite');
        const {dimensions} = options;
        if(!(dimensions instanceof Object) || typeof dimensions.width !== 'number' || typeof dimensions.height !== 'number')
            throw new Error('Sprite.create: dimensions must be {width, height}');
        const animations = Sprite.#checkAnimations(options.animations, 'create');
        const animate = Sprite.#checkAnimate(options.animate, animations, 'create');
        const sprite = new Sprite(null,animate,dimensions.width,dimensions.height);
        if(animations) sprite.#applyAnimations(animations);
        return applyOptions(sprite, options, ['name', 'tiles'], 'Sprite', ['dimensions', 'animate', 'animations']);
    }

    // animate defaults to true when animations are given, an explicit false with animations is an error
    static #checkAnimate(animate, animations, method) {
        if(animate === undefined) return !!animations;
        if(typeof animate !== 'boolean')
            throw new Error(`Sprite.${method}: animate must be a boolean`);
        if(animate === false && animations)
            throw new Error(`Sprite.${method}: animations given with animate false`);
        return animate;
    }
    // Validate the animations option before any image loading, returns it with its defaults
    static #checkAnimations(animations, method) {
        if(animations === undefined || animations === null) return null;
        const error = (message) => new Error(`Sprite.${method}: animations${message}`);
        if(typeof animations !== 'object' || Array.isArray(animations))
            throw error(' must be an object {column, row, frameRate, list}');
        const {column = 1, row = 1, frameRate = 1, list = []} = animations;
        const isPositiveInt = (value) => Number.isInteger(value) && value > 0;
        if(!isPositiveInt(column) || !isPositiveInt(row))
            throw error('.column and animations.row must be integers > 0');
        if(typeof frameRate !== 'number' || !(frameRate > 0))
            throw error('.frameRate must be a number > 0');
        if(!Array.isArray(list))
            throw error('.list must be an array');
        const names = new Set();
        list.forEach((anim, i) => {
            if(typeof anim !== 'object' || anim === null)
                throw error(`.list[${i}] must be an object`);
            if(typeof anim.name !== 'string' || anim.name === '')
                throw error(`.list[${i}].name must be a non empty string`);
            if(names.has(anim.name))
                throw error(`.list: duplicate animation name "${anim.name}"`);
            names.add(anim.name);
            if(!Number.isInteger(anim.start) || !Number.isInteger(anim.end) || anim.start < 0 || anim.end < anim.start || anim.end >= column * row)
                throw error(`.list[${i}] ("${anim.name}"): start / end must be integers, 0 <= start <= end < column * row`);
            if(anim.hitBox !== undefined) {
                const keys = ['startWidth', 'endWidth', 'startHeight', 'endHeight'];
                if(typeof anim.hitBox !== 'object' || anim.hitBox === null || !keys.every((key) => typeof anim.hitBox[key] === 'number'))
                    throw error(`.list[${i}] ("${anim.name}"): hitBox must be {startWidth, endWidth, startHeight, endHeight}`);
            }
        });
        return {column, row, frameRate, list};
    }
    // Apply a checked animations option (the image size must be known)
    #applyAnimations({column, row, frameRate, list}) {
        const animations = this.animations;
        animations.column = column; // Setters recompute the frame size
        animations.row = row;
        animations.frameRate = frameRate;
        list.forEach((anim) => {
            animations.createAnimationFrames(anim.start, anim.end, anim.name, anim.frameRate, anim.frameWidth, anim.frameHeight); // Sheet frameRate used by default
            if(anim.hitBox) {
                const {startWidth, endWidth, startHeight, endHeight} = anim.hitBox;
                animations.setAnimationFrameHitBox(anim.name, startWidth, endWidth, startHeight, endHeight);
            }
        });
    }

    /**
     * Export the sprite: the options of Sprite.load (loaded image) or Sprite.create (the drawing of a created sprite is not exported)
     * @returns {object}
     */
    toJSON() {
        const json = {name: this.name};
        if(this.#src !== null) {
            json.src = this.#src;
        } else {
            json.dimensions = {width: this.width, height: this.height};
        }
        json.animate = this.animate;
        if(this.animate) json.animations = this.animations.toJSON();
        if(this.#tiles) json.tiles = this.tiles;
        return json;
    }

    // Number of tiles fitting in a size of the image (0 before the image is loaded)
    #tileFit(size, tile) {
        const {margin, spacing} = this.#tiles;
        if(typeof size !== 'number') return 0;
        return Math.max(0, Math.floor((size - 2 * margin + spacing) / (tile + spacing)));
    }
    /**
     * Part of the image of a tile, tiles being numbered from 0, left to right then top to bottom
     * @param {number} index - Number of the tile
     * @returns {object} {x, y, width, height} in image pixels
     */
    tileRect(index) {
        if(!this.#tiles) throw new Error('Sprite.tileRect: the sprite is not cut into tiles (see tiles)');
        if(!Number.isInteger(index) || index < 0 || index >= this.tileCount)
            throw new Error(`Sprite.tileRect: invalid tile ${index}, must be an integer from 0 to ${this.tileCount - 1}`);
        const {width, height, margin, spacing} = this.#tiles;
        const columns = this.tileColumns;
        return {
            x: margin + (index % columns) * (width + spacing),
            y: margin + Math.floor(index / columns) * (height + spacing),
            width, height
        };
    }

    initSpriteSheet(){
        this.width = this.image.width;
        this.height = this.image.height;
    }

    // Setters
    set image(image) {
        this.#image = image;
    }
    set imageLoaded(loaded) {
        this.#imageLoaded = loaded;
    }
    set animate(animate) {
        if(animate && this.#tiles) throw new Error('A sprite cut into tiles cannot be animated');
        this.#animate = animate;
    }
    /**
     * Cut the image into tiles of the same size (tileset): {width, height, margin, spacing} in image pixels,
     * margin being the space around the grid and spacing the space between two tiles (both default 0),
     * elevations the height of the tiles {tile number: elevation} (default {}: every tile at 0, see Entity blockedAt),
     * oneWay the tiles that block from one side only {tile number: "top" | "bottom" | "left" | "right"} (default {}: every
     * tile blocks from every side; "top": a platform the entities jump through from below and land on, see Entity dropThrough),
     * slopes the tiles whose solid part is under a slanted line {tile number: [leftHeight, rightHeight]} (heights of the
     * ground at the left and right sides of the tile, from 0 to 1 of its height: [0, 1] a 45 degree slope going up to the
     * right, [0, 0.5] and [0.5, 1] a gentle slope on two tiles) or {tile number: {ceiling: [leftHeight, rightHeight]}}
     * (a slanted ceiling: the solid part is above the line, the heights are taken from the top) (default {}: every tile is
     * a full square). A slope still blocks only with its elevation; an entity with a gravity walks on it.
     * null: the sprite is not a tileset. An animated sprite cannot be cut into tiles.
     */
    set tiles(tiles) {
        if(tiles === null) { this.#tiles = null; this.#slopes = {}; this.#tilesVersion++; return; }
        if(this.#animate) throw new Error('Invalid tiles, an animated sprite cannot be cut into tiles');
        if(typeof tiles !== 'object' || Array.isArray(tiles))
            throw new Error('Invalid tiles, must be {width, height, margin, spacing} or null');
        const {width, height, margin = 0, spacing = 0} = tiles;
        if(!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
            throw new Error('Invalid tiles, width and height must be integers > 0');
        if(!Number.isInteger(margin) || !Number.isInteger(spacing) || margin < 0 || spacing < 0)
            throw new Error('Invalid tiles, margin and spacing must be integers >= 0');
        const elevations = tiles.elevations ?? {};
        if(typeof elevations !== 'object' || Array.isArray(elevations))
            throw new Error('Invalid tiles, elevations must be an object {tile number: elevation}');
        Object.entries(elevations).forEach(([tile, elevation]) => {
            if(!/^(0|[1-9][0-9]*)$/.test(tile))
                throw new Error(`Invalid tiles, elevations: "${tile}" is not a tile number`);
            if(typeof elevation !== 'number' || !Number.isFinite(elevation))
                throw new Error(`Invalid tiles, elevations: the elevation of the tile ${tile} must be a finite number`);
        });
        const oneWay = tiles.oneWay ?? {};
        if(typeof oneWay !== 'object' || Array.isArray(oneWay))
            throw new Error('Invalid tiles, oneWay must be an object {tile number: "top" | "bottom" | "left" | "right"}');
        Object.entries(oneWay).forEach(([tile, side]) => {
            if(!/^(0|[1-9][0-9]*)$/.test(tile))
                throw new Error(`Invalid tiles, oneWay: "${tile}" is not a tile number`);
            checkOneWay(side, `tiles, oneWay of the tile ${tile}`);
        });
        const slopes = tiles.slopes ?? {};
        if(typeof slopes !== 'object' || slopes === null || Array.isArray(slopes))
            throw new Error('Invalid tiles, slopes must be an object {tile number: [leftHeight, rightHeight] or {ceiling: [leftHeight, rightHeight]}}');
        const parsed = {};
        Object.entries(slopes).forEach(([tile, slope]) => {
            if(!/^(0|[1-9][0-9]*)$/.test(tile))
                throw new Error(`Invalid tiles, slopes: "${tile}" is not a tile number`);
            parsed[tile] = Sprite.#parseSlope(slope, `Invalid tiles, slopes of the tile ${tile}`);
        });
        this.#tiles = {width, height, margin, spacing, elevations: {...elevations}, oneWay: {...oneWay}, slopes: Sprite.#copySlopes(slopes)};
        this.#slopes = parsed;
        this.#tilesVersion++;
    }
    get _tilesVersion() { return this.#tilesVersion; }
    /**
     * Elevation of a tile (see tiles elevations): 0 when it is not listed
     * @param {number} tile - Number of the tile
     */
    tileElevation(tile) {
        return this.#tiles?.elevations[tile] ?? 0;
    }
    /**
     * Side a tile blocks from (see tiles oneWay): "top", "bottom", "left", "right", or null when it blocks from every side
     * @param {number} tile - Number of the tile
     */
    tileOneWay(tile) {
        return this.#tiles?.oneWay[tile] ?? null;
    }
    /**
     * Slope of a tile (see tiles slopes): {kind: "floor" | "ceiling", left, right} (heights from 0 to 1), or null when the
     * tile is a full square
     * @param {number} tile - Number of the tile
     */
    tileSlope(tile) {
        const slope = this.#slopes[tile];
        return slope ? {...slope} : null;
    }
    // Internal (TileMap): the parsed slope, not copied
    _tileSlope(tile) {
        return this.#slopes[tile] ?? null;
    }
    // Internal (Entity): some tiles are slopes
    get _hasSlopes() {
        return this.#tiles !== null && Object.keys(this.#tiles.slopes).length > 0;
    }
    // A slope of tiles.slopes: [left, right] (floor) or {ceiling: [left, right]} -> {kind, left, right}
    static #parseSlope(slope, where) {
        let kind = 'floor', heights = slope;
        if(slope !== null && typeof slope === 'object' && !Array.isArray(slope)) {
            const keys = Object.keys(slope);
            if(keys.length !== 1 || keys[0] !== 'ceiling') throw new Error(`${where}: must be [leftHeight, rightHeight] or {ceiling: [leftHeight, rightHeight]}`);
            kind = 'ceiling';
            heights = slope.ceiling;
        }
        if(!Array.isArray(heights) || heights.length !== 2 || !heights.every((h) => typeof h === 'number' && h >= 0 && h <= 1))
            throw new Error(`${where}: the heights must be [leftHeight, rightHeight], numbers from 0 to 1`);
        if(heights[0] === 0 && heights[1] === 0) throw new Error(`${where}: at least one height must be above 0`);
        return {kind, left: heights[0], right: heights[1]};
    }
    static #copySlopes(slopes) {
        return Object.fromEntries(Object.entries(slopes).map(([tile, slope]) =>
            [tile, Array.isArray(slope) ? [...slope] : {ceiling: [...slope.ceiling]}]));
    }
    set animations(animations) {
        this.#animations = animations;
    }
    set width(width) {
        this.#width = width;
    }
    set height(height) {
        this.#height = height;
    }
    set name(name) {
        this.#name = checkName(name);
    }

    // Getters
    get image() {
        return this.#image;
    }
    get imageLoaded() {
        return this.#imageLoaded;
    }
    get animate() {
        return this.#animate;
    }
    /** Tileset grid {width, height, margin, spacing, elevations, oneWay, slopes}, null when the sprite is not cut into tiles */
    get tiles() {
        return this.#tiles ? {...this.#tiles, elevations: {...this.#tiles.elevations}, oneWay: {...this.#tiles.oneWay}, slopes: Sprite.#copySlopes(this.#tiles.slopes)} : null;
    }
    /** Number of tile columns of the image (0 when not a tileset or not loaded yet) */
    get tileColumns() {
        return this.#tiles ? this.#tileFit(this.#width, this.#tiles.width) : 0;
    }
    /** Number of tile rows of the image (0 when not a tileset or not loaded yet) */
    get tileRows() {
        return this.#tiles ? this.#tileFit(this.#height, this.#tiles.height) : 0;
    }
    /** Number of tiles of the image */
    get tileCount() {
        return this.tileColumns * this.tileRows;
    }
    get animations() {
        return this.#animations;
    }
    get width() {
        return this.#width;
    }
    get height() {
        return this.#height;
    }
    get ctx() {
        return this.#ctx;
    }
    get dimensions() {
        return {width: this.#width, height: this.#height};
    }
    get name() {
        return this.#name;
    }
    /** Path given to Sprite.load(), null for a sprite made with Sprite.create() */
    get src() {
        return this.#src;
    }
}

export  {Sprite};