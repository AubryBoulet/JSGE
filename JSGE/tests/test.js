import { Camera, Sprite, Entity, Button, TextArea, Transition, Scene, GameElement, ParticleEmitter, Text } from "../jsge.js";

const results = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const zone = document.getElementById('zone');

function makeCanvas(w, h, label) {
    const title = document.createElement('div');
    title.textContent = label;
    title.style.font = '12px monospace';
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    zone.append(title, c);
    return c;
}
// One rendered frame (waits long enough for the camera frame limiter)
async function frame(cam, draw = () => {}) {
    await sleep(20);
    cam.clear();
    draw();
    cam.flipBuffer();
}
function px(canvas, x, y) {
    const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
}
const eq = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
function check(name, cond, detail = '') {
    results.push({ name, ok: !!cond, detail });
}
async function test(name, fn) {
    try { await fn(); }
    catch (e) { results.push({ name, ok: false, detail: 'EXCEPTION: ' + (e && e.stack || e) }); }
}
function rectSprite(w, h, left = 'red', right = null) {
    const s = Sprite.create({ dimensions: { width: w, height: h } });
    s.ctx.fillStyle = left; s.ctx.fillRect(0, 0, right ? w / 2 : w, h);
    if (right) { s.ctx.fillStyle = right; s.ctx.fillRect(w / 2, 0, w / 2, h); }
    return s;
}
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], BLACK = [0, 0, 0, 255], WHITE = [255, 255, 255, 255];

// ---------------------------------------------------------------- Scroll + culling
await test('scroll', async () => {
    const c = makeCanvas(400, 200, 'scroll + culling + flip');
    const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 200 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const far = GameElement.create({ sprite: rectSprite(50, 50) }); far.position = { x: 500, y: 100 };
    const near = GameElement.create({ sprite: rectSprite(50, 50) }); near.position = { x: 10, y: 10 };
    const flipped = GameElement.create({ sprite: rectSprite(50, 50, 'red', 'blue') }); flipped.position = { x: 600, y: 20 }; flipped.flippedX = true;
    scene.add(far); scene.add(near); scene.add(flipped);
    await frame(cam, () => scene.draw(cam));
    check('scroll 0 : élément proche visible', eq(px(c, 35, 35), RED));
    check('scroll 0 : élément lointain non visible', eq(px(c, 390, 120), BLACK));
    cam.scrollX(300);
    await frame(cam, () => scene.draw(cam));
    check('scroll 300 : élément lointain visible en x=200', eq(px(c, 225, 125), RED), JSON.stringify(px(c, 225, 125)));
    check('scroll 300 : élément proche hors champ', eq(px(c, 35, 35), BLACK));
    check('scroll 300 : flip X correct (bleu à gauche)', eq(px(c, 310, 40), BLUE) && eq(px(c, 340, 40), RED), JSON.stringify([px(c, 310, 40), px(c, 340, 40)]));
    cam.scrollY(50, 'relative');
    await frame(cam, () => scene.draw(cam));
    check('scroll Y 50 : élément remonté de 50', eq(px(c, 225, 75), RED) && eq(px(c, 225, 140), BLACK));
});

// ---------------------------------------------------------------- Lights
await test('lights', async () => {
    const c = makeCanvas(400, 200, 'lumières : masque fixe, émetteur scrollé, élément après lumière');
    const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 200 }, backgroundColor: '#fff' });
    const light = cam.initMaskLightEngine();
    light.zOrder = 5;
    light.addLightEmitter(500, 100, 40);
    const scene = Scene.create();
    const top = GameElement.create({ sprite: rectSprite(20, 20) }); top.position = { x: 320, y: 10 };
    scene.add(top, 10); // above the light mask
    await frame(cam, () => scene.draw(cam));
    check('scroll 0 : émetteur hors champ, tout masqué', eq(px(c, 200, 100), BLACK));
    cam.scrollX(300, 'absolute');
    await frame(cam, () => scene.draw(cam));
    check('scroll 300 : trou de lumière en x=200', eq(px(c, 200, 100), WHITE), JSON.stringify(px(c, 200, 100)));
    check('scroll 300 : masque toujours fixe ailleurs', eq(px(c, 10, 190), BLACK));
    check('scroll 300 : élément zOrder > lumière visible et scrollé', eq(px(c, 30, 20), RED), JSON.stringify(px(c, 30, 20)));
});

await test('mask offset', async () => {
    const c = makeCanvas(300, 100, 'masque avec x=100 (point 6)');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 100 }, backgroundColor: '#fff' });
    const light = cam.initMaskLightEngine();
    light.mask = { x: 100, width: 100 };
    await frame(cam);
    check('mask x=100 : zone 0-100 non masquée', eq(px(c, 50, 50), WHITE), JSON.stringify(px(c, 50, 50)));
    check('mask x=100 : zone 100-200 masquée', eq(px(c, 150, 50), BLACK), JSON.stringify(px(c, 150, 50)));
    check('mask x=100 : zone 200-300 non masquée', eq(px(c, 250, 50), WHITE), JSON.stringify(px(c, 250, 50)));
    light.mask = { x: 0 };
    await frame(cam);
    check('mask.x = 0 accepté', eq(px(c, 50, 50), BLACK) && eq(px(c, 150, 50), WHITE), JSON.stringify([px(c, 50, 50), px(c, 150, 50)]));
    const e = light.addLightEmitter(50, 50, 10);
    e.radius = 30;
    check('LightEmitter.radius setter (point 3)', e._cachCanvas.width === 120 && e._cachCanvas.height === 60);
});

