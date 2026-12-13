/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Text } from "./text.js";
import { Camera } from "./camera.js";
import { deprecatedAlias, checkName, compact, defineObjectMeta, checkSpace } from "./options.js";
import { FrameStats } from "./frameStats.js";

/* ------------------------------------------------------------------
   Normalization of the style values.
   Used by the setters AND by hoverStyle / activeStyle, so that both
   accept exactly the same formats.
------------------------------------------------------------------ */
function normalizeBorder(value, fallbackColor) {
    if (value === null) return null;
    const { lineWidth = 1, color = fallbackColor, style = "solid" } = value;
    if (isNaN(lineWidth))
        throw new Error('Invalid lineWidth, must be a number');
    if (style !== "solid")
        throw new Error('Invalid style, must be "solid"');
    return { color, lineWidth, style };
}

function normalizeBorderRadius(value) {
    if (!Array.isArray(value))
        throw new Error('Invalid value, must be an Array');
    let [tl = null, tr = null, bl = null, br = null] = value;
    if (isNaN(tl))
        throw new Error('Invalid tl, must be a number');
    if (isNaN(tr) && tr !== null)
        throw new Error('Invalid tr, must be a number');
    if (isNaN(bl) && bl !== null)
        throw new Error('Invalid bl, must be a number');
    if (isNaN(br) && br !== null)
        throw new Error('Invalid br, must be a number');
    const noBot = (bl === null && br === null);
    if (br === null) br = (tr === null) ? tl : tr;
    if (bl === null) bl = (tr === null) ? tl : tr;
    if (tr === null) tr = tl;
    else if (noBot) tr = tl;
    return { tl, tr, bl, br };
}

function normalizeShadow({ offsetX = 0, offsetY = 0, color = "#fff", blur = 0, inset = false } = {}) {
    if (isNaN(offsetX) || isNaN(offsetY) || isNaN(blur))
        throw new Error('Invalid boxShadow values, must be numbers');
    return { offsetX, offsetY, blur, inset, color };
}

function normalizeBoxShadow(value) {
    if (Array.isArray(value)) {
        if (value.length === 0) return [];
        if (Array.isArray(value[0])) {          // array of arrays
            return value.map(([offsetX, offsetY, color, blur, inset]) =>
                normalizeShadow({ offsetX, offsetY, color, blur, inset }));
        }
        if (typeof value[0] === 'object') {     // array of objects
            return value.map(normalizeShadow);
        }
        const [offsetX, offsetY, color, blur, inset] = value;   // a single shadow given as an array
        return [normalizeShadow({ offsetX, offsetY, color, blur, inset })];
    }
    if (typeof value === 'object' && value !== null)
        return [normalizeShadow(value)];
    throw new Error('Invalid boxShadow value. Use an object, an array of objects, or an array of arrays.');
}

// Padding as in CSS: a number, [vertical, horizontal] or [top, right, bottom, left]
function normalizePadding(value) {
    const values = typeof value === 'number' ? [value] : value;
    if (!Array.isArray(values) || values.length < 1 || values.length > 4 || values.length === 3 ||
        values.some((v) => typeof v !== 'number' || !(v >= 0)))
        throw new Error('Invalid padding, must be a number >= 0, [vertical, horizontal] or [top, right, bottom, left]');
    const [top, right = top, bottom = top, left = right] = values;
    return { top, right, bottom, left };
}

// Background image: a path, or null for no image
function normalizeBackgroundImage(value) {
    if (value !== null && (typeof value !== 'string' || value === ''))
        throw new Error('Invalid backgroundImage, must be an image path or null');
    return value;
}

// 9-slice of the background image, in pixels of the image: a number, [vertical, horizontal],
// [top, right, bottom, left] or {top, right, bottom, left}; null stretches the whole image
function normalizeBackgroundSlice(value) {
    if (value === null) return null;
    if (typeof value === 'object' && !Array.isArray(value)) {
        const { top = 0, right = 0, bottom = 0, left = 0 } = value;
        value = [top, right, bottom, left];
    }
    try {
        return normalizePadding(value);
    } catch {
        throw new Error('Invalid backgroundSlice, must be a number >= 0, [vertical, horizontal], [top, right, bottom, left], {top, right, bottom, left} or null');
    }
}

/* ------------------------------------------------------------------
   Export: normalized values back to the formats accepted by the setters
------------------------------------------------------------------ */
function borderRadiusToJSON(radius) {
    return [radius.tl, radius.tr, radius.bl, radius.br];
}

