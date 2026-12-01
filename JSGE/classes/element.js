import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName } from "./options.js";

class GameElement {
    #sprite;
    #position;
    #scale;
    #flippedX = false;
    #flippedY = false;
    #name = null;
    #onGravityContact;
    #onCollision;
    #scenes = new Set(); // Scenes in which this element has been placed
    static displayedElement = [];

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
        applyOptions(element, options, ['flippedX', 'flippedY', 'name'], 'GameElement',
            ['sprite', 'position', 'scale', 'onCollision']);

        if (assigns) {
            element.assign(assigns, {overwrite});
        }
        return element;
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
        if(!camera._isInView(position.x, position.y, position.width, position.height))
            return
        const ctx = camera.cameraCtx
        let scaleX =1, scaleY =1;
        if(this.flippedX || this.flippedY){
            if(this.flippedX) {scaleX = -1;position.x = -position.x;position.width = -position.width}
            if(this.flippedY) {scaleY = -1;position.y = -position.y;position.height = -position.height}
            ctx.save();
            ctx.scale(scaleX,scaleY);
        }
        ctx.drawImage(this.sprite.image,
            dimension.x,dimension.y,dimension.width,dimension.height,
            position.x,position.y,position.width,position.height
        )
        if(this.flippedX || this.flippedY){
            ctx.restore();
        }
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