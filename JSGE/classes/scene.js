import { Element } from "./element.js";

class Scene {
    #elements
    #maxZorder=0;
    constructor(){
        this.#elements=[];
    }
    add(elem,zOrder=0){
        this.#elements.push({el:elem,zOrder:zOrder});
        if(elem instanceof Element)
            Element._addToDisplayedElement(elem);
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
            Element._removeFromDisplayedElement(elem);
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