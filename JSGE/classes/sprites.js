import {Animation} from "./animation.js";
import { applyOptions, checkOptions, deprecate, checkName } from "./options.js";
class Sprite {
    #image;
    #imageLoaded = false;
    #animate;
    #animations;
    #width;
    #height;
    #ctx;
    #name = null;
    // Use Sprite.create() or Sprite.load()
    constructor(imageSrc,animate,width,height) {
        if(!imageSrc) {
            this.image = document.createElement('canvas');
            this.#ctx = this.image.getContext('2d');
            this.image.width = width;
            this.image.height = height;
            this.imageLoaded = true;
            this.width = width;
            this.height = height;
        }else {
            this.image = new Image();
        }
        this.image.src = imageSrc;
        this.animate = animate;
        this.animations = new Animation({image:this.image,row:1,column:1,frameRate:1});
    }
    /**
     * Load a sprite from an image (asynchronous)
     * @param {object} options
     * @param {string} options.src - Path of the image
     * @param {boolean} options.animate - The image is a sprite sheet (default false)
     * @param {string} options.name - Name of the sprite (default null)
     * @returns {Promise<Sprite>} Resolved once the image is loaded
     */
    static async load(options, legacyAnimate) {
        if(typeof options === 'string') {
            deprecate('Sprite.load(src, animate), use Sprite.load({src, animate})');
            options = {src: options, animate: legacyAnimate};
        }
        options = checkOptions(options, 'Sprite');
        const {src, animate = false} = options;
        if(typeof src !== 'string' || src === '')
            throw new Error('Sprite.load: src must be a non empty string');
        const sprite = new Sprite(src,animate);
        applyOptions(sprite, options, ['name'], 'Sprite', ['src', 'animate']);
        return new Promise((resolve, reject) => {
            sprite.image.onload = () => {
                sprite.#imageLoaded = true;
                if(sprite.animate) {
                    sprite.animations.initSpritSheet();
                } else {
                    sprite.initSpriteSheet();
                }
                resolve(sprite);
            }
            sprite.image.onerror = () => {
                reject(new Error(`Failed to load image ${src}`));
            }
        }
    )}
    /**
     * Create an empty sprite (a canvas to draw on, see sprite.ctx)
     * @param {object} options
     * @param {object} options.dimensions - Dimensions of the sprite {width,height}
     * @param {boolean} options.animate - The sprite is a sprite sheet (default false)
     * @param {string} options.name - Name of the sprite (default null)
     * @returns {Sprite}
     */
    static create(options, legacyHeight, legacyAnimate) {
        if(typeof options === 'number') {
            deprecate('Sprite.create(width, height, animate), use Sprite.create({dimensions:{width,height}, animate})');
            options = {dimensions: {width: options, height: legacyHeight}, animate: legacyAnimate};
        }
        options = checkOptions(options, 'Sprite');
        const {dimensions, animate = false} = options;
        if(!(dimensions instanceof Object) || typeof dimensions.width !== 'number' || typeof dimensions.height !== 'number')
            throw new Error('Sprite.create: dimensions must be {width, height}');
        const sprite = new Sprite(null,animate,dimensions.width,dimensions.height);
        return applyOptions(sprite, options, ['name'], 'Sprite', ['dimensions', 'animate']);
    }

    initSpriteSheet(){
        this.width = this.image.width;
        this.height = this.image.height;
    }

    // Setters
    set image(image) {
        this.#image = image;
    }
    set imageLoaded(loaded) {
        this.#imageLoaded = loaded;
    }
    set animate(animate) {
        this.#animate = animate;
    }
    set animations(animations) {
        this.#animations = animations;
    }
    set width(width) {
        this.#width = width;
    }
    set height(height) {
        this.#height = height;
    }
    set name(name) {
        this.#name = checkName(name);
    }

    // Getters
    get image() {
        return this.#image;
    }
    get imageLoaded() {
        return this.#imageLoaded;
    }
    get animate() {
        return this.#animate;
    }
    get animations() {
        return this.#animations;
    }
    get width() {
        return this.#width;
    }
    get height() {
        return this.#height;
    }
    get ctx() {
        return this.#ctx;
    }
    get dimensions() {
        return {width: this.#width, height: this.#height};
    }
    get name() {
        return this.#name;
    }
}

export  {Sprite};