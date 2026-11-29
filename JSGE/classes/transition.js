import { Bezier } from "./bezier.js";
class Transition {
    #id;
    #duration;
    #timingFunction;
    #startTime;
	#initialValue;
	#targetValue;
    #callback;
    #delay;
    #endCallback; // Callback executed when the animation is finished
    #boundAutoUpdate = () =>this.#autoUpdate();
    static #transitions = [];
    static #idCount=0;
    static #running=false;
    constructor(duration,timingFunction,delay, initialValue, targetValue, callback,endCallback) {
        this.#id = Transition.#idCount;
        Transition.#idCount++;
        this.#duration = duration;
        this.#timingFunction = timingFunction;
        this.#initialValue = initialValue;
        this.#targetValue = targetValue;
        this.#callback = callback;
        this.#startTime = performance.now()+delay;
        this.#endCallback = endCallback;
        this.#delay = delay;
        Transition.#transitions.push(this);
        if(Transition.#running === false)
            this.#autoUpdate()
    }

    static create(args){
        const [initialValue, targetValue, timingFunction="linear", callback = ()=>{}, duration=1, delay=0,endCallback = ()=>{}] = args;
        if(typeof timingFunction !== 'string' && typeof timingFunction !== 'function')
            throw new Error('Invalid timingFunction type, must be a string or a function.')
        if(typeof timingFunction === 'string' && typeof Bezier[timingFunction] !== 'function')
            throw new Error(`Invalid timingFunction, ${timingFunction} does not exist`)
        const transition = new Transition(duration*1000,timingFunction,delay*1000,initialValue,targetValue-initialValue,callback,endCallback)
        return transition.#id;
    }

    static delete(transition){ // Cancel one transition
        Transition.#transitions = Transition.#transitions.filter((transi)=>transi.#id !== transition);
    }

    static clear(){ // Cancel all transitions
        Transition.#transitions = [];
    }
    
    static reset(transition) { // Reset startTime so the transition restart from 0
        const index = Transition.#transitions.findIndex((transi)=> transi.#id === transition)
        if(index !== -1)
            Transition.#transitions[index].#startTime = performance.now()+Transition.#transitions[index].#delay;
    }

    #autoUpdate(){
    // t: current time, b: beginning value, c: change in value, d: duration
        Transition.#running = true; // Set before the callbacks so a transition created inside one does not start a second loop
        const finished = [];
        // Iterate over a copy: callbacks may create/delete transitions while we loop
        for(const transi of [...Transition.#transitions]){
            if(!Transition.#transitions.includes(transi)) continue; // Deleted by a previous callback during this frame
            let currentTime = performance.now()-transi.#startTime;
            if(currentTime < 0)
                continue;
            if (currentTime > transi.#duration)
                currentTime = transi.#duration;
            const timing = typeof transi.#timingFunction === 'string' ? Bezier[transi.#timingFunction].bind(Bezier) : transi.#timingFunction;
            transi.#callback(timing(currentTime,transi.#initialValue,transi.#targetValue,transi.#duration));
            if(currentTime === transi.#duration){
                if(typeof transi.#endCallback === 'function')
                    transi.#endCallback();
                finished.push(transi);
            }
        }
        // Remove finished transitions once the loop is over, so no transition is skipped
        if(finished.length)
            Transition.#transitions = Transition.#transitions.filter((transi)=>!finished.includes(transi));
        if(Transition.#transitions.length){
            requestAnimationFrame(this.#boundAutoUpdate)
            Transition.#running = true;
        } else {
            Transition.#running = false;
        }
    }

}

export {Transition}