// ---------------------------------------------------------------- clear() at camera position
await test('clear position', async () => {
    const c = makeCanvas(300, 100, 'clear à la position de la caméra (point 5)');
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgb(0,255,0)'; ctx.fillRect(0, 0, 300, 100);
    const cam = Camera.create({ canvas: c, position: { x: 200, y: 0 }, dimensions: { width: 100, height: 100 } });
    await frame(cam);
    check('zone de la caméra effacée', px(c, 250, 50)[3] === 0, JSON.stringify(px(c, 250, 50)));
    check('zone hors caméra intacte', eq(px(c, 50, 50), [0, 255, 0, 255]), JSON.stringify(px(c, 50, 50)));
});

// ---------------------------------------------------------------- Mouse: child camera + gadget with scroll
await test('mouse', async () => {
    const c = makeCanvas(600, 300, 'souris : child camera + bouton scrollé');
    const parent = Camera.create({ canvas: c, position: { x: 100, y: 50 }, dimensions: { width: 400, height: 200 }, backgroundColor: '#333' });
    const child = Camera.create({ parent, position: { x: 50, y: 40 }, dimensions: { width: 100, height: 100 }, backgroundColor: '#a0a' });
    const rect = c.getBoundingClientRect();
    const move = (x, y) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + x, clientY: rect.top + y }));
    move(160, 100);
    check('child camera : survolée', child.isMouseOver);
    check('child camera : position souris (10,10)', child.cameraMousePosition.x === 10 && child.cameraMousePosition.y === 10, JSON.stringify(child.cameraMousePosition));
    check('child camera : canvasPosition (150,90)', child.canvasPosition.x === 150 && child.canvasPosition.y === 90);
    move(110, 100);
    check('child camera : non survolée hors zone', !child.isMouseOver && parent.isMouseOver);

    const cam = Camera.create({ canvas: makeCanvas(400, 150, 'bouton scrollé'), dimensions: { width: 400, height: 150 }, backgroundColor: '#222' });
    const btn = Button.create({ value: 'btn', dimensions: { width: 100, height: 40 }, position: { x: 500, y: 50 } });
    cam.scrollX(400);
    const r2 = cam.canvas.getBoundingClientRect();
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: r2.left + 140, clientY: r2.top + 70 }));
    await frame(cam, () => btn.draw(cam));
    check('bouton scrollé : survol détecté (coordonnées monde)', btn.mouseOver);
    check('worldMousePosition', cam.worldMousePosition.x === 540 && cam.worldMousePosition.y === 70, JSON.stringify(cam.worldMousePosition));
    btn.destroy();
});

// ---------------------------------------------------------------- Child camera buffer + border
await test('child camera render', async () => {
    const c = makeCanvas(400, 250, 'child camera : buffer effacé + bordure');
    const parent = Camera.create({ canvas: c, position: { x: 100, y: 50 }, dimensions: { width: 250, height: 180 }, backgroundColor: '#fff' });
    const child = Camera.create({ parent, position: { x: 50, y: 40 }, dimensions: { width: 100, height: 100 } }); // no background
    const el = GameElement.create({ sprite: rectSprite(20, 20) });
    el.position = { x: 10, y: 10 };
    await frame(parent, () => el._processDraw && child._addToDrawList(el, 0));
    check('child : élément dessiné', eq(px(c, 100 + 50 + 15, 50 + 40 + 15), RED));
    el.position = { x: 60, y: 60 };
    await frame(parent, () => child._addToDrawList(el, 0));
    check('child : ancienne position effacée (buffer nettoyé)', eq(px(c, 165, 105), WHITE), JSON.stringify(px(c, 165, 105)));
    check('child : nouvelle position dessinée', eq(px(c, 215, 155), RED));
    child.drawCameraBorder('rgb(0,255,0)');
    const green = (p) => p[1] === 255 && p[0] < 200; // 1px line is anti-aliased with the white background
    check('child : bordure à la position absolue (150,90)', green(px(c, 150, 130)) && green(px(c, 200, 90)) && !green(px(c, 160, 130)), JSON.stringify([px(c, 150, 130), px(c, 200, 90)]));
});

// ---------------------------------------------------------------- Background imageSize
// 30x30 test tile generated on the fly so the tests don't depend on external assets
const TILE = (() => {
    const t = document.createElement('canvas');
    t.width = 30; t.height = 30;
    const g = t.getContext('2d');
    g.fillStyle = '#e22'; g.fillRect(0, 0, 30, 30);
    g.fillStyle = '#fff'; g.fillRect(4, 4, 12, 8); g.fillRect(18, 16, 8, 10);
    return t.toDataURL();
})();
async function bgCam(label, w, h, setup) {
    const c = makeCanvas(w, h, label);
    const cam = Camera.create({ canvas: c, dimensions: { width: w, height: h }, backgroundImage: TILE });
    for (let i = 0; i < 100 && cam.backgroundType !== 'image'; i++) await sleep(20);
    setup(cam);
    for (let i = 0; i < 8; i++) await frame(cam);
    return { c, cam };
}
await test('background', async () => {
    let r = await bgCam('fond imageSize + loop + vitesse (point 12)', 200, 100, (cam) => {
        cam.backgroundImageFillStyle = 'imageSize';
        cam.backgroundImageLoop = true;
        cam.backgroundImageVelocity = { x: 7, y: -3 };
    });
    check('imageSize : tuile 30x30', r.cam.backgroundImageDimension.width === 30);
    let periodic = true;
    for (const [x, y] of [[3, 4], [17, 22], [41, 9], [100, 60], [5, 50]])
        if (!eq(px(r.c, x, y), px(r.c, x + 30, y)) || !eq(px(r.c, x, y), px(r.c, x, y + 30))) periodic = false;
    check('imageSize + loop : motif répété tous les 30px', periodic);
    check('imageSize + loop : camera entièrement couverte', px(r.c, 199, 99)[3] > 0 && px(r.c, 0, 0)[3] > 0);

    r = await bgCam('fond imageSize sans loop', 200, 100, (cam) => {
        cam.backgroundImageFillStyle = 'imageSize';
        cam.backgroundImagePosition = { x: 50, y: 20 };
    });
    check('imageSize sans loop : image à (50,20)', px(r.c, 60, 30)[3] > 0 && px(r.c, 40, 30)[3] === 0 && px(r.c, 90, 30)[3] === 0);

    r = await bgCam('fond fill + loop + vitesse (non-régression)', 200, 100, (cam) => {
        cam.backgroundImageLoop = true;
        cam.backgroundImageVelocity = { x: -5, y: 2 };
    });
    check('fill + loop : camera entièrement couverte', px(r.c, 199, 99)[3] > 0 && px(r.c, 0, 0)[3] > 0 && px(r.c, 100, 50)[3] > 0);
});

