/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Collision shapes of Entity and GameElement (option shape), used for the overlaps (onCollision, overlaps()); the
// blocking (blockedAt / elevation) always uses the hitBox, an axis-aligned box.
//   "box" (default): the hitbox turning with the angle of the object, around its origin. At angle 0 it is the hitBox.
//   "fixedBox": the hitBox itself: it keeps its size and orientation, only its center follows the rotation.
//   "circle": the circle inscribed in the hitbox (center of the hitBox, diameter: its smaller side).
// A contact is {normal: {x, y}, depth}: normal is a unit vector pointing from the other object toward the first one
// (the way out for the first one), depth how far the shapes overlap. Touching shapes (depth 0) do not overlap.
import { moveBox, pivot, rotatePoint } from "./rotation.js";

const SHAPES = ['box', 'fixedBox', 'circle'];

function checkShape(shape, where = 'shape') {
    if (!SHAPES.includes(shape)) throw new Error(`Invalid ${where}, must be ${SHAPES.map((s) => `"${s}"`).join(', ')}`);
    return shape;
}

// Hitbox before the rotation {left, right, top, bottom}: the current animation hitbox if any, the tile of an element,
// the whole sprite otherwise, scaled
function rawBox(obj) {
    const anim = obj.currentAnimation;
    const size = obj._frame ?? obj.sprite;
    const { x, y } = obj.position, scale = obj.scale;
    return {
        left: x + (anim ? anim.frameHitBox.startWidth * scale : 0),
        right: x + (anim ? anim.frameHitBox.endWidth * scale : size.width * scale),
        top: y + (anim ? anim.frameHitBox.startHeight * scale : 0),
        bottom: y + (anim ? anim.frameHitBox.endHeight * scale : size.height * scale),
    };
}
/** The hitBox in world coordinates: the raw box, its center moved by the rotation */
function hitBoxOf(obj) {
    return moveBox(obj, rawBox(obj));
}

/**
 * The shape of an object in world coordinates (internal form):
 *   {type: 'box', aligned: true, left, right, top, bottom} (axis-aligned box)
 *   {type: 'box', aligned: false, points: [4 corners in order], center, bounds}
 *   {type: 'circle', x, y, radius, bounds}
 */
function shapeOf(obj) {
    const shape = obj.shape ?? 'box';
    if (shape === 'fixedBox' || (shape === 'box' && !obj.angle)) return { type: 'box', aligned: true, ...hitBoxOf(obj) };
    if (shape === 'circle') {
        const b = hitBoxOf(obj);
        const radius = Math.max(0, Math.min(b.right - b.left, b.bottom - b.top) / 2);
        const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
        return { type: 'circle', x, y, radius, bounds: { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius } };
    }
    // The raw box turned around the origin
    const raw = rawBox(obj), p = pivot(obj);
    const points = [[raw.left, raw.top], [raw.right, raw.top], [raw.right, raw.bottom], [raw.left, raw.bottom]]
        .map(([x, y]) => rotatePoint(x, y, p.x, p.y, obj.angle));
    const xs = points.map((c) => c.x), ys = points.map((c) => c.y);
    const center = rotatePoint((raw.left + raw.right) / 2, (raw.top + raw.bottom) / 2, p.x, p.y, obj.angle);
    return { type: 'box', aligned: false, points, center,
        bounds: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) } };
}
/** The same shape moved by (dx, dy) (internal form, see shapeOf) */
function moveShape(shape, dx, dy) {
    const bounds = shape.bounds && { left: shape.bounds.left + dx, right: shape.bounds.right + dx, top: shape.bounds.top + dy, bottom: shape.bounds.bottom + dy };
    if (shape.type === 'circle') return { ...shape, x: shape.x + dx, y: shape.y + dy, bounds };
    if (shape.aligned) return { ...shape, left: shape.left + dx, right: shape.right + dx, top: shape.top + dy, bottom: shape.bottom + dy };
    return { ...shape, points: shape.points.map((p) => ({ x: p.x + dx, y: p.y + dy })), center: { x: shape.center.x + dx, y: shape.center.y + dy }, bounds };
}
/** Box {left, right, top, bottom} holding the whole shape (spatial grids) */
function shapeBounds(shape) {
    return shape.aligned ? { left: shape.left, right: shape.right, top: shape.top, bottom: shape.bottom } : { ...shape.bounds };
}
/** The shape for the users: {type: 'circle', x, y, radius} or {type: 'box', points: [{x, y} x4]} (clockwise from the top left) */
function publicShape(shape) {
    if (shape.type === 'circle') return { type: 'circle', x: shape.x, y: shape.y, radius: shape.radius };
    const points = shape.aligned
        ? [{ x: shape.left, y: shape.top }, { x: shape.right, y: shape.top }, { x: shape.right, y: shape.bottom }, { x: shape.left, y: shape.bottom }]
        : shape.points.map(({ x, y }) => ({ x, y }));
    return { type: 'box', points };
}

