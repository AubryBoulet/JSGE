/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { maskLightEngine } from "./maskLightEngine.js";
import { GameElement } from "./element.js";
import { applyOptions, checkOptions, deprecate, deprecatedAlias, checkName, compact, checkOpacity, isDecorLayer } from "./options.js";
import { drawBounds, moveBox } from "./rotation.js";
import { SpatialGrid } from "./spatialGrid.js";
import { Input } from "./input.js";
import { TouchControls } from "./touchControls.js";
import { FrameStats } from "./frameStats.js";
import { drawCameraHitboxes } from "./debugDraw.js";
import { Time } from "./time.js";
import { navigate } from "./navigation.js";
import { castRay, checkRayOptions, rayPoint } from "./raycast.js";
// Box of a tile map in the grid of the obstacles: kept apart, always returned
const UNBOUNDED = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };

class Camera {
    // Groups of at least this many objects get a spatial grid for the collisions (smaller ones: every object is
    // tested, it is faster). Internal: tests may change it
    static _gridMin = 32;
    // Frame counters for the developer tools (JSGEE Stats overlay). Internal: set _stats.enabled to collect them
    static get _stats(){ return FrameStats; }
    // Debug drawing for the developer tools (JSGEE editor): hitboxes: true draws the hitboxes over the scenes. Internal,
    // never set it in a game
    static _debug = { hitboxes: false };
    #canvas;
    #ctx;
    #cameraCanvas;
    #cameraCtx;
    #position={x:0,y:0};
    #scroll={x:0,y:0};
    #dimensions;
    #backgroundType;
    #backgroundColor;
    #backgroundImage;
    #backgroundImageSrc = null; // Path given to backgroundImage (exported by toJSON)
    #backgroundImageVelocity;
    #backgroundImagePosition;
    #backgroundImageLoop;
    #backgroundImageDimension;
    #backgroundImageFillStyle;
    #cacheCanvas;
    #targetFPS;
    #frameDuration; // Duration of a frame in ms (1000 / targetFPS)
    #follow = null; // {entity, deadZone, lerp, bounds, snap}: entity followed by the scroll (see follow())
    #smoothing = true; // Smooth the images drawn scaled or rotated (false: sharp pixels, for pixel art)
    #zoom = 1; // Scale of the world: 2 shows it twice bigger (half of it), see zoom
    #backgroundImageZoom = false; // The background image is zoomed with the world (around the center of the camera)
    #name = null;
    #updateTime=undefined;
    #newFrame= true;
    #drawList = [];
    #objectView = null; // Part seen in the coordinates of the object being drawn (screen space, parallax), null: _view
    #scenes = []; // {items, scene, over} of the scenes drawn during this frame (scene null: no Scene object, over: see _addToDrawScene)
    #frozen = false; // The object being drawn is paused (see Time.pause): drawn, not updated
    #blocked = false; // The object being drawn is under a modal scene (see Project.openScene): its gadgets ignore the mouse
    #drawnScenes = []; // Scene objects drawn during this frame (their onUpdate is called)
    #visibleElements = []; // Elements of the scenes in the camera field, rebuilt at each new frame (used by entities collisions)
    #frameId = 0; // Incremented each time #visibleElements is rebuilt
    #obstacles = []; // Elements and tile maps of the drawn scenes that can block an entity, rebuilt with #visibleElements
    #groups = new Map(); // Entities and elements of the drawn scenes by group (Entity collidesWith), rebuilt with #visibleElements
    #grids = new Map();  // Spatial grid of the big groups, built at the first collision test of the frame (see _groupCandidates)
    #obstacleGrid = null; // Spatial grid of the obstacles when they are many, built at the first blocking test of the frame
    #fallers = [];       // Entities with a gravity of the drawn scenes (riders a moving platform can catch)
    #rays = [];          // Rays cast during this frame, for the debug drawing of the hitboxes {from, to, hit}
    #toleranceDelta = 2; // Number of ms the camera will tolerate to consider a frame must be redraw (avoid imprecision of requestAnimationFrame)
    #childCamera = false;
    #parentCamera = null;
    #childCameras = [];
    #lightEngine= false;
    #lightOption = null; // {color, zOrder}: the night made by the light option (see light), null: none
    #frameLights = []; // Light objects drawn during the current frame (given to the light engine)
    #touchControls = null; // TouchControls drawn over the camera now (see touchControls), null: none
    #touchOwn = null;      // Its own controls: null, a layout name or a config (see touchControls)
    #touchScene;           // Controls of the scene shown in it (Project): undefined: its own, false: none, a name or a config
    #touchCache = new Map(); // Value (name or config object) -> TouchControls: they keep their state (setVisible) when they come back
    // Effects (see shake, fadeOut, fadeIn, flash): they move on each frame of the camera, also while the game is paused
    #shake = null;          // {intensity, duration, elapsed} (ms), null: no shake
    #shakeOffset = {x: 0, y: 0}; // Offset of the world image in this frame (whole pixels)
    #fade = null;           // {from, to, duration, elapsed, onEnd, resolve} (ms), null: no fade running
    #veil = {color: '#000', opacity: 0}; // Color over the whole camera, left by the fades
    #flash = null;          // {color, opacity, duration, elapsed} (ms), null: no flash
    #onMouseMove;
    #onUpdate;
    #postProcess;
    #isMouseOver = false;
    static mouseEvent = false;
    #cameraMousePosition={x:0,y:0}
    static cameras = []
    // Use Camera.create()
    constructor({canvas,position={x:0,y:0},dimensions={width:100,height:100},backgroundColor=null,backgroundImage=null},targetFPS=60) {
        this.canvas = canvas
        this.ctx = this.canvas.getContext("2d");
        this.cameraCanvas = document.createElement('canvas');
        this.cameraCanvas.width = dimensions.width;
        this.cameraCanvas.height = dimensions.height;
        this.cameraCtx = this.cameraCanvas.getContext("2d");
        this.position = position;
        this.dimensions = dimensions;
        this.backgroundType = backgroundColor ? "color": null;
        if (backgroundColor || backgroundImage) {
            this.cacheCanvas = document.createElement('canvas');
            this.cacheCanvas.width = this.dimensions.width;
            this.cacheCanvas.height = this.dimensions.height;
            if(backgroundImage) {
                this.backgroundImage = backgroundImage;
            }else {
                this.#updateCacheCanvas();
            }
        }
        this.backgroundColor = backgroundColor;
        this.targetFPS = targetFPS;
        this.#setListeners();
        Camera.cameras.push(this);
    }

