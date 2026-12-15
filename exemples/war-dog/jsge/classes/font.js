/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Fonts: a font file added to the page under a family name, used by the CSS fonts of the texts ("24px Pixel")

import { checkOptions } from "./options.js";

const OPTIONS = ['family', 'src', 'weight', 'style'];
const STYLES = ['normal', 'italic', 'oblique'];
const WEIGHT_NAMES = { normal: '400', bold: '700' };

/**
 * A font loaded from a file (woff2, woff, ttf, otf), added to the page: its family can be used in the font of a
 * TextArea, a Button or a Text once loaded
 */
export class Font {
    #face;
    #family;
    #src;
    #weight;
    #style;

    // Use Font.load()
    constructor(face, { family, src, weight, style }) {
        this.#face = face;
        this.#family = family;
        this.#src = src;
        this.#weight = weight;
        this.#style = style;
    }

    /**
     * Load a font file and add it to the page
     * @param {object} options
     * @param {string} options.family - Name of the font, to write in the CSS fonts ("24px Pixel")
     * @param {string} options.src - Path of the file (woff2, woff, ttf, otf)
     * @param {string|number} options.weight - Weight of this file (default "normal"; "bold", 700...): several files of
     *   the same family can be loaded, one per weight / style
     * @param {string} options.style - Style of this file: "normal" (default), "italic" or "oblique"
     * @returns {Promise<Font>} Resolved once the font is loaded
     */
    static async load(options) {
        options = checkOptions(options, 'Font');
        Object.keys(options).forEach((key) => {
            if (!OPTIONS.includes(key)) console.warn(`[JSGE] Font.load: unknown option "${key}" ignored`);
        });
        const { family, src, weight = 'normal', style = 'normal' } = options;
        if (typeof family !== 'string' || family.trim() === '') throw new Error('Font.load: family must be a non empty string');
        if (typeof src !== 'string' || src === '') throw new Error('Font.load: src must be a non empty string');
        const number = typeof weight === 'string' && /^\d+(\.\d+)?$/.test(weight) ? Number(weight) : weight;
        if (!(weight === 'normal' || weight === 'bold' || (Number.isFinite(number) && number >= 1 && number <= 1000)))
            throw new Error('Font.load: weight must be "normal", "bold" or a number from 1 to 1000');
        if (!STYLES.includes(style)) throw new Error(`Font.load: style must be ${STYLES.map((s) => `"${s}"`).join(', ')}`);
        const face = new FontFace(family, `url(${JSON.stringify(src)})`, { weight: String(weight), style });
        try {
            await face.load();
        } catch {
            throw new Error(`Failed to load font ${src} (missing file, or format not supported by the browser?)`);
        }
        document.fonts.add(face);
        return new Font(face, { family, src, weight, style });
    }

    /**
     * Options of Font.load() describing the font: {family, src, weight, style}. Used by Project.
     * @returns {object}
     */
    toJSON() {
        return { family: this.#family, src: this.#src, weight: this.#weight, style: this.#style };
    }

    // Internal use: the same family, weight and style (two such fonts cannot be in a project)
    _sameFace(other) {
        const weight = (font) => WEIGHT_NAMES[font.weight] ?? String(font.weight);
        return this.#family === other.family && weight(this) === weight(other) && this.#style === other.style;
    }

    /** Name of the font, to write in the CSS fonts */
    get family() { return this.#family; }
    /** Path given to Font.load() */
    get src() { return this.#src; }
    /** Weight of this file ("normal" by default) */
    get weight() { return this.#weight; }
    /** Style of this file ("normal" by default) */
    get style() { return this.#style; }
    /** The FontFace added to document.fonts */
    get face() { return this.#face; }
}