// ---------------------------------------------------------------- Transitions
await test('transitions', async () => {
    let a = 0, b = 0, cc = 0;
    Transition.create({ from: 0, to: 1, onUpdate: () => a++, duration: 0.05 });
    Transition.create({ from: 0, to: 1, onUpdate: () => b++, duration: 0.3 });
    Transition.create({ from: 0, to: 1, timing: 'easeInBounce', onUpdate: () => cc++, duration: 0.3 });
    await sleep(500);
    check('transition qui suit une transition finie non sautée (point 11)', b === cc && b > 5, `b=${b} c=${cc} a=${a}`);
    let inner = 0, outer = 0;
    Transition.create({ from: 0, to: 1, onUpdate: () => { outer++; }, duration: 0.1, onEnd: () => Transition.create({ from: 0, to: 1, onUpdate: () => inner++, duration: 0.1 }) });
    await sleep(400);
    check('transition créée dans un endCallback', inner > 2, `inner=${inner}`);
});

// ---------------------------------------------------------------- Particles
await test('particles', async () => {
    const c = makeCanvas(200, 100, 'particules');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const em = ParticleEmitter.create({
        position: { x: 100, y: 50 }, dimensions: { width: 4, height: 4 },
        colorRange: { startColor: '#FF0000', endColor: '#FFFF00' }, lifetime: { min: 0.01, max: 0.4 },
        emissionRate: 200, emissionDuration: 0.3,
    });
    let ended = false;
    em.startEmission(() => ended = true);
    for (let i = 0; i < 60 && !ended; i++) await frame(cam, () => em.draw(cam, 0));
    check('émetteur : fin d’émission atteinte sans erreur', ended);
});

// ---------------------------------------------------------------- GameElement / Entity
await test('entity', async () => {
    const el = GameElement.create({ sprite: rectSprite(10, 10) }, [{ hp: 3 }]);
    check('GameElement.create avec assigns (point 2)', el.hp === 3);
    const warns = [];
    const ow = console.warn; console.warn = (...a) => { warns.push(a[0]); };
    const e = Entity.create({ sprite: rectSprite(10, 10), gravity: 2 });
    e.update(); e.update(); e.update();
    console.warn = ow;
    check('gravité sans animation : 1 seul warning (point 4)', warns.filter(w => String(w).startsWith('Gravity ignored')).length === 1, JSON.stringify(warns));
    const e1 = Entity.create({ sprite: rectSprite(10, 10), physic: true });
    const e2 = Entity.create({ sprite: rectSprite(10, 10), position: { x: 5, y: 5 } });
    let hit = 0;
    e1.addColisionWithEntity(e2, () => hit++);
    e1.update();
    check('collision entre entités (point 1)', hit === 1);
});

// ---------------------------------------------------------------- GameElement.destroy()
await test('element destroy', async () => {
    const c = makeCanvas(100, 100, 'element destroy');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const sA = Scene.create(), sB = Scene.create();
    const el = GameElement.create({ sprite: rectSprite(50, 50) }); el.position = { x: 0, y: 0 };
    const other = GameElement.create({ sprite: rectSprite(10, 10, 'blue') }); other.position = { x: 80, y: 80 };
    sA.add(el); sB.add(el); sA.add(other);
    await frame(cam, () => sA.draw(cam));
    check('destroy : élément visible avant', eq(px(c, 25, 25), RED));
    el.destroy();
    await frame(cam, () => { sA.draw(cam); sB.draw(cam); });
    check('destroy : élément retiré des scènes A et B', eq(px(c, 25, 25), BLACK));
    check('destroy : les autres éléments restent', eq(px(c, 85, 85), BLUE));
    check('destroy : retiré de displayedElement', !GameElement.displayedElement.includes(el) && GameElement.displayedElement.includes(other));
    el.destroy(); // second call must be harmless
    check('destroy : double appel sans erreur', true);
});

// ---------------------------------------------------------------- displayedElement with several scenes
await test('displayedElement multi-scenes', async () => {
    const sA = Scene.create(), sB = Scene.create(), sC = Scene.create();
    const el = GameElement.create({ sprite: rectSprite(10, 10) });
    const count = () => GameElement.displayedElement.filter(x => x === el).length;
    sA.add(el); sB.add(el);
    check('multi-scènes : une seule entrée dans displayedElement', count() === 1, String(count()));
    sC.remove(el);
    check('multi-scènes : remove sur une scène qui ne le contient pas sans effet', count() === 1);
    sA.remove(el);
    check('multi-scènes : toujours présent tant que la scène B le contient', count() === 1);
    sB.remove(el);
    check('multi-scènes : retiré quand plus aucune scène ne le contient', count() === 0);
});