    // Public Methodes
    /**
     * Create a camera rendering to a canvas
     * @param {object} options
     * @param {HTMLCanvasElement} options.canvas - The canvas the camera renders to (ignored for a child camera: the parent canvas is used)
     * @param {Camera} options.parent - Parent camera: the new camera is a child camera drawn inside its parent (default null)
     * @param {object} options.position - Position of the camera on the canvas, or inside its parent {x,y} (default {x:0,y:0})
     * @param {object} options.dimensions - Dimensions of the camera {width,height} (default {width:100,height:100})
     * @param {string} options.backgroundColor - Background color (default null)
     * @param {string} options.backgroundImage - Background image path (default null)
     * @param {string} options.backgroundImageFillStyle - 'fill' (stretched to the camera size, default) or 'imageSize'
     * @param {boolean} options.backgroundImageLoop - Tile the background image over the camera (default false)
     * @param {object} options.backgroundImageVelocity - Scrolling of the background image in pixels per frame {x,y} (default none)
     * @param {number} options.targetFPS - Number of frames per second the camera will try to stabilize (default 60, inherited from the parent for a child camera)
     * @param {boolean} options.smoothing - Smooth the images drawn scaled or rotated, false to keep sharp pixels (pixel art)
     *   (default true, inherited from the parent for a child camera). See TileMap smoothing.
     * @param {number} options.zoom - Scale of the world, > 0: 2 shows it twice bigger (default 1). The scroll stays the
     *   top left point of the world seen. See zoom.
     * @param {boolean} options.backgroundImageZoom - The background image is zoomed with the world, around the center of
     *   the camera (default false: it keeps its size)
     * @param {object} options.light - The night: {color, zOrder} (default null: no night), the Light objects of the scenes are cut in it (see light)
     * @param {object|string} options.touchControls - Touch buttons and sticks drawn over the camera: {visible, opacity, controls}
     *   or the name of a layout (see Camera.touchLayout), default null, see touchControls
     * @param {Function} options.onUpdate - Called on every new frame, before drawing (also while the game is paused, see Time), null: none
     * @param {Function} options.postProcess - Called after the camera has drawn everything: postProcess(camera), null: none
     * @param {Function} options.onMouseMove - Called when the mouse moves over the camera: onMouseMove(cameraMousePosition), null: none
     * @param {string} options.name - Name of the camera (default null)
     * @returns {Camera}
     */
    static create(options) {
        options = checkOptions(options, 'Camera');
        const { canvas, parent = null, position = {x:0,y:0}, dimensions = {width:100,height:100}, backgroundColor = null, backgroundImage = null, targetFPS } = options;
        if(parent !== null) {
            if(!(parent instanceof Camera))
                throw new Error("Invalid parent, must be a Camera");
            if(position.x + dimensions.width > parent.dimensions.width || position.y + dimensions.height > parent.dimensions.height)
                throw new Error("Child camera dimensions exceed parent camera dimensions");
        }
        const camera = new Camera({
            canvas: parent ? parent.canvas : canvas,
            position: {x: position.x, y: position.y},
            dimensions, backgroundColor, backgroundImage
        }, parent ? parent.targetFPS : (targetFPS ?? 60));
        if(parent) {
            camera.#childCamera = true;
            camera.#parentCamera = parent;
            parent.#childCameras.push(camera);
            camera.smoothing = parent.smoothing;
        }
        // The zoom of the creation keeps the scroll at (0, 0) (the setter keeps the center of the view)
        if(options.zoom !== undefined) camera.#zoom = Camera.#checkZoom(options.zoom);
        return applyOptions(camera, options,
            ['backgroundImageFillStyle', 'backgroundImageLoop', 'backgroundImageVelocity', 'backgroundImageZoom', 'smoothing', 'light', 'touchControls', 'onUpdate', 'postProcess', 'onMouseMove', 'name'], 'Camera',
            ['canvas', 'parent', 'position', 'dimensions', 'backgroundColor', 'backgroundImage', 'targetFPS', 'zoom']);
    }
    /** @deprecated use Camera.create({parent, position, dimensions, backgroundColor, backgroundImage}) */
    static createChildCamera(parentCamera, position, dimensions, backgroundColor=null, backgroundImage=null) {
        deprecate('Camera.createChildCamera(), use Camera.create({parent, ...})');
        return Camera.create({parent: parentCamera, position, dimensions, backgroundColor, backgroundImage});
    }
    /**
     * Export the camera: the options of Camera.create(), the parent camera given by its name.
     * The canvas and the callbacks (onUpdate, postProcess, onMouseMove) are not exported here, they are handled by Project.
     * @returns {object}
     */
    toJSON() {
        const velocity = this.#backgroundImageVelocity;
        return compact({
            name: this.name,
            parent: this.#parentCamera ? this.#parentCamera.name : undefined,
            position: {x: this.position.x, y: this.position.y},
            dimensions: {width: this.dimensions.width, height: this.dimensions.height},
            backgroundColor: this.backgroundColor ?? undefined,
            backgroundImage: this.#backgroundImageSrc ?? undefined,
            backgroundImageFillStyle: this.#backgroundImageFillStyle,
            backgroundImageLoop: this.#backgroundImageLoop,
            backgroundImageVelocity: velocity ? {x: velocity.x, y: velocity.y} : undefined,
            targetFPS: this.#childCamera ? undefined : this.targetFPS, // A child camera uses the parent targetFPS
            smoothing: this.#smoothing,
            zoom: this.#zoom,
            backgroundImageZoom: this.#backgroundImageZoom,
            light: this.light ?? undefined,
            touchControls: typeof this.#touchOwn === 'string' ? this.#touchOwn : this.#touchOwn ? this.#touchCache.get(this.#touchOwn).toJSON() : undefined,
            follow: this.#follow ? {
                entity: this.#follow.entity.name,
                deadZone: {...this.#follow.deadZone},
                lerp: this.#follow.lerp,
                bounds: this.#follow.bounds ? {...this.#follow.bounds} : null,
            } : undefined,
        });
    }
    /**
     * Scroll the camera to keep an entity in view, on each frame (before the drawing). null to stop following.
     * The camera scroll stays a free property: scrollX() / scrollY() still work, but the next frame follows again.
     * @param {Entity|null} entity - Entity to follow (its hitbox center)
     * @param {object} options
     * @param {object} options.deadZone - {width, height} box centered in the camera in which the entity moves without
     *   scrolling (default {width: 0, height: 0}: the entity stays at the center)
     * @param {number} options.lerp - Part of the distance covered on each frame, in ]0, 1]: 1 instant, 0.1 smooth (default 1)
     * @param {object} options.bounds - {x, y, width, height} the camera never shows outside, e.g. scene.bounds
     *   (default null: no limit). Smaller than the camera: centered.
     * @param {boolean} options.snap - Jump to the entity at the first frame, instead of moving smoothly to it (default true)
     */
    follow(entity, { deadZone = {width: 0, height: 0}, lerp = 1, bounds = null, snap = true } = {}) {
        if(entity === null){ this.#follow = null; return; }
        if(!entity || typeof entity !== 'object' || !entity.position || !('hitBox' in entity))
            throw new Error('Invalid entity to follow, must be an Entity or null');
        const size = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
        if(!deadZone || typeof deadZone !== 'object' || !size(deadZone.width) || !size(deadZone.height))
            throw new Error('Invalid deadZone, must be {width, height} (numbers >= 0)');
        if(typeof lerp !== 'number' || !(lerp > 0 && lerp <= 1)) throw new Error('Invalid lerp, must be a number in ]0, 1]');
        if(bounds !== null && (typeof bounds !== 'object' ||
            !['x', 'y', 'width', 'height'].every((key)=>typeof bounds[key] === 'number' && Number.isFinite(bounds[key])) ||
            bounds.width <= 0 || bounds.height <= 0))
            throw new Error('Invalid bounds, must be {x, y, width, height} (finite numbers, width and height > 0) or null');
        if(typeof snap !== 'boolean') throw new Error('Invalid snap, must be a boolean');
        this.#follow = {
            entity,
            deadZone: {width: deadZone.width, height: deadZone.height},
            lerp,
            bounds: bounds ? {x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height} : null,
            snap,
        };
    }
    /** Followed entity and options {entity, deadZone, lerp, bounds} (copy), null when the camera follows nothing (see follow()) */
    get following() {
        if(!this.#follow) return null;
        const {entity, deadZone, lerp, bounds} = this.#follow;
        return {entity, deadZone: {...deadZone}, lerp, bounds: bounds ? {...bounds} : null};
    }
    // Move the scroll toward the followed entity (called once per frame, before the visible elements are listed)
    #applyFollow() {
        const follow = this.#follow;
        if(!follow) return;
        const box = follow.entity.hitBox;
        const width = this.#dimensions.width / this.#zoom, height = this.#dimensions.height / this.#zoom; // Part of the world seen
        const axis = (scroll, size, center, zone, start, length) => {
            // Smallest move keeping the center in the dead zone
            const viewCenter = scroll + size / 2;
            let target = scroll;
            if(center > viewCenter + zone / 2) target = center - zone / 2 - size / 2;
            else if(center < viewCenter - zone / 2) target = center + zone / 2 - size / 2;
            if(start !== undefined) // Bounds: never show outside, centered when smaller than the camera
                target = length <= size ? start + (length - size) / 2 : Math.min(Math.max(target, start), start + length - size);
            if(follow.snap || follow.lerp === 1) return target;
            const next = scroll + (target - scroll) * follow.lerp;
            return Math.abs(target - next) < 0.01 ? target : next;
        };
        const b = follow.bounds;
        this.#scroll.x = axis(this.#scroll.x, width, (box.left + box.right) / 2, follow.deadZone.width, b?.x, b?.width);
        this.#scroll.y = axis(this.#scroll.y, height, (box.top + box.bottom) / 2, follow.deadZone.height, b?.y, b?.height);
        follow.snap = false;
    }
    /**
     * Shake the picture of the world (the HUD in screen space stays still; the scroll, the collisions and the mouse are
     * not moved). A shake weaker than the one running is ignored.
     * @param {object} options
     * @param {number} options.intensity - Largest offset in pixels at the start, going down to 0 (default 8)
     * @param {number} options.duration - Duration in seconds (default 0.3)
     */
    shake({ intensity = 8, duration = 0.3 } = {}) {
        Camera.#checkAmount(intensity, 'shake intensity');
        Camera.#checkAmount(duration, 'shake duration');
        if(this.#shake && this.#shakeAmplitude() > intensity) return;
        this.#shake = duration > 0 && intensity > 0 ? {intensity, duration: duration * 1000, elapsed: 0} : null;
        if(!this.#shake) this.#shakeOffset = {x: 0, y: 0};
    }
    /** Stop the shake at once */
    stopShake() {
        this.#shake = null;
        this.#shakeOffset = {x: 0, y: 0};
    }
    /** A shake is running (see shake()) */
    get shaking() {
        return this.#shake !== null;
    }
    /**
     * Cover the camera with a color, little by little (to leave a scene, before a game over...). The color stays once
     * covered, until fadeIn().
     * @param {object} options
     * @param {number} options.duration - Duration in seconds (default 0.5)
     * @param {string} options.color - CSS color (default "#000")
     * @param {Function} options.onEnd - Called once covered (default null)
     * @returns {Promise<boolean>} Resolved at the end: true, or false when another fade replaced this one
     */
    fadeOut({ duration = 0.5, color = '#000', onEnd = null } = {}) {
        return this.#startFade(this.#veil.opacity, 1, duration, color, onEnd, 'fadeOut');
    }
    /**
     * Uncover the camera little by little, from the color of fadeOut() (or from a full color when nothing covers it:
     * to open a scene)
     * @param {object} options
     * @param {number} options.duration - Duration in seconds (default 0.5)
     * @param {string} options.color - CSS color (default: the color of the last fade, "#000" at first)
     * @param {Function} options.onEnd - Called once uncovered (default null)
     * @returns {Promise<boolean>} Resolved at the end: true, or false when another fade replaced this one
     */
    fadeIn({ duration = 0.5, color = this.#veil.color, onEnd = null } = {}) {
        // Nothing covers the camera and no fade runs: start from the full color
        const from = this.#fade || this.#veil.opacity > 0 ? this.#veil.opacity : 1;
        return this.#startFade(from, 0, duration, color, onEnd, 'fadeIn');
    }
    /** A fade is running (see fadeOut(), fadeIn()) */
    get fading() {
        return this.#fade !== null;
    }
    /** Opacity of the color left over the camera by the fades, from 0 (uncovered) to 1 (covered) */
    get fadeOpacity() {
        return this.#veil.opacity;
    }
    /**
     * A flash of color over the camera, fading out by itself (a hit, a lightning...)
     * @param {object} options
     * @param {number} options.duration - Duration in seconds (default 0.2)
     * @param {string} options.color - CSS color (default "#fff")
     * @param {number} options.opacity - Opacity at the start, from 0 to 1 (default 0.8)
     */
    flash({ duration = 0.2, color = '#fff', opacity = 0.8 } = {}) {
        Camera.#checkAmount(duration, 'flash duration');
        Camera.#checkColor(color, 'flash');
        opacity = checkOpacity(opacity, 'Camera flash');
        this.#flash = duration > 0 && opacity > 0 ? {color, opacity, duration: duration * 1000, elapsed: 0} : null;
    }
    #startFade(from, to, duration, color, onEnd, where) {
        Camera.#checkAmount(duration, `${where} duration`);
        Camera.#checkColor(color, where);
        if(onEnd !== null && typeof onEnd !== 'function') throw new Error(`Invalid ${where} onEnd, must be a function or null`);
        this.#fade?.resolve(false); // Replaced: its onEnd is not called
        this.#veil = {color, opacity: from};
        return new Promise((resolve) => {
            this.#fade = {from, to, duration: duration * 1000, elapsed: 0, onEnd, resolve};
            if(duration === 0) this.#endFade();
        });
    }
    #endFade() {
        const fade = this.#fade;
        this.#veil.opacity = fade.to;
        this.#fade = null;
        fade.resolve(true);
        fade.onEnd?.();
    }
    #shakeAmplitude() {
        const shake = this.#shake;
        return shake ? shake.intensity * Math.max(0, 1 - shake.elapsed / shake.duration) : 0;
    }
    // Move the effects by one frame of the camera (start of the frame, before the scripts)
    #stepEffects() {
        const dt = this.#frameDuration;
        if(this.#shake){
            const amplitude = this.#shakeAmplitude();
            this.#shakeOffset = {x: Math.round((Math.random() * 2 - 1) * amplitude), y: Math.round((Math.random() * 2 - 1) * amplitude)};
            this.#shake.elapsed += dt;
            if(this.#shake.elapsed > this.#shake.duration) this.#shake = null;
        } else if(this.#shakeOffset.x || this.#shakeOffset.y) this.#shakeOffset = {x: 0, y: 0};
        if(this.#flash){
            this.#flash.elapsed += dt;
            if(this.#flash.elapsed >= this.#flash.duration) this.#flash = null;
        }
        if(this.#fade){
            const fade = this.#fade;
            fade.elapsed += dt;
            if(fade.elapsed >= fade.duration) this.#endFade();
            else this.#veil.opacity = fade.from + (fade.to - fade.from) * fade.elapsed / fade.duration;
        }
    }
    // The fade color and the flash over the camera
    #drawVeils() {
        const ctx = this.cameraCtx, {width, height} = this.#dimensions;
        const layers = [this.#veil, this.#flash && {color: this.#flash.color, opacity: this.#flash.opacity * (1 - this.#flash.elapsed / this.#flash.duration)}];
        for(const layer of layers){
            if(!layer || !(layer.opacity > 0)) continue;
            ctx.save();
            ctx.globalAlpha = layer.opacity;
            ctx.fillStyle = layer.color;
            ctx.fillRect(0, 0, width, height);
            ctx.restore();
        }
    }
    static #checkAmount(value, what) {
        if(typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`Invalid ${what}, must be a number >= 0`);
    }
    static #checkColor(color, where) {
        if(typeof color !== 'string' || !color) throw new Error(`Invalid ${where} color, must be a CSS color string`);
    }
    deleteCamera(camera){
        Camera.cameras = Camera.cameras.filter((cam) => cam !== camera);
    }
    clear() {
        if(!this.#isNewFrame() && !this.#childCamera)
            return;
        if(!this.#childCamera){ // Child cameras will not clear the main canvas, they are drawn on top of the parent camera
            this.ctx.clearRect(this.position.x, this.position.y, this.dimensions.width, this.dimensions.height);
        }
        this.cameraCtx.clearRect(0, 0, this.dimensions.width, this.dimensions.height); // Every camera clears its own buffer
        if (this.backgroundType === "color" || this.backgroundType === "image") {
            if(this.backgroundType === "image" && this.backgroundImageVelocity && !Time.paused) {
                this.backgroundImagePosition.x += this.backgroundImageVelocity.x;
                this.backgroundImagePosition.y += this.backgroundImageVelocity.y;
                if(this.backgroundImageLoop) { // Keep the position in [-tile, tile] to avoid huge values over time
                    this.backgroundImagePosition.x %= this.backgroundImageDimension.width;
                    this.backgroundImagePosition.y %= this.backgroundImageDimension.height;
                }
            }
            this.#renderClear();
        }
        if(this.#childCameras.length) { // Clear child cameras
            this.#childCameras.forEach((childCamera)=>{
                childCamera.clear();
            });
        };
    }
    moveCamera(newPosition, mode="relative") {
        if (mode === "relative") {
            this.position.x += newPosition.x;
            this.position.y += newPosition.y;
        } else if (mode === "absolute") {
            this.position.x = newPosition.x;
            this.position.y = newPosition.y;
        }
    }
    scrollX(value,mode="relative"){
        if(typeof value !== 'number')
            throw new Error("Invalid value, must be a number");
        if(mode !=="relative" && mode !=="absolute")
            throw new Error("Invalid mode, must be 'relative' or 'absolute'")
        if(mode === "absolute"){
            this.#scroll.x = value;
        } else {
            this.#scroll.x += value;
        }
    }
    scrollY(value,mode="relative"){
        if(typeof value !== 'number')
            throw new Error("Invalid value, must be a number");
        if(mode !=="relative" && mode !=="absolute")
            throw new Error("Invalid mode, must be 'relative' or 'absolute'")
        if(mode === "absolute"){
            this.#scroll.y = value;
        } else {
            this.#scroll.y += value;
        }
    }
    drawCameraBorder(color) {
        const {x: zeroX, y: zeroY} = this.canvasPosition; // Absolute position on the main canvas (child cameras included)
        this.ctx.beginPath();
        this.ctx.moveTo(zeroX,zeroY);
        this.ctx.lineTo(this.dimensions.width+zeroX,zeroY);
        this.ctx.lineTo(this.dimensions.width+zeroX,this.dimensions.height+zeroY);
        this.ctx.lineTo(zeroX,this.dimensions.height+zeroY);
        this.ctx.lineTo(zeroX,zeroY);
        this.ctx.strokeStyle = color
        this.ctx.stroke()
    }
    flipBuffer(){
        const newFrame = this.#newFrame;
        const drawAfterLight = [];
        if(this.#newFrame || this.#childCamera){
            this.cameraCtx.imageSmoothingEnabled = this.#smoothing; // Reset when the canvas is resized
            // Build the visible elements lists (this camera + child cameras) before any update / drawing
            // Start of a game frame: the inputs of the frame (keys pressed since the previous one)
            if(!this.#childCamera)
                Input._frame(this);
            if(!this.#childCamera) // The game clock: transitions and timers of this frame
                Time._tick(this, this.#frameDuration);
            if(!this.#childCamera) // The menus: before the scripts, which do not see the keys used
                navigate(this, this.#menuScenes());
            this.#stepEffects(); // Shake, fades, flash: also while the game is paused
            if(!this.#childCamera)
                this.#updateVisibleElements();
            // Process onUpdate function
            if(typeof this.#onUpdate === 'function'){
                if(FrameStats.enabled) FrameStats.run('scripts', ()=>this.#onUpdate());
                else this.#onUpdate();
            }
            // Process the onUpdate of the scenes drawn in this camera
            this.#drawnScenes.forEach((scene)=>FrameStats.enabled ? FrameStats.run('scripts', ()=>scene._update()) : scene._update());
            // World space drawing (affected by scrolling)
            this.#applyScroll();
            // Process scenes drawing
            if(this.#scenes.length){
                this.#scenes.forEach(({items, scene, over})=>{
                    if(over) return; // Drawn last
                    const frozen = Camera.#isFrozen(scene), blocked = scene?._blocked === true;
                    // A copy: the scripts can add objects to the scene meanwhile (the list is sorted again), they are drawn on the next frame
                    [...items].forEach((item) =>{
                        if(this.#lightEngine && !item.el._isLight){ // A light is given to the engine whatever its zOrder
                            if(item.zOrder > this.#lightEngine.zOrder){
                                drawAfterLight.push({el: item.el, frozen, blocked})
                            } else{
                                this.#drawObject(item.el, frozen, blocked)
                            }
                        }else{
                            this.#drawObject(item.el, frozen, blocked);
                        }
                    });
                });
            }
            // Process direct draw call list
            if(this.#drawList.length){
                this.#drawList.sort((a,b)=>a.zOrder-b.zOrder);
                const frozen = Camera.#isFrozen(null); // Drawn directly (object.draw(camera)): paused with the game
                this.#drawList.forEach((item) => {
                        if(this.#lightEngine && !item.el._isLight){ // A light is given to the engine whatever its zOrder
                            if(item.zOrder > this.#lightEngine.zOrder){
                                drawAfterLight.push({el: item.el, frozen})
                            } else{
                                this.#drawObject(item.el, frozen)
                            }
                        }else{
                            this.#drawObject(item.el, frozen);
                        }
                });
            }
            this.#removeScroll();
            // Process child camera drawing
            if(this.#childCameras.length) { // Flip child cameras
                this.#childCameras.forEach((childCamera)=>{
                    childCamera.flipBuffer();
                });
            }
            // Process light engine drawing
            if(this.#lightEngine){ // Draw light emitters if the light engine is initialized
                this.#lightEngine._drawLightEmitters(this, this.#frameLights);
            }
            // Process drawing of element with a zOrder > to the light mask zOrder
            if(drawAfterLight.length){
                this.#applyScroll();
                for(const {el, frozen, blocked} of drawAfterLight){
                    this.#drawObject(el, frozen, blocked);
                }
                this.#removeScroll();
            }
            if(Camera._debug.hitboxes){
                this.#applyScroll();
                const objects = [];
                this.#scenes.forEach(({items})=>items.forEach((item)=>objects.push(item.el)));
                this.#drawList.forEach((item)=>objects.push(item.el));
                drawCameraHitboxes(this, objects, this.#rays);
                this.#removeScroll();
            }
            if(this.#childCameras.length){ // Draw the childCamera to the main camera's canvas
                this.#childCameras.forEach((childCamera)=>{
                    this.cameraCtx.drawImage(childCamera.cameraCanvas,childCamera.position.x,childCamera.position.y);
                });
            }
            // Scenes opened over another one in this camera: over the night and the child cameras
            this.#scenes.filter(({over})=>over).forEach(({items, scene})=>{
                const frozen = Camera.#isFrozen(scene), blocked = scene._blocked === true;
                this.#applyScroll();
                [...items].forEach((item)=>this.#drawObject(item.el, frozen, blocked));
                this.#removeScroll();
            });
            // Process postProcess function
            if(this.#postProcess && typeof this.#postProcess === 'function'){
                this.#postProcess(this);
            }
            // Fades and flash: over the whole picture, HUD included
            this.#drawVeils();
            // Touch controls: over everything
            if(this.#touchControls){
                if(this.#touchControls._shown) this.#touchControls._draw(this.cameraCtx);
                else this.#touchControls._hidden();
            }
            // Draw the camera canvas to the main canvas
            if(this.#childCamera === false) {
                this.ctx.drawImage(this.cameraCanvas, this.position.x, this.position.y);
                this.#newFrame = false; // Reset newFrame to false to respect frame rate
            }
        }
        this.#scenes.length = 0;
        this.#frameLights = [];
        this.#drawnScenes.length = 0;
        this.#drawList.length = 0
        return newFrame;
    }
    /** A Light of a scene drawn in this frame (internal use: Light._processDraw) */
    _addLight(light) {
        if(this.#lightEngine) this.#frameLights.push(light);
    }
    /**
     * The night of the camera: a mask of this color over the scene, the lights (Light objects of the scenes) cut in it.
     * {color: CSS color (default "rgba(0, 0, 0, 0.85)"), zOrder: the objects above it are drawn over the night (default 999)},
     * null: no night (the lights are not drawn).
     */
    set light(value) {
        if(value === null){
            this.#lightOption = null;
            this.#lightEngine = false;
            return;
        }
        if(typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid light, must be {color, zOrder} or null');
        const { color = 'rgba(0, 0, 0, 0.85)', zOrder = 999, ...unknown } = value;
        if(Object.keys(unknown).length) throw new Error(`Invalid light, unknown key "${Object.keys(unknown)[0]}" (color, zOrder)`);
        if(typeof color !== 'string' || color.trim() === '') throw new Error('Invalid light color, must be a CSS color');
        if(typeof zOrder !== 'number' || !Number.isFinite(zOrder)) throw new Error('Invalid light zOrder, must be a number');
        if(!this.#lightEngine) this.initMaskLightEngine();
        this.#lightOption = { color, zOrder };
        this.#lightEngine.mask = { x: 0, y: 0, width: this.dimensions.width, height: this.dimensions.height, color };
        this.#lightEngine.zOrder = zOrder;
    }
    get light() {
        return this.#lightOption ? { ...this.#lightOption } : null;
    }
    /**
     * Touch buttons and sticks drawn over the camera, pressed with the fingers: they give input codes like keys (a
     * button its code, "TouchA"; the sticks "TouchLStickLeft"... see Input). Set {visible, opacity, controls} or null.
     * visible: "auto" (default: shown on touch screens only), "always" (also on a computer, the mouse presses them), "never".
     * opacity: 0 to 1 (default 0.5).
     * controls: buttons {type: "button", code, label, anchor, offset, radius, color, visible} and at most two sticks
     * {type: "stick", side: "left" | "right", mode: "floating" (default: appears under the thumb, in the whole camera
     * or in its half with two sticks) | "fixed", anchor, offset, radius, color, visible}. anchor: "bottom-right",
     * "top-left", "center"... the point of the camera the offset {x, y} goes from (toward the inside of the camera).
     * A layout name (see Camera.touchLayout) uses the controls of this layout.
     * In a Project, a scene with its own touchControls replaces them while it is shown in the camera (see Scene
     * touchControls): set, they come back when the camera shows a scene without touchControls.
     * Get: the TouchControls shown now (visible, opacity, controls, setVisible(id, visible)...), null without controls.
     */
    set touchControls(value) {
        if(value !== null && typeof value !== 'string') TouchControls._check(value, 'Invalid touchControls');
        else if(typeof value === 'string') TouchControls._checkValue(value, 'Invalid touchControls');
        if(this.#touchOwn !== null && typeof this.#touchOwn === 'object') this.#touchCache.delete(this.#touchOwn);
        this.#touchCache.delete(value); // A name set again: from its layout, as new
        if(value !== null && typeof value === 'object'){ // The config itself is kept: its TouchControls is made now
            const config = value;
            value = {}; // A key of its own in the cache
            this.#touchCache.set(value, new TouchControls(this, config));
        }
        this.#touchOwn = value;
        this.#refreshTouch();
    }
    get touchControls() {
        return this.#touchControls;
    }
    /**
     * Register a named layout of touch controls, used by the cameras and the scenes by its name (touchControls:
     * "twinStick"). Set again, the cameras and scenes using it get the new controls. A Project registers its touchLayouts.
     * @param {string} name
     * @param {object|null} config - {visible, opacity, controls} as camera.touchControls, null: removes the layout
     */
    static touchLayout(name, config) {
        if(typeof name !== 'string' || name === '') throw new Error('Camera.touchLayout: name must be a non empty string');
        if(config !== null) config = TouchControls._check(config, `Camera.touchLayout("${name}")`);
        TouchControls._setLayout(name, config);
        Camera.cameras.forEach((cam) => {
            cam.#touchCache.delete(name);
            cam.#refreshTouch();
        });
    }
    /** The registered layouts {name: config} (copies), see Camera.touchLayout */
    static get touchLayouts() {
        return Object.fromEntries(TouchControls._layoutNames().map((name) => [name, TouchControls._layout(name)]));
    }
    /**
     * Internal use (Project): the touch controls of the scene shown in the camera. undefined: its own, false: none, a
     * layout name or a config object (the same object each time: its TouchControls is kept)
     */
    _setSceneTouch(value) {
        if(value === this.#touchScene) return;
        this.#touchScene = value;
        this.#refreshTouch();
    }
    // The controls shown: the scene's, else its own; made once per value (a layout removed: none, with a warning)
    #refreshTouch() {
        const value = this.#touchScene !== undefined ? this.#touchScene : this.#touchOwn;
        let next = null;
        if(value !== null && value !== false){
            next = this.#touchCache.get(value) ?? null;
            if(!next){
                const config = typeof value === 'string' ? TouchControls._layout(value) : value;
                if(config === null) console.warn(`[JSGE] Camera${this.name ? ` "${this.name}"` : ''}: no touch layout named "${value}", no touch controls`);
                else {
                    next = new TouchControls(this, config);
                    this.#touchCache.set(value, next);
                }
            }
        }
        if(next === this.#touchControls) return;
        if(this.#touchControls){
            this.#touchControls._releaseAll();
            this.#touchControls._hidden();
        }
        this.#touchControls = next;
    }
    /** Old way to make the night (see the light option): a new light engine, black, returned to add LightEmitters to it */
    initMaskLightEngine() {
        this.#lightOption = null;
        const mask = {x:0,y:0,width:this.dimensions.width,height:this.dimensions.height};
        this.#lightEngine = new maskLightEngine(mask);
        return this.#lightEngine;
    }

    // Private methodes
    #setListeners() {
    if (Camera.mouseEvent) return;
    Camera.mouseEvent = true;
    // The touch controls of the cameras are pressed through Input (a finger on a control is not a MouseLeft)
    Input._setTouchLayers(() => Camera.cameras.map((cam) => cam.#touchControls).filter(Boolean));
    Input._setCameras(() => Camera.cameras);
    // Update the mouse position of every camera from a pointer event
    const updatePointer = (e) => {
        Camera.cameras.forEach((cam) => {
        const rect = cam.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = (e.clientX - rect.left) * (cam.canvas.width / rect.width);
        const y = (e.clientY - rect.top) * (cam.canvas.height / rect.height);
        const origin = cam.canvasPosition; // Child cameras are positioned relative to their parent
        const inside = x >= origin.x && x <= origin.x + cam.dimensions.width &&
                        y >= origin.y && y <= origin.y + cam.dimensions.height;
        if (inside) {
            cam.#cameraMousePosition = { x: x - origin.x, y: y - origin.y };
            if (cam.#onMouseMove) cam.#onMouseMove(cam.cameraMousePosition);
            cam.#isMouseOver = true;
        } else {
            cam.#isMouseOver = false;
        }
        });
    };
    // On touch screens a tap fires no pointermove : the position is also updated on pointerdown/pointerup.
    // Capture phase on window so the position is up to date before any other listener (pointer events are
    // always dispatched before the compatibility mouse events mousedown/mouseup/click used by the gadgets)
    window.addEventListener("pointermove", updatePointer, { capture: true });
    window.addEventListener("pointerdown", updatePointer, { capture: true });
    window.addEventListener("pointerup", updatePointer, { capture: true });
    document.documentElement.addEventListener("pointerleave", (e) => {
        // A touch pointer "leaves" the document right after pointerup, before the click is dispatched :
        // keep the last tap position (like the sticky :hover of mobile browsers)
        if (e.pointerType === "touch") return;
        Camera.cameras.forEach((cam) => {
            cam.#isMouseOver = false;
        })
    })
    }
    _addToDrawList(elem,zOrder){
        this.#drawList.push({el:elem,zOrder:zOrder});
    }
    /**
     * Draw again the last picture of the camera in the canvas (internal use: Project.draw, several main cameras over one
     * another: each one has its own frame limiter, the pictures are put together again when one of them changes)
     * @param {boolean} clear - The first camera of the canvas: its rectangle is cleared first
     */
    _present(clear){
        const {x, y} = this.position;
        if(clear) this.ctx.clearRect(x, y, this.dimensions.width, this.dimensions.height);
        this.ctx.drawImage(this.cameraCanvas, x, y);
    }
    // Scenes with a navigation (see Scene) drawn in this camera, then in its child cameras drawn over it
    #menuScenes(){
        return [...this.#drawnScenes.filter((scene)=>scene.navigation).map((scene)=>({scene, cam: this})),
            ...this.#childCameras.flatMap((childCamera)=>childCamera.#menuScenes())];
    }
    // elements: the items of the scene, scene: the Scene object (its onUpdate is called on the next frame), over: drawn
    // after everything else, whatever the zOrder (a scene opened over another one in the same camera)
    _addToDrawScene(elements, scene = null, over = false){
        this.#scenes.push({items: elements, scene, over});
        if(scene && !this.#drawnScenes.includes(scene)) this.#drawnScenes.push(scene);
    }
    // The drawn sprite (rotation included) or its hitbox (moved by the rotation) is in view
    #isElementInView(el){
        const frame = el._frame;
        const width = frame.width*el.scale, height = frame.height*el.scale;
        const drawn = drawBounds(el, el.position.x, el.position.y, width, height);
        const box = moveBox(el, {left: el.position.x, right: el.position.x + width, top: el.position.y, bottom: el.position.y + height});
        return this._isInView(drawn.x, drawn.y, drawn.width, drawn.height) ||
            this._isInView(box.left, box.top, box.right - box.left, box.bottom - box.top);
    }
    #updateVisibleElements(){
        this.#applyFollow();
        this.#visibleElements = [];
        this.#obstacles = [];
        this.#groups = new Map();
        this.#grids = new Map();
        this.#obstacleGrid = null;
        this.#fallers = [];
        this.#rays = [];
        const addToGroup = (el)=>{
            const group = el?.group;
            if(typeof group !== 'string') return;
            if(!this.#groups.has(group)) this.#groups.set(group, []);
            this.#groups.get(group).push(el);
        };
        this.#frameId++;
        this.#scenes.forEach(({items})=>{
            items.forEach((item)=>{
                const el = item.el;
                if(isDecorLayer(el)) return; // Screen space, parallax, repeated: blocks nothing, collides with nothing
                addToGroup(el);
                if(el instanceof GameElement){
                    if(this.#isElementInView(el)) this.#visibleElements.push(el);
                    if(el.elevation > 0) this.#obstacles.push(el); // Elevation <= 0: decor (a blockedAt is > 0)
                } else if(typeof el?._obstaclesIn === 'function'){ // TileMap
                    this.#obstacles.push(el);
                } else if(el?.constructor?.jsonType === 'Entity'){
                    if(el.elevation !== null && el.elevation > 0) this.#obstacles.push(el); // Entity blocking the others
                    if(el.gravity) this.#fallers.push(el);
                }
            });
        });
        // Entities drawn directly (entity.draw(camera))
        this.#drawList.forEach(({el})=>{
            if(isDecorLayer(el)) return;
            addToGroup(el);
            if(el?.constructor?.jsonType !== 'Entity') return;
            if(el.elevation !== null && el.elevation > 0) this.#obstacles.push(el);
            if(el.gravity) this.#fallers.push(el);
        });
        if(FrameStats.enabled){
            this.#scenes.forEach(({items})=>items.forEach((item)=>FrameStats.countObject(item.el)));
            this.#drawList.forEach(({el})=>FrameStats.countObject(el));
            this.#obstacles.forEach((el)=>FrameStats.countObstacle(el));
        }
        this.#childCameras.forEach((childCamera)=>childCamera.#updateVisibleElements());
    }
    /**
     * Elements visible by this camera during the current frame
     */
    get _visibleElements(){
        return this.#visibleElements;
    }
    /**
     * Elements and tile maps of the scenes drawn by this camera that can block an entity (whole scenes, not only
     * the field of the camera: an entity leaving the view still bumps into them)
     */
    get _obstacles(){
        return this.#obstacles;
    }
    /**
     * Obstacles that may block an entity moving through an area (internal use: Entity blocking), in the order of
     * _obstacles: all of them when they are few, else the ones of the cells of the area in a spatial grid (the tile
     * maps are always returned: they find their own cells)
     * @param {object} area - {left, right, top, bottom} in world coordinates
     */
    _obstacleCandidates(area){
        const list = this.#obstacles;
        if(list.length < Camera._gridMin) return list;
        if(!this.#obstacleGrid) this.#obstacleGrid = new SpatialGrid(list, (obj) => typeof obj._obstaclesIn === 'function' ? UNBOUNDED : obj.hitBox);
        return this.#obstacleGrid.query(area);
    }
    /** An obstacle (entity or element) moved during the frame (internal use): its place in the grid of the obstacles */
    _obstacleMoved(obj){
        if(this.#obstacleGrid?.has(obj)) this.#obstacleGrid.move(obj, obj.hitBox);
    }
    /** Entities with a gravity of the drawn scenes during the current frame (internal use: moving platforms) */
    get _fallers(){
        return this.#fallers;
    }
    /** Entities and elements of the drawn scenes by group, during the current frame (internal use: Entity collidesWith) */
    get _groups(){
        return this.#groups;
    }
    /**
     * Objects of a group that may touch a box (internal use: Entity collidesWith), in the order of the group: the
     * whole group when it is small, else the objects of the cells of the box in a spatial grid of the group
     * @param {string} group
     * @param {object} box - {left, right, top, bottom} in world coordinates
     */
    _groupCandidates(group, box){
        const list = this.#groups.get(group);
        if(!list) return [];
        if(list.length < Camera._gridMin) return list;
        let grid = this.#grids.get(group);
        if(!grid){
            grid = new SpatialGrid(list, (obj) => obj._collisionBounds ?? obj.hitBox); // The whole collision shape (a turned box is bigger)
            this.#grids.set(group, grid);
        }
        return grid.query(box);
    }
    /** Place of an object in its group during the frame (internal use: the order of the collision tests), -1: not in it */
    _groupOrder(group, obj){
        const grid = this.#grids.get(group);
        return grid ? grid.indexOf(obj) : (this.#groups.get(group)?.indexOf(obj) ?? -1);
    }
    /** An object of a group moved during the frame (internal use): its place in the spatial grid of its group */
    _objectMoved(obj){
        const grid = this.#grids.get(obj?.group);
        if(grid?.has(obj)) grid.move(obj, obj._collisionBounds ?? obj.hitBox);
    }
    get _frameId(){
        return this.#frameId;
    }
    // Drawing of the world: a point of the world is at zoom * point - offset in the camera. The offset is in whole pixels
    // of the camera (the scroll rounded), moved by the shake (pixels of the camera whatever the zoom)
    #drawOffset(){
        return {x: Math.round(this.#scroll.x * this.#zoom) - this.#shakeOffset.x, y: Math.round(this.#scroll.y * this.#zoom) - this.#shakeOffset.y};
    }
    #applyScroll(){
        this.cameraCtx.save();
        const {x, y} = this.#drawOffset();
        this.cameraCtx.translate(-x, -y);
        if(this.#zoom !== 1) this.cameraCtx.scale(this.#zoom, this.#zoom);
    }
    /**
     * The part of the world drawn in this frame (internal use: the drawing of the tile maps, the light mask, the hitboxes...):
     * {x, y, width, height, zoom}, the scroll rounded and moved by the shake. A point p of the world is drawn at
     * (p - x) * zoom in the camera.
     */
    get _view(){
        const {x, y} = this.#drawOffset(), z = this.#zoom;
        return {x: x / z, y: y / z, width: this.#dimensions.width / z, height: this.#dimensions.height / z, zoom: z};
    }
    /**
     * The part seen in the coordinates of the object being drawn (internal use: culling, repeated elements):
     * {x, y, width, height, zoom}. _view for a world object, moved by its parallax, or the camera rectangle
     * (pixels of the camera) for an object in screen space.
     */
    get _drawView(){
        return this.#objectView ?? this._view;
    }
    #removeScroll(){
        this.cameraCtx.restore();
    }
    // Draw an object of the scenes or of the draw list (scroll applied): an object in screen space (see Entity space)
    // is drawn without the scroll, at its position in pixels of the camera
    // Paused objects of a scene (see Time.pause, Scene pauseMode), null: drawn without a Scene object
    static #isFrozen(scene){
        return Time.paused && scene?.pauseMode !== 'always';
    }
    #drawObject(el, frozen = false, blocked = false){
        this.#frozen = frozen;
        this.#blocked = blocked;
        try {
            const parallax = el.space === 'screen' ? null : el.parallax;
            const moved = parallax && (parallax.x !== 1 || parallax.y !== 1);
            if(el.space !== 'screen' && !moved) return el._processDraw(this);
            const ctx = this.cameraCtx, z = this.#zoom;
            ctx.save();
            if(moved){
                // Drawn where the world point position + (1 - parallax) * scroll is drawn: moved by a part of the
                // scrolling, in whole pixels of the camera. The scroll counted from the top left corner the camera
                // has without zoom: zoomed, a parallax 0 decor is zoomed around the center of the camera.
                const {width, height} = this.#dimensions;
                const shift = (factor, scroll, size) => Math.round((1 - factor) * (scroll * z + size / 2 * (1 - z))) / z;
                const dx = shift(parallax.x, this.#scroll.x, width), dy = shift(parallax.y, this.#scroll.y, height);
                ctx.translate(dx, dy);
                const view = this._view;
                this.#objectView = {...view, x: view.x - dx, y: view.y - dy};
            } else {
                const {x, y} = this.#drawOffset();
                if(z !== 1) ctx.scale(1 / z, 1 / z); // Cancel the zoom, the scroll and the shake
                ctx.translate(x, y);
                this.#objectView = {x: 0, y: 0, ...this.#dimensions, zoom: 1};
            }
            try {
                el._processDraw(this);
            } finally {
                this.#objectView = null;
                ctx.restore();
            }
        } finally {
            this.#frozen = false;
            this.#blocked = false;
        }
    }
    /**
     * The object being drawn is paused (internal use: see Time.pause, Scene pauseMode): it is drawn, its behaviour,
     * physics, animation and effects do not run
     */
    get _frozen(){
        return this.#frozen;
    }
    /** The object being drawn is under a modal scene (internal use: see Project.openScene): the gadgets ignore the mouse */
    get _blocked(){
        return this.#blocked;
    }
    /**
     * Point of the world seen by this camera to its position in pixels of the camera (0, 0: top left corner), e.g. to
     * put an object in screen space where it was in the world (see Entity space)
     * @param {object} point - {x, y} in the world
     * @returns {object} {x, y} in pixels of the camera
     */
    /**
     * First object met by a ray going from a point to another one, in the scenes drawn by this camera (during the
     * current frame). The ray meets the walls (blockedAt) and the objects of groups; a shape holding its start is not
     * met, nor the objects given as from and to.
     * @param {object|Entity|GameElement} from - A point {x, y} of the world, or an object (the center of its hitBox)
     * @param {object|Entity|GameElement} to - Same
     * @param {object} options
     * @param {number} options.blockedAt - Meets the walls blocking an entity with this blockedAt: elements, entities
     *   (elevation), tile map cells of elevation >= blockedAt, their hitBox (slopes: their line). A one way obstacle only
     *   from its blocking side. null or absent: no wall
     * @param {number} options.plane - With blockedAt, the walls of this plane only (see Entity plane), absent: every plane
     * @param {string[]} options.groups - Meets the entities and elements of these groups, by their collision shape
     * @param {object|object[]} options.ignore - Objects never met (the shooter)
     * @returns {object|null} {object, x, y, distance, normal: {x, y}, cell: {column, row} for a tile map, else null},
     *   null: nothing met
     */
    raycast(from, to, options){
        return this.#cast(from, to, options, false, 'raycast')[0] ?? null;
    }
    /**
     * Every object met by a ray (see raycast()), the nearest first: each object once (a tile map at its first cell met)
     * @returns {object[]} The hits
     */
    raycastAll(from, to, options){
        return this.#cast(from, to, options, true, 'raycastAll');
    }
    /**
     * Nothing stops a ray between two points or objects (see raycast(), its options): a guard sees the player
     * @returns {boolean}
     */
    lineOfSight(from, to, options){
        return this.#cast(from, to, options, false, 'lineOfSight').length === 0;
    }
    #cast(from, to, options, all, name){
        const where = `Camera.${name}`;
        checkRayOptions(options, where);
        const skip = [from, to].filter((value) => value?.constructor?.jsonType === 'Entity' || value?.constructor?.jsonType === 'GameElement');
        return castRay([this], rayPoint(from, where, 'from'), rayPoint(to, where, 'to'), options ?? {}, all, skip);
    }
    // A ray cast during this frame (internal use: debug drawing of the hitboxes)
    _debugRay(from, to, hit){
        if(Camera._debug.hitboxes && this.#rays.length < 1000) this.#rays.push({from, to, hit});
    }
    worldToScreen(point){
        Camera.#checkPoint(point, 'worldToScreen');
        return {x: (point.x - this.#scroll.x) * this.#zoom, y: (point.y - this.#scroll.y) * this.#zoom};
    }
    /**
     * Position in pixels of the camera (0, 0: top left corner) to the point of the world seen there
     * @param {object} point - {x, y} in pixels of the camera
     * @returns {object} {x, y} in the world
     */
    screenToWorld(point){
        Camera.#checkPoint(point, 'screenToWorld');
        return {x: point.x / this.#zoom + this.#scroll.x, y: point.y / this.#zoom + this.#scroll.y};
    }
    static #checkPoint(point, where){
        if(point === null || typeof point !== 'object' || !Number.isFinite(point.x) || !Number.isFinite(point.y))
            throw new Error(`Camera.${where}: point must be {x, y}`);
    }
    /**
     * Check if a rectangle (in world coordinates) is visible in the camera, scrolling and zoom included (in pixels of the
     * camera while an object in screen space is drawn)
     */
    _isInView(x,y,width,height){
        const view = this._drawView; // The shake moves the part of the world seen
        return((x+width>view.x)&&(x<view.x+view.width)&&
        (y+height>view.y)&&(y<view.y+view.height));
    }
    // The frame clock moves by whole frame durations (not to the current time): on a screen whose refresh rate is not a
    // multiple of targetFPS (75 Hz, 144 Hz...) some screen refreshes run a frame and some do not, so the game keeps
    // targetFPS frames per second on average (its speed is the same on every screen). Late by more than one frame
    // (hidden tab, slow frames): the clock restarts from now, the lost frames are not run.
    #isNewFrame(){
        const time = performance.now();
        if(this.#updateTime === undefined){
            this.#updateTime = time;
        } else {
            if(time - this.#updateTime + this.#toleranceDelta < this.#frameDuration) return false;
            this.#updateTime += this.#frameDuration;
            if(time - this.#updateTime >= this.#frameDuration) this.#updateTime = time;
        }
        this.#newFrame = true;
        return true;
    }
    #renderClear(){
        if(this.backgroundType === "color"){
            this.cameraCtx.drawImage(this.cacheCanvas, 0, 0);
            return;
        }
        const {width, height} = this.backgroundImageDimension;
        if(!width || !height) return; // Avoid an infinite tiling loop with an empty image
        const pos = this.backgroundImagePosition || {x:0, y:0};
        const ctx = this.cameraCtx, cam = this.#dimensions;
        // backgroundImageZoom: the image zoomed around the center of the camera; the part to cover is then smaller
        const zoom = this.#backgroundImageZoom ? this.#zoom : 1;
        const area = {left: cam.width / 2 * (1 - 1 / zoom), top: cam.height / 2 * (1 - 1 / zoom), right: cam.width / 2 * (1 + 1 / zoom), bottom: cam.height / 2 * (1 + 1 / zoom)};
        ctx.save();
        if(zoom !== 1){
            ctx.translate(cam.width / 2, cam.height / 2);
            ctx.scale(zoom, zoom);
            ctx.translate(-cam.width / 2, -cam.height / 2);
        }
        const x0 = Math.round(pos.x), y0 = Math.round(pos.y);
        if(!this.backgroundImageLoop){ // Single image drawn at its position (fill: camera size, imageSize: image size)
            ctx.drawImage(this.cacheCanvas, x0, y0);
        } else { // Loop: tile the image over the part to cover, from the tile holding its top left corner
            const startX = x0 + Math.floor((area.left - x0) / width) * width;
            const startY = y0 + Math.floor((area.top - y0) / height) * height;
            for(let x = startX; x < area.right; x += width){
                for(let y = startY; y < area.bottom; y += height){
                    ctx.drawImage(this.cacheCanvas, x, y); // Parts outside the camera canvas are clipped by the canvas itself
                }
            }
        }
        ctx.restore();
    }
    #updateCacheCanvas() {
        if(this.cacheCanvas) {
            const cacheCtx = this.cacheCanvas.getContext('2d');
            cacheCtx.clearRect(0,0,this.dimensions.width,this.dimensions.height)
            if(this.backgroundType === "color") {
                cacheCtx.fillStyle = this.backgroundColor;
                cacheCtx.fillRect(0, 0, this.dimensions.width, this.dimensions.height);
            } else if(this.backgroundType === "image") {
                if(this.backgroundImage){
                    if(!this.backgroundImageFillStyle || this.backgroundImageFillStyle === "fill"){
                        this.cacheCanvas.width = this.dimensions.width;
                        this.cacheCanvas.height = this.dimensions.height;
                        this.backgroundImageDimension = {width: this.dimensions.width, height: this.dimensions.height};
                        if(!this.#backgroundImagePosition) this.backgroundImagePosition = {x:0,y:0};
                    }else {
                        this.cacheCanvas.width = this.backgroundImage.width;
                        this.cacheCanvas.height = this.backgroundImage.height;
                        this.backgroundImageDimension = {width: this.backgroundImage.width, height: this.backgroundImage.height};
                        if(!this.#backgroundImagePosition) this.backgroundImagePosition = {x:0,y:0};
                    }
                    cacheCtx.imageSmoothingEnabled = this.#smoothing; // Background image stretched to the camera size
                    cacheCtx.drawImage(this.backgroundImage, 0, 0, this.#backgroundImageDimension.width, this.#backgroundImageDimension.height);
                }
            }
        }
    }

    //Setters
    set position(position) {
        this.#position = position;
    }
    set dimensions(dimensions) {
        if(!(dimensions instanceof Object) || !('width' in dimensions) || !('height' in dimensions)) {
            throw new Error("Invalid dimensions object, dimensions must be {width, height}");
        }
        this.#dimensions = dimensions;
        if(this.cacheCanvas) {
            this.cacheCanvas.width = dimensions.width;
            this.cacheCanvas.height = dimensions.height;
            this.#updateCacheCanvas();
        }
        this.cameraCanvas.width = dimensions.width;
        this.cameraCanvas.height = dimensions.height;
        if(this.#lightOption) this.light = this.#lightOption; // The night covers the new size
    }
    set canvas(canvas){
        if(canvas instanceof HTMLCanvasElement) {
            this.#canvas = canvas;
        } else {
            throw new Error("Invalid canvas object");
        }
    }
    set cameraCanvas(cameraCanvas){
        if(cameraCanvas instanceof HTMLCanvasElement) {
            this.#cameraCanvas = cameraCanvas;
        } else {
            throw new Error("Invalid camera canvas object");
        }
    }
    set backgroundType(backgroundType) {
        if(backgroundType !== "color" && backgroundType !== "image" && backgroundType !== null) {
            throw new Error("Invalid background type, must be 'color', 'image' or null");
        }
        this.#backgroundType = backgroundType;
    }
    set backgroundColor(backgroundColor) {
        this.#backgroundColor = backgroundColor;
        this.#updateCacheCanvas();
    }
    set backgroundImage(backgroundImage) {
        this.#backgroundImageSrc = backgroundImage;
        try {
            const img = new Image();
            img.src = backgroundImage;
            img.onload = () => {
                this.#backgroundImage = img;
                this.#backgroundType = 'image';
                this.#updateCacheCanvas();
            }
            img.onerror = () => {
                throw new Error("Invalid background image path");
            }
        } catch (error) {
            throw new Error("Invalid background image path");
        }
    }
    set backgroundImageVelocity(velocity) {
        if(velocity && typeof velocity === 'object' && 'x' in velocity && 'y' in velocity) {
            this.#backgroundImageVelocity = velocity;
            if(!this.#backgroundImagePosition) {
                this.#backgroundImagePosition = {x:0,y:0};
            }
        } else {
            throw new Error("Invalid velocity object, must be an object with x and y properties");
        }
    }
    set backgroundImageLoop(loop) {
        this.#backgroundImageLoop = loop;
    }
    set backgroundImageFillStyle(style) {
        if (style !== 'fill' && style !== 'imageSize')
            throw new Error("Invalid style, style must be 'fill' or 'imageSize")
        this.#backgroundImageFillStyle = style
        this.#updateCacheCanvas()
    }
    set backgroundImageDimension(dimensions) {
        if(!(dimensions instanceof Object) || !('width' in dimensions) || !('height' in dimensions)) {
            throw new Error("Invalid dimensions object, dimensions must be {width, height}");
        }
        this.#backgroundImageDimension = dimensions;
    }
    set backgroundImagePosition(position) {
        if(!(position instanceof Object) || !('x' in position) || !('y' in position)) {
            throw new Error("Invalid position object, position must be {x,y}");
        }
        this.#backgroundImagePosition = position;
    }
    set ctx(ctx) {
        if(ctx instanceof CanvasRenderingContext2D) {
            this.#ctx = ctx;
        } else {
            throw new Error("Invalid context object");
        }
    }
    set cameraCtx(cameraCtx) {
        if(cameraCtx instanceof CanvasRenderingContext2D) {
            this.#cameraCtx = cameraCtx;
        } else {
            throw new Error("Invalid camera context object");
        }
    }
    set cacheCanvas(cacheCanvas) {
        if(cacheCanvas instanceof HTMLCanvasElement) {
            this.#cacheCanvas = cacheCanvas;
        }
    }
    set targetFPS(targetFPS){
        if(typeof targetFPS !== 'number' || !(targetFPS > 0))
            throw new Error("Invalid targetFPS, must be a number > 0");
        this.#targetFPS = targetFPS;
        this.#frameDuration = 1000/targetFPS;
    }
    set toleranceDelta(tolerance){
        this.#toleranceDelta=tolerance;
    }
    set onMouseMove(callback){ // null: no callback
        if(callback !== null && typeof callback !== 'function') {
            throw new Error("Invalid callback, must be a function or null");
        }
        this.#onMouseMove = callback;
    }
    set name(name){
        this.#name = checkName(name);
    }
    set onUpdate(callback){ // null: no callback
        if(callback !== null && typeof callback !== 'function'){
            throw new Error("Invalid callback, must be a function or null");
        }
        this.#onUpdate = callback;
    }
    set postProcess(callback){ // null: no callback
        if(callback !== null && typeof callback !== 'function'){
            throw new Error("Invalid callback, must be a function or null");
        }
        this.#postProcess = callback;
    }

    //Getters
    get position() {
        return this.#position;
    }
    get dimensions() {
        return this.#dimensions;
    }
    get scroll() {
        return this.#scroll;
    }
    // A child camera (internal use: Sound, the main camera is the first camera that is not a child)
    get _isChild() {
        return this.#childCamera;
    }
    get ctx() {
        return this.#ctx;
    }
    get canvas(){
        return this.#canvas;
    }
    get cameraCanvas(){
        return this.#cameraCanvas;
    }
    get cameraCtx(){
        return this.#cameraCtx;
    }
    get backgroundType(){
        return this.#backgroundType;
    }
    get backgroundColor(){
        return this.#backgroundColor;
    }
    get backgroundImage(){
        return this.#backgroundImage;
    }
    get backgroundImageVelocity() {
        return this.#backgroundImageVelocity;
    }
    get backgroundImageLoop() {
        return this.#backgroundImageLoop;
    }
    get backgroundImagePosition() {
        return this.#backgroundImagePosition;
    }
    get backgroundImageFillStyle(){
        return this.#backgroundImageFillStyle;
    }
    get backgroundImageDimension(){
        return this.#backgroundImageDimension;
    }
    get cacheCanvas() {
        return this.#cacheCanvas;
    }
    get targetFPS() {
        return this.#targetFPS;
    }
    /**
     * Smooth the images drawn scaled or rotated (true), or keep sharp pixels (false, for pixel art).
     * A TileMap is only smoothed when its own smoothing option is true too.
     */
    get smoothing() {
        return this.#smoothing;
    }
    /**
     * Scale of the world, a number > 0: 2 shows the world twice bigger (half of it), 0.5 twice smaller. Changing it keeps
     * the center of the view in place. The objects in screen space (HUD), the background image (see
     * backgroundImageZoom), postProcess and the touch controls are not zoomed. A whole zoom (2, 3...) with smoothing
     * false keeps sharp pixels.
     */
    get zoom() {
        return this.#zoom;
    }
    set zoom(zoom) {
        zoom = Camera.#checkZoom(zoom);
        const {width, height} = this.#dimensions;
        this.#scroll.x += (width / this.#zoom - width / zoom) / 2;
        this.#scroll.y += (height / this.#zoom - height / zoom) / 2;
        this.#zoom = zoom;
    }
    /**
     * Change the zoom keeping a point of the world at its place in the camera (zoom under the mouse:
     * cam.zoomAt(cam.zoom * 1.1, cam.worldMousePosition))
     * @param {number} zoom - The new zoom (> 0)
     * @param {object} point - {x, y} in the world
     */
    zoomAt(zoom, point){
        zoom = Camera.#checkZoom(zoom);
        Camera.#checkPoint(point, 'zoomAt');
        // The point stays at (point - scroll) * zoom in the camera
        this.#scroll.x = point.x - (point.x - this.#scroll.x) * this.#zoom / zoom;
        this.#scroll.y = point.y - (point.y - this.#scroll.y) * this.#zoom / zoom;
        this.#zoom = zoom;
    }
    /**
     * Scroll the camera so that a point of the world is at its center (the zoom counted). A followed entity (see follow())
     * takes the scroll back on the next frame.
     * @param {object} point - {x, y} in the world
     */
    centerOn(point){
        Camera.#checkPoint(point, 'centerOn');
        this.#scroll.x = point.x - this.#dimensions.width / this.#zoom / 2;
        this.#scroll.y = point.y - this.#dimensions.height / this.#zoom / 2;
    }
    /** The background image is zoomed with the world, around the center of the camera (boolean, default false) */
    get backgroundImageZoom() {
        return this.#backgroundImageZoom;
    }
    set backgroundImageZoom(zoom) {
        if(typeof zoom !== 'boolean') throw new Error('Invalid backgroundImageZoom, must be a boolean');
        this.#backgroundImageZoom = zoom;
    }
    static #checkZoom(zoom) {
        if(typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom <= 0) throw new Error('Invalid zoom, must be a number > 0');
        return zoom;
    }
    set smoothing(smoothing) {
        if(typeof smoothing !== 'boolean') throw new Error('Invalid smoothing, must be a boolean');
        this.#smoothing = smoothing;
        this.#updateCacheCanvas();
    }
    /** Duration of a frame in ms (internal use) */
    get _frameDuration() {
        return this.#frameDuration;
    }
    get toleranceDelta() {
        return this.#toleranceDelta;
    }
    get onMouseMove(){
        return this.#onMouseMove;
    }
    get name(){
        return this.#name;
    }
    get cameraMousePosition(){
        return this.#cameraMousePosition;
    }
    /** Position of the camera on the main canvas (sum of the parents positions for child cameras) */
    get canvasPosition(){
        if(!this.#parentCamera) return {x: this.position.x, y: this.position.y};
        const parent = this.#parentCamera.canvasPosition;
        return {x: parent.x + this.position.x, y: parent.y + this.position.y};
    }
    get worldMousePosition(){
        return {x: this.#cameraMousePosition.x / this.#zoom + this.#scroll.x, y: this.#cameraMousePosition.y / this.#zoom + this.#scroll.y};
    }
    get onUpdate(){
        return this.#onUpdate;
    }
    get postProcess(){
        return this.#postProcess;
    }
    get isMouseOver(){
        return this.#isMouseOver;
    }
    // Parent camera of a child camera, null otherwise (internal use: export)
    get _parentCamera(){
        return this.#parentCamera;
    }
}
deprecatedAlias(Camera, 'onMouseMouve', 'onMouseMove');
export  {Camera};