function paddingToJSON({ top, right, bottom, left }) {
    if (top === right && top === bottom && top === left) return top;
    return [top, right, bottom, left];
}

function styleToJSON(style) {
    if (style === null || style === undefined) return null;
    const out = {};
    if ('backgroundColor' in style) out.backgroundColor = style.backgroundColor;
    if ('color' in style) out.color = style.color;
    if ('border' in style) out.border = style.border ? { ...style.border } : null;
    if ('borderRadius' in style) out.borderRadius = borderRadiusToJSON(style.borderRadius);
    if ('boxShadow' in style) out.boxShadow = style.boxShadow.map((shadow) => ({ ...shadow }));
    if ('backgroundImage' in style) out.backgroundImage = style.backgroundImage;
    if ('backgroundSlice' in style) out.backgroundSlice = style.backgroundSlice ? paddingToJSON(style.backgroundSlice) : null;
    return out;
}

function assertFunction(callback) {
    if (typeof callback !== 'function')
        throw new Error('Invalid callback, must be a function');
    return callback;
}

class Gadget {
    #position = { x: 0, y: 0 };
    #dimensions = { width: 0, height: 0 };
    static mouseEvent = false;
    static shadowCanvas = document.createElement('canvas');
    static shadowCtx = this.shadowCanvas.getContext('2d');
    static gadgets = [];
    static #focused = null;             // gadget selected with the keyboard or a gamepad (see Scene navigation)
    static #device = null;              // last device used: 'mouse' or 'keys' (menus), null: none yet
    static #mousePoint = null;          // last position of the mouse in the page
    static #images = new Map();         // Background images by path, shared by all the gadgets
    _cachCanvas;
    #shadowOffset = { x: 0, y: 0 };     // left/top margin taken by the shadows in the cache
    #dirty = false;                     // the cache must be redrawn (only once per frame)
    #renderStyle;                       // style actually used for the last draw
    #hoverStyle = null;                 // override applied while hovered
    #activeStyle = null;                // override applied while pressed
    #focusStyle = null;                 // override applied while selected in a menu, null: hoverStyle
    #focusable = true;
    #mouseOver = false;
    #inert = false;                     // under a modal scene, or in a scene closed by the project: the mouse does nothing
    #active = false;
    #onMouseOver;
    #onMouseEnter;
    #onMouseLeave;
    #onClick;
    #onPress;
    #name = null;
    #space = 'world';                   // 'screen': position in pixels of the camera, not moved by its scrolling
    #drawInfos;
    #textValue;
    #transitions = [];
    #lastCam = null;                    // camera of the last draw (used to re-test the mouse over on a click)
    #lastFrameId = 0;                   // frameId of this camera at the last draw
    #padding = { top: 0, right: 0, bottom: 0, left: 0 }; // Space between the edges and the text

    constructor({ position, dimensions, value }) {
        this.position = position;
        this.dimensions = dimensions;
        if (value !== "") {
            this.#textValue = this.#createText(value);
        }
        this._cachCanvas = document.createElement('canvas');
        this.#drawInfos = { border: null, boxShadow: null, backgroundColor: "#fff", color: "#000", font: null, borderRadius: null, backgroundImage: null, backgroundSlice: null };
        this.#renderStyle = this.#drawInfos;
        Gadget.gadgets.push(this);
        this.#updateCachCanvas();
        this.#setListeners();
    }

