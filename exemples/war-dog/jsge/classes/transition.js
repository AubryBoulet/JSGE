/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Bezier } from "./bezier.js";
import { checkOptions, deprecate } from "./options.js";
import { Time } from "./time.js";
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
    #realTime; // Real time (performance.now) instead of the game time: runs during the pause
    static #transitions = [];
    static #idCount=0;
    static #optionKeys = ['from', 'to', 'duration', 'delay', 'timing', 'onUpdate', 'onEnd', 'realTime'];
    // Use Transition.create()
    constructor(duration,timingFunction,delay, initialValue, targetValue, callback,endCallback,realTime=false) {
        this.#id = Transition.#idCount;
        Transition.#idCount++;
        this.#duration = duration;
        this.#timingFunction = timingFunction;
        this.#initialValue = initialValue;
        this.#targetValue = targetValue;
        this.#callback = callback;
        this.#realTime = realTime;
        this.#startTime = this.#clock()+delay;
        this.#endCallback = endCallback;
        this.#delay = delay;
        Transition.#transitions.push(this);
        Time._addSystem(Transition.#update);
        if(delay === 0 && duration > 0) // Starts at its initial value now, not on the next frame
            callback(this.#timing()(0, initialValue, targetValue, duration));
    }
    #clock(){
        return this.#realTime ? performance.now() : Time._ms;
    }
    #timing(){
        return typeof this.#timingFunction === 'string' ? Bezier[this.#timingFunction].bind(Bezier) : this.#timingFunction;
    }

    /**
     * Create and start a transition: a value going from `from` to `to`
     * @param {object} options
     * @param {number} options.from - Initial value
     * @param {number} options.to - Target value
     * @param {number} options.duration - Duration in seconds (default 1)
     * @param {number} options.delay - Delay before the start in seconds (default 0)
     * @param {string|Function} options.timing - Name of a Bezier timing function (e.g. "easeOutBounce") or a custom function(t, b, c, d) (default "linear")
     * @param {Function} options.onUpdate - Called on each frame with the current value: onUpdate(value)
     * @param {Function} options.onEnd - Called when the transition is finished
     * @param {boolean} options.realTime - Count the real time instead of the game time (default false): the transition
     *   runs during the pause (see Time.pause), e.g. to animate a pause menu
     * The transitions move on each frame of the cameras (see Time): no camera drawing, no transition.
     * @returns {number} The id of the transition (see Transition.delete / Transition.reset)
     */
    static create(options){
        if(Array.isArray(options)){
            deprecate('Transition.create([from, to, timing, onUpdate, duration, delay, onEnd]), use Transition.create({from, to, timing, onUpdate, duration, delay, onEnd})');
            const [from, to, timing, onUpdate, duration, delay, onEnd] = options;
            options = {from, to, timing, onUpdate, duration, delay, onEnd};
        }
        options = checkOptions(options, 'Transition');
        for(const key of Object.keys(options)){
            if(!Transition.#optionKeys.includes(key))
                console.warn(`[JSGE] Transition.create: unknown option "${key}" ignored`);
        }
        const {from, to, timing = "linear", onUpdate = ()=>{}, duration = 1, delay = 0, onEnd = ()=>{}, realTime = false} = options;
        if(typeof from !== 'number' || typeof to !== 'number')
            throw new Error('Invalid from / to, must be numbers');
        if(typeof timing !== 'string' && typeof timing !== 'function')
            throw new Error('Invalid timing type, must be a string or a function.')
        if(typeof timing === 'string' && typeof Bezier[timing] !== 'function')
            throw new Error(`Invalid timing, ${timing} does not exist`)
        if(typeof onUpdate !== 'function' || typeof onEnd !== 'function')
            throw new Error('Invalid onUpdate / onEnd, must be functions');
        if(typeof duration !== 'number' || !(duration >= 0) || typeof delay !== 'number' || !(delay >= 0))
            throw new Error('Invalid duration / delay, must be numbers >= 0');
        if(typeof realTime !== 'boolean')
            throw new Error('Invalid realTime, must be a boolean');
        const transition = new Transition(duration*1000,timing,delay*1000,from,to-from,onUpdate,onEnd,realTime)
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
            Transition.#transitions[index].#startTime = Transition.#transitions[index].#clock()+Transition.#transitions[index].#delay;
    }

    // Called by Time on each frame of the cameras, paused or not (the game time does not move while paused)
    static #update = () => {
    // t: current time, b: beginning value, c: change in value, d: duration
        const finished = [];
        // Iterate over a copy: callbacks may create/delete transitions while we loop
        for(const transi of [...Transition.#transitions]){
            if(!Transition.#transitions.includes(transi)) continue; // Deleted by a previous callback during this frame
            let currentTime = transi.#clock()-transi.#startTime;
            if(currentTime < 0)
                continue;
            if (currentTime > transi.#duration)
                currentTime = transi.#duration;
            transi.#callback(transi.#timing()(currentTime,transi.#initialValue,transi.#targetValue,transi.#duration));
            if(currentTime === transi.#duration){
                if(typeof transi.#endCallback === 'function')
                    transi.#endCallback();
                finished.push(transi);
            }
        }
        // Remove finished transitions once the loop is over, so no transition is skipped
        if(finished.length)
            Transition.#transitions = Transition.#transitions.filter((transi)=>!finished.includes(transi));
    }

}

export {Transition}