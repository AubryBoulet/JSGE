/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Uniform grid of the objects of a group (internal use: Entity collidesWith). Instead of testing every object of
 * the group, an entity tests the objects of the cells its hitbox covers. Built by the camera from the hitboxes of
 * the objects at the first collision test of a frame; an object that moves during the frame (its update, a new
 * position) is moved in the grid (move()).
 * The cell size follows the objects: twice their mean size (biggest side of the hitbox), from 16 to 512 pixels.
 * An object covering many cells is kept apart and always returned (a big map piece would fill the grid).
 */
const MIN_CELL = 16, MAX_CELL = 512;
const MAX_CELLS_PER_OBJECT = 64;
// Key of a cell: a number (column and row both fit, negative ones too, for worlds up to ~2^19 cells high)
const key = (column, row) => column * 1048576 + row;

export class SpatialGrid {
    #cell;
    #objects;
    #cells = new Map();     // key -> [objects]
    #entries = new Map();   // object -> { index (in the group, gives the order), range: [c0, r0, c1, r1] | null (apart) }
    #apart = new Set();     // Objects covering too many cells (or without a valid hitbox)

    /**
     * @param {Array} objects - The objects of the group, in the order of the group
     * @param {Function} boxOf - Hitbox of an object {left, right, top, bottom}
     */
    constructor(objects, boxOf){
        this.#objects = objects;
        const boxes = objects.map(boxOf);
        let total = 0, count = 0;
        for(const box of boxes){
            const size = Math.max(box.right - box.left, box.bottom - box.top);
            if(Number.isFinite(size)){ total += size; count++; }
        }
        const cell = count ? 2 * total / count : MIN_CELL;
        this.#cell = Math.min(MAX_CELL, Math.max(MIN_CELL, cell));
        objects.forEach((obj, index) => {
            const entry = { index, range: this.#range(boxes[index]) };
            this.#entries.set(obj, entry);
            this.#insert(obj, entry);
        });
    }
    get cellSize(){
        return this.#cell;
    }
    // Cells covered by a box (its right / bottom edge included: objects touching each other share a cell), null when
    // it covers too many cells or is not valid
    #range(box){
        const c = this.#cell;
        const range = [Math.floor(box.left / c), Math.floor(box.top / c), Math.floor(box.right / c), Math.floor(box.bottom / c)];
        if(!range.every(Number.isFinite)) return null;
        if((range[2] - range[0] + 1) * (range[3] - range[1] + 1) > MAX_CELLS_PER_OBJECT) return null;
        return range;
    }
    #insert(obj, entry){
        if(!entry.range){ this.#apart.add(obj); return; }
        const [c0, r0, c1, r1] = entry.range;
        for(let column = c0; column <= c1; column++)
            for(let row = r0; row <= r1; row++){
                const k = key(column, row);
                const list = this.#cells.get(k);
                if(list) list.push(obj); else this.#cells.set(k, [obj]);
            }
    }
    #remove(obj, entry){
        if(!entry.range){ this.#apart.delete(obj); return; }
        const [c0, r0, c1, r1] = entry.range;
        for(let column = c0; column <= c1; column++)
            for(let row = r0; row <= r1; row++){
                const k = key(column, row);
                const list = this.#cells.get(k);
                if(!list) continue;
                const i = list.indexOf(obj);
                if(i !== -1) list.splice(i, 1);
                if(!list.length) this.#cells.delete(k);
            }
    }
    /** Place of the object in the group, -1 when it is not in the grid */
    indexOf(obj){
        return this.#entries.get(obj)?.index ?? -1;
    }
    /** The object is in the grid */
    has(obj){
        return this.#entries.has(obj);
    }
    /** The object moved: its new hitbox */
    move(obj, box){
        const entry = this.#entries.get(obj);
        if(!entry) return;
        const range = this.#range(box);
        const old = entry.range;
        if(old && range && old[0] === range[0] && old[1] === range[1] && old[2] === range[2] && old[3] === range[3]) return;
        if(!old && !range) return;
        this.#remove(obj, entry);
        entry.range = range;
        this.#insert(obj, entry);
    }
    /**
     * Objects whose cells meet a box, in the order of the group (each one once). An object is returned when it may
     * touch the box: the caller tests the real hitboxes.
     */
    query(box){
        const range = this.#range(box);
        if(!range) return this.#objects; // A huge box: every object
        const found = new Set(this.#apart);
        const [c0, r0, c1, r1] = range;
        for(let column = c0; column <= c1; column++)
            for(let row = r0; row <= r1; row++){
                const list = this.#cells.get(key(column, row));
                if(list) for(const obj of list) found.add(obj);
            }
        if(found.size < 2) return [...found];
        const entries = this.#entries;
        return [...found].sort((a, b) => entries.get(a).index - entries.get(b).index);
    }
}
