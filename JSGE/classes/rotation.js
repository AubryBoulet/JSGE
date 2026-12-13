/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Rotation helpers shared by Entity and GameElement.
// Angles are in degrees, clockwise (canvas convention, y goes down), normalized in [0, 360[.
// The sprite rotates around its origin (frame pixels, default: center of the frame).
// The hitbox keeps its size and orientation: it only follows its center, rotated around the origin
// (a hitbox centered on the origin does not move).

import { FrameStats } from "./frameStats.js";

/**
 * Bring an angle in degrees into [0, 360[
 */
function normalizeAngle(angle) {
    if (typeof angle !== 'number' || !Number.isFinite(angle))
        throw new Error('Invalid angle, must be a finite number (degrees)');
    const normalized = ((angle % 360) + 360) % 360;
    return normalized === 360 ? 0 : normalized; // -1e-15 % 360 + 360 can round to 360
}

/**
 * Check a rotation origin: {x, y} in frame pixels, or null for the center of the frame
 */
function checkOrigin(origin) {
    if (origin === null) return null;
    if (origin instanceof Object && typeof origin.x === 'number' && typeof origin.y === 'number'
        && Number.isFinite(origin.x) && Number.isFinite(origin.y))
        return { x: origin.x, y: origin.y };
    throw new Error('Invalid origin, must be {x, y} (frame pixels) or null for the center');
}

// Size of the displayed frame (before scaling): the current animation frame, the tile of an element, or the whole sprite
function frameSize(obj) {
    const anim = obj.currentAnimation;
    if (anim) return { width: anim.frameWidth, height: anim.frameHeight };
    if (obj._frame) return { width: obj._frame.width, height: obj._frame.height };
    return { width: obj.sprite.width, height: obj.sprite.height };
}

/**
 * Rotation origin in world coordinates
 */
function pivot(obj) {
    const origin = obj.origin ?? (() => { const size = frameSize(obj); return { x: size.width / 2, y: size.height / 2 }; })();
    return { x: obj.position.x + origin.x * obj.scale, y: obj.position.y + origin.y * obj.scale };
}

// Rotate the point (x, y) around (px, py)
function rotatePoint(x, y, px, py, angle) {
    const rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const dx = x - px, dy = y - py;
    return { x: px + dx * cos - dy * sin, y: py + dx * sin + dy * cos };
}

/**
 * Move a box {left, right, top, bottom} as the sprite rotates: its center turns around the origin,
 * its size and orientation are kept
 */
function moveBox(obj, box) {
    if (!obj.angle) return box;
    const p = pivot(obj);
    const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
    const c = rotatePoint(cx, cy, p.x, p.y, obj.angle);
    const dx = c.x - cx, dy = c.y - cy;
    return { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
}

/**
 * Bounding box {x, y, width, height} of the drawn sprite (rotation included), used to know if it is in view
 */
function drawBounds(obj, x, y, width, height) {
    if (!obj.angle) return { x, y, width, height };
    const p = pivot(obj);
    const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
        .map(([cx, cy]) => rotatePoint(cx, cy, p.x, p.y, obj.angle));
    const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/**
 * Draw a sprite frame with its flips and its rotation
 * @param {Camera} camera
 * @param {object} obj - Entity or GameElement
 * @param {object} dimension - Part of the image to draw {x, y, width, height}
 * @param {object} position - Where to draw it in the world {x, y, width, height} (scale included)
 * @param {boolean} turn - Apply the rotation of the object (default true, false: a repeated copy)
 */
function drawSprite(camera, obj, dimension, position, turn = true) {
    const angle = turn ? obj.angle : 0;
    const bounds = angle ? drawBounds(obj, position.x, position.y, position.width, position.height) : position;
    if (!camera._isInView(bounds.x, bounds.y, bounds.width, bounds.height))
        return;
    if (FrameStats.enabled) FrameStats.countDrawn(obj.constructor.jsonType === 'Entity' ? 'entities' : 'elements');
    const ctx = camera.cameraCtx;
    const opacity = obj.opacity ?? 1;
    const transformed = angle || obj.flippedX || obj.flippedY || opacity < 1;
    if (transformed) {
        ctx.save();
        if (opacity < 1) ctx.globalAlpha *= opacity;
        if (angle) {
            const p = pivot(obj);
            ctx.translate(p.x, p.y);
            ctx.rotate(angle * Math.PI / 180);
            ctx.translate(-p.x, -p.y);
        }
        if (obj.flippedX || obj.flippedY) {
            // Mirror around the center of the drawn box
            const cx = position.x + position.width / 2, cy = position.y + position.height / 2;
            ctx.translate(cx, cy);
            ctx.scale(obj.flippedX ? -1 : 1, obj.flippedY ? -1 : 1);
            ctx.translate(-cx, -cy);
        }
    }
    ctx.drawImage(obj.sprite.image,
        dimension.x, dimension.y, dimension.width, dimension.height,
        position.x, position.y, position.width, position.height
    );
    if (transformed) ctx.restore();
}

export { normalizeAngle, checkOrigin, moveBox, drawBounds, drawSprite, frameSize, pivot, rotatePoint };
