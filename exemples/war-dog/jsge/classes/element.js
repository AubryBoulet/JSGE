/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName, exportAssigns, compact, copyState, cloneState, checkGroup, defineObjectMeta, checkOneWay, checkOpacity, checkSpace, checkParallax, parallaxJSON } from "./options.js";
import { normalizeAngle, checkOrigin, drawSprite } from "./rotation.js";
import { checkShape, hitBoxOf, shapeOf, shapeBounds, publicShape, contactOf } from "./shapes.js";
import { FrameStats } from "./frameStats.js";

class GameElement {
    #sprite;
    #position;
    #scale;
    #flippedX = false;
    #flippedY = false;
    #angle = 0;
    #origin = null;
    #name = null;
    #onCollision;
    #tile = null; // Number of the tile of the sprite drawn, null for the whole sprite
    #elevation = 1;
    #plane = null; // Plane of the entities the element blocks, null: every plane
    #oneWay = null; // Side the element blocks from ("top": a platform crossed from below), null: every side
    #visible = true; // false: not drawn, still blocks and collides (invisible wall, trigger zone)
    #opacity = 1;
    #space = 'world'; // 'screen': position in pixels of the camera, not moved by its scrolling (see space)
    #parallax = {x: 1, y: 1}; // Part of the scrolling the element follows (see parallax), other than 1: decor
    #repeat = null; // Axes the sprite is repeated along to fill the view: "x", "y", "both" or null (see repeat)
    #scenes = new Set(); // Scenes in which this element has been placed
    #onUpdate = null;
    #group = null; // Kind of object ("spike", "coin"...): the entities list the groups they collide with
    #destroyed = false; // destroy() removed it from its scenes: not drawn until it is added again
    #shape = 'box'; // Collision shape for the overlaps (see shape), the blocking uses the hitBox
    static jsonType = 'GameElement'; // Type written in the exported scenes

