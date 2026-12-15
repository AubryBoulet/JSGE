/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Camera } from "./camera.js";
import { Sprite } from "./sprites.js";
import { Sound } from "./sound.js";
import { Font } from "./font.js";
import { Input } from "./input.js";
import { Display } from "./display.js";
import { Light } from "./light.js";
import { Scene } from "./scene.js";
import { Entity } from "./entity.js";
import { GameElement } from "./element.js";
import { Button } from "./button.js";
import { TextArea } from "./textArea.js";
import { ParticleEmitter } from "./particleEmitter.js";
import { TileMap } from "./tileMap.js";
import { Path } from "./path.js";
import { Gadget } from "./gadget.js";
import { TouchControls } from "./touchControls.js";
import { Time } from "./time.js";
import { leaveMenu } from "./navigation.js";
import { checkOptions, applyOptions, setTemplate } from "./options.js";

// Gadgets: their text (value) is never taken from a template
const GADGET_TYPES = ['Button', 'TextArea'];

// Classes that can be placed in an exported scene, by their jsonType
const SCENE_TYPES = { Entity, GameElement, Button, TextArea, ParticleEmitter, TileMap, Light, Path };

// Default options of the path followed by an entity (see Entity path)
const PATH_DEFAULTS = { speed: 1, mode: 'once', wait: 0, relative: false, faces: null };

// Callback options of each type: exported as handler names
const GADGET_CALLBACKS = ['onClick', 'onPress', 'onMouseEnter', 'onMouseLeave', 'onMouseOver'];
const CALLBACKS = {
    Camera: ['onUpdate', 'postProcess', 'onMouseMove'],
    Scene: ['onEnter', 'onLeave', 'onUpdate', 'onLeaveBounds', 'onFocus', 'onCancel'],
    Button: GADGET_CALLBACKS,
    TextArea: GADGET_CALLBACKS,
    GameElement: ['onCollision', 'onUpdate'],
    Entity: ['onLand', 'onArrive', 'onUpdate', 'onCollision'],
    ParticleEmitter: [],
    TileMap: [],
    Light: ['onUpdate'],
    Path: [],
};

// Options holding an image path: relative to the JSON file
const PATH_KEYS = { Sprite: ['src'], Sound: ['src'], Font: ['src'], Camera: ['backgroundImage'], Button: ['backgroundImage'], TextArea: ['backgroundImage'] };
// Styles of the gadgets that can hold an image path too
const STYLE_KEYS = { Button: ['hoverStyle', 'activeStyle', 'focusStyle'], TextArea: ['hoverStyle', 'activeStyle', 'focusStyle'] };

// Apply convert to the image paths of the options of an object (its styles included)
function convertPaths(type, json, convert) {
    (PATH_KEYS[type] || []).forEach((key) => {
        if (typeof json[key] === 'string') json[key] = convert(json[key]);
    });
    (STYLE_KEYS[type] || []).forEach((key) => {
        const style = json[key];
        if (style && typeof style === 'object' && typeof style.backgroundImage === 'string')
            json[key] = { ...style, backgroundImage: convert(style.backgroundImage) };
    });
    return json;
}

const hasProtocol = (path) => /^[a-z][a-z0-9+.-]*:/i.test(path);

function deepEqual(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => deepEqual(a[key], b[key]));
}

/**
 * Remove from json the options having the same value as in defaults (the export of a blank object).
 * Only whole options are removed: an object option is written entirely as soon as one of its values differs.
 */
function removeDefaults(json, defaults, keep = []) {
    Object.keys(json).forEach((key) => {
        if (!keep.includes(key) && key in defaults && deepEqual(json[key], defaults[key])) delete json[key];
    });
    return json;
}

/**
 * Remove the default values of an exported sprite (see Sprite.load: animate is implied by animations,
 * column / row / frameRate default 1, the frameRate of an animation defaults to the sheet frameRate,
 * tiles margin / spacing default 0, elevations default {})
 */
function removeSpriteDefaults(json) {
    if (json.name === null) delete json.name;
    if (json.animations) {
        delete json.animate;
        const animations = json.animations;
        ['column', 'row'].forEach((key) => { if (animations[key] === 1) delete animations[key]; });
        const frameRate = animations.frameRate ?? 1;
        if (animations.frameRate === 1) delete animations.frameRate;
        (animations.list ?? []).forEach((anim) => { if (anim.frameRate === frameRate) delete anim.frameRate; });
        if (Array.isArray(animations.list) && animations.list.length === 0) delete animations.list;
    } else if (json.animate === false) {
        delete json.animate;
    }
    if (json.tiles) {
        ['margin', 'spacing'].forEach((key) => { if (json.tiles[key] === 0) delete json.tiles[key]; });
        if (json.tiles.elevations && Object.keys(json.tiles.elevations).length === 0) delete json.tiles.elevations;
        if (json.tiles.oneWay && Object.keys(json.tiles.oneWay).length === 0) delete json.tiles.oneWay;
        if (json.tiles.slopes && Object.keys(json.tiles.slopes).length === 0) delete json.tiles.slopes;
    }
    return json;
}

/**
 * Remove the default values of the layers of an exported tile map (name / tileset null, visible / blocking true, opacity 1)
 */
function removeLayerDefaults(json) {
    (json.layers ?? []).forEach((layer) => {
        if (layer.name === null) delete layer.name;
        if (layer.tileset === null) delete layer.tileset;
        if (layer.visible === true) delete layer.visible;
        if (layer.opacity === 1) delete layer.opacity;
        if (layer.blocking === true) delete layer.blocking;
        if (layer.plane === null) delete layer.plane;
    });
    return json;
}

/**
 * Resolve a path read in a JSON file against the URL of this file
 */
function resolvePath(path, baseUrl) {
    if (typeof path !== 'string' || hasProtocol(path)) return path;
    return new URL(path, baseUrl).href;
}

/**
 * Write a path relative to the URL of the JSON file (same origin only, data: / blob: URLs are kept as is)
 */
function relativePath(path, baseUrl) {
    if (typeof path !== 'string') return path;
    let url;
    try { url = new URL(path, document.baseURI); } catch { return path; }
    if (url.protocol === 'data:' || url.protocol === 'blob:') return path;
    const base = new URL(baseUrl, document.baseURI);
    if (url.protocol !== base.protocol || url.host !== base.host) return url.href;
    const from = base.pathname.split('/').slice(0, -1); // Directory of the JSON file
    const to = url.pathname.split('/');
    let i = 0;
    while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
    return [...Array(from.length - i).fill('..'), ...to.slice(i)].join('/') + url.search + url.hash;
}

/**
 * Give a unique name (prefix1, prefix2...) to the objects without name
 * @param {object[]} objects - Objects to name
 * @param {string} prefix
 * @param {object[]} all - Objects whose names are already taken (default: objects)
 */
function nameObjects(objects, prefix, all = objects) {
    const used = new Set(all.map((obj) => obj.name).filter((name) => name !== null));
    let index = 1;
    objects.forEach((obj) => {
        if (obj.name !== null) return;
        while (used.has(prefix + index)) index++;
        obj.name = prefix + index;
        used.add(obj.name);
    });
}

/**
 * Load the loading screen image of Project.load. Never rejects: a missing image is reported and gives null
 */
function loadLoadingImage(src) {
    return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => {
            console.warn(`[JSGE] Project.load: loadingImage ${src} could not be loaded, loading without it`);
            resolve(null);
        };
        image.src = src;
    });
}

