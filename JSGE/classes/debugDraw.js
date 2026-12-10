// Debug drawing of the hitboxes for the developer tools (the JSGEE editor). Internal: never part of a game, the editor
// turns it on with Camera._debug.hitboxes. Drawn by the camera in world space, after the scenes.
//   Entities: physic blue, obstacle (elevation set) orange, others grey; filled when they touched an object of their
//     groups (onCollision) or an element with an onCollision this frame; the sides that stopped them in yellow.
//   GameElements: obstacle (elevation > 0) red, decor grey dashed.
//   TileMaps: the blocking cells in view, red.
//   One way objects (oneWay): dashed, the blocking side drawn thick.
import { moveBox } from "./rotation.js";

const COLORS = { physic: '#4da3ff', obstacle: '#ff9f43', entity: '#c8c8c8', element: '#ff5c5c', decor: '#9a9a9a', tile: '#ff5c5c', blocked: '#ffd84d' };

// Hitbox of a GameElement in the world (its tile or its whole sprite, scaled, moved by the rotation), like Entity
function elementBox(el) {
    const size = el._frame ?? el.sprite;
    const { x, y } = el.position;
    return moveBox(el, { left: x, right: x + size.width * el.scale, top: y, bottom: y + size.height * el.scale });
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
 * @param {object[]} objects - Entities, GameElements, TileMaps (others are ignored)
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
            if (!inView(rect)) continue;
            const color = el.elevation !== null ? COLORS.obstacle : el.physic ? COLORS.physic : COLORS.entity;
            box(ctx, px, rect, color, { oneWay: el.elevation !== null ? el.oneWay : null, fill: el._contact });
            const blocked = el.blocked;
            ctx.strokeStyle = COLORS.blocked;
            ctx.lineWidth = 2 * px;
            for (const name of ['left', 'right', 'top', 'bottom']) if (blocked[name]) side(ctx, rect, name);
        } else if (kind === 'GameElement') {
            if (!el._inScene) continue;
            const rect = elementBox(el);
            if (!inView(rect)) continue;
            const obstacle = el.elevation > 0;
            box(ctx, px, rect, obstacle ? COLORS.element : COLORS.decor, { dashed: !obstacle, oneWay: obstacle ? el.oneWay : null });
        } else if (kind === 'TileMap') {
            // Blocking cells of every plane (elevation > 0)
            for (const cell of el._obstaclesIn(view.left, view.top, view.right, view.bottom, Number.MIN_VALUE, undefined))
                box(ctx, px, cell, COLORS.tile, { oneWay: cell.oneWay });
        }
    }
    ctx.restore();
}

/**
 * Draw the hitboxes of the objects drawn by a camera (scroll applied by the camera; internal use: Camera). The objects
 * in screen space (see Entity space) are drawn without the scroll.
 */
function drawCameraHitboxes(camera, objects) {
    const { x, y } = camera.scroll, { width, height } = camera.dimensions, ctx = camera.cameraCtx;
    drawHitboxes(ctx, { left: x, top: y, right: x + width, bottom: y + height }, objects.filter((el) => el.space !== 'screen'));
    const screen = objects.filter((el) => el.space === 'screen');
    if (!screen.length) return;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y)); // Cancel the scroll applied by the camera
    drawHitboxes(ctx, { left: 0, top: 0, right: width, bottom: height }, screen);
    ctx.restore();
}

export { drawHitboxes, drawCameraHitboxes, COLORS as HITBOX_COLORS };
