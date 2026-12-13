/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {Gadget} from './gadget.js'
import { applyOptions, checkOptions, deprecate } from "./options.js";
class Button extends Gadget {
    static jsonType = 'Button'; // Type written in the exported scenes
    // Default style of a button, the options given to Button.create() override it
    static #defaultStyle = {
        borderRadius: [5],
        backgroundColor: "lightGrey",
        border: { color: "black" },
        hoverStyle: { backgroundColor: "darkGrey" },
        activeStyle: { backgroundColor: "grey" },
    };
    // Options applied through the setters, in this order (border uses backgroundColor as fallback color)
    static #optionKeys = [
        'backgroundColor', 'color', 'border', 'borderRadius', 'boxShadow', 'padding',
        'font', 'textAlign', 'textBaseline', 'textDirection',
        'backgroundImage', 'backgroundSlice', 'hoverStyle', 'activeStyle', 'focusStyle', 'focusable',
        'onClick', 'onPress', 'onMouseEnter', 'onMouseLeave', 'onMouseOver', 'script', 'name', 'space',
    ];

    // Use Button.create()
    constructor({position,dimensions,value}){
        super({position,dimensions,value})
    }
    /**
     * Create a button
     * @param {object} options
     * @param {string} options.value - Text of the button, text effects allowed (default "")
     * @param {object} options.position - Position in the world {x,y} (default {x:0,y:0})
     * @param {object} options.dimensions - Dimensions {width,height} (default {width:120,height:40})
     * @param {string} options.backgroundColor - Background color (default "lightGrey")
     * @param {string} options.color - Text color
     * @param {object} options.border - Border {color, lineWidth, style} (default {color:"black"})
     * @param {Array} options.borderRadius - Border radius [tl, tr, bl, br] (default [5])
     * @param {object|Array} options.boxShadow - Box shadow(s)
     * @param {number|Array} options.padding - Space between the edges and the text: a number, [vertical, horizontal] or [top, right, bottom, left] (default 0)
     * @param {string} options.font - Font of the text
     * @param {string} options.textAlign - 'start','end','left','right' or 'center'
     * @param {string} options.textBaseline - 'top','hanging','middle','alphabetic','ideographic' or 'bottom'
     * @param {string} options.textDirection - 'ltr','rtl' or 'inherit'
     * @param {string} options.backgroundImage - Background image path, drawn over the background color, stretched to the size of the button (default none)
     * @param {number|Array|object} options.backgroundSlice - 9-slice of the background image, in pixels of the image: a number, [vertical, horizontal],
     *   [top, right, bottom, left] or {top, right, bottom, left}; the corners keep their size (default none: the whole image is stretched)
     * @param {object} options.hoverStyle - Style override while hovered, backgroundImage / backgroundSlice included (default {backgroundColor:"darkGrey"})
     * @param {object} options.activeStyle - Style override while pressed, backgroundImage / backgroundSlice included (default {backgroundColor:"grey"})
     * @param {object} options.focusStyle - Style override while selected with the keyboard or a gamepad (see Scene navigation)
     *   (default null: the hoverStyle)
     * @param {boolean} options.focusable - It can be selected in a menu (default true)
     * @param {Function} options.onClick - Called on click
     * @param {Function} options.onPress - Called when the mouse button is pressed over the button
     * @param {Function} options.onMouseEnter - Called when the mouse enters the button: onMouseEnter(camera)
     * @param {Function} options.onMouseLeave - Called when the mouse leaves the button: onMouseLeave(camera)
     * @param {Function} options.onMouseOver - Called on each frame while the mouse is over the button: onMouseOver(camera)
     * @param {string} options.name - Name of the button (default null)
     * @param {string} options.space - "world" (default) or "screen": the position is in pixels of the camera, the button
     *   does not move with the scrolling (HUD, see space)
     * @returns {Button}
     */
    static create(options, ...legacy) {
        if (typeof options === 'string' || legacy.length) {
            deprecate('Button.create(value, dimension, position, backgroundType, src), use Button.create({value, dimensions, position, backgroundImage})');
            const [dimensions, position, backgroundType = 'color', src] = legacy;
            if (backgroundType !== 'color' && backgroundType !== 'image')
                throw new Error('Invalid backgroundType, must be "color" or "image"');
            options = { value: options, dimensions, position };
            if (backgroundType === 'image' && src !== undefined) options.backgroundImage = src;
        }
        options = checkOptions(options, 'Button');
        const { value = "", position = { x: 0, y: 0 }, dimensions = { width: 120, height: 40 } } = options;
        const button = new Button({ position: { x: position.x, y: position.y }, dimensions, value });
        return applyOptions(button, { ...Button.#defaultStyle, ...options }, Button.#optionKeys, 'Button',
            ['value', 'position', 'dimensions']);
    }

    // Getters
    /** 'image' once the background image is loaded, 'color' otherwise */
    get backgroundType(){
        return this._backgroundImageInfo ? 'image' : 'color';
    }
    /** Loaded background image: {image, width, height} (undefined while it loads or without image) */
    get backgroundInfo(){
        return this._backgroundImageInfo;
    }
}

export {Button}
