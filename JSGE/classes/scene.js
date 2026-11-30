import { Element } from "./element.js";

class Scene {
    #elements
    #maxZorder=0;
    constructor(){
        this.#elements=[];
    }
    add(elem,zOrder=0){
        if(this.#elements.some((el)=>el.el === elem)){
            console.warn('Scene.add: element already in this scene, ignored. Use zOrder() to change its zOrder.', elem);
            return;
        }
        this.#elements.push({el:elem,zOrder:zOrder});
        if(elem instanceof Element)
            elem._addScene(this);
        if(zOrder<this.#maxZorder){
            this.#elements.sort((a,b)=>a.zOrder-b.zOrder);
        } else {
            this.#maxZorder = zOrder;
        }
    }
    addArray(elems,zOrder=0){
        if(!Array.isArray(elems)) throw new Error('Invalid elements, must be an array of Element !');
        elems.forEach((elem) => {
            this.add(elem,zOrder);
        });
    }
    remove(elem){
        this.#elements=this.#elements.filter((el)=>el.el !== elem);
        if(elem instanceof Element)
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

}

export { Scene}