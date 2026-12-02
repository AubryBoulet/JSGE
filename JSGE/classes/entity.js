import {Sprite} from './sprites.js'
import {Camera} from './camera.js'
import {GameElement} from './element.js'
import { applyOptions, checkOptions, checkName, exportAssigns, compact } from "./options.js";
import { normalizeAngle, checkOrigin, moveBox, drawSprite } from "./rotation.js";
class Entity {
    #sprite;
    #position;
    #scale;
    #physic;
    #physics = [];
    #gravity=0;
    #gravityAcceleration=0;
    #acceleration = 0;
    #velocity={x:0,y:0};
    #currentAnimation = undefined;
    #currentAcceleration = 0;
    #currentGravity=0;
    #cliped;
    #flippedX = false;
    #flippedY = false;
    #angle = 0;
    #origin = null;
    #autoUpdate = true;
    #name = null;
    #gravityWarned = false; // Avoid logging the "no animation" gravity warning every frame
    #cameras = new Map(); // Cameras drawing this entity -> camera frameId of the last draw (elements collisions are limited to these cameras)
    static jsonType = 'Entity'; // Type written in the exported scenes
    // Use Entity.create()
    constructor({sprite,position={x:0,y:0},scale=1,physic=false,gravity=0,gravityAcceleration=1,acceleration={x:0,y:0},velocity={x:0,y:0}}){
        this.sprite = sprite;
        this.position = position;
        this.scale = scale;
        this.physic = physic;
        this.gravity = gravity;
        this.acceleration = acceleration;
        this.velocity = velocity;
        this.#currentAcceleration = 0;
        this.#cliped = undefined;
        this.#gravityAcceleration=gravityAcceleration;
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
     * @param {number} options.gravity - Maximum falling speed, 0 to disable (default 0)
     * @param {number} options.gravityAcceleration - Falling speed added on each frame (default 1)
     * @param {object} options.acceleration - Acceleration {x,y} (default {x:0,y:0})
     * @param {object} options.velocity - Velocity {x,y} in pixels per frame (default {x:0,y:0})
     * @param {string} options.currentAnimation - Name of the animation to play (animated sprite only, default none)
     * @param {number} options.angle - Rotation in degrees, clockwise (default 0, see rotate())
     * @param {object} options.origin - Rotation origin {x,y} in frame pixels (default null: center of the frame)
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
        applyOptions(entity, options, ['currentAnimation', 'flippedX', 'flippedY', 'origin', 'autoUpdate', 'name'], 'Entity',
            ['sprite', 'position', 'scale', 'physic', 'gravity', 'gravityAcceleration', 'acceleration', 'velocity', 'angle']);
        if (options.angle !== undefined) entity.rotate(options.angle, { relative: false });

        if (assigns) {
            entity.assign(assigns, {overwrite});
        }
        return entity;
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
            gravity: this.gravity,
            gravityAcceleration: this.gravityAcceleration,
            acceleration: copy(this.acceleration),
            velocity: copy(this.velocity),
            currentAnimation: this.currentAnimation?.animationName,
            flippedX: this.flippedX,
            flippedY: this.flippedY,
            angle: this.angle,
            origin: this.origin,
            autoUpdate: this.autoUpdate,
            assigns: exportAssigns(this, 'Entity'),
        });
    }
    // Public methodes
    draw(cam,zOrder=0){
        cam._addToDrawList(this,zOrder);
    }
    resetAcceleration(){
        this.#currentAcceleration = 0;
    }
    addColisionWithEntity(entity,onCollision){
        if(!(entity instanceof Entity)) throw new Error('Invalid entity !');
        if(typeof onCollision !== "function" ) throw new Error('Invalid collision, must be a function !');
        this.#physics.push({entity:entity,onCollision:onCollision});
    }
    addColisionWithArrayOfEntities(entities,onCollision){
        if(!Array.isArray(entities)) throw new Error('Invalid entities, must be an array of Entity !');
        if(typeof onCollision !== "function" ) throw new Error('Invalid collision, must be a function !');
        entities.forEach((entity) => {
            this.addColisionWithEntity(entity,onCollision);
        });
    }
    removeColisionWithEntity(entity){
        if(!(entity instanceof Entity)) throw new Error('Invalid entity !');
        this.#physics = this.#physics.filter((elem) => elem.entity !== entity);
    }
    update() {
        if(this.sprite.animate && !this.currentAnimation) throw new Error('You must set a currentAnimation first')
        this.#updatePositionX();
        this.#updatePositionY();
        if(this.sprite.animate) this.#updateAnimationFrame();
        if(this.physic){
            this.#checkEntityCollision();
            this.#checkElementCollision();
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
        if(!(cam instanceof Camera)) throw new Error('Invalide camera object in ',cam);
        this.#cameras.set(cam, cam._frameId);
        if(this.#autoUpdate)
            this.update();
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
    #updatePositionX(){
        if(this.velocity.x === 0 || typeof this.velocity.x !== "number"){
            return
        }
        if(this.acceleration.x && (this.#currentAcceleration < Math.abs(this.velocity.x))){
            this.#currentAcceleration += this.acceleration.x;
            if(this.#currentAcceleration > Math.abs(this.velocity.x)) this.#currentAcceleration = Math.abs(this.velocity.x);
            if(this.velocity.x > 0){
                this.position.x += this.#currentAcceleration;
            } else {
                this.position.x -= this.#currentAcceleration;
            }
        } else {
            this.position.x += this.velocity.x
        }
    }
    #updatePositionY(){
        if((this.velocity.y === 0 && !this.#gravity) || typeof this.velocity.y !== "number"){
            return
        }
        if(this.acceleration.y && this.#currentAcceleration < Math.abs(this.velocity.y)){
            this.#currentAcceleration += this.acceleration.y;
            if(this.#currentAcceleration > Math.abs(this.velocity.y)) this.#currentAcceleration = Math.abs(this.velocity.y);
            if(this.velocity.y > 0){
                this.position.y += this.#currentAcceleration;
            } else {
                this.position.y -= this.#currentAcceleration;
            }
        } else {
            this.position.y += this.velocity.y
        }
        if(this.gravity && !this.#currentAnimation){ // TODO: gravity system to be reworked, it currently relies on animation hitboxes
            if(!this.#gravityWarned){
                console.warn('Gravity ignored: the entity has no currentAnimation (gravity only works with animated entities for now).', this);
                this.#gravityWarned = true;
            }
        } else if(this.gravity){
            //Check if colision with element
            let colide = false;
            GameElement.displayedElement.forEach((elem)=>{
                if(this.position.x+this.#currentAnimation.frameHitBox.startWidth * this.scale < elem.position.x+elem.sprite.width*elem.scale &&
                    this.position.x+this.#currentAnimation.frameHitBox.endWidth * this.scale > elem.position.x
                ){
                    if(this.position.y+this.#currentAnimation.frameHitBox.endHeight * this.scale >= elem.position.y){
                        if(this.#currentGravity){
                            this.position.y = elem.position.y - this.currentAnimation.frameHitBox.endHeight * this.scale
                            this.#currentGravity = 0
                            if(this.#velocity.y) this.#velocity.y = 0;
                        }
                        colide = true;
                        if(typeof elem.onGravityContact === 'function'){
                            elem.onGravityContact(elem,this);
                        }
                    }
                }
            })
            if(colide === false){
                if(this.#velocity.y){
                    if(this.#velocity.y < 0){
                        this.#velocity.y += this.#currentGravity
                        if(this.#velocity.y >0){
                            this.#velocity.y = 0;
                            this.#currentGravity = 0;
                        }
                    }
                }else {
                    this.position.y+= this.#currentGravity;
                }
                this.#currentGravity+=this.#gravityAcceleration
                if(this.#currentGravity > this.#gravity)
                    this.#currentGravity = this.#gravity;
            }
        }
    }
    #checkEntityCollision(){
        this.physics.forEach(elem => {
            const el = elem.entity
            const onCollision = elem.onCollision
            if(!(el instanceof Entity) && !(el instanceof GameElement)) {console.error('Invalid physics object'); return};
            // Check if the entity is colliding with another entity or element
            if(Entity.#isColliding(this, el)) {
                // Collision detected!
                if(onCollision && typeof onCollision === 'function') {
                    onCollision(el);
                }
            }
        })
    }
    // Check the collision with the elements (having an onCollision callback) visible by the cameras drawing this entity
    #checkElementCollision(){
        const tested = new Set(); // An element can be visible by several cameras
        this.#cameras.forEach((frameId, cam)=>{
            // Forget the cameras that stopped drawing this entity (current or previous frame only) or were deleted
            if(cam._frameId - frameId > 1 || !Camera.cameras.includes(cam)){
                this.#cameras.delete(cam);
                return;
            }
            cam._visibleElements.forEach((elem)=>{
                if(tested.has(elem)) return;
                tested.add(elem);
                if(!elem.onCollision || !elem._inScene) return; // No callback or removed from its scenes during this frame
                if(Entity.#isColliding(this, elem))
                    elem.onCollision(this, elem);
            });
        });
    }
    // Hitbox in world coordinates: the current animation hitbox if any, the whole sprite otherwise,
    // moved by the rotation (see rotation.js)
    static #hitBox(obj){
        const anim = obj.currentAnimation;
        return moveBox(obj, {
            left: obj.position.x + (anim ? anim.frameHitBox.startWidth * obj.scale : 0),
            right: obj.position.x + (anim ? anim.frameHitBox.endWidth * obj.scale : obj.sprite.width * obj.scale),
            top: obj.position.y + (anim ? anim.frameHitBox.startHeight * obj.scale : 0),
            bottom: obj.position.y + (anim ? anim.frameHitBox.endHeight * obj.scale : obj.sprite.height * obj.scale)
        });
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
    set sprite(sprite){
        if(!(sprite instanceof Sprite)){
            throw new Error('Invalide sprite');
        }
        this.#sprite = sprite;
    }
    set position(position){
        if(!(position instanceof Object) || !('x' in position) || !('y' in position)) {
            throw new Error("Invalid dimensions object, position must be {x, y}");
        }
        this.#position=position;
    }
    set scale(scale){
        this.#scale=scale;
    }
    set physic(physic){
        this.#physic = physic;
    }
    set physics(physics){
        this.#physics = physics;
    }
    set gravity(gravity){
        this.#gravity = gravity;
    }
    set gravityAcceleration(acceleration){
        this.#gravityAcceleration=acceleration;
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
        if(velocity.y !==0)
            this.#currentGravity=0;
        this.#velocity = velocity;
    }
    set currentAnimation(animationName) {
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
    get physics(){
        return this.#physics;
    }
    get gravity(){
        return this.#gravity;
    }
    get gravityAcceleration(){
        return this.#gravityAcceleration;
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

export  {Entity};