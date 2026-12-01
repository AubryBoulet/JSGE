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

export { deprecate, applyOptions, checkOptions, deprecatedAlias, checkName };
