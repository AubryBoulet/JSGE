/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {Particle} from "./particle.js";
import { applyOptions, checkOptions, deprecate, deprecatedAlias, checkName, defineObjectMeta, copyMeta } from "./options.js";
import { checkAnchor, sameSpace, emitterPoint, anchorJSON } from "./anchor.js";
import { Entity } from "./entity.js";
import { FrameStats } from "./frameStats.js";
class ParticleEmitter {
    #position={x:0,y:0} // Position of the emitter in the world
    #acceleration={x:0,y:0} // Acceleration added to the particles velocity on each frame
    #speed = {min: 1, max: 3} // Range of the particles speed, a random speed will be chosen from this range for each particle
    #dimensions={width:1,height:1} // Dimensions of the particles
    #colorRange={startColor:"#ffffff",endColor:"#000000"} // Range of colors, a random color will be chosen from this range for each particle
    #colorChangeRate={r:0,g:0,b:0} // Rate at which the particles color changes on each frame
    #lifetime={min:1,max:2} // Range of the particles lifetime in seconds, a random lifetime will be chosen from this range for each particle
    #emissionRate=10 // Number of emissions per second
    #particlesPerEmission=1 // Number of particles emitted per emission
    #emissionDuration=1 // Duration of the emission in seconds, 0 for infinite
    #emissionTime = 0 // Time (ms) the emitter has been emitting: frames of its updates, stopped by the pause
    #isEmitting=false
    #angleRange={min:45,max:90} // Range of the emission angle (in degrees, between 0 and 360). For example a range of 45 to 90 will only emit particles with a random angle between 45 and 90 degrees.
    #direction={x:0,y:-1} // Added to the velocity of each particle. For example a direction of {x:0,y:-1} pushes the particles upwards.
    #particles = [] // Particles emitted by this emitter
    #lastEmittedTime = 0 // Time (ms) since the last emission, used to control the emission rate
    #endCallback = () => {} // Called when the emission is finished and every particle is dead
    #EmitterEnded = true;
    #name = null;
    #anchor = null; // {to, offset, flip, rotate, destroyWithParent}: follows an Entity (see attachTo), null: free
    #scenes = new Set(); // Scenes in which this emitter has been placed (see destroy)
    #tail = null; // {length, width, fade}: each particle draws a trail through its last positions, null: no trail
    // Options applied through the setters by ParticleEmitter.create()
    static #optionKeys = ['position', 'emissionRate', 'particlesPerEmission', 'emissionDuration', 'dimensions', 'lifetime',
        'speed', 'acceleration', 'colorRange', 'colorChangeRate', 'angleRange', 'direction', 'tail', 'script', 'name'];

    static jsonType = 'ParticleEmitter'; // Type written in the exported scenes

    // Use ParticleEmitter.create()
    constructor(x = 0, y = 0) {
        this.#position = {x, y};
    }
    /**
     * Create a particle emitter
     * @param {object} options
     * @param {object} options.position - Position of the emitter in the world {x,y} (default {x:0,y:0})
     * @param {number} options.emissionRate - Number of emissions per second (default 10)
     * @param {number} options.particlesPerEmission - Number of particles per emission (default 1)
     * @param {number} options.emissionDuration - Duration of the emission in seconds, 0 for infinite (default 1)
     * @param {object} options.dimensions - Dimensions of the particles {width,height} (default {width:1,height:1})
     * @param {object} options.lifetime - Lifetime of the particles in seconds {min,max} (default {min:1,max:2})
     * @param {object} options.speed - Speed of the particles in pixels per frame {min,max} (default {min:1,max:3})
     * @param {object} options.acceleration - Added to the particles velocity on each frame {x,y} (default {x:0,y:0})
     * @param {object} options.colorRange - Colors of the particles, hex or rgb {startColor,endColor} (default {startColor:"#ffffff",endColor:"#000000"})
     * @param {object} options.colorChangeRate - Added to the particles color on each frame {r,g,b} (default {r:0,g:0,b:0})
     * @param {object} options.angleRange - Emission angle in degrees {min,max} (default {min:45,max:90})
     * @param {object} options.direction - Added to the velocity of each particle {x,y} (default {x:0,y:-1})
     * @param {object} options.tail - Trail behind each particle, through its last positions (it follows the curves):
     *   {length (positions kept, default 8), width (px, default null: the smallest side of the particles), fade (default
     *   true: thinner and more transparent to its end)}, the color of the particle (default null: no trail)
     * @param {string} options.name - Name of the emitter (default null)
     * @param {object} options.anchor - Follow an entity: {to, offset, flip, rotate, destroyWithParent} (default null, see attachTo)
     * @returns {ParticleEmitter}
     */
    static create(options) {
        options = checkOptions(options, 'ParticleEmitter');
        const emitter = applyOptions(new ParticleEmitter(), options, ParticleEmitter.#optionKeys, 'ParticleEmitter', ['anchor']);
        if (options.anchor !== undefined) emitter.anchor = options.anchor; // Not exported as is (the parent by its name)
        return emitter;
    }

    /**
     * Export the emitter: the options of ParticleEmitter.create() (the live particles are not exported)
     * @returns {object}
     */
    toJSON() {
        const json = {};
        for (const key of ParticleEmitter.#optionKeys) {
            const value = this[key];
            json[key] = (value !== null && typeof value === 'object') ? { ...value } : value;
        }
        if (this.#anchor) {
            const anchor = anchorJSON(this.#anchor);
            if (anchor) json.anchor = anchor;
            else console.warn(`[JSGE] ParticleEmitter.toJSON: emitter${this.name ? ` "${this.name}"` : ''} is anchored to an entity without name, anchor not exported`);
        }
        return json;
    }
    /**
     * Anchor the emitter to an entity, its parent: it emits from an offset of the parent position, on each frame. The
     * offset is mirrored when the parent is flipped (flip) and turns with its angle (rotate), but the emitter itself has no
     * flip nor rotation: change its direction / angleRange yourself when the parent turns (in the onUpdate of the parent).
     * @param {Entity} parent - The entity to follow
     * @param {object} options - {offset: {x, y} (default {x: 0, y: 0}), flip (default true), rotate (default true),
     *   destroyWithParent (default true: destroyed with the parent, else set free)}
     */
    attachTo(parent, options = {}) {
        this.anchor = { ...checkOptions(options, 'ParticleEmitter.attachTo'), to: parent };
    }
    /** Set the emitter free from its parent (see attachTo): it stays where it is */
    detach() {
        this.anchor = null;
    }
    /** Remove the emitter from every scene it was placed in and stop it (its particles are removed) */
    destroy() {
        [...this.#scenes].forEach((scene) => scene.remove(this));
        this.#scenes.clear();
        this.stopEmission();
        this.#particles = [];
    }
    // Called by Scene.add / Scene.remove (see destroy)
    _addScene(scene) {
        this.#scenes.add(scene);
    }
    _removeScene(scene) {
        this.#scenes.delete(scene);
    }


    // Public methods
    startEmission(endCallback = () => {}) {
        this.#isEmitting = true;
        this.#emissionTime = 0;
        this.#lastEmittedTime = 0;
        if (typeof endCallback === 'function') {
            this.#endCallback = endCallback;
            this.#EmitterEnded = false;
        } else {
            throw new Error("endCallback must be a function.");
        }
    }
    stopEmission() {
        this.#isEmitting = false;
    }
    draw(camera,zOrder=0) {
        if (this.#isEmitting || this.#particles.length > 0) {
            camera._addToDrawList(this,zOrder);
        }
    }
    /**
     * Copy of the emitter (its options and its name), not emitting: start it with startEmission(endCallback)
     * @param {object} options - Options of ParticleEmitter.create() replacing the copied ones, e.g. {position: {x, y}}
     * @returns {ParticleEmitter}
     */
    clone(options) {
        options = checkOptions(options, 'ParticleEmitter');
        const { anchor, ...json } = this.toJSON(); // The anchor is copied with its parent (not its name)
        return copyMeta(this, ParticleEmitter.create({ ...json, anchor: this.anchor, ...options }));
    }

    // Private methods
    _processDraw(cam) {
        if (cam._frozen) { // Paused (see Time.pause): the particles are drawn where they are
            if (FrameStats.enabled) FrameStats.particles += this.#particles.length;
            this.#drawParticles(cam);
            return;
        }
        if (this.#anchor) {
            this.#anchor.to._updateInFrame(cam); // The parent moves first
            const point = emitterPoint(this.#anchor);
            this.#position.x = point.x;
            this.#position.y = point.y;
        }
        this.#updateEmission(cam);
        if (FrameStats.enabled) FrameStats.particles += this.#particles.length;
        const toRemove = new Set(); // A Set avoids removing the same index twice
        const tail = this.#tail;
        const halfWidth = this.#dimensions.width / 2, halfHeight = this.#dimensions.height / 2;
        this.#particles.forEach((particle, index) => {
            // The trail keeps the centers of the last positions: [x0, y0, x1, y1...], oldest first
            if (tail) {
                const trail = particle.trail ??= [];
                trail.push(particle.x + halfWidth, particle.y + halfHeight);
                if (trail.length > tail.length * 2) trail.splice(0, trail.length - tail.length * 2);
            } else if (particle.trail) particle.trail = null;
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.vx += this.#acceleration.x;
            particle.vy += this.#acceleration.y;

            // Update color based on change rate
            const colorRGB = this.#convertColorToRGB(particle.color);
            colorRGB.r = Math.max(0, Math.min(255, colorRGB.r + this.#colorChangeRate.r));
            colorRGB.g = Math.max(0, Math.min(255, colorRGB.g + this.#colorChangeRate.g));
            colorRGB.b = Math.max(0, Math.min(255, colorRGB.b + this.#colorChangeRate.b));
            particle.color = `rgb(${colorRGB.r}, ${colorRGB.g}, ${colorRGB.b})`;

            // Decrease lifetime (ms)
            particle.lifetime -= cam._frameDuration;
            // Remove particle if lifetime is over
            if (particle.lifetime <= 0) {
                toRemove.add(index);
            }
            // Remove particle if it goes out of camera view
            if (!cam._isInView(particle.x, particle.y, this.#dimensions.width, this.#dimensions.height)) {
                toRemove.add(index);
            }
        });
        // Remove particles marked for removal
        if (toRemove.size) {
            this.#particles = this.#particles.filter((_, index) => !toRemove.has(index));
        }
        this.#drawParticles(cam);
        if(!this.#isEmitting && this.#particles.length === 0 && !this.#EmitterEnded) {
            this.#endCallback(this);
            this.#EmitterEnded = true;
        }
    }
    #drawParticles(cam) {
        const ctx = cam.cameraCtx;
        if (this.#tail) this.#drawTails(ctx); // Under the particles
        this.#particles.forEach((particle) => {
            ctx.fillStyle = particle.color;
            ctx.fillRect(particle.x, particle.y, this.#dimensions.width, this.#dimensions.height);
        });
    }
    // The trails of the particles (see tail): from the center of the particle through its last positions
    #drawTails(ctx) {
        const { length, fade } = this.#tail;
        const width = this.#tail.width ?? Math.min(this.#dimensions.width, this.#dimensions.height);
        const halfWidth = this.#dimensions.width / 2, halfHeight = this.#dimensions.height / 2;
        ctx.save();
        const alpha = ctx.globalAlpha;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = width;
        for (const particle of this.#particles) {
            const trail = particle.trail;
            if (!trail?.length) continue;
            ctx.strokeStyle = particle.color;
            let x = particle.x + halfWidth, y = particle.y + halfHeight;
            if (!fade) {
                ctx.beginPath();
                ctx.moveTo(x, y);
                for (let i = trail.length - 2; i >= 0; i -= 2) ctx.lineTo(trail[i], trail[i + 1]);
                ctx.stroke();
                continue;
            }
            // Fade: one segment at a time, thinner and more transparent away from the particle (by the full length,
            // so that a young particle has the same start of trail as an old one)
            for (let i = trail.length - 2, step = 0; i >= 0; i -= 2, step++) {
                const strength = 1 - step / length;
                ctx.globalAlpha = alpha * strength;
                ctx.lineWidth = width * strength;
                ctx.beginPath();
                ctx.moveTo(x, y);
                x = trail[i];
                y = trail[i + 1];
                ctx.lineTo(x, y);
                ctx.stroke();
            }
        }
        ctx.restore();
    }
    #updateEmission(cam) {
        if (!this.#isEmitting) return;

        const elapsedTime = this.#emissionTime; // ms
        this.#emissionTime += cam._frameDuration;
        if (this.#emissionDuration && elapsedTime >= this.#emissionDuration * 1000) {
            this.stopEmission();
            return;
        }
        const timeToEmit = 1000 / this.#emissionRate; // Time between emissions in milliseconds
        this.#lastEmittedTime += cam._frameDuration; // Increment the last emitted time by the target frame duration
        const particlesToEmit = Math.floor(this.#lastEmittedTime / timeToEmit);
        for (let i = 0; i < particlesToEmit; i++) {
            this.#emitParticles();
        }
        this.#lastEmittedTime -= particlesToEmit * timeToEmit; // Reset the last emitted time based on the number of particles emitted
    }
    #emitParticles() {
        for (let i = 0; i < this.#particlesPerEmission; i++) {
            const angle = Math.random() * (this.#angleRange.max - this.#angleRange.min) + this.#angleRange.min;
            const speed = Math.random() * (this.#speed.max - this.#speed.min) + this.#speed.min;
            const vx = speed * Math.cos(angle * (Math.PI / 180)) + this.#direction.x;
            const vy = speed * Math.sin(angle * (Math.PI / 180)) + this.#direction.y;
            const startColorRGB = this.#convertColorToRGB(this.#colorRange.startColor);
            const endColorRGB = this.#convertColorToRGB(this.#colorRange.endColor);
            const color = `rgb(${Math.floor(Math.random() * (endColorRGB.r - startColorRGB.r) + startColorRGB.r)}, ${Math.floor(Math.random() * (endColorRGB.g - startColorRGB.g) + startColorRGB.g)}, ${Math.floor(Math.random() * (endColorRGB.b - startColorRGB.b) + startColorRGB.b)})`;
            const lifetime = (Math.random() * (this.#lifetime.max - this.#lifetime.min) + this.#lifetime.min) * 1000; // ms
            const particle = new Particle(this.#position.x, this.#position.y, vx, vy, this.#dimensions, color, lifetime);
            this.#particles.push(particle);
        }
    }
    #convertColorToRGB(color) {
        if (color.startsWith('#')) {
            const hex = color.slice(1);
            const bigint = parseInt(hex, 16);
            const r = (bigint >> 16) & 255;
            const g = (bigint >> 8) & 255;
            const b = bigint & 255;
            return { r, g, b };
        } else if (color.startsWith('rgb')) {
            const rgbValues = color.match(/\d+/g).map(Number);
            return { r: rgbValues[0], g: rgbValues[1], b: rgbValues[2] };
        } else {
            throw new Error("Unsupported color format. Use hex or rgb.");
        }
    }

    // Setters
    set position(value) {
        if (typeof value === 'object' && value !== null && 'x' in value && 'y' in value) {
            this.#position = value;
        } else {
            throw new Error("position must be an object with x and y properties.");
        }
    }
    set x(value) {
        this.#position.x = value;
    }
    set y(value) {
        this.#position.y = value;
    }
    set acceleration(value) {
        if (typeof value === 'object' && value !== null && 'x' in value && 'y' in value) {
            this.#acceleration = value;
        } else {
            throw new Error("acceleration must be an object with x and y properties.");
        }
    }
    set speed(value) {
        if (typeof value === 'object' && value !== null && 'min' in value && 'max' in value) {
            this.#speed = value;
        } else {
            throw new Error("speed must be an object with min and max properties.");
        }
    }
    set dimensions(value) {
        if (typeof value === 'object' && value !== null && 'width' in value && 'height' in value) {
            this.#dimensions = value;
        } else {
            throw new Error("dimensions must be an object with width and height properties.");
        }
    }
    set colorRange(value) {
        if (typeof value === 'object' && value !== null && 'startColor' in value && 'endColor' in value) {
            if(value.startColor === null || value.startColor === undefined || value.endColor === null || value.endColor === undefined) {
                throw new Error("startColor and endColor cannot be null or undefined.");
            }
            if ((value.startColor.startsWith('#') || value.startColor.startsWith('rgb')) && (value.endColor.startsWith('#') || value.endColor.startsWith('rgb'))) {
                this.#colorRange = value;
            } else {
                throw new Error("startColor and endColor must be in hex or rgb format.");
            }
        } else {
            throw new Error("colorRange must be an object with startColor and endColor properties.");
        }
    }
    set colorChangeRate(value) {
        if (typeof value === 'object' && value !== null && 'r' in value && 'g' in value && 'b' in value) {
            this.#colorChangeRate = value;
        } else {
            throw new Error("colorChangeRate must be an object with r, g, and b properties.");
        }
    }
    set lifetime(value) {
        if (typeof value === 'object' && value !== null && 'min' in value && 'max' in value) {
            this.#lifetime = value;
        } else {
            throw new Error("lifetime must be an object with min and max properties (seconds).");
        }
    }
    set emissionRate(value) {
        this.#emissionRate = value;
    }
    set particlesPerEmission(value) {
        this.#particlesPerEmission = value;
    }
    set emissionDuration(value) {
        if (typeof value !== 'number' || value < 0)
            throw new Error("emissionDuration must be a number of seconds >= 0 (0 for infinite).");
        this.#emissionDuration = value;
    }
    set angleRange(value) {
        if (typeof value === 'object' && value !== null && 'rangeMin' in value && 'rangeMax' in value) {
            deprecate('ParticleEmitter angle range {rangeMin, rangeMax}, use {min, max}');
            value = {min: value.rangeMin, max: value.rangeMax};
        }
        if (typeof value === 'object' && value !== null && 'min' in value && 'max' in value) {
            this.#angleRange = value;
        } else {
            throw new Error("angleRange must be an object with min and max properties.");
        }
    }
    set direction(value) {
        if (typeof value === 'object' && value !== null && 'x' in value && 'y' in value) {
            this.#direction = value;
        } else {
            throw new Error("direction must be an object with x and y properties.");
        }
    }
    set name(value) {
        this.#name = checkName(value);
    }
    /**
     * Trail behind each particle: {length (positions kept, integer >= 1, default 8), width (px > 0, null: the smallest
     * side of the particles), fade (default true)}, missing keys take their default; null: no trail
     */
    set tail(value) {
        if (value === null) { this.#tail = null; return; }
        if (typeof value !== 'object' || Array.isArray(value))
            throw new Error("tail must be null or an object {length, width, fade}.");
        const unknown = Object.keys(value).filter((key) => !['length', 'width', 'fade'].includes(key));
        if (unknown.length) throw new Error(`tail: unknown option ${unknown.join(', ')} (length, width, fade).`);
        const { length = 8, width = null, fade = true } = value;
        if (!Number.isInteger(length) || length < 1) throw new Error("tail.length must be an integer >= 1 (positions kept).");
        if (width !== null && (typeof width !== 'number' || !(width > 0))) throw new Error("tail.width must be a number > 0, or null (the size of the particles).");
        if (typeof fade !== 'boolean') throw new Error("tail.fade must be true or false.");
        this.#tail = { length, width, fade };
    }
    get tail() {
        return this.#tail ? { ...this.#tail } : null;
    }
    /** The emitter follows an entity: {to, offset, flip, rotate, destroyWithParent} (see attachTo), null: free */
    set anchor(anchor) {
        const checked = checkAnchor(anchor, this, Entity);
        if (checked && !sameSpace(this, checked.to, 'ParticleEmitter')) return; // Refused: the anchor stays as it was
        this.#anchor?.to._removeChild(this);
        this.#anchor = checked;
        checked?.to._addChild(this);
    }
    get anchor() {
        return this.#anchor ? { ...this.#anchor, offset: { ...this.#anchor.offset } } : null;
    }

    // Getters
    get position() {
        return this.#position;
    }
    get x() {
        return this.#position.x;
    }
    get y() {
        return this.#position.y;
    }
    get acceleration() {
        return this.#acceleration;
    }
    get speed() {
        return this.#speed;
    }
    get dimensions() {
        return this.#dimensions;
    }
    get colorRange() {
        return this.#colorRange;
    }
    get colorChangeRate() {
        return this.#colorChangeRate;
    }
    get lifetime() {
        return this.#lifetime;
    }
    get emissionRate() {
        return this.#emissionRate;
    }
    get particlesPerEmission() {
        return this.#particlesPerEmission;
    }
    get emissionDuration() {
        return this.#emissionDuration;
    }
    get angleRange() {
        return this.#angleRange;
    }
    get direction() {
        return this.#direction;
    }
    get isEmitting() {
        return this.#isEmitting;
    }
    get name() {
        return this.#name;
    }
}
// Old names (before ParticleEmitter.create): kept working with a deprecation warning
deprecatedAlias(ParticleEmitter, 'particleAcceleration', 'acceleration');
deprecatedAlias(ParticleEmitter, 'particleEmissionSpeed', 'speed');
deprecatedAlias(ParticleEmitter, 'particleSize', 'dimensions');
deprecatedAlias(ParticleEmitter, 'particleColorRange', 'colorRange');
deprecatedAlias(ParticleEmitter, 'particleColorChangeRate', 'colorChangeRate');
deprecatedAlias(ParticleEmitter, 'particleEmitterDirection', 'direction');
// particleLifetime was in milliseconds, lifetime is in seconds
deprecatedAlias(ParticleEmitter, 'particleLifetime', 'lifetime', {
    get: (v) => ({min: v.min * 1000, max: v.max * 1000}),
    set: (v) => (v && typeof v === 'object' ? {...v, min: v.min / 1000, max: v.max / 1000} : v),
});
// particleEmitterAngleRange used {rangeMin, rangeMax}
deprecatedAlias(ParticleEmitter, 'particleEmitterAngleRange', 'angleRange', {
    get: (v) => ({rangeMin: v.min, rangeMax: v.max}),
});

defineObjectMeta(ParticleEmitter);

export { ParticleEmitter };
