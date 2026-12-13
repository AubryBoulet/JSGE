/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// A light of a scene: a circle (or a cone) cut in the night of the cameras having a light option (Camera light).
// It is an object of its scene: each scene has its own lights, it can be anchored to an entity, made from a template,
// cloned, and given a behaviour (onUpdate) and a state (assign).
// The light draws its own shape in the mask of the camera (_drawInMask): the light engine does not assume a circle,
// so another kind of shape (a visibility polygon for shadows) can be drawn the same way.
// With shadows, the objects whose elevation reaches its blockedAt stop it (see shadows.js); it goes a few pixels into
// them (penetration: the faces turned to the light are lit), never further than the obstacle.
import { applyOptions, checkOptions, checkName, defineObjectMeta, exportAssigns, compact, cloneState, copyState } from "./options.js";
import { checkAnchor, sameSpace, emitterPoint, anchorJSON } from "./anchor.js";
import { Entity } from "./entity.js";
import { FrameStats } from "./frameStats.js";
import { lightObstacles, visibilityPolygon } from "./shadows.js";

const DEFAULTS = { radius: 100, color: null, gradient: null, angleRange: 360, direction: 0, softness: 0, shadows: false, blockedAt: 1, penetration: 4 };

function checkNumber(value, name, { min = -Infinity, max = Infinity, above = false } = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (above && value <= min))
        throw new Error(`Invalid Light ${name}, must be a number${above ? ` > ${min}` : min > -Infinity ? ` >= ${min}` : ''}${max < Infinity ? ` <= ${max}` : ''}`);
    return value;
}

class Light {
    #position = { x: 0, y: 0 };
    #radius = DEFAULTS.radius;
    #color = DEFAULTS.color;         // Tint of the lit area (CSS color, with transparency), null: no tint
    #gradient = DEFAULTS.gradient;   // Tint as a radial gradient [[offset, color]...] from the center (0) to the edge (1)
    #angleRange = DEFAULTS.angleRange; // Opening in degrees: 360 a circle, less a cone
    #direction = DEFAULTS.direction; // Direction of a cone in degrees (0: right, 90: down)
    #softness = DEFAULTS.softness;   // Part of the radius over which the light fades out, 0: hard edge
    #shadows = DEFAULTS.shadows;     // The obstacles stop the light
    #blockedAt = DEFAULTS.blockedAt; // Elevation from which an object stops the light (shadows)
    #penetration = DEFAULTS.penetration; // Pixels the light goes into the obstacles (shadows)
    #shadow = null;     // Shadow of the frame: {cam, frameId, inputs, key, polygon, solids, x, y}
    #visible = true;
    #name = null;
    #anchor = null;
    #onUpdate = null;
    #scenes = new Set();
    #destroyed = false;
    #cut = null;        // Canvas: the shape cut in the night (opaque where it is removed)
    #tint = null;       // Canvas: the tint of the lit area (null: no tint)
    #cacheKey = null;   // What the canvases were drawn for

    static jsonType = 'Light';
    static #optionKeys = ['radius', 'color', 'gradient', 'angleRange', 'direction', 'softness', 'shadows', 'blockedAt', 'penetration', 'visible', 'onUpdate', 'script', 'name'];

    // Use Light.create()
    constructor() {}

