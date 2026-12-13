/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Shared helpers for the X.create(options) API

const warned = new Set();

/**
 * Log a deprecation warning, only once per message
 */
function deprecate(message) {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(`[JSGE] Deprecated: ${message}`);
}

/**
 * Check an opacity: a number other than NaN (else throws). Out of range values are clamped to 0..1
 * with a warning, shown only once per class and limit (a fade computed each frame may overshoot)
 * @param {number} opacity - The value given to the setter
 * @param {string} className - Used in the error / warning messages
 * @returns {number} The opacity, from 0 to 1
 */
function checkOpacity(opacity, className) {
    if (typeof opacity !== 'number' || Number.isNaN(opacity)) throw new Error(`Invalid ${className} opacity, must be a number from 0 to 1`);
    if (opacity >= 0 && opacity <= 1) return opacity;
    const clamped = opacity < 0 ? 0 : 1;
    const message = `[JSGE] ${className}.opacity: ${opacity < 0 ? 'value below 0 replaced by 0' : 'value above 1 replaced by 1'}`;
    if (!warned.has(message)) {
        warned.add(message);
        console.warn(message);
    }
    return clamped;
}

/**
 * Apply the options of a create() call through the public setters of the target.
 * The keys are applied in the order of the `keys` list (some setters depend on others).
 * @param {object} target - The object being created
 * @param {object} options - The options given to create()
 * @param {string[]} keys - The options handled by the setters, in application order
 * @param {string} className - Used in the error / warning messages
 * @param {string[]} consumed - Options already handled by the constructor (not applied, not reported as unknown)
 */
function applyOptions(target, options, keys, className, consumed = []) {
    if (options === undefined || options === null) return target;
    if (typeof options !== 'object' || Array.isArray(options))
        throw new Error(`${className}.create: options must be an object`);
    for (const key of Object.keys(options)) {
        if (!keys.includes(key) && !consumed.includes(key))
            console.warn(`[JSGE] ${className}.create: unknown option "${key}" ignored`);
    }
    for (const key of keys) {
        if (options[key] !== undefined) target[key] = options[key];
    }
    return target;
}

/**
 * Check that options is a plain object (or undefined) and return it
 */
function checkOptions(options, className) {
    if (options === undefined || options === null) return {};
    if (typeof options !== 'object' || Array.isArray(options))
        throw new Error(`${className}.create: options must be an object`);
    return options;
}

/**
 * Keep an old property name working: it forwards to the new one and logs a deprecation warning
 * @param {Function} cls - The class
 * @param {string} oldName - The deprecated property name
 * @param {string} newName - The new property name
 * @param {object} convert - Optional {get, set} value converters (old unit <-> new unit)
 */
function deprecatedAlias(cls, oldName, newName, convert = {}) {
    const message = `${cls.name}.${oldName}, use ${newName}`;
    Object.defineProperty(cls.prototype, oldName, {
        get() {
            deprecate(message);
            return convert.get ? convert.get(this[newName]) : this[newName];
        },
        set(value) {
            deprecate(message);
            this[newName] = convert.set ? convert.set(value) : value;
        },
        configurable: true,
    });
}

/**
 * Validate an object name (string or null)
 */
function checkName(name) {
    if (name !== null && typeof name !== 'string')
        throw new Error('Invalid name, must be a string or null');
    return name;
}

/**
 * Check that a value can be written to JSON as is (string, finite number, boolean, null,
 * array or plain object of such values)
 */
function isJSONValue(value) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(isJSONValue);
    if (typeof value === 'object') {
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) return false; // Class instance (Sprite, Entity, Image...)
        return Object.values(value).every(isJSONValue);
    }
    return false; // function, undefined, symbol, bigint
}

/**
 * Export the properties added with assign() (own enumerable properties of the object).
 * Values that cannot be written to JSON (functions, references to other objects...) are skipped with a warning.
 * @returns {object|undefined} undefined when there is nothing to export
 */
function exportAssigns(target, className) {
    const assigns = {};
    for (const key of Object.keys(target)) {
        const value = target[key];
        if (isJSONValue(value)) {
            assigns[key] = structuredClone(value);
        } else {
            console.warn(`[JSGE] ${className}.toJSON: assigned property "${key}" cannot be exported to JSON, ignored`);
        }
    }
    return Object.keys(assigns).length ? assigns : undefined;
}

// Template and script of the objects of a scene (Entity, GameElement, Button, TextArea, ParticleEmitter, TileMap)
const objectMeta = new WeakMap(); // object -> {template, script}
const metaOf = (obj) => {
    if (!objectMeta.has(obj)) objectMeta.set(obj, { template: null, script: null });
    return objectMeta.get(obj);
};

/**
 * Give a class of scene objects:
 * - script: path of the script holding its handlers (e.g. "scripts/slime.js", or null), kept for the visual editor and
 *   exported (the engine does not load it, like the scene script)
 * - template: read only, name of the project template it was made from (see Project templates / fromTemplate), or null
 */
