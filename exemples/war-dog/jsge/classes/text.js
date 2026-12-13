/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { applyOptions, checkOptions, checkName } from "./options.js";
class Text {
    #textInfos={
        font:"24px arial",
        align:'start',
        baseline:'alphabetic',
        direction:'inherit',
        lineHeight:3,
        color:'black',
    };
    #value="";
    #originalValue="";
    #canvas;
    #ctx;
    #width;
    #height;
    #textEffects=[];
    #effectInfos={
        amplitude:5, // Amount of pixels the text will move up and down
        frequency:9, // Amount of frame before updating the text position
        speed:3, // Amount of pixels the text will move per update
        duration:0, // Duration of the effect in seconds, 0 for infinite
    };
    #forceUpdate=false; // Force the_update() function to return true, useful for internal call like gadget class.
    #clock = 0; // Time of the text effects in ms: the frames of its updates (stopped by the pause, see Time.pause)
    #gradientRegistry = new Map() // Registry for gradient effects
    static effectList=[
        "wave",
        "shake",
        "blink",
        "grad",
    ]
    #updateEffect=false;
    #name = null;
    #lineAscent = 0; // Height of the letters above the alphabetic baseline: step between two lines (+ lineHeight)
    // Letter by letter display: `visible` characters are drawn, one more every `framesPerLetter` calls of _update()
    #reveal = { enabled:false, framesPerLetter:1, visible:Infinity, frames:0, total:0 };
    #remaining = Infinity; // Characters left to draw during the current #updateCanvas()
    #lineBreaks = new Map(); // Line breaks typed by the user (\n): index of the word starting a new line -> number of breaks
    static motionedEffects = ["wave","shake"];
    // Use Text.create()
    constructor(value,width,height){
        this.#value = value;
        this.#originalValue = value;
        this.#canvas = document.createElement('canvas');
        this.#ctx = this.#canvas.getContext('2d');
        this.#width = width;
        this.#height = height;
        this.#canvas.width = width;
        this.#canvas.height = height;
        this.#updateEffect = true;
        this.#updateCanvas();
    }
    /**
     * Create a text, drawn on its own canvas (see text.canvas)
     * @param {object} options
     * @param {string} options.value - The text, effects allowed e.g. "${wave hello} ${red world}" (default "")
     * @param {object} options.dimensions - Dimensions of the text area {width,height} (default {width:100,height:100})
     * @param {string} options.font - CSS font (default "24px arial")
     * @param {string} options.color - Text color (default "black")
     * @param {string} options.textAlign - 'start','end','left','right' or 'center' (default 'start')
     * @param {string} options.textBaseline - Canvas textBaseline (default 'alphabetic')
     * @param {string} options.textDirection - 'ltr','rtl' or 'inherit' (default 'inherit')
     * @param {number} options.lineHeight - Space between two lines in pixels (default 3)
     * @param {number} options.amplitude - Default amplitude of the effects in pixels (default 5)
     * @param {number} options.frequency - Default number of frames between two updates of an effect (default 9)
     * @param {number} options.speed - Default speed of the effects (default 3)
     * @param {number} options.duration - Default duration of the effects in seconds, 0 for infinite (default 0)
     * @param {boolean} options.letterByLetter - Display the text letter by letter instead of all at once (default false)
     * @param {number} options.framesPerLetter - Letter by letter: number of frames between two letters (default 1)
     * @param {string} options.name - Name of the text (default null)
     * @returns {Text}
     */
    static create(options){
        options = checkOptions(options, 'Text');
        const {value = "", dimensions = {width:100, height:100}} = options;
        if(typeof value !== 'string')
            throw new Error('Text.create: value must be a string');
        if(!(dimensions instanceof Object) || typeof dimensions.width !== 'number' || typeof dimensions.height !== 'number')
            throw new Error('Text.create: dimensions must be {width, height}');
        const text = new Text("", dimensions.width, dimensions.height);
        applyOptions(text, options,
            ['amplitude', 'frequency', 'speed', 'duration', 'font', 'color', 'textAlign', 'textBaseline', 'textDirection', 'lineHeight',
                'letterByLetter', 'framesPerLetter', 'name'],
            'Text', ['value', 'dimensions']);
        // Value set last: the effect parameters above are read when the text effects are parsed
        text.value = value;
        return text;
    }
    /**
     * Export the text: the options of Text.create(), the value with its effects markup.
     * Gradients (addGradient) are not exported.
     * @returns {object}
     */
    toJSON(){
        return {
            name: this.name,
            value: this._rawValue,
            dimensions: {width: this.#width, height: this.#height},
            font: this.font,
            color: this.color,
            textAlign: this.textAlign,
            textBaseline: this.textBaseline,
            textDirection: this.textDirection,
            lineHeight: this.lineHeight,
            amplitude: this.amplitude,
            frequency: this.frequency,
            speed: this.speed,
            duration: this.duration,
            letterByLetter: this.letterByLetter,
            framesPerLetter: this.framesPerLetter,
        };
    }
    // Public methodes
    addGradient(name,gradient){
        this.#gradientRegistry.set(name,gradient);
    }
    /**
     * Letter by letter display: show the whole text at once (e.g. to skip a dialog animation)
     */
    revealAll(){
        if(this.#reveal.visible >= this.#reveal.total) return;
        this.#reveal.visible = Infinity;
        this.#updateCanvas();
    }

    // Private methodes
    _updateEffect(){ // Force the recalculation of the text effects
        this.#updateEffect = true;
        this.#value = this.#originalValue
        this.#updateCanvas();
    }
    _update(frameDuration = 1000 / 60){ // Check if the text effects need to be updated, useful for animations
        this.#clock += frameDuration;
        this.#updateReveal();
        if(this.#forceUpdate){ // Useful for internal call only, like gadget class, to force the update of the canvas
            this.#forceUpdate = false;
            return true;
        };
        if(this.#textEffects.length>0){
            let redrawNeeded = false;
            this.#textEffects.forEach((effect)=>{
                effect.framePassed++;
                if(effect.framePassed >= effect.frequency){
                    redrawNeeded = true;
                }
            })
            if(redrawNeeded){
                this.#updateCanvas();
                return true;
            }
        }
    }
    // Letter by letter display: show one more character every framesPerLetter frames
    #updateReveal(){
        const reveal = this.#reveal;
        if(!reveal.enabled || reveal.visible >= reveal.total) return;
        reveal.frames++;
        if(reveal.frames < reveal.framesPerLetter) return;
        reveal.frames = 0;
        reveal.visible++;
        this.#updateCanvas(); // Sets #forceUpdate, so _update() reports the change
    }
    #restartReveal(){
        this.#reveal.visible = this.#reveal.enabled ? 0 : Infinity;
        this.#reveal.frames = 0;
    }
    #getAscent(textMetrics) {
        return textMetrics.fontBoundingBoxAscent
            ?? textMetrics.actualBoundingBoxAscent
            ?? parseFloat(this.#textInfos.font)   // last resort : font size.
            ?? 16;
    }
    #updateCanvas(){
        this.#ctx.clearRect(0,0,this.#canvas.width,this.#canvas.height);
        this.#ctx.font = this.#textInfos.font;
        this.#ctx.textAlign = this.#textInfos.align;
        // The metrics depend on the baseline: the space between the lines must not
        this.#ctx.textBaseline = 'alphabetic';
        this.#lineAscent = this.#getAscent(this.#ctx.measureText(this.#value));
        this.#ctx.textBaseline = this.#textInfos.baseline;
        this.#ctx.direction = this.#textInfos.direction;
        // The \n become separate tokens, turned into #lineBreaks by #checkTextEffects (the clean #value has none)
        const words = this.#updateEffect
            ? this.#value.replace(/\r\n?/g, '\n').replace(/\n/g, ' \n ').split(' ')
            : this.#value.split(' ');
        if(this.#updateEffect)
            this.#checkTextEffects(words);
        const textMetrics = this.#ctx.measureText(this.#value);
        const lines = this.#makeMultilineText(words);
        const rows = lines.length;
        const{x,y} = this.#calcPosition(textMetrics,rows);
        // Letter by letter: the layout is computed on the whole text, so words do not move while appearing
        this.#reveal.total = lines.reduce((sum, line) => sum + line.str.length, 0);
        this.#remaining = this.#reveal.visible;
        let offsetY = 0;
        let wordIndex = 0;
        for(let i=0;i<lines.length;i++){
            if(lines[i].offset)
                offsetY += lines[i].offset;
            this.#drawLines(x,y,offsetY,lines[i],i,textMetrics,wordIndex);
            wordIndex += lines[i].length;
        }
        this.#forceUpdate = true;
    }
    #drawLines(x,y,offsetY,line,i,textMetrics,wordIndex){
        if(line.effect){
            const words = line.str.split(' ');
            const lineWidth = this.#ctx.measureText(line.str).width
            let offsetX = this.#textInfos.align === 'center' // Recalculate offsetX based on text alignment
                ? -lineWidth / 2
                : this.#textInfos.align === 'end' || this.#textInfos.align === 'right'
                    ? -lineWidth
                    : 0;
            this.#ctx.textAlign = 'left'; // Set textAlign to 'left' for individual word rendering
            this.#drawTextEffect(x,y,offsetY,offsetX,line,i,textMetrics,wordIndex,words);
        } else {
            const lineY = y+i*this.#lineAscent+this.#textInfos.lineHeight*i+offsetY;
            this.#ctx.fillStyle = this.#textInfos.color
            if(this.#remaining >= line.str.length){
                this.#ctx.textAlign = this.#textInfos.align;
                this.#ctx.fillText(line.str,x,lineY);
            } else if(this.#remaining > 0){
                // Partial line: drawn from the left edge of the whole line, so the alignment does not shift it
                const lineWidth = this.#ctx.measureText(line.str).width;
                const startX = this.#textInfos.align === 'center' ? x - lineWidth / 2
                    : this.#textInfos.align === 'end' || this.#textInfos.align === 'right' ? x - lineWidth
                    : x;
                this.#ctx.textAlign = 'left';
                this.#ctx.fillText(line.str.slice(0, this.#remaining),startX,lineY);
            }
            this.#remaining -= line.str.length;
        }
    }
    #drawTextEffect(x,y,offsetY,offsetX,line,i,textMetrics,wordIndex,words){
        const effects = this.#textEffects.filter((effect) => {
            const wordEnd = wordIndex + words.length - 1;
            return (
                (effect.startIndex >= wordIndex && effect.startIndex <= wordEnd) || // effect start in words 
                (effect.endIndex >= wordIndex && effect.endIndex <= wordEnd) ||     // effect end in words 
                (effect.startIndex <= wordIndex && effect.endIndex >= wordEnd)    // effect is in words 
            );
        });
        for(let j=0;j<line.length;j++){
            const word = { text: words[j],
                x: x + offsetX,
                y: y + i * this.#lineAscent + this.#textInfos.lineHeight * i + offsetY,
                display: true,
                color: this.#textInfos.color,
             };
            // Search for color effect
            const colorEffect = effects.find((effect)=>(effect.effect === 'color' || effect.effect === 'grad') && wordIndex+j >= effect.startIndex && wordIndex+j <= effect.endIndex);
            if(colorEffect && colorEffect.active)
                this.#processColor(colorEffect,word);
            // Search for blink effect
            const blinkEffect = effects.find((effect)=>effect.effect === 'blink' && wordIndex+j >= effect.startIndex && wordIndex+j <= effect.endIndex);
            if(blinkEffect && blinkEffect.active){
                this.#processBlinkEffect(blinkEffect,word);
            }
            // Search for shake effect
            const shakeEffect = effects.find((effect)=>effect.effect === 'shake' && wordIndex+j >= effect.startIndex && wordIndex+j <= effect.endIndex);
            if(shakeEffect && shakeEffect.active){
                this.#processShakeEffect(shakeEffect,word);
            }
            // Search for wave effect
            const waveEffect = effects.find((effect)=>effect.effect === 'wave' && wordIndex+j >= effect.startIndex && wordIndex+j <= effect.endIndex);
            if(waveEffect && waveEffect.active){
                this.#processWaveEffect(waveEffect,word);
            }
            // Drawing methode
            const shown = this.#remaining; // Letter by letter: number of characters of this word that can be drawn
            this.#remaining -= words[j].length + (j < line.length - 1 ? 1 : 0); // The word and the space after it
            if(word.display){
                if(Array.isArray(word.text)){
                    if(typeof word.color === 'string' || typeof word.color === 'object')
                        this.#ctx.fillStyle = word.color;
                    word.text.forEach((letter, k) => {
                        const letterOffsetY = word.waveOffsets[k];
                        if(Array.isArray(word.color))
                            this.#ctx.fillStyle = word.color[k];
                        if(k < shown)
                            this.#ctx.fillText(letter, word.x, word.y + (letterOffsetY||0));
                        const measure = this.#ctx.measureText(letter).width;
                        offsetX += measure;
                        word.x += measure;
                    });
                    offsetX += this.#ctx.measureText(' ').width;
                } else {
                    this.#ctx.fillStyle = word.color
                    if(shown > 0)
                        this.#ctx.fillText(shown >= word.text.length ? word.text : word.text.slice(0, shown), word.x, word.y);
                    offsetX += this.#ctx.measureText(word.text + " ").width;
                }
            } else { // Still increase offsetX even if the word is not displayed
                if(Array.isArray(word.text)){
                    word.text.forEach((letter, k) => {
                        offsetX += this.#ctx.measureText(letter).width;
                    });
                    offsetX += this.#ctx.measureText(' ').width;
                } else {
                    offsetX += this.#ctx.measureText(word.text + " ").width;
                }
            }
        }
    }
    //////////////////////////////
    // Process effects
    #updateCondition(effect){
        if(effect.duration>0){
            if(effect.startTime===null){
                effect.startTime = this.#clock;
            }else{
                const elapsedTime = (this.#clock - effect.startTime) / 1000; // Convert to seconds
                if(elapsedTime >= effect.duration){
                    this.#disableEffect(effect);
                    return false; // Effect duration has passed
                }
            }
        }
        if(effect.framePassed<effect.frequency || effect.framePassed===0){
            return false; // Not enough frames have passed to update the effect
        }
        return true; // Effect should be updated
    }
    #disableEffect(effect){
        effect.active = false;
        switch(effect.effect){
            case 'blink':
                effect.blinkState = true; // Reset blink state to visible
                break;
            case 'shake':
                effect.effectOffset = {x:0, y:0}; // Reset shake offset
                break;
            case 'wave':
                effect.effectOffset = {x:0, y:0}; // Reset wave offset
                break;
        }
    }
    #processColor(effect,word){ // TODO fix the redraw at every frame issue
        this.#updateCondition(effect);
        word.color=effect.color;
    }
    #processBlinkEffect(effect,word){
        if(effect.framePassed === 0){
            word.display = effect.blinkState; // Set the display state based on the current blink state
            return;
        }
        if(this.#updateCondition(effect)){
            effect.blinkState = !effect.blinkState;
            effect.framePassed = 0;
        }
        word.display = effect.blinkState;
    }
    #processShakeEffect(effect,word){
        if(effect.framePassed < effect.frequency){
            word.x += effect.data.x || 0; // Reset previous shake offset
            word.y += effect.data.y || 0; // Reset previous shake offset
            return;
        }
        if(this.#updateCondition(effect)){
            const x = Math.random() * effect.amplitude * 2 - effect.amplitude; // Random offset between -amplitude and +amplitude
            const y = Math.random() * effect.amplitude * 2 - effect.amplitude; // Random offset between -amplitude and +amplitude
            effect.data = {x:x, y:y};
            effect.framePassed = 0;
            word.x += x;
            word.y += y;
        }
    }
    #processWaveEffect(effect,word){
        if(effect.startTime === null){
            effect.startTime = this.#clock; // Force the start time to be use ase frequency
        }
        if(effect.framePassed < effect.frequency){
            if(effect.data.letters){ // Find the next word in the wave effect
                if(effect.data.index === effect.data.letters.length) effect.data.index = -1 // Reset index if last word have been reached
                let index = effect.data.letters.findIndex((letter,i) => (letter === " " && i > effect.data.index)); // Find the index of the first space in the letters array
                if(index === -1)
                    index = effect.data.letters.length
                word.text = effect.data.letters.slice(effect.data.index+1,index); // Reset the word text to the original letters
                if(!word.text[0]) console.log('letters :',effect.data.letters,effect.data.index+1,index)
                word.waveOffsets = effect.data.waveOffsets.slice(effect.data.index+1,index); // Reset the wave offsets to the original values
                effect.data.index = index;
            }
            return;
        }
        if(this.#updateCondition(effect)){
            const elapsedTime = (this.#clock - effect.startTime) / 1000; // Convert to seconds
            // Get all the words that are affected by the wave effect
            const waveWords = this.#value.split(' ').slice(effect.startIndex, effect.endIndex + 1).join(' '); // Join the words into a single string
            // Make an array of every letter in the waveWords string
            const letters = waveWords.split('');
            // Calculate the wave offset for each letter based on its index and the elapsed time
            const waveOffsets = letters.map((_, index) => {
                const phase = (index / letters.length) * Math.PI * 2; // Phase shift based on letter index
                const sinOffsetY = Math.sin(elapsedTime * effect.speed + phase) * effect.amplitude; // Calculate vertical offset
                return sinOffsetY;
            });
            // Store the entire line with y offset
            effect.framePassed = 0;
            let index = letters.findIndex((letter) => letter === ' ')
            if (index === -1) index = letters.length
            effect.data = {letters: letters, waveOffsets: waveOffsets,index:index}; // Store the letters and their corresponding wave offsets in the effect data
            word.text = letters.slice(0,effect.data.index); // Update the word text to include the letters affected by the wave effect
            word.waveOffsets = waveOffsets.slice(0,effect.data.index); // Store the wave offsets in the word object for rendering
        }
    }

    // End process effects
    ////////////////////////////////
    #calcPosition(textMetrics,rows){
        let x=0,y=0,textHeight=this.#lineAscent*rows+this.#textInfos.lineHeight*(rows-1);
        switch(this.#textInfos.align){
            //'start','end','left','right' or 'center'
            case 'end':
            case 'right':
                x+=this.#width;
                y+=this.#getAscent(textMetrics);
                break;
            case 'center':
                x+=this.#width/2;
                if(textHeight>=this.#height){
                    y=this.#getAscent(textMetrics);
                }else{
                    y+=this.#height/2-textHeight/2+this.#getAscent(textMetrics);
                }
                break;
            default:
                y+=this.#getAscent(textMetrics);
        }
        return {x:x,y:y};
    }
    #makeMultilineText(words){
        const lines = [];
        let currentLine = '';
        let currentOffset = 0;
        let effectFound = false;
        let amplidudeEffect = false;
        let wordCount = 0;
        const pushLine = () => {
            lines.push({str:currentLine.trim(),offset:currentOffset,effect:effectFound,amplitudeEffect:amplidudeEffect,length:wordCount});
            currentLine = '';
            currentOffset = 0;
            effectFound = false;
            amplidudeEffect = false;
            wordCount = 0;
        };
        for (let i = 0; i < words.length; i++) {
            // Line breaks typed by the user (\n) before this word, several in a row make empty lines
            for (let b = this.#lineBreaks.get(i) || 0; b > 0; b--)
                pushLine();
            const word = words[i];
            const testLine = currentLine + word + ' ';
            // Automatic wrap: the word goes to the next line. A word wider than the text width
            // stays alone on its line and overflows (it would never fit on any line)
            if (currentLine !== '' && this.#ctx.measureText(testLine).width > this.#width) {
                pushLine();
                currentLine = word + ' ';
            } else {
                currentLine = testLine;
            }
            this.#textEffects.forEach((effect) => { // search for effects in the current line
                if(i >= effect.startIndex && i <= effect.endIndex){ // check if effect is in the line
                    effectFound = true;
                    if(currentOffset < effect.amplitude) // check if the current offset is less than the amplitude of the effect
                        currentOffset = effect.amplitude;
                    amplidudeEffect = true;
                }
            })
            wordCount++;
        }
        for (let b = this.#lineBreaks.get(words.length) || 0; b > 0; b--) // Line breaks at the end of the text
            pushLine();
        lines.push({str:currentLine.trim(),offset:currentOffset,effect:effectFound,amplitudeEffect:amplidudeEffect,length:wordCount});
        return lines;
    }
    #checkTextEffects(words) {
        this.#textEffects = [];
        this.#lineBreaks = new Map();
        const effectList = [];
        const activeEffectsStack = []; // Stack to handle nested effects
        const cleanWords = []; // Will hold the words stripped of their tags

        for (let i = 0; i < words.length; i++) {
            let word = words[i];
            if (word === '\n') { // Forced line break: the next word starts a new line
                this.#lineBreaks.set(cleanWords.length, (this.#lineBreaks.get(cleanWords.length) || 0) + 1);
                continue;
            }
            let currentWordIndex = cleanWords.length; // Actual index of the word in the final array

            // 1. Detect the opening of one or more effects (${effect)
            while (word.startsWith("${")) {
                const endOfTag = word.indexOf(" ") !== -1 ? word.indexOf(" ") : word.length;
                // Extract the effect string, e.g. "wave(5,2,5,1.5)"
                let effectStr = word.substring(2, word.includes(" ") ? word.indexOf(" ") : word.length);
                
                if (effectStr === "") break;
                // If the effect is stuck to the word without a space (e.g. ${whiteScore:), adjust it
                if (effectStr.includes("}")) {
                    effectStr = effectStr.split("}")[0];
                }

                // Parse it and get the index of the new effect in effectList
                this.#parseEffect(effectStr, currentWordIndex, effectList);
                const newEffectIndex = effectList.length - 1;
                
                // Push the effect index onto the active effects stack
                activeEffectsStack.push(newEffectIndex);

                // Remove the opening tag from the current word
                word = word.substring(word.indexOf(effectStr) + effectStr.length).trim();
                if (word.startsWith(" ")) word = word.trimStart();
            }

            // 2. Detect the closing of one or more effects (})
            let closingCount = 0;
            while (word.endsWith("}")) {
                closingCount++;
                word = word.slice(0, -1); // Remove the '}'
            }

            // If the word is not empty after cleaning, add it
            if (word.length > 0) {
                cleanWords.push(word);
            }

            // 3. Assign the endIndex to the effects closing after this word
            for (let c = 0; c < closingCount; c++) {
                if (activeEffectsStack.length > 0) {
                    const effectIndex = activeEffectsStack.pop();
                    // The end index is the last added word (cleanWords.length - 1)
                    effectList[effectIndex].endIndex = cleanWords.length - 1;
                }
            }
        }

        this.#textEffects = effectList;
        this.#updateEffect = false;
        this.#value = cleanWords.join(' '); // Rebuild the full clean text
        
        // Replace the original words array with the cleaned one
        words.length = 0;
        words.push(...cleanWords);
    }
    #parseEffect(string,startIndex,effectList){
        const startInfo = string.indexOf('(');
        const endInfo = string.indexOf(')');
        if(startInfo!==-1 && endInfo!==-1){
            const effectName = string.substring(0,startInfo);
            let color = undefined, effectParams = [];
            if(effectName === "grad") {
                color = string.substring(startInfo+1,endInfo);
                color = this.#gradientRegistry.get(color)
            }else {
                effectParams = string.substring(startInfo+1,endInfo).split(',');
                // Check if effect is in the list, if not set effect as color switch
                color = Text.effectList.find((val) => val === effectName) ? false : effectName;
            }
            // effect info order: amplitude, frequency, speed, duration
            effectList.push({effect:color?"color":effectName,
                startIndex:startIndex,
                amplitude:Text.motionedEffects.find((el)=>el===effectName) ? effectParams[0] ? parseFloat(effectParams[0]) : this.#effectInfos.amplitude : 0,
                frequency:effectParams[1] ? parseFloat(effectParams[1]) : this.#effectInfos.frequency,
                speed:effectParams[2] ? parseFloat(effectParams[2]) : this.#effectInfos.speed,
                duration:effectParams[3] ? parseFloat(effectParams[3]) : this.#effectInfos.duration,
                framePassed:0,
                effectOffset:{x:0, y:0},
                startTime:null,
                color:color?color:null,
                active:true,
                data:{},
            })
        }else{
            // Check if effect is in the list, if not set effect as color switch
            const color = Text.effectList.find((val) => val === string) ? false : true;
            effectList.push({effect:color?"color":string,
                startIndex:startIndex,
                amplitude:Text.motionedEffects.find((el)=>el===string) ? this.#effectInfos.amplitude : 0,
                frequency:this.#effectInfos.frequency,
                speed:this.#effectInfos.speed,
                duration:this.#effectInfos.duration,
                framePassed:0,
                effectOffset:{x:0, y:0},
                startTime:null,
                color:color?string:null,
                active:true,
                data:{},
            })
        }
    }

    // Setters
    set value(value){
        this.#value = value;
        this.#originalValue = value;
        this.#updateEffect = true;
        this.#restartReveal(); // A new text appears from its first letter
        this.#updateCanvas();
    }
    set font(font){
        this.#textInfos.font = font;
        this.#updateCanvas();
    }
    set textAlign(align){
        this.#textInfos.align = align;
        this.#updateCanvas();
    }
    set textBaseline(baseline){
        this.#textInfos.baseline = baseline;
        this.#updateCanvas();
    }
    set textDirection(direction){
        this.#textInfos.direction = direction;
        this.#updateCanvas();
    }
    set color(color){
        this.#textInfos.color = color;
        this.#updateCanvas();
    }
    set lineHeight(lineHeight){
        if(typeof lineHeight !== 'number')
            throw new Error('Invalid lineHeight, must be a number');
        this.#textInfos.lineHeight = lineHeight;
        this.#updateCanvas();
    }
    set dimensions(dimensions){
        if(!(dimensions instanceof Object) || typeof dimensions.width !== 'number' || typeof dimensions.height !== 'number')
            throw new Error('Invalid dimensions, must be {width, height}');
        this.#width = dimensions.width;
        this.#height = dimensions.height;
        this.#canvas.width = dimensions.width;
        this.#canvas.height = dimensions.height;
        this.#updateCanvas();
    }
    set name(name){
        this.#name = checkName(name);
    }
    set width(width){
        this.#width = width;
        this.#canvas.width = width;
        this.#updateCanvas();
    }
    set height(height){
        this.#height = height;
        this.#canvas.height = height;
        this.#updateCanvas();
    }
    set amplitude(amplitude){
        this.#effectInfos.amplitude = amplitude;
    }
    set frequency(frequency){
        this.#effectInfos.frequency = frequency;
    }
    set speed(speed){
        this.#effectInfos.speed = speed;
    }
    set duration(duration) {
        this.#effectInfos.duration = duration;
    }
    /**
     * Display the text letter by letter (true) or all at once (false, default).
     * Enabling it restarts the display from the first letter.
     */
    set letterByLetter(enabled){
        if(typeof enabled !== 'boolean')
            throw new Error('Invalid letterByLetter, must be a boolean');
        this.#reveal.enabled = enabled;
        this.#restartReveal();
        this.#updateCanvas();
    }
    /**
     * Number of frames between the appearance of two letters (letter by letter display)
     */
    set framesPerLetter(frames){
        if(typeof frames !== 'number' || !(frames >= 1))
            throw new Error('Invalid framesPerLetter, must be a number >= 1');
        this.#reveal.framesPerLetter = frames;
    }

    // Getters
    // The text without markup, with its \n line breaks
    get value(){
        if(this.#lineBreaks.size === 0) return this.#value;
        const words = this.#value.split(' ');
        let text = '';
        for(let i = 0; i <= words.length; i++){
            const breaks = this.#lineBreaks.get(i) || 0;
            if(i > 0 && i < words.length) text += breaks ? '' : ' ';
            text += '\n'.repeat(breaks);
            if(i < words.length) text += words[i];
        }
        return text;
    }
    // The text as it was given, effects markup included (internal use: export)
    get _rawValue(){
        return this.#originalValue.replace(/\r\n?/g, '\n');
    }
    get font(){
        return this.#textInfos.font;
    }
    get textAlign(){
        return this.#textInfos.align;
    }
    get textBaseline(){
        return this.#textInfos.baseline;
    }
    get textDirection(){
        return this.#textInfos.direction;
    }
    get color(){
        return this.#textInfos.color;
    }
    get lineHeight(){
        return this.#textInfos.lineHeight;
    }
    get dimensions(){
        return {width: this.#width, height: this.#height};
    }
    get name(){
        return this.#name;
    }
    get canvas(){
        return this.#canvas;
    }
    get ctx(){
        return this.#ctx;
    }
    get width(){
        return this.#width;
    }
    get height(){
        return this.#height;
    }
    get amplitude(){
        return this.#effectInfos.amplitude;
    }
    get frequency(){
        return this.#effectInfos.frequency;
    }
    get speed(){
        return this.#effectInfos.speed;
    }
    get duration(){
        return this.#effectInfos.duration;
    }
    get letterByLetter(){
        return this.#reveal.enabled;
    }
    get framesPerLetter(){
        return this.#reveal.framesPerLetter;
    }
    /** True once every letter is displayed (always true without letter by letter display) */
    get revealed(){
        return this.#reveal.visible >= this.#reveal.total;
    }
    get effects(){
        if(this.#textEffects.length>0){
            return true;
        }else{
            return false;
        }
    }
}

export {Text}