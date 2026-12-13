/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Sounds: loaded once (decoded in memory), played as many times as needed, at the same time if needed.
// Web Audio API: playback -> gain of the playback -> gain of the sound -> gain of its group (SoundGroup: music, sfx...)
// -> master gain (Sound.volume / muted) -> speakers. The fades are automations of the gain of a playback: the audio clock
// runs them (they go on while the game is paused, like the sounds).
// Browsers refuse to play any sound before the first interaction of the user with the page (click, key, touch): the
// audio is unlocked by the engine at the first one, and the sounds played before wait for it (see play()).
import { checkOptions, applyOptions, checkName } from "./options.js";

const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'keydown', 'touchend'];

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

    // Internal use: see Sound.play()
    constructor(sound, gainInput, { loop, volume, onEnd, fadeIn = 0 }) {
        this.#sound = sound;
        this.#loop = loop;
        this.#onEnd = onEnd;
        this.#gain = Sound._context.createGain();
        this.#volume = volume;
        this.#gain.gain.value = volume;
        this.#gain.connect(gainInput);
        this.#requested = performance.now();
        // The audio clock does not run while the audio is locked: a fade in waiting for the unlock starts with the sound
        if (fadeIn > 0) {
            this.#gain.gain.value = 0;
            this.#ramp(volume, fadeIn);
        }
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
            offset = (performance.now() - this.#requested) / 1000;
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
        const position = this.#startOffset + Sound._context.currentTime - this.#startTime;
        return this.#loop ? position % duration : Math.min(position, duration);
    }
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
     * @returns {SoundPlayback}
     */
    play(options) {
        options = checkOptions(options, 'Sound.play');
        const known = ['loop', 'volume', 'onEnd', 'fadeIn'];
        Object.keys(options).forEach((key) => {
            if (!known.includes(key)) console.warn(`[JSGE] Sound.play: unknown option "${key}" ignored`);
        });
        const { loop = false, volume = 1, onEnd = null, fadeIn = 0 } = options;
        checkSeconds(fadeIn, 'fadeIn');
        if (typeof loop !== 'boolean') throw new Error('Invalid loop, must be a boolean');
        checkVolume(volume, 'volume');
        if (onEnd !== null && typeof onEnd !== 'function') throw new Error('Invalid onEnd, must be a function or null');
        const playback = new SoundPlayback(this, this.#gain, { loop, volume, onEnd, fadeIn });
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
        Sound.#pausedByAll.delete(playback);
        if (!this.#playbacks.size) Sound.#all.delete(this);
    }

    /** Stop every playback of every sound (a game over, a change of level...) */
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
    /**
     * True once the browser lets the page play sounds (after the first interaction of the user). Before, the sounds
     * played wait for it.
     */
    static get unlocked() { return Sound.#context?.state === 'running'; }
}

export { Sound, SoundPlayback, SoundGroup };