function defineObjectMeta(cls) {
    Object.defineProperty(cls.prototype, 'script', {
        get() { return objectMeta.get(this)?.script ?? null; },
        set(path) {
            if (path !== null && path !== undefined && (typeof path !== 'string' || path.trim() === ''))
                throw new Error(`Invalid ${cls.name} script, must be a path or null`);
            metaOf(this).script = path ?? null;
        },
        configurable: true,
    });
    Object.defineProperty(cls.prototype, 'template', {
        get() { return objectMeta.get(this)?.template ?? null; },
        configurable: true,
    });
}
/** Set the template an object was made from (internal use: Project) */
function setTemplate(obj, name) {
    metaOf(obj).template = name ?? null;
}
/** Copy the template an object was made from to its clone (the script is an option of the clone) */
function copyMeta(source, clone) {
    const template = objectMeta.get(source)?.template;
    if (template) metaOf(clone).template = template;
    return clone;
}

/**
 * Check a group name (see Entity / GameElement group): a non empty string, or null
 */
function checkGroup(group, className) {
    if (group === undefined || group === null) return null;
    if (typeof group !== 'string' || group.trim() === '') throw new Error(`Invalid ${className} group, must be a non empty string or null`);
    return group;
}

/**
 * Sides an obstacle can block from (see oneWay of Entity, GameElement and Sprite tiles)
 */
const ONE_WAY_SIDES = ['top', 'bottom', 'left', 'right'];
/**
 * Check a oneWay side: "top", "bottom", "left", "right", or null (blocks from every side)
 */
function checkOneWay(oneWay, what) {
    if (oneWay === undefined || oneWay === null) return null;
    if (!ONE_WAY_SIDES.includes(oneWay)) throw new Error(`Invalid ${what}, must be "top", "bottom", "left", "right" or null`);
    return oneWay;
}

/**
 * Check a coordinate space: "world" (moves with the scrolling of the camera) or "screen" (stays in place on the
 * camera, its position is in pixels of the camera: HUD, interface)
 */
function checkSpace(space) {
    if (space !== 'world' && space !== 'screen') throw new Error('Invalid space, must be "world" or "screen"');
    return space;
}

/**
 * Check a parallax factor: a number >= 0 (same factor on both axes) or {x, y}. 1: moves with the world, 0: does not
 * move with the scrolling (sky), between 0 and 1: far decor, > 1: foreground. Returns {x, y}.
 */
function checkParallax(parallax) {
    const valid = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (valid(parallax)) return {x: parallax, y: parallax};
    if (parallax !== null && typeof parallax === 'object' && valid(parallax.x) && valid(parallax.y)) return {x: parallax.x, y: parallax.y};
    throw new Error('Invalid parallax, must be a number >= 0 or {x, y} of numbers >= 0');
}
/**
 * Parallax {x, y} for an export: a number when both factors are the same
 */
function parallaxJSON(parallax) {
    return parallax.x === parallax.y ? parallax.x : {x: parallax.x, y: parallax.y};
}
/**
 * The object is drawn apart from the world (internal use): in screen space, with a parallax other than 1 or repeated.
 * It blocks nothing, collides with nothing and has no gravity.
 */
function isDecorLayer(el) {
    if (el?.space === 'screen' || el?.repeat) return true;
    const parallax = el?.parallax;
    return !!parallax && (parallax.x !== 1 || parallax.y !== 1);
}

/**
 * Copy of a value for a clone: plain objects and arrays are copied (deeply), anything else is kept as it is
 * (functions, entities, sprites, other class instances: a reference to the player stays the same player)
 * @param {*} value
 * @param {Map} seen - Copies already made (an object referenced twice stays one object, cycles are kept)
 */
function copyState(value, seen = new Map()) {
    if (value === null || typeof value !== 'object') return value;
    const proto = Object.getPrototypeOf(value);
    const array = Array.isArray(value);
    if (!array && proto !== Object.prototype && proto !== null) return value;
    if (seen.has(value)) return seen.get(value);
    const copy = array ? [] : Object.create(proto);
    seen.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = copyState(value[key], seen);
    return copy;
}

/**
 * Copy the own properties (the state added with assign()) of an object onto its clone, then the assigns given
 */
function cloneState(source, clone, assigns) {
    if (assigns !== undefined && assigns !== null && !Array.isArray(assigns))
        throw new Error('Invalid assigns, must be an Array of objects');
    const seen = new Map();
    for (const key of Object.keys(source)) clone[key] = copyState(source[key], seen);
    if (assigns) clone.assign(assigns, { overwrite: true });
    return copyMeta(source, clone);
}

/**
 * Remove the undefined values of an exported object (keeps the JSON output clean)
 */
function compact(object) {
    for (const key of Object.keys(object)) {
        if (object[key] === undefined) delete object[key];
    }
    return object;
}

export { deprecate, checkOpacity, applyOptions, checkOptions, deprecatedAlias, checkName, isJSONValue, exportAssigns, compact, copyState, cloneState, checkGroup,
    defineObjectMeta, setTemplate, copyMeta, checkOneWay, checkSpace, checkParallax, parallaxJSON, isDecorLayer };
