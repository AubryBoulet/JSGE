import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName, exportAssigns, compact } from "./options.js";
import { normalizeAngle, checkOrigin, drawSprite } from "./rotation.js";

class GameElement {
    #sprite;
    #position;
    #scale;
    #flippedX = false;
    #flippedY = false;
    #angle = 0;
    #origin = null;
    #name = null;
    #onGravityContact;
    #onCollision;
    #scenes = new Set(); // Scenes in which this element has been placed
    static displayedElement = [];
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
     * @param {object} options.position - Position in the world {x,y} (default {x:0,y:0})
     * @param {number} options.scale - Scale of the sprite (default 1)
     * @param {boolean} options.flippedX - Draw the sprite flipped horizontally (default false)
     * @param {boolean} options.flippedY - Draw the sprite flipped vertically (default false)
     * @param {number} options.angle - Rotation in degrees, clockwise (default 0, see rotate())
     * @param {object} options.origin - Rotation origin {x,y} in frame pixels (default null: center of the frame)
     * @param {Function} options.onCollision - Called when an entity with physic collides with the element: onCollision(entity, element) (default null)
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
        applyOptions(element, options, ['flippedX', 'flippedY', 'origin', 'name'], 'GameElement',
            ['sprite', 'position', 'scale', 'onCollision', 'angle']);
        if (options.angle !== undefined) element.rotate(options.angle, { relative: false });

        if (assigns) {
            element.assign(assigns, {overwrite});
        }
        return element;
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
            position: {x: this.position.x, y: this.position.y},
            scale: this.scale,
            flippedX: this.flippedX,
            flippedY: this.flippedY,
            angle: this.angle,
            origin: this.origin,
            assigns: exportAssigns(this, 'GameElement'),
        });
    }
    static _addToDisplayedElement(element){
        if(!GameElement.displayedElement.includes(element))
            GameElement.displayedElement.push(element);
    }
    static _removeFromDisplayedElement(element){
        GameElement.displayedElement = GameElement.displayedElement.filter((elem)=>elem !== element)
    }
    // Called by Scene.add / Scene.remove to keep track of the scenes containing this element
    // An element stays in displayedElement as long as at least one scene contains it
    _addScene(scene){
        this.#scenes.add(scene);
        GameElement._addToDisplayedElement(this);
    }
    _removeScene(scene){
        this.#scenes.delete(scene);
        if(this.#scenes.size === 0)
            GameElement._removeFromDisplayedElement(this);
    }
    /**
     * Remove the element from every scene it was placed in
     * and from the static list of displayed elements.
     */
    destroy(){
        // Iterate over a copy: scene.remove() modifies #scenes
        [...this.#scenes].forEach((scene)=>scene.remove(this));
        this.#scenes.clear();
        GameElement._removeFromDisplayedElement(this);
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
        if(!(cam instanceof Camera)) throw new Error('Invalide camera object in ',cam);
        let width, height
        if(this.sprite.animate){
            throw new Error('GameElement cannot be animated');
        } else {
            width = this.#sprite.width;
            height = this.#sprite.height;
        }
        const dimension = {
            x: 0,
            y: 0,
            width: width,
            height: height
        };
        const position = {
            x: this.position.x,
            y: this.position.y,
            width: width* this.scale,
            height: height * this.scale
        }
        this.#drawElement(cam,dimension,position);
    }
    #drawElement(camera,dimension,position) {
        drawSprite(camera, this, dimension, position);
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
        this.#sprite = sprite;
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
    set onGravityContact(callback){
        if(typeof callback !== 'function')
            throw new Error('Invalid callback, must be a function');
        this.#onGravityContact=callback;
    }
    /**
     * Callback called at each update of an entity (with physic enabled) colliding with this element,
     * while the element is visible by a camera: callback(entity, element). Set null to remove it.
     */
    set onCollision(callback){
        if(callback !== null && callback !== undefined && typeof callback !== 'function')
            throw new Error('Invalid onCollision callback, must be a function or null');
        this.#onCollision = callback || null;
    }

    // Getters
    get sprite() {
        return this.#sprite;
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
    get onGravityContact(){
        return this.#onGravityContact;
    }
    get onCollision(){
        return this.#onCollision;
    }
    // True while the element is placed in at least one scene
    get _inScene(){
        return this.#scenes.size > 0;
    }
}

export  {GameElement};