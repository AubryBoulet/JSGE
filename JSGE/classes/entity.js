import {Sprite} from './sprites.js'
import {Camera} from './camera.js'
import {GameElement} from './element.js'
import { applyOptions, checkOptions, checkName, exportAssigns, compact, copyState, cloneState, checkGroup, deprecate, defineObjectMeta, checkOneWay } from "./options.js";
import { normalizeAngle, checkOrigin, moveBox, drawSprite } from "./rotation.js";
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
    #blockers = new Set(); // Elements that stopped the entity during the last update (their onCollision is called)
    #blockingEntities = new Set(); // Entities that stopped this one during its last update (count as a collision)
    #elevation = null; // Height of the entity for the other entities (see blockedAt), null: blocks no entity
    #plane = 0; // Entities block each other only on the same plane
    #oneWay = null; // Side the entity blocks the other entities from (see elevation), null: every side
    #dropping = []; // One-way obstacles ignored after dropThrough() until the entity leaves them: {owner, cell, rect}
    #visible = true; // false: updated but not drawn
    #opacity = 1;
    #gravity = null; // {axis, force}: pull added each update to #fallSpeed, null: no gravity
    #maxFallSpeed = null; // Highest #fallSpeed, null: no limit
    #fallSpeed = 0; // Speed along the gravity (pixels per frame, < 0 against it: jump)
    #grounded = null; // Stopped on the gravity side during the last update, null before the first update
    #onLand = null;
    #onUpdate = null;
    #group = null; // Kind of object ("slime", "coin"...): the entities list the groups they collide with
    #collidesWith = []; // Groups of the entities and elements this one collides with (onCollision)
    #onCollision = null;
    #destroyed = false; // destroy() removed it from its scenes: stops its update and drawing until it is added again
    #scenes = new Set(); // Scenes in which this entity has been placed
    #cameras = new Map(); // Cameras drawing this entity -> camera frameId of the last draw (elements collisions are limited to these cameras)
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
     * @param {string} options.oneWay - With elevation, the entity blocks the other entities only from this side: "top"
     *   (a platform crossed from below), "bottom", "left" or "right" (default null: every side, see GameElement oneWay)
     * @param {object} options.gravity - Pull on one axis, in pixels per frame², e.g. {y: 0.5} downward, {x: -0.5} to the left
     *   (default null: no gravity, needs physic, see gravity)
     * @param {number} options.maxFallSpeed - Highest fall speed in pixels per frame (default null: no limit)
     * @param {Function} options.onLand - Called when the entity lands on an obstacle: onLand(entity, speed) (default null)
     * @param {string} options.group - Kind of object, e.g. "slime" (default null, see group)
     * @param {string[]} options.collidesWith - Groups of the entities and elements it collides with, e.g. ["slime", "coin"]
     *   (default [], needs physic, see collidesWith)
     * @param {Function} options.onCollision - Called while the entity touches an object of these groups: onCollision(entity, other) (default null)
     * @param {Function} options.onUpdate - Behaviour of the entity, called at the start of each update (before it moves):
     *   onUpdate(entity) (default null, see onUpdate)
     * @param {object} options.acceleration - Acceleration {x,y} (default {x:0,y:0})
     * @param {object} options.velocity - Velocity {x,y} in pixels per frame (default {x:0,y:0})
     * @param {string} options.currentAnimation - Name of the animation to play (animated sprite only, default none)
     * @param {number} options.angle - Rotation in degrees, clockwise (default 0, see rotate())
     * @param {object} options.origin - Rotation origin {x,y} in frame pixels (default null: center of the frame)
     * @param {boolean} options.visible - Draw the entity (default true). Hidden, it is still updated (moves, collisions)
     * @param {number} options.opacity - Opacity from 0 to 1 (default 1)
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
        applyOptions(entity, options, ['currentAnimation', 'flippedX', 'flippedY', 'origin', 'autoUpdate', 'visible', 'opacity', 'blockedAt', 'elevation', 'plane', 'oneWay', 'gravity', 'maxFallSpeed', 'onLand', 'onUpdate', 'group', 'collidesWith', 'onCollision', 'script', 'name'], 'Entity',
            ['sprite', 'position', 'scale', 'physic', 'acceleration', 'velocity', 'angle']);
        if (options.angle !== undefined) entity.rotate(options.angle, { relative: false });

        if (assigns) {
            entity.assign(assigns, {overwrite});
        }
        return entity;
    }
    /**
     * Copy of the entity, added to no scene (scene.add(copy)). It gets the options of the entity (sprite shared,
     * position, physics, velocity...), its callbacks (onUpdate, onLand), its name and a deep copy of its state (the
     * properties added with assign(): plain objects and arrays are copied, functions, entities, sprites... are kept).
     * It starts afresh: fall speed 0, nothing blocked, acceleration ramp from zero, current animation from its first
     * picture. The collisions registered with addColisionWithEntity are not copied.
     * @param {object} options - Options of Entity.create() replacing the copied ones, e.g. {position: {x, y}}
     * @param {Array} assigns - Objects whose properties replace the copied state (no warning), e.g. [{life: 10}]
     * @returns {Entity}
     */
    clone(options, assigns){
        options = checkOptions(options, 'Entity');
        const base = {
            sprite: this.sprite, name: this.name, position: {x: this.position.x, y: this.position.y}, scale: this.scale,
            physic: this.physic, blockedAt: this.blockedAt, elevation: this.elevation, plane: this.plane, oneWay: this.oneWay,
            gravity: copyState(this.gravity), maxFallSpeed: this.maxFallSpeed, acceleration: copyState(this.acceleration),
            velocity: copyState(this.velocity), currentAnimation: this.currentAnimation?.animationName,
            flippedX: this.flippedX, flippedY: this.flippedY, angle: this.angle, origin: copyState(this.origin),
            autoUpdate: this.autoUpdate, visible: this.visible, opacity: this.opacity, onLand: this.onLand, onUpdate: this.onUpdate,
            group: this.group, collidesWith: [...this.collidesWith], onCollision: this.onCollision, script: this.script,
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
            group: this.group,
            collidesWith: this.collidesWith.length ? [...this.collidesWith] : undefined,
            assigns: exportAssigns(this, 'Entity'),
        });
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
        if(!this.physic || this.#blockedAt === null) return false;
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
        if(this.#onUpdate){
            this.#onUpdate(this);
            if(this.#destroyed) return; // Destroyed by its own behaviour: no move this frame
        }
        if(this.sprite.animate && !this.currentAnimation) throw new Error('You must set a currentAnimation first')
        this.#blocked = {left: false, right: false, top: false, bottom: false};
        this.#blockers.clear();
        this.#blockingEntities.clear();
        this.#forgetCameras();
        this.#move('x', this.#delta('x'));
        this.#move('y', this.#delta('y'));
        this.#fall();
        this.#updateDropping();
        if(this.sprite.animate) this.#updateAnimationFrame();
        this.#movedInGrids();
        if(this.physic){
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
    _processDraw(cam){
        if(!(cam instanceof Camera)) throw new Error('Invalid camera object');
        if(this.#destroyed) return; // Destroyed during this frame: the camera still holds it
        this.#cameras.set(cam, cam._frameId);
        if(this.#autoUpdate)
            this.update();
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
        if(!this.physic || !this.#gravity){
            this.#grounded = false;
            return;
        }
        const {axis, force} = this.#gravity;
        this.#fallSpeed += Math.abs(force);
        if(this.#maxFallSpeed !== null && this.#fallSpeed > this.#maxFallSpeed) this.#fallSpeed = this.#maxFallSpeed;
        const speed = this.#fallSpeed;
        const blocked = this.#move(axis, Math.sign(force) * speed);
        const wasGrounded = this.#grounded;
        this.#grounded = blocked && speed > 0;
        if(blocked) this.#fallSpeed = 0; // Landed, or bumped into a ceiling during a jump
        if(this.#grounded && wasGrounded === false && this.#onLand) this.#onLand(this, speed);
    }
    // Move on an axis, stopped against the first obstacle on the way when the entity is blocked (see blockedAt):
    // elements and tile map cells of elevation >= blockedAt, in the scenes of the cameras drawing the entity.
    // The whole way is checked (no step): a fast entity does not go through a thin wall.
    // Return true when an obstacle stopped the entity.
    #move(axis, delta){
        if(!delta) return false;
        if(!this.physic || this.#blockedAt === null){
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
        let allowed = delta, blocked = false;
        const blockers = [];
        // Side of the obstacles the entity runs into: a one-way obstacle blocks only from its side
        const facing = axis === 'x' ? (forward ? 'left' : 'right') : (forward ? 'top' : 'bottom');
        const stop = (obstacle, owner, oneWay, cell) => {
            if(oneWay && (oneWay !== facing || this.#isDropping(owner, cell))) return;
            if(!(obstacle[crossStart] < box[crossEnd] && obstacle[crossEnd] > box[crossStart])) return; // Not on the way
            // Only the obstacles ahead: an entity already inside an obstacle can move out of it
            const distance = forward ? obstacle[start] - front : obstacle[end] - front;
            if(forward ? distance < -EPSILON || distance > allowed : distance > EPSILON || distance < allowed) return;
            const clamped = forward ? Math.max(0, distance) : Math.min(0, distance);
            if(clamped !== allowed) blockers.length = 0;
            allowed = clamped;
            blocked = true;
            if(owner instanceof Entity || owner instanceof GameElement) blockers.push(owner);
        };
        this.#eachObstacle(sweep, stop);
        this.position[axis] += allowed;
        if(blocked){
            this.#blocked[axis === 'x' ? (forward ? 'right' : 'left') : (forward ? 'bottom' : 'top')] = true;
            blockers.forEach((owner)=>(owner instanceof Entity ? this.#blockingEntities : this.#blockers).add(owner));
        }
        return blocked;
    }
    // Call fn(rect, owner, oneWay, cell) for each obstacle blocking this entity (see blockedAt) in the scenes of the cameras
    // drawing it: elements and entities (rect: their hitbox, cell undefined), and the tile map cells overlapping an area
    // (owner: the map, cell: the index of the cell)
    #eachObstacle(area, fn){
        const seen = new Set(); // An object can be in the scenes of several cameras
        this.#cameras.forEach((frameId, cam)=>{
            cam._obstacles.forEach((obstacle)=>{
                if(seen.has(obstacle)) return;
                seen.add(obstacle);
                if(obstacle instanceof GameElement){
                    if(obstacle.elevation < this.#blockedAt || !obstacle._inScene) return;
                    if(obstacle.plane !== null && obstacle.plane !== this.#plane) return;
                    fn(Entity.#hitBox(obstacle), obstacle, obstacle.oneWay, undefined);
                } else if(obstacle instanceof Entity){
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
            // Check if the entity is colliding with another entity or element (an entity blocking the other one touches it)
            if(Entity.#isColliding(this, el) || (el instanceof Entity && (this.#blockingEntities.has(el) || el.#blockingEntities.has(this)))) {
                // Collision detected!
                if(onCollision && typeof onCollision === 'function') {
                    onCollision(el);
                }
            }
        })
    }
    // Its place in the spatial grids of the cameras (see Camera._groupCandidates), after it moved
    #movedInGrids(){
        if(typeof this.group !== 'string') return;
        for(const [cam] of this.#cameras) cam._objectMoved(this);
    }
    // onCollision with the entities and elements of the groups in collidesWith, in the scenes drawn by the cameras
    // drawing this entity: overlapping, or one stopping the other
    #checkGroupCollision(){
        if(!this.#onCollision || !this.#collidesWith.length) return;
        const tested = new Set([this]); // An object can be in the scenes of several cameras
        // Objects near it (1 pixel around: an entity stopped by another one touches it), see Camera._groupCandidates
        const near = () => {
            const box = Entity.#hitBox(this);
            return { left: box.left - 1, right: box.right + 1, top: box.top - 1, bottom: box.bottom + 1 };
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
                    const touching = Entity.#isColliding(this, other) || (other instanceof Entity
                        ? this.#blockingEntities.has(other) || other.#blockingEntities.has(this)
                        : this.#blockers.has(other));
                    if(!touching) continue;
                    this.#onCollision(this, other);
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
        const touch = (elem)=>{
            if(tested.has(elem)) return;
            tested.add(elem);
            if(!elem.onCollision || !elem._inScene) return; // No callback or removed from its scenes during this frame
            elem.onCollision(this, elem);
        };
        this.#cameras.forEach((frameId, cam)=>{
            cam._visibleElements.forEach((elem)=>{
                if(Entity.#isColliding(this, elem) || this.#blockers.has(elem)) touch(elem);
            });
        });
        this.#blockers.forEach(touch); // Out of the view
    }
    // Hitbox in world coordinates: the current animation hitbox if any, the tile of an element, the whole sprite
    // otherwise, moved by the rotation (see rotation.js)
    static #hitBox(obj){
        const anim = obj.currentAnimation;
        const size = obj._frame ?? obj.sprite; // GameElement: its tile or its whole sprite
        return moveBox(obj, {
            left: obj.position.x + (anim ? anim.frameHitBox.startWidth * obj.scale : 0),
            right: obj.position.x + (anim ? anim.frameHitBox.endWidth * obj.scale : size.width * obj.scale),
            top: obj.position.y + (anim ? anim.frameHitBox.startHeight * obj.scale : 0),
            bottom: obj.position.y + (anim ? anim.frameHitBox.endHeight * obj.scale : size.height * obj.scale)
        });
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
    static #isColliding(a, b){
        const A = Entity.#hitBox(a), B = Entity.#hitBox(b);
        return A.left < B.right && A.right > B.left && A.top < B.bottom && A.bottom > B.top;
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
     * Groups of the entities and elements this entity collides with (array of strings, needs physic): onCollision(entity, other)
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
    /** Called while the entity touches an object of the groups of collidesWith: callback(entity, other). null to remove it */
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
    /** Opacity from 0 (transparent) to 1 (default 1) */
    get opacity(){
        return this.#opacity;
    }
    set opacity(opacity){
        if(typeof opacity !== 'number' || !(opacity >= 0 && opacity <= 1)) throw new Error('Invalid opacity, must be a number from 0 to 1');
        this.#opacity = opacity;
    }
    get blockedAt(){
        return this.#blockedAt;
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