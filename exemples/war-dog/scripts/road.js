// Script of what is on the road: the obstacles (templates "roadBlock", "roadWreck", "roadHole", "roadBarrel": deadly), the bonuses
// ("rideTriple", "rideRapid", "rideLife") and the bombs ("roadBomb", "roadTarget" where it falls).
// State (assigns): feet (from the top of the picture to the road), wide ({left, right}: what touches the road), deep (pixels on
// each side of the feet where it is dangerous), kind (bonuses, see bonus.js)
import { run, spawn, hurtJack, explode, blast, LIFE } from './game.js';
import { take } from './bonus.js';
import { depth } from './ride.js';
import { feetOf } from './rider.js';

const KILL = 99;
const BONUS = { deep: 26, slow: 0.45 };     // The bonuses roll with the road, less fast
const BOMB = { frames: 62, height: 90, wide: 34, deep: 24 };

/** Does Jack ride on it? */
export function touches(object, deep = object.deep) {
    const { jack } = run, x = jack.position.x - object.position.x;
    return !jack.dying && Math.abs(feetOf(jack) - feetOf(object)) < deep
        && x + jack.wide.right > object.wide.left && x + jack.wide.left < object.wide.right;
}

export function obstacle(object) {
    if (!object.placed) { // Once: it never changes of lane. The holes are in the road, under everything
        object.placed = true;
        if (object.template !== 'roadHole') run.scene.zOrder(object, depth(feetOf(object)));
    }
    if (object.position.x + object.sprite.width < run.scroll) return object.destroy();
    if (touches(object)) hurtJack(run.jack, KILL);
}
export function barrel(object) {
    if (object.fuse > 0 && --object.fuse === 0) return explode(object);
    obstacle(object);
}

export function bonus(item) {
    const x = item.position.x - run.scroll;
    if (x > 640) return;
    if (x < -40) return item.destroy();
    item.frames = (item.frames ?? 0) + 1;
    item.position = { x: item.position.x + run.speed * BONUS.slow, y: item.position.y + Math.sin(item.frames / 9) * 0.5 };
    if (item.kind === 'life' && run.jack.life >= LIFE) return;  // He does not need it
    if (touches(item, BONUS.deep)) take(run.jack, item);
}

// ============ Bombs =====================================
// They fall at a place of the view, not of the road: where Jack was, he only has to leave
/** from: in the world. x, feet: in the view */
export function dropBomb(from, x, feet) {
    spawn('roadBomb', { x: from.x - 15, y: from.y - 7 }, {}, { from: { x: from.x - run.scroll, y: from.y }, to: { x, y: feet }, frames: 0 });
    spawn('roadTarget', { x: run.scroll + x - 26, y: feet - 10 }, {}, { x: x - 26, life: BOMB.frames });
}
export function bomb(object) {
    const t = ++object.frames / BOMB.frames, { from, to } = object;
    const at = (part) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part - Math.sin(part * Math.PI) * BOMB.height });
    const here = at(t), before = at(t - 0.02);
    object.position = { x: run.scroll + here.x - 15, y: here.y - 7 };
    object.rotate(Math.atan2(here.y - before.y, here.x - before.x) * 180 / Math.PI + 180, { relative: false });   // Its fins behind
    if (t < 1) return;
    blast({ x: run.scroll + to.x, y: to.y + 4 });
    const { jack } = run, x = jack.position.x - run.scroll;
    if (Math.abs(feetOf(jack) - to.y) < BOMB.deep && x + jack.wide.right > to.x - BOMB.wide && x + jack.wide.left < to.x + BOMB.wide) hurtJack(jack, 1);
    object.destroy();
}
export function target(mark) {
    mark.position.x = run.scroll + mark.x;
    mark.opacity = Math.floor(mark.life / 4) % 2 ? 0.45 : 1;
    if (--mark.life <= 0) mark.destroy();
}
