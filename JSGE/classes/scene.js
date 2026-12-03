import { GameElement } from "./element.js";
import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName } from "./options.js";

function checkCallback(callback, name){
    if(callback !== null && typeof callback !== 'function')
        throw new Error(`Invalid ${name}, must be a function or null`);
    return callback;
}

class Scene {
    #elements
    #maxZorder=0;
    #name = null;
    #camera = null;
    #script = null;
    #onEnter = null;
    #onLeave = null;
    #onUpdate = null;
    // Use Scene.create()
    constructor(){
        this.#elements=[];
    }
    /**
     * Create a scene: a list of objects (elements, entities, gadgets, particle emitters...) drawn together
     * @param {object} options
     * @param {string} options.name - Name of the scene (default null)
     * @param {Camera} options.camera - Camera the scene is drawn in by draw() without argument (default null)
     * @param {string} options.script - Path of the scene script module (default null). Not used by the engine:
     *   kept for the visual editor, which imports it in the generated code.
     * @param {Function} options.onEnter - Called when the scene becomes the current scene of its project
     *   (Project.goTo): onEnter(scene, previousScene), previousScene being null at the start of the game (default null)
     * @param {Function} options.onLeave - Called when another scene becomes the current scene (Project.goTo):
     *   onLeave(scene, nextScene) (default null)
     * @param {Function} options.onUpdate - Called on each frame of the camera drawing the scene, after the camera
     *   onUpdate and before the drawing: onUpdate(scene) (default null)
     * @returns {Scene}
     */
    static create(options){
        options = checkOptions(options, 'Scene');
        return applyOptions(new Scene(), options, ['name', 'camera', 'script', 'onEnter', 'onLeave', 'onUpdate'], 'Scene');
    }
    /**
     * Get the first object of the scene having this name
     * @param {string} name
     * @returns {object|null}
     */
    get(name){
        if(typeof name !== 'string') return null;
        const item = this.#elements.find((el)=>el.el.name === name);
        return item ? item.el : null;
    }
    /**
     * Export the scene: its name and its objects, each one with its type and zOrder:
     * {name, camera, script, objects:[{type, zOrder, ...object.toJSON()}]}, camera being the camera name.
     * The callbacks (onEnter...) are not exported here, they are handled by Project.
     * Objects that cannot be exported (no toJSON / jsonType) are skipped with a warning.
     * @returns {object}
     */
    toJSON(){
        const objects = [];
        this.#elements.forEach(({el, zOrder}) => {
            const type = el?.constructor?.jsonType;
            if(typeof type !== 'string' || typeof el.toJSON !== 'function'){
                console.warn('[JSGE] Scene.toJSON: object cannot be exported, ignored', el);
                return;
            }
            objects.push({type, zOrder, ...el.toJSON()});
        });
        return {name: this.name, camera: this.#camera?.name ?? null, script: this.#script, objects};
    }
    add(elem,zOrder=0){
        if(this.#elements.some((el)=>el.el === elem)){
            console.warn('Scene.add: element already in this scene, ignored. Use zOrder() to change its zOrder.', elem);
            return;
        }
        this.#elements.push({el:elem,zOrder:zOrder});
        if(elem instanceof GameElement)
            elem._addScene(this);
        if(zOrder<this.#maxZorder){
            this.#elements.sort((a,b)=>a.zOrder-b.zOrder);
        } else {
            this.#maxZorder = zOrder;
        }
    }
    addArray(elems,zOrder=0){
        if(!Array.isArray(elems)) throw new Error('Invalid elements, must be an array of GameElement !');
        elems.forEach((elem) => {
            this.add(elem,zOrder);
        });
    }
    remove(elem){
        this.#elements=this.#elements.filter((el)=>el.el !== elem);
        if(elem instanceof GameElement)
            elem._removeScene(this);
    }
    zOrder(elem,zOrder){
        const index = this.#elements.findIndex((el)=>el.el === elem);
        if(index !== -1){
            this.#elements[index].zOrder = zOrder;
            this.#elements.sort((a,b)=>a.zOrder-b.zOrder);
            if(zOrder > this.#maxZorder) this.#maxZorder = zOrder;
        } else {
            console.warn("unable to change zOrder of element " + elem +", not found.")
        }
    }
    /**
     * Draw the scene in a camera
     * @param {Camera} cam - Camera to draw in (default: the scene camera)
     */
    draw(cam = this.#camera){
        if(!cam) throw new Error('Scene.draw: no camera, give one to draw() or set the camera option of the scene');
        cam._addToDrawScene(this.#elements, this);
    }
    // Called by the camera on each of its frames (internal use)
    _update(){
        if(this.#onUpdate) this.#onUpdate(this);
    }
    // Called by Project.goTo (internal use)
    _enter(previousScene){
        if(this.#onEnter) this.#onEnter(this, previousScene);
    }
    _leave(nextScene){
        if(this.#onLeave) this.#onLeave(this, nextScene);
    }
    set name(name){
        this.#name = checkName(name);
    }
    get name(){
        return this.#name;
    }
    set camera(camera){
        if(camera !== null && !(camera instanceof Camera))
            throw new Error('Invalid camera, must be a Camera or null');
        this.#camera = camera;
    }
    get camera(){
        return this.#camera;
    }
    set script(script){
        if(script !== null && typeof script !== 'string')
            throw new Error('Invalid script, must be a string (path of the script module) or null');
        this.#script = script;
    }
    get script(){
        return this.#script;
    }
    set onEnter(callback){ this.#onEnter = checkCallback(callback, 'onEnter'); }
    get onEnter(){ return this.#onEnter; }
    set onLeave(callback){ this.#onLeave = checkCallback(callback, 'onLeave'); }
    get onLeave(){ return this.#onLeave; }
    set onUpdate(callback){ this.#onUpdate = checkCallback(callback, 'onUpdate'); }
    get onUpdate(){ return this.#onUpdate; }
    // Objects of the scene with their zOrder, in drawing order (internal use: export)
    get _items(){
        return this.#elements.map(({el, zOrder}) => ({el, zOrder}));
    }

}

export { Scene}