/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

class Particle {
    #x
    #y
    #vx
    #vy
    #size
    #color
    #lifetime
    trail = null // Centers of the last positions [x0, y0, x1, y1...] when the emitter has a tail (see ParticleEmitter.tail)
    constructor(x, y, vx, vy, size, color, lifetime) {
        this.#x = x;
        this.#y = y;
        this.#vx = vx;
        this.#vy = vy;
        this.#size = size;
        this.#color = color;
        this.#lifetime = lifetime;
    }
    
    // Setters
    set x(value) {
        this.#x = value;
    }

    set y(value) {
        this.#y = value;
    }

    set vx(value) {
        this.#vx = value;
    }

    set vy(value) {
        this.#vy = value;
    }

    set size(value) {
        this.#size = value;
    }

    set color(value) {
        this.#color = value;
    }

    set lifetime(value) {
        this.#lifetime = value;
    }

    // Getters
    get x() {
        return this.#x;
    }

    get y() {
        return this.#y;
    }

    get vx() {
        return this.#vx;
    }

    get vy() {
        return this.#vy;
    }

    get size() {
        return this.#size;
    }

    get color() {
        return this.#color;
    }

    get lifetime() {
        return this.#lifetime;
    }

}

export { Particle };