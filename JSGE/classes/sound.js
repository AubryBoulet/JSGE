/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Sounds: loaded once (decoded in memory), played as many times as needed, at the same time if needed.
// Web Audio API: playback -> gain of the playback -> gain of the sound -> gain of its group (SoundGroup: music, sfx...)
// -> master gain (Sound.volume / muted) -> speakers. The fades are automations of the gain of a playback: the audio clock
// runs them (they go on while the game is paused, like the sounds).
// Browsers refuse to play any sound before the first interaction of the user with the page (click, key, touch): the
// audio is unlocked by the engine at the first one, and the sounds played before wait for it (see play()).
// Speed (playbackRate: the pitch changes with it), pan (StereoPannerNode, -1 left .. 1 right) and position in the world
// (play at: pan and volume computed on each frame from the listener, see Sound.listener) are opt-in: a playback
// without them has the same nodes as before.
import { checkOptions, applyOptions, checkName } from "./options.js";
import { Camera } from "./camera.js";
import { Time } from "./time.js";

const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'keydown', 'touchend'];
const MIN_SPEED = 0.1, MAX_SPEED = 10;
const FALLOFFS = {
    linear: (distance, range) => 1 - distance / range,
    quadratic: (distance, range) => (1 - distance / range) ** 2,
};

function checkVolume(volume, what) {
    if (typeof volume !== 'number' || !(volume >= 0)) throw new Error(`Invalid ${what}, must be a number >= 0 (1: unchanged)`);
    return volume;
}
function checkSeconds(seconds, what) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) throw new Error(`Invalid ${what}, must be a number of seconds >= 0`);
    return seconds;
}
function checkGroupName(name) {
    if (typeof name !== 'string' || name === '') throw new Error('Invalid sound group, must be a non empty string');
    return name;
}
const isSpeed = (speed) => typeof speed === 'number' && speed >= MIN_SPEED && speed <= MAX_SPEED;
function checkSpeed(speed, what) {
    if (!isSpeed(speed)) throw new Error(`Invalid ${what}, must be a number from ${MIN_SPEED} to ${MAX_SPEED} (1: normal)`);
    return speed;
}
// A speed, or [min, max]: a random speed between them
function pickSpeed(speed) {
    if (Array.isArray(speed)) {
        const [min, max] = speed;
        if (speed.length !== 2 || !isSpeed(min) || !isSpeed(max) || min > max)
            throw new Error(`Invalid speed, must be a number or [min, max] from ${MIN_SPEED} to ${MAX_SPEED}, min <= max`);
        return min + Math.random() * (max - min);
    }
    return checkSpeed(speed, 'speed');
}
function checkPan(pan, what) {
    if (typeof pan !== 'number' || !(pan >= -1 && pan <= 1)) throw new Error(`Invalid ${what}, must be a number from -1 (left) to 1 (right)`);
    return pan;
}
function checkRange(range, what) {
    if (typeof range !== 'number' || !Number.isFinite(range) || range <= 0) throw new Error(`Invalid ${what}, must be a number of pixels > 0`);
    return range;
}
function checkFalloff(falloff, what) {
    if (typeof falloff !== 'function' && !Object.hasOwn(FALLOFFS, falloff))
        throw new Error(`Invalid ${what}, must be ${Object.keys(FALLOFFS).map((name) => `"${name}"`).join(', ')} or a function (distance, range) => volume`);
    return falloff;
}
// A point of the world: {x, y}, an object with a position (Entity, GameElement...) or a hitBox (its center), a camera
// (the center of its view)
function checkPlace(place, what) {
    const ok = place !== null && typeof place === 'object' && (place instanceof Camera || 'hitBox' in place ||
        (place.position && typeof place.position.x === 'number') || (typeof place.x === 'number' && typeof place.y === 'number'));
    if (!ok) throw new Error(`Invalid ${what}, must be an entity, an element, a camera or a point {x, y}`);
    return place;
}
function pointOf(place) {
    if (place instanceof Camera) {
        const { scroll, dimensions, zoom } = place;
        return { x: scroll.x + dimensions.width / zoom / 2, y: scroll.y + dimensions.height / zoom / 2 };
    }
    if ('hitBox' in place) {
        const box = place.hitBox;
        if (box) return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    }
    if (place.position && typeof place.position.x === 'number') return place.position;
    return place;
}

/**
 * One playback of a sound, returned by sound.play(): stop, pause or resume it, change its volume, know if it is playing
 */
