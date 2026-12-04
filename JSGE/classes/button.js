import {Gadget} from './gadget.js'
import { applyOptions, checkOptions, deprecate } from "./options.js";
class Button extends Gadget {
    #backgroundType = 'color';
    #backgroundInfos;
    #backgroundImageSrc; // Path given to backgroundImage (exported by toJSON)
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
        'backgroundImage', 'hoverStyle', 'activeStyle',
        'onClick', 'onPress', 'onMouseEnter', 'onMouseLeave', 'onMouseOver', 'name',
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
     * @param {string} options.backgroundImage - Background image path (not rendered yet, see the backgroundImage setter)
     * @param {object} options.hoverStyle - Style override while hovered (default {backgroundColor:"darkGrey"})
     * @param {object} options.activeStyle - Style override while pressed (default {backgroundColor:"grey"})
     * @param {Function} options.onClick - Called on click
     * @param {Function} options.onPress - Called when the mouse button is pressed over the button
     * @param {Function} options.onMouseEnter - Called when the mouse enters the button: onMouseEnter(camera)
     * @param {Function} options.onMouseLeave - Called when the mouse leaves the button: onMouseLeave(camera)
     * @param {Function} options.onMouseOver - Called on each frame while the mouse is over the button: onMouseOver(camera)
     * @param {string} options.name - Name of the button (default null)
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

    /**
     * Export the button: the options of Button.create()
     * @returns {object}
     */
    toJSON() {
        const json = super.toJSON();
        if (this.#backgroundImageSrc !== undefined) json.backgroundImage = this.#backgroundImageSrc;
        return json;
    }

    // Setters
    /**
     * Load an image to use as background.
     * TODO: the image is loaded and stored (backgroundType 'image', backgroundInfo) but Gadget does not render it yet.
     */
    set backgroundImage(backgroundImage){
        if (typeof backgroundImage !== 'string')
            throw new Error('Invalid backgroundImage, must be an image path');
        console.warn('[JSGE] Button.backgroundImage: background images are not rendered yet, the background color is used.');
        this.#backgroundImageSrc = backgroundImage;
        const img = new Image();
        img.onload = () => {
            this.#backgroundType = 'image';
            this.#backgroundInfos = {
                image: img,
                width: img.width,
                height: img.height,
            };
        }
        img.onerror = () => {
            console.error(`[JSGE] Button.backgroundImage: failed to load image ${backgroundImage}`);
        }
        img.src = backgroundImage;
    }
    set backgroundInfos(backgroundInfos){
        this.#backgroundInfos = backgroundInfos
    }

    // Getters
    get backgroundType(){
        return this.#backgroundType;
    }
    get backgroundInfo(){
        return this.#backgroundInfos;
    }
}

export {Button}