// ---------------------------------------------------------------- Scene.add duplicate
await test('scene add duplicate', async () => {
    const c = makeCanvas(100, 100, 'scene add duplicate');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const el = GameElement.create({ sprite: rectSprite(10, 10) });
    const warns = [];
    const ow = console.warn; console.warn = (...a) => { warns.push(a[0]); };
    scene.add(el); scene.add(el, 5);
    console.warn = ow;
    check('add en double : 1 warning', warns.filter(w => String(w).startsWith('Scene.add: element already')).length === 1, JSON.stringify(warns));
    let list;
    scene.draw({ _addToDrawScene: (l) => list = l });
    check('add en double : une seule entrée, zOrder initial conservé', list.length === 1 && list[0].zOrder === 0, JSON.stringify(list.map(o => o.zOrder)));
    scene.remove(el);
    check('add en double : retiré après un seul remove', !GameElement.displayedElement.includes(el));
});

// ---------------------------------------------------------------- Entity / GameElement collision (onCollision)
await test('element onCollision', async () => {
    const c = makeCanvas(200, 100, 'element onCollision');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const child = Camera.create({ parent: cam, position: { x: 100, y: 0 }, dimensions: { width: 100, height: 100 } });
    child.scrollX(1000, 'absolute'); // child camera looks at x 1000-1100
    const scene = Scene.create(), childScene = Scene.create();
    const hits = [];
    const visible = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 10, y: 10 }, onCollision: (ent, el) => hits.push(['visible', ent, el]) });
    const offscreen = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 500, y: 10 } });
    offscreen.onCollision = (ent) => hits.push(['offscreen', ent]);
    const inChild = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 1010, y: 10 }, onCollision: (ent) => hits.push(['child', ent]) });
    const noCb = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 10, y: 10 } });
    scene.add(visible); scene.add(offscreen); scene.add(noCb); childScene.add(inChild);
    const player = Entity.create({ sprite: rectSprite(10, 10), physic: true, position: { x: 15, y: 15 } });
    const ghost = Entity.create({ sprite: rectSprite(10, 10), physic: false, position: { x: 15, y: 15 } });
    const drawAll = () => { scene.draw(cam); childScene.draw(child); player.draw(cam); ghost.draw(cam); };
    await frame(cam, drawAll);
    check('onCollision : appelé pour un élément visible, avec (entity, element)', hits.filter(h => h[0] === 'visible').length === 1 && hits[0][1] === player && hits[0][2] === visible, JSON.stringify(hits.map(h => h[0])));
    check('onCollision : entity sans physic ignorée', !hits.some(h => h[1] === ghost));
    hits.length = 0;
    await frame(cam, drawAll);
    check('onCollision : appelé à chaque update', hits.filter(h => h[0] === 'visible').length === 1);
    // Off screen element: no collision even if overlapping
    hits.length = 0;
    player.position = { x: 505, y: 15 };
    await frame(cam, drawAll);
    check('onCollision : élément hors champ ignoré', hits.length === 0, JSON.stringify(hits.map(h => h[0])));
    // GameElement visible in the child camera only: the player is drawn by the main camera -> no contact
    player.position = { x: 1015, y: 15 };
    await frame(cam, drawAll);
    check('onCollision : entity de la caméra principale ignore un élément de la caméra enfant', hits.length === 0, JSON.stringify(hits.map(h => h[0])));
    // Entity drawn by the child camera -> contact
    const p2 = Entity.create({ sprite: rectSprite(10, 10), physic: true, position: { x: 1015, y: 15 } });
    await frame(cam, () => { drawAll(); p2.draw(child); });
    check('onCollision : entity de la caméra enfant touche son élément', hits.filter(h => h[0] === 'child' && h[1] === p2).length === 1, JSON.stringify(hits.map(h => h[0])));
    // Entity drawn by both cameras -> contacts with the elements of each camera
    hits.length = 0;
    const both = Entity.create({ sprite: rectSprite(10, 10), physic: true, position: { x: 15, y: 15 } });
    both.autoUpdate = false;
    await frame(cam, () => { drawAll(); both.draw(cam); both.draw(child); });
    both.update();
    both.position = { x: 1015, y: 15 };
    both.update();
    check('onCollision : entity dessinée par 2 caméras touche les éléments des deux', hits.some(h => h[0] === 'visible' && h[1] === both) && hits.some(h => h[0] === 'child' && h[1] === both), JSON.stringify(hits.map(h => h[0])));
    // Entity not drawn anymore by the child camera -> forgotten after one frame
    hits.length = 0;
    await frame(cam, drawAll);
    await frame(cam, drawAll);
    both.update();
    check('onCollision : caméra oubliée quand elle ne dessine plus l\'entity', !hits.some(h => h[1] === both), JSON.stringify(hits.map(h => h[0])));
    // Entity never drawn -> no element collision
    hits.length = 0;
    const never = Entity.create({ sprite: rectSprite(10, 10), physic: true, position: { x: 15, y: 15 } });
    never.update();
    check('onCollision : entity jamais dessinée sans contact', hits.length === 0);
    // Manual update (autoUpdate false) uses the visible lists of the last frame
    hits.length = 0;
    player.autoUpdate = false;
    player.position = { x: 15, y: 15 };
    player.update();
    check('onCollision : update manuel', hits.filter(h => h[0] === 'visible').length === 1);
    // Destroyed during the frame: no more collision
    hits.length = 0;
    visible.destroy();
    player.update();
    check('onCollision : élément détruit ignoré', hits.length === 0);
    // Invalid callback
    let threw = false;
    try { noCb.onCollision = 42; } catch { threw = true; }
    check('onCollision : callback invalide refusé', threw);
    cam.deleteCamera(cam); cam.deleteCamera(child);
});