    // Public methods
    addTextGradient(name, gradient) {
        if (this.#textValue)
            this.#textValue.addGradient(name, gradient);
    }
    updateText() {
        if (this.#textValue) {
            this.#textValue._updateEffect();
        } else {
            console.warn('No text value set for this gadget');
        }
    }
    draw(cam, zOrder = 0) {
        cam._addToDrawList(this, zOrder);
    }
    destroy() {
        Gadget.gadgets = Gadget.gadgets.filter((gadget) => gadget !== this);
        this.#mouseOver = false;
        this.#active = false;
        if (Gadget.#focused === this) Gadget.#focused = null;
    }

    /**
     * Export the gadget: the options of create() (Button / TextArea add their own options).
     * Callbacks (onClick...) are not exported here, they are handled by Project. Text gradients and transitions are not exported.
     * hoverStyle / activeStyle are always exported (null included) so the defaults of create() are not applied again.
     * @returns {object}
     */
    toJSON() {
        const infos = this.#drawInfos;
        const json = {
            name: this.#name,
            value: this.#textValue ? this.#textValue._rawValue : "",
            position: { x: this.#position.x, y: this.#position.y },
            space: this.#space,
            dimensions: { width: this.#dimensions.width, height: this.#dimensions.height },
            backgroundColor: infos.backgroundColor,
            color: infos.color,
            border: infos.border ? { ...infos.border } : null,
            borderRadius: infos.borderRadius ? borderRadiusToJSON(infos.borderRadius) : undefined,
            boxShadow: infos.boxShadow ? infos.boxShadow.map((shadow) => ({ ...shadow })) : undefined,
            padding: paddingToJSON(this.#padding),
            backgroundImage: infos.backgroundImage ?? undefined,
            backgroundSlice: infos.backgroundSlice ? paddingToJSON(infos.backgroundSlice) : undefined,
        };
        if (this.#textValue) {
            json.font = this.#textValue.font;
            json.textAlign = this.#textValue.textAlign;
            json.textBaseline = this.#textValue.textBaseline;
            json.textDirection = this.#textValue.textDirection;
        }
        json.hoverStyle = styleToJSON(this.#hoverStyle);
        json.activeStyle = styleToJSON(this.#activeStyle);
        json.focusStyle = this.#focusStyle ? styleToJSON(this.#focusStyle) : undefined;
        json.focusable = this.#focusable;
        return compact(json);
    }

    // Events
    #setListeners() {
        if (Gadget.mouseEvent) return;
        Gadget.mouseEvent = true;
        // The mouse highlights the gadgets again once it is really used (browsers also send moves when the page changes)
        const mouseUsed = (event) => {
            const last = Gadget.#mousePoint;
            Gadget.#mousePoint = { x: event.clientX, y: event.clientY };
            if (event.type === 'pointerdown' || event.type === 'mousedown' || last?.x !== event.clientX || last?.y !== event.clientY) Gadget.#device = 'mouse';
        };
        ['pointermove', 'mousemove', 'pointerdown', 'mousedown'].forEach((type) => window.addEventListener(type, mouseUsed, { capture: true, passive: true }));
        document.addEventListener('mousedown', () => {
            Gadget.#refreshMouseOver();
            for (const gadget of Gadget.gadgets) {
                if (gadget.#mouseOver) {
                    gadget.#active = true;
                    gadget.#dirty = true;
                    gadget.#pressed();
                    break;
                }
            }
        });
        document.addEventListener('mouseup', () => {
            for (const gadget of Gadget.gadgets) {
                if (gadget.#active) {
                    gadget.#active = false;
                    gadget.#dirty = true;
                }
            }
        });
        document.addEventListener('click', () => {
            Gadget.#refreshMouseOver();
            for (const gadget of Gadget.gadgets) {
                if (gadget.#mouseOver) {
                    gadget.#mouseClick();
                    break;
                }
            }
        });
    }
    // On mobile a tap does not move the mouse: the camera position has just been updated (pointerdown)
    // and no frame may have recomputed the mouse over yet, so it is recomputed before handling the click
    // A gadget that is no longer drawn (e.g. its scene is not the current screen any more) loses its mouse over and
    // pressed state, without onMouseLeave: it no longer receives the clicks
    static #refreshMouseOver() {
        for (const gadget of Gadget.gadgets) {
            const cam = gadget.#lastCam;
            // Only the gadgets drawn during the current or previous frame by an existing camera
            if (!cam || cam._frameId - gadget.#lastFrameId > 1 || !Camera.cameras.includes(cam)) {
                if (gadget.#mouseOver || gadget.#active) {
                    gadget.#mouseOver = false;
                    gadget.#active = false;
                    gadget.#dirty = true;
                }
                continue;
            }
            gadget.#update(cam);
        }
    }
    // ---- Menus (internal use: navigation.js)
    static get _device() { return Gadget.#device; }
    static set _device(device) { Gadget.#device = device; }
    /** Gadget highlighted by the menu, null: none */
    static _focus(gadget) {
        if (Gadget.#focused === gadget) return;
        for (const changed of [Gadget.#focused, gadget]) if (changed) changed.#dirty = true;
        Gadget.#focused = gadget;
    }
    /** The confirm key is pressed on the gadget */
    _press() {
        this.#active = true;
        this.#dirty = true;
        this.#pressed();
    }
    /** The confirm key is released: a click, or not when the selection changed */
    _release(click) {
        this.#active = false;
        this.#dirty = true;
        if (click) this.#mouseClick();
    }
    #mouseEnter(cam) {
        if (typeof this.onMouseEnter === 'function') this.onMouseEnter(cam);
    }
    #mouseLeave(cam) {
        if (typeof this.onMouseLeave === 'function') this.onMouseLeave(cam);
    }
    #mouseIsOver(cam) {
        if (typeof this.onMouseOver === 'function') this.onMouseOver(cam);
    }
    #mouseClick() {
        if (typeof this.onClick === 'function') this.onClick();
    }
    #pressed() {
        if (typeof this.onPress === 'function') this.onPress();
    }

    /** Its scene is no longer shown (internal use: Project): no mouse until it is drawn again */
    _silence() {
        if (this.#mouseOver || this.#active) this.#dirty = true;
        this.#mouseOver = this.#active = false;
        this.#inert = true;
    }

    // Frame processing
    _processDraw(cam) {
        if (!(cam instanceof Camera)) throw new Error('Invalid camera object');
        const drawX = this.position.x - this.#shadowOffset.x;
        const drawY = this.position.y - this.#shadowOffset.y;
        if (!cam._isInView(drawX, drawY, this._cachCanvas.width, this._cachCanvas.height)) return;
        if (FrameStats.enabled) FrameStats.countDrawn('gadgets');
        // Paused (see Time.pause): the text effects and the letter by letter display stop, the mouse still works
        if (this.#textValue && !cam._frozen && this.#textValue._update(cam._frameDuration)) this.#dirty = true;
        this.#lastCam = cam;
        this.#lastFrameId = cam._frameId;
        this.#inert = cam._blocked;
        this.#update(cam);
        if (this.#dirty) {
            this.#dirty = false;
            this.#updateCachCanvas();
        }
        // A gadget of size 0 (and without border nor shadow) has nothing to draw: drawImage refuses an empty canvas
        if (!this._cachCanvas.width || !this._cachCanvas.height) return;
        cam.cameraCtx.drawImage(
            this._cachCanvas,
            this.position.x - this.#shadowOffset.x,
            this.position.y - this.#shadowOffset.y
        );
    }
    #update(cam) {
        const { x: mouseX, y: mouseY } = this.#space === 'screen' ? cam.cameraMousePosition : cam.worldMousePosition;
        const over = !this.#inert && cam.isMouseOver && Gadget.#device !== 'keys' && // A menu used with the keys: the mouse waits for its next move
            mouseX >= this.position.x &&
            mouseX < this.position.x + this.dimensions.width && // Two gadgets side by side are never both under the mouse
            mouseY >= this.position.y &&
            mouseY < this.position.y + this.dimensions.height;

        if (over) {
            if (!this.#mouseOver) {
                this.#mouseOver = true;
                this.#dirty = true;
                this.#mouseEnter(cam);
            }
        } else if (this.#mouseOver) {
            this.#mouseOver = false;
            this.#dirty = true;
            this.#mouseLeave(cam);
        }
        if (this.#mouseOver) this.#mouseIsOver(cam);
    }

    // Style : superposition
    #currentStyle() {
        let style = this.#drawInfos;
        if (this.#mouseOver && this.#hoverStyle)
            style = { ...style, ...this.#hoverStyle };
        else if (this.focused && (this.#focusStyle ?? this.#hoverStyle))
            style = { ...style, ...(this.#focusStyle ?? this.#hoverStyle) };
        if (this.#active && (this.#mouseOver || this.focused) && this.#activeStyle)
            style = { ...style, ...this.#activeStyle };
        return style;
    }
    #normalizeStyle(style) {
        if (style === null) return null;
        if (typeof style !== 'object')
            throw new Error('Invalid style, must be an object or null');
        const out = {};
        if ('backgroundColor' in style) out.backgroundColor = style.backgroundColor;
        if ('color' in style) out.color = style.color;
        if ('border' in style)
            out.border = normalizeBorder(style.border, style.backgroundColor ?? this.#drawInfos.backgroundColor);
        if ('borderRadius' in style) out.borderRadius = normalizeBorderRadius(style.borderRadius);
        if ('boxShadow' in style) out.boxShadow = normalizeBoxShadow(style.boxShadow);
        if ('backgroundImage' in style) {
            out.backgroundImage = normalizeBackgroundImage(style.backgroundImage);
            this.#loadImage(out.backgroundImage);
        }
        if ('backgroundSlice' in style) out.backgroundSlice = normalizeBackgroundSlice(style.backgroundSlice);
        return out;
    }

    // Cache canvas
    #blurMargin(blur) {
        return blur ? Math.ceil(blur * 2) : 0;  
    }
    #computeShadowBounds() {
        const bounds = { left: 0, right: 0, top: 0, bottom: 0 };
        const shadows = this.#renderStyle.boxShadow;
        if (!shadows) return bounds;
        for (const s of shadows) {
            if (s.inset) continue;
            const m = this.#blurMargin(s.blur);
            bounds.left   = Math.max(bounds.left,   Math.ceil(m - s.offsetX));
            bounds.right  = Math.max(bounds.right,  Math.ceil(m + s.offsetX));
            bounds.top    = Math.max(bounds.top,    Math.ceil(m - s.offsetY));
            bounds.bottom = Math.max(bounds.bottom, Math.ceil(m + s.offsetY));
        }
        return bounds;
    }
    #updateCachCanvas() {
        this.#renderStyle = this.#currentStyle();
        this.#syncTextColor();
        const b =this.#computeShadowBounds();
        this.#shadowOffset = { x: b.left, y: b.top };
        this._cachCanvas.width  = this.#dimensions.width  + b.left + b.right;
        this._cachCanvas.height = this.#dimensions.height + b.top  + b.bottom;
        this.#drawCachCanvas();
    }
    // Apply the color of the current style (base, hover or active) to the inner text,
    // so leaving the hover/active state restores the base color
    #syncTextColor() {
        if (!this.#textValue) return;
        const color = this.#renderStyle.color;
        if (color !== undefined && this.#textValue.color !== color)
            this.#textValue.color = color;
    }
    #drawCachCanvas() {
        const ctx = this._cachCanvas.getContext('2d');
        ctx.clearRect(0, 0, this._cachCanvas.width, this._cachCanvas.height);
        const { x: startX, y: startY } = this.#shadowOffset;
        const shadows = this.#renderStyle.boxShadow || [];

        for (let i = shadows.length - 1; i >= 0; i--) {
            if (!shadows[i].inset) this.#drawBoxShadow(ctx, shadows[i], { x: startX, y: startY });
        }
        // Pixel art: the background image follows the smoothing of the camera
        ctx.imageSmoothingEnabled = this.#lastCam ? this.#lastCam.smoothing : true;
        this.#drawCustomRec(ctx, startX, startY, this.#renderStyle.backgroundColor, this.#renderStyle.border ? true : false,
            undefined, undefined, false, true);
        shadows.forEach((shadow) => {
            if (shadow.inset) this.#drawInsetBoxShadow(ctx, shadow, { x: startX, y: startY });
        });
        this.#drawGadgetText(ctx, startX, startY);
    }
    #drawGadgetText(ctx, x, y) {
        if (!this.#textValue) return;
        const canvas = this.#textValue.canvas;
        if (!canvas.width || !canvas.height) return;    // Padding larger than the gadget
        ctx.drawImage(canvas, x + this.#padding.left, y + this.#padding.top, canvas.width, canvas.height);
    }
    #drawBoxShadow(ctx, shadow, origin) {
        const x = origin.x + shadow.offsetX;
        const y = origin.y + shadow.offsetY;
        if (shadow.blur) {
            const m = this.#blurMargin(shadow.blur);
            const sc = Gadget.shadowCanvas;
            sc.width  = this.#dimensions.width  + m * 2;
            sc.height = this.#dimensions.height + m * 2;
            this.#drawCustomRec(Gadget.shadowCtx, m, m, shadow.color, false,
                                this.#dimensions.width, this.#dimensions.height, shadow.blur);
            ctx.drawImage(sc, x - m, y - m);
        } else {
            this.#drawCustomRec(ctx, x, y, shadow.color);
        }
    }
    #drawInsetBoxShadow(ctx, boxShadow, offset = { x: 0, y: 0 }) {
        ctx.fillStyle = boxShadow.color;
        const wx = boxShadow.offsetX >= 0 ? offset.x : this.#dimensions.width + -boxShadow.offsetX;
        const hy = boxShadow.offsetY >= 0 ? offset.y : this.#dimensions.height - boxShadow.offsetY;
        const hx = boxShadow.offsetX >= 0 ? offset.x + boxShadow.offsetX : offset.x;
        ctx.fillRect(wx, offset.y, boxShadow.offsetX, this.#dimensions.height);
        ctx.fillRect(hx, hy, this.#dimensions.width - offset.x, boxShadow.offsetY);
    }
    #drawCustomRec(ctx, x, y, color, border = false, width = this.#dimensions.width, height = this.#dimensions.height, blur = false, image = false) {
        const lineWidth = border ? this.#renderStyle.border.lineWidth : 0;
        const arc = this.#renderStyle.borderRadius ? this.#renderStyle.borderRadius : { tl: 0, tr: 0, bl: 0, br: 0 };
        width += (x - lineWidth); height += (y - lineWidth);
        x += lineWidth;
        y += lineWidth;
        ctx.beginPath();
        if (blur) ctx.filter = `blur(${blur}px)`;
        ctx.fillStyle = color;
        ctx.moveTo(x, y + arc.tl);
        ctx.arcTo(x, y, x + arc.tl, y, arc.tl);
        ctx.lineTo(width - arc.tr, y);
        ctx.arcTo(width, y, width, y + arc.tr, arc.tr);
        ctx.lineTo(width, height - arc.br);
        ctx.arcTo(width, height, width - arc.br, height, arc.br);
        ctx.lineTo(x + arc.bl, height);
        ctx.arcTo(x, height, x, height - arc.bl, arc.bl);
        ctx.lineTo(x, y + arc.tl);
        ctx.fill();
        if (image) {
            // The image is cut by the rounded corners and drawn under the border
            ctx.save();
            ctx.clip();
            this.#drawBackgroundImage(ctx, x, y, width - x, height - y);
            ctx.restore();
        }
        if (lineWidth) {                    
            ctx.lineWidth = lineWidth;
            ctx.strokeStyle = this.#renderStyle.border.color;
            ctx.stroke();
        }
    }

    // Background image
    // Load an image once for all the gadgets; the gadgets using it are redrawn when it is loaded
    #loadImage(src) {
        if (src === null) return;
        let image = Gadget.#images.get(src);
        if (!image) {
            image = new Image();
            image.onerror = () => console.error(`[JSGE] Gadget.backgroundImage: failed to load image ${src}`);
            image.src = src;
            Gadget.#images.set(src, image);
        }
        if (!image.complete) image.addEventListener('load', () => { this.#dirty = true; }, { once: true });
    }
    // Loaded image of a path (undefined while it loads or when it failed)
    static #loadedImage(src) {
        const image = src ? Gadget.#images.get(src) : undefined;
        return image && image.complete && image.naturalWidth ? image : undefined;
    }
    #drawBackgroundImage(ctx, x, y, width, height) {
        const image = Gadget.#loadedImage(this.#renderStyle.backgroundImage);
        if (!image || width <= 0 || height <= 0) return;
        const slice = this.#renderStyle.backgroundSlice;
        if (!slice) {
            ctx.drawImage(image, x, y, width, height);
            return;
        }
        // 9-slice: the corners keep their size, the edges and the center are stretched
        const iw = image.naturalWidth, ih = image.naturalHeight;
        const left = Math.min(slice.left, iw), right = Math.min(slice.right, iw - left);
        const top = Math.min(slice.top, ih), bottom = Math.min(slice.bottom, ih - top);
        // Gadget smaller than the corners: the corners are reduced
        const kx = left + right > width ? width / (left + right) : 1;
        const ky = top + bottom > height ? height / (top + bottom) : 1;
        const sx = [0, left, iw - right, iw], sy = [0, top, ih - bottom, ih];
        const dx = [x, x + left * kx, x + width - right * kx, x + width];
        const dy = [y, y + top * ky, y + height - bottom * ky, y + height];
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 3; col++) {
                const sw = sx[col + 1] - sx[col], sh = sy[row + 1] - sy[row];
                const dw = dx[col + 1] - dx[col], dh = dy[row + 1] - dy[row];
                if (sw > 0 && sh > 0 && dw > 0 && dh > 0)
                    ctx.drawImage(image, sx[col], sy[row], sw, sh, dx[col], dy[row], dw, dh);
            }
        }
    }
    // Background image of the gadget once loaded: {image, width, height} (internal use, see Button.backgroundInfo)
    get _backgroundImageInfo() {
        const image = Gadget.#loadedImage(this.#drawInfos.backgroundImage);
        return image ? { image, width: image.naturalWidth, height: image.naturalHeight } : undefined;
    }

    // Setters
    set position(position) {
        if (!(position instanceof Object) || !('x' in position) || !('y' in position))
            throw new Error("Invalid position object, position must be {x,y}");
        this.#position = position;
    }
    set dimensions(dimensions) {
        if (!(dimensions instanceof Object) || !('width' in dimensions) || !('height' in dimensions))
            throw new Error("Invalid dimensions object, dimensions must be {width,height}");
        this.#dimensions = dimensions;
        if (this.#textValue) this.#textValue.dimensions = this.#innerDimensions();
        this.#dirty = true;
    }
    set padding(value) {
        this.#padding = normalizePadding(value);
        if (this.#textValue) this.#textValue.dimensions = this.#innerDimensions();
        this.#dirty = true;
    }
    set name(name) { this.#name = checkName(name); }
    /**
     * Coordinates of the gadget: "world" (default), or "screen": its position is in pixels of the camera drawing it
     * (0, 0: top left corner of the camera), it stays in place when the camera scrolls (HUD buttons) and the mouse is
     * tested in pixels of the camera. The position is not converted (see Camera.worldToScreen).
     */
    set space(space) { this.#space = checkSpace(space); }
    get space() { return this.#space; }
    set onMouseOver(callback) { this.#onMouseOver = assertFunction(callback); }
    set onMouseEnter(callback) { this.#onMouseEnter = assertFunction(callback); }
    set onMouseLeave(callback) { this.#onMouseLeave = assertFunction(callback); }
    set onClick(callback) { this.#onClick = assertFunction(callback); }
    set onPress(callback) { this.#onPress = assertFunction(callback); }

    set border(value) {
        this.#drawInfos.border = normalizeBorder(value, this.#drawInfos.backgroundColor);
        this.#dirty = true;
    }
    set borderRadius(value) {
        this.#drawInfos.borderRadius = normalizeBorderRadius(value);
        this.#dirty = true;
    }
    set boxShadow(value) {
        this.#drawInfos.boxShadow = normalizeBoxShadow(value);
        this.#dirty = true;
    }
    set backgroundColor(color) {
        if (color === this.#drawInfos.backgroundColor) return;
        this.#drawInfos.backgroundColor = color;
        this.#dirty = true;
    }
    set color(color) {
        if (color === this.#drawInfos.color) return;
        this.#drawInfos.color = color;
        this.#dirty = true;
    }
    /**
     * Background image path (null: none). Drawn over the background color, stretched to the size of the gadget
     * (see backgroundSlice), cut by the rounded corners and under the border. Also accepted in hoverStyle / activeStyle.
     */
    set backgroundImage(src) {
        src = normalizeBackgroundImage(src);
        if (src === this.#drawInfos.backgroundImage) return;
        this.#drawInfos.backgroundImage = src;
        this.#loadImage(src);
        this.#dirty = true;
    }
    /**
     * 9-slice of the background image, in pixels of the image: a number, [vertical, horizontal],
     * [top, right, bottom, left] or {top, right, bottom, left}. The corners keep their size, the edges and the center
     * are stretched. null (default): the whole image is stretched.
     */
    set backgroundSlice(value) {
        this.#drawInfos.backgroundSlice = normalizeBackgroundSlice(value);
        this.#dirty = true;
    }
    set hoverStyle(style) {
        this.#hoverStyle = this.#normalizeStyle(style);
        this.#dirty = true;
    }
    set activeStyle(style) {
        this.#activeStyle = this.#normalizeStyle(style);
        this.#dirty = true;
    }
    /** Style while the gadget is selected with the keyboard or a gamepad (see Scene navigation), null: hoverStyle */
    set focusStyle(style) {
        this.#focusStyle = this.#normalizeStyle(style);
        this.#dirty = true;
    }
    /** It can be selected in a menu (see Scene navigation) */
    set focusable(focusable) {
        if (typeof focusable !== 'boolean') throw new Error('Invalid focusable, must be a boolean');
        this.#focusable = focusable;
    }
    set value(value) {
        if (typeof value !== "string")
            throw new Error('Invalid value, must be a string');
        if (this.#textValue) {
            this.#textValue.value = value;
        } else {
            this.#textValue = this.#createText(value);
            this.#dirty = true;
        }
    }
    set font(font) {
        if (typeof font !== "string")
            throw new Error('Invalid font, must be a string');
        this.#ensureText().font = font;
    }
    set textAlign(align) {
        if (align !== 'start' && align !== 'end' && align !== 'left' && align !== 'right' && align !== 'center')
            throw new Error("Invalid value, textAlign must be 'start','end','left','right' or 'center'");
        this.#ensureText().textAlign = align;
    }
    set textBaseline(baseline) {
        if (baseline !== 'top' && baseline !== 'hanging' && baseline !== 'middle' && baseline !== 'alphabetic' && baseline !== 'ideographic' && baseline !== 'bottom')
            throw new Error("Invalid value, textBaseline must be 'top','hanging','middle','alphabetic','ideographic' or 'bottom'");
        this.#ensureText().textBaseline = baseline;
    }
    set textDirection(direction) {
        if (direction !== 'ltr' && direction !== 'rtl' && direction !== 'inherit')
            throw new Error("Invalid value, textDirection must be 'ltr','rtl' or 'inherit'");
        this.#ensureText().textDirection = direction;
    }
    #ensureText() {
        if (!this.#textValue) {
            this.#textValue = this.#createText("");
            this.#dirty = true;
        }
        return this.#textValue;
    }
    // Size of the text area: the dimensions minus the padding
    #innerDimensions() {
        return {
            width: Math.max(0, this.#dimensions.width - this.#padding.left - this.#padding.right),
            height: Math.max(0, this.#dimensions.height - this.#padding.top - this.#padding.bottom),
        };
    }
    #createText(value) {
        const { width, height } = this.#innerDimensions();
        return new Text(value, width, height);
    }
    // Inner Text of the gadget, created if needed (internal use, for the subclasses like TextArea)
    get _text() { return this.#ensureText(); }
    set transition(transition) {
        if (!Array.isArray(transition))
            throw new Error('Invalid value, transition must be an array');
        const [name, duration = 0, timingFunction = 'linear', delay = 0] = transition;
        if (typeof name !== 'string')
            throw new Error('Invalid value, transition name must be a string');
        if (isNaN(duration))
            throw new Error('Invalid value, transition duration must be a number');
        if (!['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'].includes(timingFunction))
            throw new Error('Invalid value, transition timing function must be "linear","ease","ease-in","ease-out" or "ease-in-out"');
        if (isNaN(delay))
            throw new Error('Invalid value, transition delay must be a number');
        this.#transitions.push({ name, duration, timingFunction, delay });
    }

    // Getters
    get position() { return this.#position; }
    get dimensions() { return this.#dimensions; }
    get padding() { return { ...this.#padding }; }
    get name() { return this.#name; }
    get onMouseEnter() { return this.#onMouseEnter; }
    get onMouseLeave() { return this.#onMouseLeave; }
    get onMouseOver() { return this.#onMouseOver; }
    get onPress() { return this.#onPress; }
    get mouseOver() { return this.#mouseOver; }
    get onClick() { return this.#onClick; }
    get border() { return this.#drawInfos.border; }
    get backgroundColor() { return this.#drawInfos.backgroundColor; }
    get color() { return this.#drawInfos.color; }
    get boxShadow() { return this.#drawInfos.boxShadow; }
    get backgroundImage() { return this.#drawInfos.backgroundImage; }
    get backgroundSlice() { return this.#drawInfos.backgroundSlice ? { ...this.#drawInfos.backgroundSlice } : null; }
    get hoverStyle() { return this.#hoverStyle; }
    get activeStyle() { return this.#activeStyle; }
    get focusStyle() { return this.#focusStyle; }
    get focusable() { return this.#focusable; }
    /** Selected in a menu and highlighted (read-only, see Scene focused) */
    get focused() { return Gadget.#focused === this; }
    get value() { return this.#textValue?.value; }
    get font() { return this.#textValue?.font; }
    get textAlign() { return this.#textValue?.textAlign; }
    get textBaseline() { return this.#textValue?.textBaseline; }
    get textDirection() { return this.#textValue?.textDirection; }
    get transitions() { return this.#transitions; }
}
deprecatedAlias(Gadget, 'dimension', 'dimensions');
deprecatedAlias(Gadget, 'onActived', 'onPress');
defineObjectMeta(Gadget);

export { Gadget };