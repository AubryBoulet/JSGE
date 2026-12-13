/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Anchoring (attachTo): an Entity or a ParticleEmitter follows an Entity, its parent, at an offset.
// Shared by Entity and ParticleEmitter (internal module).
import { frameSize, pivot, rotatePoint } from "./rotation.js";

/**
 * Check an anchor: {to, offset, flip, rotate, destroyWithParent}, or null
 * @param {object} anchor - {to: parent Entity, offset: {x, y} (default {x: 0, y: 0}), flip (default true),
 *   rotate (default true), destroyWithParent (default true)}
 * @param {object} child - The object being anchored
 * @param {Function} EntityClass - Entity (the parent must be one)
 * @returns {object|null} The anchor with its defaults
 */
function checkAnchor(anchor, child, EntityClass) {
    if (anchor === undefined || anchor === null) return null;
    if (typeof anchor !== 'object' || Array.isArray(anchor)) throw new Error('Invalid anchor, must be {to, offset, flip, rotate, destroyWithParent} or null');
    const { to, offset = { x: 0, y: 0 }, flip = true, rotate = true, destroyWithParent = true, ...unknown } = anchor;
    const extra = Object.keys(unknown);
    if (extra.length) throw new Error(`Invalid anchor, unknown key "${extra[0]}"`);
    if (!(to instanceof EntityClass)) throw new Error('Invalid anchor, to must be an Entity');
    if (to === child) throw new Error('Invalid anchor, an object cannot be anchored to itself');
    for (let parent = to.anchor?.to; parent; parent = parent.anchor?.to)
        if (parent === child) throw new Error('Invalid anchor, the parent is anchored to this object (loop)');
    if (offset === null || typeof offset !== 'object' || !Number.isFinite(offset.x) || !Number.isFinite(offset.y))
        throw new Error('Invalid anchor, offset must be {x, y}');
    [['flip', flip], ['rotate', rotate], ['destroyWithParent', destroyWithParent]].forEach(([key, value]) => {
        if (typeof value !== 'boolean') throw new Error(`Invalid anchor, ${key} must be a boolean`);
    });
    return { to, offset: { x: offset.x, y: offset.y }, flip, rotate, destroyWithParent };
}

/**
 * An anchor between a world object and a screen object (see Entity space) is refused: warn and return false
 * @param {object} child - The object being anchored (Entity, ParticleEmitter, Light: no space means "world")
 * @param {Entity} parent
 * @param {string} where - Class of the child, for the warning
 * @returns {boolean} true when both are in the same space
 */
function sameSpace(child, parent, where) {
    const childSpace = child.space ?? 'world', parentSpace = parent.space ?? 'world';
    if (childSpace === parentSpace) return true;
    console.warn(`[JSGE] ${where} anchor: a ${childSpace} object cannot be anchored to a ${parentSpace} entity` +
        `${parent.name ? ` ("${parent.name}")` : ''}, anchor ignored (see space)`);
    return false;
}

/** Size of the drawn frame of an Entity, scale included */
function scaledSize(obj) {
    const size = frameSize(obj);
    return { width: size.width * obj.scale, height: size.height * obj.scale };
}

/**
 * Point of the world where the anchored object goes: its top left corner (an object of a given size, flipped with the
 * parent) or the point itself (size null: a particle emitter), before the rotation of the parent
 */
function anchoredPoint(anchor, size) {
    const parent = anchor.to;
    let { x, y } = anchor.offset;
    if (anchor.flip) {
        const box = scaledSize(parent), w = size?.width ?? 0, h = size?.height ?? 0;
        if (parent.flippedX) x = box.width - x - w;
        if (parent.flippedY) y = box.height - y - h;
    }
    return { x: parent.position.x + x, y: parent.position.y + y };
}

/**
 * Place an anchored Entity on its parent: position, flips (flip) and angle (rotate) taken from the parent; the offset
 * turns with the parent around its origin, the child keeps its place on the parent as if they were one picture
 */
function placeEntity(child, anchor) {
    const parent = anchor.to;
    const size = scaledSize(child);
    if (anchor.flip) {
        if (child.flippedX !== parent.flippedX) child.flippedX = parent.flippedX;
        if (child.flippedY !== parent.flippedY) child.flippedY = parent.flippedY;
    }
    let point = anchoredPoint(anchor, size);
    if (anchor.rotate) {
        if (child.angle !== parent.angle) child.rotate(parent.angle, { relative: false });
        if (parent.angle) {
            // The origin of the child turns around the origin of the parent
            const origin = child.origin ?? { x: size.width / child.scale / 2, y: size.height / child.scale / 2 };
            const ox = origin.x * child.scale, oy = origin.y * child.scale;
            const p = pivot(parent);
            const turned = rotatePoint(point.x + ox, point.y + oy, p.x, p.y, parent.angle);
            point = { x: turned.x - ox, y: turned.y - oy };
        }
    }
    child.position = point;
}

/** Point where an anchored particle emitter emits: the offset on the parent, turned with it (rotate) */
function emitterPoint(anchor) {
    const parent = anchor.to;
    const point = anchoredPoint(anchor, null);
    if (!anchor.rotate || !parent.angle) return point;
    const p = pivot(parent);
    return rotatePoint(point.x, point.y, p.x, p.y, parent.angle);
}

/** JSON of an anchor: the parent by its name, the defaults left out; null when the parent has no name */
function anchorJSON(anchor) {
    if (!anchor) return null;
    if (typeof anchor.to.name !== 'string') return null;
    const json = { to: anchor.to.name };
    if (anchor.offset.x || anchor.offset.y) json.offset = { ...anchor.offset };
    if (!anchor.flip) json.flip = false;
    if (!anchor.rotate) json.rotate = false;
    if (!anchor.destroyWithParent) json.destroyWithParent = false;
    return json;
}

export { checkAnchor, sameSpace, placeEntity, emitterPoint, anchorJSON };
