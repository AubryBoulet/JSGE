/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {LightEmitter} from './lightEmitter.js';
class maskLightEngine {
    #mask = {
        x:0,
        y:0,
        width:0,
        height:0,
        color:'rgba(0,0,0,1)'
    }
    #lightEmitters = [];
    #zOrder = 999;
    #maskCanvas = document.createElement('canvas');
    #RenderCanvas = document.createElement('canvas');
    _renderCanvasUpToDate = false;
    #lastView = {x: 0, y: 0, zoom: 1}; // Part of the world the mask was drawn for (see Camera _view)
    #sceneLights = []; // Lights of the scenes drawn during the current frame (see Light)
    constructor(mask) {
        this.#mask = {...this.#mask, ...mask}; // Keep default values (ex: color) for missing properties
        this.#maskCanvas.width = mask.width;
        this.#maskCanvas.height = mask.height;
        this.#RenderCanvas.width = mask.width;
        this.#RenderCanvas.height = mask.height;
        this.#updateMaskCanvas();
    }
    // Public methods
    addLightEmitter(x,y,radius,color=null) {
        const lightEmitterInstance = new LightEmitter(this,x, y, radius, color);
        this.#lightEmitters.push(lightEmitterInstance);
        this._renderCanvasUpToDate = false;
        return lightEmitterInstance;
    }
    removeLightEmitter(lightEmitterInstance) {
        this.#lightEmitters = this.#lightEmitters.filter(emitter => emitter !== lightEmitterInstance);
        this._renderCanvasUpToDate = false;
    }
    getLightEmitters() {
        return this.#lightEmitters;
    }
    getRenderCtx(){
        return this.#RenderCanvas.getContext('2d');
    }

    // Private methods
    // sceneLights: the Light objects of the scenes drawn in this frame (they may move on every frame: drawn again)
    _drawLightEmitters(cam, sceneLights = []) {
        if(sceneLights.length || this.#sceneLights.length) this._renderCanvasUpToDate = false;
        this.#sceneLights = sceneLights;
        // The mask stays fixed on screen, emitters are in world coordinates and follow the camera scrolling and zoom
        const { x, y, zoom } = cam._view; // Scroll in whole pixels of the camera, moved by the shake
        const last = this.#lastView;
        if(x !== last.x || y !== last.y || zoom !== last.zoom){
            this.#lastView = { x, y, zoom };
            this._renderCanvasUpToDate = false;
        }
        this.#updateRenderCanvas(cam);
        const ctx = cam.cameraCtx;
        ctx.drawImage(this.#RenderCanvas, this.#mask.x, this.#mask.y);
    }
    #updateMaskCanvas() {
        const maskCtx = this.#maskCanvas.getContext('2d');
        maskCtx.clearRect(0, 0, this.#maskCanvas.width, this.#maskCanvas.height);
        maskCtx.fillStyle = this.#mask.color;
        // The mask canvas is drawn at (mask.x, mask.y), so it is filled from its own origin
        maskCtx.fillRect(0, 0, this.#maskCanvas.width, this.#maskCanvas.height);
    }
    #updateRenderCanvas(cam) {
        if(this._renderCanvasUpToDate) return;
        // The lights are drawn in world coordinates: a point p of the world is at (p - view) * zoom - mask in the canvas
        const { x, y, zoom } = this.#lastView;
        const offsetX = 0, offsetY = 0;
        // Only keep emitters visible in the camera (scrolling included)
        const visibleEmitters = this.#lightEmitters.filter(emitter =>
            cam._isInView(emitter.x-emitter.radius, emitter.y-emitter.radius, emitter.radius*2, emitter.radius*2));
        const renderCtx = this.#RenderCanvas.getContext('2d');
        renderCtx.clearRect(0, 0, this.#RenderCanvas.width, this.#RenderCanvas.height);
        renderCtx.drawImage(this.#maskCanvas, 0, 0);
        const visibleLights = this.#sceneLights.filter((light) => {
            const box = light._box;
            return cam._isInView(box.x, box.y, box.width, box.height);
        });
        renderCtx.save();
        renderCtx.setTransform(zoom, 0, 0, zoom, -x * zoom - this.#mask.x, -y * zoom - this.#mask.y);
        renderCtx.globalCompositeOperation = 'destination-out';
        for (const emitter of visibleEmitters)  { // Make a 'hole' in the mask
            renderCtx.drawImage(emitter._cachCanvas,0,0,emitter.radius*2,emitter.radius*2,
                emitter.x-emitter.radius-offsetX,emitter.y-emitter.radius-offsetY,emitter.radius*2,emitter.radius*2);
        }
        for (const light of visibleLights) light._drawInMask(renderCtx, offsetX, offsetY, 'cut', cam);
        renderCtx.globalCompositeOperation = 'source-over';
        for (const emitter of visibleEmitters){ // Apply the light color filter
            if(emitter.color){
                renderCtx.drawImage(emitter._cachCanvas,emitter.radius*2,0,emitter.radius*2,emitter.radius*2,
                    emitter.x-emitter.radius-offsetX,emitter.y-emitter.radius-offsetY,emitter.radius*2,emitter.radius*2);
            }
        }
        for (const light of visibleLights) light._drawInMask(renderCtx, offsetX, offsetY, 'tint', cam);
        renderCtx.restore();
        renderCtx.globalCompositeOperation = 'source-over';
        this._renderCanvasUpToDate = true;
    }
    // Setters
    set mask(value) {
        // '??' instead of '||' so that 0 is a valid value
        this.#mask.x = value.x ?? this.#mask.x;
        this.#mask.y = value.y ?? this.#mask.y;
        this.#mask.width = value.width ?? this.#mask.width;
        this.#mask.height = value.height ?? this.#mask.height;
        this.#mask.color = value.color ?? this.#mask.color;
        this.#maskCanvas.width = this.#mask.width;
        this.#maskCanvas.height = this.#mask.height;
        this.#RenderCanvas.width = this.#mask.width;
        this.#RenderCanvas.height = this.#mask.height;
        this.#updateMaskCanvas();
        this._renderCanvasUpToDate = false;
    }
    set zOrder(value) {
        this.#zOrder = value;
    }
    // Getters
    get mask() {
        return this.#mask;
    }
    get zOrder() {
        return this.#zOrder;
    }
}

export { maskLightEngine };