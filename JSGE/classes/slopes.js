/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Geometry of the slopes of the tile maps (see Sprite tiles slopes), for the blocking of the entities (internal use).
// A slope cell is a rectangle {left, right, top, bottom, slope: {kind, left, right}}: kind "floor" is solid under the
// line going from the height left (at its left side) to the height right (at its right side), the heights being
// fractions of the cell height taken from its bottom; kind "ceiling" is solid above the line, the heights taken from
// its top.
// The blocking of an entity is made of moves along one axis against rectangles (Entity #move): a slope is turned into
// the rectangle it is for this move ("virtual" rectangle, holding the cell as base and its slope).
//   Foot mode (entity with a vertical gravity): a vertical move meets the slope under the middle of the hitbox (the
//   foot), a horizontal move meets its vertical sides.
//   Box mode (no gravity, horizontal gravity): the whole hitbox stays out of the solid part.

const EPSILON = 1e-9;

// Height (fraction of the cell) of the line at x, x clamped to the cell
function heightAt(rect, x) {
    const { left, right } = rect.slope;
    const t = Math.min(1, Math.max(0, (x - rect.left) / (rect.right - rect.left)));
    return left + (right - left) * t;
}
/** y of the line of a slope at x (the surface: the solid part is under it for a floor, above it for a ceiling) */
function surfaceAt(rect, x) {
    const h = heightAt(rect, x) * (rect.bottom - rect.top);
    return rect.slope.kind === 'floor' ? rect.bottom - h : rect.top + h;
}
/** Steepness of a slope: pixels of height per pixel of width */
function gradientOf(rect) {
    return Math.abs(rect.slope.right - rect.slope.left) * (rect.bottom - rect.top) / (rect.right - rect.left);
}
// Virtual rectangle of a slope cell
function virtual(rect, changes, slanted = false) {
    return { ...rect, ...changes, base: rect, slanted };
}

/**
 * Foot mode: the rectangle a slope is for a move, or null when it is not met
 * @param {object} rect - The slope cell
 * @param {string} axis - Axis of the move
 * @param {boolean} forward - The move goes toward +x / +y
 * @param {number} footX - x of the middle of the hitbox
 */
function footRect(rect, axis, forward, footX) {
    const { kind, left, right } = rect.slope, height = rect.bottom - rect.top;
    if (axis === 'y') {
        // Only the slope under the foot: the hitbox may overlap the slope cells beside it
        if (footX < rect.left || footX > rect.right) return null;
        const y = surfaceAt(rect, footX);
        return kind === 'floor' ? virtual(rect, { top: y }) : virtual(rect, { bottom: y });
    }
    // The side met: the left one going to the right
    const h = (forward ? left : right) * height;
    if (h <= EPSILON) return null;
    return kind === 'floor' ? virtual(rect, { top: rect.bottom - h }) : virtual(rect, { bottom: rect.top + h });
}

/**
 * Box mode: the rectangle a slope is for a move of the hitbox, or null when it is not met. slanted: the hitbox meets
 * the slanted line (it can slide along it), not a side of the cell
 */
function boxRect(rect, axis, forward, box) {
    const { kind } = rect.slope, height = rect.bottom - rect.top;
    if (axis === 'y') {
        // The solid part under (floor) or above (ceiling) the part of the hitbox over the cell: its highest point
        const a = Math.max(box.left, rect.left), b = Math.min(box.right, rect.right);
        if (a >= b) return null;
        const ha = heightAt(rect, a), hb = heightAt(rect, b), h = Math.max(ha, hb);
        // The line is met at a corner of the hitbox inside the cell (else on a corner of the cell: flat contact)
        const at = ha >= hb ? a : b;
        const corner = at > rect.left + EPSILON && at < rect.right - EPSILON && rect.slope.left !== rect.slope.right;
        const meetsLine = kind === 'floor' ? forward : !forward;
        if (kind === 'floor') return virtual(rect, { top: rect.bottom - h * height }, corner && meetsLine);
        return virtual(rect, { bottom: rect.top + h * height }, corner && meetsLine);
    }
    // Horizontal move: the solid part at the side of the hitbox nearest to it (its bottom for a floor)
    const depth = kind === 'floor' ? (rect.bottom - Math.min(box.bottom, rect.bottom)) / height : (Math.max(box.top, rect.top) - rect.top) / height;
    const { left, right } = rect.slope;
    if (depth >= Math.max(left, right) - EPSILON) return null; // The hitbox is beyond the solid part
    const changes = kind === 'floor' ? { top: rect.bottom - Math.max(left, right) * height } : { bottom: rect.top + Math.max(left, right) * height };
    if (left === right || depth < Math.min(left, right)) return virtual(rect, changes); // A side of the cell, full height there
    const x = rect.left + (rect.right - rect.left) * (depth - left) / (right - left); // Where the line is at this depth
    if (right > left) return virtual(rect, { ...changes, left: x }, forward); // Solid on the right of x: met going right
    return virtual(rect, { ...changes, right: x }, !forward);
}

/**
 * Move along a slope (box mode): the part of a move stopped by a slanted line, turned along the line
 * @param {object} rect - The virtual rectangle that stopped the move
 * @param {string} axis - Axis of the move
 * @param {number} rest - The part of the move not done
 * @returns {{x, y}} The move along the line
 */
function slideAlong(rect, axis, rest) {
    const base = rect.base, { kind, left, right } = rect.slope;
    const width = base.right - base.left;
    const rise = (right - left) * (base.bottom - base.top) * (kind === 'floor' ? -1 : 1); // y change of the line over the cell
    const length = Math.hypot(width, rise);
    const tx = width / length, ty = rise / length;
    const along = rest * (axis === 'x' ? tx : ty);
    return { x: along * tx, y: along * ty };
}

/** The slope seen with the y axis upside down (a gravity going up): a floor becomes a ceiling and back */
function mirrored(rect) {
    const kind = rect.slope.kind === 'floor' ? 'ceiling' : 'floor';
    return { ...rect, top: -rect.bottom, bottom: -rect.top, slope: { ...rect.slope, kind } };
}

export { heightAt, surfaceAt, gradientOf, footRect, boxRect, slideAlong, mirrored };