// Two fonts of the same family, weight and style cannot be in a project
function checkUniqueFonts(fonts, where) {
    fonts.forEach((font, i) => {
        const twin = fonts.findIndex((other) => other._sameFace(font));
        if (twin !== i) throw new Error(`${where}: fonts[${twin}] and fonts[${i}] are the same font ("${font.family}", weight ${font.weight}, style ${font.style})`);
    });
}

function checkUniqueNames(objects, what) {
    const seen = new Set();
    objects.forEach((obj) => {
        if (seen.has(obj.name))
            throw new Error(`Project: two different ${what} named "${obj.name}", names must be unique`);
        seen.add(obj.name);
    });
}

/**
 * Blank objects (created with no option) giving the default values of each type, by their export.
 * Cameras and gadgets register themselves in global lists: destroy() removes them.
 */
class Blanks {
    #json = new Map();
    #objects = [];

    // Export of a blank object of this type (Entity / GameElement need a sprite, TileMap a tileset: the one of the
    // exported object)
    get(type, sprite) {
        const key = (type === 'Entity' || type === 'GameElement' || type === 'TileMap') ? sprite : type;
        if (!this.#json.has(type)) this.#json.set(type, new Map());
        const cache = this.#json.get(type);
        if (!cache.has(key)) {
            const blank = this.#create(type, sprite);
            this.#objects.push(blank);
            cache.set(key, blank.toJSON());
        }
        return cache.get(key);
    }
    destroy() {
        this.#objects.forEach((obj) => {
            if (obj instanceof Camera) obj.deleteCamera(obj);
            else if (typeof obj.destroy === 'function') obj.destroy();
        });
        this.#objects = [];
    }
    #create(type, sprite) {
        if (type === 'Camera') return Camera.create({ canvas: document.createElement('canvas') });
        if (type === 'Entity' || type === 'GameElement') return SCENE_TYPES[type].create({ sprite });
        if (type === 'TileMap') return TileMap.create({ tileset: sprite, columns: 1, rows: 1 });
        return SCENE_TYPES[type].create({});
    }
}

class Project {
    static FORMAT = 'jsge';
    static VERSION = 1;
    #sprites = [];
    #sounds = [];
    #fonts = [];
    #inputs = {}; // Actions and their keys {action: [codes]}, bound by Project.load (see Input.bind)
    #touchLayouts = {}; // Named layouts of touch controls {name: config}, registered by Project.load (see Camera.touchLayout)
    #display = null; // Display settings of the game {mode, background, smoothing} (see Display.fit), null: none
    #cameras = [];
    #scenes = [];
    #startScene = null;
    #currentScene = null;
    #openScenes = []; // Scenes opened over the current one, from the bottom to the top: {scene, modal, hidePrevious, paused}
    #scenesJSON = new Map(); // Scene -> its JSON, for the scenes made by Project.load (goTo with reset)
    #handlers = {};
    #baseUrl;
    #defaults = false;
    #templates = []; // Templates of objects (JSON), see templates

    // Use Project.create() or Project.load()
    constructor() {
        this.#baseUrl = document.baseURI;
    }

    /**
     * Create a project from existing objects, to export them (see toJSON)
     * @param {object} options
     * @param {Sprite[]} options.sprites - Sprites to export (the sprites used by the scenes objects are added automatically)
     * @param {Sound[]} options.sounds - Sounds to export (see Sound.load)
     * @param {Font[]} options.fonts - Fonts to export (see Font.load)
     * @param {object} options.inputs - Actions and their keys {action: [codes]} to export (see Input.bind)
     * @param {object} options.touchLayouts - Layouts of touch controls {name: {visible, opacity, controls}} to export (see
     *   Camera.touchLayout; the layouts named by the cameras and the scenes are added automatically)
     * @param {object|null} options.display - Display settings of the game {mode, background, smoothing} (see Display.fit), null: none
     * @param {Camera[]} options.cameras - Cameras to export (the parents of child cameras are added automatically)
     * @param {Scene[]} options.scenes - Scenes to export (their cameras are added automatically)
     * @param {Scene} options.startScene - Scene the game starts with, one of the scenes (default: the first scene)
     * @param {object} options.handlers - Callbacks by name {name: function}: a callback found here is exported as its name
     * @param {object[]} options.templates - Templates of objects, as in a project file (see templates)
     * @param {string} options.baseUrl - URL where the JSON file will be stored, the image paths are written relative to it (default: the page URL)
     * @param {boolean} options.defaults - Also export the options having their default value (default false: only the values that differ are written)
     * @returns {Project}
     */
    static create(options) {
        options = checkOptions(options, 'Project');
        return applyOptions(new Project(), options, ['sprites', 'sounds', 'fonts', 'inputs', 'touchLayouts', 'display', 'cameras', 'scenes', 'startScene', 'handlers', 'templates', 'baseUrl', 'defaults'], 'Project');
    }