    // Use GameElement.create()
    constructor({sprite,position={x:0,y:0},scale=1,onCollision=null}){
        this.sprite = sprite;
        this.position = position;
        this.scale = scale;
        this.onCollision = onCollision;
    }
    /**
     * Create a static element of the game (ground, wall, decor...)
     * @param {object} options
     * @param {Sprite} options.sprite - The sprite of the element (cannot be animated)
     * @param {number} options.tile - Number of the tile drawn when the sprite is cut into tiles (see Sprite tiles),
     *   null for the whole sprite (default null)
     * @param {number} options.elevation - Height of the element: it blocks the entities whose blockedAt is <= elevation
     *   (default 1, 0 for a decor nothing bumps into)
     * @param {number} options.plane - The element blocks only the entities of this plane (see Entity plane),
     *   null: every plane (default null)
     * @param {string} options.oneWay - The element blocks only the entities coming from this side: "top" (a platform
     *   crossed from below and stood on), "bottom", "left" or "right" (default null: every side, see oneWay)
     * @param {boolean} options.visible - Draw the element (default true). Hidden, it still blocks and collides
     * @param {number} options.opacity - Opacity from 0 to 1 (default 1)
     * @param {string} options.space - "world" (default) or "screen": the position is in pixels of the camera and the
     *   element does not move with the scrolling (HUD); it blocks nothing and collides with nothing (see space)
     * @param {number|object} options.parallax - Part of the scrolling of the camera the element follows: a number or
     *   {x, y} (default 1: moves with the world; 0: stays in place, 0.5: far decor, 1.5: foreground). Other than 1, the
     *   element is a decor: it blocks nothing and collides with nothing (see parallax)
     * @param {string} options.repeat - Repeat the sprite along "x", "y" or "both" axes to fill the view (default null:
     *   drawn once). A repeated element is a decor, drawn without its rotation (see repeat)
     * @param {object} options.position - Position in the world {x,y} (default {x:0,y:0})
     * @param {number} options.scale - Scale of the sprite (default 1)
     * @param {boolean} options.flippedX - Draw the sprite flipped horizontally (default false)
     * @param {boolean} options.flippedY - Draw the sprite flipped vertically (default false)
     * @param {number} options.angle - Rotation in degrees, clockwise (default 0, see rotate())
     * @param {object} options.origin - Rotation origin {x,y} in frame pixels (default null: center of the frame)
     * @param {Function} options.onCollision - Called when an entity with physic collides with the element: onCollision(entity, element, contact) (default null)
     * @param {string} options.shape - Collision shape for the overlaps: "box" (default, the hitbox turning with the angle),
     *   "fixedBox" (the hitBox: only its center follows the rotation) or "circle" (inscribed in the hitbox), see shape
     * @param {string} options.group - Kind of object, e.g. "spike": entities whose collidesWith lists it collide with it (default null)
     * @param {Function} options.onUpdate - Behaviour of the element, called on each frame of the scene: onUpdate(element) (default null, see onUpdate)
     * @param {string} options.name - Name of the element (default null)
     * @param {Array} assigns - Array of objects holding your own properties / methods (optional)
     * @returns {GameElement}
     */
    static create(options, assigns, { overwrite = false } = {}) {
        options = checkOptions(options, 'GameElement');
        if (assigns && !Array.isArray(assigns)) {
            throw new Error('Error creating element, assigns must be an Array of objects');
        }
        const element = new GameElement(options);
        applyOptions(element, options, ['tile', 'elevation', 'plane', 'oneWay', 'visible', 'opacity', 'space', 'parallax', 'repeat', 'flippedX', 'flippedY', 'origin', 'onUpdate', 'group', 'shape', 'script', 'name'], 'GameElement',
            ['sprite', 'position', 'scale', 'onCollision', 'angle']);
        if (options.angle !== undefined) element.rotate(options.angle, { relative: false });

        if (assigns) {
            element.assign(assigns, {overwrite});
        }
        return element;
    }
    /**
     * Copy of the element, added to no scene (scene.add(copy)). It gets the options of the element (sprite shared,
     * tile, elevation, position...), its callbacks (onCollision, onUpdate), its name and a deep copy of its state (the
     * properties added with assign(): plain objects and arrays are copied, functions, entities, sprites... are kept).
     * @param {object} options - Options of GameElement.create() replacing the copied ones, e.g. {position: {x, y}}
     * @param {Array} assigns - Objects whose properties replace the copied state (no warning)
     * @returns {GameElement}
     */
    clone(options, assigns){
        options = checkOptions(options, 'GameElement');
        const base = {
            sprite: this.sprite, name: this.name, tile: this.tile, elevation: this.elevation, plane: this.plane, oneWay: this.oneWay,
            visible: this.visible, opacity: this.opacity, space: this.space, parallax: this.parallax, repeat: this.repeat, position: {x: this.position.x, y: this.position.y}, scale: this.scale,
            flippedX: this.flippedX, flippedY: this.flippedY, angle: this.angle, origin: copyState(this.origin),
            onCollision: this.onCollision, onUpdate: this.onUpdate, group: this.group, shape: this.shape, script: this.script,
        };
        return cloneState(this, GameElement.create({...base, ...options}), assigns);
    }
    /**
     * Export the element: the options of GameElement.create(), with the sprite given by its name.
     * The properties added with assign() are exported in `assigns` (JSON values only).
     * Callbacks (onCollision...) are not exported here, they are handled by Project.
     * @returns {object}
     */
    toJSON(){
        return compact({
            name: this.name,
            sprite: this.sprite?.name ?? null,
            tile: this.tile,
            elevation: this.elevation,
            plane: this.plane,
            oneWay: this.oneWay,
            visible: this.visible,
            opacity: this.opacity,
            space: this.#space,
            parallax: parallaxJSON(this.#parallax),
            repeat: this.#repeat,
            position: {x: this.position.x, y: this.position.y},
            scale: this.scale,
            flippedX: this.flippedX,
            flippedY: this.flippedY,
            angle: this.angle,
            origin: this.origin,
            group: this.group,
            shape: this.#shape,
            assigns: exportAssigns(this, 'GameElement'),
        });
    }
    // Called by Scene.add / Scene.remove to keep track of the scenes containing this element
    _addScene(scene){
        this.#destroyed = false;
        this.#scenes.add(scene);
    }
    _removeScene(scene){
        this.#scenes.delete(scene);
    }
    /**
     * Remove the element from every scene it was placed in
     */
    destroy(){
        if(this.#scenes.size) this.#destroyed = true; // Not drawn in this frame (destroyed in its onUpdate)
        // Iterate over a copy: scene.remove() modifies #scenes
        [...this.#scenes].forEach((scene)=>scene.remove(this));
        this.#scenes.clear();
    }
    assign(assigns, { overwrite = false } = {}) {
        assigns.forEach((assign) => {
            if (typeof assign !== 'object' || assign === null) {
                throw new Error(`Error creating entity, ${assign} is not an object!`);
            }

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

    _processDraw(cam){
        if(!(cam instanceof Camera)) throw new Error('Invalid camera object');
        // The sprite was made animated after it was given to the element
        if(this.sprite.animate){
            throw new Error('GameElement cannot be animated: use an Entity for an animated sprite');
        }
        if(this.#destroyed) return; // Destroyed during this frame: the camera still holds it
        if(this.#onUpdate && !cam._frozen){
            FrameStats.script(this.#onUpdate, this);
            if(this.#destroyed) return;
            if(typeof this.group === 'string') cam._objectMoved(this); // Moved by its behaviour: its place in the spatial grids
            cam._obstacleMoved(this);
        }
        if(!this.#visible || this.#opacity <= 0) return;
        const dimension = this._frame;
        const position = {
            x: this.position.x,
            y: this.position.y,
            width: dimension.width * this.scale,
            height: dimension.height * this.scale
        }
        this.#drawElement(cam,dimension,position);
    }
    #drawElement(camera,dimension,position) {
        if(!this.#repeat) return drawSprite(camera, this, dimension, position);
        // Repeated: copies side by side from the copy before the view to the one after it, without rotation
        const {width, height} = position;
        if(!(width > 0) || !(height > 0)) return;
        const view = camera._drawView;
        const axis = (start, size, from, length) => {
            const first = start + Math.floor((from - start) / size) * size;
            return {first, count: Math.ceil((from + length - first) / size)};
        };
        const xs = this.#repeat !== 'y' ? axis(position.x, width, view.x, view.width) : {first: position.x, count: 1};
        const ys = this.#repeat !== 'x' ? axis(position.y, height, view.y, view.height) : {first: position.y, count: 1};
        for(let j = 0; j < ys.count; j++){
            for(let i = 0; i < xs.count; i++)
                drawSprite(camera, this, dimension, {x: xs.first + i * width, y: ys.first + j * height, width, height}, false);
        }
    }

    /**
     * Rotate the sprite around its origin (see origin), clockwise in degrees.
     * The hitbox keeps its size and orientation: it only follows its center, rotated around the origin.
     * @param {number} angle - Angle in degrees
     * @param {object} options
     * @param {boolean} options.relative - Add the angle to the current one (default true), false to set it
     */
    rotate(angle, { relative = true } = {}) {
        if (typeof relative !== 'boolean') throw new Error('Invalid relative, must be a boolean');
        this.#angle = normalizeAngle(relative ? this.#angle + normalizeAngle(angle) : angle);
    }

    // Setters
    set sprite(sprite) {
        // A GameElement is a fixed decor: an animated sprite belongs to an Entity
        if(sprite?.animate) throw new Error('Invalid sprite, a GameElement cannot be animated: use an Entity for an animated sprite');
        if(this.#tile !== null && !sprite?.tiles)
            throw new Error('Invalid sprite, the element draws a tile: the sprite must be cut into tiles (or set tile to null first)');
        this.#sprite = sprite;
    }
    /**
     * Number of the tile of the sprite drawn (tiles numbered from 0, left to right then top to bottom, see Sprite tiles),
     * null to draw the whole sprite. The element and its hitbox have the size of the tile.
     */
    set tile(tile) {
        if(tile === null) { this.#tile = null; return; }
        if(!Number.isInteger(tile) || tile < 0)
            throw new Error('Invalid tile, must be an integer >= 0 or null');
        if(!this.#sprite?.tiles)
            throw new Error('Invalid tile, the sprite of the element is not cut into tiles (see Sprite tiles)');
        if(this.#sprite.imageLoaded && tile >= this.#sprite.tileCount)
            throw new Error(`Invalid tile ${tile}, the sprite has ${this.#sprite.tileCount} tiles`);
        this.#tile = tile;
    }
    /**
     * Height of the element: it blocks the entities with physic whose blockedAt is lower or equal (see Entity blockedAt).
     * Example: a crate of elevation 1 blocks a player (blockedAt 1) but lets the arrows (blockedAt 2) fly over it.
     * 0: a decor nothing bumps into.
     */
    set elevation(elevation) {
        if(typeof elevation !== 'number' || !Number.isFinite(elevation)) throw new Error('Invalid elevation, must be a finite number');
        this.#elevation = elevation;
    }
    /**
     * Plane of the entities the element blocks (see Entity plane): the railings of a bridge on plane 1 do not block a boat
     * passing under it on plane 0. null: every plane. Only the blocking depends on it, not onCollision.
     */
    set plane(plane) {
        if(plane !== null && !Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer or null');
        this.#plane = plane;
    }
    get plane() {
        return this.#plane;
    }
    /**
     * Side the element blocks from: "top" (the entities jump through it from below and land on it, see Entity
     * dropThrough to go down through it), "bottom", "left", "right", or null: every side. The side is the side in the
     * world (a flipped or rotated element keeps it). Only the blocking depends on it, not onCollision.
     */
    set oneWay(oneWay) {
        this.#oneWay = checkOneWay(oneWay, 'oneWay');
    }
    get oneWay() {
        return this.#oneWay;
    }
    /** Draw the element (default true). Hidden, it still blocks the entities and calls onCollision */
    set visible(visible) {
        if(typeof visible !== 'boolean') throw new Error('Invalid visible, must be a boolean');
        this.#visible = visible;
    }
    get visible() {
        return this.#visible;
    }
    /** Opacity from 0 (transparent) to 1 (default 1) (a value out of range is clamped, with a warning) */
    set opacity(opacity) {
        this.#opacity = checkOpacity(opacity, 'GameElement');
    }
    get opacity() {
        return this.#opacity;
    }
    /**
     * Coordinates of the element: "world" (default), or "screen": its position is in pixels of the camera drawing it
     * (0, 0: top left corner of the camera) and it stays in place when the camera scrolls (HUD). In screen space it
     * blocks no entity and collides with nothing. The position is not converted (see Camera.worldToScreen).
     */
    set space(space) {
        this.#space = checkSpace(space);
    }
    get space() {
        return this.#space;
    }
    /**
     * Part of the scrolling of the camera the element follows, {x, y} (set a number or {x, y}): 1 (default) moves
     * with the world, 0 stays in place on the screen (sky), between 0 and 1 a far decor (mountains), above 1 a
     * foreground passing in front faster. The position stays in world coordinates: the element is drawn moved by
     * (1 - parallax) times the scrolling. Other than 1 the element is a decor: it blocks nothing and collides with
     * nothing. Ignored in screen space.
     */
    set parallax(parallax) {
        this.#parallax = checkParallax(parallax);
    }
    get parallax() {
        return {...this.#parallax};
    }
    /**
     * Repeat the sprite side by side to fill the view: "x" (a horizontal band: clouds, hills), "y" (a vertical band),
     * "both" (the whole view: a sky, a pattern) or null (default: drawn once). The copies start from the position of
     * the element, every width (or height) of the drawn sprite. A repeated element is a decor (it blocks nothing and
     * collides with nothing) and is drawn without its rotation (the flips and the opacity are kept).
     */
    set repeat(repeat) {
        if (repeat !== null && !['x', 'y', 'both'].includes(repeat)) throw new Error('Invalid repeat, must be "x", "y", "both" or null');
        this.#repeat = repeat;
    }
    get repeat() {
        return this.#repeat;
    }
    set position(position) {
        this.#position = position;
    }
    set scale(scale) {
        this.#scale = scale;
    }
    set flippedX(flipped){
        if(typeof flipped === 'boolean'){
            this.#flippedX = flipped;
        } else {throw new Error('Invalid value for flipperX, must be a boolean');}
    }
    set flippedY(flipped){
        if(typeof flipped === 'boolean'){
            this.#flippedY = flipped;
        } else {throw new Error('Invalid value for flippedY, must be a boolean');}
    }
    set origin(origin){
        this.#origin = checkOrigin(origin);
    }
    set name(name){
        this.#name = checkName(name);
    }
    /**
     * Kind of object, e.g. "spike" (string or null): the entities whose collidesWith lists the group collide with it
     * (see Entity collidesWith). Also used by scene.getGroup(). Copied by clone().
     */
    get group(){
        return this.#group;
    }
    set group(group){
        this.#group = checkGroup(group, 'GameElement');
    }
    /**
     * Callback called at each update of an entity (with physic enabled) colliding with this element,
     * while the element is visible by a camera: callback(entity, element). Set null to remove it.
     */
    /**
     * Behaviour of the element: callback(element), called on each frame of the scene, before the element is drawn, even
     * when it is hidden or out of the view. An element destroyed in it (element.destroy()) is not drawn. Set null to remove it.
     */
    get onUpdate(){
        return this.#onUpdate;
    }
    set onUpdate(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onUpdate callback, must be a function or null');
        this.#onUpdate = callback || null;
    }
    set onCollision(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onCollision callback, must be a function or null');
        this.#onCollision = callback || null;
    }

    // Getters
    get sprite() {
        return this.#sprite;
    }
    get tile() {
        return this.#tile;
    }
    get elevation() {
        return this.#elevation;
    }
    // Part of the image drawn {x, y, width, height}: the tile, or the whole sprite (internal use)
    get _frame() {
        if(this.#tile !== null) return this.#sprite.tileRect(this.#tile);
        return {x: 0, y: 0, width: this.#sprite.width, height: this.#sprite.height};
    }
    get position() {
        return this.#position;
    }
    get scale() {
        return this.#scale;
    }
    get flippedX(){
        return this.#flippedX;
    }
    get flippedY(){
        return this.#flippedY;
    }
    /** Rotation angle in degrees, clockwise, in [0, 360[ (read only, see rotate()) */
    get angle(){
        return this.#angle;
    }
    /** Rotation origin {x, y} in frame pixels, null for the center of the frame */
    get origin(){
        return this.#origin ? {...this.#origin} : null;
    }
    get name(){
        return this.#name;
    }
    get onCollision(){
        return this.#onCollision;
    }
    /**
     * Hitbox in world coordinates {left, right, top, bottom} (read only, a new object each time): the tile or the whole
     * sprite, scaled, moved by the rotation
     */
    get hitBox(){
        return hitBoxOf(this);
    }
    /**
     * Collision shape for the overlaps with the entities (onCollision, overlaps()): "box" (default) is the hitbox turning
     * with the angle around the origin (at angle 0, the hitBox); "fixedBox" is the hitBox itself (only its center follows
     * the rotation); "circle" is the circle inscribed in the hitbox. The blocking (elevation) always uses the hitBox.
     */
    get shape(){
        return this.#shape;
    }
    set shape(shape){
        this.#shape = checkShape(shape);
    }
    /**
     * The collision shape in world coordinates (read only, a new object each time): {type: "circle", x, y, radius} or
     * {type: "box", points: [{x, y} x4]}
     */
    get collisionShape(){
        return publicShape(shapeOf(this));
    }
    // Box holding the collision shape (internal use: spatial grids of the groups)
    get _collisionBounds(){
        return shapeBounds(shapeOf(this));
    }
    /**
     * The collision shapes of this element and of an entity or another element overlap (touching is not overlapping)
     * @param {Entity|GameElement} other
     * @returns {boolean}
     */
    overlaps(other){
        if(!other || (other.constructor?.jsonType !== 'Entity' && !(other instanceof GameElement))) throw new Error('GameElement.overlaps: other must be an Entity or a GameElement');
        return contactOf(this, other) !== null;
    }
    // True while the element is placed in at least one scene
    get _inScene(){
        return this.#scenes.size > 0;
    }
}

defineObjectMeta(GameElement);

export  {GameElement};