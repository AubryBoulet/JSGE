/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Gadget } from './gadget.js';
import { applyOptions, checkOptions } from "./options.js";

class TextArea extends Gadget {
    static jsonType = 'TextArea'; // Type written in the exported scenes
    // Default style of a text area: no background, no border, no hover / active style, not selected in the menus
    static #defaultStyle = {
        backgroundColor: "transparent",
        focusable: false,
    };
    // Options applied through the setters, in this order (border uses backgroundColor as fallback color)
    static #optionKeys = [
        'backgroundColor', 'color', 'border', 'borderRadius', 'boxShadow', 'padding',
        'font', 'textAlign', 'textBaseline', 'textDirection',
        'framesPerLetter', 'letterByLetter', 'backgroundImage', 'backgroundSlice', 'hoverStyle', 'activeStyle', 'focusStyle', 'focusable',
        'onClick', 'onPress', 'onMouseEnter', 'onMouseLeave', 'onMouseOver', 'script', 'name', 'space',
    ];

    // Use TextArea.create()
    constructor({ position, dimensions, value }) {
        super({ position, dimensions, value });
    }
    /**
     * Create a text area: a text displayed in a rectangle of a given size, wrapped on several lines
     * @param {object} options
     * @param {string} options.value - The text, text effects allowed (default "")
     * @param {object} options.position - Position in the world {x,y} (default {x:0,y:0})
     * @param {object} options.dimensions - Dimensions {width,height} (default {width:200,height:60})
     * @param {boolean} options.letterByLetter - Display the text letter by letter instead of all at once (default false)
     * @param {number} options.framesPerLetter - Letter by letter: number of frames between two letters (default 1)
     * @param {string} options.backgroundColor - Background color (default "transparent")
     * @param {string} options.color - Text color (default "#000")
     * @param {string} options.backgroundImage - Background image path, drawn over the background color, stretched to the size of the text area (default none)
     * @param {number|Array|object} options.backgroundSlice - 9-slice of the background image, in pixels of the image: a number, [vertical, horizontal],
     *   [top, right, bottom, left] or {top, right, bottom, left}; the corners keep their size (default none: the whole image is stretched)
     * @param {object} options.border - Border {color, lineWidth, style} (default none)
     * @param {Array} options.borderRadius - Border radius [tl, tr, bl, br]
     * @param {object|Array} options.boxShadow - Box shadow(s)
     * @param {number|Array} options.padding - Space between the edges and the text: a number, [vertical, horizontal] or [top, right, bottom, left] (default 0)
     * @param {string} options.font - Font of the text
     * @param {string} options.textAlign - 'start','end','left','right' or 'center'
     * @param {string} options.textBaseline - 'top','hanging','middle','alphabetic','ideographic' or 'bottom'
     * @param {string} options.textDirection - 'ltr','rtl' or 'inherit'
     * @param {object} options.hoverStyle - Style override while hovered (default none)
     * @param {object} options.activeStyle - Style override while pressed (default none)
     * @param {object} options.focusStyle - Style override while selected with the keyboard or a gamepad (see Scene navigation)
     *   (default null: the hoverStyle)
     * @param {boolean} options.focusable - It can be selected in a menu (default false)
     * @param {Function} options.onClick - Called on click
     * @param {Function} options.onPress - Called when the mouse button is pressed over the text area
     * @param {Function} options.onMouseEnter - Called when the mouse enters the text area: onMouseEnter(camera)
     * @param {Function} options.onMouseLeave - Called when the mouse leaves the text area: onMouseLeave(camera)
     * @param {Function} options.onMouseOver - Called on each frame while the mouse is over the text area: onMouseOver(camera)
     * @param {string} options.name - Name of the text area (default null)
     * @param {string} options.space - "world" (default) or "screen": the position is in pixels of the camera, the text
     *   area does not move with the scrolling (HUD, see space)
     * @returns {TextArea}
     */
    static create(options) {
        options = checkOptions(options, 'TextArea');
        const { value = "", position = { x: 0, y: 0 }, dimensions = { width: 200, height: 60 } } = options;
        if (typeof value !== 'string')
            throw new Error('TextArea.create: value must be a string');
        const textArea = new TextArea({ position: { x: position.x, y: position.y }, dimensions, value });
        return applyOptions(textArea, { ...TextArea.#defaultStyle, ...options }, TextArea.#optionKeys, 'TextArea',
            ['value', 'position', 'dimensions']);
    }

    /**
     * Export the text area: the options of TextArea.create()
     * @returns {object}
     */
    toJSON() {
        const json = super.toJSON();
        if (this.value !== undefined) { // Only when the inner text exists (reading _text would create it)
            json.letterByLetter = this.letterByLetter;
            json.framesPerLetter = this.framesPerLetter;
        }
        return json;
    }

    // Public methods
    /**
     * Letter by letter display: show the whole text at once (e.g. to skip a dialog animation)
     */
    revealAll() {
        this._text.revealAll();
    }

    // Setters
    /**
     * Display the text letter by letter (true) or all at once (false, default).
     * Enabling it restarts the display from the first letter, and so does every new value.
     */
    set letterByLetter(enabled) {
        this._text.letterByLetter = enabled;
    }
    /**
     * Number of frames between the appearance of two letters (letter by letter display)
     */
    set framesPerLetter(frames) {
        this._text.framesPerLetter = frames;
    }

    // Getters
    get letterByLetter() {
        return this._text.letterByLetter;
    }
    get framesPerLetter() {
        return this._text.framesPerLetter;
    }
    /** True once every letter is displayed (always true without letter by letter display) */
    get revealed() {
        return this._text.revealed;
    }
}

export { TextArea };