    /**
     * Load a project from a JSON file (or an already parsed object) and create its sprites, sounds, fonts, cameras and scenes.
     * Its actions (inputs) are bound (Input.bind), its touchLayouts registered (Camera.touchLayout).
     * @param {string|object} source - URL of the JSON file, or the parsed JSON object
     * @param {object} options
     * @param {HTMLCanvasElement|object} options.canvas - Canvas of the cameras, or {cameraName: canvas} (child cameras use their parent canvas)
     * @param {object} options.handlers - Callbacks by name {name: function}, used for the callbacks written as names in the file
     * @param {string} options.baseUrl - URL the image and sound paths are relative to (default: the JSON file URL, or the page URL for an object)
     * @param {string} options.loadingImage - Image of the loading screen, loaded first, alone (path relative as the
     *   project files). Given to onProgress; if it cannot be loaded, a warning is logged and the image is null
     * @param {function} options.onProgress - Called with {loaded, total, ratio, file, image}: once with loaded 0 when
     *   the JSON and the loading image are ready, then after each file (sprite image, sound or font). loaded / total count
     *   files; ratio is loaded / total, from 0 to 1 (1 when there is no file); file is the path of the file just loaded
     *   as written in the project (null on the first call); image is the loading image (null without loadingImage).
     *   The last call (ratio 1) comes before the promise resolves; no call after a failure
     * @returns {Promise<Project>} Resolved once every sprite image, every sound and every font is loaded
     */
    static async load(source, options) {
        options = checkOptions(options, 'Project');
        const known = ['canvas', 'handlers', 'baseUrl', 'loadingImage', 'onProgress'];
        Object.keys(options).forEach((key) => {
            if (!known.includes(key)) console.warn(`[JSGE] Project.load: unknown option "${key}" ignored`);
        });
        const { loadingImage, onProgress } = options;
        if (loadingImage !== undefined && (typeof loadingImage !== 'string' || loadingImage === ''))
            throw new Error('Project.load: loadingImage must be a non empty string');
        if (onProgress !== undefined && typeof onProgress !== 'function')
            throw new Error('Project.load: onProgress must be a function');
        let baseUrl = options.baseUrl, url = null;
        if (typeof source === 'string') {
            url = new URL(source, document.baseURI).href;
            baseUrl ??= url;
        } else if (source === null || typeof source !== 'object' || Array.isArray(source)) {
            throw new Error('Project.load: source must be a URL or a JSON object');
        }
        const project = new Project();
        if (baseUrl !== undefined) project.baseUrl = new URL(baseUrl, document.baseURI).href;
        if (options.handlers !== undefined) project.handlers = options.handlers;
        // The loading image is downloaded with the JSON, before the other files
        const image = loadingImage === undefined ? Promise.resolve(null) : loadLoadingImage(resolvePath(loadingImage, project.#baseUrl));
        let json = source;
        if (url !== null) {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Project.load: failed to load ${url} (${response.status})`);
            json = await response.json();
        }
        await project.#load(json, options.canvas, { image: await image, onProgress });
        return project;
    }

    /**
     * Export the project: {format, version, startScene, sprites, sounds, fonts, inputs, touchLayouts, display, cameras, scenes}, ready for JSON.stringify
     * (sounds, fonts and inputs only when there are some, or with defaults). Unnamed sprites, unnamed sounds, unnamed cameras used as parent or by a scene, and an unnamed start scene are given a name
     * (sprite1, camera1, scene1...) as they are referenced by name.
     * The options having their default value are not written, unless the project was created with defaults: true.
     * @returns {object}
     */
    toJSON() {
        const sprites = this.#collectSprites();
        const cameras = this.#collectCameras();
        nameObjects(sprites, 'sprite');
        nameObjects(this.#sounds, 'sound');
        nameObjects(cameras.filter((cam) => cameras.some((child) => child._parentCamera === cam) ||
            this.#scenes.some((scene) => scene.camera === cam)), 'camera', cameras);
        if (this.#startScene) {
            if (!this.#scenes.includes(this.#startScene))
                throw new Error('Project.toJSON: the start scene is not one of the project scenes');
            nameObjects([this.#startScene], 'scene', this.#scenes);
        }
        checkUniqueNames(sprites, 'sprites');
        checkUniqueNames(this.#sounds, 'sounds');
        checkUniqueFonts(this.#fonts, 'Project.toJSON');
        checkUniqueNames(cameras.filter((cam) => cam.name !== null), 'cameras');
        checkUniqueNames(this.#scenes.filter((scene) => scene.name !== null), 'scenes');

        const blanks = this.#defaults ? null : new Blanks();
        try {
            const spritesJSON = sprites.map((sprite) => {
                if (sprite.src === null)
                    console.warn(`[JSGE] Project.toJSON: sprite "${sprite.name}" was made with Sprite.create(), its drawing is not exported (empty sprite)`);
                const json = this.#exportPaths('Sprite', sprite.toJSON());
                return blanks ? removeSpriteDefaults(json) : json;
            });
            const camerasJSON = cameras.map((cam) => {
                const json = cam.toJSON();
                if (blanks) removeDefaults(json, blanks.get('Camera'));
                if (json.follow) {
                    if (typeof json.follow.entity !== 'string') {
                        console.warn(`[JSGE] Project.toJSON: camera${cam.name ? ` "${cam.name}"` : ''} follows an entity without name, follow not exported`);
                        delete json.follow;
                    } else if (blanks) {
                        const follow = json.follow;
                        if (follow.deadZone.width === 0 && follow.deadZone.height === 0) delete follow.deadZone;
                        if (follow.lerp === 1) delete follow.lerp;
                        if (follow.bounds === null) delete follow.bounds;
                    }
                }
                return this.#exportObject('Camera', cam, json);
            });
            const scenesJSON = this.#scenes.map((scene) => {
                const json = this.#exportObject('Scene', scene, scene.toJSON());
                if (blanks) ['name', 'camera', 'script', 'bounds'].forEach((key) => { if (json[key] === null) delete json[key]; });
                if (blanks && json.pauseMode === 'pause') delete json.pauseMode;
                if (blanks && !json.navigation) delete json.navigation;
                if (blanks && json.firstFocus === null) delete json.firstFocus;
                // Scene.toJSON keeps the scene order and skips the objects without jsonType: same filter here to match them
                const items = scene._items.filter(({ el }) => typeof el?.constructor?.jsonType === 'string' && typeof el.toJSON === 'function');
                json.objects = json.objects.map((obj, i) => {
                    // The sprite / tileset and the size of a tile map are required options: always written
                    const el = items[i].el;
                    if (blanks) {
                        removeDefaults(obj, blanks.get(obj.type, el instanceof TileMap ? el.tileset : el.sprite), ['sprite', 'tileset', 'columns', 'rows', 'layers']);
                        if (el instanceof TileMap) removeLayerDefaults(obj);
                        if (el instanceof Entity && obj.path) removeDefaults(obj.path, PATH_DEFAULTS);
                    }
                    const json = this.#exportObject(obj.type, el, obj);
                    if (el.script && json.script === undefined) json.script = el.script;
                    if (json.script === null) delete json.script;
                    return el.template ? this.#templateDiff(json, el, blanks) : json;
                });
                return json;
            });
            const json = { format: Project.FORMAT, version: Project.VERSION };
            if (this.#startScene || !blanks) json.startScene = this.#startScene?.name ?? null;
            if (this.#templates.length || !blanks) json.templates = this.templates;
            Object.assign(json, { sprites: spritesJSON });
            if (this.#sounds.length || !blanks) json.sounds = this.#sounds.map((sound) => {
                const soundJSON = this.#exportPaths('Sound', sound.toJSON());
                if (blanks && soundJSON.volume === 1) delete soundJSON.volume;
                if (blanks && soundJSON.group === 'sfx') delete soundJSON.group;
                return soundJSON;
            });
            if (this.#fonts.length || !blanks) json.fonts = this.#fonts.map((font) => {
                const fontJSON = this.#exportPaths('Font', font.toJSON());
                if (blanks && fontJSON.weight === 'normal') delete fontJSON.weight;
                if (blanks && fontJSON.style === 'normal') delete fontJSON.style;
                return fontJSON;
            });
            if (Object.keys(this.#inputs).length || !blanks) json.inputs = this.inputs;
            // The layouts given, and the ones named by the cameras and the scenes exported
            const layouts = this.touchLayouts;
            [...camerasJSON, ...scenesJSON].forEach(({ touchControls }) => {
                if (typeof touchControls === 'string' && !layouts[touchControls] && Camera.touchLayouts[touchControls]) layouts[touchControls] = Camera.touchLayouts[touchControls];
            });
            if (Object.keys(layouts).length || !blanks) json.touchLayouts = layouts;
            if (this.#display) json.display = this.display;
            return Object.assign(json, { cameras: camerasJSON, scenes: scenesJSON });
        } finally {
            blanks?.destroy();
        }
    }

    /** Get a sprite by name */
    sprite(name) {
        return this.#sprites.find((sprite) => sprite.name === name) ?? null;
    }
    /** Get a sound by name */
    sound(name) {
        return this.#sounds.find((sound) => sound.name === name) ?? null;
    }
    /** Get a camera by name */
    camera(name) {
        return this.#cameras.find((cam) => cam.name === name) ?? null;
    }
    /** Get a scene by name */
    scene(name) {
        return this.#scenes.find((scene) => scene.name === name) ?? null;
    }

    /**
     * Make a scene the current scene of the game (the game loop draws project.currentScene): calls the onLeave of
     * the current scene, then the onEnter of the new one. Going to the current scene again does nothing, unless
     * reset is true. The objects of a scene keep their state when the game leaves it and comes back.
     * The scenes opened over the current one (openScene) are closed first, going to the current scene included.
     * @param {Scene|string} scene - The scene or its name, one of the project scenes
     * @param {object} options
     * @param {boolean} options.reset - Rebuild the scene from the JSON it was loaded from, as at the start of the
     *   game (default false). Only for the scenes made by Project.load. The scene is replaced by a new Scene object
     *   with new objects: get them again after the reset (in onEnter for instance).
     * @returns {Scene} The new current scene
     */
    goTo(scene, options) {
        options = checkOptions(options, 'Project.goTo');
        Object.keys(options).forEach((key) => {
            if (key !== 'reset') console.warn(`[JSGE] Project.goTo: unknown option "${key}" ignored`);
        });
        const { reset = false } = options;
        if (typeof reset !== 'boolean') throw new Error('Project.goTo: reset must be a boolean');
        let target = this.#findScene(scene, 'goTo');
        if (reset) this.#checkReset(target, 'goTo');
        this.#closeFrom(0, target);
        const previous = this.#currentScene;
        if (target === previous && !reset) return target;
        if (reset) target = this.#resetScene(target);
        if (previous) this.#silence(previous);
        previous?._leave(target);
        this.#currentScene = target;
        this.#applyTouch();
        target._enter(previous === target ? null : previous);
        return target;
    }

    /**
     * Open a scene over the current one, which stays drawn under it: pause menu, dialog box, results, HUD... (see draw).
     * Calls its onEnter(scene, sceneUnderIt); the scenes under it are not left. A scene already open stays where it is.
     * A scene with its own camera does not follow the scrolling, the zoom nor the effects of the game; in the same camera
     * its objects are drawn over the game whatever their zOrder (give them space: "screen" if the camera moves).
     * @param {Scene|string} scene - The scene or its name, one of the project scenes, with a camera
     * @param {object} options
     * @param {boolean} options.modal - The gadgets of the scenes under it ignore the mouse and the menu keys (default
     *   true). false for a HUD
     * @param {boolean} options.pause - Pause the game (Time.pause) until the scene is closed, nothing if it is already
     *   paused (default false). The scene needs pauseMode "always" to keep running meanwhile.
     * @param {boolean} options.hidePrevious - The open scene just under it is not drawn until this one is closed, e.g. the
     *   options over a pause menu (default false). The current scene is always drawn.
     * @param {boolean} options.reset - Rebuild the scene first, as at the start of the game (default false, see goTo)
     * @returns {Scene} The open scene
     */
    openScene(scene, options) {
        options = checkOptions(options, 'Project.openScene');
        const { modal = true, pause = false, hidePrevious = false, reset = false, ...unknown } = options;
        Object.keys(unknown).forEach((key) => console.warn(`[JSGE] Project.openScene: unknown option "${key}" ignored`));
        Object.entries({ modal, pause, hidePrevious, reset }).forEach(([key, value]) => {
            if (typeof value !== 'boolean') throw new Error(`Project.openScene: ${key} must be a boolean`);
        });
        if (!this.#currentScene) throw new Error('Project.openScene: no current scene, call goTo() first');
        let target = this.#findScene(scene, 'openScene');
        if (target === this.#currentScene) throw new Error('Project.openScene: this scene is the current scene');
        if (!target.camera) throw new Error(`Project.openScene: the scene${target.name ? ` "${target.name}"` : ''} has no camera`);
        if (this.#openScenes.some((open) => open.scene === target)) return target;
        if (reset) {
            this.#checkReset(target, 'openScene');
            target = this.#resetScene(target);
        }
        const under = this.#openScenes.at(-1)?.scene ?? this.#currentScene;
        if (hidePrevious && this.#openScenes.length) this.#silence(under);
        const paused = pause && !Time.paused;
        if (paused) Time.pause();
        target._navigation.frameId = -Infinity; // The menu opens: its firstFocus is selected
        this.#openScenes.push({ scene: target, modal, hidePrevious, paused });
        this.#applyTouch();
        target._enter(under);
        return target;
    }

    /**
     * Close a scene opened by openScene, with the ones opened over it: calls their onLeave(scene, sceneUnderIt), from the
     * top. The game resumes if the scene paused it.
     * @param {Scene|string} scene - The scene or its name (default: the last one opened)
     * @returns {boolean} false if it was not open
     */
    closeScene(scene) {
        const index = scene === undefined ? this.#openScenes.length - 1
            : this.#openScenes.indexOf(this.#openScenes.find((open) => open.scene === this.#findScene(scene, 'closeScene')));
        if (index < 0) return false;
        this.#closeFrom(index);
        return true;
    }

    /**
     * Draw one frame of the game: the current scene, then the scenes opened over it. To be called on every frame:
     * the cameras of these scenes are cleared, the scenes drawn and the cameras shown on their canvas.
     * @returns {boolean} false if there was no new frame to draw yet (see the targetFPS of the cameras)
     */
    draw() {
        if (!this.#currentScene) throw new Error('Project.draw: no current scene, call goTo() first');
        this.#applyTouch(); // A scene touchControls changed while shown
        const shown = [{ scene: this.#currentScene, modal: false }];
        this.#openScenes.forEach((open, i) => {
            if (!this.#openScenes[i + 1]?.hidePrevious) return shown.push(open);
            // Hidden, not closed: its menu keeps its selection
            const { camera } = open.scene._navigation;
            if (camera) open.scene._navigation.frameId = camera._frameId;
        });
        let blocked = false;
        for (const { scene, modal } of [...shown].reverse()) {
            if (!scene.camera) throw new Error(`Project.draw: the scene${scene.name ? ` "${scene.name}"` : ''} has no camera`);
            scene._blocked = blocked;
            blocked ||= modal;
        }
        // Main cameras, from the bottom to the top: a scene drawn in a child camera is shown by its parent
        const mains = [...new Set(shown.map(({ scene }) => {
            let cam = scene.camera;
            while (cam._parentCamera) cam = cam._parentCamera;
            return cam;
        }))];
        mains.forEach((cam) => cam.clear());
        const used = new Set();
        shown.forEach(({ scene }) => {
            if (used.has(scene.camera)) scene._drawOver();
            else scene.draw();
            used.add(scene.camera);
        });
        const drawn = mains.map((cam) => cam.flipBuffer()).includes(true);
        // Several main cameras: each one may have drawn a frame or not, their pictures are put together again
        if (drawn && mains.length > 1) {
            const canvases = new Set();
            mains.forEach((cam) => {
                cam._present(!canvases.has(cam.canvas));
                canvases.add(cam.canvas);
            });
        }
        return drawn;
    }

    #findScene(scene, method) {
        const target = typeof scene === 'string' ? this.scene(scene) : scene;
        if (!(target instanceof Scene) || !this.#scenes.includes(target))
            throw new Error(`Project.${method}: ${typeof scene === 'string' ? `scene "${scene}" not found` : 'not one of the project scenes'}`);
        return target;
    }
    #checkReset(scene, method) {
        if (!this.#scenesJSON.has(scene))
            throw new Error(`Project.${method}: the scene${scene.name ? ` "${scene.name}"` : ''} cannot be reset, it was not made by Project.load`);
    }
    // A scene no longer shown: its gadgets and its menu receive nothing more (its camera may not draw any more frame)
    #silence(scene) {
        scene._items.forEach(({ el }) => { if (el instanceof Gadget) el._silence(); });
        leaveMenu(scene);
    }
    // Close the open scenes from the top down to this index. next: scene the game goes to (default: the one under each)
    #closeFrom(index, next = null) {
        for (let count = this.#openScenes.length - index; count > 0; count--) {
            const { scene, paused } = this.#openScenes.pop();
            this.#silence(scene);
            if (paused) Time.resume();
            this.#applyTouch();
            scene._leave(next ?? this.#openScenes.at(-1)?.scene ?? this.#currentScene);
        }
    }
    // The touch controls of each camera: those of the last scene shown in it having touchControls (open scenes from the
    // top, then the current scene), else its own (see Scene touchControls)
    #applyTouch() {
        const shown = [this.#currentScene, ...this.#openScenes.map(({ scene }) => scene)].filter(Boolean).reverse();
        const cameras = new Set([...this.#cameras, ...this.#scenes.map((scene) => scene.camera).filter(Boolean)]);
        cameras.forEach((cam) => cam._setSceneTouch(shown.find((scene) => scene.camera === cam && scene._touchControls !== undefined)?._touchControls));
    }
    static #checkTouchLayouts(layouts, where) {
        if (!layouts || typeof layouts !== 'object' || Array.isArray(layouts)) throw new Error(`${where} must be an object {name: {visible, opacity, controls}}`);
        return Object.fromEntries(Object.entries(layouts).map(([name, config]) => {
            if (name === '') throw new Error(`${where}: a layout name cannot be empty`);
            return [name, TouchControls._check(config, `${where}.${name}`)];
        }));
    }

    // Private methods
    // Sprites given + sprites used by the scenes objects, without duplicates
    #collectSprites() {
        const sprites = [...new Set(this.#sprites)];
        this.#scenes.forEach((scene) => {
            scene._items.forEach(({ el }) => {
                if ((el instanceof Entity || el instanceof GameElement) && el.sprite && !sprites.includes(el.sprite))
                    sprites.push(el.sprite);
                if (el instanceof TileMap) {
                    [el.tileset, ...el.layers.map((layer) => layer.tileset)].forEach((tileset) => {
                        if (tileset && !sprites.includes(tileset)) sprites.push(tileset);
                    });
                }
            });
        });
        return sprites;
    }
    // Cameras given + cameras of the scenes + their parents, a parent always before its children
    #collectCameras() {
        const cameras = [];
        const add = (cam) => {
            if (cameras.includes(cam)) return;
            if (cam._parentCamera) add(cam._parentCamera);
            cameras.push(cam);
        };
        this.#cameras.forEach(add);
        this.#scenes.forEach((scene) => { if (scene.camera) add(scene.camera); });
        return cameras;
    }
    #exportPaths(type, json) {
        return convertPaths(type, json, (path) => relativePath(path, this.#baseUrl));
    }
    // Add the callbacks (as handler names) and make the image paths relative
    #exportObject(type, obj, json) {
        const names = new Map(Object.entries(this.#handlers).map(([name, fn]) => [fn, name]));
        (CALLBACKS[type] || []).forEach((key) => {
            const callback = obj[key];
            if (typeof callback !== 'function') return;
            if (names.has(callback)) {
                json[key] = names.get(callback);
            } else {
                console.warn(`[JSGE] Project.toJSON: ${type}${obj.name ? ` "${obj.name}"` : ''}.${key} is not in the handlers, not exported`);
            }
        });
        return this.#exportPaths(type, json);
    }

    async #load(json, canvas, loading = {}) {
        if (json === null || typeof json !== 'object' || json.format !== Project.FORMAT)
            throw new Error(`Project.load: not a JSGE project (format must be "${Project.FORMAT}")`);
        if (!Number.isInteger(json.version) || json.version < 1 || json.version > Project.VERSION)
            throw new Error(`Project.load: unsupported version ${json.version} (this engine reads up to version ${Project.VERSION})`);
        const list = (key) => {
            if (json[key] === undefined) return [];
            if (!Array.isArray(json[key])) throw new Error(`Project.load: ${key} must be an array`);
            return json[key];
        };
        const spritesJSON = list('sprites'), soundsJSON = list('sounds'), fontsJSON = list('fonts'), camerasJSON = list('cameras'), scenesJSON = list('scenes');

        // Progress of the loading (see the onProgress option of Project.load), counted in files
        const { image = null, onProgress } = loading;
        const total = spritesJSON.filter((spriteJSON) => spriteJSON?.src !== undefined).length + soundsJSON.length + fontsJSON.length;
        let loadedFiles = 0, failed = false;
        const progress = (file) => {
            if (!onProgress || failed) return;
            try {
                onProgress({ loaded: loadedFiles, total, ratio: total === 0 ? 1 : loadedFiles / total, file, image });
            } catch (error) {
                console.error('[JSGE] Project.load: error in onProgress', error); // The loading screen never stops the game
            }
        };
        const counted = (promise, file) => promise.then((result) => {
            loadedFiles++;
            progress(file);
            return result;
        }, (error) => {
            failed = true;
            throw error;
        });
        progress(null);

        // Sprites, sounds and fonts: every file is loaded in parallel
        const sounds = Promise.all(soundsJSON.map((soundJSON, i) => {
            const where = `sounds[${i}]${soundJSON?.name ? ` ("${soundJSON.name}")` : ''}`;
            try {
                if (soundJSON === null || typeof soundJSON !== 'object') throw new Error('must be an object {name, src, volume}');
                return counted(Sound.load({ ...soundJSON, src: resolvePath(soundJSON.src, this.#baseUrl) }), soundJSON.src)
                    .catch((error) => { throw new Error(`Project.load: ${where}: ${error.message}`); });
            } catch (error) {
                failed = true;
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        }));
        sounds.catch(() => {}); // Rejected while the sprites load: reported by the await below
        const fonts = Promise.all(fontsJSON.map((fontJSON, i) => {
            const where = `fonts[${i}]${fontJSON?.family ? ` ("${fontJSON.family}")` : ''}`;
            try {
                if (fontJSON === null || typeof fontJSON !== 'object') throw new Error('must be an object {family, src, weight, style}');
                return counted(Font.load({ ...fontJSON, src: resolvePath(fontJSON.src, this.#baseUrl) }), fontJSON.src)
                    .catch((error) => { throw new Error(`Project.load: ${where}: ${error.message}`); });
            } catch (error) {
                failed = true;
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        }));
        fonts.catch(() => {});
        this.#sprites = await Promise.all(spritesJSON.map((spriteJSON, i) => {
            const where = `sprites[${i}]${spriteJSON?.name ? ` ("${spriteJSON.name}")` : ''}`;
            try {
                if (spriteJSON?.src !== undefined)
                    return counted(Sprite.load({ ...spriteJSON, src: resolvePath(spriteJSON.src, this.#baseUrl) }), spriteJSON.src)
                        .catch((error) => { throw new Error(`Project.load: ${where}: ${error.message}`); });
                return Sprite.create(spriteJSON);
            } catch (error) {
                failed = true;
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        }));
        checkUniqueNames(this.#sprites.filter((sprite) => sprite.name !== null), 'sprites');
        this.#sounds = await sounds;
        checkUniqueNames(this.#sounds.filter((sound) => sound.name !== null), 'sounds');
        this.#fonts = await fonts;
        checkUniqueFonts(this.#fonts, 'Project.load');
        if (json.inputs !== undefined) {
            this.#inputs = Input._checkBindings(json.inputs, 'Project.load: inputs');
            Object.entries(this.#inputs).forEach(([action, codes]) => Input.bind(action, codes));
        }
        if (json.touchLayouts !== undefined) {
            this.#touchLayouts = Project.#checkTouchLayouts(json.touchLayouts, 'Project.load: touchLayouts');
            Object.entries(this.#touchLayouts).forEach(([name, config]) => Camera.touchLayout(name, config));
        }
        if (json.display !== undefined && json.display !== null) this.#display = { ...Display._checkOptions(json.display, 'Project.load: display') };

        // Cameras: a parent must be created before its children
        const pending = camerasJSON.map((camJSON, i) => ({ camJSON, i }));
        const created = new Map(); // index in the file -> camera
        while (pending.length) {
            const ready = pending.findIndex(({ camJSON }) =>
                camJSON?.parent === undefined || camJSON.parent === null ||
                [...created.values()].some((cam) => cam.name === camJSON.parent));
            if (ready === -1) {
                const names = pending.map(({ camJSON }) => `"${camJSON?.parent}"`).join(', ');
                throw new Error(`Project.load: parent camera not found (${names})`);
            }
            const [{ camJSON, i }] = pending.splice(ready, 1);
            created.set(i, this.#loadCamera(camJSON, i, canvas, [...created.values()]));
        }
        this.#cameras = camerasJSON.map((_, i) => created.get(i));
        checkUniqueNames(this.#cameras.filter((cam) => cam.name !== null), 'cameras');

        // Templates of objects, used by the scenes objects
        try {
            this.templates = list('templates');
        } catch (error) {
            throw new Error(`Project.load: ${error.message}`);
        }

        // Scenes (their JSON is kept to reset them, see goTo)
        this.#scenes = scenesJSON.map((sceneJSON, i) => this.#loadScene(sceneJSON, i));
        this.#scenes.forEach((scene, i) => this.#scenesJSON.set(scene, { json: structuredClone(scenesJSON[i]), index: i }));
        checkUniqueNames(this.#scenes.filter((scene) => scene.name !== null), 'scenes');
        // Followed entities: by name, in the scenes (cameras are loaded before the scenes)
        camerasJSON.forEach((camJSON, i) => {
            const follow = camJSON?.follow;
            if (follow === undefined || follow === null) return;
            const where = `cameras[${i}]${camJSON.name ? ` ("${camJSON.name}")` : ''}`;
            if (typeof follow !== 'object' || typeof follow.entity !== 'string')
                throw new Error(`Project.load: ${where}: follow.entity must be the name of an entity`);
            const entity = this.#findEntity(follow.entity);
            if (!entity) throw new Error(`Project.load: ${where}: followed entity "${follow.entity}" not found in the scenes`);
            const { entity: _, ...options } = follow;
            try {
                this.#cameras[i].follow(entity, options);
            } catch (error) {
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        });
        if (json.startScene !== undefined && json.startScene !== null) {
            const start = typeof json.startScene === 'string' ? this.scene(json.startScene) : null;
            if (!start) throw new Error(`Project.load: startScene "${json.startScene}" not found in the scenes`);
            this.#startScene = start;
        }
    }
    #loadCamera(camJSON, index, canvas, created) {
        const where = `cameras[${index}]${camJSON?.name ? ` ("${camJSON.name}")` : ''}`;
        try {
            const options = this.#importObject('Camera', camJSON, where);
            delete options.follow; // Set once the scenes are loaded
            if (options.parent !== undefined && options.parent !== null) {
                options.parent = created.find((cam) => cam.name === options.parent);
            } else {
                delete options.parent;
                options.canvas = canvas instanceof HTMLCanvasElement ? canvas : canvas?.[options.name];
                if (!(options.canvas instanceof HTMLCanvasElement))
                    throw new Error('no canvas, give one with the canvas option of Project.load');
            }
            if (options.backgroundImage !== undefined) options.backgroundImage = resolvePath(options.backgroundImage, this.#baseUrl);
            return Camera.create(options);
        } catch (error) {
            throw new Error(`Project.load: ${where}: ${error.message}`);
        }
    }
    #loadScene(sceneJSON, index) {
        if (sceneJSON === null || typeof sceneJSON !== 'object')
            throw new Error(`Project.load: scenes[${index}] must be an object`);
        const where = `scenes[${index}]${sceneJSON.name ? ` ("${sceneJSON.name}")` : ''}`;
        let camera = null;
        if (sceneJSON.camera !== undefined && sceneJSON.camera !== null) {
            camera = typeof sceneJSON.camera === 'string' ? this.camera(sceneJSON.camera) : null;
            if (!camera) throw new Error(`Project.load: ${where}: camera "${sceneJSON.camera}" not found`);
        }
        let scene;
        try {
            const handlers = this.#importObject('Scene', { onEnter: sceneJSON.onEnter, onLeave: sceneJSON.onLeave, onUpdate: sceneJSON.onUpdate,
                onLeaveBounds: sceneJSON.onLeaveBounds, onFocus: sceneJSON.onFocus, onCancel: sceneJSON.onCancel }, where);
            scene = Scene.create({ name: sceneJSON.name ?? null, camera, script: sceneJSON.script ?? null, bounds: sceneJSON.bounds ?? null,
                pauseMode: sceneJSON.pauseMode ?? 'pause', navigation: sceneJSON.navigation ?? false,
                firstFocus: sceneJSON.firstFocus ?? null, touchControls: sceneJSON.touchControls, ...handlers });
        } catch (error) {
            throw new Error(`Project.load: ${where}: ${error.message}`);
        }
        const objects = sceneJSON.objects ?? [];
        if (!Array.isArray(objects))
            throw new Error(`Project.load: scenes[${index}].objects must be an array`);
        const links = [];
        objects.forEach((objJSON, i) => {
            const where = `scenes[${index}].objects[${i}]${objJSON?.name ? ` ("${objJSON.name}")` : ''}`;
            try {
                const { obj, zOrder, anchor, path } = this.#createObject(this.#withTemplate(objJSON), where);
                scene.add(obj, zOrder);
                if (anchor || path) links.push({ obj, anchor, path, where });
            } catch (error) {
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        });
        links.forEach(({ obj, anchor, path, where }) => {
            try {
                this.#setAnchor(obj, anchor, scene);
                this.#setPath(obj, path, scene);
            } catch (error) {
                throw new Error(`Project.load: ${where}: ${error.message}`);
            }
        });
        return scene;
    }
    // A new scene built from the JSON of a loaded scene, in its place (goTo with reset). The objects of the old one
    // are removed from it (an element out of every scene is not used by the collisions any more, a gadget no longer
    // receives the mouse events).
    // First entity of the scenes with this name
    #findEntity(name) {
        for (const scene of this.#scenes) {
            const found = scene._items.find(({ el }) => el instanceof Entity && el.name === name);
            if (found) return found.el;
        }
        return null;
    }
    #resetScene(scene) {
        const { json, index } = this.#scenesJSON.get(scene);
        const fresh = this.#loadScene(structuredClone(json), index);
        const old = new Set(scene._items.map(({ el }) => el));
        scene._items.forEach(({ el }) => {
            scene.remove(el);
            if (el instanceof Gadget) el.destroy();
        });
        this.#scenes[this.#scenes.indexOf(scene)] = fresh;
        // The cameras following an entity of the old scene follow its new copy (same name)
        this.#cameras.forEach((cam) => {
            const following = cam.following;
            if (!following || !old.has(following.entity)) return;
            const copy = following.entity.name !== null ? fresh._items.find(({ el }) => el instanceof Entity && el.name === following.entity.name)?.el : null;
            const { entity, ...options } = following;
            if (copy) cam.follow(copy, options); else cam.follow(null);
        });
        if (this.#startScene === scene) this.#startScene = fresh;
        this.#scenesJSON.delete(scene);
        this.#scenesJSON.set(fresh, { json, index });
        return fresh;
    }
    // JSON of an object of a scene with its template applied: the template first (without its name, and without the text
    // of a gadget), then the keys of the object; assigns merged key by key. {template, ...} when it has one
    #withTemplate(objJSON) {
        if (objJSON === null || typeof objJSON !== 'object' || Array.isArray(objJSON)) throw new Error('must be an object');
        if (objJSON.template === undefined || objJSON.template === null) return objJSON;
        const { template: name, assigns, ...own } = objJSON;
        const template = this.#templateJSON(name);
        if (own.type !== undefined && own.type !== template.type)
            throw new Error(`type "${own.type}" is not the type of the template "${name}" (${template.type})`);
        const merged = { ...template, ...own, template: name };
        if (template.assigns !== undefined || assigns !== undefined) {
            if (assigns !== undefined && (assigns === null || typeof assigns !== 'object' || Array.isArray(assigns)))
                throw new Error('assigns must be an object');
            merged.assigns = { ...(template.assigns ?? {}), ...(assigns ?? {}) };
        }
        return merged;
    }
    // Copy of a template, ready to be applied: without its name, and without the text of a gadget
    #templateJSON(name) {
        const found = this.#templates.find((template) => template.name === name);
        if (!found) throw new Error(`template "${name}" not found`);
        const { name: _, ...template } = structuredClone(found);
        if (GADGET_TYPES.includes(template.type)) delete template.value;
        return template;
    }
    // Object of a scene from its JSON (template already applied): {obj, zOrder}. extra: options replacing the ones of the
    // JSON (fromTemplate), assigns: objects replacing its assigns
    #createObject(json, where, extra = {}, extraAssigns = []) {
        const { type, zOrder = 0, assigns, template = null, ...rest } = json;
        const cls = SCENE_TYPES[type];
        if (!cls) throw new Error(`unknown type "${type}" (${Object.keys(SCENE_TYPES).join(', ')})`);
        const options = this.#importObject(type, rest, where);
        if ('sprite' in options) {
            const sprite = this.sprite(options.sprite);
            if (!sprite) throw new Error(`sprite "${options.sprite}" not found`);
            options.sprite = sprite;
        }
        if (type === 'TileMap') this.#importTileMap(options);
        convertPaths(type, options, (path) => resolvePath(path, this.#baseUrl));
        if (assigns !== undefined && (assigns === null || typeof assigns !== 'object' || Array.isArray(assigns)))
            throw new Error('assigns must be an object');
        const allAssigns = [...(assigns ? [assigns] : []), ...extraAssigns];
        // The parent of an anchor is given by its name: set once the objects of the scene exist (see #setAnchor)
        let anchor = null;
        if (options.anchor !== undefined && options.anchor !== null) {
            if (!['Entity', 'ParticleEmitter', 'Light'].includes(type)) throw new Error(`anchor: a ${type} cannot be anchored`);
            anchor = options.anchor;
            if (typeof anchor !== 'object' || Array.isArray(anchor) || typeof anchor.to !== 'string')
                throw new Error('anchor must be {to: name of an entity, offset, flip, rotate, destroyWithParent}');
        }
        delete options.anchor;
        // The path followed is given by its name too (see #setPath); the one given to fromTemplate replaces it
        let path = null;
        if (type === 'Entity' && options.path !== undefined && options.path !== null && extra.path === undefined) {
            path = options.path;
            if (typeof path !== 'object' || Array.isArray(path) || typeof path.to !== 'string')
                throw new Error('path must be {to: name of a path, speed, mode, wait, relative, faces}');
        }
        if (type === 'Entity') delete options.path;
        const obj = allAssigns.length ? cls.create({ ...options, ...extra }, allAssigns, { overwrite: true }) : cls.create({ ...options, ...extra });
        if (template !== null) setTemplate(obj, template);
        return { obj, zOrder, anchor, path };
    }
    // Anchor an object to the entity named in its JSON: in its scene first, else in the other scenes
    #setAnchor(obj, anchor, scene) {
        if (!anchor || obj.anchor) return; // An anchor given to fromTemplate replaces the one of the template
        const parent = scene?._items.find(({ el }) => el instanceof Entity && el.name === anchor.to)?.el ?? this.#findEntity(anchor.to);
        if (!parent) throw new Error(`anchor: entity "${anchor.to}" not found`);
        obj.anchor = { ...anchor, to: parent };
    }
    // Make an entity follow the path named in its JSON: in its scene first, else in the other scenes
    #setPath(obj, path, scene) {
        if (!path) return;
        for (const from of [scene, ...this.#scenes]) {
            const to = from?._items.find(({ el }) => el instanceof Path && el.name === path.to)?.el;
            if (!to) continue;
            obj.path = { ...path, to };
            return;
        }
        throw new Error(`path: path "${path.to}" not found`);
    }
    /**
     * Create an object from a template of the project (see templates), added to no scene: scene.add(obj).
     * Its template stays in obj.template (the object is written as the template and its differences by toJSON).
     * @param {string} name - Name of the template
     * @param {object} options - Options of the create() of its type replacing the ones of the template, e.g. {position: {x, y}}
     * @param {Array} assigns - Objects whose properties replace the state (assigns) of the template, e.g. [{life: 10}]
     * @returns {Entity|GameElement|Button|TextArea|ParticleEmitter|TileMap|Light|Path}
     */
    fromTemplate(name, options, assigns) {
        options = checkOptions(options, 'Project.fromTemplate');
        if (assigns !== undefined && assigns !== null && !Array.isArray(assigns))
            throw new Error('Project.fromTemplate: assigns must be an Array of objects');
        try {
            const { obj, anchor, path } = this.#createObject({ ...this.#templateJSON(name), template: name }, `template "${name}"`, options, assigns ?? []);
            this.#setAnchor(obj, anchor, null);
            this.#setPath(obj, path, null);
            return obj;
        } catch (error) {
            throw new Error(`Project.fromTemplate: ${error.message}`);
        }
    }
    // An object made from a template, written as the template and what differs from it. Keys the template sets that the
    // object left out (engine default value) are written with that default value.
    #templateDiff(obj, el, blanks) {
        let template;
        try { template = this.#templateJSON(el.template); } catch { return obj; } // Template removed: written in full
        const out = { template: el.template };
        for (const [key, value] of Object.entries(obj)) {
            if (key === 'type') continue;
            if (key === 'zOrder') { if (value !== (template.zOrder ?? 0)) out.zOrder = value; continue; }
            if (key === 'assigns') {
                const own = Object.entries(value ?? {}).filter(([k, v]) => !deepEqual(v, template.assigns?.[k]));
                if (own.length) out.assigns = Object.fromEntries(own);
                continue;
            }
            if (!deepEqual(value, template[key])) out[key] = value;
        }
        if (blanks) {
            const blank = blanks.get(template.type, obj.type === 'TileMap' ? el.tileset : el.sprite);
            for (const key of Object.keys(template)) {
                if (['type', 'zOrder', 'assigns'].includes(key) || key in obj) continue;
                if (blank[key] !== undefined) out[key] = blank[key];
            }
        }
        return out;
    }
    // Copy of the options with the callbacks names replaced by the handlers
    // Tilesets of a tile map read in a JSON file: sprite names -> sprites
    #importTileMap(options) {
        const tileset = (name, what) => {
            const sprite = typeof name === 'string' ? this.sprite(name) : null;
            if (!sprite) throw new Error(`${what} "${name}" not found`);
            return sprite;
        };
        options.tileset = tileset(options.tileset, 'tileset');
        if (Array.isArray(options.layers)) {
            options.layers = options.layers.map((layer, i) => {
                if (layer === null || typeof layer !== 'object' || layer.tileset === undefined || layer.tileset === null) return layer;
                return { ...layer, tileset: tileset(layer.tileset, `layers[${i}].tileset`) };
            });
        }
    }
    #importObject(type, json, where) {
        if (json === null || typeof json !== 'object' || Array.isArray(json))
            throw new Error('must be an object');
        const options = { ...json };
        (CALLBACKS[type] || []).forEach((key) => {
            if (options[key] === undefined || options[key] === null) return;
            const name = options[key];
            if (typeof name !== 'string') throw new Error(`${key} must be a handler name`);
            if (typeof this.#handlers[name] === 'function') {
                options[key] = this.#handlers[name];
            } else {
                console.warn(`[JSGE] Project.load: ${where}: handler "${name}" (${key}) not found in the handlers, ignored`);
                delete options[key];
            }
        });
        return options;
    }

    // Setters
    set sprites(sprites) {
        if (!Array.isArray(sprites) || !sprites.every((sprite) => sprite instanceof Sprite))
            throw new Error('Invalid sprites, must be an array of Sprite');
        this.#sprites = [...sprites];
    }
    set sounds(sounds) {
        if (!Array.isArray(sounds) || !sounds.every((sound) => sound instanceof Sound))
            throw new Error('Invalid sounds, must be an array of Sound');
        this.#sounds = [...sounds];
    }
    set fonts(fonts) {
        if (!Array.isArray(fonts) || !fonts.every((font) => font instanceof Font))
            throw new Error('Invalid fonts, must be an array of Font');
        this.#fonts = [...fonts];
    }
    set inputs(inputs) {
        this.#inputs = Input._checkBindings(inputs, 'Invalid inputs');
    }
    /** Layouts of touch controls of the project {name: config} (see Camera.touchLayout); Project.load registers them */
    set touchLayouts(layouts) {
        this.#touchLayouts = Project.#checkTouchLayouts(layouts, 'Invalid touchLayouts');
    }
    get touchLayouts() { return structuredClone(this.#touchLayouts); }
    set display(display) {
        this.#display = display === null ? null : { ...Display._checkOptions(display, 'Invalid display') };
    }
    set cameras(cameras) {
        if (!Array.isArray(cameras) || !cameras.every((cam) => cam instanceof Camera))
            throw new Error('Invalid cameras, must be an array of Camera');
        this.#cameras = [...cameras];
    }
    set scenes(scenes) {
        if (!Array.isArray(scenes) || !scenes.every((scene) => scene instanceof Scene))
            throw new Error('Invalid scenes, must be an array of Scene');
        this.#scenes = [...scenes];
    }
    set startScene(scene) {
        if (scene !== null && !(scene instanceof Scene))
            throw new Error('Invalid startScene, must be a Scene or null');
        this.#startScene = scene;
    }
    set handlers(handlers) {
        if (handlers === null || typeof handlers !== 'object' || Array.isArray(handlers))
            throw new Error('Invalid handlers, must be an object {name: function}');
        for (const [name, fn] of Object.entries(handlers)) {
            if (typeof fn !== 'function') throw new Error(`Invalid handler "${name}", must be a function`);
        }
        this.#handlers = { ...handlers };
    }
    set defaults(defaults) {
        if (typeof defaults !== 'boolean') throw new Error('Invalid defaults, must be a boolean');
        this.#defaults = defaults;
    }
    set baseUrl(url) {
        if (typeof url !== 'string') throw new Error('Invalid baseUrl, must be a string');
        this.#baseUrl = new URL(url, document.baseURI).href;
    }

    // Getters
    get sprites() { return [...this.#sprites]; }
    get sounds() { return [...this.#sounds]; }
    /** Fonts of the project (a copy), see Font.load */
    get fonts() { return [...this.#fonts]; }
    /** Actions of the project and their keys (a copy): {action: [codes]}, bound by Project.load */
    get inputs() { return Object.fromEntries(Object.entries(this.#inputs).map(([action, codes]) => [action, [...codes]])); }
    /** Display settings of the game {mode, background, smoothing} (a copy), null: none. Not applied by the project: give them to Display.fit(canvas, project.display) */
    get display() { return this.#display ? { ...this.#display } : null; }
    get cameras() { return [...this.#cameras]; }
    get scenes() { return [...this.#scenes]; }
    /** Scene the game starts with (default: the first scene, null if there is none) */
    get startScene() { return this.#startScene ?? this.#scenes[0] ?? null; }
    /** Current scene of the game, set by goTo() (null until the first goTo) */
    get currentScene() { return this.#currentScene; }
    /** Scenes opened over the current one by openScene(), from the bottom to the top (a copy) */
    get openScenes() { return this.#openScenes.map(({ scene }) => scene); }
    get handlers() { return { ...this.#handlers }; }
    /**
     * Templates of objects (a copy): [{name, type, ...options of the create() of the type, assigns}], as in a project
     * file: sprites and handlers given by their names. An object of a scene written {template: "slime", ...} starts from
     * the template, its own keys replacing the ones of the template (assigns merged key by key, the text of a Button or
     * TextArea is never taken from the template). The link is used when the project is loaded and exported: the objects
     * then live on their own. See fromTemplate.
     */
    get templates() { return structuredClone(this.#templates); }
    set templates(templates) {
        if (!Array.isArray(templates)) throw new Error('Invalid templates, must be an array');
        const names = new Set();
        const list = templates.map((template, i) => {
            const where = `templates[${i}]`;
            if (template === null || typeof template !== 'object' || Array.isArray(template)) throw new Error(`${where} must be an object`);
            if (typeof template.name !== 'string' || template.name.trim() === '') throw new Error(`${where} needs a name`);
            if (names.has(template.name)) throw new Error(`${where}: another template is named "${template.name}"`);
            names.add(template.name);
            if (!SCENE_TYPES[template.type]) throw new Error(`${where} ("${template.name}"): unknown type "${template.type}" (${Object.keys(SCENE_TYPES).join(', ')})`);
            if ('template' in template) throw new Error(`${where} ("${template.name}"): a template cannot use another template`);
            try {
                return structuredClone(template);
            } catch {
                throw new Error(`${where} ("${template.name}"): must be JSON (sprites and handlers given by their names)`);
            }
        });
        this.#templates = list;
    }
    /** Copy of the template of this name, or null */
    template(name) {
        const found = this.#templates.find((template) => template.name === name);
        return found ? structuredClone(found) : null;
    }
    get baseUrl() { return this.#baseUrl; }
    get defaults() { return this.#defaults; }
}

export { Project };
