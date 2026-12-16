/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Debug drawing of the hitboxes for the developer tools (the JSGEE editor). Internal: never part of a game, the editor
// turns it on with Camera._debug.hitboxes. Drawn by the camera in world space, after the scenes.
//   Entities: physic blue, obstacle (elevation set) orange, others grey; filled when they touched an object of their
//     groups (onCollision) or an element with an onCollision this frame; the sides that stopped them in yellow.
//   GameElements: obstacle (elevation > 0) red, decor grey dashed.
//   TileMaps: the blocking cells in view, red; a slope (Sprite tiles slopes) as its solid part.
//   One way objects (oneWay): dashed, the blocking side drawn thick.
//   Paths: the line followed, a dot on each point, the first one bigger.
//   Rays cast during the frame (Camera raycast...): green, red up to the object met.
//   A collision shape other than the hitBox (a circle, a turned box) is drawn as it is; the hitBox, used for the
//     blocking, is then also drawn dotted for the objects that block or are blocked.
import { shapeOf } from "./shapes.js";
import { isDecorLayer } from "./options.js";

const COLORS = { physic: '#4da3ff', obstacle: '#ff9f43', entity: '#c8c8c8', element: '#ff5c5c', decor: '#9a9a9a', tile: '#ff5c5c', blocked: '#ffd84d', path: '#5ce0a0', ray: '#5ce0a0', rayHit: '#ff4d6d' };

// Collision shape other than the hitBox (a circle or a turned box), filled if asked; false when it is the hitBox
function shape(ctx, px, el, color, { fill = false } = {}) {
    const s = shapeOf(el);
    if (s.type === 'box' && s.aligned) return false;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = px;
    ctx.beginPath();
    if (s.type === 'circle') {
        if (!(s.radius > 0)) return true;
        ctx.arc(s.x, s.y, Math.max(0, s.radius - px / 2), 0, Math.PI * 2);
    } else {
        s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
    }
    ctx.stroke();
    if (fill) {
        ctx.globalAlpha = 0.3;
        ctx.fill();
        ctx.globalAlpha = 1;
    }
    return true;
}
// Solid part of a slope cell: the slanted line and the sides (dashed for a one way slope, the line thick)
function slope(ctx, px, cell, color, oneWay) {
    const { kind, left, right } = cell.slope, h = cell.bottom - cell.top;
    const inset = px / 2;
    const l = cell.left + inset, r = cell.right - inset;
    const points = kind === 'floor'
        ? [[l, cell.bottom - inset], [l, cell.bottom - left * h + inset], [r, cell.bottom - right * h + inset], [r, cell.bottom - inset]]
        : [[l, cell.top + inset], [l, cell.top + left * h - inset], [r, cell.top + right * h - inset], [r, cell.top + inset]];
    ctx.strokeStyle = color;
    ctx.lineWidth = px;
    ctx.setLineDash(oneWay ? [4 * px, 3 * px] : []);
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    if (oneWay) {
        ctx.lineWidth = 3 * px;
        ctx.beginPath();
        ctx.moveTo(...points[1]);
        ctx.lineTo(...points[2]);
        ctx.stroke();
    }
}
// The hitBox dotted (blocking box under a collision shape)
function dotted(ctx, px, rect, color) {
    const width = rect.right - rect.left, height = rect.bottom - rect.top;
    if (!(width > 0) || !(height > 0)) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = px;
    ctx.setLineDash([px, 3 * px]);
    ctx.strokeRect(rect.left + px / 2, rect.top + px / 2, width - px, height - px);
    ctx.setLineDash([]);
}
function side(ctx, box, name) {
    ctx.beginPath();
    const { left, right, top, bottom } = box;
    if (name === 'top') { ctx.moveTo(left, top); ctx.lineTo(right, top); }
    else if (name === 'bottom') { ctx.moveTo(left, bottom); ctx.lineTo(right, bottom); }
    else if (name === 'left') { ctx.moveTo(left, top); ctx.lineTo(left, bottom); }
    else { ctx.moveTo(right, top); ctx.lineTo(right, bottom); }
    ctx.stroke();
}
// A path: its line, a dot on each point, the first one bigger
function path(ctx, px, el) {
    ctx.strokeStyle = ctx.fillStyle = COLORS.path;
    ctx.lineWidth = px;
    ctx.beginPath();
    el._line.points.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    el.points.forEach(({ x, y }, i) => {
        ctx.beginPath();
        ctx.arc(x, y, (i ? 2 : 4) * px, 0, Math.PI * 2);
        ctx.fill();
    });
}
// A box: outline (dashed for decor and one way objects), the blocking side of a one way object thick, filled if asked.
// px: size of a pixel of the canvas in the world (lines of 1 pixel whatever the zoom)
function box(ctx, px, rect, color, { dashed = false, oneWay = null, fill = false } = {}) {
    const width = rect.right - rect.left, height = rect.bottom - rect.top;
    if (!(width > 0) || !(height > 0)) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = px;
    ctx.setLineDash(dashed || oneWay ? [4 * px, 3 * px] : []);
    ctx.strokeRect(rect.left + px / 2, rect.top + px / 2, width - px, height - px);
    ctx.setLineDash([]);
    if (fill) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = color;
        ctx.fillRect(rect.left, rect.top, width, height);
        ctx.globalAlpha = 1;
    }
    if (oneWay) {
        ctx.lineWidth = 3 * px;
        side(ctx, rect, oneWay);
    }
}

