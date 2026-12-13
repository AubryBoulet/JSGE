/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Saved data of the game: options, records, progress in slots. Everything is read once by Save.load() and kept in
// memory: reading is immediate, writing goes to the storage right after (several changes, one write). The storage is
// localStorage by default, or an adapter given by the game ({get, set, remove}, sync or async: a native storage of a
// mobile app). An error of the storage never stops the game: the data stays in memory and onError is called.
//
// Storage keys: "<name>:global" (data out of the slots), "<name>:slot:<id>" (a slot), "<name>:index" (ids of the
// slots). A record is the JSON text of {version, savedAt, data}.

const OPTIONS = ['name', 'version', 'migrate', 'storage', 'persist'];
const GLOBAL = 'global';

// Storage kept in memory: lost when the page closes (tests, or when no storage works)
function memoryStorage() {
    const values = new Map();
    return {
        get: (key) => values.has(key) ? values.get(key) : null,
        set: (key, text) => { values.set(key, String(text)); },
        remove: (key) => { values.delete(key); },
    };
}
// localStorage, when the page can really write in it (blocked by the browser, private mode of old Safari...)
function localStorageAdapter() {
    try {
        const storage = window.localStorage;
        const probe = '__jsge_save_probe__';
        storage.setItem(probe, '1');
        storage.removeItem(probe);
        return {
            get: (key) => storage.getItem(key),
            set: (key, text) => storage.setItem(key, text),
            remove: (key) => storage.removeItem(key),
        };
    } catch {
        return null;
    }
}

// A copy of a JSON value, checked: plain objects, arrays, strings, finite numbers, booleans, null
function jsonCopy(value, where, seen = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error(`${where}: ${value} cannot be saved (only finite numbers)`);
        return value;
    }
    if (typeof value !== 'object') throw new Error(`${where}: ${value === undefined ? 'undefined' : 'a ' + typeof value} cannot be saved (only JSON values)`);
    if (seen.has(value)) throw new Error(`${where}: a value containing itself cannot be saved`);
    seen.add(value);
    let copy;
    if (Array.isArray(value)) {
        copy = value.map((item, i) => jsonCopy(item, `${where}[${i}]`, seen));
    } else {
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) throw new Error(`${where}: a ${value.constructor?.name ?? 'class'} object cannot be saved (only plain objects)`);
        copy = {};
        for (const [key, item] of Object.entries(value)) copy[key] = jsonCopy(item, `${where}.${key}`, seen);
    }
    seen.delete(value);
    return copy;
}
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

// The data of the global part or of a slot: {key: value}
class SaveRecord {
    constructor(data = {}, savedAt = null) {
        this.data = data;
        this.savedAt = savedAt; // ms since 1970, null: never saved
    }
}

/**
 * A save slot (Save.slot(id)): its own data, e.g. the progress of one game of the player. Created when a value is
 * first written in it.
 */
