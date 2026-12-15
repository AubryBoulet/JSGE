/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { GameElement } from "./element.js";
import { Camera } from "./camera.js";
import { applyOptions, checkOptions, checkName, isDecorLayer } from "./options.js";
import { FrameStats } from "./frameStats.js";
import { Time } from "./time.js";
import { Gadget } from "./gadget.js";
import { navigationState } from "./navigation.js";
import { TouchControls } from "./touchControls.js";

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
    #bounds = null; // {x, y, width, height}: limits of the world, null: no limit
    #onLeaveBounds = null;
    #outside = new Set(); // Objects already reported out of the bounds (onLeaveBounds called once per exit)
    #pauseMode = 'pause'; // 'pause': its objects stop while the game is paused (Time.pause), 'always': they keep running
    #navigation = false; // Its gadgets are selected with the keyboard and the gamepads
    #firstFocus = null; // Name of the gadget selected when the scene opens
    #touchControls;     // undefined: the controls of its camera, false: none, a layout name or a config (see touchControls)
    #onFocus = null;
    #onCancel = null;
    _navigation = navigationState(); // Selected gadget (internal use: navigation.js)
    _blocked = false; // Under a modal scene: no mouse on its gadgets, no menu keys (internal use: Project.openScene)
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
     * @param {object} options.bounds - Limits of the world {x, y, width, height} (default null: no limit). An entity
     *   whose hitbox gets entirely out of them is destroyed (see onLeaveBounds); the objects in screen space are not checked
     * @param {Function} options.onLeaveBounds - Called once when an entity or a GameElement gets entirely out of the
     *   bounds: onLeaveBounds(object, scene). Return false to keep an entity; GameElements are never destroyed (default null)
     * @param {string} options.pauseMode - "pause" (default): while the game is paused (Time.pause) its objects are drawn
     *   but stop (behaviours, physics, animations, particles, text effects, its onUpdate and bounds); "always": they
     *   keep running, e.g. a pause menu or a HUD
     * @param {boolean} options.navigation - The scene is a menu: its gadgets (see Gadget focusable) are selected with the
     *   arrow keys, the directional pad or the left stick, and clicked with Enter, Space or the bottom button of a gamepad
     *   (default false). When several scenes drawn are menus, the one on top receives the keys.
     * @param {string} options.firstFocus - Name of the gadget selected each time the menu opens (default null: the top left
     *   one the first time, then the last one selected)
     * @param {Function} options.onFocus - Called when the player selects another gadget, with the keys or the mouse, e.g.
     *   to play a sound: onFocus(gadget, scene) (default null)
     * @param {Function} options.onCancel - Called when Escape or the right button of a gamepad (PadEast) is pressed in the
     *   menu, e.g. to close it: onCancel(scene) (default null)
     * @param {object|string|boolean} options.touchControls - Touch controls of its camera while the scene is shown by a
     *   Project: the name of a layout (see Camera.touchLayout), {visible, opacity, controls} (see Camera touchControls)
     *   or false: none (default undefined: the controls of the camera)
     * @returns {Scene}
     */
    static create(options){
        options = checkOptions(options, 'Scene');
        return applyOptions(new Scene(), options, ['name', 'camera', 'script', 'bounds', 'pauseMode', 'onEnter', 'onLeave', 'onUpdate', 'onLeaveBounds',
            'navigation', 'firstFocus', 'onFocus', 'onCancel', 'touchControls'], 'Scene');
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
     * Every object of the scene of a group (see Entity / GameElement group), in drawing order
     * @param {string} group
     * @returns {Array}
     */
    getGroup(group){
        if(typeof group !== 'string') return [];
        return this.#elements.filter((item)=>item.el?.group === group).map((item)=>item.el);
    }
    /**
     * Export the scene: its name and its objects, each one with its type and zOrder:
     * {name, camera, script, bounds, pauseMode, navigation, firstFocus, touchControls, objects:[{type, zOrder, ...object.toJSON()}]},
     * camera being the camera name, touchControls only when the scene has some (see touchControls).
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
        const json = {name: this.name, camera: this.#camera?.name ?? null, script: this.#script, bounds: this.bounds, pauseMode: this.#pauseMode,
            navigation: this.#navigation, firstFocus: this.#firstFocus};
        if(this.#touchControls !== undefined) json.touchControls = this.touchControls;
        json.objects = objects;
        return json;
    }
    add(elem,zOrder=0){
        if(this.#elements.some((el)=>el.el === elem)){
            console.warn('Scene.add: element already in this scene, ignored. Use zOrder() to change its zOrder.', elem);
            return;
        }
        this.#elements.push({el:elem,zOrder:zOrder});
        if(typeof elem?._addScene === 'function') // GameElement, Entity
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
        this.#outside.delete(elem);
        if(typeof elem?._removeScene === 'function')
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
    // Draw the scene over the other ones of its camera: after their night and whatever the zOrder (internal use: Project.draw)
    _drawOver(){
        this.#camera._addToDrawScene(this.#elements, this, true);
    }
    // Called by the camera on each of its frames (internal use)
    _update(){
        if(Time.paused && this.#pauseMode === 'pause') return;
        this.#checkBounds();
        if(this.#onUpdate) FrameStats.script(this.#onUpdate, this);
    }
    // Destroy the entities entirely out of the bounds, call onLeaveBounds once per exit (entities and GameElements)
    #checkBounds(){
        if(!this.#bounds) return;
        const {x, y, width, height} = this.#bounds;
        // Iterate over a copy: destroy() modifies #elements
        this.#elements.map(({el})=>el).forEach((el)=>{
            const box = (el instanceof GameElement || el?.constructor?.jsonType === 'Entity') ? el.hitBox : null;
            if(!box) return; // Gadgets, tile maps, emitters... are not checked
            if(isDecorLayer(el)){ this.#outside.delete(el); return; } // The bounds are in the world (screen space, parallax: not checked)
            const out = box.right <= x || box.left >= x + width || box.bottom <= y || box.top >= y + height;
            if(!out){ this.#outside.delete(el); return; }
            if(this.#outside.has(el)) return; // Already reported (kept by onLeaveBounds, or a GameElement)
            this.#outside.add(el);
            const keep = this.#onLeaveBounds ? this.#onLeaveBounds(el, this) === false : false;
            if(el instanceof GameElement || keep) return;
            this.remove(el); // Only from this scene: an entity can still live in other scenes
        });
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
    /**
     * Limits of the world {x, y, width, height}, null: no limit. Checked on each frame of a camera drawing the scene:
     * an entity whose hitbox is entirely out of them is removed from the scene, after onLeaveBounds.
     */
    set bounds(bounds){
        if(bounds === null){ this.#bounds = null; return; }
        if(typeof bounds !== 'object' || Array.isArray(bounds) ||
            !['x', 'y', 'width', 'height'].every((key)=>typeof bounds[key] === 'number' && Number.isFinite(bounds[key])) ||
            bounds.width <= 0 || bounds.height <= 0)
            throw new Error('Invalid bounds, must be {x, y, width, height} (finite numbers, width and height > 0) or null');
        this.#bounds = {x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height};
    }
    get bounds(){
        return this.#bounds ? {...this.#bounds} : null;
    }
    set pauseMode(mode){
        if(mode !== 'pause' && mode !== 'always') throw new Error('Invalid pauseMode, must be "pause" or "always"');
        this.#pauseMode = mode;
    }
    get pauseMode(){
        return this.#pauseMode;
    }
    /** The scene is a menu: its gadgets are selected with the keyboard and the gamepads (see Scene.create) */
    set navigation(navigation){
        if(typeof navigation !== 'boolean') throw new Error('Invalid navigation, must be a boolean');
        this.#navigation = navigation;
    }
    get navigation(){ return this.#navigation; }
    /** Name of the gadget selected each time the menu opens, null: the last one selected */
    set firstFocus(name){
        if(name !== null && typeof name !== 'string') throw new Error('Invalid firstFocus, must be the name of a gadget or null');
        this.#firstFocus = name;
    }
    get firstFocus(){ return this.#firstFocus; }
    /**
     * Touch controls of its camera while a Project shows the scene (goTo, openScene: the last scene opened in a camera
     * wins): the name of a layout (see Camera.touchLayout), a config {visible, opacity, controls} or false (none).
     * undefined (default): the controls of the camera. Set while shown: changed at the next project.draw(). The controls
     * shown are camera.touchControls (setVisible...).
     */
    set touchControls(value){
        if(value !== undefined && value !== false) value = TouchControls._checkValue(value, 'Invalid scene touchControls');
        this.#touchControls = value;
    }
    get touchControls(){
        const value = this.#touchControls;
        return value !== null && typeof value === 'object' ? structuredClone(value) : value;
    }
    // The value itself, the same object each time (internal use: Project, the cameras keep its controls by it)
    get _touchControls(){ return this.#touchControls; }
    /** Gadget selected in the menu, null: none (no navigation, or not drawn yet). Set it to select another gadget of the scene */
    get focused(){ return this._navigation.focused; }
    set focused(gadget){
        if(!(gadget instanceof Gadget) || !this.#elements.some(({el})=>el === gadget))
            throw new Error('Invalid focused, must be a gadget of the scene');
        this._navigation.focused = gadget;
    }
    set onFocus(callback){ this.#onFocus = checkCallback(callback, 'onFocus'); }
    get onFocus(){ return this.#onFocus; }
    set onCancel(callback){ this.#onCancel = checkCallback(callback, 'onCancel'); }
    get onCancel(){ return this.#onCancel; }
    set onLeaveBounds(callback){ this.#onLeaveBounds = checkCallback(callback, 'onLeaveBounds'); }
    get onLeaveBounds(){ return this.#onLeaveBounds; }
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