    /**
     * Create a light, to add to a scene drawn by a camera having a light option (Camera light: the night)
     * @param {object} options
     * @param {object} options.position - Center of the light in the world {x, y} (default {x: 0, y: 0})
     * @param {number} options.radius - Radius in pixels (default 100)
     * @param {string} options.color - Tint of the lit area, a CSS color with transparency, e.g. "rgba(255, 170, 60, 0.3)" (default null: no tint)
     * @param {Array} options.gradient - Tint as a radial gradient from the center to the edge: [[0, color], [1, color]...] (default null)
     * @param {number} options.angleRange - Opening in degrees: 360 a full circle, less a cone (default 360)
     * @param {number} options.direction - Direction of a cone in degrees, 0: right, 90: down (default 0)
     * @param {number} options.softness - Part of the radius over which the light fades out, from 0 (hard edge) to 1 (default 0)
     * @param {boolean} options.visible - The light is on (default true)
     * @param {object} options.anchor - Follow an entity: {to, offset, flip, rotate, destroyWithParent} (default null, see attachTo)
     * @param {Function} options.onUpdate - Behaviour, called on each frame of the scene: onUpdate(light) (default null)
     * @param {string} options.name - Name of the light (default null)
     * @param {Array} assigns - Objects holding your own properties / methods (optional)
     * @returns {Light}
     */
    static create(options, assigns, { overwrite = false } = {}) {
        options = checkOptions(options, 'Light');
        if (assigns !== undefined && assigns !== null && !Array.isArray(assigns)) throw new Error('Invalid assigns, must be an Array of objects');
        const light = applyOptions(new Light(), options, Light.#optionKeys, 'Light', ['position', 'anchor']);
        if (options.position !== undefined) light.position = options.position;
        if (options.anchor !== undefined) light.anchor = options.anchor;
        if (assigns) light.assign(assigns, { overwrite });
        return light;
    }
    /**
     * Copy of the light, added to no scene: its options, its anchor, its callbacks and a deep copy of its state
     * @param {object} options - Options of Light.create() replacing the copied ones, e.g. {position: {x, y}}
     * @param {Array} assigns - Objects whose properties replace the copied state
     * @returns {Light}
     */
    clone(options, assigns) {
        options = checkOptions(options, 'Light');
        const base = {
            position: { ...this.#position }, radius: this.#radius, color: this.#color, gradient: copyState(this.#gradient),
            angleRange: this.#angleRange, direction: this.#direction, softness: this.#softness, shadows: this.#shadows,
            blockedAt: this.#blockedAt, penetration: this.#penetration, visible: this.#visible,
            anchor: this.anchor, onUpdate: this.#onUpdate, script: this.script, name: this.#name,
        };
        return cloneState(this, Light.create({ ...base, ...options }), assigns);
    }
    /**
     * Export the light: the options of Light.create(), the parent of its anchor by its name, its state (assigns)
     * @returns {object}
     */
    toJSON() {
        const json = compact({
            name: this.#name,
            position: { x: this.#position.x, y: this.#position.y },
            radius: this.#radius,
            color: this.#color,
            gradient: this.#gradient ? this.#gradient.map(([offset, color]) => [offset, color]) : null,
            angleRange: this.#angleRange,
            direction: this.#direction,
            softness: this.#softness,
            shadows: this.#shadows,
            blockedAt: this.#blockedAt,
            penetration: this.#penetration,
            visible: this.#visible,
            assigns: exportAssigns(this, 'Light'),
        });
        if (this.#anchor) {
            const anchor = anchorJSON(this.#anchor);
            if (anchor) json.anchor = anchor;
            else console.warn(`[JSGE] Light.toJSON: light${this.#name ? ` "${this.#name}"` : ''} is anchored to an entity without name, anchor not exported`);
        }
        return json;
    }
    /** Add your own properties / methods (see GameElement assign) */
    assign(assigns, { overwrite = false } = {}) {
        assigns.forEach((assign) => {
            if (typeof assign !== 'object' || assign === null) throw new Error(`Light.assign: ${assign} is not an object`);
            for (const key of Object.keys(assign)) {
                if (key in this && !overwrite) console.warn(`assign: "${key}" already exists, ignored. Use overwrite: true to force.`);
                else this[key] = assign[key];
            }
        });
    }
    /**
     * Anchor the light to an entity, its parent: it follows an offset of the parent position on each frame. With flip,
     * a cone turns to the other side when the parent is flipped; with rotate, it turns with the angle of the parent.
     * @param {Entity} parent
     * @param {object} options - {offset (default {x: 0, y: 0}), flip (default true), rotate (default true), destroyWithParent (default true)}
     */
    attachTo(parent, options = {}) {
        this.anchor = { ...checkOptions(options, 'Light.attachTo'), to: parent };
    }
    /** Set the light free from its parent: it stays where it is */
    detach() {
        this.anchor = null;
    }
    /** Remove the light from every scene it was placed in */
    destroy() {
        if (this.#scenes.size) this.#destroyed = true;
        [...this.#scenes].forEach((scene) => scene.remove(this));
        this.#scenes.clear();
    }
    /** Draw the light in a camera without a scene (scene.add(light) is the usual way) */
    draw(camera, zOrder = 0) {
        camera._addToDrawList(this, zOrder);
    }
    _addScene(scene) {
        this.#destroyed = false;
        this.#scenes.add(scene);
    }
    _removeScene(scene) {
        this.#scenes.delete(scene);
    }
    // Lights are given to the light engine before the drawing of the mask, whatever their zOrder (see Camera)
    get _isLight() { return true; }

    // Called by the camera on each frame: behaviour, anchor, then the light is given to the light engine of the camera
    _processDraw(cam) {
        if (this.#destroyed) return;
        if (this.#onUpdate && !cam._frozen) {
            FrameStats.script(this.#onUpdate, this);
            if (this.#destroyed) return;
        }
        if (this.#anchor) {
            this.#anchor.to._updateInFrame(cam); // The parent moves first
            const point = emitterPoint(this.#anchor);
            this.#position.x = point.x;
            this.#position.y = point.y;
        }
        if (this.#visible) cam._addLight(this);
    }
    /** Direction of the cone, the flip and the angle of the parent of the anchor included (degrees) */
    get worldDirection() {
        let direction = this.#direction;
        const anchor = this.#anchor;
        if (anchor) {
            if (anchor.flip && anchor.to.flippedX) direction = 180 - direction;
            if (anchor.flip && anchor.to.flippedY) direction = -direction;
            if (anchor.rotate) direction += anchor.to.angle ?? 0;
        }
        return ((direction % 360) + 360) % 360;
    }
    /**
     * Draw the light in the mask of a camera (internal use: light engine). ctx is the canvas of the mask, (offsetX,
     * offsetY) the world point at its top left corner. mode "cut": the shape removed from the night, "tint": its color.
     * cam: the camera drawing it, whose obstacles cast the shadows (without it: no shadows).
     */
    _drawInMask(ctx, offsetX, offsetY, mode, cam = null) {
        const r = Math.ceil(this.#radius);
        if (r <= 0) return;
        this.#drawShapes(r, this.#shadows && cam ? this.#shadowIn(cam, r) : null);
        const x = Math.round(this.#position.x - r - offsetX), y = Math.round(this.#position.y - r - offsetY);
        const canvas = mode === 'cut' ? this.#cut : this.#tint;
        if (canvas) ctx.drawImage(canvas, x, y);
    }
    /** Box of the light in the world {x, y, width, height} (internal use: drawn only when in view) */
    get _box() {
        return { x: this.#position.x - this.#radius, y: this.#position.y - this.#radius, width: this.#radius * 2, height: this.#radius * 2 };
    }
    // The shadow of the light in a camera for this frame: its polygon and the obstacles it goes into, in the coordinates
    // of the shape canvases (the light square); computed again only when the light or the obstacles near it changed
    #shadowIn(cam, r) {
        const shadow = this.#shadow;
        if (shadow?.cam === cam && shadow.frameId === cam._frameId) return shadow;
        const left = Math.round(this.#position.x - r), top = Math.round(this.#position.y - r);
        const area = { left, top, right: left + r * 2, bottom: top + r * 2 };
        const { edges, solids } = lightObstacles(cam, area, this.#blockedAt, this.#anchor?.to ?? null);
        const x = this.#position.x, y = this.#position.y;
        const inputs = JSON.stringify([x, y, r, edges]);
        if (shadow?.inputs === inputs) {
            Object.assign(shadow, { cam, frameId: cam._frameId });
            return shadow;
        }
        // Relative to the canvas of the light (its top left corner at (left, top))
        const polygon = visibilityPolygon(x, y, r, edges).map(([px, py]) => [px + x - left, py + y - top]);
        const local = solids.map((box) => [box.left - left, box.top - top, box.right - box.left, box.bottom - box.top]);
        const key = JSON.stringify([polygon.map(([px, py]) => [Math.round(px * 10), Math.round(py * 10)]), local]);
        this.#shadow = { cam, frameId: cam._frameId, inputs, key, polygon, solids: local };
        return this.#shadow;
    }
    // The shape and the tint, drawn again when one of their options (or the shadow) changes
    #drawShapes(r, shadow = null) {
        const direction = this.#angleRange < 360 ? this.worldDirection : 0;
        const key = JSON.stringify([r, this.#color, this.#gradient, this.#angleRange, direction, this.#softness,
            shadow ? [shadow.key, this.#penetration] : null]);
        if (key === this.#cacheKey) return;
        this.#cacheKey = key;
        const shape = (ctx) => {
            ctx.beginPath();
            if (this.#angleRange >= 360) {
                ctx.arc(r, r, r, 0, Math.PI * 2);
            } else {
                const center = direction * Math.PI / 180, half = this.#angleRange / 2 * Math.PI / 180;
                ctx.moveTo(r, r);
                ctx.arc(r, r, r, center - half, center + half);
                ctx.closePath();
            }
        };
        const canvasOf = (canvas) => {
            canvas ??= document.createElement('canvas');
            canvas.width = r * 2; // Also clears it
            canvas.height = r * 2;
            return canvas;
        };
        // Shape: opaque where the night is removed, fading out over the softness
        this.#cut = canvasOf(this.#cut);
        const cut = this.#cut.getContext('2d');
        let fill = '#000';
        if (this.#softness > 0) {
            fill = cut.createRadialGradient(r, r, 0, r, r, r);
            fill.addColorStop(0, 'rgba(0, 0, 0, 1)');
            fill.addColorStop(Math.max(0, 1 - this.#softness), 'rgba(0, 0, 0, 1)');
            fill.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        const polygonPath = (ctx) => {
            ctx.beginPath();
            shadow.polygon.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
            ctx.closePath();
        };
        if (shadow) { // Only where the light arrives
            cut.save();
            polygonPath(cut);
            cut.clip();
        }
        shape(cut);
        cut.fillStyle = fill;
        cut.fill();
        if (shadow) {
            cut.restore();
            // Into the obstacles along the edge of the lit area, never out of them
            if (this.#penetration > 0 && shadow.solids.length) {
                cut.save();
                cut.beginPath();
                shadow.solids.forEach(([sx, sy, sw, sh]) => cut.rect(sx, sy, sw, sh));
                cut.clip();
                shape(cut);
                cut.clip();
                polygonPath(cut);
                cut.lineWidth = this.#penetration * 2;
                cut.lineJoin = 'round';
                cut.strokeStyle = fill;
                cut.stroke();
                cut.restore();
            }
        }
        // Tint: its color or gradient, faded like the shape (kept where the shape is)
        if (!this.#color && !this.#gradient) { this.#tint = null; return; }
        this.#tint = canvasOf(this.#tint);
        const tint = this.#tint.getContext('2d');
        let color = this.#color;
        if (this.#gradient) {
            color = tint.createRadialGradient(r, r, 0, r, r, r);
            this.#gradient.forEach(([offset, stop]) => color.addColorStop(offset, stop));
        }
        shape(tint);
        tint.fillStyle = color;
        tint.fill();
        tint.globalCompositeOperation = 'destination-in';
        tint.drawImage(this.#cut, 0, 0);
        tint.globalCompositeOperation = 'source-over';
    }

    // Setters / getters
    set position(value) {
        if (value === null || typeof value !== 'object' || !Number.isFinite(value.x) || !Number.isFinite(value.y))
            throw new Error('Invalid Light position, must be {x, y}');
        this.#position = { x: value.x, y: value.y };
    }
    /** Center of the light in the world (the object itself: light.position.x += 2 moves it) */
    get position() { return this.#position; }
    set x(value) { this.#position.x = checkNumber(value, 'x'); }
    get x() { return this.#position.x; }
    set y(value) { this.#position.y = checkNumber(value, 'y'); }
    get y() { return this.#position.y; }
    set radius(value) { this.#radius = checkNumber(value, 'radius', { min: 0, above: true }); }
    get radius() { return this.#radius; }
    set color(value) {
        if (value !== null && (typeof value !== 'string' || value.trim() === '')) throw new Error('Invalid Light color, must be a CSS color or null');
        this.#color = value;
    }
    get color() { return this.#color; }
    set gradient(value) {
        if (value === null) { this.#gradient = null; return; }
        if (!Array.isArray(value) || value.length < 2 || !value.every((stop) => Array.isArray(stop) && stop.length === 2 &&
            typeof stop[0] === 'number' && stop[0] >= 0 && stop[0] <= 1 && typeof stop[1] === 'string'))
            throw new Error('Invalid Light gradient, must be [[offset, color], ...] (at least 2 stops, offsets from 0 to 1) or null');
        this.#gradient = value.map(([offset, color]) => [offset, color]);
    }
    get gradient() { return this.#gradient ? this.#gradient.map(([offset, color]) => [offset, color]) : null; }
    set angleRange(value) { this.#angleRange = checkNumber(value, 'angleRange', { min: 0, max: 360, above: true }); }
    get angleRange() { return this.#angleRange; }
    set direction(value) { this.#direction = checkNumber(value, 'direction'); }
    get direction() { return this.#direction; }
    set softness(value) { this.#softness = checkNumber(value, 'softness', { min: 0, max: 1 }); }
    get softness() { return this.#softness; }
    set shadows(value) {
        if (typeof value !== 'boolean') throw new Error('Invalid Light shadows, must be a boolean');
        this.#shadows = value;
    }
    /** The objects whose elevation reaches blockedAt stop the light (GameElements, entities, blocking cells of the tile maps) */
    get shadows() { return this.#shadows; }
    set blockedAt(value) { this.#blockedAt = checkNumber(value, 'blockedAt', { min: 0, above: true }); }
    /** Elevation from which an object stops the light, when shadows is on (default 1, as an entity) */
    get blockedAt() { return this.#blockedAt; }
    set penetration(value) { this.#penetration = checkNumber(value, 'penetration', { min: 0 }); }
    /** Pixels the light goes into the obstacles that stop it (their faces turned to the light are lit), never further than them */
    get penetration() { return this.#penetration; }
    set visible(value) {
        if (typeof value !== 'boolean') throw new Error('Invalid Light visible, must be a boolean');
        this.#visible = value;
    }
    get visible() { return this.#visible; }
    set name(value) { this.#name = checkName(value); }
    get name() { return this.#name; }
    set onUpdate(callback) {
        if (callback !== null && typeof callback !== 'function') throw new Error('Invalid onUpdate callback, must be a function or null');
        this.#onUpdate = callback;
    }
    get onUpdate() { return this.#onUpdate; }
    /** The light follows an entity: {to, offset, flip, rotate, destroyWithParent} (see attachTo), null: free */
    set anchor(anchor) {
        const checked = checkAnchor(anchor, this, Entity);
        if (checked && !sameSpace(this, checked.to, 'Light')) return; // Refused: the anchor stays as it was
        this.#anchor?.to._removeChild(this);
        this.#anchor = checked;
        checked?.to._addChild(this);
    }
    get anchor() {
        return this.#anchor ? { ...this.#anchor, offset: { ...this.#anchor.offset } } : null;
    }
}

defineObjectMeta(Light);

export { Light };
