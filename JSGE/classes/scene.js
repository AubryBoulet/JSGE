import { GameElement } from "./element.js";
import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName } from "./options.js";

class Scene {
    #elements
    #maxZorder=0;
    #name = null;
    #camera = null;
    #script = null;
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
     * @returns {Scene}
     */
    static create(options){
        options = checkOptions(options, 'Scene');
        return applyOptions(new Scene(), options, ['name', 'camera', 'script'], 'Scene');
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
     * {name, camera, script, objects:[{type, zOrder, ...object.toJSON()}]}, camera being the camera name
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
        cam._addToDrawScene(this.#elements);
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
    // Objects of the scene with their zOrder, in drawing order (internal use: export)
    get _items(){
        return this.#elements.map(({el, zOrder}) => ({el, zOrder}));
    }

}

export { Scene}