// ---------------------------------------------------------------- Mobile tap: click without a previous pointermove
await test('tap mobile', async () => {
    const cam = Camera.create({ canvas: makeCanvas(400, 150, 'tap mobile'), dimensions: { width: 400, height: 150 }, backgroundColor: '#222' });
    const btn = Button.create({ value: 'tap', dimensions: { width: 100, height: 40 }, position: { x: 50, y: 50 } });
    let clicks = 0, actived = 0;
    btn.onClick = () => clicks++;
    btn.onPress = () => actived++;
    const r = cam.canvas.getBoundingClientRect();
    const at = (x, y, extra = {}) => ({ clientX: r.left + x, clientY: r.top + y, bubbles: true, ...extra });
    // Mouse elsewhere, frame drawn: the button is not hovered
    document.dispatchEvent(new PointerEvent('pointermove', at(350, 130)));
    await frame(cam, () => btn.draw(cam));
    check('tap : bouton non survolé avant le tap', !btn.mouseOver);
    // Touch tap sequence, without pointermove nor frame between the events
    const tap = (x, y) => {
        cam.canvas.dispatchEvent(new PointerEvent('pointerdown', at(x, y, { pointerType: 'touch' })));
        cam.canvas.dispatchEvent(new PointerEvent('pointerup', at(x, y, { pointerType: 'touch' })));
        document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        cam.canvas.dispatchEvent(new MouseEvent('mousedown', at(x, y)));
        cam.canvas.dispatchEvent(new MouseEvent('mouseup', at(x, y)));
        cam.canvas.dispatchEvent(new MouseEvent('click', at(x, y)));
    };
    tap(90, 70);
    check('tap : position caméra mise à jour par pointerdown', cam.cameraMousePosition.x === 90 && cam.cameraMousePosition.y === 70, JSON.stringify(cam.cameraMousePosition));
    check('tap : onPress appelé', actived === 1, String(actived));
    check('tap : onClick appelé', clicks === 1, String(clicks));
    // Tap outside the button: no click
    tap(350, 130);
    check('tap hors bouton : onClick non appelé', clicks === 1, String(clicks));
    // Button not drawn for several frames: the tap must not trigger it
    await frame(cam); await frame(cam);
    tap(90, 70);
    check('tap : bouton non dessiné ignoré', clicks === 1, String(clicks));
    btn.destroy();
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- create({options}) API
// Capture the console warnings logged during fn()
async function warnings(fn) {
    const logged = [], original = console.warn;
    console.warn = (...args) => logged.push(args.join(' '));
    try { await fn(); } finally { console.warn = original; }
    return logged;
}
await test('create api', async () => {
    // Camera: options, callbacks, name, targetFPS in frames per second, child camera inheriting the parent FPS
    const c = makeCanvas(300, 100, 'create api');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 100 }, targetFPS: 30, name: 'main', onUpdate: () => {} });
    check('Camera.create : targetFPS en images/s', cam.targetFPS === 30 && Math.abs(cam._frameDuration - 1000 / 30) < 1e-9, `${cam.targetFPS} ${cam._frameDuration}`);
    check('Camera.create : name', cam.name === 'main');
    const child = Camera.create({ parent: cam, position: { x: 10, y: 10 }, dimensions: { width: 50, height: 50 } });
    check('Camera.create : enfant hérite du targetFPS du parent', child.targetFPS === 30);
    let threw = false;
    try { Camera.create({ parent: cam, position: { x: 280, y: 0 }, dimensions: { width: 50, height: 50 } }); } catch { threw = true; }
    check('Camera.create : enfant hors du parent refusé', threw);
    let w = await warnings(() => Camera.create({ canvas: c, dimension: { width: 10, height: 10 } }));
    check('Camera.create : option inconnue signalée', w.some(m => m.includes('unknown option "dimension"')), w.join('|'));

    // Sprite
    const sp = Sprite.create({ dimensions: { width: 12, height: 8 }, name: 'block' });
    check('Sprite.create : dimensions', sp.width === 12 && sp.height === 8 && sp.dimensions.height === 8 && sp.name === 'block');
    threw = false;
    try { Sprite.create({}); } catch { threw = true; }
    check('Sprite.create : dimensions obligatoires', threw);
    const loaded = await Sprite.load({ src: c.toDataURL(), name: 'img' });
    check('Sprite.load({src})', loaded.imageLoaded && loaded.width === 300 && loaded.name === 'img');

    // GameElement / Entity
    const el = GameElement.create({ sprite: sp, flippedX: true, name: 'ground' });
    check('GameElement.create : flippedX + name', el.flippedX === true && el.flippedY === false && el.name === 'ground');
    const en = Entity.create({ sprite: sp, autoUpdate: false, flippedY: true, name: 'player' }, [{ hp: 3 }]);
    check('Entity.create : autoUpdate + flippedY + name + assigns', en.autoUpdate === false && en.flippedY === true && en.name === 'player' && en.hp === 3);
    w = await warnings(() => Entity.create({ sprite: sp, positon: { x: 1, y: 1 } }));
    check('Entity.create : option inconnue signalée', w.some(m => m.includes('unknown option "positon"')), w.join('|'));

    // Scene.get(name)
    const scene = Scene.create({ name: 'level' });
    scene.add(el); scene.add(en);
    check('Scene.create : name', scene.name === 'level');
    check('Scene.get : objet trouvé par son nom', scene.get('player') === en && scene.get('ground') === el);
    check('Scene.get : nom absent -> null', scene.get('nobody') === null && scene.get(null) === null);
    threw = false;
    try { el.name = 42; } catch { threw = true; }
    check('name : non string refusé', threw);

    // Button: default style, overrides, callbacks
    let clicked = 0;
    const btn = Button.create({ value: 'ok', dimensions: { width: 80, height: 30 }, backgroundColor: 'blue', onClick: () => clicked++, name: 'ok' });
    check('Button.create : style par défaut conservé', btn.hoverStyle.backgroundColor === 'darkGrey' && btn.border.color === 'black');
    check('Button.create : option qui remplace le défaut', btn.backgroundColor === 'blue');
    check('Button.create : dimensions + callback + name', btn.dimensions.width === 80 && typeof btn.onClick === 'function' && btn.name === 'ok');
    btn.destroy();

    // Text
    const t = Text.create({ value: '${wave hello}', dimensions: { width: 100, height: 40 }, color: 'red', lineHeight: 6, amplitude: 9, name: 'title' });
    check('Text.create : options', t.color === 'red' && t.lineHeight === 6 && t.dimensions.width === 100 && t.name === 'title' && t.effects);

    // ParticleEmitter: seconds
    const em = ParticleEmitter.create({ position: { x: 5, y: 6 }, lifetime: { min: 0.5, max: 1 }, emissionDuration: 0.25, angleRange: { min: 0, max: 360 }, name: 'sparks' });
    check('ParticleEmitter.create : position', em.x === 5 && em.y === 6 && em.position.y === 6);
    check('ParticleEmitter.create : secondes', em.lifetime.max === 1 && em.emissionDuration === 0.25);
    check('ParticleEmitter.clone : copie des options', em.clone().lifetime.min === 0.5 && em.clone().angleRange.max === 360);

    // Transition
    let last = null, ended = false;
    Transition.create({ from: 10, to: 20, duration: 0.05, onUpdate: (v) => last = v, onEnd: () => ended = true });
    await sleep(200);
    check('Transition.create({from,to}) : valeur finale + onEnd', last === 20 && ended, `${last} ${ended}`);
    cam.deleteCamera(cam); cam.deleteCamera(child);
});