/**
 * Draw the hitboxes of objects, in world coordinates (the context transform goes from the world to the canvas)
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} view - Part of the world drawn {left, top, right, bottom}
 * @param {object[]} objects - Entities, GameElements, TileMaps, Paths (others are ignored)
 * @param {number} px - Size of a pixel of the canvas in the world (1 / zoom)
 */
function drawHitboxes(ctx, view, objects, px = 1) {
    const inView = (r) => r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
    ctx.save();
    const seen = new Set();
    for (const el of objects) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        const kind = el.constructor?.jsonType;
        if (kind === 'Entity') {
            if (el._destroyed) continue;
            const rect = el.hitBox;
            const bounds = el._collisionBounds ?? rect;
            if (!inView(rect) && !inView(bounds)) continue;
            const color = el.elevation !== null ? COLORS.obstacle : el.physic ? COLORS.physic : COLORS.entity;
            if (shape(ctx, px, el, color, { fill: el._contact })) {
                if (el.elevation !== null || (el.physic && el.blockedAt !== null)) dotted(ctx, px, rect, color);
            } else {
                box(ctx, px, rect, color, { oneWay: el.elevation !== null ? el.oneWay : null, fill: el._contact });
            }
            const blocked = el.blocked;
            ctx.strokeStyle = COLORS.blocked;
            ctx.lineWidth = 2 * px;
            for (const name of ['left', 'right', 'top', 'bottom']) if (blocked[name]) side(ctx, rect, name);
        } else if (kind === 'GameElement') {
            if (!el._inScene) continue;
            const rect = el.hitBox;
            const bounds = el._collisionBounds ?? rect;
            if (!inView(rect) && !inView(bounds)) continue;
            const obstacle = el.elevation > 0;
            const color = obstacle ? COLORS.element : COLORS.decor;
            if (shape(ctx, px, el, color)) {
                if (obstacle) dotted(ctx, px, rect, color);
            } else {
                box(ctx, px, rect, color, { dashed: !obstacle, oneWay: obstacle ? el.oneWay : null });
            }
        } else if (kind === 'Path') {
            path(ctx, px, el);
        } else if (kind === 'TileMap') {
            // Blocking cells of every plane (elevation > 0)
            for (const cell of el._obstaclesIn(view.left, view.top, view.right, view.bottom, Number.MIN_VALUE, undefined)) {
                if (cell.slope) slope(ctx, px, cell, COLORS.tile, cell.oneWay);
                else box(ctx, px, cell, COLORS.tile, { oneWay: cell.oneWay });
            }
        }
    }
    ctx.restore();
}

// Rays cast during the frame (see raycast.js): green when nothing was met, red to the hit with a cross on it
function drawRays(ctx, rays, px) {
    if (!rays.length) return;
    ctx.save();
    ctx.lineWidth = px;
    for (const { from, to, hit } of rays) {
        ctx.strokeStyle = hit ? COLORS.rayHit : COLORS.ray;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(hit ? hit.x : to.x, hit ? hit.y : to.y);
        ctx.stroke();
        if (!hit) continue;
        const r = 3 * px;
        ctx.beginPath();
        ctx.moveTo(hit.x - r, hit.y - r); ctx.lineTo(hit.x + r, hit.y + r);
        ctx.moveTo(hit.x + r, hit.y - r); ctx.lineTo(hit.x - r, hit.y + r);
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * Draw the hitboxes of the objects drawn by a camera (scroll applied by the camera; internal use: Camera). The objects
 * in screen space (see Entity space) are drawn without the scroll.
 */
function drawCameraHitboxes(camera, objects, rays = []) {
    const { x, y, width, height, zoom } = camera._view, ctx = camera.cameraCtx;
    drawRays(ctx, rays, 1 / zoom);
    // The decors drawn moved by a parallax or repeated block nothing and collide with nothing: no hitbox
    objects = objects.filter((el) => el.space === 'screen' || !isDecorLayer(el));
    // Lines of one pixel of the camera whatever the zoom
    drawHitboxes(ctx, { left: x, top: y, right: x + width, bottom: y + height }, objects.filter((el) => el.space !== 'screen'), 1 / zoom);
    const screen = objects.filter((el) => el.space === 'screen');
    if (!screen.length) return;
    ctx.save();
    ctx.translate(x, y); // Cancel the scroll and the zoom applied by the camera
    ctx.scale(1 / zoom, 1 / zoom);
    const { width: w, height: h } = camera.dimensions;
    drawHitboxes(ctx, { left: 0, top: 0, right: w, bottom: h }, screen);
    ctx.restore();
}

export { drawHitboxes, drawCameraHitboxes, COLORS as HITBOX_COLORS };
