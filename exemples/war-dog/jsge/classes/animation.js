/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

class Animation {
    #image;
    #row;
    #column;
    #frameRate;
    #animationFrames = [];
    #frameWidth = 0;
    #frameHeight = 0;
    constructor({image,row,column,frameRate}){
        this.image = image
        this.row = row
        this.column = column
        this.frameRate = frameRate
    }

    initSpritSheet(image=this.image,row=this.row,column=this.column){ 
        // Calculate the width and height of each frame in the sprite sheet
        this.frameWidth = image.width / column;
        this.frameHeight = image.height / row;
    }

    /*** Creates animation frames for the sprite sheet
     * @param {number} startFrame - The frame number to start from
     * @param {number} endFrame - The frame number to end at
     * @param {number} frameRate - The rate at which the frames should be displayed (use default frame rate if not specified)
     * @param {string} animationName - The name of the animation
     * @param {number} frameWidth - The width of each frame (use default frame with if not specified)
     * @param {number} frameHeight - The height of each frame (use default frame height if not specified)
     * @returns {void}
     ***/
    createAnimationFrames(startFrame,endFrame,animationName,frameRate=undefined,frameWidth=undefined,frameHeight=undefined){
        const frames = [];
        for (let i = startFrame; i <= endFrame; i++) {
            const row = Math.floor(i / this.column);
            const column = i % this.column;
            frames.push({ row, column });
        }
        const animation = {
            frameRate:frameRate || this.frameRate,
            startFrame:startFrame, // Kept to rebuild the animation (export)
            endFrame:endFrame,
            currentFrame:0,
            frames:frames,
            animationName:animationName,
            elapsedFrames:0,
            frameWidth:frameWidth || this.frameWidth,
            frameHeight:frameHeight || this.frameHeight,
            frameHitBox: {
                startWidth: 0,
                endWidth: frameWidth || this.frameWidth,
                startHeight: 0,
                endHeight: frameHeight || this.frameHeight
            }
        }
        this.#animationFrames.push(animation);
    }
    /***
     * Deletes animation frames for the specified animation name
     * @param {string} animationName - The name of the animation to delete
     * @returns {void}
     ***/
    deleteAnimationFrames(animationName){
        this.#animationFrames = this.#animationFrames.filter(animation => animation.animationName !== animationName);
    }
    getAnimationFrame(animationName){
        const animation = structuredClone(this.#animationFrames.find(animation => animation.animationName === animationName));
        if(animation) {
            return animation;
        } else {
            throw new Error(`Animation ${animationName} not found`)
        }
    }
    setAnimationFrameHitBox(animationName,startWidth,endWidth,startHeight,endHeight){
        if(typeof animationName !== 'string')
            throw new Error('Invalid animationName')
        const animationFrame = this.#animationFrames.find((animation) => animation.animationName === animationName);
        if (animationFrame) {
            animationFrame.frameHitBox = {startWidth:startWidth,endWidth:endWidth,startHeight:startHeight,endHeight:endHeight}
        } else {
            throw new Error(`Animation ${animationName} not found`)
        }
    }

    /**
     * Export the sprite sheet layout and its animations, in the format of the Sprite.create / Sprite.load animations option
     * (frameWidth / frameHeight / hitBox only when they differ from the sheet values)
     * @returns {object} {column, row, frameRate, list:[{name, start, end, frameRate, frameWidth, frameHeight, hitBox}]}
     */
    toJSON(){
        const list = this.#animationFrames.map((animation) => {
            const anim = {name: animation.animationName, start: animation.startFrame, end: animation.endFrame, frameRate: animation.frameRate};
            if(animation.frameWidth !== this.frameWidth) anim.frameWidth = animation.frameWidth;
            if(animation.frameHeight !== this.frameHeight) anim.frameHeight = animation.frameHeight;
            const box = animation.frameHitBox;
            if(box.startWidth !== 0 || box.startHeight !== 0 || box.endWidth !== animation.frameWidth || box.endHeight !== animation.frameHeight)
                anim.hitBox = {startWidth: box.startWidth, endWidth: box.endWidth, startHeight: box.startHeight, endHeight: box.endHeight};
            return anim;
        });
        return {column: this.column, row: this.row, frameRate: this.frameRate, list};
    }

    // Setters
    set image(image) {
        this.#image = image;
        this.initSpritSheet(image, this.row, this.column);
        // this.frameWidth = result.frameWidth;
        // this.frameHeight = result.frameHeight;
    }
    set row(row) {
        this.#row = row;
        this.initSpritSheet();
    }
    set column(column) {
        this.#column = column;
        const result = this.initSpritSheet();
    }
    set frameRate(frameRate) {
        this.#frameRate = frameRate;
    }
    set frameWidth(frameWidth) {
        this.#frameWidth = frameWidth;
    }
    set frameHeight(frameHeight) {
        this.#frameHeight = frameHeight;
    }

    //Getters
    get image(){
        return this.#image
    }
    get row() {
        return this.#row;
    }
    get column() {
        return this.#column;
    }
    get frameRate() {
        return this.#frameRate;
    }
    get frameWidth() {
        return this.#frameWidth;
    }
    get frameHeight() {
        return this.#frameHeight;
    }

}

export  {Animation};