class Slot {
    #id;
    constructor(id) { this.#id = id; }
    /** Id of the slot: a number or a name */
    get id() { return this.#id; }
    /** The slot is saved (it has data) */
    get exists() { return Save._record(this.#id, false) !== null; }
    /** Date of its last change, null if it does not exist */
    get savedAt() {
        const record = Save._record(this.#id, false);
        return record?.savedAt ? new Date(record.savedAt) : null;
    }
    /** A value of the slot (a copy), or fallback when it has none */
    get(key, fallback = undefined) { return Save._get(this.#id, key, fallback); }
    /** Write a value (JSON only) in the slot, creates the slot */
    set(key, value) { Save._set(this.#id, key, value); return this; }
    /** Remove a value of the slot */
    remove(key) { Save._remove(this.#id, key); return this; }
    /** The slot has this value */
    has(key) { return Save._has(this.#id, key); }
    /** All the data of the slot (a copy): {key: value} */
    get data() { return clone(Save._record(this.#id, false)?.data ?? {}); }
    /** Remove every value of the slot (it still exists, empty) */
    clear() { Save._clear(this.#id); return this; }
    /** Delete the slot */
    delete() { Save._deleteSlot(this.#id); }
    /**
     * Copy the data of this slot into another slot (replaced)
     * @param {number|string} id - The other slot
     * @returns {Slot} The other slot
     */
    copyTo(id) { return Save._copySlot(this.#id, id); }
}

class Save {
    static #loaded = false;
    static #name = null;
    static #version = 1;
    static #migrate = null;
    static #storage = null;
    static #available = false;
    static #global = new SaveRecord();
    static #slots = new Map();        // String(id) -> Record (only the existing slots)
    static #slotObjects = new Map();  // String(id) -> Slot
    static #ids = new Map();          // String(id) -> id as given (number or name)
    static #dirty = new Set();        // Storage keys to write (or remove)
    static #scheduled = false;
    static #writing = Promise.resolve();
    static #onError = null;
    static #listening = false;

    /**
     * Read the saved data of the game. Call it (await) before any other method. It can be called again, e.g. by a
     * script with its own options: the pending writes are done first, then the data is read again.
     * @param {object} options
     * @param {string} options.name - Name of the game: prefix of its storage keys (two games on the same site do not mix)
     * @param {number} options.version - Version of the format of your data (default 1), an integer >= 1
     * @param {Function} options.migrate - Called for data saved with an older version: migrate(data, fromVersion, slotId)
     *   returns the data for the current version (slotId: null for the global data). Default: the data is kept as it is
     * @param {object} options.storage - Where the data is kept: {get(key), set(key, text), remove(key)}, each returning
     *   its result or a promise (a native storage of a mobile app). Default null: localStorage (in memory if it does not work)
     * @param {boolean} options.persist - Ask the browser not to clear the data of the site when space is short (default false)
     * @returns {Promise<void>}
     */
    static async load(options) {
        if (options === null || typeof options !== 'object' || Array.isArray(options)) throw new Error('Save.load: invalid options, must be an object {name, ...}');
        const unknown = Object.keys(options).filter((key) => !OPTIONS.includes(key));
        if (unknown.length) throw new Error(`Save.load: unknown option ${unknown.join(', ')}`);
        const { name, version = 1, migrate = null, storage = null, persist = false } = options;
        if (typeof name !== 'string' || name.trim() === '') throw new Error('Save.load: invalid name, must be a non-empty string (the name of the game)');
        if (!Number.isInteger(version) || version < 1) throw new Error('Save.load: invalid version, must be an integer >= 1');
        if (migrate !== null && typeof migrate !== 'function') throw new Error('Save.load: invalid migrate, must be a function or null');
        if (storage !== null && (typeof storage !== 'object' || ['get', 'set', 'remove'].some((fn) => typeof storage[fn] !== 'function')))
            throw new Error('Save.load: invalid storage, must be an object {get(key), set(key, text), remove(key)} or null');
        if (typeof persist !== 'boolean') throw new Error('Save.load: invalid persist, must be a boolean');

        if (Save.#loaded) await Save.flush(); // The data of the previous load is written first
        Save.#loaded = false;
        Save.#name = name;
        Save.#version = version;
        Save.#migrate = migrate;
        Save.#global = new SaveRecord();
        Save.#slots.clear();
        Save.#slotObjects.clear();
        Save.#ids.clear();
        Save.#dirty.clear();
        if (storage) {
            Save.#storage = storage;
            Save.#available = true;
        } else {
            Save.#storage = localStorageAdapter();
            Save.#available = !!Save.#storage;
            if (!Save.#storage) {
                Save.#storage = memoryStorage();
                Save.#error(new Error('Save: localStorage does not work here, the data is only kept until the page closes'));
            }
        }
        if (persist) navigator.storage?.persist?.().catch?.(() => {});

        // The global data, the index of the slots, then each slot
        Save.#global = await Save.#read(Save.#key(GLOBAL), null) ?? new SaveRecord();
        let ids = [];
        try {
            const text = await Save.#storage.get(Save.#key('index'));
            if (text !== null && text !== undefined) {
                const parsed = JSON.parse(text);
                if (Array.isArray(parsed)) ids = parsed.filter((id) => (typeof id === 'string' && id !== '') || Number.isInteger(id));
            }
        } catch (error) {
            Save.#error(new Error(`Save: the list of the slots cannot be read (${error.message})`));
        }
        for (const id of ids) {
            const record = await Save.#read(Save.#key('slot:' + id), id);
            if (!record) continue;
            Save.#slots.set(String(id), record);
            Save.#ids.set(String(id), id);
        }
        if (ids.length !== Save.#slots.size) Save.#dirty.add(Save.#key('index')); // A slot could not be read
        Save.#loaded = true;
        Save.#listen();
        if (Save.#dirty.size) Save.#schedule();
    }
    /**
     * Write the pending changes now (they are written by themselves right after the changes, and when the page is
     * hidden or closed)
     * @returns {Promise<void>} Resolved once written (an error is given to onError, not thrown)
     */
    static flush() {
        Save.#scheduled = false;
        if (!Save.#dirty.size) return Save.#writing;
        const keys = [...Save.#dirty];
        Save.#dirty.clear();
        // Each write waits for the previous one: the storage gets them in order
        Save.#writing = Save.#writing.then(async () => {
            for (const key of keys) {
                try {
                    const record = Save.#recordOfKey(key);
                    if (record === undefined) await Save.#storage.remove(key);
                    else await Save.#storage.set(key, typeof record === 'string' ? record : JSON.stringify({ version: Save.#version, savedAt: record.savedAt, data: record.data }));
                } catch (error) {
                    Save.#dirty.add(key); // Written again with the next change
                    Save.#error(new Error(`Save: "${key}" could not be written (${error.message}), the data is kept in memory`));
                }
            }
        });
        return Save.#writing;
    }

    // ---- Global data (out of the slots): options, records, unlocked levels...
    /** A value (a copy), or fallback when there is none */
    static get(key, fallback = undefined) { return Save._get(null, key, fallback); }
    /** Write a value (JSON only: numbers, texts, booleans, null, arrays, plain objects) */
    static set(key, value) { Save._set(null, key, value); }
    /** Remove a value */
    static remove(key) { Save._remove(null, key); }
    /** There is a value for this key */
    static has(key) { return Save._has(null, key); }
    /** Remove every global value (the slots are kept) */
    static clear() { Save._clear(null); }
    /** All the global data (a copy): {key: value} */
    static get data() { Save.#check('data'); return clone(Save.#global.data); }
    /**
     * Keep a record: the value is written only when it beats the saved one (or when there is none)
     * @param {string} key - e.g. "bestScore"
     * @param {number} value - The new value
     * @param {object} options
     * @param {boolean} options.lower - The lowest value wins (a time), default false: the highest
     * @returns {boolean} true when it is a new record
     */
    static best(key, value, { lower = false } = {}) {
        Save.#check('best');
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Save.best: invalid value, must be a finite number');
        const saved = Save.get(key);
        if (typeof saved === 'number' && (lower ? value >= saved : value <= saved)) return false;
        Save.set(key, value);
        return true;
    }

    // ---- Slots
    /**
     * A save slot: Save.slot(1), Save.slot("auto"). The same object for the same id (1 and "1" are the same slot)
     * @param {number|string} id - An integer or a name
     * @returns {Slot}
     */
    static slot(id) {
        Save.#check('slot');
        Save.#checkId(id);
        const key = String(id);
        if (!Save.#slotObjects.has(key)) Save.#slotObjects.set(key, new Slot(Save.#ids.get(key) ?? id));
        return Save.#slotObjects.get(key);
    }
    /** The existing slots, in the order they were created: [{id, savedAt (Date)}] */
    static get slots() {
        Save.#check('slots');
        return [...Save.#slots].map(([key, record]) => ({ id: Save.#ids.get(key), savedAt: record.savedAt ? new Date(record.savedAt) : null }));
    }

    // ---- State
    /** Save.load() was done */
    static get loaded() { return Save.#loaded; }
    /** Name of the game given to Save.load() (prefix of its storage keys), null before */
    static get gameName() { return Save.#name; }
    /** Version given to Save.load() */
    static get version() { return Save.#version; }
    /** The data is really kept by a storage (false: only in memory, lost when the page closes) */
    static get available() { return Save.#available; }
    /** Called on a problem of the storage (full, not readable...): onError(error). Default null: a warning in the console */
    static get onError() { return Save.#onError; }
    static set onError(callback) {
        if (callback !== null && typeof callback !== 'function') throw new Error('Invalid onError, must be a function or null');
        Save.#onError = callback;
    }
    /** A storage kept in memory, for Save.load({storage}) in tests: lost when the page closes */
    static memoryStorage() { return memoryStorage(); }

    // ---- Internal use (Slot)
    // Record of the global data (slot null) or of a slot; create: a slot that does not exist yet is made
    static _record(slot, create) {
        Save.#check('slot');
        if (slot === null) return Save.#global;
        const key = String(slot);
        let record = Save.#slots.get(key) ?? null;
        if (!record && create) {
            record = new SaveRecord();
            Save.#slots.set(key, record);
            if (!Save.#ids.has(key)) Save.#ids.set(key, slot);
            Save.#dirty.add(Save.#key('index'));
        }
        return record;
    }
    static _get(slot, key, fallback) {
        Save.#check('get');
        Save.#checkKey(key, 'get');
        const data = Save._record(slot, false)?.data;
        return data && Object.hasOwn(data, key) ? clone(data[key]) : fallback;
    }
    static _set(slot, key, value) {
        Save.#check('set');
        Save.#checkKey(key, 'set');
        const copy = jsonCopy(value, `Save.set("${key}")`);
        const record = Save._record(slot, true);
        record.data[key] = copy;
        Save.#changed(slot, record);
    }
    static _remove(slot, key) {
        Save.#check('remove');
        Save.#checkKey(key, 'remove');
        const record = Save._record(slot, false);
        if (!record || !Object.hasOwn(record.data, key)) return;
        delete record.data[key];
        Save.#changed(slot, record);
    }
    static _has(slot, key) {
        Save.#check('has');
        Save.#checkKey(key, 'has');
        const data = Save._record(slot, false)?.data;
        return !!data && Object.hasOwn(data, key);
    }
    static _clear(slot) {
        Save.#check('clear');
        const record = Save._record(slot, false);
        if (!record) return;
        record.data = {};
        Save.#changed(slot, record);
    }
    static _deleteSlot(slot) {
        Save.#check('delete');
        const key = String(slot);
        if (!Save.#slots.delete(key)) return;
        Save.#ids.delete(key);
        Save.#dirty.add(Save.#key('slot:' + key));
        Save.#dirty.add(Save.#key('index'));
        Save.#schedule();
    }
    static _copySlot(from, to) {
        Save.#check('copyTo');
        Save.#checkId(to);
        const target = Save.slot(to);
        if (String(from) === String(to)) return target;
        const source = Save._record(from, false);
        const record = Save._record(target.id, true);
        record.data = clone(source?.data ?? {});
        Save.#changed(target.id, record);
        return target;
    }

    static #check(method) {
        if (!Save.#loaded) throw new Error(`Save.${method}: call await Save.load({name}) first`);
    }
    static #checkKey(key, method) {
        if (typeof key !== 'string' || key === '') throw new Error(`Save.${method}: invalid key, must be a non-empty string`);
    }
    static #checkId(id) {
        if (!(Number.isInteger(id) || (typeof id === 'string' && id !== ''))) throw new Error('Save.slot: invalid id, must be an integer or a non-empty string');
    }
    static #key(part) { return `${Save.#name}:${part}`; }
    // The record written under a storage key: a Record, or undefined (removed)
    static #recordOfKey(key) {
        const part = key.slice(Save.#name.length + 1);
        if (part === GLOBAL) return Save.#global;
        if (part === 'index') return JSON.stringify([...Save.#ids.values()]);
        if (part.startsWith('slot:')) return Save.#slots.get(part.slice(5));
        return undefined;
    }
    static #changed(slot, record) {
        record.savedAt = Date.now();
        Save.#dirty.add(Save.#key(slot === null ? GLOBAL : 'slot:' + slot));
        Save.#schedule();
    }
    // Several changes in the same moment (a frame of the game): one write, just after
    static #schedule() {
        if (Save.#scheduled) return;
        Save.#scheduled = true;
        queueMicrotask(() => { if (Save.#scheduled) Save.flush(); });
    }
    // Read a record of the storage: migrated when older, backed up (not overwritten) when unreadable or newer
    static async #read(key, slot) {
        let text;
        try {
            text = await Save.#storage.get(key);
        } catch (error) {
            Save.#error(new Error(`Save: "${key}" cannot be read (${error.message})`));
            return null;
        }
        if (text === null || text === undefined) return null;
        const backup = async (reason) => {
            Save.#error(new Error(`Save: "${key}" ${reason}: it is kept as "${key}:backup" and the game starts without it`));
            try { await Save.#storage.set(key + ':backup', String(text)); } catch { /* Nothing more to do */ }
            return null;
        };
        let record;
        try {
            record = JSON.parse(text);
        } catch {
            return backup('is not readable');
        }
        if (!record || typeof record !== 'object' || !record.data || typeof record.data !== 'object' || Array.isArray(record.data) || !Number.isInteger(record.version))
            return backup('is not a save of JSGE');
        if (record.version > Save.#version) return backup(`was saved by a newer version of the game (${record.version}, this one is ${Save.#version})`);
        let data = record.data;
        if (record.version < Save.#version) {
            if (Save.#migrate) {
                try {
                    data = Save.#migrate(clone(data), record.version, slot);
                    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('migrate must return the data object');
                    data = jsonCopy(data, 'Save migrate');
                } catch (error) {
                    return backup(`could not be migrated (${error.message})`);
                }
            }
            Save.#dirty.add(key); // Written with the current version
        }
        return new SaveRecord(data, Number.isFinite(record.savedAt) ? record.savedAt : null);
    }
    static #error(error) {
        if (Save.#onError) {
            try { Save.#onError(error); } catch (e) { console.error(e); }
        } else {
            console.warn('[JSGE] ' + error.message);
        }
    }
    // The pending writes are done when the page is hidden or closed: a mobile app is often killed in the background
    static #listen() {
        if (Save.#listening || typeof document === 'undefined') return;
        Save.#listening = true;
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Save.flush(); });
        window.addEventListener('pagehide', () => Save.flush());
    }
}

export { Save, Slot };
