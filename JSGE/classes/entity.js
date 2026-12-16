/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {Sprite} from './sprites.js'
import {Camera} from './camera.js'
import {GameElement} from './element.js'
import { applyOptions, checkOptions, checkName, exportAssigns, compact, copyState, cloneState, checkGroup, deprecate, defineObjectMeta, checkOneWay, checkOpacity, checkSpace, checkParallax, parallaxJSON } from "./options.js";
import { normalizeAngle, checkOrigin, drawSprite } from "./rotation.js";
import { checkShape, hitBoxOf, shapeOf, moveShape, shapeBounds, publicShape, shapeContact, contactOf, blockedContact } from "./shapes.js";
import { castRay, checkRayOptions, rayPoint } from "./raycast.js";
import { checkAnchor, sameSpace, placeEntity, anchorJSON } from "./anchor.js";
import { FrameStats } from "./frameStats.js";
import { FlowField } from "./pathfinding.js";
import { Path } from "./path.js";
import { Time } from "./time.js";
import { surfaceAt, gradientOf, footRect, boxRect, slideAlong, mirrored } from "./slopes.js";
class Entity {
    #sprite;
    #position;
    #scale;
    #physic;
    #physics = [];
    #acceleration = 0;
    #velocity={x:0,y:0};
    #currentAnimation = undefined;
    #currentAcceleration = 0;
    #cliped;
    #flippedX = false;
    #flippedY = false;
    #angle = 0;
    #origin = null;
    #autoUpdate = true;
    #name = null;
    #blockedAt = null; // Lowest elevation blocking the entity, null: never blocked
    #blocked = {left: false, right: false, top: false, bottom: false}; // Sides stopped by an obstacle during the last update
    #blockers = new Map(); // Elements that stopped the entity during the last update -> side of the entity stopped (their onCollision is called)
    #blockingEntities = new Map(); // Entities that stopped this one during its last update -> side stopped (count as a collision)
    #shape = 'box'; // Collision shape for the overlaps (see shape), the blocking uses the hitBox
    #fast = false; // Overlaps tested along the way of each update, not only where it arrives (see fast)
    #sweepFrom = null; // Fast: position before the moves of the update
    #sweep = null; // Fast: way of the last update {dx, dy, steps}, null: it did not move
    #contact = false; // An onCollision was called for it during its last update (debug drawing of the hitboxes)
    #elevation = null; // Height of the entity for the other entities (see blockedAt), null: blocks no entity
    #plane = 0; // Entities block each other only on the same plane
    #oneWay = null; // Side the entity blocks the other entities from (see elevation), null: every side
    #dropping = []; // One-way obstacles ignored after dropThrough() until the entity leaves them: {owner, cell, rect}
    #visible = true; // false: updated but not drawn
    #opacity = 1;
    #space = 'world'; // 'screen': position in pixels of the camera, not moved by its scrolling (see space)
    #parallax = {x: 1, y: 1}; // Part of the scrolling the entity follows (see parallax), other than 1: decor
    #gravity = null; // {axis, force}: pull added each update to #fallSpeed, null: no gravity
    #maxFallSpeed = null; // Highest #fallSpeed, null: no limit
    #fallSpeed = 0; // Speed along the gravity (pixels per frame, < 0 against it: jump)
    #grounded = null; // Stopped on the gravity side during the last update, null before the first update
    #onSlope = false; // Grounded on a slope of a tile map (see Sprite tiles slopes) at its last move toward the gravity
    #onLand = null;
    #onArrive = null;
    #onUpdate = null;
    #group = null; // Kind of object ("slime", "coin"...): the entities list the groups they collide with
    #collidesWith = []; // Groups of the entities and elements this one collides with (onCollision)
    #onCollision = null;
    #destroyed = false; // destroy() removed it from its scenes: stops its update and drawing until it is added again
    #scenes = new Set(); // Scenes in which this entity has been placed
    #cameras = new Map(); // Cameras drawing this entity -> camera frameId of the last draw (elements collisions are limited to these cameras)
    #updatedIn = null; // {cam, frameId} of the last update made by a camera (an anchored child can make it earlier)
    #anchor = null; // {to, offset, flip, rotate, destroyWithParent}: follows its parent (see attachTo), null: free
    #children = new Set(); // Entities and particle emitters anchored to this entity
    #carries = true; // Moves the entities standing on it (moving platform, see carries)
    #standingOn = null; // Entity this one stands on (grounded on it), carried by it
    #riders = new Set(); // Entities that stood on this one at their last update
    #carriedFrom = null; // Position at the end of the last update: the move of the frame carries the riders
    #lastBlockers = []; // Objects that stopped the last #move
    // Way followed, null: none. followPath with points: {points (left), speed, onArrive}; with a Path: {to, points (left of
    // this turn, null before the first update), route (its whole line), back, mode, wait, relative, waitUntil, speed,
    // onArrive}; followField: {field, speed, onArrive, arrived}
    #path = null;
    #pathDirection = null; // Unit vector {x, y} toward the point aimed at during the last update of followPath / followField, null: none
    static jsonType = 'Entity'; // Type written in the exported scenes
    // Use Entity.create()
    constructor({sprite,position={x:0,y:0},scale=1,physic=false,acceleration={x:0,y:0},velocity={x:0,y:0}}){
        this.sprite = sprite;
        this.position = position;
        this.scale = scale;
        this.physic = physic;
        this.acceleration = acceleration;
        this.velocity = velocity;
        this.#currentAcceleration = 0;
        this.#cliped = undefined;
    }
    /**
     * Create an entity (an object of the game that can move, be animated and collide)
     * @param {object} options
     * @param {Sprite} options.sprite - The sprite of the entity
     * @param {object} options.position - Position in the world {x,y} (default {x:0,y:0})
     * @param {number} options.scale - Scale of the sprite (default 1)
     * @param {boolean} options.flippedX - Draw the sprite flipped horizontally (default false)
     * @param {boolean} options.flippedY - Draw the sprite flipped vertically (default false)
     * @param {boolean} options.physic - Enable the collisions (default false)
     * @param {number} options.blockedAt - With physic, the entity cannot enter the elements and tile map cells whose
     *   elevation is >= blockedAt (see GameElement elevation, Sprite tiles elevations), null: never blocked (default null)
     * @param {number} options.elevation - Height of the entity: it blocks the other entities with physic of the same plane
     *   whose blockedAt is <= elevation (default null: blocks no entity)
     * @param {number} options.plane - Level of the game the entity is on (bridge / under it...): entities block each other
     *   only on the same plane, elements and tile map layers with a plane only block the entities of their plane (default 0)
     * @param {boolean} options.carries - The entities standing on it are moved with it: a moving platform (default true,
     *   needs elevation, the riders need a gravity, see carries)
     * @param {object} options.anchor - Follow another entity: {to, offset, flip, rotate, destroyWithParent} (default null,
     *   see attachTo)
     * @param {object} options.path - Follow a path of the scene: {to, speed, mode, wait, relative, faces, onArrive} (default
     *   null, see path)
     * @param {string} options.oneWay - With elevation, the entity blocks the other entities only from this side: "top"
     *   (a platform crossed from below), "bottom", "left" or "right" (default null: every side, see GameElement oneWay)
     * @param {object} options.gravity - Pull on one axis, in pixels per frame², e.g. {y: 0.5} downward, {x: -0.5} to the left
     *   (default null: no gravity, needs physic, see gravity)
     * @param {number} options.maxFallSpeed - Highest fall speed in pixels per frame (default null: no limit)
     * @param {Function} options.onLand - Called when the entity lands on an obstacle: onLand(entity, speed) (default null)
     * @param {Function} options.onArrive - Called when the entity reaches the end of the way it follows (path, followPath,
     *   followField): onArrive(entity) (default null, see onArrive)
     * @param {string} options.group - Kind of object, e.g. "slime" (default null, see group)
     * @param {string[]} options.collidesWith - Groups of the entities and elements it collides with, e.g. ["slime", "coin"]
     *   (default [], needs physic, see collidesWith)
     * @param {Function} options.onCollision - Called while the entity touches an object of these groups: onCollision(entity, other, contact) (default null)
     * @param {string} options.shape - Collision shape for the overlaps: "box" (default, the hitbox turning with the angle),
     *   "fixedBox" (the hitBox: only its center follows the rotation) or "circle" (inscribed in the hitbox), see shape
     * @param {boolean} options.fast - The overlaps (onCollision) are tested along the whole way of each update, not only
     *   where it arrives: a fast bullet does not jump over a thin target (default false, see fast)
     * @param {Function} options.onUpdate - Behaviour of the entity, called at the start of each update (before it moves):
     *   onUpdate(entity) (default null, see onUpdate)
     * @param {object} options.acceleration - Acceleration {x,y} (default {x:0,y:0})
     * @param {object} options.velocity - Velocity {x,y} in pixels per frame (default {x:0,y:0})
     * @param {string} options.currentAnimation - Name of the animation to play (animated sprite only, default none)
     * @param {number} options.angle - Rotation in degrees, clockwise (default 0, see rotate())
     * @param {object} options.origin - Rotation origin {x,y} in frame pixels (default null: center of the frame)
     * @param {boolean} options.visible - Draw the entity (default true). Hidden, it is still updated (moves, collisions)
     * @param {number} options.opacity - Opacity from 0 to 1 (default 1)
     * @param {string} options.space - "world" (default) or "screen": the position is in pixels of the camera and the
     *   entity does not move with the scrolling (HUD), without blocking, gravity nor collisions (see space)
     * @param {number|object} options.parallax - Part of the scrolling of the camera the entity follows: a number or {x, y}
     *   (default 1: moves with the world; 0: stays in place, 0.5: far decor, 1.5: foreground). Other than 1, the entity
     *   is a decor: without blocking, gravity nor collisions (see parallax)
     * @param {boolean} options.autoUpdate - Update the entity automatically when it is drawn (default true)
     * @param {string} options.name - Name of the entity (default null)
     * @param {Array} assigns - Array of objects holding your own properties / methods, e.g. player life, damage function... (optional)
     * @returns {Entity}
     */
    static create(options, assigns, { overwrite = false} = {}) {
        options = checkOptions(options, 'Entity');
        if (assigns && !Array.isArray(assigns)) {
            throw new Error('Error creating entity, assigns must be an Array of objects');
        }
        const entity = new Entity(options);
        applyOptions(entity, options, ['currentAnimation', 'flippedX', 'flippedY', 'origin', 'autoUpdate', 'visible', 'opacity', 'blockedAt', 'elevation', 'plane', 'oneWay', 'carries', 'gravity', 'maxFallSpeed', 'onLand', 'onArrive', 'onUpdate', 'group', 'collidesWith', 'onCollision', 'shape', 'fast', 'script', 'name', 'space', 'parallax', 'anchor', 'path'], 'Entity',
            ['sprite', 'position', 'scale', 'physic', 'acceleration', 'velocity', 'angle']);
        if (options.angle !== undefined) entity.rotate(options.angle, { relative: false });

        if (assigns) {
            entity.assign(assigns, {overwrite});
        }
        return entity;
    }
    /**
     * Copy of the entity, added to no scene (scene.add(copy)). It gets the options of the entity (sprite shared,
     * position, physics, velocity...), its callbacks (onUpdate, onLand, onArrive), its name and a deep copy of its state (the
     * properties added with assign(): plain objects and arrays are copied, functions, entities, sprites... are kept).
     * It starts afresh: fall speed 0, nothing blocked, acceleration ramp from zero, current animation from its first
     * picture. The collisions registered with addColisionWithEntity are not copied. An anchored entity stays anchored to
     * the same parent; the children anchored to this entity are not copied (the copy has none).
     * @param {object} options - Options of Entity.create() replacing the copied ones, e.g. {position: {x, y}}
     * @param {Array} assigns - Objects whose properties replace the copied state (no warning), e.g. [{life: 10}]
     * @returns {Entity}
     */
    clone(options, assigns){
        options = checkOptions(options, 'Entity');
        const base = {
            sprite: this.sprite, name: this.name, position: {x: this.position.x, y: this.position.y}, scale: this.scale,
            physic: this.physic, blockedAt: this.blockedAt, elevation: this.elevation, plane: this.plane, oneWay: this.oneWay,
            carries: this.carries, anchor: this.anchor, path: this.path,
            gravity: copyState(this.gravity), maxFallSpeed: this.maxFallSpeed, acceleration: copyState(this.acceleration),
            velocity: copyState(this.velocity), currentAnimation: this.currentAnimation?.animationName,
            flippedX: this.flippedX, flippedY: this.flippedY, angle: this.angle, origin: copyState(this.origin),
            autoUpdate: this.autoUpdate, visible: this.visible, opacity: this.opacity, space: this.space, parallax: this.parallax, onLand: this.onLand, onArrive: this.onArrive, onUpdate: this.onUpdate,
            group: this.group, collidesWith: [...this.collidesWith], onCollision: this.onCollision, shape: this.shape, fast: this.fast, script: this.script,
        };
        return cloneState(this, Entity.create({...base, ...options}), assigns);
    }
    /**
     * Export the entity: the options of Entity.create(), with the sprite given by its name.
     * The properties added with assign() are exported in `assigns` (JSON values only).
     * Collisions with other entities (addColisionWithEntity) are not exported.
     * @returns {object}
     */
    toJSON(){
        const copy = (value) => (value !== null && typeof value === 'object') ? {...value} : value;
        return compact({
            name: this.name,
            sprite: this.sprite?.name ?? null,
            position: {x: this.position.x, y: this.position.y},
            scale: this.scale,
            physic: this.physic,
            blockedAt: this.blockedAt,
            elevation: this.elevation,
            plane: this.plane,
            oneWay: this.oneWay,
            carries: this.carries,
            gravity: this.gravity,
            maxFallSpeed: this.maxFallSpeed,
            acceleration: copy(this.acceleration),
            velocity: copy(this.velocity),
            currentAnimation: this.currentAnimation?.animationName,
            flippedX: this.flippedX,
            flippedY: this.flippedY,
            angle: this.angle,
            origin: this.origin,
            autoUpdate: this.autoUpdate,
            visible: this.visible,
            opacity: this.opacity,
            space: this.#space,
            parallax: parallaxJSON(this.#parallax),
            group: this.group,
            collidesWith: this.collidesWith.length ? [...this.collidesWith] : undefined,
            shape: this.#shape,
            fast: this.#fast || undefined,
            anchor: this.#anchorJSON(),
            path: this.#pathJSON(),
            assigns: exportAssigns(this, 'Entity'),
        });
    }
    #anchorJSON(){
        if(!this.#anchor) return undefined;
        const json = anchorJSON(this.#anchor);
        if(!json) console.warn(`[JSGE] Entity.toJSON: entity${this.name ? ` "${this.name}"` : ''} is anchored to an entity without name, anchor not exported`);
        return json ?? undefined;
    }
    // The path followed, by its name (null: none, or its way was not given by a Path)
    #pathJSON(){
        const path = this.path;
        if(!path) return null;
        const who = `[JSGE] Entity.toJSON: entity${this.name ? ` "${this.name}"` : ''} follows a path`;
        if(path.to.name === null){
            console.warn(`${who} without name, path not exported`);
            return null;
        }
        if(typeof path.speed === 'function') console.warn(`${who} at a speed given by a function, exported with the default speed`);
        return {to: path.to.name, speed: typeof path.speed === 'function' ? 1 : path.speed, mode: path.mode, wait: path.wait, relative: path.relative, faces: path.faces};
    }
    // Called by Scene.add / Scene.remove to keep track of the scenes containing this entity
    _addScene(scene){
        this.#destroyed = false;
        this.#scenes.add(scene);
    }
    _removeScene(scene){
        this.#scenes.delete(scene);
    }
    /**
     * Remove the entity from every scene it was placed in. The memory is freed once the game keeps no reference to it
     * (arrays, collisions registered with addColisionWithEntity...).
     */
    destroy(){
        if(this.#scenes.size) this.#destroyed = true; // Stops the current update (destroyed in its onUpdate) and drawing
        // Iterate over a copy: scene.remove() modifies #scenes
        [...this.#scenes].forEach((scene)=>scene.remove(this));
        this.#scenes.clear();
        // The children anchored to it are destroyed with it (destroyWithParent), or set free
        [...this.#children].forEach((child)=>{
            if(child.anchor?.to !== this) return;
            if(child.anchor.destroyWithParent) child.destroy(); else child.detach();
        });
    }
    /**
     * Anchor the entity to another one, its parent: it follows it at an offset from the parent position, on each update
     * (before its onUpdate is called, its own moves are replaced: velocity, gravity and blocking are ignored; its
     * collisions still work). With flip it takes the flips of the parent (the offset is mirrored: a hat stays on the head
     * of a player looking left), with rotate its angle (the offset turns around the origin of the parent). The parent
     * is updated first, whatever the zOrder: no frame late.
     * @param {Entity} parent - The entity to follow
     * @param {object} options
     * @param {object} options.offset - From the position of the parent, in pixels {x, y} (default {x: 0, y: 0})
     * @param {boolean} options.flip - Take the flips of the parent (default true)
     * @param {boolean} options.rotate - Take the angle of the parent (default true)
     * @param {boolean} options.destroyWithParent - Destroyed with the parent, else set free (default true)
     */
    attachTo(parent, options = {}){
        this.anchor = {...checkOptions(options, 'Entity.attachTo'), to: parent};
    }
    /** Set the entity free from its parent (see attachTo): it stays where it is */
    detach(){
        this.anchor = null;
    }
    // Public methodes
    draw(cam,zOrder=0){
        cam._addToDrawList(this,zOrder);
    }
    /**
     * Throw the entity against its gravity: its fall speed becomes -force (see fallSpeed).
     * Example: if(keys.up && player.grounded) player.jump(9);
     * @param {number} force - Starting speed in pixels per frame, > 0
     */
    jump(force){
        if(typeof force !== 'number' || !Number.isFinite(force) || force <= 0) throw new Error('Invalid jump force, must be a number > 0');
        if(!this.#gravity) throw new Error('The entity cannot jump without gravity');
        this.#fallSpeed = -force;
    }
    /**
     * Go down through the one-way obstacles the entity stands on (oneWay "top" platforms, or any side it touches): they
     * stop blocking it until it no longer touches them, then block it again (the next platform below still stops it).
     * Needs physic and blockedAt. Example: if(keys.down && keys.jump && player.grounded) player.dropThrough();
     * @returns {boolean} true when the entity touches such an obstacle
     */
    dropThrough(){
        if(!this.physic || this.#blockedAt === null || this.#decor) return false;
        const box = Entity.#hitBox(this);
        const touching = (rect) => rect.left <= box.right && rect.right >= box.left && rect.top <= box.bottom && rect.bottom >= box.top;
        let found = false;
        // (one pixel around the hitbox: the tile map cells just touching it)
        const area = {left: box.left - 1, right: box.right + 1, top: box.top - 1, bottom: box.bottom + 1};
        this.#eachObstacle(area, (rect, owner, oneWay, cell) => {
            if(!oneWay || !touching(rect) || this.#isDropping(owner, cell)) return;
            this.#dropping.push({owner, cell, rect: cell === undefined ? null : rect});
            found = true;
        });
        return found;
    }
    #isDropping(owner, cell){
        return this.#dropping.some((drop) => drop.owner === owner && drop.cell === cell);
    }
    // Forget the obstacles of dropThrough() the entity no longer touches
    #updateDropping(){
        if(!this.#dropping.length) return;
        const box = Entity.#hitBox(this);
        this.#dropping = this.#dropping.filter(({owner, rect}) => {
            const r = rect ?? Entity.#hitBox(owner);
            return r.left <= box.right && r.right >= box.left && r.top <= box.bottom && r.bottom >= box.top;
        });
    }
    /**
     * Walk along a way, the points of TileMap.findPath or a Path drawn in the scene: the center of the hitbox goes from point to point at the given speed,
     * replacing the moves of the velocity (the gravity still applies, the obstacles still stop it: check blocked, or ask
     * for a new way). The way is dropped once the last point is reached, then onArrive is called.
     * Example: enemy.followPath(map.findPath(enemy, player), {speed: 2, onArrive: (e) => e.attack()})
     * With a Path, the entity joins it at its nearest point then follows it to its end; its line is read at the first
     * update. An entity with a gravity only follows it across its gravity (a walking enemy: from left to right), the
     * ground giving the rest.
     * Example: platform.followPath(scene.get('rail'), {speed: 2, mode: 'pingpong', wait: 0.5})
     * @param {Path|object[]|null} path - A path, or points of the world {x, y} to go through in order, null: stop (see stopPath)
     * @param {object} options
     * @param {number|Function} options.speed - Pixels per frame, > 0 (default 1), or a function giving it, called on each
     *   update: speed(entity), e.g. (e) => e.speed for a speed of its assigns (no move while it is not a number > 0)
     * @param {Function} options.onArrive - Called when the last point is reached: onArrive(entity) (default null). With
     *   the modes "loop" and "pingpong": called at the end of each turn, each way
     * @param {object} options.faces - Side the sprite is drawn looking to: {horizontal: "left" | "right", vertical: "up" |
     *   "down"}, each one optional. The engine then flips it (flippedX, flippedY) toward the direction of its moves;
     *   an axis left out (or null) is not changed (default null)
     * @param {string} options.mode - With a Path: "once" (default), "loop" (again from the start: straight back to it when
     *   the path is not closed) or "pingpong" (there and back)
     * @param {number} options.wait - With a Path, in the modes "loop" and "pingpong": seconds of game time spent at the
     *   end of each turn, each way (default 0)
     * @param {boolean} options.relative - With a Path: the path is moved to start where the entity is, e.g. one path for a
     *   whole wave of enemies (default false)
     */
    followPath(path, options){
        if(path === null) return this.stopPath();
        if(path instanceof Path){
            const {speed, onArrive, faces, mode, wait, relative} = Entity.#walkOptions(options, 'Entity.followPath', true);
            this.#path = {to: path, points: null, route: null, back: false, mode, wait, relative, waitUntil: null, speed, onArrive, faces};
            this.#pathDirection = null;
            return;
        }
        if(!Array.isArray(path) || path.some((point)=>point === null || typeof point !== 'object' || !Number.isFinite(point.x) || !Number.isFinite(point.y)))
            throw new Error('Invalid path, must be a Path or an array of points {x, y} (see TileMap.findPath)');
        const {speed, onArrive, faces} = Entity.#walkOptions(options, 'Entity.followPath');
        this.#path = {points: path.map(({x, y})=>({x, y})), speed, onArrive, faces};
    }
    /**
     * Walk toward the target of a flow field (see TileMap.flowField), for many entities chasing the same target: the
     * center of the hitbox goes toward the farthest of the next cells it reaches in a straight line, at the given speed,
     * replacing the moves of the velocity (the gravity still applies, the obstacles still stop it). The entity keeps
     * following the target as it moves, until stopPath; onArrive is called each time it reaches the target point (not
     * when it collides with the target first: use onCollision then). It does not move while no way leads to the target.
     * Example: for(const enemy of scene.getGroup('enemies')) enemy.followField(field, {speed: (e) => e.speed});
     * @param {FlowField|null} field - The flow field, null: stop (see stopPath)
     * @param {object} options
     * @param {number|Function} options.speed - Pixels per frame, > 0 (default 1), or a function giving it, called on each
     *   update: speed(entity), e.g. (e) => e.speed for a speed of its assigns (no move while it is not a number > 0)
     * @param {Function} options.onArrive - Called when the target point is reached: onArrive(entity) (default null)
     * @param {object} options.faces - Side the sprite is drawn looking to: {horizontal: "left" | "right", vertical: "up" |
     *   "down"}, each one optional. The engine then flips it (flippedX, flippedY) toward the direction of its moves;
     *   an axis left out (or null) is not changed (default null)
     */
    followField(field, options){
        if(field === null) return this.stopPath();
        if(!(field instanceof FlowField)) throw new Error('Invalid field, must be a flow field (see TileMap.flowField)');
        const {speed, onArrive, faces} = Entity.#walkOptions(options, 'Entity.followField');
        const settings = field._settings, box = Entity.#hitBox(this);
        const size = {width: box.right - box.left, height: box.bottom - box.top};
        if(settings.blockedAt !== this.blockedAt || settings.plane !== this.plane)
            field._warnOnce(`Entity.followField: the field was made for blockedAt ${settings.blockedAt} / plane ${settings.plane}, `+
                `"${this.name}" has blockedAt ${this.blockedAt} / plane ${this.plane} (give them to TileMap.flowField)`);
        else if(!field._fits(size))
            field._warnOnce(`Entity.followField: "${this.name}" (${size.width} x ${size.height}) is bigger than the size the field was `+
                `made for, ${settings.size ? `${settings.size.width} x ${settings.size.height}` : 'a cell'} (give its size to TileMap.flowField)`);
        this.#path = {field, speed, onArrive, faces, arrived: false};
        this.#pathDirection = null;
    }
    // Options of followPath / followField (onPath: with a Path)
    static #walkOptions(options, where, onPath = false){
        options = checkOptions(options, where);
        for(const key of Object.keys(options)){
            if(['speed', 'onArrive', 'faces'].includes(key)) continue;
            if(!['mode', 'wait', 'relative'].includes(key)) throw new Error(`${where}: unknown option "${key}"`);
            if(!onPath) throw new Error(`${where}: the option "${key}" needs a Path`);
        }
        const {speed = 1, onArrive = null, mode = 'once', wait = 0, relative = false} = options;
        if(!['once', 'loop', 'pingpong'].includes(mode)) throw new Error('Invalid mode, must be "once", "loop" or "pingpong"');
        if(typeof wait !== 'number' || !Number.isFinite(wait) || wait < 0) throw new Error('Invalid wait, must be a number of seconds >= 0');
        if(typeof relative !== 'boolean') throw new Error('Invalid relative, must be a boolean');
        if(typeof speed !== 'function' && (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0))
            throw new Error('Invalid speed, must be a number > 0 or a function');
        if(onArrive !== null && typeof onArrive !== 'function') throw new Error('Invalid onArrive, must be a function or null');
        return {speed, onArrive, mode, wait, relative, faces: Entity.#checkFaces(options.faces)};
    }
    // Sides the sprite is drawn looking to, without the axes left out; null: none
    static #checkFaces(faces){
        if(faces === undefined || faces === null) return null;
        const sides = {horizontal: ['left', 'right'], vertical: ['up', 'down']};
        if(typeof faces !== 'object' || Array.isArray(faces) || Object.keys(faces).some((key)=>!(key in sides)))
            throw new Error('Invalid faces, must be {horizontal: "left" or "right", vertical: "up" or "down"} or null');
        const checked = {};
        for(const [axis, values] of Object.entries(sides)){
            const side = faces[axis];
            if(side === undefined || side === null || side === false) continue;
            if(!values.includes(side)) throw new Error(`Invalid faces.${axis}, must be "${values[0]}", "${values[1]}" or null`);
            checked[axis] = side;
        }
        return Object.keys(checked).length ? checked : null;
    }
    // Direction of the walk toward a point (dx, dy from the entity): pathDirection, and the sprite flipped toward it
    // (faces). A move nearly along the other axis keeps the flip, not to turn back and forth on a vertical line.
    #headTo(dx, dy, distance){
        const ALONG = 0.05;
        const {x, y} = this.#pathDirection = {x: dx / distance, y: dy / distance};
        const faces = this.#path.faces;
        if(!faces) return;
        if(faces.horizontal && Math.abs(x) > ALONG) this.flippedX = (x > 0) !== (faces.horizontal === 'right');
        if(faces.vertical && Math.abs(y) > ALONG) this.flippedY = (y > 0) !== (faces.vertical === 'down');
    }
    // Speed of this update: the number, or the one given by the function (0 when it is not a number > 0)
    #walkSpeed(){
        const speed = this.#path.speed;
        if(typeof speed !== 'function') return speed;
        const value = FrameStats.script(speed, this);
        return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
    }
    /** Stop following the way of followPath or the field of followField (onArrive is not called) */
    stopPath(){
        this.#path = null;
        this.#pathDirection = null;
    }
    /**
     * Points left on the way followed (a copy, see followPath; for a Path: until the end of this turn), null when the
     * entity follows no way or a flow field
     */
    get followedPath(){
        if(!this.#path || this.#path.field) return null;
        return (this.#path.points ?? this.#joinPath().points).map(({x, y})=>({x, y}));
    }
    /**
     * The path of the scene the entity follows: {to, speed, mode, wait, relative, faces, onArrive} (to: the Path, the others: see
     * followPath), null when it follows none. Set an object with to and the options to change, or null to stop. It can be
     * written in a project JSON, to being the name of the path (without onArrive).
     * Example: platform.path = {to: scene.get('rail'), speed: 2, mode: 'pingpong'}
     */
    get path(){
        if(!this.#path?.to) return null;
        const {to, speed, mode, wait, relative, faces, onArrive} = this.#path;
        return {to, speed, mode, wait, relative, faces: faces && {...faces}, onArrive};
    }
    set path(path){
        if(path === null){
            if(this.#path?.to) this.stopPath();
            return;
        }
        if(typeof path !== 'object' || !(path.to instanceof Path)) throw new Error('Invalid path, must be {to: a Path, speed, mode, wait, relative, faces, onArrive} or null');
        const {to, ...options} = path;
        this.followPath(to, options);
    }
    /**
     * Direction of the walk along the way of followPath or the field of followField, for the animations: a unit vector
     * {x, y} toward the point the entity aimed at during its last update (a copy; kept when an obstacle stops it), null
     * when it follows no way (arrived, stopped, waiting at the end of a path, no way to the target of a field, or before its first update). Example:
     * const d = enemy.pathDirection;
     * if(d) enemy.currentAnimation = Math.abs(d.x) > Math.abs(d.y) ? (d.x > 0 ? 'right' : 'left') : (d.y > 0 ? 'down' : 'up');
     */
    get pathDirection(){
        return this.#pathDirection ? {...this.#pathDirection} : null;
    }
    // Line of the Path followed, and its points left from where the entity joins it: the nearest one, or its start moved
    // to the entity (relative)
    #joinPath(){
        const {to, relative} = this.#path, line = to._line.points;
        const box = Entity.#hitBox(this);
        const center = {x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2};
        if(relative){
            const dx = center.x - line[0].x, dy = center.y - line[0].y;
            const route = line.map(({x, y})=>({x: x + dx, y: y + dy}));
            return {route, points: [...route]};
        }
        const {x, y, index} = to._nearest(center);
        return {route: line, points: [{x, y}, ...line.slice(index + 1)]};
    }
    // Walk the way of followPath for this update: through as many points as the speed allows, until an obstacle stops it
    #followPath(){
        const path = this.#path;
        const REACHED = 1e-3; // Distance under which a point is reached (rounding of the moves)
        if(path.to){
            if(!path.points) Object.assign(path, this.#joinPath());
            if(path.waitUntil !== null){
                if(Time._ms < path.waitUntil - REACHED) return;
                path.waitUntil = null;
            }
        }
        // On a Path, the gravity axis is left to the gravity: a point a bit above or under the ground would never be reached
        const fall = path.to && this.physic && this.#gravity && !this.#decor ? this.#gravity.axis : null;
        let moved = true;
        let remaining = this.#walkSpeed();
        if(this.#destroyed || this.#path !== path) return; // Destroyed or changed by the speed function
        while(remaining > 0){
            if(!path.points.length){
                // End of the way, or of a turn. A turn without any move (a path of no length): no other one in this update
                if(!moved || !this.#endOfPath(path)) return;
                moved = false;
                continue;
            }
            const box = Entity.#hitBox(this);
            const target = path.points[0];
            const dx = fall === 'x' ? 0 : target.x - (box.left + box.right) / 2, dy = fall === 'y' ? 0 : target.y - (box.top + box.bottom) / 2;
            const distance = Math.hypot(dx, dy);
            if(distance <= REACHED){
                path.points.shift();
                continue;
            }
            const ratio = Math.min(1, remaining / distance);
            this.#headTo(dx, dy, distance);
            const blockedX = this.#move('x', dx * ratio), blockedY = this.#move('y', dy * ratio);
            if(ratio < 1 || blockedX || blockedY) return;
            remaining -= distance;
            moved = true;
        }
    }
    // End of a way: the callback given with it, then the one of the entity
    #arrive(path){
        if(path.onArrive) FrameStats.script(path.onArrive, this);
        if(this.#onArrive && !this.#destroyed) FrameStats.script(this.#onArrive, this);
    }
    // Last point reached: the way is dropped, or the next turn of a Path starts (mode). Returns true to go on walking
    // during this update
    #endOfPath(path){
        const again = path.to && path.mode !== 'once';
        if(again){
            if(path.mode === 'pingpong') path.back = !path.back;
            path.points = path.back ? [...path.route].reverse() : [...path.route];
            if(path.wait > 0) path.waitUntil = Time._ms + path.wait * 1000;
        } else this.#path = null;
        if(!again || path.waitUntil !== null) this.#pathDirection = null;
        this.#arrive(path);
        return again && path.waitUntil === null && !this.#destroyed && this.#path === path;
    }
    // Walk toward the target of the field of followField for this update
    #followField(){
        const path = this.#path;
        const REACHED = 1e-3;
        let remaining = this.#walkSpeed();
        if(this.#destroyed || this.#path !== path) return;
        // A few steps at most: up to a waypoint, then toward the next one (or the target point, then arrived)
        for(let step = 0; step < 4 && remaining > 0; step++){
            const box = Entity.#hitBox(this);
            const center = {x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2};
            const waypoint = path.field._waypoint(center, {width: box.right - box.left, height: box.bottom - box.top});
            if(!waypoint){
                path.arrived = false;
                this.#pathDirection = null;
                return;
            }
            const dx = waypoint.x - center.x, dy = waypoint.y - center.y;
            const distance = Math.hypot(dx, dy);
            if(distance <= REACHED){
                if(!waypoint.final) continue;
                this.#pathDirection = null;
                if(path.arrived) return;
                path.arrived = true;
                this.#arrive(path);
                return;
            }
            path.arrived = false;
            const ratio = Math.min(1, remaining / distance);
            this.#headTo(dx, dy, distance);
            const blockedX = this.#move('x', dx * ratio), blockedY = this.#move('y', dy * ratio);
            if(ratio < 1 || blockedX || blockedY) return;
            remaining -= distance;
        }
    }
    /**
     * Play the current animation again from its first picture
     */
    restartAnimation(){
        if(!this.#currentAnimation) throw new Error('No animation set');
        this.#currentAnimation.currentFrame = 0;
        this.#currentAnimation.elapsedFrames = 0;
    }
    resetAcceleration(){
        this.#currentAcceleration = 0;
    }
    /** @deprecated Use the groups: other.group, entity.collidesWith and entity.onCollision */
    addColisionWithEntity(entity,onCollision){
        deprecate('Entity.addColisionWithEntity(), use group, collidesWith and onCollision');
        this.#addColision(entity, onCollision);
    }
    /** @deprecated Use the groups: other.group, entity.collidesWith and entity.onCollision */
    addColisionWithArrayOfEntities(entities,onCollision){
        deprecate('Entity.addColisionWithArrayOfEntities(), use group, collidesWith and onCollision');
        if(!Array.isArray(entities)) throw new Error('Invalid entities, must be an array of Entity !');
        if(typeof onCollision !== "function" ) throw new Error('Invalid collision, must be a function !');
        entities.forEach((entity) => this.#addColision(entity, onCollision));
    }
    /** @deprecated Use the groups: other.group, entity.collidesWith and entity.onCollision */
    removeColisionWithEntity(entity){
        deprecate('Entity.removeColisionWithEntity(), use group, collidesWith and onCollision');
        if(!(entity instanceof Entity)) throw new Error('Invalid entity !');
        this.#physics = this.#physics.filter((elem) => elem.entity !== entity);
    }
    #addColision(entity, onCollision){
        if(!(entity instanceof Entity)) throw new Error('Invalid entity !');
        if(typeof onCollision !== "function" ) throw new Error('Invalid collision, must be a function !');
        this.#physics.push({entity:entity,onCollision:onCollision});
    }
    update() {
        if(FrameStats.enabled) return FrameStats.run('physics', ()=>this.#update());
        this.#update();
    }
    #update() {
        if(!this.#carriedFrom) this.#carriedFrom = {x: this.position.x, y: this.position.y}; // First update: its move counts from here
        if(this.#anchor) for(const [cam] of this.#cameras) this.#anchor.to._updateInFrame(cam); // The parent moves first
        if(this.#onUpdate){
            FrameStats.script(this.#onUpdate, this);
            if(this.#destroyed) return; // Destroyed by its own behaviour: no move this frame
        }
        if(this.sprite.animate && !this.currentAnimation) throw new Error('You must set a currentAnimation first')
        this.#blocked = {left: false, right: false, top: false, bottom: false};
        this.#blockers.clear();
        this.#blockingEntities.clear();
        this.#contact = false;
        this.#forgetCameras();
        this.#sweepFrom = this.#fast ? {x: this.position.x, y: this.position.y} : null;
        if(this.#anchor){
            placeEntity(this, this.#anchor);
            this.#setStandingOn(null);
            this.#grounded = false;
        } else {
            if(this.#path) this.#path.field ? this.#followField() : this.#followPath();
            else {
                this.#move('x', this.#delta('x'));
                this.#move('y', this.#delta('y'));
            }
            if(this.#destroyed) return; // Destroyed by onArrive
            this.#fall();
        }
        if(FrameStats.enabled && (this.#blocked.left || this.#blocked.right || this.#blocked.top || this.#blocked.bottom))
            FrameStats.blocking++;
        this.#updateDropping();
        this.#carryRiders();
        if(this.sprite.animate) this.#updateAnimationFrame();
        this.#setSweep();
        this.#movedInGrids();
        if(this.physic && !this.#decor){ // No collision in screen space nor for a decor (parallax)
            this.#checkEntityCollision();
            this.#checkElementCollision();
            this.#checkGroupCollision();
        }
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
    
    // Private methodes
    // Update the entity in a frame of a camera if it was not yet (internal use: a child anchored to it is updated after it)
    _updateInFrame(cam){
        if(!this.#autoUpdate || this.#destroyed || !this.#cameras.has(cam) || cam._frozen) return;
        if(this.#updatedIn?.cam === cam && this.#updatedIn.frameId === cam._frameId) return;
        this.#cameras.set(cam, cam._frameId);
        this.#updatedIn = {cam, frameId: cam._frameId};
        this.update();
    }
    _processDraw(cam){
        if(!(cam instanceof Camera)) throw new Error('Invalid camera object');
        if(this.#destroyed) return; // Destroyed during this frame: the camera still holds it
        this.#cameras.set(cam, cam._frameId);
        if(this.#autoUpdate && !cam._frozen && !(this.#updatedIn?.cam === cam && this.#updatedIn.frameId === cam._frameId)){
            this.#updatedIn = {cam, frameId: cam._frameId};
            this.update();
        }
        if(this.#destroyed) return;
        if(!this.#visible || this.#opacity <= 0) return; // Hidden: updated, not drawn
        let width, height, frame
        if(this.sprite.animate){
            frame = this.currentAnimation.frames[this.currentAnimation.currentFrame]
            width = this.currentAnimation.frameWidth;
            height = this.currentAnimation.frameHeight;
        } else {
            width = this.#sprite.width;
            height = this.#sprite.height;
            frame = undefined
        }
        const dimension = {
            x: frame ? frame.column * this.currentAnimation.frameWidth : 0,
            y: frame ? frame.row * this.currentAnimation.frameHeight : 0,
            width: width,
            height: height
        }
        const position = {
            x: this.position.x,
            y: this.position.y,
            width: width* this.scale,
            height: height * this.scale
        }
        this.#drawEntiry(cam,dimension,position);
    }
    #drawEntiry(camera,dimension,position) {
        drawSprite(camera, this, dimension, position);
    }
    #updateAnimationFrame(){
        this.currentAnimation.elapsedFrames++;
        if(this.currentAnimation.elapsedFrames >= this.currentAnimation.frameRate){
            this.currentAnimation.currentFrame++;
            if(this.currentAnimation.currentFrame >= this.currentAnimation.frames.length){
                this.currentAnimation.currentFrame = 0;
            }
            this.currentAnimation.elapsedFrames = 0;
        }     
    }
    // Move of this update on an axis ('x' or 'y'), with the acceleration
    #delta(axis){
        const velocity = this.velocity[axis];
        if(velocity === 0 || typeof velocity !== "number") return 0;
        const acceleration = this.acceleration[axis];
        if(acceleration && this.#currentAcceleration < Math.abs(velocity)){
            this.#currentAcceleration += acceleration;
            if(this.#currentAcceleration > Math.abs(velocity)) this.#currentAcceleration = Math.abs(velocity);
            return velocity > 0 ? this.#currentAcceleration : -this.#currentAcceleration;
        }
        return velocity;
    }
    // Apply the gravity: a move of its own, after the velocity, on the gravity axis
    #fall(){
        if(!this.physic || !this.#gravity || this.#decor){
            this.#grounded = false;
            this.#setStandingOn(null);
            return;
        }
        const {axis, force} = this.#gravity;
        this.#fallSpeed += Math.abs(force);
        if(this.#maxFallSpeed !== null && this.#fallSpeed > this.#maxFallSpeed) this.#fallSpeed = this.#maxFallSpeed;
        const speed = this.#fallSpeed;
        const blocked = this.#move(axis, Math.sign(force) * speed);
        const wasGrounded = this.#grounded;
        this.#grounded = blocked && speed > 0;
        // Standing on an entity: carried by it (moving platform)
        this.#setStandingOn(this.#grounded ? this.#lastBlockers.find((owner)=>owner instanceof Entity) ?? null : null);
        if(blocked) this.#fallSpeed = 0; // Landed, or bumped into a ceiling during a jump
        if(this.#grounded && wasGrounded === false && this.#onLand) this.#onLand(this, speed);
    }
    // Move on an axis, stopped against the first obstacle on the way when the entity is blocked (see blockedAt):
    // elements and tile map cells of elevation >= blockedAt, in the scenes of the cameras drawing the entity.
    // The whole way is checked (no step): a fast entity does not go through a thin wall.
    // Slopes of the tile maps (Sprite tiles slopes): an entity with a vertical gravity walks on them (the middle of the
    // side of its hitbox toward the gravity follows them, see #followSlopes); the others slide along them.
    // nested: a move made by the slopes handling of another move (no slopes handling of its own).
    // Return true when an obstacle stopped the entity.
    #move(axis, delta, ignore = null, nested = false){
        this.#lastBlockers = [];
        if(!delta) return false;
        if(!this.physic || this.#blockedAt === null || this.#decor){
            this.position[axis] += delta;
            return false;
        }
        const box = Entity.#hitBox(this);
        const EPSILON = 1e-6; // Rounding margin: an obstacle exactly touching the entity is ahead of it
        // Sides of the box and of the obstacles along the move, and across it
        const [start, end, crossStart, crossEnd] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
        const forward = delta > 0;
        const front = forward ? box[end] : box[start];
        // Swept area: from the front side of the box to where it would be after the move
        const sweep = {...box};
        if(forward) sweep[end] += delta; else sweep[start] += delta;
        // Foot mode (vertical gravity, g: its direction) or box mode, see slopes.js
        const g = this.#gravity?.axis === 'y' ? Math.sign(this.#gravity.force) : 0;
        const footX = (box.left + box.right) / 2;
        // Walking across the gravity near slopes: steepness of the slopes around, and the step the entity may climb
        // onto the next cell when it stands on a slope (its hitbox goes in it before its foot)
        const gradient = g && axis === 'x' && !nested ? this.#slopeGradient(sweep, box, g) : 0;
        const stepUp = gradient && this.#onSlope && this.#grounded ? (box.right - box.left) / 2 * gradient : 0;
        const from = {x: this.position.x, y: this.position.y};
        let allowed = delta, blocked = false, slope = null;
        const blockers = [];
        // Side of the obstacles the entity runs into: a one-way obstacle blocks only from its side
        const facing = axis === 'x' ? (forward ? 'left' : 'right') : (forward ? 'top' : 'bottom');
        const stop = (obstacle, owner, oneWay, cell) => {
            if(owner === ignore) return;
            if(oneWay && (oneWay !== facing || this.#isDropping(owner, cell))) return;
            if(obstacle.slope){ // The rectangle the slope is for this move
                obstacle = g ? footRect(obstacle, axis, forward, footX) : boxRect(obstacle, axis, forward, box);
                if(!obstacle) return;
            }
            // At the edge of a cell the step is exactly stepUp high: without the margin, a rounding error makes it a wall
            if(stepUp && cell !== undefined && (g > 0 ? obstacle.top >= box.bottom - stepUp - EPSILON : obstacle.bottom <= box.top + stepUp + EPSILON)) return;
            // The foot on a slope: the cells beside it do not hold the entity (its hitbox goes in them, see stepUp)
            if(footOnSlope && cell !== undefined && !obstacle.slope && (footX < obstacle.left || footX > obstacle.right)) return;
            if(!(obstacle[crossStart] < box[crossEnd] && obstacle[crossEnd] > box[crossStart])) return; // Not on the way
            // Only the obstacles ahead: an entity already inside an obstacle can move out of it
            const distance = forward ? obstacle[start] - front : obstacle[end] - front;
            if(forward ? distance < -EPSILON || distance > allowed : distance > EPSILON || distance < allowed) return;
            const clamped = forward ? Math.max(0, distance) : Math.min(0, distance);
            if(clamped !== allowed){ blockers.length = 0; slope = null; }
            allowed = clamped;
            blocked = true;
            if(obstacle.slope) slope = obstacle;
            if(owner instanceof Entity || owner instanceof GameElement) blockers.push(owner);
        };
        // Foot mode, move toward the gravity: is there a slope under the foot, ahead?
        let footOnSlope = false;
        const obstacles = [];
        this.#eachObstacle(sweep, (rect, owner, oneWay, cell) => {
            obstacles.push([rect, owner, oneWay, cell]);
            if(!g || axis !== 'y' || Math.sign(delta) !== g || !rect.slope || rect.slope.kind !== (g > 0 ? 'floor' : 'ceiling')) return;
            if(footX < rect.left || footX > rect.right || (oneWay && (oneWay !== facing || this.#isDropping(owner, cell)))) return;
            const y = surfaceAt(rect, footX);
            if(g > 0 ? y >= box.bottom - EPSILON : y <= box.top + EPSILON) footOnSlope = true;
        });
        obstacles.forEach((args) => stop(...args));
        this.position[axis] += allowed;
        let side = axis === 'x' ? (forward ? 'right' : 'left') : (forward ? 'bottom' : 'top');
        if(g && axis === 'y' && Math.sign(delta) === g) // Toward the gravity: standing on a slope or not
            this.#onSlope = blocked && !!slope && slope.slope.kind === (g > 0 ? 'floor' : 'ceiling');
        if(!nested && gradient && this.#followSlopes(delta, gradient, g, from, ignore)){
            // Against a slope too steep or a ceiling: stopped where it was
            this.position.x = from.x; this.position.y = from.y;
            blocked = true;
        } else if(!nested && !g && slope?.slanted && !slope.oneWay){
            // Along the slanted line: the rest of the move turned along it, the move away from it first
            const move = slideAlong(slope, axis, delta - allowed), other = axis === 'x' ? 'y' : 'x';
            this.#move(other, move[other], ignore, true);
            this.#move(axis, move[axis], ignore, true);
        }
        this.#lastBlockers = blockers;
        if(blocked){
            this.#blocked[side] = true;
            blockers.forEach((owner)=>(owner instanceof Entity ? this.#blockingEntities : this.#blockers).set(owner, side));
        }
        return blocked;
    }
    // Steepest slope a walking entity may follow around a move across its gravity (0: no slope, nothing to follow)
    #slopeGradient(sweep, box, g){
        const reach = (box.right - box.left) + (box.bottom - box.top) + Math.abs(sweep.right - sweep.left);
        const area = {left: sweep.left, right: sweep.right, top: sweep.top - reach, bottom: sweep.bottom + reach};
        let gradient = 0;
        const seen = new Set();
        this.#cameras.forEach((frameId, cam)=>{
            cam._obstacleCandidates(area).forEach((obstacle)=>{
                if(seen.has(obstacle) || typeof obstacle._obstaclesIn !== 'function' || !obstacle._hasSlopes) return; // Tile maps with slopes only
                seen.add(obstacle);
                obstacle._obstaclesIn(area.left, area.top, area.right, area.bottom, this.#blockedAt, this.#plane)
                    .forEach((rect)=>{ if(rect.slope) gradient = Math.max(gradient, gradientOf(rect)); });
            });
        });
        return gradient;
    }
    // Foot mode, after a move across the gravity near slopes: the foot (middle of the side of the hitbox toward the
    // gravity) goes up the slope it entered, or the next cell it stepped on; the head goes down a slanted ceiling it
    // entered; a grounded entity going down a slope stays on it (no small jumps). Returns true when the entity cannot be
    // there (a slope too steep, a ceiling): the caller puts it back.
    #followSlopes(delta, gradient, g, from, ignore){
        const EPSILON = 1e-6;
        const world = Entity.#hitBox(this);
        const footX = (world.left + world.right) / 2;
        const maxRise = (Math.abs(delta) + (world.right - world.left) / 2) * gradient + EPSILON;
        // Seen with the gravity going down (y upside down when it goes up)
        const flip = (rect) => g > 0 ? rect : {...rect, top: -rect.bottom, bottom: -rect.top};
        const box = flip(world);
        let rise = 0, lower = 0, wall = false;
        this.#eachObstacle({left: footX - EPSILON, right: footX + EPSILON, top: world.top - maxRise, bottom: world.bottom + maxRise}, (rect, owner, oneWay, cell) => {
            if(cell === undefined || footX < rect.left || footX > rect.right) return; // Cells under the foot only
            if(oneWay && this.#isDropping(owner, cell)) return;
            const cellRect = rect.slope ? (g > 0 ? rect : mirrored(rect)) : flip(rect);
            const groundSide = g > 0 ? 'top' : 'bottom';
            if(!cellRect.slope || cellRect.slope.kind === 'floor'){
                // Ground: its top under the foot
                if(oneWay && oneWay !== groundSide) return;
                const top = cellRect.slope ? surfaceAt(cellRect, footX) : cellRect.top;
                const depth = box.bottom - top;
                if(depth <= EPSILON || top < box.top - EPSILON) return; // Under the foot, or above the head (not in the way)
                if(depth <= maxRise) rise = Math.max(rise, depth);
                else if(cellRect.slope && !oneWay) wall = true; // Walked into the steep part of a slope
            } else {
                // Slanted ceiling over the head
                if(oneWay) return;
                const bottom = surfaceAt(cellRect, footX);
                const depth = bottom - box.top;
                if(depth <= EPSILON || bottom > box.bottom + EPSILON) return;
                if(depth <= maxRise) lower = Math.max(lower, depth);
                else wall = true;
            }
        });
        if(wall) return true;
        const pushed = (amount) => {
            const y = this.position.y;
            this.#move('y', amount, ignore, true);
            return Math.abs(this.position.y - y - amount) <= EPSILON;
        };
        if(rise && !pushed(-g * rise)) return true;
        if(lower && !pushed(g * lower)) return true;
        if(!rise && !lower && this.#grounded && this.#fallSpeed >= 0){
            // Stay on the ground going down a slope: the ground within reach under the foot
            const y = this.position.y;
            if(!this.#move('y', g * maxRise, ignore, true)) this.position.y = y;
        }
        return false;
    }
    // The entity stands on another one (null: on nothing or on the decor): it is one of its riders
    #setStandingOn(entity){
        if(this.#standingOn === entity) return;
        this.#standingOn?.#riders.delete(this);
        this.#standingOn = entity;
        entity?.#riders.add(this);
    }
    // Move the riders with this entity (moving platform): its move since the end of its last update
    #carryRiders(){
        const from = this.#carriedFrom;
        this.#carriedFrom = {x: this.position.x, y: this.position.y};
        if(this.#decor){ // Carries nothing: the world entities standing on it fall
            [...this.#riders].forEach((rider)=>rider.#setStandingOn(null));
            return;
        }
        if(!from) return;
        const dx = this.position.x - from.x, dy = this.position.y - from.y;
        if(!dx && !dy) return;
        const caught = this.#catchRiders({x: dx, y: dy});
        [...this.#riders].forEach((rider)=>{
            if(rider.#standingOn !== this || rider.#destroyed || rider.#anchor) { this.#riders.delete(rider); return; }
            if(!this.#carries || this.#elevation === null || caught.has(rider)) return;
            rider.#carry(dx, dy, this);
        });
    }
    // The platform moved against the gravity of entities of its scenes that were not standing on it yet (just placed on
    // it, or about to land): when its move reaches one, it takes it as a rider and puts it on its side (else it would
    // be inside the platform and fall through it). Returns the entities caught (already put in place).
    #catchRiders(move){
        const caught = new Set();
        if(!this.#carries || this.#elevation === null) return caught;
        const EPSILON = 1e-6;
        const now = Entity.#hitBox(this);
        // The entities with a gravity of the scenes drawn by its cameras (only they can stand on it)
        const seen = new Set();
        this.#cameras.forEach((frameId, cam)=>cam._fallers.forEach((el)=>{
            if(seen.has(el)) return;
            seen.add(el);
            if(!(el instanceof Entity) || el === this || caught.has(el) || el.#standingOn === this) return;
            if(el.#destroyed || el.#anchor || !el.physic || !el.#gravity || el.#blockedAt === null) return;
            if(el.#blockedAt > this.#elevation || el.#plane !== this.#plane) return;
            const {axis, force} = el.#gravity;
            const d = move[axis];
            if(!d || Math.sign(d) === Math.sign(force)) return; // Not moving toward it
            const [start, end, crossStart, crossEnd] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
            // The side of the platform it would stand on blocks it (oneWay)
            const side = axis === 'y' ? (force > 0 ? 'top' : 'bottom') : (force > 0 ? 'left' : 'right');
            if(this.#oneWay && this.#oneWay !== side) return;
            const box = Entity.#hitBox(el);
            if(!(box[crossStart] < now[crossEnd] && box[crossEnd] > now[crossStart])) return;
            const face = force > 0 ? now[start] : now[end]; // Side of the platform under the entity, after the move
            const feet = force > 0 ? box[end] : box[start];
            const gap = force > 0 ? (face - d) - feet : feet - (face - d); // Room between them before the move
            if(gap < -EPSILON || gap > Math.abs(d) + EPSILON) return;
            caught.add(el);
            el.#setStandingOn(this);
            const cross = axis === 'x' ? 'y' : 'x';
            const put = {[axis]: face - feet, [cross]: move[cross]};
            el.#carry(put.x, put.y, this);
        }));
        return caught;
    }
    // Carried by a platform: moved like it, stopped by the walls (the platform itself is not an obstacle for this move)
    #carry(dx, dy, platform){
        this.#move('x', dx, platform);
        this.#move('y', dy, platform);
        this.#movedInGrids();
    }
    // Call fn(rect, owner, oneWay, cell) for each obstacle blocking this entity (see blockedAt) in the scenes of the cameras
    // drawing it: elements and entities (rect: their hitbox, cell undefined), and the tile map cells overlapping an area
    // (owner: the map, cell: the index of the cell)
    #eachObstacle(area, fn){
        const seen = new Set(); // An object can be in the scenes of several cameras
        this.#cameras.forEach((frameId, cam)=>{
            cam._obstacleCandidates(area).forEach((obstacle)=>{
                if(seen.has(obstacle)) return;
                seen.add(obstacle);
                if(obstacle instanceof GameElement){
                    if(obstacle.elevation < this.#blockedAt || !obstacle._inScene) return;
                    if(obstacle.plane !== null && obstacle.plane !== this.#plane) return;
                    fn(Entity.#hitBox(obstacle), obstacle, obstacle.oneWay, undefined);
                } else if(obstacle instanceof Entity){
                    // An anchored child and its parent do not block each other
                    if(obstacle.#anchor?.to === this || this.#anchor?.to === obstacle) return;
                    if(obstacle === this || obstacle.#elevation === null || obstacle.#elevation < this.#blockedAt || obstacle.#plane !== this.#plane) return;
                    fn(Entity.#hitBox(obstacle), obstacle, obstacle.#oneWay, undefined);
                } else {
                    obstacle._obstaclesIn(area.left, area.top, area.right, area.bottom, this.#blockedAt, this.#plane)
                        .forEach((cell)=>fn(cell, obstacle, cell.oneWay, cell.cell));
                }
            });
        });
    }
    #checkEntityCollision(){
        this.#physics.forEach(elem => {
            const el = elem.entity
            const onCollision = elem.onCollision
            if(!(el instanceof Entity) && !(el instanceof GameElement)) {console.error('Invalid physics object'); return};
            if(FrameStats.enabled) FrameStats.tests++;
            // Check if the entity is colliding with another entity or element (an entity blocking the other one touches it)
            const contact = this.#touching(el);
            if(contact && onCollision && typeof onCollision === 'function') {
                this.#contact = true;
                if(FrameStats.enabled) FrameStats.contacts++;
                FrameStats.script(onCollision, el, contact);
            }
        })
    }
    // Its place in the spatial grids of the cameras (see Camera._groupCandidates, _obstacleCandidates), after it moved
    #movedInGrids(){
        const grouped = typeof this.group === 'string', obstacle = this.#elevation !== null;
        if(!grouped && !obstacle) return;
        for(const [cam] of this.#cameras){
            if(grouped) cam._objectMoved(this);
            if(obstacle) cam._obstacleMoved(this);
        }
    }
    // onCollision with the entities and elements of the groups in collidesWith, in the scenes drawn by the cameras
    // drawing this entity: overlapping, or one stopping the other
    #checkGroupCollision(){
        if(!this.#onCollision || !this.#collidesWith.length) return;
        const tested = new Set([this]); // An object can be in the scenes of several cameras
        // Objects near it (1 pixel around: an entity stopped by another one touches it), see Camera._groupCandidates
        const near = () => {
            const box = this._collisionBounds, hit = Entity.#hitBox(this);
            const dx = this.#sweep ? this.#sweep.dx : 0, dy = this.#sweep ? this.#sweep.dy : 0; // Fast: the whole way
            return { left: Math.min(box.left, hit.left, box.left - dx) - 1, right: Math.max(box.right, hit.right, box.right - dx) + 1,
                top: Math.min(box.top, hit.top, box.top - dy) - 1, bottom: Math.max(box.bottom, hit.bottom, box.bottom - dy) + 1 };
        };
        for(const [cam] of this.#cameras){
            for(const group of this.#collidesWith){
                let candidates = cam._groupCandidates(group, near());
                for(let i = 0; i < candidates.length; i++){
                    const other = candidates[i];
                    if(tested.has(other)) continue;
                    tested.add(other);
                    // Removed during this frame (a coin picked up by another entity...)
                    if(other instanceof Entity ? other.#destroyed : !other._inScene) continue;
                    if(FrameStats.enabled) FrameStats.tests++;
                    const contact = this.#touching(other);
                    if(!contact) continue;
                    this.#contact = true;
                    if(FrameStats.enabled) FrameStats.contacts++;
                    FrameStats.script(this.#onCollision, this, other, contact);
                    if(this.#destroyed) return; // Destroyed by its own collision
                    // The callback may have moved it (sent back somewhere...) or other objects: the objects near it now,
                    // after this one in the group (the order of the group stays the order of the tests)
                    const after = cam._groupOrder(group, other);
                    candidates = cam._groupCandidates(group, near()).filter((obj) => cam._groupOrder(group, obj) > after);
                    i = -1;
                }
            }
        }
    }
    // Check the collision with the elements (having an onCollision callback) visible by the cameras drawing this entity
    // Forget the cameras that stopped drawing this entity (current or previous frame only) or were deleted
    #forgetCameras(){
        this.#cameras.forEach((frameId, cam)=>{
            if(cam._frameId - frameId > 1 || !Camera.cameras.includes(cam))
                this.#cameras.delete(cam);
        });
    }
    // Elements overlapping the entity, or that stopped it during this update (see blockedAt)
    #checkElementCollision(){
        const tested = new Set(); // An element can be visible by several cameras
        const touch = (elem, contact)=>{
            tested.add(elem);
            if(!elem.onCollision || !elem._inScene) return; // No callback or removed from its scenes during this frame
            this.#contact = true;
            if(FrameStats.enabled) FrameStats.contacts++;
            FrameStats.script(elem.onCollision, this, elem, contact);
        };
        this.#cameras.forEach((frameId, cam)=>{
            cam._visibleElements.forEach((elem)=>{
                if(!elem.onCollision || tested.has(elem)) return;
                if(FrameStats.enabled) FrameStats.tests++;
                const contact = this.#touching(elem);
                if(contact) touch(elem, contact);
            });
        });
        this.#blockers.forEach((side, elem)=>{ if(!tested.has(elem)) touch(elem, blockedContact(side)); }); // Out of the view
    }
    // Hitbox in world coordinates: the current animation hitbox if any, the tile of an element, the whole sprite
    // otherwise, moved by the rotation (see rotation.js)
    static #hitBox(obj){
        return hitBoxOf(obj);
    }
    // Hitbox in world coordinates {left, right, top, bottom} (internal use: Scene bounds)
    /**
     * Hitbox in world coordinates {left, right, top, bottom} (read only, a new object each time): the hitbox of the current
     * animation, or the whole sprite, scaled, moved by the rotation. Example: the player lands on an enemy when
     * player.hitBox.bottom <= enemy.hitBox.top.
     */
    get hitBox(){
        return Entity.#hitBox(this);
    }
    // An onCollision was called for it during its last update; destroyed (internal use: debug drawing)
    get _contact(){ return this.#contact; }
    get _destroyed(){ return this.#destroyed; }
    // Contact with another object, or null: their shapes overlap, or one stopped the other during its last update
    // (depth 0, normal of the side stopped). The normal points toward this entity.
    #touching(other){
        const contact = this.#fast ? this.#sweptContact(other) : contactOf(this, other);
        if(contact) return contact;
        if(other instanceof Entity){
            const side = this.#blockingEntities.get(other);
            if(side) return blockedContact(side);
            const otherSide = other.#blockingEntities.get(this);
            if(otherSide) return blockedContact(otherSide, false);
            return null;
        }
        const side = this.#blockers.get(other);
        return side ? blockedContact(side) : null;
    }
    // Fast: the way of this update, in steps shorter than half the smallest side of its hitbox (see #sweptContact)
    #setSweep(){
        const from = this.#sweepFrom;
        this.#sweepFrom = null;
        this.#sweep = null;
        if(!from || this.#destroyed) return;
        const dx = this.position.x - from.x, dy = this.position.y - from.y, length = Math.hypot(dx, dy);
        if(!(length > 0)) return;
        const box = Entity.#hitBox(this);
        const step = Math.max(1, Math.min(box.right - box.left, box.bottom - box.top) / 2);
        this.#sweep = {dx, dy, steps: Math.min(1000, Math.ceil(length / step))};
    }
    // Fast: the first overlap along the way of the last update (from just after its start to where it arrived), with
    // at: the center of the hitbox at that moment. Where it started was tested by the update before.
    #sweptContact(other){
        const end = shapeOf(this), target = shapeOf(other), box = Entity.#hitBox(this);
        const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
        const sweep = this.#sweep ?? {dx: 0, dy: 0, steps: 1};
        for(let i = 1; i <= sweep.steps; i++){
            const back = i / sweep.steps - 1; // -1 at the start, 0 where it arrived
            const ox = sweep.dx * back, oy = sweep.dy * back;
            const contact = shapeContact(i === sweep.steps ? end : moveShape(end, ox, oy), target);
            if(contact) return {...contact, at: {x: cx + ox, y: cy + oy}};
        }
        return null;
    }
    /**
     * Overlaps tested along the whole way of each update (onCollision, collidesWith), not only where the entity arrives:
     * a fast bullet does not jump over a thin target. The way is cut in steps shorter than half the smallest side of its
     * hitbox; the first overlap met is the contact, its `at` {x, y} is the center of the hitbox at that moment (the
     * entity is not moved back). Costs more: keep it for the small fast objects. The blocking always checks the whole way.
     */
    get fast(){
        return this.#fast;
    }
    set fast(fast){
        if(typeof fast !== 'boolean') throw new Error('Invalid fast, must be a boolean');
        this.#fast = fast;
        if(!fast) this.#sweep = null;
    }
    /**
     * Collision shape for the overlaps (onCollision, overlaps()): "box" (default) is the hitbox turning with the angle
     * around the origin (at angle 0, the hitBox); "fixedBox" is the hitBox itself, keeping its size and orientation
     * (only its center follows the rotation); "circle" is the circle inscribed in the hitbox (a ball, a bullet). The
     * blocking (blockedAt, elevation) always uses the hitBox.
     */
    get shape(){
        return this.#shape;
    }
    set shape(shape){
        this.#shape = checkShape(shape);
    }
    /**
     * The collision shape in world coordinates (read only, a new object each time): {type: "circle", x, y, radius} or
     * {type: "box", points: [{x, y} x4]} (the corners, clockwise from the top left one before the rotation)
     */
    get collisionShape(){
        return publicShape(shapeOf(this));
    }
    // Box holding the collision shape (internal use: spatial grids of the groups)
    get _collisionBounds(){
        return shapeBounds(shapeOf(this));
    }
    /**
     * The collision shapes of this entity and of another entity or element overlap (touching is not overlapping)
     * @param {Entity|GameElement} other
     * @returns {boolean}
     */
    overlaps(other){
        if(!(other instanceof Entity) && !(other instanceof GameElement)) throw new Error('Entity.overlaps: other must be an Entity or a GameElement');
        return contactOf(this, other) !== null;
    }
    /**
     * First object met by a ray from the center of this entity (see Camera raycast), in the scenes of the cameras
     * drawing it. The entity itself is never met.
     * @param {object|Entity|GameElement} to - A point {x, y} of the world, or an object (the center of its hitBox, never met)
     * @param {object} options - As Camera raycast: blockedAt (default: the blockedAt of the entity, 1 when it has none;
     *   null: no wall), plane (default: its plane), groups, ignore
     * @returns {object|null} {object, x, y, distance, normal, cell}, null: nothing met
     */
    raycast(to, options){
        return this.#cast(to, options, 'raycast')[0] ?? null;
    }
    /**
     * Nothing stops the view from the center of this entity to a target (see raycast(), its options): the walls blocking
     * it by default. A target farther than range is not seen.
     * @param {object|Entity|GameElement} target - A point {x, y} or an object (its center)
     * @param {object} options - Options of raycast(), and range: distance seen in pixels (default: twice the larger side
     *   of the view of its cameras, null: no limit)
     * @returns {boolean} false too when the entity is drawn by no camera
     */
    canSee(target, options){
        const where = 'Entity.canSee';
        const range = options?.range;
        if(range !== undefined && range !== null && (typeof range !== 'number' || !(range >= 0))) throw new Error(`${where}: invalid range, must be a number >= 0 or null`);
        if(!this.#cameras.size) {
            checkRayOptions(options, where, ['range']);
            rayPoint(target, where, 'target');
            return false;
        }
        const from = rayPoint(this, where, 'from'), to = rayPoint(target, where, 'target');
        let limit = range;
        if(limit === undefined){ // Two screens: a forgotten range does not cost long rays
            limit = 0;
            this.#cameras.forEach((frameId, cam)=>{ limit = Math.max(limit, 2 * Math.max(cam.dimensions.width, cam.dimensions.height) / cam.zoom); });
        }
        if(limit !== null && Math.hypot(to.x - from.x, to.y - from.y) > limit){
            checkRayOptions(options, where, ['range']);
            return false;
        }
        return this.#cast(target, options, 'canSee', ['range']).length === 0;
    }
    #cast(to, options, name, extra = []){
        const where = `Entity.${name}`;
        checkRayOptions(options, where, extra);
        const {range, ...rest} = options ?? {};
        const settings = {...rest};
        if(settings.blockedAt === undefined) settings.blockedAt = this.#blockedAt ?? 1;
        if(settings.plane === undefined) settings.plane = this.#plane;
        const skip = [this];
        if(to?.constructor?.jsonType === 'Entity' || to?.constructor?.jsonType === 'GameElement') skip.push(to);
        const from = rayPoint(this, where, 'from'), end = rayPoint(to, where, name === 'canSee' ? 'target' : 'to');
        return castRay([...this.#cameras.keys()], from, end, settings, false, skip);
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
    /**
     * Sprite of the entity. When the new sprite has an animation with the name of the current one, it goes on from the
     * same picture (e.g. a translucent or recolored copy of the sheet); otherwise currentAnimation must be set again.
     */
    set sprite(sprite){
        if(!(sprite instanceof Sprite)){
            throw new Error('Invalide sprite');
        }
        const current = this.#currentAnimation;
        this.#sprite = sprite;
        if(!current) return;
        let next;
        try { next = sprite.animate ? sprite.animations.getAnimationFrame(current.animationName) : undefined; }
        catch { next = undefined; }
        if(next){
            next.currentFrame = current.currentFrame < next.frames.length ? current.currentFrame : 0;
            next.elapsedFrames = current.elapsedFrames;
        }
        this.#currentAnimation = next;
    }
    set position(position){
        if(!(position instanceof Object) || !('x' in position) || !('y' in position)) {
            throw new Error("Invalid dimensions object, position must be {x, y}");
        }
        this.#position=position;
        this.#movedInGrids();
    }
    set scale(scale){
        this.#scale=scale;
    }
    set physic(physic){
        this.#physic = physic;
    }
    set physics(physics){
        deprecate('Entity.physics, use group, collidesWith and onCollision');
        this.#physics = physics;
    }
    set acceleration(acceleration) {
        this.#acceleration = acceleration;
    }
    set velocity(velocity){
        if(!(velocity instanceof Object) || !('x' in velocity) || !('y' in velocity)) {
            throw new Error("Invalid dimensions object, velocity must be {x, y}");
        }
        if(velocity.x === this.#velocity.x && velocity.y === this.#velocity.y) return;
        if(velocity.x === 0 && velocity.y === 0)
            this.#currentAcceleration = 0;
        this.#velocity = velocity;
    }
    /**
     * Name of the animation to play (animated sprite). Setting the name of the animation already playing does nothing:
     * it can be set on every frame. See restartAnimation() to play it again from the start.
     */
    set currentAnimation(animationName) {
        if(this.#currentAnimation && this.#currentAnimation.animationName === animationName) return;
        try{
            const animation = this.sprite.animations.getAnimationFrame(animationName)
            this.#currentAnimation = animation;
        } catch(error){
            throw new Error(error);
        }
    }
    set frameRate(frameRate){
        if(this.currentAnimation){
            this.currentAnimation.frameRate = frameRate
        } else {
            throw new Error('No animation set')
        }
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
    set autoUpdate(autoUpdate){
        if(typeof autoUpdate === 'boolean'){
            this.#autoUpdate=autoUpdate;
        } else {
            throw new Error('Invalid value for autoUpdate, must be a boolean');
        }
    }

    // Getters
    get sprite(){
        return this.#sprite;
    }
    get position(){
        return this.#position;
    }
    get scale(){
        return this.#scale;
    }
    get physic(){
        return this.#physic;
    }
    /** @deprecated The list of addColisionWithEntity(): use the groups */
    get physics(){
        deprecate('Entity.physics, use group, collidesWith and onCollision');
        return this.#physics;
    }
    /**
     * Kind of object, e.g. "slime" or "coin" (string or null): an entity whose collidesWith lists the group collides with
     * it (see collidesWith). Also used by scene.getGroup(). Copied by clone().
     */
    get group(){
        return this.#group;
    }
    set group(group){
        this.#group = checkGroup(group, 'Entity');
    }
    /**
     * Groups of the entities and elements this entity collides with (array of strings, needs physic): onCollision(entity, other, contact)
     * is called on each update while it overlaps one of them, or while one stops the other. The objects are looked for in
     * the scenes drawn by the cameras drawing this entity.
     */
    get collidesWith(){
        return [...this.#collidesWith];
    }
    set collidesWith(groups){
        if(groups === null || groups === undefined){ this.#collidesWith = []; return; }
        if(!Array.isArray(groups)) throw new Error('Invalid collidesWith, must be an array of group names');
        this.#collidesWith = [...new Set(groups.map((group)=>checkGroup(group, 'Entity')))];
    }
    /**
     * Called while the entity touches an object of the groups of collidesWith: callback(entity, other, contact). contact is
     * {normal: {x, y}, depth}: normal is a unit vector pointing from the other object toward the entity (the way out),
     * depth how far their shapes overlap (0 when one only stopped the other, normal then given by the side stopped).
     * null to remove it
     */
    get onCollision(){
        return this.#onCollision;
    }
    set onCollision(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onCollision callback, must be a function or null');
        this.#onCollision = callback || null;
    }
    /**
     * With physic, the entity cannot enter the elements and tile map cells whose elevation is >= blockedAt
     * (a player at 1 is stopped by a crate at 1, an arrow at 2 flies over it). null: never blocked.
     */
    /**
     * Height of the entity for the other entities: it blocks those with physic, on the same plane, whose blockedAt is
     * lower or equal (see GameElement elevation). null: the entity blocks no entity.
     */
    get elevation(){
        return this.#elevation;
    }
    set elevation(elevation){
        if(elevation !== null && (typeof elevation !== 'number' || !Number.isFinite(elevation)))
            throw new Error('Invalid elevation, must be a finite number or null');
        this.#elevation = elevation;
    }
    /**
     * Level of the game the entity is on: entities block each other only on the same plane, and the elements / tile map
     * layers with a plane only block the entities of their plane (a player on a bridge, plane 1, and a boat under it, plane 0)
     */
    get plane(){
        return this.#plane;
    }
    set plane(plane){
        if(!Number.isInteger(plane)) throw new Error('Invalid plane, must be an integer');
        this.#plane = plane;
    }
    /** Draw the entity (default true). Hidden, it is still updated: it moves and collides */
    get visible(){
        return this.#visible;
    }
    set visible(visible){
        if(typeof visible !== 'boolean') throw new Error('Invalid visible, must be a boolean');
        this.#visible = visible;
    }
    /** Opacity from 0 (transparent) to 1 (default 1) (a value out of range is clamped, with a warning) */
    get opacity(){
        return this.#opacity;
    }
    set opacity(opacity){
        this.#opacity = checkOpacity(opacity, 'Entity');
    }
    get blockedAt(){
        return this.#blockedAt;
    }
    /**
     * The entity follows another one, its parent: {to, offset, flip, rotate, destroyWithParent} (see attachTo), null: free.
     * Set an object with to (the parent) and the options to change, or null to set it free
     */
    get anchor(){
        return this.#anchor ? {...this.#anchor, offset: {...this.#anchor.offset}} : null;
    }
    set anchor(anchor){
        const checked = checkAnchor(anchor, this, Entity);
        if(checked && !sameSpace(this, checked.to, 'Entity')) return; // Refused: the anchor stays as it was
        this.#anchor?.to.#children.delete(this);
        this.#anchor = checked;
        checked?.to.#children.add(this);
        if(checked) this.#setStandingOn(null);
    }
    /**
     * Coordinates of the entity: "world" (default), or "screen": its position is in pixels of the camera drawing it
     * (0, 0: top left corner of the camera) and it stays in place when the camera scrolls (HUD, a coin flying to the
     * coin counter). In screen space the entity is not blocked, has no gravity and collides with nothing, and the
     * world objects do not see it. The position is not converted: give the new one (see Camera.worldToScreen).
     * The anchors between a world object and a screen object are refused: changing the space sets free the parent
     * and the children of the other space (warning).
     */
    get space(){
        return this.#space;
    }
    set space(space){
        checkSpace(space);
        if(space === this.#space) return;
        this.#space = space;
        this.#setStandingOn(null);
        this.#grounded = false;
        this.#fallSpeed = 0;
        this.#dropping = [];
        this.#carriedFrom = null; // The position changes of space: no move to carry
        if(this.#anchor && (this.#anchor.to.space ?? 'world') !== space){
            console.warn(`[JSGE] Entity.space: entity${this.name ? ` "${this.name}"` : ''} set free from its parent of the other space`);
            this.detach();
        }
        this.children.forEach((child)=>{
            if((child.space ?? 'world') === space) return;
            console.warn(`[JSGE] Entity.space: ${child.constructor.name}${child.name ? ` "${child.name}"` : ''} of the other space set free from entity${this.name ? ` "${this.name}"` : ''}`);
            child.anchor = null;
        });
    }
    /**
     * Part of the scrolling of the camera the entity follows, {x, y} (set a number or {x, y}): 1 (default) moves
     * with the world, 0 stays in place on the screen (sky), between 0 and 1 a far decor (mountains), above 1 a
     * foreground passing in front faster. The position stays in world coordinates: the entity is drawn moved by
     * (1 - parallax) times the scrolling. Other than 1 the entity is a decor: not blocked, without gravity, it
     * collides with nothing and the world objects do not see it. Ignored in screen space.
     */
    get parallax(){
        return {...this.#parallax};
    }
    set parallax(parallax){
        this.#parallax = checkParallax(parallax);
        if(this.#decor){
            this.#setStandingOn(null);
            this.#grounded = false;
            this.#fallSpeed = 0;
        }
    }
    // Not part of the world: in screen space or with a parallax (blocks nothing, collides with nothing, no gravity)
    get #decor(){
        return this.#space === 'screen' || this.#parallax.x !== 1 || this.#parallax.y !== 1;
    }
    /** Entities and particle emitters anchored to this entity (read only, a new array each time) */
    get children(){
        return [...this.#children].filter((child)=>child.anchor?.to === this);
    }
    // Internal use: ParticleEmitter anchors
    _addChild(child){ this.#children.add(child); }
    _removeChild(child){ this.#children.delete(child); }
    /**
     * The entities standing on this one are moved with it, when it blocks them (elevation) and they have a gravity: a
     * moving platform. false: they stay where they are (a platform that disappears from time to time...)
     */
    get carries(){
        return this.#carries;
    }
    set carries(carries){
        if(typeof carries !== 'boolean') throw new Error('Invalid carries, must be a boolean');
        this.#carries = carries;
    }
    /** Entity this one stands on during its last update (it is carried by it, see carries), null: on nothing or the decor */
    get standingOn(){
        return this.#standingOn;
    }
    /**
     * Side the entity blocks the other entities from (see elevation): "top" (a platform they jump through from below
     * and land on), "bottom", "left", "right", or null: every side
     */
    get oneWay(){
        return this.#oneWay;
    }
    set oneWay(oneWay){
        this.#oneWay = checkOneWay(oneWay, 'oneWay');
    }
    set blockedAt(blockedAt){
        if(blockedAt !== null && (typeof blockedAt !== 'number' || !Number.isFinite(blockedAt) || blockedAt <= 0))
            throw new Error('Invalid blockedAt, must be a number > 0 or null');
        this.#blockedAt = blockedAt;
    }
    /**
     * Sides of the entity stopped by an obstacle during its last update {left, right, top, bottom} (read only):
     * bottom is true when the entity walks into a ground below it
     */
    get blocked(){
        return {...this.#blocked};
    }
    /**
     * Pull of the gravity on one axis, in pixels per frame² (needs physic): {y: 0.5} downward, {y: -0.5} upward,
     * {x: 0.5} to the right, {x: -0.5} to the left. Each update it adds to fallSpeed, then the entity moves by fallSpeed
     * toward the gravity, besides its velocity. null: no gravity.
     */
    get gravity(){
        return this.#gravity ? {[this.#gravity.axis]: this.#gravity.force} : null;
    }
    set gravity(gravity){
        if(gravity === null){ this.#gravity = null; return; }
        if(typeof gravity !== 'object' || Array.isArray(gravity)) throw new Error('Invalid gravity, must be {x} or {y} or null');
        const keys = Object.keys(gravity);
        if(keys.some((key)=>key !== 'x' && key !== 'y') || keys.some((key)=>typeof gravity[key] !== 'number' || !Number.isFinite(gravity[key])))
            throw new Error('Invalid gravity, must be {x} or {y} with a finite number, or null');
        const pulling = keys.filter((key)=>gravity[key] !== 0);
        if(pulling.length > 1) throw new Error('Invalid gravity, it pulls on one axis only: {x} or {y}');
        const axis = pulling[0];
        if(axis !== this.#gravity?.axis) this.#fallSpeed = 0;
        this.#gravity = axis ? {axis, force: gravity[axis]} : null;
    }
    /** Highest fall speed in pixels per frame (> 0), null: no limit */
    get maxFallSpeed(){
        return this.#maxFallSpeed;
    }
    set maxFallSpeed(speed){
        if(speed !== null && (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0))
            throw new Error('Invalid maxFallSpeed, must be a number > 0 or null');
        this.#maxFallSpeed = speed;
        if(speed !== null && this.#fallSpeed > speed) this.#fallSpeed = speed;
    }
    /**
     * Current speed along the gravity in pixels per frame: > 0 falling, < 0 going against it (see jump()).
     * Back to 0 when an obstacle stops the fall (or the jump).
     */
    get fallSpeed(){
        return this.#fallSpeed;
    }
    set fallSpeed(speed){
        if(typeof speed !== 'number' || !Number.isFinite(speed)) throw new Error('Invalid fallSpeed, must be a finite number');
        this.#fallSpeed = speed;
    }
    /**
     * True when the entity stands on an obstacle on the gravity side (an element or a tile map cell it is blocked by,
     * see blockedAt) during its last update: e.g. allow a jump only from the ground. False without gravity.
     */
    get grounded(){
        return this.#grounded === true;
    }
    /**
     * Callback called once when the entity lands (its fall is stopped by an obstacle): callback(entity, speed),
     * speed being the fall speed at the impact. Not called at the first update. Set null to remove it.
     */
    get onLand(){
        return this.#onLand;
    }
    set onLand(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onLand callback, must be a function or null');
        this.#onLand = callback || null;
    }
    /**
     * Callback called when the entity reaches the end of the way it follows: callback(entity). With a Path: at its end
     * (mode "once"), or at the end of each turn, each way ("loop", "pingpong"); also for the points of followPath and the
     * target of followField. It is called after the onArrive option given with the way. Set null to remove it.
     */
    get onArrive(){
        return this.#onArrive;
    }
    set onArrive(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onArrive callback, must be a function or null');
        this.#onArrive = callback || null;
    }
    /**
     * Behaviour of the entity: callback(entity), called at the start of each update, before the entity moves (a velocity
     * set here applies at once). Called while the entity is hidden too; with autoUpdate false only when update() is called.
     * An entity destroyed in it (entity.destroy()) neither moves nor is drawn in this frame. Set null to remove it.
     */
    get onUpdate(){
        return this.#onUpdate;
    }
    set onUpdate(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onUpdate callback, must be a function or null');
        this.#onUpdate = callback || null;
    }
    get acceleration(){
        return this.#acceleration;
    }
    get velocity(){
        return this.#velocity;
    }
    get currentAnimation(){
        return this.#currentAnimation;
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
    get autoUpdate(){
        return this.#autoUpdate;
    }
}

defineObjectMeta(Entity);

export  {Entity};