// ---------------------------------------------------------------- Deprecated API still working
await test('deprecated api', async () => {
    const c = makeCanvas(200, 100, 'ancienne api');
    let parent, child, sp, btn, em, last = null;
    const w = await warnings(async () => {
        parent = new Camera({ canvas: c, dimensions: { width: 200, height: 100 } }, 50);
        child = Camera.createChildCamera(parent, { x: 0, y: 0 }, { width: 50, height: 50 });
        child.onMouseMouve = () => {};
        sp = Sprite.create(10, 20, false);
        btn = Button.create('old', { width: 60, height: 20 }, { x: 1, y: 2 });
        btn.onActived = () => {};
        em = new ParticleEmitter(1, 2);
        em.particleLifetime = { min: 500, max: 1500 };
        em.particleEmitterAngleRange = { rangeMin: 10, rangeMax: 20 };
        Transition.create([0, 5, 'linear', (v) => last = v, 0.05]);
        await sleep(150);
    });
    check('ancien : new Camera(options, fps)', parent.targetFPS === 50);
    check('ancien : createChildCamera', child.targetFPS === 50 && typeof child.onMouseMove === 'function');
    check('ancien : Sprite.create(w, h)', sp.width === 10 && sp.height === 20);
    check('ancien : Button.create(value, dimension, position)', btn.dimensions.width === 60 && btn.dimension.width === 60 && btn.position.y === 2 && typeof btn.onPress === 'function');
    check('ancien : particleLifetime en ms converti en s', em.lifetime.min === 0.5 && em.lifetime.max === 1.5 && em.particleLifetime.max === 1500);
    check('ancien : particleEmitterAngleRange {rangeMin, rangeMax}', em.angleRange.min === 10 && em.particleEmitterAngleRange.rangeMax === 20);
    check('ancien : Transition.create([...])', last === 5, String(last));
    check('ancien : avertissements de dépréciation', w.filter(m => m.includes('Deprecated')).length >= 8, w.join('|'));
    btn.destroy();
    parent.deleteCamera(parent); parent.deleteCamera(child);
});

