import { GameElement } from "./element.js";
import { applyOptions, checkOptions, checkName } from "./options.js";

class Scene {
    #elements
    #maxZorder=0;
    #name = null;
    // Use Scene.create()
    constructor(){
        this.#elements=[];
    }
    /**
     * Create a scene: a list of objects (elements, entities, gadgets, particle emitters...) drawn together
     * @param {object} options
     * @param {string} options.name - Name of the scene (default null)
     * @returns {Scene}
     */
    static create(options){
        options = checkOptions(options, 'Scene');
        return applyOptions(new Scene(), options, ['name'], 'Scene');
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
     * {name, objects:[{type, zOrder, ...object.toJSON()}]}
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
        return {name: this.name, objects};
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
    draw(cam){
        cam._addToDrawScene(this.#elements);
    }
    set name(name){
        this.#name = checkName(name);
    }
    get name(){
        return this.#name;
    }
    // Objects of the scene with their zOrder, in drawing order (internal use: export)
    get _items(){
        return this.#elements.map(({el, zOrder}) => ({el, zOrder}));
    }

}

export { Scene}