// Box as center, unit axes and half sizes (aligned or turned), null when it has no area
function frame(box) {
    if (box.aligned) {
        const hw = (box.right - box.left) / 2, hh = (box.bottom - box.top) / 2;
        if (!(hw > 0) || !(hh > 0)) return null;
        return { cx: box.left + hw, cy: box.top + hh, ux: 1, uy: 0, vx: 0, vy: 1, hw, hh };
    }
    const [p0, p1, , p3] = box.points;
    const w = Math.hypot(p1.x - p0.x, p1.y - p0.y), h = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    if (!(w > 0) || !(h > 0)) return null;
    return { cx: box.center.x, cy: box.center.y, ux: (p1.x - p0.x) / w, uy: (p1.y - p0.y) / w, vx: (p3.x - p0.x) / h, vy: (p3.y - p0.y) / h, hw: w / 2, hh: h / 2 };
}
// Contact of two boxes (separating axis theorem on the axes of both boxes), normal from b toward a
function boxBox(a, b) {
    if (a.aligned && b.aligned) {
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (!(x > 0) || !(y > 0)) return null;
        if (x < y) return { normal: { x: (a.left + a.right) >= (b.left + b.right) ? 1 : -1, y: 0 }, depth: x };
        return { normal: { x: 0, y: (a.top + a.bottom) >= (b.top + b.bottom) ? 1 : -1 }, depth: y };
    }
    const A = frame(a), B = frame(b);
    if (!A || !B) return null;
    const dx = A.cx - B.cx, dy = A.cy - B.cy;
    let best = null;
    for (const [nx, ny] of [[A.ux, A.uy], [A.vx, A.vy], [B.ux, B.uy], [B.vx, B.vy]]) {
        // Half size of each box along the axis, and distance of the centers
        const ra = A.hw * Math.abs(A.ux * nx + A.uy * ny) + A.hh * Math.abs(A.vx * nx + A.vy * ny);
        const rb = B.hw * Math.abs(B.ux * nx + B.uy * ny) + B.hh * Math.abs(B.vx * nx + B.vy * ny);
        const d = dx * nx + dy * ny;
        const depth = ra + rb - Math.abs(d);
        if (!(depth > 1e-9)) return null; // A separating axis (touching counts as separated)
        if (!best || depth < best.depth) best = { normal: d >= 0 ? { x: nx, y: ny } : { x: -nx, y: -ny }, depth };
    }
    return best;
}
// Contact of a circle and a box, normal from the box toward the circle
function circleBox(c, box) {
    const B = frame(box);
    if (!B || !(c.radius > 0)) return null;
    // Center of the circle in the frame of the box, and the nearest point of the box
    const rx = c.x - B.cx, ry = c.y - B.cy;
    const lx = rx * B.ux + ry * B.uy, ly = rx * B.vx + ry * B.vy;
    const nx = Math.max(-B.hw, Math.min(B.hw, lx)), ny = Math.max(-B.hh, Math.min(B.hh, ly));
    if (nx !== lx || ny !== ly) { // Center out of the box
        const ex = lx - nx, ey = ly - ny, d = Math.hypot(ex, ey);
        if (!(d < c.radius)) return null;
        const ox = ex / d, oy = ey / d; // In the frame of the box
        return { normal: { x: ox * B.ux + oy * B.vx, y: ox * B.uy + oy * B.vy }, depth: c.radius - d };
    }
    // Center inside: out through the nearest side
    const outX = B.hw - Math.abs(lx), outY = B.hh - Math.abs(ly);
    if (outX < outY) {
        const s = lx >= 0 ? 1 : -1;
        return { normal: { x: s * B.ux, y: s * B.uy }, depth: outX + c.radius };
    }
    const s = ly >= 0 ? 1 : -1;
    return { normal: { x: s * B.vx, y: s * B.vy }, depth: outY + c.radius };
}
function circleCircle(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
    const depth = a.radius + b.radius - d;
    if (!(depth > 0) || !(a.radius > 0) || !(b.radius > 0)) return null;
    return { normal: d > 0 ? { x: dx / d, y: dy / d } : { x: 0, y: -1 }, depth };
}
/** Contact of two shapes (see shapeOf): {normal (from b toward a), depth}, or null when they do not overlap */
function shapeContact(a, b) {
    if (a.type === 'circle' && b.type === 'circle') return circleCircle(a, b);
    if (a.type === 'circle') return circleBox(a, b);
    if (b.type === 'circle') {
        const contact = circleBox(b, a);
        return contact && { normal: { x: -contact.normal.x || 0, y: -contact.normal.y || 0 }, depth: contact.depth };
    }
    return boxBox(a, b);
}
/** Contact of two objects (Entity / GameElement), or null */
function contactOf(a, b) {
    return shapeContact(shapeOf(a), shapeOf(b));
}

// Normal of a contact by blocking (no overlap): the side of the blocked entity, toward it
const SIDE_NORMALS = { left: { x: 1, y: 0 }, right: { x: -1, y: 0 }, top: { x: 0, y: 1 }, bottom: { x: 0, y: -1 } };
function blockedContact(side, toward = true) {
    const n = SIDE_NORMALS[side];
    return { normal: toward ? { ...n } : { x: -n.x || 0, y: -n.y || 0 }, depth: 0 };
}

export { SHAPES, checkShape, rawBox, hitBoxOf, shapeOf, moveShape, shapeBounds, publicShape, shapeContact, contactOf, blockedContact };