// ---------------------------------------------------------------- Button text color (base, hover, active)
await test('button color', async () => {
    const cam = Camera.create({ canvas: makeCanvas(300, 100, 'couleur du texte du bouton'), dimensions: { width: 300, height: 100 }, backgroundColor: '#fff' });
    const btn = Button.create({
        value: 'MMMM', dimensions: { width: 200, height: 60 }, position: { x: 10, y: 10 },
        font: 'bold 40px arial', textBaseline: 'top', backgroundColor: 'white', border: null,
        hoverStyle: { backgroundColor: 'white' }, activeStyle: { backgroundColor: 'white', color: 'lime' },
        color: 'red',
    });
    // Count the pixels of the button area matching a color
    const count = (rgb) => {
        const d = cam.canvas.getContext('2d').getImageData(10, 10, 200, 60).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4)
            if (Math.abs(d[i] - rgb[0]) < 10 && Math.abs(d[i + 1] - rgb[1]) < 10 && Math.abs(d[i + 2] - rgb[2]) < 10) n++;
        return n;
    };
    const r = cam.canvas.getBoundingClientRect();
    const move = (x, y) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + x, clientY: r.top + y }));
    move(290, 95);
    await frame(cam, () => btn.draw(cam));
    check('couleur : Button.create({color}) appliquée au texte', count([255, 0, 0]) > 50, String(count([255, 0, 0])));
    btn.hoverStyle = { backgroundColor: 'white', color: 'blue' };
    move(100, 40);
    await frame(cam, () => btn.draw(cam));
    check('couleur : hoverStyle.color appliquée', count([0, 0, 255]) > 50 && count([255, 0, 0]) === 0);
    document.dispatchEvent(new MouseEvent('mousedown'));
    await frame(cam, () => btn.draw(cam));
    check('couleur : activeStyle.color appliquée', count([0, 255, 0]) > 50 && count([0, 0, 255]) === 0);
    document.dispatchEvent(new MouseEvent('mouseup'));
    await frame(cam, () => btn.draw(cam));
    check('couleur : retour à hoverStyle après le clic', count([0, 0, 255]) > 50 && count([0, 255, 0]) === 0);
    move(290, 95);
    await frame(cam, () => btn.draw(cam));
    check('couleur : couleur de base rétablie en quittant le survol', count([255, 0, 0]) > 50 && count([0, 0, 255]) === 0);
    btn.color = 'black';
    await frame(cam, () => btn.draw(cam));
    check('couleur : setter color', count([0, 0, 0]) > 50 && count([255, 0, 0]) === 0);
    btn.destroy();
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- TextArea (letter by letter display)
await test('textArea', async () => {
    const cam = Camera.create({ canvas: makeCanvas(400, 120, 'textArea'), dimensions: { width: 400, height: 120 }, backgroundColor: '#fff' });
    // Pixels of the area (x0..x1) matching a color
    const count = (rgb, x0 = 0, x1 = 400) => {
        const d = cam.canvas.getContext('2d').getImageData(x0, 0, x1 - x0, 120).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4)
            if (Math.abs(d[i] - rgb[0]) < 60 && Math.abs(d[i + 1] - rgb[1]) < 60 && Math.abs(d[i + 2] - rgb[2]) < 60) n++;
        return n;
    };
    // Leftmost column holding a dark pixel
    const leftmost = () => {
        const d = cam.canvas.getContext('2d').getImageData(0, 0, 400, 120).data;
        let min = Infinity;
        for (let i = 0; i < d.length; i += 4)
            if (d[i] < 100 && d[i + 1] < 100 && d[i + 2] < 100) min = Math.min(min, (i / 4) % 400);
        return min;
    };
    const draw = async (ta, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => ta.draw(cam)); };

    // Default style: nothing but the text
    let ta = TextArea.create({ value: 'MMMM MMMM', dimensions: { width: 380, height: 100 }, position: { x: 10, y: 10 }, font: 'bold 40px arial' });
    check('textArea : style par défaut (pas de fond, bordure, hover, active)',
        ta.backgroundColor === 'transparent' && ta.border === null && ta.hoverStyle === null && ta.activeStyle === null);
    await draw(ta);
    check('textArea : fond transparent', eq(px(cam.canvas, 395, 115), WHITE) && eq(px(cam.canvas, 12, 105), WHITE));
    const full = count([0, 0, 0]);
    check('textArea : texte affiché d\'un coup par défaut', full > 200 && ta.revealed && !ta.letterByLetter, String(full));
    ta.destroy();

    // Letter by letter, 2 frames per letter
    ta = TextArea.create({ value: 'MMMM MMMM', dimensions: { width: 380, height: 100 }, position: { x: 10, y: 10 }, font: 'bold 40px arial',
        letterByLetter: true, framesPerLetter: 2 });
    await draw(ta);
    check('textArea : rien au premier frame', count([0, 0, 0]) === 0 && !ta.revealed);
    await draw(ta, 4);   // 5 frames: 2 letters
    const two = count([0, 0, 0]);
    check('textArea : 2 lettres après 5 frames', two > 0 && two < full / 3 && count([0, 0, 0], 130, 400) === 0, String(two));
    await draw(ta, 20);
    check('textArea : texte complet à la fin, même rendu', ta.revealed && Math.abs(count([0, 0, 0]) - full) < 10, String(count([0, 0, 0])));
    ta.value = 'MM';
    check('textArea : une nouvelle valeur recommence l\'apparition', !ta.revealed);
    ta.revealAll();
    await draw(ta);
    check('textArea : revealAll', ta.revealed && count([0, 0, 0]) > 0);
    ta.destroy();

    // Centered text: the partial text starts where the full text starts
    ta = TextArea.create({ value: 'MMMM', dimensions: { width: 380, height: 100 }, position: { x: 10, y: 10 }, font: 'bold 40px arial', textAlign: 'center' });
    await draw(ta);
    const fullLeft = leftmost();
    ta.letterByLetter = true;
    await draw(ta, 2);
    check('textArea : centré, la ligne partielle ne bouge pas', count([0, 0, 0]) > 0 && Math.abs(leftmost() - fullLeft) <= 1, `${leftmost()} / ${fullLeft}`);
    ta.destroy();

    // Effects: colored word revealed letter by letter, before the black one
    ta = TextArea.create({ value: '${red MM} MM', dimensions: { width: 380, height: 100 }, position: { x: 10, y: 10 }, font: 'bold 40px arial',
        letterByLetter: true });
    await draw(ta, 2);
    check('textArea : effet couleur révélé lettre par lettre', count([255, 0, 0]) > 0 && count([0, 0, 0]) === 0);
    await draw(ta, 10);
    check('textArea : effet puis texte normal', count([255, 0, 0]) > 0 && count([0, 0, 0]) > 0 && ta.revealed);
    ta.destroy();

    // Standalone Text with the same options
    const t = Text.create({ value: 'abc', dimensions: { width: 100, height: 40 }, letterByLetter: true, framesPerLetter: 3 });
    for (let i = 0; i < 8; i++) t._update();
    check('Text : letterByLetter / framesPerLetter', !t.revealed && t.framesPerLetter === 3);
    t._update();
    check('Text : révélé après 9 appels', t.revealed);
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Gadget padding
await test('padding', async () => {
    const cam = Camera.create({ canvas: makeCanvas(400, 120, 'padding'), dimensions: { width: 400, height: 120 }, backgroundColor: '#fff' });
    // Dark pixels in a rectangle of the camera
    const dark = (x0, y0, w, h) => {
        const d = cam.canvas.getContext('2d').getImageData(x0, y0, w, h).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 1] < 100 && d[i + 2] < 100) n++;
        return n;
    };
    const ta = TextArea.create({ value: 'MMMM MMMM MMMM', dimensions: { width: 300, height: 100 }, position: { x: 10, y: 10 },
        font: 'bold 30px arial', padding: 20 });
    await frame(cam, () => ta.draw(cam));
    check('padding : texte décalé (rien dans la marge gauche / haute)', dark(10, 10, 20, 100) === 0 && dark(10, 10, 300, 20) === 0 && dark(30, 30, 260, 60) > 100);
    check('padding : texte dimensionné à l\'intérieur', ta._text.width === 260 && ta._text.height === 60);
    ta.padding = [5, 10];
    check('padding : [vertical, horizontal]', JSON.stringify(ta.padding) === '{"top":5,"right":10,"bottom":5,"left":10}' && ta._text.width === 280 && ta._text.height === 90);
    ta.padding = [1, 2, 3, 4];
    check('padding : [top, right, bottom, left]', JSON.stringify(ta.padding) === '{"top":1,"right":2,"bottom":3,"left":4}');
    let errors = 0;
    for (const bad of [-1, [1, 2, 3], 'big', [1, 'a']]) { try { ta.padding = bad; } catch { errors++; } }
    check('padding : valeurs invalides refusées', errors === 4, String(errors));
    ta.dimensions = { width: 200, height: 50 };
    check('padding : dimensions redimensionne le texte', ta._text.width === 194 && ta._text.height === 46);
    ta.padding = 200;
    await frame(cam, () => ta.draw(cam));
    check('padding : plus grand que le gadget, pas d\'erreur', ta._text.width === 0);
    const btn = Button.create({ value: 'ok', dimensions: { width: 80, height: 30 }, padding: [4, 8] });
    check('Button.create({padding})', btn.padding.left === 8 && btn._text.width === 64);
    ta.destroy(); btn.destroy();
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Text line breaks (\n) and words wider than the text
await test('text lines', async () => {
    // Bands of rows holding drawn pixels in a text canvas: [[top, bottom], ...]
    const bands = (text) => {
        const { width, height } = text.canvas;
        const d = text.ctx.getImageData(0, 0, width, height).data;
        const result = [];
        let start = -1;
        for (let y = 0; y <= height; y++) {
            let ink = false;
            if (y < height) for (let x = 0; x < width && !ink; x++) ink = d[(y * width + x) * 4 + 3] > 100;
            if (ink && start < 0) start = y;
            if (!ink && start >= 0) { result.push([start, y - 1]); start = -1; }
        }
        return result;
    };
    const make = (value, extra = {}) => Text.create({ value, dimensions: { width: 300, height: 200 }, font: '30px arial', ...extra });

    const one = make('AA BB');
    const two = make('AA\nBB');
    check('\\n : retour à la ligne', bands(one).length === 1 && bands(two).length === 2, JSON.stringify(bands(two)));
    check('\\n : non affiché, rendu au getter', two.value === 'AA\nBB' && make('AA\r\nBB').value === 'AA\nBB');
    const empty = make('AA\n\nBB');
    check('\\n\\n : ligne vide', bands(empty).length === 2 && bands(empty)[1][0] > bands(two)[1][0] + 20, JSON.stringify(bands(empty)));
    const effect = make('${red AA}\nBB CC', { color: 'black' });
    const d = effect.ctx.getImageData(0, 0, 300, 200).data;
    let redTop = 300, blackTop = 300;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const y = Math.floor(i / 4 / 300);
        if (d[i] > 200 && d[i + 1] < 60) redTop = Math.min(redTop, y);
        else if (d[i] < 60) blackTop = Math.min(blackTop, y);
    }
    check('\\n : avec un effet couleur', redTop < blackTop - 20 && effect.value === 'AA\nBB CC', `${redTop} / ${blackTop}`);
    const reveal = make('AB\nCD', { letterByLetter: true });
    for (let i = 0; i < 4; i++) reveal._update();
    check('\\n : lettre par lettre (le \\n ne compte pas)', reveal.revealed && bands(reveal).length === 2);

    // A word wider than the text: alone on its line, overflowing, no infinite loop
    const narrow = Text.create({ value: 'a MMMMMMMMMM b', dimensions: { width: 60, height: 200 }, font: '30px arial' });
    check('mot trop long : seul sur sa ligne', bands(narrow).length === 3, JSON.stringify(bands(narrow)));
});

window.__results = results;
window.__done = true;