class SoundPlayback {
    #sound;
    #loop;
    #onEnd;
    #gain;
    #volume;
    #source = null;
    #requested;      // Time of the play() call (performance.now()), for a playback waiting for the unlock
    #resumeAt = null; // Position (seconds) a resumed playback starts at once the audio is unlocked
    #startTime = 0;  // Time of the audio clock when the current source started, and its position then
    #startOffset = 0;
    #pausedAt = 0;   // Position while paused
    #state = 'waiting'; // waiting (audio locked), playing, paused, ended
    #fade = null;     // {to, end (audio clock), stop}: fade running (see fadeTo, fadeOut), null: none
    #stopping = false; // A fadeOut stops it at its end: the end of the source is a stop
    #speed = 1;
    #output;          // Gain of the sound: the playback chain ends there
    #panner = null;   // StereoPannerNode, created by pan (option or property) or at
    #pan = 0;
    #distance = null; // Gain of the distance, created by at
    #distanceVolume = 1;
    #at = null;       // Place of the sound in the world (see play at), null: not placed
    #range = 0;
    #falloff = null;
    #placed = false;  // The pan and the distance gain were set once (then they glide to the new values)

    // Internal use: see Sound.play()
    constructor(sound, gainInput, { loop, volume, onEnd, fadeIn = 0, speed = 1, pan = null, at = null, range, falloff }) {
        this.#sound = sound;
        this.#loop = loop;
        this.#onEnd = onEnd;
        this.#speed = speed;
        this.#output = gainInput;
        this.#gain = Sound._context.createGain();
        this.#volume = volume;
        this.#gain.gain.value = volume;
        if (at) {
            this.#at = at;
            this.#range = range;
            this.#falloff = falloff;
            this.#distance = Sound._context.createGain();
            this.#gain.connect(this.#distance);
            this.#distance.connect(this.#addPanner());
            this._place(Sound._listenerPoint());
        } else if (pan !== null) {
            this.#gain.connect(this.#addPanner());
            this.#setPan(pan);
        } else {
            this.#gain.connect(gainInput);
        }
        this.#requested = performance.now();
        // The audio clock does not run while the audio is locked: a fade in waiting for the unlock starts with the sound
        if (fadeIn > 0) {
            this.#gain.gain.value = 0;
            this.#ramp(volume, fadeIn);
        }
    }
    // The panner between the playback and the sound (null without StereoPannerNode: the pan is not heard)
    #addPanner() {
        const context = Sound._context;
        if (typeof context.createStereoPanner !== 'function') {
            Sound._warnNoPan();
            return this.#output;
        }
        this.#panner = context.createStereoPanner();
        this.#panner.connect(this.#output);
        return this.#panner;
    }
    #setPan(pan) {
        this.#pan = pan;
        if (!this.#panner) return;
        this.#panner.pan.cancelScheduledValues(0);
        this.#panner.pan.value = pan;
    }
    // A value of a node set at once the first time, then gliding to it (no click heard when the place changes)
    #glide(param, value) {
        if (!this.#placed) { param.value = value; return; }
        param.setTargetAtTime(value, Sound._context.currentTime, 0.02);
    }
    /**
     * Internal use (Sound, each frame): the pan and the volume of a placed playback from the listener. The volume falls
     * from 1 at the listener to 0 at the range (see falloff), the pan goes from -1 (range on the left) to 1.
     * Without listener (no camera): heard as at the listener.
     */
    _place(listener) {
        if (!this.#at || this.#state === 'ended') return;
        let volume = 1, pan = 0;
        if (listener) {
            const point = pointOf(this.#at);
            const dx = point.x - listener.x, distance = Math.hypot(dx, point.y - listener.y);
            pan = Math.max(-1, Math.min(1, dx / this.#range));
            if (distance >= this.#range) volume = 0;
            else {
                const falloff = typeof this.#falloff === 'function' ? this.#falloff : FALLOFFS[this.#falloff];
                volume = falloff(distance, this.#range);
                if (typeof volume !== 'number' || !(volume >= 0)) throw new Error(`Sound: the falloff function must return a number >= 0 (got ${volume})`);
            }
        }
        this.#pan = pan;
        this.#distanceVolume = volume;
        if (this.#panner) this.#glide(this.#panner.pan, pan);
        this.#glide(this.#distance.gain, volume);
        this.#placed = true;
    }
    // The gain goes from its current value to a volume in some seconds (audio clock)
    #ramp(volume, seconds) {
        const param = this.#gain.gain, now = Sound._context.currentTime;
        const current = param.value;
        param.cancelScheduledValues(now);
        param.setValueAtTime(current, now);
        param.linearRampToValueAtTime(volume, now + seconds);
        this.#fade = { to: volume, end: now + seconds };
    }
    // A fade cut short (pause, volume set): the gain at its target, a fade out stops the playback
    #endFade() {
        if (!this.#fade) return false;
        const param = this.#gain.gain;
        param.cancelScheduledValues(0);
        param.value = this.#fade.to;
        this.#fade = null;
        if (this.#stopping) { this.#end(true); return true; }
        return false;
    }
    // Internal use: start the sound (audio unlocked). A sound without loop that waited starts where it would be if
    // it had played since play() (ended right away when it would be over); a loop starts from the beginning.
    // A resumed playback starts where it was paused.
    _start() {
        if (this.#state !== 'waiting') return;
        let offset = 0;
        if (this.#resumeAt !== null) {
            offset = this.#resumeAt;
            this.#resumeAt = null;
        } else if (!this.#loop) {
            offset = (performance.now() - this.#requested) / 1000 * this.#speed;
            if (offset < 0.05) offset = 0; // Asked just now: from the beginning
            if (offset >= this.#sound.duration) { this.#end(false); return; }
        }
        this.#playFrom(offset);
    }
    // A new source of the sound, from a position (a source cannot be paused: pause stops it, resume makes another one)
    #playFrom(offset) {
        const source = Sound._context.createBufferSource();
        source.buffer = this.#sound._buffer;
        source.loop = this.#loop;
        source.playbackRate.value = this.#speed;
        source.connect(this.#gain);
        source.onended = () => this.#end(this.#stopping);
        this.#source = source;
        this.#state = 'playing';
        this.#startTime = Sound._context.currentTime;
        this.#startOffset = offset;
        source.start(0, offset);
    }
    #dropSource() {
        if (!this.#source) return;
        this.#source.onended = null;
        try { this.#source.stop(); } catch { /* Not started */ }
        this.#source.disconnect();
        this.#source = null;
    }
    #end(stopped) {
        if (this.#state === 'ended') return;
        this.#state = 'ended';
        this.#dropSource();
        this.#gain.disconnect();
        this.#distance?.disconnect();
        this.#panner?.disconnect();
        this.#sound._removePlayback(this);
        if (this.#onEnd) this.#onEnd(this.#sound, stopped);
    }
    /** Stop this playback: onEnd is called with stopped = true. Nothing happens when it is already over */
    stop() {
        if (this.#state === 'ended') return;
        this.#end(true);
    }
    /**
     * Pause this playback: it keeps its position, resume() goes on from there (onEnd is not called). A playback
     * waiting for the unlock is paused at its beginning. Nothing happens when it is paused or over.
     */
    pause() {
        if ((this.#state === 'playing' || this.#state === 'waiting') && this.#fade && this.#endFade()) return; // A fade out: stopped
        if (this.#state === 'playing') {
            this.#pausedAt = this.position;
            this.#dropSource();
        } else if (this.#state === 'waiting') {
            this.#pausedAt = this.#resumeAt ?? 0;
            this.#resumeAt = null;
            Sound._unwait(this);
        } else {
            return;
        }
        this.#state = 'paused';
    }
    /** Go on after pause(), from where it was (it waits when the audio is still locked). Nothing happens when not paused */
    resume() {
        if (this.#state !== 'paused') return;
        if (Sound.unlocked) {
            this.#playFrom(this.#pausedAt);
        } else {
            this.#state = 'waiting';
            this.#resumeAt = this.#pausedAt;
            Sound._wait(this);
        }
    }
    /** Position in the sound, in seconds (0 while waiting, kept while paused) */
    get position() {
        if (this.#state === 'paused') return this.#pausedAt;
        if (this.#state !== 'playing') return 0;
        const duration = this.#sound.duration;
        const position = this.#rawPosition();
        return this.#loop ? position % duration : Math.min(position, duration);
    }
    // Position of a playing source, not wrapped by the loop (the source moves at its speed)
    #rawPosition() {
        return this.#startOffset + (Sound._context.currentTime - this.#startTime) * this.#speed;
    }
    /**
     * Speed of this playback, from 0.1 to 10 (1: as recorded; 2: twice as fast and an octave higher). Set: changes at
     * once, from where it is.
     */
    get speed() { return this.#speed; }
    set speed(speed) {
        checkSpeed(speed, 'speed');
        if (this.#state === 'playing') {
            this.#startOffset = this.#rawPosition();
            this.#startTime = Sound._context.currentTime;
            this.#source.playbackRate.value = speed;
        }
        this.#speed = speed;
    }
    /**
     * Left / right balance of this playback, from -1 (left) to 1 (right), 0: centered (default). A playback placed in
     * the world (play at) computes it on each frame: read only then.
     */
    get pan() { return this.#pan; }
    set pan(pan) {
        checkPan(pan, 'pan');
        if (this.#at) throw new Error('Invalid pan: this playback is placed in the world (play at), its pan follows its place');
        if (this.#state === 'ended') return;
        if (!this.#panner) {
            const panner = this.#addPanner();
            if (panner !== this.#output) {
                this.#gain.disconnect();
                this.#gain.connect(panner);
            }
        }
        this.#setPan(pan);
    }
    /** Place of the sound in the world (play option at), null when it is not placed */
    get at() { return this.#at; }
    /** Distance in pixels where a placed playback is no longer heard (play option range), 0 when it is not placed */
    get range() { return this.#range; }
    /** Volume given by the distance to the listener, from 0 (1 when the playback is not placed), see play at */
    get distanceVolume() { return this.#distanceVolume; }
    /**
     * Change the volume of this playback little by little (lower the music during a dialog...). A pause during the fade
     * ends it at once.
     * @param {number} volume - The volume at the end, from 0 (see volume)
     * @param {number} seconds - Duration of the fade (0: at once)
     */
    fadeTo(volume, seconds) {
        checkVolume(volume, 'fadeTo volume');
        checkSeconds(seconds, 'fadeTo duration');
        if (this.#state === 'ended' || this.#stopping) return;
        this.#volume = volume;
        if (seconds === 0 || this.#state === 'paused') { this.#fade = null; this.#setGain(volume); return; }
        this.#ramp(volume, seconds);
    }
    /**
     * Lower the volume to 0 little by little, then stop the playback (onEnd is called with stopped = true). A pause
     * during the fade stops it at once.
     * @param {number} seconds - Duration of the fade (0: stop at once)
     */
    fadeOut(seconds) {
        checkSeconds(seconds, 'fadeOut duration');
        if (this.#state === 'ended' || this.#stopping) return;
        if (seconds === 0 || this.#state !== 'playing') { this.stop(); return; }
        this.#stopping = true;
        this.#ramp(0, seconds);
        this.#source.stop(this.#fade.end);
    }
    /** A fade runs (see fadeTo, fadeOut, play fadeIn) */
    get fading() {
        if (this.#fade && this.#state === 'playing' && Sound._context.currentTime >= this.#fade.end) this.#fade = null;
        return this.#fade !== null && this.#state !== 'ended';
    }
    #setGain(volume) {
        this.#gain.gain.cancelScheduledValues(0);
        this.#gain.gain.value = volume;
    }
    // Internal use (tests): the gain heard now
    get _gainValue() { return this.#gain.gain.value; }
    /** Volume of this playback, from 0 (1: the volume of the sound). During a fade: the volume at its end; set: the fade stops */
    get volume() { return this.#volume; }
    set volume(volume) {
        this.#volume = checkVolume(volume, 'volume');
        if (this.#stopping) return; // A fade out goes on to its stop
        this.#fade = null;
        this.#setGain(volume);
    }
    /** The sound being played */
    get sound() { return this.#sound; }
    get loop() { return this.#loop; }
    /** True while it is heard (false while it waits for the audio to be unlocked, and once over) */
    get playing() { return this.#state === 'playing'; }
    /** True while it waits for the first interaction of the user (see Sound.unlocked) */
    get waiting() { return this.#state === 'waiting'; }
    /** True while paused (see pause()) */
    get paused() { return this.#state === 'paused'; }
    /** True once over (end of the sound, or stop()) */
    get ended() { return this.#state === 'ended'; }
}

/**
 * A volume group of sounds (Sound.group(name)): the music, the sound effects, the voices... Each sound belongs to one
 * group (its option group, "sfx" by default), whose volume multiplies its own.
 */
class SoundGroup {
    #name;
    #gain = null; // Created with the audio context
    #volume = 1;
    #muted = false;
    #pausedByGroup = new Set();
    // Use Sound.group(name)
    constructor(name) {
        this.#name = name;
    }
    // Internal use: the gain node of the group, connected to the master gain
    get _gain() {
        if (!this.#gain) {
            this.#gain = Sound._context.createGain();
            this.#gain.gain.value = this.#muted ? 0 : this.#volume;
            this.#gain.connect(Sound._master);
        }
        return this.#gain;
    }
    get name() { return this.#name; }
    /** Volume of the group, from 0 (default 1): a setting of the game (music volume...) */
    get volume() { return this.#volume; }
    set volume(volume) {
        this.#volume = checkVolume(volume, `Sound.group("${this.#name}").volume`);
        if (this.#gain && !this.#muted) this.#gain.gain.value = volume;
    }
    /** The sounds of the group silent (default false): they go on, unheard */
    get muted() { return this.#muted; }
    set muted(muted) {
        if (typeof muted !== 'boolean') throw new Error(`Invalid Sound.group("${this.#name}").muted, must be a boolean`);
        this.#muted = muted;
        if (this.#gain) this.#gain.gain.value = muted ? 0 : this.#volume;
    }
    /** The sounds of the group having playbacks (a new array) */
    get sounds() {
        return Sound._withPlaybacks().filter((sound) => sound.group === this.#name);
    }
    /** Stop every playback of the group */
    stop() {
        this.sounds.forEach((sound) => sound.stop());
    }
    /** Pause every playback of the group; resume() resumes the ones it paused */
    pause() {
        this.sounds.forEach((sound) => sound.playbacks.forEach((playback) => {
            if (playback.paused) return;
            playback.pause();
            if (!playback.ended) this.#pausedByGroup.add(playback);
        }));
    }
    /** Resume the playbacks paused by pause() */
    resume() {
        const paused = [...this.#pausedByGroup];
        this.#pausedByGroup.clear();
        paused.forEach((playback) => playback.resume());
    }
}

/**
 * A sound loaded from a file (mp3, ogg, wav... what the browser reads), played with play()
 */
class Sound {
    static #context = null;
    static #master = null;
    static #masterVolume = 1;
    static #muted = false;
    static #waiting = new Set(); // Playbacks asked before the audio was unlocked
    static #all = new Set();     // Sounds having playbacks (see stopAll)
    static #pausedByAll = new Set(); // Playbacks paused by pauseAll(), resumed by resumeAll()
    static #groups = new Map();  // SoundGroup by name
    static #music = null;        // Playback of the music (see playMusic)
    static #placed = new Set();  // Playbacks placed in the world (play at): pan and volume computed on each frame
    static #range = 600;
    static #falloff = 'linear';
    static #listener = null;     // null: the center of the main camera
    static #noPanWarned = false;
    #buffer;
    #src;
    #name = null;
    #gain;
    #volume = 1;
    #group = 'sfx';
    #playbacks = new Set();

    // Use Sound.load()
    constructor(buffer, src) {
        this.#buffer = buffer;
        this.#src = src;
        this.#gain = Sound._context.createGain();
        this.#gain.connect(Sound.group(this.#group)._gain);
    }

    // The audio context of the page, created at the first need, unlocked at the first interaction of the user
    static get _context() {
        if (Sound.#context) return Sound.#context;
        const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AudioContextClass) throw new Error('Sound: this browser has no Web Audio API');
        const context = new AudioContextClass();
        Sound.#context = context;
        Sound.#master = context.createGain();
        Sound.#master.gain.value = Sound.#muted ? 0 : Sound.#masterVolume;
        Sound.#master.connect(context.destination);
        Sound.#groups.forEach((group) => group._gain); // Groups set up before the context
        // The browser lets the audio start once the user interacted with the page: try again at each interaction while
        // it is not running (it can also be suspended later by the browser)
        const unlock = () => { if (context.state !== 'running') context.resume().catch(() => {}); };
        UNLOCK_EVENTS.forEach((type) => globalThis.addEventListener?.(type, unlock, { capture: true }));
        context.addEventListener('statechange', () => Sound.#startWaiting());
        if (context.state !== 'running') context.resume().catch(() => {}); // Allowed when the page already had an interaction
        return context;
    }
    static #startWaiting() {
        if (Sound.#context?.state !== 'running') return;
        const waiting = [...Sound.#waiting];
        Sound.#waiting.clear();
        waiting.forEach((playback) => playback._start());
    }

    /**
     * Load a sound: the file is downloaded and decoded once
     * @param {object} options
     * @param {string} options.src - Path of the file (mp3, ogg, wav...)
     * @param {number} options.volume - Volume of the sound, from 0 (default 1: as recorded; above 1 louder)
     * @param {string} options.name - Name of the sound (used by project.sound(name))
     * @param {string} options.group - Volume group of the sound (default "sfx"; "music" for the music...), see Sound.group
     * @returns {Promise<Sound>} Resolved once the sound is decoded
     */
    static async load(options) {
        options = checkOptions(options, 'Sound');
        const { src } = options;
        if (typeof src !== 'string' || src === '') throw new Error('Sound.load: src must be a non empty string');
        const context = Sound._context;
        let data;
        try {
            const response = await fetch(src);
            if (!response.ok) throw new Error(`status ${response.status}`);
            data = await response.arrayBuffer();
        } catch (error) {
            throw new Error(`Failed to load sound ${src} (${error.message})`);
        }
        let buffer;
        try {
            buffer = await context.decodeAudioData(data);
        } catch {
            throw new Error(`Failed to decode sound ${src} (format not supported by the browser?)`);
        }
        const sound = new Sound(buffer, src);
        applyOptions(sound, options, ['name', 'volume', 'group'], 'Sound', ['src']);
        return sound;
    }

    /**
     * Play the sound. It can be played again before the end: each call is a playback of its own (three coins picked
     * up quickly: three sounds heard together).
     * Before the first interaction of the user with the page, browsers keep the page silent: the playback then waits
     * and starts at that interaction (a loop from the beginning, a sound without loop where it would be by then).
     * @param {object} options
     * @param {boolean} options.loop - Play again and again until stop() (default false)
     * @param {number} options.volume - Volume of this playback, from 0 (default 1: the volume of the sound)
     * @param {Function} options.onEnd - Called once the playback is over: onEnd(sound, stopped), stopped true when
     *   stop() interrupted it (a loop only ends with stop())
     * @param {number} options.fadeIn - Seconds over which the volume goes up from 0 (default 0: at once)
     * @param {number|number[]} options.speed - Speed from 0.1 to 10 (default 1; 2: twice as fast and higher), or
     *   [min, max]: a random speed for each playback (footsteps, hits that do not all sound the same)
     * @param {number} options.pan - Left / right balance from -1 (left) to 1 (right), default 0 (not with at)
     * @param {Entity|GameElement|Camera|{x: number, y: number}} options.at - Place of the sound in the world: on each
     *   frame its pan and its volume follow its place from the listener (see Sound.listener), an entity is followed
     * @param {number} options.range - With at: distance in pixels where it is no longer heard (default Sound.range, 600)
     * @param {string|Function} options.falloff - With at: how the volume falls with the distance, "linear" (default
     *   Sound.falloff), "quadratic" (falls faster near the listener) or a function (distance, range) => volume
     * @returns {SoundPlayback}
     */
    play(options) {
        options = checkOptions(options, 'Sound.play');
        const known = ['loop', 'volume', 'onEnd', 'fadeIn', 'speed', 'pan', 'at', 'range', 'falloff'];
        Object.keys(options).forEach((key) => {
            if (!known.includes(key)) console.warn(`[JSGE] Sound.play: unknown option "${key}" ignored`);
        });
        const { loop = false, volume = 1, onEnd = null, fadeIn = 0, speed = 1, pan = null, at = null } = options;
        let { range = Sound.#range, falloff = Sound.#falloff } = options;
        checkSeconds(fadeIn, 'fadeIn');
        if (typeof loop !== 'boolean') throw new Error('Invalid loop, must be a boolean');
        checkVolume(volume, 'volume');
        if (onEnd !== null && typeof onEnd !== 'function') throw new Error('Invalid onEnd, must be a function or null');
        if (pan !== null) checkPan(pan, 'pan');
        if (at !== null) {
            if (pan !== null) throw new Error('Sound.play: pan and at cannot be used together (at computes the pan)');
            checkPlace(at, 'at');
            checkRange(range, 'range');
            checkFalloff(falloff, 'falloff');
        } else if ('range' in options || 'falloff' in options) {
            console.warn('[JSGE] Sound.play: range and falloff are used with at only, ignored');
        }
        const playback = new SoundPlayback(this, this.#gain, { loop, volume, onEnd, fadeIn, speed: pickSpeed(speed), pan, at, range, falloff });
        if (at !== null) {
            Sound.#placed.add(playback);
            Time._addSystem(Sound.#updatePlaced);
        }
        this.#playbacks.add(playback);
        Sound.#all.add(this);
        if (Sound.#context.state === 'running') playback._start();
        else Sound.#waiting.add(playback);
        return playback;
    }
    // Internal use: a playback waits for the unlock, or no longer
    static _wait(playback) { Sound.#waiting.add(playback); }
    static _unwait(playback) { Sound.#waiting.delete(playback); }
    /** Pause every playback of this sound (see SoundPlayback.pause) */
    pause() {
        [...this.#playbacks].forEach((playback) => playback.pause());
    }
    /** Resume every paused playback of this sound */
    resume() {
        [...this.#playbacks].forEach((playback) => playback.resume());
    }
    /** Stop every playback of this sound (their onEnd is called with stopped = true) */
    stop() {
        [...this.#playbacks].forEach((playback) => playback.stop());
    }
    // Internal use: a playback is over
    _removePlayback(playback) {
        this.#playbacks.delete(playback);
        Sound.#waiting.delete(playback);
        Sound.#placed.delete(playback);
        Sound.#pausedByAll.delete(playback);
        if (!this.#playbacks.size) Sound.#all.delete(this);
    }

    // Number of playbacks playing now (internal use: the Stats overlay of the JSGEE editor)
    static get _playing() {
        let count = 0;
        Sound.#all.forEach((sound) => sound.#playbacks.forEach((playback) => { if (playback.playing) count++; }));
        return count;
    }
    // Internal use: the sounds having playbacks
    static _withPlaybacks() { return [...Sound.#all]; }
    // Internal use: the master gain (the groups connect to it)
    static get _master() { Sound._context; return Sound.#master; }
    /**
     * The volume group of this name, created at the first call: Sound.group("music").volume = 0.5
     * @param {string} name
     * @returns {SoundGroup}
     */
    static group(name) {
        checkGroupName(name);
        let group = Sound.#groups.get(name);
        if (!group) {
            group = new SoundGroup(name);
            Sound.#groups.set(name, group);
            if (Sound.#context) group._gain;
        }
        return group;
    }
    /** The groups used so far (a new array) */
    static get groups() { return [...Sound.#groups.values()]; }
    /**
     * Play a music: the music playing goes down while the new one goes up (crossfade). Asked again for the music playing,
     * nothing changes (it does not start again).
     * @param {Sound} sound - The music (give it the group "music")
     * @param {object} options
     * @param {number} options.fade - Seconds of the crossfade (default 1, 0: at once)
     * @param {boolean} options.loop - Play again and again (default true)
     * @param {number} options.volume - Volume of the playback (default 1)
     * @param {Function} options.onEnd - See play()
     * @returns {SoundPlayback} The playback of the music
     */
    static playMusic(sound, options) {
        if (!(sound instanceof Sound)) throw new Error('Sound.playMusic: sound must be a Sound');
        options = checkOptions(options, 'Sound.playMusic');
        const { fade = 1, loop = true, volume = 1, onEnd = null } = options;
        checkSeconds(fade, 'fade');
        const current = Sound.music;
        if (current?.sound === sound) return current;
        const playback = sound.play({ loop, volume, onEnd, fadeIn: fade });
        current?.fadeOut(fade);
        Sound.#music = playback;
        return playback;
    }
    /**
     * Stop the music little by little (see playMusic)
     * @param {object} options
     * @param {number} options.fade - Seconds of the fade out (default 1, 0: at once)
     */
    static stopMusic(options) {
        options = checkOptions(options, 'Sound.stopMusic');
        const { fade = 1 } = options;
        checkSeconds(fade, 'fade');
        Sound.music?.fadeOut(fade);
        Sound.#music = null;
    }
    /** The playback of the music (see playMusic), null when no music plays */
    static get music() {
        return Sound.#music && !Sound.#music.ended ? Sound.#music : null;
    }
    /** Stop every playback of every sound (a game over, a change of level...) */
    static stopAll() {
        [...Sound.#all].forEach((sound) => sound.stop());
    }
    /**
     * Pause every playback of every sound (a pause menu). resumeAll() resumes the ones it paused: a playback the game
     * had paused itself stays paused
     */
    static pauseAll() {
        [...Sound.#all].forEach((sound) => sound.playbacks.forEach((playback) => {
            if (playback.paused) return;
            playback.pause();
            Sound.#pausedByAll.add(playback);
        }));
    }
    /** Resume the playbacks paused by pauseAll() */
    static resumeAll() {
        const paused = [...Sound.#pausedByAll];
        Sound.#pausedByAll.clear();
        paused.forEach((playback) => playback.resume());
    }
    /**
     * Options of Sound.load() describing the sound: {name, src, volume, group}. Used by Project.
     * @returns {object}
     */
    toJSON() {
        return { name: this.#name, src: this.#src, volume: this.volume, group: this.#group };
    }

    // Internal use: the decoded sound
    get _buffer() { return this.#buffer; }
    /** Path given to Sound.load() */
    get src() { return this.#src; }
    /** Length of the sound in seconds */
    get duration() { return this.#buffer.duration; }
    /** Playbacks of this sound not over yet (a new array) */
    get playbacks() { return [...this.#playbacks]; }
    /** True while one of its playbacks is heard (not paused) */
    get playing() { return [...this.#playbacks].some((playback) => playback.playing); }
    get name() { return this.#name; }
    set name(name) { this.#name = checkName(name); }
    /** Volume group of the sound ("sfx" by default), see Sound.group: changing it moves its playbacks to the new group */
    get group() { return this.#group; }
    set group(name) {
        checkGroupName(name);
        if (name === this.#group) return;
        this.#gain.disconnect();
        this.#gain.connect(Sound.group(name)._gain);
        this.#group = name;
    }
    /** Volume of the sound, from 0 (1: as recorded): multiplies the volume of each playback */
    get volume() { return this.#volume; }
    set volume(volume) { this.#gain.gain.value = this.#volume = checkVolume(volume, 'volume'); }

    /** Volume of all the sounds, from 0 (default 1), e.g. a setting of the game */
    static get volume() { return Sound.#masterVolume; }
    static set volume(volume) {
        Sound.#masterVolume = checkVolume(volume, 'Sound.volume');
        if (Sound.#master && !Sound.#muted) Sound.#master.gain.value = volume;
    }
    /** All the sounds silent (default false), e.g. a "mute" button: the sounds go on, unheard */
    static get muted() { return Sound.#muted; }
    static set muted(muted) {
        if (typeof muted !== 'boolean') throw new Error('Invalid Sound.muted, must be a boolean');
        Sound.#muted = muted;
        if (Sound.#master) Sound.#master.gain.value = muted ? 0 : Sound.#masterVolume;
    }
    // The placed playbacks follow their place and the listener (a Time system: also while the game is paused)
    static #updatePlaced() {
        if (!Sound.#placed.size) return;
        const listener = Sound._listenerPoint();
        [...Sound.#placed].forEach((playback) => playback._place(listener));
    }
    // Internal use: the point of the listener in the world, null without listener (no camera)
    static _listenerPoint() {
        const listener = Sound.#listener ?? Camera.cameras.find((cam) => !cam._isChild);
        return listener ? pointOf(listener) : null;
    }
    // Internal use: the browser has no StereoPannerNode
    static _warnNoPan() {
        if (Sound.#noPanWarned) return;
        Sound.#noPanWarned = true;
        console.warn('[JSGE] Sound: this browser cannot pan the sounds (no StereoPannerNode), pan ignored');
    }
    /**
     * Who hears the sounds placed in the world (play at): a camera (the center of its view), an entity or an element
     * (the player in a split screen...), a point {x, y}; null (default): the center of the main camera
     */
    static get listener() { return Sound.#listener; }
    static set listener(listener) {
        Sound.#listener = listener === null ? null : checkPlace(listener, 'Sound.listener');
    }
    /** Default range of the sounds placed in the world, in pixels (default 600), see play range */
    static get range() { return Sound.#range; }
    static set range(range) { Sound.#range = checkRange(range, 'Sound.range'); }
    /** Default falloff of the sounds placed in the world: "linear" (default), "quadratic" or a function, see play falloff */
    static get falloff() { return Sound.#falloff; }
    static set falloff(falloff) { Sound.#falloff = checkFalloff(falloff, 'Sound.falloff'); }
    /**
     * True once the browser lets the page play sounds (after the first interaction of the user). Before, the sounds
     * played wait for it.
     */
    static get unlocked() { return Sound.#context?.state === 'running'; }
}

export { Sound, SoundPlayback, SoundGroup };
