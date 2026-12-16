import { Camera, Sprite, Entity, Button, TextArea, Transition, Scene, GameElement, ParticleEmitter, Text, Project, TileMap, Sound, Font, Input, Light, Time, Save, Gadget, Path } from "../jsge.js";
import JSGE from "../jsge.js";
import { Gadget as GadgetModule } from "../classes/gadget.js";
import { SpatialGrid } from "../classes/spatialGrid.js";
import { Bezier } from "../classes/bezier.js";

const results = [];
window.__results = results; // Filled as the tests run (the runner shows the last one when the suite does not end)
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

// ---------------------------------------------------------------- Light objects in the scenes, night of the camera
await test('light objects', async () => {
    const c = makeCanvas(400, 200, 'lumières : objets Light, nuit de la caméra');
    const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 200 }, backgroundColor: '#fff', light: { color: 'rgb(0, 0, 0)', zOrder: 5 } });
    const scene = Scene.create({ camera: cam });
    const lamp = Light.create({ name: 'lamp', position: { x: 100, y: 100 }, radius: 40 });
    scene.add(lamp, 50); // Above the night: given to the light engine anyway
    const draw = () => frame(cam, () => scene.draw());
    await draw();
    check('lumière : trou dans la nuit, nuit ailleurs', eq(px(c, 100, 100), WHITE) && eq(px(c, 130, 100), WHITE) && eq(px(c, 150, 100), BLACK) && eq(px(c, 300, 100), BLACK),
        JSON.stringify([px(c, 100, 100), px(c, 150, 100)]));
    check('lumière : option de la caméra', JSON.stringify(cam.light) === '{"color":"rgb(0, 0, 0)","zOrder":5}' &&
        JSON.stringify(cam.toJSON().light) === '{"color":"rgb(0, 0, 0)","zOrder":5}' && Camera.create({ canvas: c, light: {} }).light.color === 'rgba(0, 0, 0, 0.85)');
    // Moved: drawn at its new place on the next frame
    lamp.position.x = 300;
    await draw();
    check('lumière : déplacée', eq(px(c, 300, 100), WHITE) && eq(px(c, 100, 100), BLACK));
    // Cone: 90 degrees toward the right, then toward the left
    lamp.angleRange = 90; lamp.radius = 60;
    await draw();
    const right = eq(px(c, 340, 100), WHITE) && eq(px(c, 260, 100), BLACK) && eq(px(c, 300, 140), BLACK);
    lamp.direction = 180;
    await draw();
    check('lumière : cône (direction 0 puis 180)', right && eq(px(c, 260, 100), WHITE) && eq(px(c, 340, 100), BLACK));
    // Tint and softness
    lamp.angleRange = 360; lamp.color = 'rgba(255, 0, 0, 0.5)';
    await draw();
    const tinted = px(c, 300, 100);
    lamp.color = null; lamp.softness = 0.5;
    await draw();
    const soft = px(c, 300 + 54, 100), center = px(c, 300, 100);
    check('lumière : teinte, bord adouci', tinted[0] === 255 && Math.abs(tinted[1] - 128) <= 3 && eq(center, WHITE) && soft[0] > 20 && soft[0] < 90,
        JSON.stringify([tinted, soft]));
    lamp.gradient = [[0, 'rgba(0, 0, 255, 0.5)'], [1, 'rgba(0, 0, 255, 0)']]; lamp.softness = 0;
    await draw();
    const blue = px(c, 300, 100);
    check('lumière : dégradé', blue[2] === 255 && Math.abs(blue[0] - 128) <= 3, JSON.stringify(blue));
    lamp.gradient = null;
    // Off, behaviour, destroyed
    lamp.visible = false;
    await draw();
    const off = eq(px(c, 300, 100), BLACK);
    lamp.visible = true;
    let calls = 0;
    lamp.onUpdate = (light) => { calls++; light.radius = 20; };
    await draw();
    check('lumière : éteinte (visible), onUpdate', off && calls === 1 && eq(px(c, 300, 100), WHITE) && eq(px(c, 330, 100), BLACK));
    lamp.onUpdate = null;
    lamp.destroy();
    await draw();
    check('lumière : détruite', scene.get('lamp') === null && eq(px(c, 300, 100), BLACK));

    // Anchored to an entity: follows it, the cone turns with its flip
    const hero = Entity.create({ name: 'hero', sprite: rectSprite(20, 20, 'red'), position: { x: 100, y: 90 } });
    const torch = Light.create({ radius: 50, angleRange: 60, direction: 0, anchor: { to: hero, offset: { x: 20, y: 10 } } });
    scene.add(hero, 1); scene.add(torch, 2);
    await draw();
    const ahead = eq(px(c, 160, 100), WHITE) && torch.position.x === 120;
    hero.flippedX = true;
    await draw();
    check('lumière ancrée : suit l\'entité, cône retourné avec elle', ahead && torch.worldDirection === 180 && torch.position.x === 100 &&
        eq(px(c, 60, 100), WHITE) && eq(px(c, 160, 100), BLACK), JSON.stringify([torch.position, torch.worldDirection]));
    hero.destroy();
    check('lumière ancrée : détruite avec l\'entité', scene._items.length === 0);

    // Camera without night: the lights are not drawn; night removed; resized camera
    const c2 = makeCanvas(100, 50, 'lumières : sans nuit');
    const day = Camera.create({ canvas: c2, dimensions: { width: 100, height: 50 }, backgroundColor: '#fff' });
    const daylight = Scene.create({ camera: day });
    daylight.add(Light.create({ position: { x: 50, y: 25 }, radius: 10, color: 'rgba(255, 0, 0, 1)' }));
    await frame(day, () => daylight.draw());
    const plain = eq(px(c2, 50, 25), WHITE) && day.light === null && !('light' in day.toJSON());
    day.light = { color: 'rgb(0, 0, 0)' };
    day.dimensions = { width: 100, height: 50 };
    await frame(day, () => daylight.draw());
    const nightPixels = [px(c2, 2, 2), px(c2, 98, 48), px(c2, 50, 25)];
    const night = eq(nightPixels[0], BLACK) && eq(nightPixels[1], BLACK) && eq(nightPixels[2], RED);
    day.light = null;
    await frame(day, () => daylight.draw());
    check('lumière : caméra sans nuit, nuit ajoutée puis retirée', plain && night && eq(px(c2, 2, 2), WHITE), JSON.stringify([plain, nightPixels, px(c2, 2, 2)]));
    day.deleteCamera(day);

    // Errors
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    check('lumière : valeurs invalides refusées', throws(() => Light.create({ radius: 0 })).includes('radius') && throws(() => Light.create({ angleRange: 400 })).includes('angleRange') &&
        throws(() => Light.create({ softness: 2 })).includes('softness') && throws(() => Light.create({ gradient: [[0, 'red']] })).includes('gradient') &&
        throws(() => Light.create({ color: 3 })).includes('color') && throws(() => Light.create({ position: { x: 1 } })).includes('position') &&
        throws(() => { cam.light = { color: 'red', size: 3 }; }).includes('size'));

    // JSON: only what differs, anchor by name, state, template; loaded back the same
    const json = Light.create({ position: { x: 5, y: 6 }, radius: 30, angleRange: 90, direction: 45, softness: 0.3, color: 'rgba(255, 200, 0, 0.3)' }, [{ flicker: 2 }]).toJSON();
    check('lumière : export', JSON.stringify(json) === '{"name":null,"position":{"x":5,"y":6},"radius":30,"color":"rgba(255, 200, 0, 0.3)","gradient":null,"angleRange":90,"direction":45,"softness":0.3,"shadows":false,"blockedAt":1,"penetration":4,"visible":true,"assigns":{"flicker":2}}',
        JSON.stringify(json));
    const copy = Light.create({ radius: 30, anchor: { to: hero } }, [{ flicker: { n: 1 } }]);
    const twin = copy.clone({ position: { x: 1, y: 2 } });
    check('lumière : clone (ancre, état copié)', twin.radius === 30 && twin.anchor.to === hero && twin.flicker.n === 1 && twin.flicker !== copy.flicker && twin.position.x === 1);
    const c3 = makeCanvas(60, 40, 'lumières : projet');
    const pcam = Camera.create({ canvas: c3, name: 'main', dimensions: { width: 60, height: 40 }, light: { color: 'rgb(0, 0, 0)' } });
    const pscene = Scene.create({ name: 'level', camera: pcam });
    const player = Entity.create({ name: 'player', sprite: rectSprite(10, 10, 'blue'), position: { x: 10, y: 10 } });
    pscene.add(player);
    pscene.add(Light.create({ name: 'aura', radius: 15, softness: 0.5, anchor: { to: player, offset: { x: 5, y: 5 } } }, [{ base: 15 }]), 3);
    const projectJSON = Project.create({ scenes: [pscene], templates: [{ name: 'torch', type: 'Light', radius: 25, color: 'rgba(255, 150, 0, 0.3)' }] }).toJSON();
    const lightJSON = projectJSON.scenes[0].objects[1];
    check('lumière : projet exporté', JSON.stringify(projectJSON.cameras[0].light) === '{"color":"rgb(0, 0, 0)","zOrder":999}' &&
        JSON.stringify(lightJSON) === '{"type":"Light","zOrder":3,"name":"aura","radius":15,"softness":0.5,"assigns":{"base":15},"anchor":{"to":"player","offset":{"x":5,"y":5}}}',
        JSON.stringify(lightJSON));
    pcam.deleteCamera(pcam);
    projectJSON.scenes[0].objects.push({ type: 'Light', template: 'torch', name: 'wall', position: { x: 40, y: 20 } });
    const loaded = await Project.load(projectJSON, { canvas: c3 });
    const aura = loaded.scene('level').get('aura'), wall = loaded.scene('level').get('wall');
    const again = loaded.toJSON();
    check('lumière : projet chargé (ancre, état, template)', aura instanceof Light && aura.anchor.to === loaded.scene('level').get('player') && aura.base === 15 &&
        wall.radius === 25 && wall.template === 'torch' && loaded.camera('main').light.zOrder === 999 &&
        JSON.stringify(again.scenes[0].objects.find((obj) => obj.name === 'wall')) === '{"template":"torch","name":"wall","position":{"x":40,"y":20}}',
        JSON.stringify(again.scenes[0].objects));
    const fromTemplate = loaded.fromTemplate('torch', { position: { x: 1, y: 1 } });
    check('lumière : fromTemplate', fromTemplate instanceof Light && fromTemplate.color === 'rgba(255, 150, 0, 0.3)');
    loaded.cameras.forEach((camera) => camera.deleteCamera(camera));
    cam.deleteCamera(cam);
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
    // The transitions move with the frames of the cameras (game clock)
    const cam = Camera.create({ canvas: makeCanvas(10, 10, 'transitions'), dimensions: { width: 10, height: 10 } });
    const frames = async (n) => { for (let i = 0; i < n; i++) await frame(cam); };
    let a = 0, b = 0, cc = 0;
    Transition.create({ from: 0, to: 1, onUpdate: () => a++, duration: 0.05 });
    Transition.create({ from: 0, to: 1, onUpdate: () => b++, duration: 0.3 });
    Transition.create({ from: 0, to: 1, timing: 'easeInBounce', onUpdate: () => cc++, duration: 0.3 });
    await frames(30);
    check('transition qui suit une transition finie non sautée (point 11)', b === cc && b > 5, `b=${b} c=${cc} a=${a}`);
    let inner = 0, outer = 0;
    Transition.create({ from: 0, to: 1, onUpdate: () => { outer++; }, duration: 0.1, onEnd: () => Transition.create({ from: 0, to: 1, onUpdate: () => inner++, duration: 0.1 }) });
    await frames(24);
    check('transition créée dans un endCallback', inner > 2, `inner=${inner}`);
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Game clock (Time): timers, pause, pauseMode
await test('game clock', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(200, 60, 'horloge de jeu (pause : haut figé, bas "always")');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 60 }, backgroundColor: '#000' });
    const frames = async (n, draw = () => {}) => { for (let i = 0; i < n; i++) await frame(cam, draw); };
    const dur = 1000 / 60;
    // Clock: one frame duration per game frame
    let now = Time.now, f = Time.frame;
    await frames(3);
    check('Time : now avance d’une durée de frame par frame', Math.abs((Time.now - now) * 1000 - 3 * dur) < 0.01 && Time.frame - f === 3 &&
        Math.abs(Time.delta * 1000 - dur) < 0.01, `${(Time.now - now) * 1000} ${Time.frame - f} ${Time.delta}`);
    // Two main cameras in the same display frame: one tick; the same camera again in the same display frame: a new tick
    const cam2 = Camera.create({ canvas: makeCanvas(10, 10, 'horloge 2'), dimensions: { width: 10, height: 10 } });
    const fast = Camera.create({ canvas: makeCanvas(10, 10, 'horloge rapide'), dimensions: { width: 10, height: 10 }, targetFPS: 1000 });
    await sleep(20);
    const ticks = await new Promise((resolve) => requestAnimationFrame(() => {
        const start = Time.frame;
        cam.clear(); cam.flipBuffer(); cam2.clear(); cam2.flipBuffer();
        const two = Time.frame - start;
        fast.clear(); fast.flipBuffer(); // Ticks again? No: a third camera of the same display frame
        const end = performance.now() + 3; while (performance.now() < end);
        fast.clear(); fast.flipBuffer(); // Second frame of the same camera: a new tick (loop not driven by requestAnimationFrame)
        resolve([two, Time.frame - start]);
    }));
    check('Time : une seule frame de jeu pour plusieurs caméras, une de plus pour la même caméra', ticks[0] === 1 && ticks[1] === 2, ticks.join());
    cam2.deleteCamera(cam2); fast.deleteCamera(fast);
    // Timers
    const calls = [];
    const once = Time.after(0.05, () => calls.push('after'));
    const every = Time.every(0.03, () => calls.push('every'));
    const cancelled = Time.after(0.01, () => calls.push('cancelled'));
    check('Time.cancel : vrai si le minuteur tournait', Time.cancel(cancelled) === true && Time.cancel(cancelled) === false);
    await frames(2);
    check('Time.after : pas avant son délai', calls.length === 1 && calls[0] === 'every', calls.join());
    await frames(2);
    check('Time.after / every : appelés au temps de jeu', calls.filter((x) => x === 'after').length === 1 && calls.filter((x) => x === 'every').length === 2, calls.join());
    await frames(6);
    check('Time.every : répété, after : une seule fois', calls.filter((x) => x === 'after').length === 1 && calls.filter((x) => x === 'every').length === 5 && !calls.includes('cancelled'), calls.join());
    Time.cancel(every);
    check('Time : valeurs refusées', throws(() => Time.after(-1, () => {})).includes('seconds') && throws(() => Time.every(0, () => {})).includes('seconds') &&
        throws(() => Time.after(1, 5)).includes('callback') && throws(() => Time.paused = 1).includes('paused') && Time.cancel(once) === false);
    // Transition: starts at its initial value at once
    let first = null;
    const id = Transition.create({ from: 3, to: 9, duration: 1, onUpdate: (v) => first ??= v });
    Transition.delete(id);
    check('Transition : valeur initiale dès sa création', first === 3, String(first));
    check('Transition : realTime refusé si pas un booléen', throws(() => Transition.create({ from: 0, to: 1, realTime: 1 })).includes('realTime'));

    // Pause: what stops, what keeps running
    let sceneUpdates = 0, elementUpdates = 0, lightUpdates = 0, camUpdates = 0, menuUpdates = 0;
    cam.onUpdate = () => camUpdates++;
    const game = Scene.create({ onUpdate: () => sceneUpdates++ });
    const menu = Scene.create({ pauseMode: 'always', onUpdate: () => menuUpdates++ });
    const runner = Entity.create({ sprite: rectSprite(4, 4, 'red'), position: { x: 0, y: 5 }, velocity: { x: 2, y: 0 } });
    const free = Entity.create({ sprite: rectSprite(4, 4, 'blue'), position: { x: 0, y: 30 }, velocity: { x: 2, y: 0 } });
    const element = GameElement.create({ sprite: rectSprite(2, 2), position: { x: 190, y: 50 }, onUpdate: () => elementUpdates++ });
    const light = Light.create({ position: { x: 0, y: 0 }, onUpdate: () => lightUpdates++ });
    const sparks = ParticleEmitter.create({ position: { x: 20, y: 15 }, dimensions: { width: 2, height: 2 }, speed: { min: 3, max: 3 }, angleRange: { min: 0, max: 0 },
        direction: { x: 0, y: 0 }, colorRange: { startColor: '#ffffff', endColor: '#ffffff' }, lifetime: { min: 10, max: 10 }, emissionRate: 100, emissionDuration: 0 });
    game.addArray([runner, element, light, sparks]);
    menu.add(free);
    const draw = () => { game.draw(cam); menu.draw(cam); };
    sparks.startEmission();
    await frames(1, draw);
    sparks.stopEmission(); // One particle
    await frames(2, draw);
    let tween = null, realTween = null, timer = 0;
    Transition.create({ from: 0, to: 100, duration: 10, onUpdate: (v) => tween = v });
    Transition.create({ from: 0, to: 100, duration: 10, realTime: true, onUpdate: (v) => realTween = v });
    Time.after(0.02, () => timer++);
    const lit = (y) => { for (let x = 199; x >= 0; x--) if (px(c, x, y)[0] > 40) return x; return -1; };
    const before = { runner: runner.position.x, free: free.position.x, spark: lit(16), scene: sceneUpdates, element: elementUpdates, light: lightUpdates,
        cam: camUpdates, menu: menuUpdates, now: Time.now, frame: Time.frame, tween, realTween };
    Time.pause();
    await frames(4, draw);
    check('pause : Time.now, frame et delta arrêtés', Time.paused && Time.now === before.now && Time.frame === before.frame && Time.delta === 0);
    check('pause : entité d’une scène "pause" figée', runner.position.x === before.runner, `${before.runner} -> ${runner.position.x}`);
    check('pause : entité d’une scène "always" continue', free.position.x === before.free + 8, `${before.free} -> ${free.position.x}`);
    check('pause : onUpdate de la scène, GameElement, Light arrêtés', sceneUpdates === before.scene && elementUpdates === before.element && lightUpdates === before.light,
        `${sceneUpdates - before.scene} ${elementUpdates - before.element} ${lightUpdates - before.light}`);
    check('pause : onUpdate de la caméra et de la scène "always" continuent', camUpdates === before.cam + 4 && menuUpdates === before.menu + 4,
        `${camUpdates - before.cam} ${menuUpdates - before.menu}`);
    check('pause : particules dessinées, figées', lit(16) === before.spark && before.spark > 20, `${before.spark} -> ${lit(16)}`);
    check('pause : transition et minuteur arrêtés, transition realTime continue', tween === before.tween && timer === 0 && realTween > before.realTween,
        `${before.tween} -> ${tween}, timer ${timer}, real ${before.realTween} -> ${realTween}`);
    check('pause : objets toujours dessinés', px(c, Math.round(runner.position.x) + 1, 6)[0] > 200, px(c, Math.round(runner.position.x) + 1, 6));
    Time.resume();
    await frames(2, draw);
    check('reprise : tout repart', runner.position.x === before.runner + 4 && lit(16) === before.spark + 6 && sceneUpdates === before.scene + 2 && tween > before.tween && timer === 1,
        `${runner.position.x - before.runner} ${lit(16) - before.spark} ${sceneUpdates - before.scene} ${tween} ${timer}`);
    // Entity drawn directly (no Scene object): paused with the game
    const direct = Entity.create({ sprite: rectSprite(2, 2), position: { x: 0, y: 40 }, velocity: { x: 1, y: 0 } });
    Time.paused = true;
    await frames(2, () => direct.draw(cam));
    Time.paused = false;
    check('pause : entité dessinée directement figée', direct.position.x === 0, String(direct.position.x));

    // pauseMode: option, export
    check('Scene pauseMode : défaut, valeurs refusées', Scene.create().pauseMode === 'pause' && throws(() => Scene.create({ pauseMode: 'never' })).includes('pauseMode'));
    const project = Project.create({ scenes: [Scene.create({ name: 'play' }), Scene.create({ name: 'hud', pauseMode: 'always' })] });
    const json = project.toJSON();
    check('Project.toJSON : pauseMode "pause" omis, "always" gardé', !('pauseMode' in json.scenes[0]) && json.scenes[1].pauseMode === 'always', JSON.stringify(json.scenes.map((s) => s.pauseMode)));
    const loaded = await Project.load(json, { canvas: makeCanvas(10, 10, 'horloge projet') });
    check('Project.load : pauseMode relu', loaded.scenes[0].pauseMode === 'pause' && loaded.scenes[1].pauseMode === 'always');
    let threw = '';
    try { cam.onUpdate = null; } catch (e) { threw = e.message; }
    check('Camera.onUpdate = null : accepté, plus appelé', !threw && cam.onUpdate === null, threw);
    let post = 0, moved = 0;
    cam.postProcess = () => post++;
    cam.onMouseMove = () => moved++;
    try { cam.postProcess = null; cam.onMouseMove = null; } catch (e) { threw = e.message; }
    check('Camera.postProcess / onMouseMove = null : acceptés', !threw && cam.postProcess === null && cam.onMouseMove === null, threw);
    let refused = 0;
    for (const key of ['onUpdate', 'postProcess', 'onMouseMove']) { try { cam[key] = 5; } catch { refused++; } }
    check('Camera callbacks : autre chose qu’une fonction ou null refusé', refused === 3);
    const camCalls = camUpdates;
    await frames(1);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: c.getBoundingClientRect().left + 5, clientY: c.getBoundingClientRect().top + 5 }));
    check('Camera.onUpdate null : la frame tourne sans lui (postProcess, onMouseMove null aussi)', camUpdates === camCalls && post === 0 && moved === 0);
    cam.deleteCamera(cam);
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

// ---------------------------------------------------------------- Particle tail (trail through the last positions)
await test('particle tail', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const em = ParticleEmitter.create({ tail: {} });
    check('tail : défauts', JSON.stringify(em.tail) === '{"length":8,"width":null,"fade":true}' && ParticleEmitter.create({}).tail === null, JSON.stringify(em.tail));
    em.tail = { length: 3, width: 1.5, fade: false };
    const copy = em.tail; copy.length = 99;
    check('tail : getter = copie', em.tail.length === 3);
    check('tail : valeurs refusées', throws(() => em.tail = { length: 0 }) && throws(() => em.tail = { length: 2.5 }) && throws(() => em.tail = { width: 0 }) &&
        throws(() => em.tail = { fade: 1 }) && throws(() => em.tail = { lenght: 3 }) && throws(() => em.tail = 5) && throws(() => em.tail = []) && em.tail.length === 3);
    check('tail : export, clone, aller-retour', JSON.stringify(em.toJSON().tail) === '{"length":3,"width":1.5,"fade":false}' &&
        JSON.stringify(em.clone().tail) === '{"length":3,"width":1.5,"fade":false}' && ParticleEmitter.create(em.toJSON()).tail.width === 1.5 &&
        ParticleEmitter.create({}).toJSON().tail === null);
    // Drawn: one white particle 2x2 going right at 3 px a frame on each row
    const c = makeCanvas(200, 60, 'traînée des particules (sans, pleine, fondue)');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 60 }, backgroundColor: '#000' });
    const make = (y, tail) => ParticleEmitter.create({ position: { x: 20, y }, dimensions: { width: 2, height: 2 }, speed: { min: 3, max: 3 }, angleRange: { min: 0, max: 0 },
        direction: { x: 0, y: 0 }, colorRange: { startColor: '#ffffff', endColor: '#ffffff' }, lifetime: { min: 10, max: 10 }, emissionRate: 100, emissionDuration: 0, tail });
    const emitters = [make(10, null), make(30, { length: 5, width: 2, fade: false }), make(50, { length: 5, width: 2 })];
    emitters.forEach((e) => e.startEmission());
    for (let i = 0; i < 10; i++) {
        await frame(cam, () => emitters.forEach((e) => e.draw(cam, 0)));
        if (i === 0) emitters.forEach((e) => e.stopEmission()); // One particle each
    }
    // Lit pixels of the middle row of each particle
    const lit = (y) => { const xs = []; for (let x = 0; x < 200; x++) if (px(c, x, y)[0] > 40) xs.push(x); return xs; };
    const plain = lit(11), full = lit(31), faded = lit(51);
    const span = (xs) => xs.length ? xs[xs.length - 1] - xs[0] : -1;
    check('tail : sans traînée, la particule seule', span(plain) >= 0 && span(plain) <= 2, plain.join());
    check('tail : traînée derrière la particule (5 positions de 3 px)', full.length && full[full.length - 1] === plain[plain.length - 1] && span(full) >= 15 && span(full) <= 18 &&
        full.length === span(full) + 1, full.join());
    const head = full[full.length - 1];
    check('tail : pleine = couleur de la particule', px(c, head - 13, 31)[0] > 240, px(c, head - 13, 31));
    check('tail : fondue, plus pâle vers sa fin', faded.length && px(c, head - 13, 51)[0] < px(c, head - 4, 51)[0] - 60 && px(c, head - 4, 51)[0] > 150,
        [px(c, head - 13, 51), px(c, head - 4, 51)].join(' | '));
    // tail removed: the particle alone again
    emitters[1].tail = null;
    await frame(cam, () => emitters.forEach((e) => e.draw(cam, 0)));
    check('tail : retirée à chaud', span(lit(31)) <= 2, lit(31).join());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- GameElement / Entity
await test('entity', async () => {
    const el = GameElement.create({ sprite: rectSprite(10, 10) }, [{ hp: 3 }]);
    check('GameElement.create avec assigns (point 2)', el.hp === 3);
    const warns = [];
    const ow = console.warn; console.warn = (...a) => { warns.push(a[0]); };
    const e = Entity.create({ sprite: rectSprite(10, 10), gravityAcceleration: 1 });
    e.update(); e.update();
    console.warn = ow;
    check('ancienne gravité : option signalée inconnue, aucune chute', warns.filter(w => String(w).includes('unknown option "gravityAcceleration')).length === 1 &&
        e.gravity === null && e.position.y === 0, JSON.stringify(warns));
    const falling = Entity.create({ sprite: rectSprite(10, 10), velocity: { x: 0, y: 3 } });
    falling.update(); falling.update();
    check('velocity.y appliquée sans gravité', falling.position.y === 6, falling.position.y);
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
    check('destroy : retiré de ses scènes', !el._inScene && other._inScene && !('displayedElement' in GameElement));
    el.destroy(); // second call must be harmless
    check('destroy : double appel sans erreur', true);
});

// ---------------------------------------------------------------- Element in several scenes
await test('element multi-scenes', async () => {
    const sA = Scene.create(), sB = Scene.create(), sC = Scene.create();
    const el = GameElement.create({ sprite: rectSprite(10, 10) });
    sA.add(el); sB.add(el);
    check('multi-scènes : dans une scène', el._inScene);
    sC.remove(el);
    check('multi-scènes : remove sur une scène qui ne le contient pas sans effet', el._inScene);
    sA.remove(el);
    check('multi-scènes : toujours présent tant que la scène B le contient', el._inScene);
    sB.remove(el);
    check('multi-scènes : retiré quand plus aucune scène ne le contient', !el._inScene);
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
    check('add en double : retiré après un seul remove', !el._inScene);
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
    // Hovered and clicked, then no longer drawn (another screen): a click elsewhere must not trigger it again
    document.dispatchEvent(new PointerEvent('pointermove', at(90, 70)));
    await frame(cam, () => btn.draw(cam));
    cam.canvas.dispatchEvent(new MouseEvent('click', at(90, 70)));
    check('clic : bouton survolé cliqué', clicks === 2 && btn.mouseOver, String(clicks));
    await frame(cam); await frame(cam); await frame(cam);
    document.dispatchEvent(new PointerEvent('pointermove', at(350, 130)));
    await frame(cam);
    cam.canvas.dispatchEvent(new MouseEvent('mousedown', at(350, 130)));
    cam.canvas.dispatchEvent(new MouseEvent('click', at(350, 130)));
    check('clic : bouton plus dessiné ne garde pas le survol', clicks === 2 && actived === 1 && !btn.mouseOver, `clicks=${clicks} actived=${actived}`);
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
    for (let i = 0; i < 6; i++) await frame(cam);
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
        for (let i = 0; i < 6; i++) await frame(parent);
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

// ---------------------------------------------------------------- Gadget exported by jsge.js (base class of Button, TextArea and custom gadgets)
await test('gadget export', async () => {
    check('Gadget exported by jsge.js', Gadget === GadgetModule && JSGE.Gadget === Gadget);
    check('Button and TextArea extend it', Button.prototype instanceof Gadget && TextArea.prototype instanceof Gadget);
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

// ---------------------------------------------------------------- Sprite animations option + Entity currentAnimation (import / export groundwork)
await test('options animations / currentAnimation', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Sheet of 4 columns x 1 row, 10x10 frames: red, blue, red, blue
    const sheet = Sprite.create({
        dimensions: { width: 40, height: 10 },
        animations: {
            column: 4, frameRate: 6,
            list: [
                { name: 'walk', start: 0, end: 3 },
                { name: 'jump', start: 1, end: 2, frameRate: 2, hitBox: { startWidth: 1, endWidth: 9, startHeight: 2, endHeight: 8 } },
            ],
        },
    });
    ['red', 'blue', 'red', 'blue'].forEach((color, i) => { sheet.ctx.fillStyle = color; sheet.ctx.fillRect(i * 10, 0, 10, 10); });
    check('animations : animate implicite', sheet.animate === true);
    check('animations : taille des frames', sheet.animations.frameWidth === 10 && sheet.animations.frameHeight === 10);
    const walk = sheet.animations.getAnimationFrame('walk');
    const jump = sheet.animations.getAnimationFrame('jump');
    check('animations : start / end mémorisés', walk.startFrame === 0 && walk.endFrame === 3 && jump.startFrame === 1 && jump.endFrame === 2);
    check('animations : frameRate de la planche par défaut', walk.frameRate === 6 && jump.frameRate === 2, `${walk.frameRate} / ${jump.frameRate}`);
    check('animations : hitBox', jump.frameHitBox.startWidth === 1 && jump.frameHitBox.endHeight === 8 && walk.frameHitBox.endWidth === 10);

    check('animations : animate false refusé', throws(() => Sprite.create({ dimensions: { width: 40, height: 10 }, animate: false, animations: { column: 4 } })));
    check('animations : end hors planche refusé', throws(() => Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, list: [{ name: 'a', start: 0, end: 4 }] } })));
    check('animations : nom en double refusé', throws(() => Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, list: [{ name: 'a', start: 0, end: 1 }, { name: 'a', start: 2, end: 3 }] } })));
    check('animations : hitBox incomplète refusée', throws(() => Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, list: [{ name: 'a', start: 0, end: 1, hitBox: { startWidth: 0 } }] } })));
    check('animations : column invalide refusée', throws(() => Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 0 } })));

    // Sprite.load: the animations are applied once the image is loaded
    const loaded = await Sprite.load({ src: sheet.image.toDataURL(), animations: { column: 4, row: 1, list: [{ name: 'walk', start: 0, end: 3 }] } });
    check('Sprite.load : animations appliquées', loaded.animate && loaded.animations.frameWidth === 10 && loaded.animations.getAnimationFrame('walk').frames.length === 4);
    let rejected = false;
    try { await Sprite.load({ src: sheet.image.toDataURL(), animations: { column: 4, list: [{ name: 'x', start: 0, end: 9 }] } }); } catch { rejected = true; }
    check('Sprite.load : animations invalides refusées', rejected);

    // Bug fixes: sheet frameRate used by createAnimationFrames, sprite size of an animated loaded sprite
    const direct = Sprite.create({ dimensions: { width: 40, height: 10 }, animate: true });
    direct.animations.column = 4;
    direct.animations.frameRate = 7;
    direct.animations.createAnimationFrames(0, 3, 'run');
    direct.animations.createAnimationFrames(0, 1, 'idle', 3);
    check('Animation : getter frameRate', direct.animations.frameRate === 7);
    check('Animation : frameRate de la planche par défaut', direct.animations.getAnimationFrame('run').frameRate === 7 && direct.animations.getAnimationFrame('idle').frameRate === 3);
    const animatedLoad = await Sprite.load({ src: sheet.image.toDataURL(), animate: true });
    check('Sprite.load animate : width / height renseignés', animatedLoad.width === 40 && animatedLoad.height === 10, `${animatedLoad.width}x${animatedLoad.height}`);

    // Entity.create({currentAnimation})
    const c = makeCanvas(40, 20, 'Entity currentAnimation (frame 1 = bleu)');
    const cam = Camera.create({ canvas: c, dimensions: { width: 40, height: 20 }, backgroundColor: '#000' });
    const en = Entity.create({ sprite: sheet, currentAnimation: 'jump', position: { x: 0, y: 0 } });
    check('Entity.create : currentAnimation', en.currentAnimation.animationName === 'jump');
    await frame(cam, () => en.draw(cam));
    check('Entity.create : currentAnimation dessinée (frame 1)', eq(px(c, 5, 5), BLUE), JSON.stringify(px(c, 5, 5)));
    check('Entity.create : animation inconnue refusée', throws(() => Entity.create({ sprite: sheet, currentAnimation: 'fly' })));
});

// ---------------------------------------------------------------- toJSON (import / export): toJSON -> create -> toJSON gives the same result
await test('toJSON', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const show = (a, b) => JSON.stringify(a) + ' / ' + JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json)); // What a JSON file gives back

    // Sprite (loaded, with animations) and Sprite.create
    const sheetCanvas = document.createElement('canvas'); sheetCanvas.width = 40; sheetCanvas.height = 20;
    const src = sheetCanvas.toDataURL();
    const sheet = await Sprite.load({ src, name: 'hero', animations: { column: 4, row: 2, frameRate: 4,
        list: [{ name: 'walk', start: 0, end: 3 }, { name: 'jump', start: 4, end: 7, frameRate: 2, hitBox: { startWidth: 1, endWidth: 9, startHeight: 0, endHeight: 10 } }] } });
    const sheetJSON = sheet.toJSON();
    check('Sprite.toJSON : src + animations', sheetJSON.src === src && sheetJSON.animate === true && sheetJSON.animations.column === 4 && sheetJSON.animations.row === 2 && sheetJSON.animations.frameRate === 4);
    check('Sprite.toJSON : liste (hitBox seulement si modifiée)', same(sheetJSON.animations.list, [
        { name: 'walk', start: 0, end: 3, frameRate: 4 },
        { name: 'jump', start: 4, end: 7, frameRate: 2, hitBox: { startWidth: 1, endWidth: 9, startHeight: 0, endHeight: 10 } }]), JSON.stringify(sheetJSON.animations.list));
    const sheet2 = await Sprite.load(roundTrip(sheetJSON));
    check('Sprite : aller-retour load', same(sheet2.toJSON(), sheetJSON), show(sheet2.toJSON(), sheetJSON));
    const block = Sprite.create({ dimensions: { width: 12, height: 8 }, name: 'block' });
    check('Sprite.toJSON : sprite créé', same(block.toJSON(), { name: 'block', dimensions: { width: 12, height: 8 }, animate: false }), JSON.stringify(block.toJSON()));
    check('Sprite : aller-retour create', same(Sprite.create(roundTrip(block.toJSON())).toJSON(), block.toJSON()));

    // Entity, with assigns (functions and object references skipped with a warning)
    const en = Entity.create({ sprite: sheet, name: 'player', position: { x: 5, y: 6 }, scale: 2, physic: true,
        velocity: { x: 1, y: 0 }, currentAnimation: 'jump', flippedX: true, autoUpdate: false },
        [{ hp: 3, inventory: ['key', { gold: 2 }], hit() {}, target: block }]);
    let enJSON;
    const w = await warnings(() => { enJSON = en.toJSON(); });
    check('Entity.toJSON : sprite par nom + currentAnimation', enJSON.sprite === 'hero' && enJSON.currentAnimation === 'jump' && enJSON.physic === true && enJSON.flippedX === true);
    check('Entity.toJSON : assigns JSON seulement', same(enJSON.assigns, { hp: 3, inventory: ['key', { gold: 2 }] }), JSON.stringify(enJSON.assigns));
    check('Entity.toJSON : assigns non exportables signalés', w.length === 2 && w.some(m => m.includes('"hit"')) && w.some(m => m.includes('"target"')), w.join('|'));
    check('Entity.toJSON : copie de la position', (enJSON.position.x = 99, en.position.x === 5));
    enJSON.position.x = 5;
    const { assigns: enAssigns, ...enOptions } = roundTrip(enJSON);
    const en2 = Entity.create({ ...enOptions, sprite: sheet }, [enAssigns]);
    check('Entity : aller-retour', same(en2.toJSON(), enJSON), show(en2.toJSON(), enJSON));

    // GameElement
    const el = GameElement.create({ sprite: block, name: 'wall', position: { x: 1, y: 2 }, scale: 3, flippedY: true }, [{ breakable: true }]);
    const elJSON = el.toJSON();
    const { assigns: elAssigns, ...elOptions } = roundTrip(elJSON);
    const el2 = GameElement.create({ ...elOptions, sprite: block }, [elAssigns]);
    check('GameElement : aller-retour', elJSON.sprite === 'block' && elJSON.assigns.breakable === true && same(el2.toJSON(), elJSON), show(el2.toJSON(), elJSON));

    // Button: value with markup, normalized styles back to the setters formats, null activeStyle kept
    const button = Button.create({ value: '${red Play}\nnow', name: 'play', position: { x: 10, y: 20 }, dimensions: { width: 100, height: 40 },
        padding: [2, 4], border: { color: 'blue', lineWidth: 2 }, borderRadius: [5, 6, 7, 8], boxShadow: { offsetX: 2, offsetY: 2, color: '#000' },
        hoverStyle: { backgroundColor: 'yellow', borderRadius: [10] }, activeStyle: null, font: '20px arial', textAlign: 'center' });
    const buttonJSON = button.toJSON();
    check('Button.toJSON : valeur avec effets', buttonJSON.value === '${red Play}\nnow', buttonJSON.value);
    check('Button.toJSON : styles', same(buttonJSON.padding, [2, 4, 2, 4]) && same(buttonJSON.borderRadius, [5, 6, 7, 8]) &&
        same(buttonJSON.hoverStyle, { backgroundColor: 'yellow', borderRadius: [10, 10, 10, 10] }) && buttonJSON.activeStyle === null, JSON.stringify(buttonJSON));
    const button2 = Button.create(roundTrip(buttonJSON));
    check('Button : aller-retour', same(button2.toJSON(), buttonJSON) && button2.activeStyle === null, show(button2.toJSON(), buttonJSON));
    check('Button.toJSON : style par défaut', same(Button.create({}).toJSON().hoverStyle, { backgroundColor: 'darkGrey' }));
    button.destroy(); button2.destroy();

    // TextArea
    const area = TextArea.create({ value: 'Hello ${wave world}', dimensions: { width: 200, height: 50 }, letterByLetter: true, framesPerLetter: 3, padding: 5 });
    const areaJSON = area.toJSON();
    const area2 = TextArea.create(roundTrip(areaJSON));
    check('TextArea : aller-retour', areaJSON.letterByLetter === true && areaJSON.framesPerLetter === 3 && areaJSON.padding === 5 && same(area2.toJSON(), areaJSON), show(area2.toJSON(), areaJSON));
    area.destroy(); area2.destroy();

    // Text
    const text = Text.create({ value: '${shake Hi}\r\nthere', dimensions: { width: 150, height: 60 }, color: 'red', lineHeight: 5, amplitude: 2, letterByLetter: true, name: 'title' });
    const textJSON = text.toJSON();
    check('Text : aller-retour', textJSON.value === '${shake Hi}\nthere' && same(Text.create(roundTrip(textJSON)).toJSON(), textJSON), JSON.stringify(textJSON));

    // ParticleEmitter
    const emitter = ParticleEmitter.create({ position: { x: 3, y: 4 }, emissionRate: 50, emissionDuration: 0, colorRange: { startColor: '#ff0000', endColor: '#0000ff' }, name: 'fx' });
    const emitterJSON = emitter.toJSON();
    check('ParticleEmitter : aller-retour', emitterJSON.emissionRate === 50 && same(ParticleEmitter.create(roundTrip(emitterJSON)).toJSON(), emitterJSON), JSON.stringify(emitterJSON));

    // Camera (+ child camera: parent by name, no targetFPS) and the new background options
    const c = makeCanvas(200, 100, 'Camera.toJSON');
    const cam = Camera.create({ canvas: c, name: 'main', dimensions: { width: 200, height: 100 }, backgroundColor: '#123456', targetFPS: 30 });
    const child = Camera.create({ parent: cam, name: 'mini', position: { x: 10, y: 10 }, dimensions: { width: 50, height: 50 },
        backgroundImage: src, backgroundImageFillStyle: 'imageSize', backgroundImageLoop: true, backgroundImageVelocity: { x: 1, y: 0 } });
    const camJSON = cam.toJSON(), childJSON = child.toJSON();
    check('Camera.toJSON', same(camJSON, { name: 'main', position: { x: 0, y: 0 }, dimensions: { width: 200, height: 100 }, backgroundColor: '#123456', targetFPS: 30, smoothing: true, zoom: 1, backgroundImageZoom: false }), JSON.stringify(camJSON));
    check('Camera.toJSON : caméra enfant', childJSON.parent === 'main' && childJSON.targetFPS === undefined && childJSON.backgroundImage === src &&
        childJSON.backgroundImageFillStyle === 'imageSize' && childJSON.backgroundImageLoop === true && same(childJSON.backgroundImageVelocity, { x: 1, y: 0 }), JSON.stringify(childJSON));
    const cam2 = Camera.create({ ...roundTrip(camJSON), canvas: c });
    const child2 = Camera.create({ ...roundTrip(childJSON), parent: cam2 });
    check('Camera : aller-retour', same(cam2.toJSON(), camJSON) && same(child2.toJSON(), childJSON), show(child2.toJSON(), childJSON));
    [cam, child, cam2, child2].forEach(camera => camera.deleteCamera(camera));

    // Scene: type + zOrder of each object, objects without toJSON skipped with a warning
    const scene = Scene.create({ name: 'level1' });
    scene.add(en, 2); scene.add(el); scene.add(emitter, 5);
    scene.add({ _processDraw() {} }, 1);
    let sceneJSON;
    const sw = await warnings(() => { sceneJSON = JSON.parse(JSON.stringify(scene)); });
    check('Scene.toJSON : types et zOrder', sceneJSON.name === 'level1' &&
        same(sceneJSON.objects.map(o => [o.type, o.zOrder, o.name]), [['GameElement', 0, 'wall'], ['Entity', 2, 'player'], ['ParticleEmitter', 5, 'fx']]), JSON.stringify(sceneJSON.objects.map(o => [o.type, o.zOrder])));
    check('Scene.toJSON : objet non exportable signalé', sw.some(m => m.includes('cannot be exported')), sw.join('|'));
});

// ---------------------------------------------------------------- Rotation of entities and elements
await test('rotation', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // ---- Values
    const e = Entity.create({ sprite: rectSprite(10, 10) });
    check('rotation : défaut angle 0, origin null', e.angle === 0 && e.origin === null);
    e.rotate(90);
    e.rotate(300);
    check('rotation : rotate relatif + normalisé (90 + 300 = 30)', e.angle === 30, e.angle);
    e.rotate(-45);
    check('rotation : angle négatif (30 - 45 = 345)', e.angle === 345, e.angle);
    e.rotate(450, { relative: false });
    check('rotation : rotate absolu normalisé (450 -> 90)', e.angle === 90, e.angle);
    check('rotation : angle en lecture seule', throws(() => { e.angle = 5; }) && e.angle === 90);
    check('rotation : valeurs invalides refusées', throws(() => e.rotate('a')) && throws(() => e.rotate(NaN)) && throws(() => e.rotate(10, { relative: 1 })) &&
        throws(() => { e.origin = { x: 'a', y: 0 }; }) && e.angle === 90);
    const ce = Entity.create({ sprite: rectSprite(10, 10), angle: -90, origin: { x: 1, y: 2 } });
    const cg = GameElement.create({ sprite: rectSprite(10, 10), angle: 720.5, origin: { x: 3, y: 4 } });
    check('rotation : options angle / origin de create()', ce.angle === 270 && ce.origin.x === 1 && ce.origin.y === 2 && cg.angle === 0.5 && cg.origin.x === 3, JSON.stringify([ce.angle, ce.origin, cg.angle]));

    // ---- Rendering: sprite 40x20 red | blue at 30,40 (center 50,50)
    const c = makeCanvas(100, 100, 'rotation : 90° centre (rouge en haut) ');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const bar = GameElement.create({ sprite: rectSprite(40, 20, 'red', 'blue'), position: { x: 30, y: 40 }, angle: 90 });
    scene.add(bar);
    await frame(cam, () => scene.draw(cam));
    check('rotation rendu : 90° autour du centre', eq(px(c, 50, 35), RED) && eq(px(c, 50, 65), BLUE) && eq(px(c, 35, 50), BLACK), JSON.stringify([px(c, 50, 35), px(c, 50, 65), px(c, 35, 50)]));
    bar.flippedX = true;
    await frame(cam, () => scene.draw(cam));
    check('rotation rendu : 90° + flippedX', eq(px(c, 50, 35), BLUE) && eq(px(c, 50, 65), RED), JSON.stringify([px(c, 50, 35), px(c, 50, 65)]));
    bar.flippedX = false;
    bar.origin = { x: 0, y: 0 }; // Top left corner (30,40): the bar now covers x 10-30, y 40-80
    await frame(cam, () => scene.draw(cam));
    check('rotation rendu : origin coin haut-gauche', eq(px(c, 20, 45), RED) && eq(px(c, 20, 75), BLUE) && eq(px(c, 50, 50), BLACK), JSON.stringify([px(c, 20, 45), px(c, 20, 75), px(c, 50, 50)]));
    // Out of view before the rotation, in view after it (rotated around an origin far from the sprite)
    const far = GameElement.create({ sprite: rectSprite(10, 10), position: { x: -50, y: 45 }, origin: { x: 55, y: 5 }, angle: 180 });
    scene.remove(bar); scene.add(far);
    await frame(cam, () => scene.draw(cam));
    check('rotation rendu : culling sur la zone tournée', eq(px(c, 55, 50), RED), JSON.stringify(px(c, 55, 50)));

    // ---- Hitbox (shape fixedBox: the former behavior): unchanged around the center, moved around another origin
    const hits = (a, b) => { let n = 0; a.addColisionWithEntity(b, () => n++); a.update(); return n; };
    const spin = Entity.create({ sprite: rectSprite(10, 10), physic: true, angle: 45, shape: 'fixedBox' });
    check('rotation hitbox : rotation sur son centre, hitbox inchangée (fixedBox)', hits(spin, Entity.create({ sprite: rectSprite(10, 10), position: { x: 11, y: 0 } })) === 0 &&
        hits(Entity.create({ sprite: rectSprite(10, 10), physic: true, angle: 45, shape: 'fixedBox' }), Entity.create({ sprite: rectSprite(10, 10), position: { x: 9, y: 0 } })) === 1);
    check('rotation hitbox : box tourne avec l\'angle (défaut)', hits(Entity.create({ sprite: rectSprite(10, 10), physic: true, angle: 45 }), Entity.create({ sprite: rectSprite(10, 10), position: { x: 11, y: 0 } })) === 1 &&
        JSON.stringify(Entity.create({ sprite: rectSprite(10, 10), angle: 45 }).hitBox) === '{"left":0,"right":10,"top":0,"bottom":10}');
    const arm = () => Entity.create({ sprite: rectSprite(10, 10), physic: true, origin: { x: 0, y: 0 }, angle: 180 }); // Box moved to -10..0
    check('rotation hitbox : déplacée autour d\'un autre origin', hits(arm(), Entity.create({ sprite: rectSprite(4, 4), position: { x: -6, y: -6 } })) === 1 &&
        hits(arm(), Entity.create({ sprite: rectSprite(4, 4), position: { x: 4, y: 4 } })) === 0);
    const c2 = makeCanvas(100, 100, 'rotation : onCollision élément tourné');
    const cam2 = Camera.create({ canvas: c2, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const touched = [];
    const door = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 30, y: 30 }, origin: { x: 0, y: 0 }, angle: 180, onCollision: (ent) => touched.push(ent) }); // Box 10-30
    const scene2 = Scene.create(); scene2.add(door);
    const inside = Entity.create({ sprite: rectSprite(4, 4), physic: true, position: { x: 15, y: 15 } });
    const before = Entity.create({ sprite: rectSprite(4, 4), physic: true, position: { x: 40, y: 40 } });
    await frame(cam2, () => { scene2.draw(cam2); inside.draw(cam2); before.draw(cam2); });
    check('rotation hitbox : onCollision d\'un élément tourné', touched.includes(inside) && !touched.includes(before), touched.length);

    // ---- Export
    const ej = ce.toJSON();
    check('rotation : toJSON angle / origin', ej.angle === 270 && ej.origin.x === 1 && e.toJSON().origin === null && cg.toJSON().angle === 0.5);
    const rs = Sprite.create({ name: 'rs', dimensions: { width: 4, height: 4 } });
    const rScene = Scene.create({ name: 'r' });
    rScene.add(Entity.create({ sprite: rs, name: 'turned', angle: 30, origin: { x: 1, y: 1 } }));
    rScene.add(Entity.create({ sprite: rs, name: 'straight' }));
    let rjson;
    await warnings(() => { rjson = JSON.parse(JSON.stringify(Project.create({ scenes: [rScene] }))); });
    const [turned, straight] = rjson.scenes[0].objects;
    check('rotation : Project exporte angle / origin, omis par défaut', turned.angle === 30 && turned.origin.x === 1 && !('angle' in straight) && !('origin' in straight), JSON.stringify(rjson.scenes[0].objects));
    const rBack = (await Project.load(rjson)).scene('r').get('turned');
    check('rotation : Project.load relit angle / origin', rBack.angle === 30 && rBack.origin.y === 1);
    cam.deleteCamera(cam); cam2.deleteCamera(cam2);
});

// ---------------------------------------------------------------- Project: export / import of sprites, cameras and scenes
await test('Project', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const rejects = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const handlers = { start() {}, hit() {}, tick() {} };

    // ---- Export
    const c = makeCanvas(60, 30, 'Project');
    const red = await Sprite.load({ src: 'fixtures/project/assets/red.png' }); // Unnamed, path relative to the page
    const blank = Sprite.create({ dimensions: { width: 4, height: 4 }, name: 'blank' });
    const cam = Camera.create({ canvas: c, dimensions: { width: 60, height: 30 }, backgroundColor: '#000000', onUpdate: handlers.tick }); // Unnamed parent
    const child = Camera.create({ parent: cam, name: 'mini', dimensions: { width: 10, height: 10 }, onMouseMove: () => {} });
    const scene = Scene.create({ name: 'level1' });
    const block = GameElement.create({ sprite: red, name: 'block', position: { x: 2, y: 3 }, onCollision: handlers.hit }, [{ breakable: true }]);
    const player = Entity.create({ sprite: blank, name: 'player', position: { x: 20, y: 3 } });
    const play = Button.create({ name: 'play', value: 'Play', position: { x: 100, y: 0 }, dimensions: { width: 30, height: 10 }, onClick: handlers.start });
    scene.add(block); scene.add(player, 1); scene.add(play, 2);

    const project = Project.create({ cameras: [child], scenes: [scene], handlers, baseUrl: 'fixtures/project/level.json' });
    let json;
    const w = await warnings(() => { json = roundTrip(project); });
    check('Project.toJSON : en-tête', json.format === 'jsge' && json.version === 1);
    check('Project.toJSON : sprites des scènes ajoutés et nommés', same(json.sprites.map(s => s.name), ['sprite1', 'blank']) && red.name === 'sprite1', JSON.stringify(json.sprites.map(s => s.name)));
    check('Project.toJSON : chemin relatif au JSON', json.sprites[0].src === 'assets/red.png', json.sprites[0].src);
    check('Project.toJSON : sprite créé signalé', w.some(m => m.includes('"blank"') && m.includes('Sprite.create')), w.join('|'));
    check('Project.toJSON : caméra parente ajoutée, nommée, avant l\'enfant', same(json.cameras.map(c => `${c.name}<${c.parent ?? ''}`), ['camera1<', 'mini<camera1']), JSON.stringify(json.cameras));
    check('Project.toJSON : callbacks par nom', json.cameras[0].onUpdate === 'tick' && json.scenes[0].objects[0].onCollision === 'hit' && json.scenes[0].objects[2].onClick === 'start', JSON.stringify(json.scenes[0].objects.map(o => o.onClick ?? o.onCollision)));
    check('Project.toJSON : callback hors handlers signalé', json.cameras[1].onMouseMove === undefined && w.some(m => m.includes('"mini".onMouseMove')), w.join('|'));
    check('Project.toJSON : pas de canvas', !('canvas' in json.cameras[0]));

    // ---- Only the values that differ from the defaults are exported (unless defaults: true)
    const playerJSON = json.scenes[0].objects[1];
    check('Project.toJSON : valeurs par défaut omises (entité)', same(Object.keys(playerJSON), ['type', 'zOrder', 'name', 'sprite', 'position']), JSON.stringify(playerJSON));
    check('Project.toJSON : valeurs par défaut omises (caméra, élément)', !('targetFPS' in json.cameras[0]) && !('position' in json.cameras[0]) && json.cameras[0].backgroundColor === '#000000' &&
        !('scale' in json.scenes[0].objects[0]) && json.scenes[0].objects[0].assigns.breakable === true, JSON.stringify([json.cameras[0], json.scenes[0].objects[0]]));
    check('Project.toJSON : valeurs par défaut omises (sprite)', same(json.sprites[0], { name: 'sprite1', src: 'assets/red.png' }), JSON.stringify(json.sprites[0]));
    const camCount = Camera.cameras.length, gadgetCount = Button.gadgets.length;
    let full;
    await warnings(() => { full = roundTrip(Project.create({ cameras: [child], scenes: [scene], handlers, baseUrl: 'fixtures/project/level.json', defaults: true })); });
    check('Project.toJSON : defaults true exporte tout', full.scenes[0].objects[1].scale === 1 && full.scenes[0].objects[1].physic === false && full.cameras[0].targetFPS === 60 && full.sprites[0].animate === false,
        JSON.stringify(full.scenes[0].objects[1]));
    check('Project.toJSON : objets vierges supprimés', Camera.cameras.length === camCount && Button.gadgets.length === gadgetCount, `${Camera.cameras.length}/${camCount} ${Button.gadgets.length}/${gadgetCount}`);
    const sheet = await Sprite.load({ name: 'sheet', src: 'fixtures/project/assets/red.png', animations: { frameRate: 3, list: [{ name: 'a', start: 0, end: 0 }, { name: 'b', start: 0, end: 0, frameRate: 7 }] } });
    const sheetJSON = roundTrip(Project.create({ sprites: [sheet], baseUrl: 'fixtures/project/level.json' })).sprites[0];
    check('Project.toJSON : animations sans valeurs par défaut', same(sheetJSON, { name: 'sheet', src: 'assets/red.png', animations: { frameRate: 3, list: [{ name: 'a', start: 0, end: 0 }, { name: 'b', start: 0, end: 0, frameRate: 7 }] } }), JSON.stringify(sheetJSON));
    const sheetBack = (await Project.load({ format: 'jsge', version: 1, sprites: [sheetJSON] }, { baseUrl: 'fixtures/project/level.json' })).sprite('sheet');
    check('Project.load : animations allégées relues', sheetBack.animate === true && sheetBack.animations.getAnimationFrame('a').frameRate === 3 && sheetBack.animations.getAnimationFrame('b').frameRate === 7,
        JSON.stringify(sheetBack.toJSON()));
    child.deleteCamera(child); cam.deleteCamera(cam);

    // ---- Import from the object (same baseUrl): exporting again gives the same JSON
    const c2 = makeCanvas(60, 30, 'Project.load (objet)');
    const loaded = await Project.load(json, { canvas: c2, handlers, baseUrl: 'fixtures/project/level.json' });
    let json2;
    await warnings(() => { json2 = roundTrip(loaded); });
    check('Project.load : aller-retour identique', same(json2, json), JSON.stringify(json2).slice(0, 300));
    const lBlock = loaded.scene('level1').get('block');
    check('Project.load : références résolues', lBlock.sprite === loaded.sprite('sprite1') && lBlock.onCollision === handlers.hit && lBlock.breakable === true &&
        loaded.camera('mini')._parentCamera === loaded.camera('camera1') && loaded.camera('camera1').onUpdate === handlers.tick);
    check('Project.load : chemin résolu par rapport au JSON', loaded.sprite('sprite1').src.endsWith('/JSGE/tests/fixtures/project/assets/red.png'), loaded.sprite('sprite1').src);
    check('Project.load : zOrder', same(loaded.scene('level1')._items.map(i => [i.el.name, i.zOrder]), [['block', 0], ['player', 1], ['play', 2]]));
    loaded.scene('level1').get('play').destroy(); play.destroy();
    loaded.cameras.forEach(camera => camera.deleteCamera(camera));

    // ---- Import from a file URL, then render
    const c3 = makeCanvas(40, 20, 'Project.load (fichier) : carré rouge en 10,5 x2');
    let fromFile;
    const lw = await warnings(async () => { fromFile = await Project.load('fixtures/project/level.json', { canvas: c3, handlers: { start: handlers.start } }); });
    check('Project.load(url) : handler manquant signalé', lw.some(m => m.includes('"tick"')) && fromFile.camera('main').onUpdate === undefined, lw.join('|'));
    check('Project.load(url) : objets créés', fromFile.scene('level1').get('play').onClick === handlers.start && fromFile.scene('level1').get('block').scale === 2);
    const fileCam = fromFile.camera('main');
    check('Project.load(url) : startScene / camera / script', fromFile.startScene === fromFile.scene('level1') && fromFile.startScene.camera === fileCam && fromFile.startScene.script === 'scripts/level1.js');
    await frame(fileCam, () => fromFile.startScene.draw()); // Drawn in its own camera
    check('Project.load(url) : rendu', eq(px(c3, 12, 7), RED) && eq(px(c3, 17, 12), RED) && eq(px(c3, 5, 5), BLACK), JSON.stringify([px(c3, 12, 7), px(c3, 5, 5)]));
    check('Project.load(url) : réexport avec les chemins d\'origine', fromFile.toJSON().sprites[0].src === 'assets/red.png', fromFile.toJSON().sprites[0].src);
    fromFile.scene('level1').get('play').destroy();
    fileCam.deleteCamera(fileCam);

    // ---- Errors
    const base = { format: 'jsge', version: 1 };
    check('Project.load : format invalide', (await rejects(() => Project.load({ version: 1 }))).includes('not a JSGE project'));
    check('Project.load : version trop récente', (await rejects(() => Project.load({ ...base, version: 2 }))).includes('unsupported version 2'));
    check('Project.load : sprite inconnu', (await rejects(() => Project.load({ ...base, scenes: [{ objects: [{ type: 'Entity', name: 'e', sprite: 'nope' }] }] }))).includes('scenes[0].objects[0] ("e"): sprite "nope" not found'));
    check('Project.load : type inconnu', (await rejects(() => Project.load({ ...base, scenes: [{ objects: [{ type: 'Text' }] }] }))).includes('unknown type "Text"'));
    check('Project.load : canvas manquant', (await rejects(() => Project.load({ ...base, cameras: [{ name: 'a' }] }))).includes('no canvas'));
    check('Project.load : parent manquant', (await rejects(() => Project.load({ ...base, cameras: [{ name: 'b', parent: 'x' }] }, { canvas: c3 }))).includes('parent camera not found'));
    check('Project.load : image introuvable', (await rejects(() => Project.load({ ...base, sprites: [{ name: 's', src: 'missing.png' }] }))).includes('sprites[0] ("s")'));
    check('Project.load : fichier introuvable', (await rejects(() => Project.load('fixtures/project/missing.json'))).includes('404'));
    const dup = Sprite.create({ dimensions: { width: 1, height: 1 }, name: 'same' });
    const dup2 = Sprite.create({ dimensions: { width: 1, height: 1 }, name: 'same' });
    check('Project.toJSON : noms de sprites en double', (await rejects(() => Project.create({ sprites: [dup, dup2] }).toJSON())).includes('two different sprites named "same"'));
});

// ---------------------------------------------------------------- Scene camera / script, Project startScene
await test('scene camera / startScene', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const rejects = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

    // Scene options
    const c = makeCanvas(20, 10, 'scene camera : carré rouge à gauche');
    const cam = Camera.create({ canvas: c, dimensions: { width: 20, height: 10 }, backgroundColor: '#000000' }); // Unnamed
    const red = await Sprite.load({ name: 'red', src: 'fixtures/project/assets/red.png' });
    const scene = Scene.create({ camera: cam, script: 'scripts/game.js' }); // Unnamed
    scene.add(GameElement.create({ sprite: red, name: 'box', scale: 10 / red.width }));
    check('Scene.create : camera / script', scene.camera === cam && scene.script === 'scripts/game.js');
    await frame(cam, () => scene.draw());
    check('Scene.draw() : dessine dans sa caméra', eq(px(c, 5, 5), RED) && eq(px(c, 15, 5), BLACK), JSON.stringify([px(c, 5, 5), px(c, 15, 5)]));
    check('Scene.draw() : sans caméra -> erreur', throws(() => Scene.create().draw()).includes('no camera'));
    check('Scene : caméra invalide', throws(() => Scene.create({ camera: {} })).includes('Invalid camera'));
    check('Scene : script invalide', throws(() => Scene.create({ script: 3 })).includes('Invalid script'));
    // GameElement: a fixed decor, an animated sprite is refused when it is given (not only when drawn)
    const animatedSprite = Sprite.create({ dimensions: { width: 10, height: 10 }, animate: true });
    check('GameElement : sprite animé refusé à la création', throws(() => GameElement.create({ sprite: animatedSprite })).includes('use an Entity'));
    const fixed = GameElement.create({ sprite: Sprite.create({ dimensions: { width: 10, height: 10 } }) });
    check('GameElement : sprite animé refusé par le setter', throws(() => { fixed.sprite = animatedSprite; }).includes('use an Entity') && !fixed.sprite.animate);
    check('Scene.toJSON : camera null sans nom', same(Object.keys(Scene.create().toJSON()), ['name', 'camera', 'script', 'bounds', 'pauseMode', 'navigation', 'firstFocus', 'objects']) && Scene.create().toJSON().camera === null);

    // Project export: the scene camera is added and named, the start scene is named
    const menu = Scene.create({ name: 'menu' });
    check('Project.startScene : première scène par défaut', Project.create({ scenes: [menu, scene] }).startScene === menu && Project.create().startScene === null);
    const project = Project.create({ scenes: [menu, scene], startScene: scene, baseUrl: 'fixtures/project/level.json' });
    const json = roundTrip(project);
    check('Project.toJSON : caméra de scène ajoutée et nommée', same(json.cameras.map(cm => cm.name), ['camera1']) && cam.name === 'camera1', JSON.stringify(json.cameras));
    check('Project.toJSON : scène de départ nommée', json.startScene === 'scene1' && scene.name === 'scene1', json.startScene);
    check('Project.toJSON : camera / script de la scène', json.scenes[1].camera === 'camera1' && json.scenes[1].script === 'scripts/game.js', JSON.stringify(json.scenes[1]));
    check('Project.toJSON : camera / script null omis', same(Object.keys(json.scenes[0]), ['name', 'objects']), JSON.stringify(json.scenes[0]));
    check('Project.toJSON : ordre des clés', same(Object.keys(json), ['format', 'version', 'startScene', 'sprites', 'cameras', 'scenes']));
    check('Project.toJSON : pas de startScene par défaut', !('startScene' in roundTrip(Project.create({ scenes: [menu] }))));
    check('Project.toJSON : defaults true -> startScene null', roundTrip(Project.create({ scenes: [menu], defaults: true })).startScene === null);
    check('Project.toJSON : scène de départ hors projet', throws(() => Project.create({ scenes: [menu], startScene: scene }).toJSON()).includes('not one of the project scenes'));
    check('Project.toJSON : noms de scènes en double', throws(() => Project.create({ scenes: [menu, Scene.create({ name: 'menu' })] }).toJSON()).includes('two different scenes named "menu"'));
    check('Project.create : startScene invalide', throws(() => Project.create({ startScene: 'menu' })).includes('Invalid startScene'));
    cam.deleteCamera(cam);

    // Import
    const c2 = makeCanvas(20, 10, 'Project.load startScene : carré rouge à gauche');
    const loaded = await Project.load(json, { canvas: c2, baseUrl: 'fixtures/project/level.json' });
    check('Project.load : startScene / camera / script', loaded.startScene === loaded.scene('scene1') && loaded.startScene.camera === loaded.camera('camera1') &&
        loaded.startScene.script === 'scripts/game.js' && loaded.scene('menu').camera === null);
    check('Project.load : aller-retour identique', same(roundTrip(loaded), json), JSON.stringify(roundTrip(loaded)));
    await frame(loaded.camera('camera1'), () => loaded.startScene.draw());
    check('Project.load : rendu dans la caméra de la scène', eq(px(c2, 5, 5), RED) && eq(px(c2, 15, 5), BLACK), JSON.stringify([px(c2, 5, 5), px(c2, 15, 5)]));
    loaded.cameras.forEach(camera => camera.deleteCamera(camera));

    // Errors
    const base = { format: 'jsge', version: 1 };
    check('Project.load : caméra de scène inconnue', (await rejects(() => Project.load({ ...base, scenes: [{ name: 's', camera: 'nope' }] }))).includes('scenes[0] ("s"): camera "nope" not found'));
    check('Project.load : startScene inconnue', (await rejects(() => Project.load({ ...base, startScene: 'x', scenes: [{ name: 's' }] }))).includes('startScene "x" not found'));
    check('Project.load : script invalide', (await rejects(() => Project.load({ ...base, scenes: [{ name: 's', script: 3 }] }))).includes('scenes[0] ("s"): Invalid script'));
    check('Project.load : noms de scènes en double', (await rejects(() => Project.load({ ...base, scenes: [{ name: 's' }, { name: 's' }] }))).includes('two different scenes named "s"'));
});

// ---------------------------------------------------------------- Screens: scene handlers, Project.currentScene / goTo
await test('scene goTo', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const calls = [];
    const named = (scene) => scene?.name ?? null;
    const handlers = {
        enter: (scene, previous) => calls.push(`enter ${named(scene)} from ${named(previous)}`),
        leave: (scene, next) => calls.push(`leave ${named(scene)} to ${named(next)}`),
        tick: (scene) => calls.push(`update ${named(scene)}`),
    };

    // Scene options
    const a = Scene.create({ name: 'a', onEnter: handlers.enter, onLeave: handlers.leave, onUpdate: handlers.tick });
    check('Scene.create : onEnter / onLeave / onUpdate', a.onEnter === handlers.enter && a.onLeave === handlers.leave && a.onUpdate === handlers.tick && Scene.create().onEnter === null);
    check('Scene : handler invalide', throws(() => Scene.create({ onEnter: 'x' })).includes('Invalid onEnter') && throws(() => { a.onUpdate = 3; }).includes('Invalid onUpdate'));

    // onUpdate: once per camera frame, after the camera onUpdate, only for a scene drawn in this frame
    const c = makeCanvas(20, 10, 'scene onUpdate');
    const cam = Camera.create({ canvas: c, dimensions: { width: 20, height: 10 }, onUpdate: () => calls.push('camera') });
    a.camera = cam;
    await frame(cam, () => { a.draw(); a.draw(); });
    check('Scene.onUpdate : appelé une fois par frame, après la caméra', same(calls, ['camera', 'update a']), calls.join('|'));
    calls.length = 0;
    await frame(cam);
    check('Scene.onUpdate : pas appelé si la scène n\'est pas dessinée', same(calls, ['camera']), calls.join('|'));
    calls.length = 0;

    // goTo
    const b = Scene.create({ name: 'b', camera: cam, onEnter: handlers.enter, onLeave: handlers.leave });
    const project = Project.create({ scenes: [a, b], handlers: { 'game.enter': handlers.enter, 'game.leave': handlers.leave, 'game.tick': handlers.tick } });
    check('Project.currentScene : null avant goTo', project.currentScene === null);
    check('Project.goTo : scène de départ (pas de précédente)', project.goTo(project.startScene) === a && project.currentScene === a && same(calls, ['enter a from null']), calls.join('|'));
    calls.length = 0;
    project.goTo('b');
    check('Project.goTo(nom) : onLeave puis onEnter', project.currentScene === b && same(calls, ['leave a to b', 'enter b from a']), calls.join('|'));
    calls.length = 0;
    project.goTo(b);
    check('Project.goTo : même scène = rien', same(calls, []), calls.join('|'));
    check('Project.goTo : scène inconnue', throws(() => project.goTo('x')).includes('scene "x" not found') && throws(() => project.goTo(Scene.create())).includes('not one of the project scenes'));
    check('Project.goTo : reset impossible hors Project.load', throws(() => project.goTo('a', { reset: true })).includes('cannot be reset'));
    check('Project.goTo : option reset invalide', throws(() => project.goTo('a', { reset: 1 })).includes('reset must be a boolean'));
    // onEnter can itself go to another scene (splash screen)
    calls.length = 0;
    const splash = Scene.create({ name: 'splash', onEnter: (scene, previous) => { handlers.enter(scene, previous); splashProject.goTo('a'); }, onLeave: handlers.leave });
    const splashProject = Project.create({ scenes: [splash, a] });
    splashProject.goTo('splash');
    check('Project.goTo : goTo dans onEnter', splashProject.currentScene === a && same(calls, ['enter splash from null', 'leave splash to a', 'enter a from splash']), calls.join('|'));

    // Export / import of the scene handlers
    let json;
    await warnings(() => { json = roundTrip(project); }); // The camera onUpdate is not a handler: warned, not exported
    check('Project.toJSON : handlers de scène', json.scenes[0].onEnter === 'game.enter' && json.scenes[0].onLeave === 'game.leave' && json.scenes[0].onUpdate === 'game.tick' &&
        !('onUpdate' in json.scenes[1]), JSON.stringify(json.scenes));
    cam.deleteCamera(cam);

    // Project.load: handlers resolved, reset rebuilds a scene from its JSON
    const levelJSON = {
        format: 'jsge', version: 1, startScene: 'level',
        sprites: [{ name: 'red', src: 'fixtures/project/assets/red.png' }],
        cameras: [{ name: 'main', dimensions: { width: 20, height: 10 } }],
        scenes: [
            { name: 'level', camera: 'main', onEnter: 'game.enter', onUpdate: 'game.missing', objects: [
                { type: 'GameElement', zOrder: 0, name: 'box', sprite: 'red', position: { x: 1, y: 2 } },
                { type: 'Button', zOrder: 1, name: 'retry', value: 'retry', dimensions: { width: 5, height: 5 } },
            ] },
            { name: 'menu', camera: 'main', onLeave: 'game.leave' },
        ],
    };
    let loaded;
    const logged = await warnings(async () => {
        loaded = await Project.load(levelJSON, { canvas: makeCanvas(20, 10, 'goTo reset'), handlers: { 'game.enter': handlers.enter, 'game.leave': handlers.leave } });
    });
    const level = loaded.scene('level');
    check('Project.load : handlers de scène', level.onEnter === handlers.enter && level.onUpdate === null && loaded.scene('menu').onLeave === handlers.leave);
    check('Project.load : handler de scène manquant signalé', logged.some((m) => m.includes('"game.missing"') && m.includes('scenes[0] ("level")')), logged.join('|'));
    calls.length = 0;
    loaded.goTo(loaded.startScene);
    const box = level.get('box');
    const retry = level.get('retry');
    box.position.x = 15;
    loaded.goTo('menu');
    loaded.goTo('level');
    check('Project.goTo : la scène garde son état', loaded.currentScene === level && level.get('box') === box && box.position.x === 15);
    calls.length = 0;
    let fresh;
    await warnings(() => { fresh = loaded.goTo('level', { reset: true }); }); // game.missing is warned again
    const freshBox = fresh.get('box');
    check('Project.goTo reset : nouvelle scène à sa place', fresh !== level && loaded.scene('level') === fresh && loaded.scenes[0] === fresh &&
        loaded.startScene === fresh && loaded.currentScene === fresh);
    check('Project.goTo reset : objets dans leur état initial', freshBox !== box && freshBox.position.x === 1 && freshBox.position.y === 2 && fresh.camera === loaded.camera('main'));
    check('Project.goTo reset : handlers et ancienne scène quittée', fresh.onEnter === handlers.enter && same(calls, ['enter level from level']), calls.join('|'));
    check('Project.goTo reset : anciens objets retirés', !box._inScene && level._items.length === 0 && freshBox._inScene);
    check('Project.goTo reset : ancien bouton détruit', !Button.gadgets.includes(retry) && Button.gadgets.includes(fresh.get('retry')));
    check('Project.goTo reset : JSON inchangé, export identique', same(roundTrip(loaded).scenes[0].objects[0].position, { x: 1, y: 2 }));
    freshBox.position.x = 9;
    let again;
    await warnings(() => { again = loaded.goTo('level', { reset: true }); });
    check('Project.goTo reset : un 2e reset repart du JSON', again.get('box').position.x === 1);
    loaded.scene('level').get('retry').destroy();
    loaded.cameras.forEach((camera) => camera.deleteCamera(camera));
});

// ---------------------------------------------------------------- Tilesets: Sprite tiles, GameElement tile / elevation
await test('tiles', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // 3 x 2 tiles of 10 px, margin 1, spacing 2 (white around the tiles): 36 x 24 px
    const COLORS = ['#f00', '#0f0', '#00f', '#ff0', '#f0f', '#0ff'];
    const MAGENTA = [255, 0, 255, 255];
    const tileset = Sprite.create({ name: 'tileset', dimensions: { width: 36, height: 24 }, tiles: { width: 10, height: 10, margin: 1, spacing: 2 } });
    tileset.ctx.fillStyle = '#fff'; tileset.ctx.fillRect(0, 0, 36, 24);
    COLORS.forEach((color, i) => { tileset.ctx.fillStyle = color; tileset.ctx.fillRect(1 + (i % 3) * 12, 1 + Math.floor(i / 3) * 12, 10, 10); });
    check('Sprite tiles : grille', tileset.tileColumns === 3 && tileset.tileRows === 2 && tileset.tileCount === 6, `${tileset.tileColumns}x${tileset.tileRows}`);
    check('Sprite tiles : tileRect', same(tileset.tileRect(4), { x: 13, y: 13, width: 10, height: 10 }), JSON.stringify(tileset.tileRect(4)));
    check('Sprite tiles : getter en copie', (() => { tileset.tiles.width = 99; return tileset.tiles.width === 10; })());
    check('Sprite tiles : tileRect hors limites refusé', throws(() => tileset.tileRect(6)) && throws(() => tileset.tileRect(-1)) && throws(() => rectSprite(4, 4).tileRect(0)));
    check('Sprite tiles : valeurs invalides refusées', throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 0, height: 2 } })) &&
        throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2, spacing: -1 } })) &&
        throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2.5, height: 2 } })));
    check('Sprite tiles : incompatible avec animate', throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, animate: true, tiles: { width: 2, height: 2 } })) &&
        throws(() => { const s = Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2 } }); s.animate = true; }));
    const plain = Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2 } });
    check('Sprite tiles : défauts margin / spacing 0, toJSON', same(plain.tiles, { width: 2, height: 2, margin: 0, spacing: 0, elevations: {}, oneWay: {}, slopes: {} }) && plain.tileCount === 4 &&
        same(tileset.toJSON().tiles, { width: 10, height: 10, margin: 1, spacing: 2, elevations: {}, oneWay: {}, slopes: {} }) && rectSprite(4, 4).tiles === null && !('tiles' in rectSprite(4, 4).toJSON()));
    plain.tiles = null;
    check('Sprite tiles : null retire la grille', plain.tiles === null && plain.tileCount === 0);

    // Drawing: only the tile, at the tile size
    const c = makeCanvas(200, 60, 'tiles');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 60 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const tileEl = GameElement.create({ sprite: tileset, tile: 4, position: { x: 10, y: 10 }, scale: 2 });
    const hits = [];
    const wall = GameElement.create({ sprite: tileset, tile: 0, position: { x: 100, y: 10 }, onCollision: (ent) => hits.push(ent) });
    const hidden = GameElement.create({ sprite: tileset, tile: 1, position: { x: -30, y: 10 } }); // the whole sprite (36 px) would be in view
    scene.add(tileEl); scene.add(wall); scene.add(hidden);
    const player = Entity.create({ sprite: rectSprite(4, 4, 'blue'), physic: true, position: { x: 115, y: 12 } }); // in the sprite, not in the tile
    const drawAll = () => { scene.draw(cam); player.draw(cam); };
    await frame(cam, drawAll);
    check('GameElement tile : seule la tuile est dessinée', eq(px(c, 11, 11), MAGENTA) && eq(px(c, 27, 27), MAGENTA), JSON.stringify([px(c, 11, 11), px(c, 27, 27)]));
    check('GameElement tile : taille de la tuile (x scale)', eq(px(c, 31, 20), BLACK) && eq(px(c, 20, 31), BLACK), JSON.stringify([px(c, 31, 20), px(c, 20, 31)]));
    check('GameElement tile : visibilité à la taille de la tuile', !cam._visibleElements.includes(hidden) && cam._visibleElements.includes(wall));
    check('GameElement tile : hitbox à la taille de la tuile', hits.length === 0);
    player.position = { x: 105, y: 12 };
    await frame(cam, drawAll);
    check('GameElement tile : collision dans la tuile', hits.length === 1 && hits[0] === player, hits.length);
    tileEl.rotate(180);
    await frame(cam, drawAll);
    check('GameElement tile : rotation autour du centre de la tuile', eq(px(c, 11, 11), MAGENTA) && eq(px(c, 27, 27), MAGENTA) && eq(px(c, 31, 20), BLACK),
        JSON.stringify([px(c, 11, 11), px(c, 27, 27), px(c, 31, 20)]));

    // tile / elevation values
    const el = GameElement.create({ sprite: tileset });
    check('GameElement : tile null et elevation 1 par défaut', el.tile === null && el.elevation === 1 && same(el._frame, { x: 0, y: 0, width: 36, height: 24 }));
    check('GameElement tile : valeurs invalides refusées', throws(() => { el.tile = 6; }) && throws(() => { el.tile = -1; }) && throws(() => { el.tile = 1.5; }) &&
        throws(() => GameElement.create({ sprite: rectSprite(4, 4), tile: 0 })));
    el.tile = 5;
    check('GameElement tile : changement de sprite sans tuiles refusé', throws(() => { el.sprite = rectSprite(4, 4); }) && el.sprite === tileset);
    el.tile = null;
    el.sprite = rectSprite(4, 4);
    check('GameElement tile : null puis sprite sans tuiles', el.tile === null && el._frame.width === 4);
    el.elevation = 0;
    check('GameElement elevation : setter et validation', el.elevation === 0 && throws(() => { el.elevation = 'high'; }) && throws(() => { el.elevation = Infinity; }) && el.elevation === 0);
    const floor = GameElement.create({ sprite: tileset, name: 'grass', tile: 2, elevation: 0 });
    check('GameElement : toJSON tile / elevation', floor.toJSON().tile === 2 && floor.toJSON().elevation === 0 && same(GameElement.create(roundTrip({ ...floor.toJSON(), sprite: tileset })).toJSON(), floor.toJSON()));

    // Project: tiles and tile / elevation exported without their default values, then loaded back
    const grid = Sprite.create({ name: 'grid', dimensions: { width: 8, height: 8 }, tiles: { width: 4, height: 4 } });
    const level = Scene.create({ name: 'tiles' });
    level.add(GameElement.create({ sprite: grid, name: 'block', tile: 3 }));
    level.add(GameElement.create({ sprite: tileset, name: 'plain' }));
    level.add(floor);
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); }); // created sprites: drawing not exported
    const sprite = (name) => json.sprites.find((s) => s.name === name);
    const objects = json.scenes[0].objects;
    check('Project.toJSON : tiles sans margin / spacing à 0', same(sprite('grid').tiles, { width: 4, height: 4 }) && same(sprite('tileset').tiles, { width: 10, height: 10, margin: 1, spacing: 2 }),
        JSON.stringify(json.sprites));
    check('Project.toJSON : tile / elevation par défaut omis', objects[0].tile === 3 && !('elevation' in objects[0]) && !('tile' in objects[1]) && !('elevation' in objects[1]) &&
        objects[2].tile === 2 && objects[2].elevation === 0, JSON.stringify(objects));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    const back = loaded.scene('tiles');
    check('Project.load : tiles / tile / elevation relus', loaded.sprite('grid').tileCount === 4 && back.get('block').tile === 3 && back.get('block').elevation === 1 &&
        back.get('plain').tile === null && back.get('grass').tile === 2 && back.get('grass').elevation === 0);
    let json2;
    await warnings(() => { json2 = roundTrip(loaded); });
    check('Project : aller-retour tiles identique', same(json2, json), JSON.stringify(json2).slice(0, 300));
    [scene, level, back].forEach((s) => s._items.forEach(({ el }) => el.destroy?.()));
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- TileMap
await test('tilemap', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const near = (a, b, d = 3) => a.every((v, i) => Math.abs(v - b[i]) <= d);
    // 3 x 2 tiles of 10 px, margin 1, spacing 2: 0 red, 1 green, 2 blue, 3 yellow, 4 magenta, 5 cyan
    const COLORS = ['#f00', '#0f0', '#00f', '#ff0', '#f0f', '#0ff'];
    const MAGENTA = [255, 0, 255, 255], GREEN = [0, 255, 0, 255];
    const tileset = Sprite.create({ name: 'terrain', dimensions: { width: 36, height: 24 }, tiles: { width: 10, height: 10, margin: 1, spacing: 2 } });
    tileset.ctx.fillStyle = '#fff'; tileset.ctx.fillRect(0, 0, 36, 24);
    COLORS.forEach((color, i) => { tileset.ctx.fillStyle = color; tileset.ctx.fillRect(1 + (i % 3) * 12, 1 + Math.floor(i / 3) * 12, 10, 10); });

    // ---- Creation, cells
    check('TileMap.create : tileset et taille requis', throws(() => TileMap.create({ tileset: rectSprite(4, 4), columns: 2, rows: 2 })) &&
        throws(() => TileMap.create({ tileset, columns: 0, rows: 2 })) && throws(() => TileMap.create({ tileset, columns: 2 })));
    const map = TileMap.create({ tileset, columns: 4, rows: 3, position: { x: 10, y: 10 }, scale: 2, name: 'level' });
    check('TileMap.create : un calque vide par défaut', map.layers.length === 1 && map.layer(0).tiles.every((t) => t === -1) && map.layer(0).tiles.length === 12);
    check('TileMap : tailles', map.cellWidth === 20 && map.cellHeight === 20 && map.width === 80 && map.height === 60 && map.columns === 4 && map.rows === 3);
    map.fill(0);
    const deco = map.addLayer({ name: 'deco' });
    map.setTile(1, 1, 4, 'deco');
    check('TileMap : setTile / getTile par nom et index', map.getTile(1, 1, 'deco') === 4 && map.getTile(1, 1, 1) === 4 && map.getTile(1, 1) === 0 && map.getTile(0, 0, 'deco') === -1);
    check('TileMap : cellule / tuile invalides refusées', throws(() => map.setTile(4, 0, 1)) && throws(() => map.getTile(0, -1)) && throws(() => map.setTile(0, 0, 6)) &&
        throws(() => map.setTile(0, 0, -2)) && throws(() => map.layer('missing')) && throws(() => map.addLayer({ name: 'deco' })));
    check('TileMap : cellAt / cellRect', same(map.cellAt(31, 49), { column: 1, row: 1 }) && map.cellAt(9, 20) === null && map.cellAt(90, 20) === null &&
        same(map.cellRect(1, 2), { x: 30, y: 50, width: 20, height: 20 }));

    // ---- Drawing: layers in order, empty cells show the layers below
    const c = makeCanvas(200, 100, 'tilemap');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    scene.add(map);
    await frame(cam, () => scene.draw(cam));
    check('TileMap : calque du bas dessiné', eq(px(c, 12, 12), RED) && eq(px(c, 87, 67), RED), JSON.stringify([px(c, 12, 12), px(c, 87, 67)]));
    check('TileMap : calque du dessus par-dessus', eq(px(c, 40, 40), MAGENTA), JSON.stringify(px(c, 40, 40)));
    check('TileMap : rien hors de la carte', eq(px(c, 92, 40), BLACK) && eq(px(c, 40, 72), BLACK) && eq(px(c, 5, 5), BLACK));
    deco.opacity = 0.5;
    await frame(cam, () => scene.draw(cam));
    check('TileMap : opacité du calque', near(px(c, 40, 40), [255, 0, 128, 255]), JSON.stringify(px(c, 40, 40)));
    deco.visible = false;
    await frame(cam, () => scene.draw(cam));
    check('TileMap : calque masqué', eq(px(c, 40, 40), RED));
    check('TileMap : opacité / visible validés', throws(() => { deco.opacity = 'a'; }) && (deco.opacity = 2, deco.opacity === 1) && (deco.opacity = 1, true) && throws(() => { deco.visible = 1; }));
    deco.visible = true; deco.opacity = 1;
    map.moveLayer('deco', 0);
    await frame(cam, () => scene.draw(cam));
    check('TileMap : moveLayer (deco sous le sol)', map.layer(0) === deco && eq(px(c, 40, 40), RED));
    map.removeLayer('deco');
    check('TileMap : removeLayer', map.layers.length === 1 && throws(() => map.layer('deco')));
    map.fill(1, { column: 1, row: 0, columns: 2, rows: 2 });
    check('TileMap : fill rectangle', same(map.layer(0).tiles, [0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]), JSON.stringify(map.layer(0).tiles));
    map.resize(2, 4);
    check('TileMap : resize garde le coin haut gauche', same(map.layer(0).tiles, [0, 1, 0, 1, 0, 0, -1, -1]) && map.width === 40, JSON.stringify(map.layer(0).tiles));

    // ---- Only the cells in view are drawn, scrolling included
    const big = TileMap.create({ tileset, columns: 1000, rows: 1000 });
    big.fill(1);
    big.setTile(31, 0, 4);
    const ctx = cam.cameraCtx, drawImage = ctx.drawImage;
    let calls = 0;
    ctx.drawImage = function (...args) { calls++; return drawImage.apply(this, args); };
    cam.scrollX(300);
    try { await frame(cam, () => big._processDraw(cam)); } finally { ctx.drawImage = drawImage; }
    check('TileMap : seules les cellules visibles sont dessinées', calls > 0 && calls <= 21 * 11 + 5, String(calls));
    await frame(cam, () => { cam._addToDrawScene([{ el: big, zOrder: 0 }]); });
    check('TileMap : défilement', eq(px(c, 15, 5), MAGENTA) && eq(px(c, 25, 5), GREEN), JSON.stringify([px(c, 15, 5), px(c, 25, 5)]));
    cam.scrollX(0, 'absolute');

    // ---- No gap between tiles with a fractional scale / position
    const odd = TileMap.create({ tileset, columns: 6, rows: 2, scale: 1.3, position: { x: 0.4, y: 0.6 } });
    odd.fill(0);
    await frame(cam, () => { cam._addToDrawScene([{ el: odd, zOrder: 0 }]); });
    const row = [...Array(76).keys()].map((x) => px(c, x + 2, 8));
    check('TileMap : pas de joint entre les tuiles', row.every((p) => p[0] > 200), JSON.stringify(row.find((p) => p[0] <= 200)));

    // ---- Layer tileset: same tile size required
    const other = Sprite.create({ name: 'houses', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10 } });
    const wrong = Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 8, height: 8 } });
    check('TileMap : tileset de calque de même taille', map.addLayer({ name: 'houses', tileset: other }).drawnTileset === other &&
        throws(() => map.addLayer({ tileset: wrong })) && throws(() => map.setTile(0, 0, 2, 'houses')), String(other.tileCount));
    check('TileMap : tiles de calque validés', throws(() => map.addLayer({ tiles: [0, 1] })) && throws(() => map.addLayer({ tiles: [0, 0, 0, 0, 0, 0, 0, 9] })) &&
        map.addLayer({ name: 'full', tiles: [5, 5, 5, 5, 5, 5, 5, 5] }).tiles[7] === 5);
    map.removeLayer('full');

    // ---- JSON: export without the default values, loaded back
    map.setTile(1, 3, 1, 'houses');
    map.layer('houses').opacity = 0.8;
    const level = Scene.create({ name: 'map' });
    level.add(map, 2);
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); }); // created sprites: drawing not exported
    const mapJSON = json.scenes[0].objects[0];
    check('Project.toJSON : sprites des calques collectés', same(json.sprites.map((s) => s.name), ['terrain', 'houses']), JSON.stringify(json.sprites.map((s) => s.name)));
    check('Project.toJSON : TileMap sans valeurs par défaut', same(mapJSON, { type: 'TileMap', zOrder: 2, name: 'level', tileset: 'terrain', columns: 2, rows: 4,
        position: { x: 10, y: 10 }, scale: 2, layers: [{ tiles: [0, 1, 0, 1, 0, 0, -1, -1] }, { name: 'houses', tileset: 'houses', opacity: 0.8, tiles: [-1, -1, -1, -1, -1, -1, -1, 1] }] }), JSON.stringify(mapJSON));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    const back = loaded.scene('map').get('level');
    check('Project.load : TileMap relue', back instanceof TileMap && back.tileset === loaded.sprite('terrain') && back.layer('houses').tileset === loaded.sprite('houses') &&
        back.getTile(1, 3, 'houses') === 1 && back.layer(1).opacity === 0.8 && back.getTile(1, 0) === 1);
    let json2;
    await warnings(() => { json2 = roundTrip(loaded); });
    check('Project : aller-retour TileMap identique', same(json2, json), JSON.stringify(json2).slice(0, 300));
    let error = '';
    try { await Project.load({ ...json, scenes: [{ name: 'bad', objects: [{ ...mapJSON, layers: [{ tileset: 'nope', tiles: [] }] }] }] }); } catch (e) { error = e.message; }
    check('Project.load : tileset de calque inconnu signalé', error.includes('layers[0].tileset "nope" not found'), error);
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Smoothing (Camera / TileMap)
await test('smoothing', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const c = makeCanvas(200, 60, 'smoothing');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 60 }, backgroundColor: '#000' });
    check('Camera smoothing : true par défaut, validé', cam.smoothing === true && throws(() => { cam.smoothing = 'no'; }));
    const sharpCam = Camera.create({ canvas: c, dimensions: { width: 10, height: 10 }, smoothing: false });
    const child = Camera.create({ parent: sharpCam, dimensions: { width: 5, height: 5 } });
    check('Camera smoothing : option, héritée par une caméra enfant', sharpCam.smoothing === false && child.smoothing === false);
    check('Camera smoothing : toJSON', sharpCam.toJSON().smoothing === false && cam.toJSON().smoothing === true);
    child.deleteCamera(child); sharpCam.deleteCamera(sharpCam);

    // A red | blue sprite of 2 x 1 px scaled x 20: smoothed, the middle is a blend; sharp, a clear edge
    const pair = rectSprite(2, 1, 'red', 'blue');
    const ent = Entity.create({ sprite: pair, scale: 20, position: { x: 0, y: 0 }, autoUpdate: false });
    await frame(cam, () => ent.draw(cam));
    const blended = px(c, 18, 10);
    check('Camera smoothing true : image agrandie lissée', blended[0] > 20 && blended[2] > 20, JSON.stringify(blended));
    cam.smoothing = false;
    await frame(cam, () => ent.draw(cam));
    check('Camera smoothing false : pixels nets', eq(px(c, 18, 10), RED) && eq(px(c, 21, 10), BLUE), JSON.stringify([px(c, 18, 10), px(c, 21, 10)]));
    cam.smoothing = true;

    // TileMap: sharp by default; smoothed only when the map and the camera smoothing are both on
    const tileset = Sprite.create({ dimensions: { width: 2, height: 1 }, tiles: { width: 1, height: 1 } });
    tileset.ctx.fillStyle = 'red'; tileset.ctx.fillRect(0, 0, 1, 1); tileset.ctx.fillStyle = 'blue'; tileset.ctx.fillRect(1, 0, 1, 1);
    const map = TileMap.create({ tileset, columns: 4, rows: 1, scale: 20, position: { x: 0, y: 30 } });
    map.fill(0);
    const edge = () => px(c, 79, 35); // last pixel of the last red tile, next to the blue tile in the tileset
    const draw = () => cam._addToDrawScene([{ el: map, zOrder: 0 }]);
    await frame(cam, draw);
    check('TileMap smoothing : false par défaut, bords nets', map.smoothing === false && eq(edge(), RED), JSON.stringify(edge()));
    map.smoothing = true;
    await frame(cam, draw);
    check('TileMap smoothing true + caméra lissée : bord mélangé', !eq(edge(), RED), JSON.stringify(edge()));
    check('TileMap smoothing : n\'affecte pas le reste de la caméra', cam.cameraCtx.imageSmoothingEnabled === true);
    cam.smoothing = false;
    await frame(cam, draw);
    check('TileMap smoothing true + caméra nette : bords nets', eq(edge(), RED), JSON.stringify(edge()));
    check('TileMap smoothing : validé, exporté', throws(() => { map.smoothing = 1; }) && map.toJSON().smoothing === true &&
        TileMap.create({ ...roundTrip(map.toJSON()), tileset }).smoothing === true);
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Blocking: Entity blockedAt / elevations
await test('blocking', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Tiles of 10 px: 0 grass (elevation 0), 1 crate (1), 2 wall (3)
    const tileset = Sprite.create({ name: 'blocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 3 } } });
    check('Sprite tiles : elevations', tileset.tileElevation(0) === 0 && tileset.tileElevation(1) === 1 && tileset.tileElevation(2) === 3 && same(tileset.tiles.elevations, { 1: 1, 2: 3 }));
    check('Sprite tiles : elevations validées', throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2, elevations: { a: 1 } } })) &&
        throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2, elevations: { 1: 'x' } } })));
    const c = makeCanvas(200, 100, 'blocking');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const map = TileMap.create({ tileset, columns: 20, rows: 10, layers: [{ name: 'ground' }, { name: 'walls' }] });
    map.fill(0, { layer: 'ground' });
    map.fill(2, { layer: 'walls', column: 10, rows: 10, columns: 1 });   // wall: x 100..110
    map.setTile(5, 2, 1, 'walls');                                       // crate: x 50..60, y 20..30
    check('TileMap : elevationAt', map.elevationAt(10, 0) === 3 && map.elevationAt(5, 2) === 1 && map.elevationAt(0, 0) === 0);
    const scene = Scene.create();
    scene.add(map);
    const run = async (entity, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); entity.draw(cam); }); };
    const box = rectSprite(8, 8, 'blue');

    // Stopped against the wall, the whole way checked (no tunnelling at high speed)
    const player = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 80, y: 1 }, velocity: { x: 5, y: 0 } });
    await run(player, 4);
    check('blocage : arrêté contre le mur', player.position.x === 92 && player.blocked.right && !player.blocked.left, `${player.position.x} ${JSON.stringify(player.blocked)}`);
    await run(player);
    check('blocage : reste contre le mur', player.position.x === 92 && player.blocked.right);
    player.position = { x: 10, y: 1 }; player.velocity = { x: 300, y: 0 };
    await run(player);
    check('blocage : pas de traversée à grande vitesse', player.position.x === 92, String(player.position.x));
    // Sliding along the wall
    player.position = { x: 90, y: 1 }; player.velocity = { x: 4, y: 3 };
    await run(player);
    check('blocage : glisse le long du mur', player.position.x === 92 && player.position.y === 4 && player.blocked.right && !player.blocked.bottom, JSON.stringify(player.position));
    // Left / top sides
    player.position = { x: 112, y: 1 }; player.velocity = { x: -5, y: -5 };
    await run(player);
    check('blocage : côté gauche / haut (bord de carte non bloquant)', player.position.x === 110 && player.position.y === -4 && player.blocked.left && !player.blocked.top, JSON.stringify(player.position));

    // Elevations: the crate (1) stops the player (blockedAt 1) but not an arrow (blockedAt 2); the wall (3) stops both
    const arrow = Entity.create({ sprite: box, physic: true, blockedAt: 2, position: { x: 40, y: 21 }, velocity: { x: 6, y: 0 } });
    player.position = { x: 40, y: 21 }; player.velocity = { x: 6, y: 0 };
    await run(player, 2); await run(arrow, 2);
    check('hauteurs : la caisse arrête le joueur', player.position.x === 42 && player.blocked.right, String(player.position.x));
    check('hauteurs : la flèche passe au-dessus', arrow.position.x === 52 && !arrow.blocked.right, String(arrow.position.x));
    await run(arrow, 10);
    check('hauteurs : le mur arrête la flèche', arrow.position.x === 92 && arrow.blocked.right, String(arrow.position.x));
    // Not blocked: no physic, blockedAt null, layer not blocking
    const ghost = Entity.create({ sprite: box, blockedAt: 1, position: { x: 90, y: 1 }, velocity: { x: 5, y: 0 } });
    const free = Entity.create({ sprite: box, physic: true, position: { x: 90, y: 1 }, velocity: { x: 5, y: 0 } });
    await run(ghost); await run(free);
    check('blocage : seulement avec physic et blockedAt', ghost.position.x === 95 && free.position.x === 95 && free.blockedAt === null);
    map.layer('walls').blocking = false;
    player.position = { x: 90, y: 1 }; player.velocity = { x: 5, y: 0 };
    await run(player);
    check('blocage : calque non bloquant ignoré', player.position.x === 95 && map.elevationAt(10, 0) === 0);
    map.layer('walls').blocking = true;
    // Inside an obstacle: can move out
    player.position = { x: 101, y: 1 }; player.velocity = { x: 5, y: 0 };
    await run(player);
    check('blocage : sort d\'un obstacle dans lequel il est', player.position.x === 106, String(player.position.x));

    // GameElements: elevation, contact calls onCollision, off-screen elements still block
    const hits = [];
    const crate = GameElement.create({ sprite: rectSprite(10, 10), position: { x: 150, y: 60 }, onCollision: (entity, el) => hits.push(el) });
    const flat = GameElement.create({ sprite: rectSprite(10, 10), position: { x: 130, y: 60 }, elevation: 0 });
    const far = GameElement.create({ sprite: rectSprite(10, 10), position: { x: 260, y: 80 } });
    scene.add(crate); scene.add(flat); scene.add(far);
    player.position = { x: 120, y: 61 }; player.velocity = { x: 5, y: 0 };
    await run(player, 6);
    check('GameElement : elevation 0 traversé, elevation 1 arrête', player.position.x === 142 && player.blocked.right, String(player.position.x));
    check('GameElement : onCollision au contact bloquant', hits.length > 0 && hits.every((h) => h === crate), String(hits.length));
    player.position = { x: 230, y: 81 }; player.velocity = { x: 30, y: 0 };
    await run(player);
    check('GameElement : bloque aussi hors du champ de la caméra', player.position.x === 252, String(player.position.x));
    // Falling on a ground: blocked.bottom
    player.position = { x: 150, y: 40 }; player.velocity = { x: 0, y: 7 };
    await run(player, 4);
    check('blocage : posé sur un sol (blocked.bottom)', player.position.y === 52 && player.blocked.bottom, String(player.position.y));
    check('blockedAt : validé', throws(() => { player.blockedAt = 0; }) && throws(() => { player.blockedAt = '1'; }) && (() => { player.blockedAt = null; player.blockedAt = 1; return true; })());

    // JSON
    map.layer('walls').blocking = false;
    const level = Scene.create({ name: 'blocking' });
    level.add(map); level.add(Entity.create({ sprite: box, name: 'hero', physic: true, blockedAt: 1 }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); });
    const objects = json.scenes[0].objects;
    check('Project.toJSON : elevations, blockedAt, blocking', same(json.sprites.find((s) => s.name === 'blocks').tiles, { width: 10, height: 10, elevations: { 1: 1, 2: 3 } }) &&
        objects[1].blockedAt === 1 && objects[0].layers[1].blocking === false && !('blocking' in objects[0].layers[0]), JSON.stringify([json.sprites, objects[1], objects[0].layers.map((l) => l.blocking)]));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    check('Project.load : elevations, blockedAt, blocking relus', loaded.sprite('blocks').tileElevation(2) === 3 && loaded.scene('blocking').get('hero').blockedAt === 1 &&
        loaded.scene('blocking')._items[0].el.layer('walls').blocking === false);
    cam.deleteCamera(cam);
});

await test('gravity', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Tiles of 10 px: 0 empty, 1 block (elevation 1). Floor on row 9 (y 90..100), wall on column 19 (x 190..200)
    const tileset = Sprite.create({ name: 'gblocks', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    const c = makeCanvas(200, 100, 'gravity');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const map = TileMap.create({ tileset, columns: 20, rows: 10 });
    map.fill(1, { row: 9, rows: 1 });
    map.fill(1, { column: 19, columns: 1 });
    map.setTile(3, 0, 1); // Ceiling: x 30..40, y 0..10
    const scene = Scene.create();
    scene.add(map);
    const run = async (entity, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); entity.draw(cam); }); };
    const box = rectSprite(8, 8, 'blue');

    // Fall: the fall speed grows by the gravity each update
    const lands = [];
    const player = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 10, y: 20 }, gravity: { y: 1 }, onLand: (entity, speed) => lands.push(speed) });
    await run(player, 3);
    check('gravité : chute accélérée', player.position.y === 26 && player.fallSpeed === 3 && !player.grounded, `${player.position.y} ${player.fallSpeed}`);
    player.maxFallSpeed = 4;
    await run(player, 3);
    check('gravité : maxFallSpeed', player.position.y === 38 && player.fallSpeed === 4, `${player.position.y} ${player.fallSpeed}`);
    // Landing on the floor
    await run(player, 20);
    check('gravité : posé sur le sol', player.position.y === 82 && player.grounded && player.blocked.bottom && player.fallSpeed === 0, `${player.position.y} ${player.fallSpeed}`);
    check('onLand : appelé une fois avec la vitesse', lands.length === 1 && lands[0] > 0, JSON.stringify(lands));
    await run(player, 3);
    check('gravité : reste au sol, onLand pas rappelé', player.position.y === 82 && player.grounded && lands.length === 1);
    // Walking on the ground keeps grounded
    player.velocity = { x: 2, y: 0 };
    await run(player, 2);
    check('gravité : marche au sol', player.position.x === 14 && player.position.y === 82 && player.grounded, JSON.stringify(player.position));
    player.velocity = { x: 0, y: 0 };
    // Jump
    player.jump(5);
    await run(player);
    check('jump : part contre la gravité', player.position.y === 78 && player.fallSpeed === -4 && !player.grounded, `${player.position.y} ${player.fallSpeed}`);
    await run(player, 20);
    check('jump : retombe au sol, onLand', player.position.y === 82 && player.grounded && lands.length === 2, `${player.position.y} ${lands}`);
    // Ceiling: the jump stops against it
    player.position = { x: 31, y: 30 }; player.fallSpeed = 0;
    player.jump(25);
    await run(player);
    check('jump : arrêté par un plafond', player.position.y === 10 && player.fallSpeed === 0 && player.blocked.top && !player.grounded, `${player.position.y} ${player.fallSpeed}`);

    // Other directions
    const up = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 32, y: 30 }, gravity: { y: -2 } });
    await run(up, 10);
    check('gravité vers le haut : posé au plafond', up.position.y === 10 && up.grounded && up.blocked.top, String(up.position.y));
    const side = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 150, y: 40 }, gravity: { x: 3 } });
    await run(side, 10);
    check('gravité vers la droite : contre le mur', side.position.x === 182 && side.grounded && side.blocked.right, String(side.position.x));
    side.jump(6);
    await run(side);
    check('gravité vers la droite : jump vers la gauche', side.position.x === 179 && !side.grounded, String(side.position.x));

    // No physic: no gravity. No blockedAt: falls forever
    const ghost = Entity.create({ sprite: box, position: { x: 60, y: 20 }, gravity: { y: 1 } });
    await run(ghost, 3);
    check('gravité : ignorée sans physic', ghost.position.y === 20 && !ghost.grounded);
    const debris = Entity.create({ sprite: box, physic: true, position: { x: 60, y: 20 }, gravity: { y: 5 } });
    await run(debris, 10);
    check('gravité : sans blockedAt, traverse le sol', debris.position.y > 100 && !debris.grounded, String(debris.position.y));
    // Created on the ground: onLand not called at the first update
    let landed = 0;
    const standing = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 100, y: 82 }, gravity: { y: 1 }, onLand: () => landed++ });
    await run(standing, 2);
    check('onLand : pas appelé au départ', standing.grounded && landed === 0);

    // Validation
    check('gravity : validée', throws(() => { player.gravity = { x: 1, y: 1 }; }) && throws(() => { player.gravity = { z: 1 }; }) &&
        throws(() => { player.gravity = { y: '1' }; }) && throws(() => { player.gravity = 2; }));
    player.gravity = { x: 0, y: 0 };
    check('gravity : {x:0,y:0} = pas de gravité', player.gravity === null && throws(() => player.jump(3)));
    player.gravity = { x: 0, y: 2 };
    check('gravity : getter sur un axe', JSON.stringify(player.gravity) === '{"y":2}');
    check('maxFallSpeed / jump / onLand : validés', throws(() => { player.maxFallSpeed = 0; }) && throws(() => player.jump(0)) &&
        throws(() => { player.onLand = 3; }) && throws(() => { player.fallSpeed = NaN; }));

    // JSON
    const handlers = { land() {} };
    const level = Scene.create({ name: 'gravity' });
    level.add(Entity.create({ sprite: box, name: 'hero', physic: true, blockedAt: 1, gravity: { y: 0.5 }, maxFallSpeed: 8, onLand: handlers.land }));
    level.add(Entity.create({ sprite: box, name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level], handlers })); });
    const [hero, plain] = json.scenes[0].objects;
    check('Project.toJSON : gravity, maxFallSpeed, onLand', JSON.stringify(hero.gravity) === '{"y":0.5}' && hero.maxFallSpeed === 8 && hero.onLand === 'land' &&
        !('gravity' in plain) && !('maxFallSpeed' in plain) && !('onLand' in plain), JSON.stringify([hero, plain]));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json, { handlers }); });
    const back = loaded.scene('gravity').get('hero');
    check('Project.load : gravity, maxFallSpeed, onLand relus', back.gravity.y === 0.5 && back.maxFallSpeed === 8 && back.onLand === handlers.land);
    cam.deleteCamera(cam);
});

await test('onUpdate', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(100, 100, 'onUpdate');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'red');
    const calls = [];
    const scene = Scene.create({ onUpdate: () => calls.push('scene') });
    // The velocity set in onUpdate applies in the same frame (called before the move)
    const walker = Entity.create({ sprite: box, name: 'walker', onUpdate: (e) => { calls.push('entity:' + e.position.x); e.velocity = { x: 2, y: 0 }; } });
    const hidden = Entity.create({ sprite: box, visible: false, onUpdate: () => calls.push('hidden') });
    const manual = Entity.create({ sprite: box, autoUpdate: false, onUpdate: () => calls.push('manual') });
    const far = GameElement.create({ sprite: box, position: { x: 500, y: 500 }, onUpdate: (el) => calls.push('element:' + (el === far)) });
    [walker, hidden, manual, far].forEach((obj) => scene.add(obj));
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    await run();
    check('onUpdate : scène puis objets, avant le déplacement', calls[0] === 'scene' && calls.includes('entity:0') && walker.position.x === 2, JSON.stringify(calls));
    check('onUpdate : entité cachée et élément hors de la vue appelés', calls.includes('hidden') && calls.includes('element:true'));
    check('onUpdate : pas appelé sans autoUpdate', !calls.includes('manual'));
    manual.update();
    check('onUpdate : appelé par update()', calls.includes('manual'));
    await run(2);
    check('onUpdate : une fois par image', calls.filter((x) => x === 'scene').length === 3 && calls.filter((x) => x.startsWith('entity')).length === 3 && walker.position.x === 6);

    // Destroyed in its own onUpdate: no move, not drawn in this frame
    const doomed = Entity.create({ sprite: box, name: 'doomed', position: { x: 50, y: 50 }, velocity: { x: 5, y: 0 }, onUpdate: (e) => e.destroy() });
    const vanishing = GameElement.create({ sprite: box, name: 'vanishing', position: { x: 20, y: 70 }, onUpdate: (el) => el.destroy() });
    scene.add(doomed); scene.add(vanishing);
    await run();
    check('onUpdate : entité détruite, ni déplacée ni dessinée', doomed.position.x === 50 && !scene.get('doomed') && eq(px(c, 55, 55), BLACK), JSON.stringify(px(c, 55, 55)));
    check('onUpdate : élément détruit, pas dessiné', !scene.get('vanishing') && eq(px(c, 25, 75), BLACK), JSON.stringify(px(c, 25, 75)));
    // Added again: updated and drawn again
    doomed.onUpdate = null;
    scene.add(doomed);
    await run();
    check('onUpdate : ajoutée à nouveau, mise à jour et dessinée', doomed.position.x === 55 && eq(px(c, 57, 55), RED), JSON.stringify(px(c, 57, 55)));
    check('onUpdate : validé', throws(() => { walker.onUpdate = 3; }) && throws(() => { far.onUpdate = 'x'; }) &&
        throws(() => Entity.create({ sprite: box, onUpdate: {} })));

    // JSON: exported and loaded as handler names
    const handlers = { patrol() {}, glow() {} };
    const level = Scene.create({ name: 'behaviours' });
    level.add(Entity.create({ sprite: box, name: 'slime', onUpdate: handlers.patrol }));
    level.add(GameElement.create({ sprite: box, name: 'torch', onUpdate: handlers.glow }));
    level.add(Entity.create({ sprite: box, name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level], handlers })); });
    const [slime, torch, plain] = json.scenes[0].objects;
    check('Project.toJSON : onUpdate', slime.onUpdate === 'patrol' && torch.onUpdate === 'glow' && !('onUpdate' in plain), JSON.stringify(json.scenes[0].objects));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json, { handlers }); });
    const back = loaded.scene('behaviours');
    check('Project.load : onUpdate relu', back.get('slime').onUpdate === handlers.patrol && back.get('torch').onUpdate === handlers.glow && back.get('plain').onUpdate === null);
    cam.deleteCamera(cam);
});

await test('clone', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(100, 100, 'clone');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'red');
    const run = async (scene, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    const sheet = Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, frameRate: 1, list: [{ name: 'walk', start: 0, end: 3 }] } });

    const fox = Entity.create({ sprite: box, name: 'fox' });
    const patrol = (e) => { e.steps++; };
    const land = () => {};
    const slime = Entity.create({ sprite: sheet, name: 'slime', currentAnimation: 'walk', position: { x: 10, y: 20 }, scale: 2, physic: true, blockedAt: 1,
        elevation: 1, plane: 2, gravity: { y: 0.5 }, maxFallSpeed: 6, velocity: { x: 1, y: 0 }, flippedX: true, angle: 90, origin: { x: 5, y: 5 },
        opacity: 0.5, onUpdate: patrol, onLand: land }, [{ steps: 0, route: [{ x: 1 }, { x: 2 }], stats: { life: 3 }, target: fox, hit() { this.stats.life--; } }]);
    const scene = Scene.create();
    scene.add(slime);
    slime.addColisionWithEntity(fox, () => {});
    await run(scene, 3);
    const copy = slime.clone();
    check('clone : options copiées', copy.sprite === sheet && copy.name === 'slime' && copy.position.x === slime.position.x && copy.scale === 2 && copy.physic &&
        copy.blockedAt === 1 && copy.elevation === 1 && copy.plane === 2 && copy.gravity.y === 0.5 && copy.maxFallSpeed === 6 && copy.velocity.x === 1 &&
        copy.flippedX && copy.angle === 90 && copy.origin.x === 5 && copy.opacity === 0.5);
    check('clone : handlers copiés', copy.onUpdate === patrol && copy.onLand === land);
    check('clone : état copié en profondeur', copy.steps === 3 && copy.route !== slime.route && copy.route[1] !== slime.route[1] && copy.route[1].x === 2 &&
        copy.stats !== slime.stats);
    copy.hit();
    copy.route.push({ x: 9 });
    check('clone : état indépendant', copy.stats.life === 2 && slime.stats.life === 3 && slime.route.length === 2);
    check('clone : références gardées (entités, fonctions)', copy.target === fox && copy.hit === slime.hit);
    check('clone : objets à part (position, vitesse)', copy.position !== slime.position && copy.velocity !== slime.velocity);
    check('clone : animation depuis sa première image', copy.currentAnimation.animationName === 'walk' && copy.currentAnimation.currentFrame === 0 && slime.currentAnimation.currentFrame > 0,
        `${copy.currentAnimation.currentFrame} / ${slime.currentAnimation.currentFrame}`);
    check('clone : physique remise à zéro', copy.fallSpeed === 0 && slime.fallSpeed > 0 && !copy.grounded && !Object.values(copy.blocked).some(Boolean), `${copy.fallSpeed} ${slime.fallSpeed} ${copy.grounded}`);
    check('clone : collisions non copiées, dans aucune scène', copy.physics.length === 0 && slime.physics.length === 1 && scene.get('slime') === slime);
    // Options and assigns replace the copied values
    const big = slime.clone({ position: { x: 70, y: 5 }, name: 'boss', scale: 3 }, [{ stats: { life: 10 }, steps: 0 }]);
    check('clone : options et assigns remplacent la copie', big.position.x === 70 && big.name === 'boss' && big.scale === 3 && big.stats.life === 10 && big.steps === 0 &&
        big.route.length === 2 && slime.name === 'slime');
    check('clone : arguments validés', throws(() => slime.clone(3)) && throws(() => slime.clone({}, { life: 1 })));
    // A cycle in the state stays a cycle
    const node = { name: 'a' }; node.self = node;
    const looped = Entity.create({ sprite: box }, [{ node }]).clone();
    check('clone : cycle gardé', looped.node !== node && looped.node.self === looped.node);
    // The clone lives its own life once added
    scene.add(copy);
    const before = slime.steps;
    await run(scene);
    check('clone : ajouté à une scène, mis à jour', copy.steps === 4 && slime.steps === before + 1);
    copy.destroy();
    check('clone : détruit sans toucher l\'original', !scene.get('slime') || scene.get('slime') === slime);

    // GameElement
    const touch = () => {}, blink = () => {};
    const tileset = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10 } });
    const lift = GameElement.create({ sprite: tileset, tile: 1, name: 'lift', elevation: 2, plane: 1, visible: false, opacity: 0.3, position: { x: 4, y: 8 },
        scale: 2, flippedY: true, angle: 45, onCollision: touch, onUpdate: blink }, [{ route: [1, 2, 3] }]);
    const lift2 = lift.clone({ position: { x: 50, y: 8 } });
    check('GameElement.clone : options, handlers et état', lift2.sprite === tileset && lift2.tile === 1 && lift2.name === 'lift' && lift2.elevation === 2 && lift2.plane === 1 &&
        !lift2.visible && lift2.opacity === 0.3 && lift2.position.x === 50 && lift.position.x === 4 && lift2.scale === 2 && lift2.flippedY && lift2.angle === 45 &&
        lift2.onCollision === touch && lift2.onUpdate === blink && lift2.route !== lift.route && lift2.route.join() === '1,2,3');

    // ParticleEmitter: options and name copied, options replace them
    const sparks = ParticleEmitter.create({ position: { x: 5, y: 6 }, lifetime: { min: 0.5, max: 1 }, name: 'sparks' });
    const more = sparks.clone({ position: { x: 50, y: 60 } });
    check('ParticleEmitter.clone : options, nom, remplacement', more.name === 'sparks' && more.lifetime.min === 0.5 && more.position.x === 50 && sparks.position.x === 5 &&
        more.lifetime !== sparks.lifetime);
    cam.deleteCamera(cam);
});

await test('groups', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(200, 100, 'groups');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'blue');
    const scene = Scene.create();
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };

    // The player collides with the coins, the slimes and the spikes, not the bats
    const touched = [];
    const player = Entity.create({ sprite: box, name: 'player', physic: true, blockedAt: 1, position: { x: 50, y: 10 }, collidesWith: ['coin', 'slime', 'spike', 'coin'],
        onCollision: (self, other) => { touched.push(other.name); if (other.group === 'coin') other.destroy(); } });
    const coin = Entity.create({ sprite: box, name: 'coin1', group: 'coin', position: { x: 55, y: 10 } });
    const bat = Entity.create({ sprite: box, name: 'bat', group: 'bat', position: { x: 52, y: 12 } });
    const spike = GameElement.create({ sprite: box, name: 'spike', group: 'spike', elevation: 0, position: { x: 45, y: 15 } });
    // A slime stopping the player (elevation 1 >= blockedAt 1): touching without overlapping
    const slime = Entity.create({ sprite: box, name: 'slime', group: 'slime', elevation: 1, position: { x: 80, y: 10 } });
    [player, coin, bat, spike, slime].forEach((obj) => scene.add(obj));
    check('groupes : collidesWith sans doublon', JSON.stringify(player.collidesWith) === '["coin","slime","spike"]');
    await run();
    check('groupes : pièce et pic touchés, chauve-souris ignorée', touched.includes('coin1') && touched.includes('spike') && !touched.includes('bat'), JSON.stringify(touched));
    check('groupes : pièce détruite dans onCollision', !scene.get('coin1') && touched.filter((n) => n === 'coin1').length === 1);
    touched.length = 0;
    player.velocity = { x: 4, y: 0 };
    await run(10);
    check('groupes : entité qui bloque = collision', player.blocked.right && touched.includes('slime'), JSON.stringify([player.position.x, touched.slice(-3)]));
    player.velocity = { x: 0, y: 0 };
    // A clone added during the game is found at once (next frame), without any list
    const coin2 = coin.clone({ name: 'coin2', position: { x: player.position.x, y: 10 } });
    scene.add(coin2);
    touched.length = 0;
    await run();
    check('groupes : clone ajouté en jeu touché', touched.includes('coin2') && !scene.get('coin2'), JSON.stringify(touched));
    // Without physic: no collision
    player.physic = false;
    const coin3 = coin.clone({ name: 'coin3', position: { x: player.position.x, y: 10 } });
    scene.add(coin3);
    touched.length = 0;
    await run();
    check('groupes : sans physic, pas de collision', touched.length === 0 && !!scene.get('coin3'));
    player.physic = true;
    // A group can be changed during the game
    bat.group = 'coin';
    bat.position = { x: player.position.x, y: 12 };
    touched.length = 0;
    await run();
    check('groupes : groupe changé en jeu', touched.includes('bat'), JSON.stringify(touched));
    // getGroup
    const more = GameElement.create({ sprite: box, name: 'spike2', group: 'spike', position: { x: 150, y: 80 } });
    scene.add(more);
    check('Scene.getGroup', JSON.stringify(scene.getGroup('spike').map((o) => o.name)) === '["spike","spike2"]' && scene.getGroup('nope').length === 0 && scene.getGroup(3).length === 0);
    check('groupes : validés', throws(() => { coin.group = ''; }) && throws(() => { coin.group = 3; }) && throws(() => { player.collidesWith = 'coin'; }) &&
        throws(() => { player.collidesWith = ['']; }) && throws(() => { player.onCollision = 1; }) && throws(() => GameElement.create({ sprite: box, group: {} })));
    player.collidesWith = null;
    check('groupes : collidesWith null = aucun', player.collidesWith.length === 0);
    // clone copies the group, collidesWith and onCollision
    const hunter = Entity.create({ sprite: box, group: 'enemy', collidesWith: ['player'], onCollision: () => {} });
    const twin = hunter.clone();
    check('groupes : copiés par clone', twin.group === 'enemy' && twin.collidesWith[0] === 'player' && twin.onCollision === hunter.onCollision &&
        spike.clone().group === 'spike');

    // JSON
    const handlers = { touch() {} };
    const level = Scene.create({ name: 'groups' });
    level.add(Entity.create({ sprite: box, name: 'hero', physic: true, collidesWith: ['coin'], onCollision: handlers.touch }));
    level.add(Entity.create({ sprite: box, name: 'gold', group: 'coin' }));
    level.add(GameElement.create({ sprite: box, name: 'thorn', group: 'spike' }));
    level.add(Entity.create({ sprite: box, name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level], handlers })); });
    const [hero, gold, thorn, plain] = json.scenes[0].objects;
    check('Project.toJSON : group, collidesWith, onCollision', JSON.stringify(hero.collidesWith) === '["coin"]' && hero.onCollision === 'touch' && gold.group === 'coin' &&
        thorn.group === 'spike' && !('group' in plain) && !('collidesWith' in plain) && !('onCollision' in plain), JSON.stringify(json.scenes[0].objects));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json, { handlers }); });
    const back = loaded.scene('groups');
    check('Project.load : group, collidesWith, onCollision relus', back.get('hero').collidesWith[0] === 'coin' && back.get('hero').onCollision === handlers.touch &&
        back.get('gold').group === 'coin' && back.get('thorn').group === 'spike' && back.getGroup('coin').length === 1);
    cam.deleteCamera(cam);
});

await test('spatial grid', async () => {
    // The grid itself
    const objs = [0, 1, 2, 3].map((i) => ({ name: 'o' + i, box: { left: i * 100, right: i * 100 + 10, top: 0, bottom: 10 } }));
    objs.push({ name: 'big', box: { left: -5000, right: 5000, top: -5000, bottom: 5000 } });
    const grid = new SpatialGrid(objs, (o) => o.box);
    const names = (list) => list.map((o) => o.name).join();
    check('grille : taille des cellules (2 x taille moyenne, bornée)', grid.cellSize === 512, grid.cellSize);
    const small = new SpatialGrid(objs.slice(0, 4), (o) => o.box);
    check('grille : objets proches seulement, dans l\'ordre du groupe, gros objet toujours rendu', small.cellSize === 20 &&
        names(small.query({ left: 95, right: 105, top: 0, bottom: 5 })) === 'o1' && names(small.query({ left: 195, right: 305, top: 0, bottom: 5 })) === 'o2,o3' &&
        names(grid.query({ left: 2000, right: 2010, top: 0, bottom: 5 })) === 'big', names(small.query({ left: 195, right: 305, top: 0, bottom: 5 })));
    check('grille : objets qui se touchent (bord commun)', names(small.query({ left: 110, right: 120, top: 0, bottom: 10 })) === 'o1');
    objs[3].box = { left: 0, right: 10, top: 0, bottom: 10 };
    small.move(objs[3], objs[3].box);
    check('grille : objet déplacé', names(small.query({ left: 2, right: 4, top: 2, bottom: 4 })) === 'o0,o3' && names(small.query({ left: 300, right: 305, top: 0, bottom: 5 })) === '');
    check('grille : boîte immense = tout le groupe', small.query({ left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 }).length === 4);

    // Same collisions, in the same order, with the grid and without (every object tested)
    const c = makeCanvas(320, 200, 'spatial grid');
    const box8 = rectSprite(8, 8, 'yellow'), box16 = rectSprite(16, 16, 'green');
    async function play(gridMin) {
        Camera._gridMin = gridMin;
        let seed = 7;
        const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        const cam = Camera.create({ canvas: c, dimensions: { width: 320, height: 200 }, backgroundColor: '#000' });
        const scene = Scene.create();
        const log = [];
        let frameNo = 0;
        const place = (e) => { e.position = { x: Math.floor(random() * 300), y: Math.floor(random() * 180) }; };
        // Enemies: some block (elevation 1), they wander
        for (let i = 0; i < 150; i++) {
            const e = Entity.create({ sprite: box16, name: 'e' + i, group: 'enemy', physic: true, elevation: i % 3 ? null : 1,
                velocity: { x: Math.round(random() * 4 - 2), y: Math.round(random() * 4 - 2) } });
            place(e);
            scene.add(e);
        }
        // Projectiles: a hit enemy jumps elsewhere (position setter during the frame), the projectile too
        for (let i = 0; i < 30; i++) {
            const b = Entity.create({ sprite: box8, name: 'b' + i, group: 'bullet', physic: true, collidesWith: ['enemy', 'wall'],
                velocity: { x: Math.round(random() * 10 - 5), y: Math.round(random() * 10 - 5) },
                onCollision: (self, other) => { log.push(`${frameNo}:${self.name}>${other.name}`); if (other.group === 'enemy') place(other); place(self); } });
            place(b);
            scene.add(b);
        }
        // Moving walls (elements moved by their onUpdate)
        for (let i = 0; i < 40; i++) {
            const w = GameElement.create({ sprite: box16, name: 'w' + i, group: 'wall', elevation: 0, onUpdate: (el) => { el.position = { x: (el.position.x + 3) % 320, y: el.position.y }; } });
            w.position = { x: Math.floor(random() * 300), y: Math.floor(random() * 180) };
            scene.add(w);
        }
        // A player stopped by the blocking enemies: touching them counts
        const player = Entity.create({ sprite: box16, name: 'player', physic: true, blockedAt: 1, velocity: { x: 2, y: 1 }, collidesWith: ['enemy'],
            position: { x: 10, y: 10 }, onCollision: (self, other) => log.push(`${frameNo}:player>${other.name}`) });
        scene.add(player);
        for (frameNo = 0; frameNo < 25; frameNo++) await frame(cam, () => scene.draw(cam));
        const near = cam._groupCandidates('enemy', { left: 0, right: 20, top: 0, bottom: 20 }).length;
        cam.deleteCamera(cam);
        return { log, near };
    }
    const linear = await play(Infinity);
    const gridded = await play(0);
    Camera._gridMin = 32;
    check('grille : mêmes collisions dans le même ordre qu\'en testant tout', linear.log.length > 50 && linear.log.join() === gridded.log.join(),
        `${linear.log.length} / ${gridded.log.length}, first difference: ${linear.log.find((v, i) => v !== gridded.log[i])}`);
    check('grille : peu de candidats testés', linear.near === 150 && gridded.near < 30, `${linear.near} / ${gridded.near}`);
    check('grille : entité bloquée par une autre = collision (grille)', gridded.log.some((l) => l.includes('player>')));
});

await test('obstacle grid', async () => {
    // Same moves, blocks and riders with the grid of the obstacles and without it (every obstacle tested)
    const c = makeCanvas(400, 240, 'obstacle grid');
    const box8 = rectSprite(8, 8, 'orange'), box12 = rectSprite(12, 12, 'red'), plank = rectSprite(40, 6, 'brown');
    const tileset = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    async function play(gridMin) {
        Camera._gridMin = gridMin;
        let seed = 11;
        const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 240 }, backgroundColor: '#000' });
        const scene = Scene.create();
        const map = TileMap.create({ tileset, columns: 40, rows: 24 });
        map.fill(1, { row: 23, rows: 1 });
        map.fill(1, { column: 0, columns: 1 }); map.fill(1, { column: 39, columns: 1 });
        scene.add(map);
        const log = [];
        let frameNo = 0;
        // Crowd blocking each other, wandering; some jump elsewhere during the frame (position setter)
        const crowd = [];
        for (let i = 0; i < 120; i++) {
            const e = Entity.create({ sprite: box12, name: 'e' + i, physic: true, blockedAt: 1, elevation: 1,
                velocity: { x: Math.round(random() * 6 - 3), y: Math.round(random() * 6 - 3) },
                onUpdate: (self) => { if (frameNo % 7 === i % 7 && i % 5 === 0) self.position = { x: 20 + Math.floor(random() * 340), y: 20 + Math.floor(random() * 180) }; } });
            e.position = { x: 20 + Math.floor(random() * 340), y: 20 + Math.floor(random() * 180) };
            crowd.push(e);
            scene.add(e, 1);
        }
        // Walls (some one-way), moved by their behaviour
        for (let i = 0; i < 30; i++) {
            const w = GameElement.create({ sprite: box12, name: 'w' + i, elevation: 1, oneWay: i % 3 === 0 ? 'top' : null,
                onUpdate: (el) => { if (i % 2) el.position = { x: 20 + (el.position.x + 1) % 340, y: el.position.y }; } });
            w.position = { x: 20 + Math.floor(random() * 340), y: 20 + Math.floor(random() * 180) };
            scene.add(w, 0);
        }
        // Moving platforms carrying fallers
        const fallers = [];
        for (let i = 0; i < 6; i++) {
            const p = Entity.create({ sprite: plank, name: 'p' + i, elevation: 2, oneWay: i % 2 ? 'top' : null, carries: true,
                position: { x: 30 + i * 55, y: 150 }, velocity: { x: i % 2 ? 1 : -1, y: i % 3 ? -0.5 : 0.5 } });
            scene.add(p, 2);
            const f = Entity.create({ sprite: box8, name: 'f' + i, physic: true, blockedAt: 2, gravity: { y: 0.4 }, position: { x: 40 + i * 55, y: 130 } });
            fallers.push(f);
            scene.add(f, 3);
        }
        for (frameNo = 0; frameNo < 40; frameNo++) {
            await frame(cam, () => scene.draw(cam));
            const state = [...crowd, ...fallers].map((e) => `${e.name}:${e.position.x.toFixed(3)},${e.position.y.toFixed(3)},${Object.keys(e.blocked).filter((k) => e.blocked[k]).join('')},${e.standingOn?.name ?? ''}`);
            log.push(state.join(' '));
        }
        const candidates = cam._obstacleCandidates({ left: 100, right: 110, top: 100, bottom: 110 }).length;
        const riders = fallers.filter((f) => f.standingOn).length;
        cam.deleteCamera(cam);
        return { log, candidates, riders };
    }
    const linear = await play(Infinity);
    const gridded = await play(0);
    Camera._gridMin = 32;
    const diff = linear.log.findIndex((v, i) => v !== gridded.log[i]);
    check('grille des obstacles : mêmes positions, blocages et plateformes qu\'en testant tout', diff === -1,
        diff === -1 ? '' : `frame ${diff}: ${linear.log[diff].split(' ').find((v, i) => v !== gridded.log[diff].split(' ')[i])} / ${gridded.log[diff].split(' ').find((v, i) => v !== linear.log[diff].split(' ')[i])}`);
    check('grille des obstacles : peu de candidats, la carte toujours', linear.candidates === 157 && gridded.candidates < 25 && gridded.candidates >= 1, `${linear.candidates} / ${gridded.candidates}`);
    check('grille des obstacles : scène qui bloque vraiment (transport, blocages)', linear.riders > 0 && /,(left|right|top|bottom)/.test(linear.log[39]), linear.riders);
});

await test('input', async () => {
    const c = makeCanvas(40, 20, 'input');
    const cam = Camera.create({ canvas: c, dimensions: { width: 40, height: 20 } });
    const seen = [];
    cam.onUpdate = () => seen.push({ down: Input.isDown('KeyJ'), pressed: Input.wasPressed('KeyJ'), released: Input.wasReleased('KeyJ') });
    const key = (type, code, options = {}, target = window) => {
        const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...options });
        target.dispatchEvent(event);
        return event;
    };
    const pointer = (type, options) => window.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', ...options }));
    Input.isDown('KeyJ'); // Starts listening
    await sleep(1100);    // The cameras of the previous tests are no longer the clock of the inputs
    await frame(cam);

    // ---- Keys: held at once, pressed / released during one frame (the camera frame)
    key('keydown', 'KeyJ');
    const before = Input.isDown('KeyJ') && !Input.wasPressed('KeyJ');
    await frame(cam);
    key('keydown', 'KeyJ', { repeat: true }); // Auto-repeat: not a new press
    await frame(cam);
    key('keyup', 'KeyJ');
    await frame(cam);
    await frame(cam);
    check('entrées : touche tenue tout de suite, appuyée pendant une frame', before &&
        JSON.stringify(seen.slice(-4)) === JSON.stringify([{ down: true, pressed: true, released: false }, { down: true, pressed: false, released: false },
            { down: false, pressed: false, released: true }, { down: false, pressed: false, released: false }]), JSON.stringify(seen.slice(-4)));
    // A press shorter than a frame is seen once
    key('keydown', 'KeyJ'); key('keyup', 'KeyJ');
    await frame(cam);
    await frame(cam);
    check('entrées : appui plus court qu\'une frame vu une fois', JSON.stringify(seen.slice(-2)) ===
        JSON.stringify([{ down: false, pressed: true, released: true }, { down: false, pressed: false, released: false }]), JSON.stringify(seen.slice(-2)));
    check('entrées : plusieurs noms (un seul suffit)', (key('keydown', 'KeyK'), Input.isDown('KeyJ', 'KeyK')) && !Input.isDown('KeyJ', 'KeyL'));
    key('keyup', 'KeyK');

    // ---- Actions
    Input.bind('jump', ['Space', 'ArrowUp', 'KeyW']);
    key('keydown', 'ArrowUp');
    await frame(cam);
    check('entrées : action liée à plusieurs touches', Input.isDown('jump') && Input.wasPressed('jump') && !Input.isDown('Space') &&
        JSON.stringify(Input.keysOf('jump')) === '["Space","ArrowUp","KeyW"]' && Input.keysOf('nothing') === null &&
        JSON.stringify(Input.bindings) === '{"jump":["Space","ArrowUp","KeyW"]}');
    key('keyup', 'ArrowUp');
    Input.bind('jump', 'KeyZ');
    check('entrées : action liée à nouveau (remplacée), supprimée', JSON.stringify(Input.keysOf('jump')) === '["KeyZ"]' &&
        (Input.unbind('jump'), Input.keysOf('jump') === null && JSON.stringify(Input.bindings) === '{}'));
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    check('entrées : valeurs invalides refusées', throws(() => Input.bind('', ['Space'])).includes('action') && throws(() => Input.bind('a', [3])).includes('keys') &&
        throws(() => Input.isDown(3)).includes('strings') && throws(() => { Input.bindings = []; }).includes('object') &&
        throws(() => new Input()).includes('static'));
    Input.bindings = { left: ['ArrowLeft', 'KeyA'], right: 'ArrowRight' };
    check('entrées : bindings remplacés', JSON.stringify(Input.bindings) === '{"left":["ArrowLeft","KeyA"],"right":["ArrowRight"]}');
    Input.bindings = {};

    // ---- Default action of the browser: arrows and Space by default, the context menu on demand
    const arrow = key('keydown', 'ArrowDown'), letter = key('keydown', 'KeyQ');
    key('keyup', 'ArrowDown'); key('keyup', 'KeyQ');
    const menu = () => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    const menuBefore = menu();
    Input.preventDefault = [...Input.preventDefault, 'MouseRight'];
    check('entrées : action par défaut empêchée (flèches, Espace, clic droit à la demande)', arrow.defaultPrevented && !letter.defaultPrevented && !menuBefore && menu());
    Input.preventDefault = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    // A field of the page: its keys are not for the game
    const field = document.createElement('input');
    document.body.append(field);
    key('keydown', 'KeyJ', {}, field);
    check('entrées : touches d\'un champ de saisie ignorées', !Input.isDown('KeyJ'));
    field.remove();

    // ---- Mouse: each button, also when another one is held (pointermove); touches: down while a finger is
    pointer('pointerdown', { button: 0, buttons: 1 });
    pointer('pointermove', { button: 2, buttons: 3 });
    const both = Input.isDown('MouseLeft') && Input.isDown('MouseRight');
    pointer('pointermove', { button: -1, buttons: 3 });
    pointer('pointerup', { button: 0, buttons: 2 });
    await frame(cam);
    check('entrées : boutons de la souris', both && !Input.isDown('MouseLeft') && Input.isDown('MouseRight') && Input.wasPressed('MouseLeft') &&
        Input.wasReleased('MouseLeft') && Input.wasPressed('MouseRight'));
    pointer('pointerup', { button: 2, buttons: 0 });
    pointer('pointerdown', { pointerType: 'touch', pointerId: 7, button: 0, buttons: 1 });
    pointer('pointerdown', { pointerType: 'touch', pointerId: 8, button: 0, buttons: 1 });
    pointer('pointerup', { pointerType: 'touch', pointerId: 7, button: 0, buttons: 0 });
    const oneFinger = Input.isDown('MouseLeft');
    pointer('pointerup', { pointerType: 'touch', pointerId: 8, button: 0, buttons: 0 });
    check('entrées : toucher (plusieurs doigts)', oneFinger && !Input.isDown('MouseLeft'));

    // ---- Wheel: pixels of the frame, directions pressed during one frame
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, cancelable: true }));
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, deltaX: -4, cancelable: true }));
    await frame(cam);
    const wheel = Input.wheel, wheelPressed = Input.wasPressed('WheelDown') && Input.wasPressed('WheelLeft') && !Input.wasPressed('WheelUp');
    await frame(cam);
    check('entrées : molette', wheel.y === 58 && wheel.x === -4 && wheelPressed && !Input.wasPressed('WheelDown') && Input.wheel.y === 0 && !Input.isDown('WheelDown'),
        JSON.stringify(wheel));

    // ---- Focus lost: everything released (the key up would never come)
    key('keydown', 'KeyJ');
    pointer('pointerdown', { button: 0, buttons: 1 });
    await frame(cam);
    window.dispatchEvent(new Event('blur'));
    await frame(cam);
    check('entrées : tout relâché quand la fenêtre perd le focus', Input.down.length === 0 && Input.wasReleased('KeyJ', 'MouseLeft') && Input.wasReleased('MouseLeft'),
        JSON.stringify(Input.down));
    key('keydown', 'KeyP'); key('keydown', 'KeyO');
    await frame(cam);
    check('entrées : touches tenues / appuyées (listes)', JSON.stringify(Input.pressed) === '["KeyP","KeyO"]' && JSON.stringify(Input.down) === '["KeyP","KeyO"]');
    key('keyup', 'KeyP'); key('keyup', 'KeyO');

    // ---- Clock: the frames of one camera only, another one takes over when it stops drawing
    const c2 = makeCanvas(40, 20, 'input 2');
    const other = Camera.create({ canvas: c2, dimensions: { width: 40, height: 20 } });
    key('keydown', 'KeyJ');
    await frame(other); // Not the clock: the press is still waiting for the next frame of cam
    const ignored = !Input.wasPressed('KeyJ');
    await frame(cam);
    const counted = Input.wasPressed('KeyJ');
    key('keyup', 'KeyJ');
    await sleep(1100);
    await frame(other);
    check('entrées : une seule caméra rythme les entrées, relayée quand elle s\'arrête', ignored && counted && Input.wasReleased('KeyJ'));
    cam.deleteCamera(cam);
    other.deleteCamera(other);

    // ---- Project: inputs exported, loaded (bound)
    const blank = Project.create({ scenes: [] }).toJSON();
    const project = Project.create({ scenes: [], inputs: { fire: ['KeyX', 'MouseLeft'] } });
    const json = project.toJSON();
    check('entrées : projet exporté (seulement s\'il y en a)', !('inputs' in blank) && JSON.stringify(json.inputs) === '{"fire":["KeyX","MouseLeft"]}' &&
        JSON.stringify(Project.create({ scenes: [], defaults: true }).toJSON().inputs) === '{}' &&
        Object.keys(json).join() === 'format,version,sprites,inputs,cameras,scenes', Object.keys(json).join());
    const loaded = await Project.load(json, { canvas: c });
    check('entrées : projet chargé, actions liées', JSON.stringify(loaded.inputs) === '{"fire":["KeyX","MouseLeft"]}' &&
        JSON.stringify(Input.keysOf('fire')) === '["KeyX","MouseLeft"]' && JSON.stringify(loaded.toJSON()) === JSON.stringify(json));
    const loadError = await Project.load({ ...json, inputs: { fire: 'KeyX', bad: [1] } }, { canvas: c }).then(() => '', (e) => e.message);
    check('entrées : projet invalide refusé', loadError.includes('Project.load: inputs.bad') && throws(() => Project.create({ inputs: [] })).includes('inputs'), loadError);
    Input.bindings = {};
});

await test('gamepad', async () => {
    const c = makeCanvas(40, 20, 'gamepad');
    const cam = Camera.create({ canvas: c, dimensions: { width: 40, height: 20 } });
    // Simulated gamepads: navigator.getGamepads returns snapshots built from these states
    const effects = [];
    const makePad = (index, id, mapping = 'standard', vibration = true) => ({
        index, id, mapping, connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0],
        vibrationActuator: vibration ? { playEffect: (type, params) => { effects.push([index, type, params]); return Promise.resolve('complete'); },
            reset: () => { effects.push([index, 'reset']); return Promise.resolve('complete'); } } : undefined,
    });
    let slots = [null, null, null, null];
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots.map((pad) => pad && { ...pad, buttons: pad.buttons.map((b) => ({ ...b })), axes: [...pad.axes] }) });
    const press = (pad, i, value = 1) => { pad.buttons[i] = { pressed: value >= 0.1, value }; };
    const events = [];
    try {
        Input.onGamepadConnected = (info) => events.push(['+', info, Input.isDown('PadSouth')]);
        Input.onGamepadDisconnected = (info) => events.push(['-', info]);
        await sleep(1100); // The cameras of the previous tests are no longer the clock of the inputs
        await frame(cam);

        // ---- Connection: reported at the start of the frame, standard or not
        const xbox = makePad(0, 'Xbox Controller (STANDARD GAMEPAD)');
        press(xbox, 0);
        slots[0] = xbox;
        await frame(cam);
        check('manette : connexion signalée (reconnue), bouton lu dès la frame', events.length === 1 && events[0][0] === '+' &&
            JSON.stringify(events[0][1]) === '{"index":0,"id":"Xbox Controller (STANDARD GAMEPAD)","standard":true,"vibration":true,"player":1}' && events[0][2] === true &&
            JSON.stringify(Input.gamepads) === JSON.stringify([events[0][1]]), JSON.stringify(events));
        check('manette : bouton appuyé une frame, tenu', Input.isDown('PadSouth') && Input.wasPressed('PadSouth') && Input.down.includes('PadSouth'));
        await frame(cam);
        const held = Input.isDown('PadSouth') && !Input.wasPressed('PadSouth');
        press(xbox, 0, 0);
        await frame(cam);
        check('manette : bouton relâché', held && !Input.isDown('PadSouth') && Input.wasReleased('PadSouth'));

        // ---- Buttons by position, action mixing keyboard and gamepad
        Input.bind('jump', ['Space', 'PadSouth']);
        press(xbox, 12); press(xbox, 9);
        await frame(cam);
        check('manette : croix et start nommés', Input.isDown('PadUp') && Input.isDown('PadStart') && !Input.isDown('PadDown') && !Input.isDown('jump'));
        press(xbox, 12, 0); press(xbox, 9, 0); press(xbox, 0);
        await frame(cam);
        check('manette : action liée au clavier et à la manette', Input.isDown('jump') && Input.wasPressed('jump') && Input.value('jump') === 1);
        press(xbox, 0, 0);

        // ---- Triggers: analog value, down from padThreshold
        press(xbox, 7, 0.3);
        await frame(cam);
        const light = !Input.isDown('PadR2') && Input.value('PadR2') === 0.3;
        press(xbox, 7, 0.8);
        await frame(cam);
        check('manette : gâchette analogique, appuyée au-delà du seuil', light && Input.isDown('PadR2') && Input.value('PadR2') === 0.8);
        press(xbox, 7, 0);

        // ---- Sticks: dead zone, directions as buttons, axis()
        xbox.axes = [0.1, -0.05, 0, 0];
        await frame(cam);
        const rest = Input.stick().x === 0 && Input.stick().y === 0 && !Input.isDown('PadLStickRight');
        xbox.axes = [1, 0, 0, 0.66];
        await frame(cam);
        const s = Input.stick('left'), r = Input.stick('right');
        check('manette : stick (zone morte, valeurs remises de 0 à 1)', rest && s.x === 1 && s.y === 0 && Math.abs(r.y - 0.6) < 1e-9 && r.x === 0, JSON.stringify([s, r]));
        Input.bind('left', ['ArrowLeft', 'PadLStickLeft']); Input.bind('right', ['ArrowRight', 'PadLStickRight']);
        check('manette : directions du stick comme boutons, axis()', Input.isDown('PadLStickRight') && Input.wasPressed('right') && !Input.isDown('PadLStickLeft') &&
            Input.isDown('PadRStickDown') && Input.axis('left', 'right') === 1 && Math.abs(Input.value('PadRStickDown') - 0.6) < 1e-9);
        xbox.axes = [0, 0, 0, 0];
        await frame(cam);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
        check('manette : axis() avec le clavier', Input.axis('left', 'right') === -1 && Input.value('ArrowLeft') === 1 && Input.value('ArrowLeft', 0) === 0);
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft' }));
        Input.deadzone = 0.5;
        xbox.axes = [0.7, 0, 0, 0];
        await frame(cam);
        check('manette : zone morte réglable', Math.abs(Input.stick().x - 0.4) < 1e-9 && !Input.isDown('PadLStickRight') && (Input.padThreshold = 0.3, true));
        await frame(cam);
        check('manette : seuil réglable', Input.isDown('PadLStickRight'));
        Input.deadzone = 0.15; Input.padThreshold = 0.5; xbox.axes = [0, 0, 0, 0];

        // ---- Second gamepad not recognized: reported as such, codes merged, per pad values
        const other = makePad(1, 'Generic USB Joystick', '', false);
        slots[1] = other;
        press(other, 1);
        await frame(cam);
        check('manette : seconde manette non reconnue signalée', events.length === 2 && events[1][1].standard === false && events[1][1].vibration === false &&
            Input.gamepads.length === 2, JSON.stringify(events[1]));
        press(xbox, 1);
        await frame(cam);
        const merged = Input.isDown('PadEast');
        press(other, 1, 0);
        await frame(cam);
        check('manette : codes communs à toutes les manettes, valeurs par manette', merged && Input.isDown('PadEast') && !Input.wasReleased('PadEast') &&
            Input.value('PadEast', 0) === 1 && Input.value('PadEast', 1) === 0 && Input.value('PadEast', 3) === 0);
        press(xbox, 1, 0);

        // ---- Vibration
        const count = Input.vibrate({ duration: 300, strong: 0.5, weak: 0.2 });
        const one = Input.vibrate({}, 0);
        Input.stopVibration();
        check('manette : vibration (manettes qui la gèrent)', count === 1 && one === 1 && JSON.stringify(effects) === JSON.stringify([
            [0, 'dual-rumble', { startDelay: 0, duration: 300, strongMagnitude: 0.5, weakMagnitude: 0.2 }],
            [0, 'dual-rumble', { startDelay: 0, duration: 200, strongMagnitude: 1, weakMagnitude: 1 }], [0, 'reset']]), JSON.stringify(effects));

        // ---- Focus lost: held buttons released, not pressed again until released
        press(xbox, 2);
        await frame(cam);
        window.dispatchEvent(new Event('blur'));
        await frame(cam);
        const released = !Input.isDown('PadWest') && Input.wasReleased('PadWest');
        await frame(cam);
        const stillIgnored = !Input.isDown('PadWest');
        press(xbox, 2, 0);
        await frame(cam);
        press(xbox, 2);
        await frame(cam);
        check('manette : focus perdu, bouton tenu ignoré jusqu\'au relâchement', released && stillIgnored && Input.isDown('PadWest') && Input.wasPressed('PadWest'));

        // ---- Disconnection: reported, its buttons released
        slots[0] = null;
        await frame(cam);
        check('manette : déconnexion signalée, boutons relâchés', events.length === 3 && events[2][0] === '-' && events[2][1].index === 0 &&
            !Input.isDown('PadWest') && Input.wasReleased('PadWest') && Input.gamepads.length === 1 && Input.vibrate() === 0);
        // Another gamepad on the same index: disconnection then connection
        slots[1] = makePad(1, 'Other pad');
        await frame(cam);
        check('manette : autre manette au même index', events.length === 5 && events[3][0] === '-' && events[4][0] === '+' && events[4][1].id === 'Other pad',
            JSON.stringify(events.slice(3)));

        check('manette : valeurs invalides refusées', throws(() => { Input.onGamepadConnected = 3; }).includes('function') &&
            throws(() => { Input.deadzone = 1; }).includes('deadzone') && throws(() => { Input.padThreshold = 0; }).includes('padThreshold') &&
            throws(() => Input.stick('middle')).includes('stick') && throws(() => Input.value('PadSouth', -1)).includes('index') &&
            throws(() => Input.vibrate({ strong: 2 })).includes('strong') && throws(() => Input.vibrate({ duration: -1 })).includes('duration'));
    } finally {
        delete navigator.getGamepads; // The own property hid the one of Navigator.prototype
        slots = [null, null, null, null];
        await frame(cam);
        Input.onGamepadConnected = null;
        Input.onGamepadDisconnected = null;
        Input.bindings = {};
        cam.deleteCamera(cam);
    }
});

await test('gamepad players', async () => {
    const c = makeCanvas(40, 20, 'gamepad players');
    const cam = Camera.create({ canvas: c, dimensions: { width: 40, height: 20 } });
    const effects = [];
    const makePad = (index, id) => ({
        index, id, mapping: 'standard', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0],
        vibrationActuator: { playEffect: () => { effects.push(index); return Promise.resolve('complete'); }, reset: () => Promise.resolve('complete') },
    });
    let slots = [null, null, null, null];
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots.map((pad) => pad && { ...pad, buttons: pad.buttons.map((b) => ({ ...b })), axes: [...pad.axes] }) });
    const press = (pad, i, value = 1) => { pad.buttons[i] = { pressed: value >= 0.1, value }; };
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    const events = [];
    const [p1, p2, p3, p4] = Input.players;
    try {
        Input.players.forEach((p) => { p.pad = null; p.keyboard = p.number === 1; });
        Input.onGamepadConnected = (info) => events.push(['+', info.id, info.player]);
        Input.onGamepadDisconnected = (info) => events.push(['-', info.id, info.player]);
        await sleep(1100);
        await frame(cam);
        // Connection order, not browser index
        const b = makePad(1, 'Pad B'), a = makePad(0, 'Pad A');
        slots[1] = b;
        await frame(cam);
        slots[0] = a;
        await frame(cam);
        check('joueurs : manettes données dans l\'ordre de connexion', Input.player(1) === p1 && p1.pad === 1 && p2.pad === 0 && p1.connected && p2.connected &&
            !p3.connected && p2.gamepad.id === 'Pad A' && p2.gamepad.player === 2 && JSON.stringify(events) === '[["+","Pad B",1],["+","Pad A",2]]', JSON.stringify(events));
        // Each player reads its gamepad only; Input merges them
        Input.bind('jump', ['Space', 'PadSouth']);
        press(a, 0);
        a.axes = [-1, 0, 0, 0];
        await frame(cam);
        check('joueurs : chacun sa manette (isDown, wasPressed, axis, stick)', p2.isDown('jump') && p2.wasPressed('PadSouth') && !p1.isDown('jump') &&
            Input.isDown('jump') && p2.axis('PadLStickLeft', 'PadLStickRight') === -1 && p1.axis('PadLStickLeft', 'PadLStickRight') === 0 &&
            p2.stick().x === -1 && p1.stick().x === 0 && p2.value('PadSouth') === 1);
        press(a, 0, 0);
        a.axes = [0, 0, 0, 0];
        await frame(cam);
        check('joueurs : relâché', p2.wasReleased('jump') && !p2.isDown('jump'));
        // The keyboard is player 1's; a player's own bindings
        key('keydown', 'Space');
        await frame(cam);
        const keyboard = p1.isDown('jump') && p1.wasPressed('jump') && !p2.isDown('jump');
        key('keyup', 'Space');
        p2.bind('jump', ['ShiftRight', 'PadSouth']);
        key('keydown', 'ShiftRight');
        await frame(cam);
        check('joueurs : clavier au joueur 1, liaisons propres au joueur 2', keyboard && p2.isDown('jump') && !p1.isDown('jump') &&
            p2.value('jump') === 1 && JSON.stringify(p2.keysOf('jump')) === '["ShiftRight","PadSouth"]' && p1.keysOf('jump') === null);
        key('keyup', 'ShiftRight');
        p2.unbind('jump');
        p2.keyboard = true;
        key('keydown', 'Space');
        await frame(cam);
        check('joueurs : keyboard true', p2.isDown('jump'));
        key('keyup', 'Space');
        p2.keyboard = false;
        // Vibration of its gamepad
        const asked = p1.vibrate({ duration: 50 });
        check('joueurs : vibration de sa manette', asked === 1 && JSON.stringify(effects) === '[1]' && p3.vibrate() === 0);
        // Disconnected: the player keeps its place, the same gamepad takes it back
        slots[0] = null;
        await frame(cam);
        const gone = !p2.connected && p2.pad === null && p2.gamepad === null && !p2.isDown('PadSouth');
        const c3 = makePad(0, 'Pad C');
        slots[0] = c3;
        await frame(cam);
        slots[2] = makePad(2, 'Pad A');
        await frame(cam);
        check('joueurs : déconnectée, sa place gardée, reprise par la même manette', gone && p3.pad === 0 && p2.pad === 2 && p2.gamepad.id === 'Pad A' &&
            JSON.stringify(events.slice(2)) === '[["-","Pad A",2],["+","Pad C",3],["+","Pad A",2]]', JSON.stringify(events.slice(2)));
        // Given by hand
        p4.pad = 0;
        check('joueurs : manette donnée à la main (prise à son joueur)', p4.pad === 0 && p3.pad === null && p4.gamepad.id === 'Pad C');
        // Focus lost: released, not pressed again while held
        press(b, 0);
        await frame(cam);
        const held = p1.isDown('PadSouth');
        window.dispatchEvent(new Event('blur'));
        await frame(cam);
        const released = !p1.isDown('PadSouth') && p1.wasReleased('PadSouth');
        await frame(cam);
        check('joueurs : perte du focus, bouton relâché et pas rappuyé', held && released && !p1.isDown('PadSouth') && !p1.wasPressed('PadSouth'));
        press(b, 0, 0);
        await frame(cam);
        press(b, 0);
        await frame(cam);
        check('joueurs : rappuyé après relâchement', p1.wasPressed('PadSouth'));
        check('joueurs : valeurs invalides refusées', throws(() => Input.player(0)).includes('1 to 4') && throws(() => Input.player(5)).includes('1 to 4') &&
            throws(() => { p1.pad = 9; }).includes('9') && throws(() => { p1.keyboard = 1; }).includes('boolean') && throws(() => p1.stick('up')).includes('stick'));
    } finally {
        delete navigator.getGamepads;
        slots = [null, null, null, null];
        await frame(cam);
        Input.players.forEach((p) => { p.pad = null; p.keyboard = p.number === 1; ['jump'].forEach((a) => p.unbind(a)); });
        Input.onGamepadConnected = null;
        Input.onGamepadDisconnected = null;
        Input.bindings = {};
        cam.deleteCamera(cam);
    }
});

await test('touch controls', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(200, 100, 'touch controls');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, touchControls: {
        visible: 'always',
        controls: [
            { type: 'stick', side: 'left' },
            { type: 'button', code: 'TouchA', label: 'A', offset: { x: 30, y: 30 }, radius: 20, color: '#ff0000' },
        ],
    } });
    // Pointer events at a point of the camera (the canvas may be scaled on the page)
    const at = (type, id, x, y, options = {}) => {
        const rect = c.getBoundingClientRect();
        window.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: id === 1,
            clientX: rect.left + x * rect.width / c.width, clientY: rect.top + y * rect.height / c.height, button: type === 'pointermove' ? -1 : 0,
            buttons: type === 'pointerup' ? 0 : 1, ...options }));
    };
    Input.bind('left', ['ArrowLeft', 'TouchLStickLeft']);
    Input.bind('right', ['ArrowRight', 'TouchLStickRight']);
    Input.isDown('TouchA');
    await sleep(1100); // The cameras of the previous tests are no longer the clock of the inputs
    await frame(cam);
    try {
        // ---- Button: pressed by a finger, not a MouseLeft
        at('pointerdown', 11, 170, 70);
        const now = Input.isDown('TouchA') && !Input.isDown('MouseLeft');
        await frame(cam);
        check('tactile : bouton appuyé (code), pas un MouseLeft', now && Input.wasPressed('TouchA') && Input.value('TouchA') === 1 && !Input.isDown('MouseLeft'));
        const pressedColor = px(c, 170, 70);
        at('pointerup', 11, 170, 70);
        await frame(cam);
        const releasedColor = px(c, 170, 70);
        check('tactile : bouton relâché, dessiné plus opaque appuyé', !Input.isDown('TouchA') && Input.wasReleased('TouchA') &&
            pressedColor[0] > 200 && pressedColor[3] > releasedColor[3] && releasedColor[3] > 0, JSON.stringify([pressedColor, releasedColor]));
        // Touch area a bit larger than the drawing (radius 20 -> 25)
        at('pointerdown', 12, 170 - 23, 70);
        const edge = Input.isDown('TouchA');
        at('pointerup', 12, 170 - 23, 70);
        check('tactile : zone de toucher plus large que le dessin', edge);

        // ---- Floating stick (alone: the whole camera): appears under the thumb, dead zone, directions, axis()
        at('pointerdown', 13, 60, 50);
        at('pointermove', 13, 63, 50);
        const dead = Input.stick().x === 0 && !Input.isDown('TouchLStickRight');
        at('pointermove', 13, 60 + 90, 50); // Further than the radius (60): full
        await frame(cam);
        check('tactile : stick flottant (zone morte, plein au-delà du rayon, codes, axis)', dead && Input.stick('left').x === 1 && Input.stick().y === 0 &&
            Input.isDown('TouchLStickRight') && Input.wasPressed('right') && Input.axis('left', 'right') === 1 && Input.value('TouchLStickRight') === 1 &&
            !Input.isDown('MouseLeft'), JSON.stringify(Input.stick()));
        at('pointermove', 13, 60, 50 - 30); // Up, half way: (0.5 - 0.15) / 0.85
        const up = Input.stick();
        check('tactile : valeur analogique du stick', up.x === 0 && Math.abs(up.y + 0.35 / 0.85) < 1e-9 && !Input.isDown('TouchLStickRight') &&
            Math.abs(Input.value('TouchLStickUp') - 0.35 / 0.85) < 1e-9 && !Input.isDown('TouchLStickUp'), JSON.stringify(up));
        // A second finger: the button, while the stick is held (and the stick finger going over the button stays on the stick)
        at('pointermove', 13, 170, 70);
        at('pointerdown', 14, 170, 70);
        const both = Input.isDown('TouchA') && Input.isDown('TouchLStickRight');
        at('pointerup', 14, 170, 70);
        at('pointerup', 13, 170, 70);
        await frame(cam);
        check('tactile : deux doigts (stick + bouton), le doigt reste à son contrôle', both && !Input.isDown('TouchA') && !Input.isDown('TouchLStickRight') &&
            Input.stick().x === 0 && Input.wasReleased('right'));

        // ---- Two sticks: the halves of the camera, a button over the zone stays a button
        cam.touchControls.controls = [{ type: 'stick', side: 'left' }, { type: 'stick', side: 'right' },
            { type: 'button', code: 'TouchPause', anchor: 'top-right', offset: { x: 20, y: 20 }, radius: 15 }];
        at('pointerdown', 15, 40, 50);
        at('pointerdown', 16, 150, 50);
        at('pointermove', 15, 40, 50 + 60);
        at('pointermove', 16, 150 - 60, 50);
        const sticks = Input.isDown('TouchLStickDown') && Input.isDown('TouchRStickLeft') && Input.stick('right').x === -1 && Input.stick('left').y === 1;
        at('pointerdown', 17, 180, 20);
        const pause = Input.isDown('TouchPause');
        [15, 16, 17].forEach((id) => at('pointerup', id, 0, 0));
        check('tactile : deux sticks (moitiés de la caméra), bouton prioritaire', sticks && pause && Input.stick('right').x === 0 && !Input.isDown('TouchPause'));

        // ---- Fixed stick: only on it; elsewhere the finger is a MouseLeft again
        cam.touchControls.controls = [{ type: 'stick', side: 'left', mode: 'fixed', offset: { x: 50, y: 50 }, radius: 30 }];
        at('pointerdown', 18, 150, 50);
        const mouse = Input.isDown('MouseLeft') && !Input.isDown('TouchLStickRight');
        at('pointerup', 18, 150, 50);
        at('pointerdown', 19, 55, 50);
        at('pointermove', 19, 50 + 30, 50);
        const fixed = Input.stick().x === 1 && !Input.isDown('MouseLeft');
        at('pointerup', 19, 80, 50);
        check('tactile : stick fixe (seulement dessus), ailleurs MouseLeft', mouse && fixed, `${mouse} ${fixed}`);

        // ---- The mouse presses the controls when they are shown on a computer
        cam.touchControls.controls = [{ type: 'button', code: 'TouchA', offset: { x: 30, y: 30 }, radius: 20 }];
        at('pointerdown', 1, 170, 70, { pointerType: 'mouse' });
        const byMouse = Input.isDown('TouchA') && !Input.isDown('MouseLeft');
        at('pointerup', 1, 170, 70, { pointerType: 'mouse' });
        check('tactile : la souris appuie sur les contrôles affichés', byMouse && !Input.isDown('TouchA'));

        // ---- Visible: never (not drawn, not pressed), auto (touch screens), a control hidden
        cam.touchControls.visible = 'never';
        await frame(cam);
        at('pointerdown', 20, 170, 70);
        const never = !Input.isDown('TouchA') && Input.isDown('MouseLeft') && px(c, 170, 70)[3] === 0 && c.style.touchAction === '';
        at('pointerup', 20, 170, 70);
        cam.touchControls.visible = 'auto';
        Input._resetTouchScreen();
        const desktop = !cam.touchControls.shown; // Headless Chrome: a mouse, no touch screen
        at('pointerdown', 21, 5, 5); at('pointerup', 21, 5, 5); // A touch somewhere: a touch screen
        await frame(cam);
        check('tactile : visible never / auto (après un toucher), touch-action', never && desktop && cam.touchControls.shown && c.style.touchAction === 'none',
            `${never} ${desktop} ${c.style.touchAction}`);
        cam.touchControls.setVisible('TouchA', false);
        at('pointerdown', 22, 170, 70);
        const hidden = !Input.isDown('TouchA');
        at('pointerup', 22, 170, 70);
        cam.touchControls.setVisible('TouchA', true);
        check('tactile : contrôle caché (setVisible)', hidden && JSON.stringify(cam.touchControls.positionOf('TouchA')) === '{"x":170,"y":70}');

        // ---- Focus lost: released
        at('pointerdown', 23, 170, 70);
        window.dispatchEvent(new Event('blur'));
        const blurred = !Input.isDown('TouchA');
        at('pointerup', 23, 170, 70);
        check('tactile : tout relâché quand la fenêtre perd le focus', blurred);

        // ---- Export (defaults left out), project, invalid values
        cam.touchControls = { opacity: 0.7, controls: [{ type: 'stick', side: 'left' }, { type: 'stick', side: 'right', mode: 'fixed' },
            { type: 'button', code: 'TouchB', label: 'B', anchor: 'right', offset: { x: 40, y: 0 } }] };
        const json = cam.toJSON().touchControls;
        check('tactile : export (valeurs par défaut omises)', JSON.stringify(json) === JSON.stringify({ opacity: 0.7, controls: [{ type: 'stick' },
            { type: 'stick', side: 'right', mode: 'fixed' }, { type: 'button', code: 'TouchB', label: 'B', anchor: 'right', offset: { x: 40, y: 0 } }] }),
            JSON.stringify(json));
        const project = Project.create({ scenes: [], cameras: [cam] });
        const exported = project.toJSON();
        const loaded = await Project.load(exported, { canvas: c });
        check('tactile : projet exporté et rechargé', JSON.stringify(exported.cameras[0].touchControls) === JSON.stringify(json) &&
            JSON.stringify(loaded.toJSON().cameras[0].touchControls) === JSON.stringify(json), JSON.stringify(loaded.toJSON().cameras[0]));
        Camera.cameras.filter((other) => other !== cam && other.canvas === c).forEach((other) => other.deleteCamera(other));
        const bad = (config) => throws(() => { cam.touchControls = config; });
        check('tactile : valeurs invalides refusées', bad([]).includes('touchControls') && bad({ visible: 'yes' }).includes('visible') &&
            bad({ controls: [{ type: 'pad' }] }).includes('type') && bad({ controls: [{ type: 'button' }] }).includes('code') &&
            bad({ controls: [{ type: 'button', code: 'A' }, { type: 'button', code: 'A' }] }).includes('two buttons') &&
            bad({ controls: [{ type: 'stick' }, { type: 'stick' }] }).includes('two sticks') && bad({ controls: [{ type: 'stick', side: 'up' }] }).includes('side') &&
            bad({ controls: [{ type: 'button', code: 'A', anchor: 'middle' }] }).includes('anchor') && bad({ controls: [{ type: 'button', code: 'A', radius: 0 }] }).includes('radius') &&
            bad({ controls: [{ type: 'button', code: 'TouchLStickUp' }] }).includes('sticks') && bad({ opacity: 'a' }).includes('opacity') &&
            bad({ controls: [{ type: 'button', code: 'A', size: 3 }] }).includes('unknown'));
        cam.touchControls = null;
        await frame(cam);
        check('tactile : contrôles retirés', cam.touchControls === null && cam.toJSON().touchControls === undefined && c.style.touchAction === '');
    } finally {
        Input._resetTouchScreen();
        Input.bindings = {};
        cam.deleteCamera(cam);
    }
});

// ---------------------------------------------------------------- Touch layouts, touch controls of the scenes
await test('touch layouts', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(200, 100, 'touch layouts');
    const PLATFORM = { controls: [{ type: 'stick' }, { type: 'button', code: 'TouchA' }] };
    const TWIN = { opacity: 0.3, controls: [{ type: 'stick' }, { type: 'stick', side: 'right' }] };
    const kinds = (cam) => cam.touchControls ? cam.touchControls.controls.map((ctl) => ctl.type === 'button' ? ctl.code : ctl.side).join() : 'none';
    const created = [];
    try {
        // Registry
        Camera.touchLayout('platform', PLATFORM);
        Camera.touchLayout('twin', TWIN);
        check('schémas : enregistrés (sans valeurs par défaut)', JSON.stringify(Camera.touchLayouts.platform) === JSON.stringify({ controls: [{ type: 'stick' }, { type: 'button', code: 'TouchA' }] }) &&
            Camera.touchLayouts.twin.opacity === 0.3, JSON.stringify(Camera.touchLayouts));
        check('schémas : valeurs vérifiées', throws(() => Camera.touchLayout('', PLATFORM)).includes('name') &&
            throws(() => Camera.touchLayout('bad', { controls: [{ type: 'pad' }] })).includes('Camera.touchLayout("bad")') &&
            throws(() => Camera.create({ canvas: c, touchControls: 'nope' })).includes('no touch layout named "nope"') &&
            throws(() => Scene.create({ touchControls: 'nope' })).includes('nope') && throws(() => Scene.create({ touchControls: true })).includes('touchControls'));
        // A camera using a layout by its name
        const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, touchControls: 'platform' });
        created.push(cam);
        check('schémas : caméra par nom', kinds(cam) === 'left,TouchA' && cam.toJSON().touchControls === 'platform');
        Camera.touchLayout('platform', { controls: [{ type: 'stick' }, { type: 'button', code: 'TouchA' }, { type: 'button', code: 'TouchB' }] });
        check('schémas : changé, la caméra suit', kinds(cam) === 'left,TouchA,TouchB');
        // Scenes: a layout, their own controls, none, the camera's
        const level = Scene.create({ name: 'level', camera: cam, touchControls: 'twin' });
        const own = Scene.create({ name: 'own', camera: cam, touchControls: { controls: [{ type: 'button', code: 'TouchX' }] } });
        const menu = Scene.create({ name: 'menu', camera: cam, touchControls: false });
        const plain = Scene.create({ name: 'plain', camera: cam });
        const pause = Scene.create({ name: 'pause', camera: cam, touchControls: false });
        const hud = Scene.create({ name: 'hud', camera: cam });
        check('schémas : valeur de la scène', level.touchControls === 'twin' && menu.touchControls === false && plain.touchControls === undefined &&
            JSON.stringify(own.touchControls) === '{"controls":[{"type":"button","code":"TouchX"}]}');
        const project = Project.create({ cameras: [cam], scenes: [level, own, menu, plain, pause, hud] });
        project.goTo('level');
        check('scènes : goTo prend le schéma de la scène', kinds(cam) === 'left,right' && cam.touchControls.opacity === 0.3);
        project.goTo('own');
        check('scènes : contrôles propres à la scène', kinds(cam) === 'TouchX');
        project.goTo('menu');
        check('scènes : false, aucun contrôle', cam.touchControls === null);
        project.goTo('plain');
        check('scènes : sans touchControls, ceux de la caméra', kinds(cam) === 'left,TouchA,TouchB');
        project.goTo('level');
        cam.touchControls.setVisible('right', false);
        const levelControls = cam.touchControls;
        project.openScene('hud', { modal: false });
        check('scènes : ouverte sans touchControls, ceux de la scène dessous restent', cam.touchControls === levelControls);
        project.openScene('pause');
        check('scènes : menu pause ouvert par-dessus, false', cam.touchControls === null);
        project.closeScene('pause');
        check('scènes : refermé, les mêmes contrôles reviennent (setVisible gardé)', cam.touchControls === levelControls &&
            cam.touchControls.controls.find((ctl) => ctl.side === 'right').visible === false);
        project.closeScene('hud');
        let entered = null;
        menu.onEnter = () => { entered = cam.touchControls; };
        project.goTo('menu');
        check('scènes : changés avant onEnter', entered === null && cam.touchControls === null);
        menu.touchControls = 'platform';
        check('scènes : changés en jeu, appliqués au prochain draw', cam.touchControls === null);
        await sleep(20);
        project.draw();
        check('scènes : appliqués au draw', kinds(cam) === 'left,TouchA,TouchB');
        menu.touchControls = false;
        // Export and load: the layouts named are exported, the scenes keep their value
        const json = project.toJSON();
        check('export : touchLayouts nommés ajoutés, scènes et caméra', JSON.stringify(Object.keys(json.touchLayouts).sort()) === '["platform","twin"]' &&
            json.cameras[0].touchControls === 'platform' && json.scenes[0].touchControls === 'twin' && json.scenes[2].touchControls === false &&
            !('touchControls' in json.scenes[3]) && json.scenes[1].touchControls.controls[0].code === 'TouchX', JSON.stringify(json.touchLayouts));
        json.touchLayouts.twin = { controls: [{ type: 'stick', side: 'right' }] };
        const loaded = await Project.load(json, { canvas: c });
        Camera.cameras.filter((other) => other.canvas === c && other !== cam).forEach((other) => created.push(other));
        const cam2 = loaded.camera(json.cameras[0].name);
        loaded.goTo('level');
        check('chargement : schémas enregistrés, scènes', JSON.stringify(Camera.touchLayouts.twin) === '{"controls":[{"type":"stick","side":"right"}]}' &&
            kinds(cam2) === 'right' && JSON.stringify(loaded.touchLayouts) === JSON.stringify(json.touchLayouts), kinds(cam2));
        let error = '';
        try { await Project.load({ format: 'jsge', version: 1, scenes: [{ name: 'x', touchControls: 'gone' }] }, { canvas: c }); } catch (e) { error = e.message; }
        check('chargement : nom inconnu refusé', error.includes('no touch layout named "gone"'), error);
        // A layout removed: no controls, warning
        const warned = await warnings(() => Camera.touchLayout('platform', null));
        project.goTo('plain');
        check('schémas : retiré, plus de contrôles', cam.touchControls === null && !('platform' in Camera.touchLayouts));
        const warned2 = await warnings(() => { project.goTo('level'); project.goTo('plain'); });
        check('schémas : retiré, avertissement', warned.concat(warned2).some((w) => w.includes('platform')), warned.concat(warned2).join());
    } finally {
        Camera.touchLayout('platform', null); Camera.touchLayout('twin', null);
        Camera.cameras.filter((other) => other.canvas === c).forEach((other) => other.deleteCamera(other));
    }
});

await test('gestures', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(200, 100, 'gestures');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 } });
    cam.scrollX(1000, 'absolute'); // Positions are given in the world
    const at = (type, id, x, y, options = {}) => {
        const rect = c.getBoundingClientRect();
        window.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch',
            clientX: rect.left + x * rect.width / c.width, clientY: rect.top + y * rect.height / c.height, button: type === 'pointermove' ? -1 : 0,
            buttons: type === 'pointerup' ? 0 : 1, ...options }));
    };
    const tap = (id, x, y, options) => { at('pointerdown', id, x, y, options); at('pointerup', id, x, y, options); };
    const codes = () => Input.pressed.filter((code) => /^(Tap|DoubleTap|Swipe)/.test(code)).join(',');
    Input.isDown('Tap');
    await sleep(1100); // The cameras of the previous tests are no longer the clock of the inputs
    await frame(cam);
    try {
        // ---- Tap: pressed one frame, never held, position in the world of the camera
        tap(31, 40, 30);
        await frame(cam);
        const g = Input.gesture;
        check('gestes : tap (code une frame, caméra, position dans le monde)', codes() === 'Tap' && !Input.isDown('Tap') && g?.type === 'tap' && g.camera === cam &&
            g.start.x === 1040 && g.start.y === 30 && g.end.x === 1040 && Input.gestures.length === 1, JSON.stringify(g && { ...g, camera: undefined }));
        await frame(cam);
        check('gestes : plus rien la frame suivante', codes() === '' && Input.gesture === null && Input.gestures.length === 0);
        // ---- Double tap: a tap then a double tap; a third tap is a tap again
        await sleep(350); // Not a double tap of the first tap
        tap(32, 40, 30);
        await frame(cam);
        tap(33, 42, 31);
        await frame(cam);
        const second = codes(), types = Input.gestures.map((gesture) => gesture.type).join(',');
        tap(34, 42, 31);
        await frame(cam);
        check('gestes : double tap (après son tap), troisième tap = tap', second === 'Tap,DoubleTap' && types === 'tap,doubletap' && codes() === 'Tap', `${second} ${types} ${codes()}`);
        await sleep(350);
        // ---- Swipe: as soon as the finger moved enough, once per touch, in its main direction; no tap when lifted
        at('pointerdown', 35, 50, 50);
        at('pointermove', 35, 60, 52);
        await frame(cam);
        const early = Input.gestures.length === 0; // Not far enough yet
        at('pointermove', 35, 90, 60);
        await frame(cam);
        const swipe = Input.gesture;
        at('pointermove', 35, 150, 60);
        at('pointerup', 35, 150, 60);
        await frame(cam);
        check('gestes : swipe dès la distance atteinte, une fois, sans tap', early && swipe?.type === 'swipe' && swipe.direction === 'right' && swipe.start.x === 1050 &&
            swipe.start.y === 50 && swipe.end.x === 1090 && swipe.end.y === 60 && codes() === '', `${early} ${codes()} ` + JSON.stringify(swipe && { ...swipe, camera: undefined }));
        Input.bind('swap', ['KeyS', 'SwipeUp']);
        at('pointerdown', 36, 100, 80); at('pointermove', 36, 110, 30); at('pointerup', 36, 110, 30);
        await frame(cam);
        check('gestes : swipe vers le haut (axe principal), dans une action', codes() === 'SwipeUp' && Input.wasPressed('swap') && !Input.isDown('swap'));
        // ---- Neither: moved a little (more than a tap, less than a swipe), held too long, out of the camera
        at('pointerdown', 37, 50, 50); at('pointermove', 37, 65, 50); at('pointerup', 37, 65, 50);
        at('pointerdown', 38, 50, 50);
        await sleep(350);
        at('pointerup', 38, 50, 50);
        tap(39, 250, 50);
        await frame(cam);
        check('gestes : ni petit déplacement, ni appui long, ni hors caméra', codes() === '' && Input.gestures.length === 0, codes());
        await sleep(350);
        // ---- Two fingers swiping in the same frame
        at('pointerdown', 40, 20, 20); at('pointerdown', 41, 180, 80);
        at('pointermove', 40, 20, 70); at('pointermove', 41, 130, 80);
        at('pointerup', 40, 20, 70); at('pointerup', 41, 130, 80);
        await frame(cam);
        check('gestes : deux doigts dans la même frame', Input.gestures.map((gesture) => gesture.direction).join(',') === 'down,left' && Input.gesture.direction === 'left');
        // ---- Mouse: left button only, can be turned off
        tap(1, 40, 30, { pointerType: 'mouse' });
        await frame(cam);
        const mouseTap = codes() === 'Tap';
        tap(1, 40, 30, { pointerType: 'mouse', button: 2, buttons: 2 });
        await frame(cam);
        const right = codes() === '';
        Input.gestureOptions = { mouse: false };
        await sleep(350);
        tap(1, 40, 30, { pointerType: 'mouse' });
        tap(42, 100, 30);
        await frame(cam);
        check('gestes : souris (bouton gauche), désactivable', mouseTap && right && codes() === 'Tap' && Input.gestures.length === 1, codes());
        Input.gestureOptions = { mouse: true };
        // ---- A camera with touch controls gives no gesture, shown or not (the same on every device)
        cam.touchControls = { visible: 'always', controls: [{ type: 'button', code: 'TouchA', offset: { x: 30, y: 30 }, radius: 20 }] };
        await sleep(350);
        tap(43, 40, 30);
        await frame(cam);
        const shown = codes() === '';
        cam.touchControls.visible = 'never';
        tap(44, 40, 30);
        await frame(cam);
        const hidden = codes() === '';
        cam.touchControls = null;
        tap(46, 40, 30);
        await frame(cam);
        check('gestes : pas de geste sur une caméra avec contrôles tactiles (affichés ou non)', shown && hidden && codes() === 'Tap', codes());
        // ---- Settings
        Input.gestureOptions = { swipeDistance: 80 };
        at('pointerdown', 45, 10, 50); at('pointermove', 45, 60, 50); at('pointerup', 45, 60, 50);
        await frame(cam);
        const longer = codes() === '';
        check('gestes : réglages (distance du swipe), valeurs invalides refusées', longer && Input.gestureOptions.swipeDistance === 80 && Input.gestureOptions.tapDuration === 300 &&
            throws(() => { Input.gestureOptions = { swipe: 3 }; }).includes('unknown') && throws(() => { Input.gestureOptions = { tapDuration: 0 }; }).includes('tapDuration') &&
            throws(() => { Input.gestureOptions = { mouse: 1 }; }).includes('mouse') && throws(() => { Input.gestureOptions = null; }).includes('object'));
    } finally {
        Input.gestureOptions = { mouse: true, swipeDistance: 30, tapDistance: 10, tapDuration: 300, doubleTapDelay: 300 };
        Input.bindings = {};
        cam.deleteCamera(cam);
    }
});

await test('sound', async () => {
    // A WAV file in a data URL: a sine of the given length
    const wav = (seconds, frequency = 440) => {
        const rate = 8000, count = Math.round(seconds * rate);
        const view = new DataView(new ArrayBuffer(44 + count * 2));
        const text = (offset, value) => [...value].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
        text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, count * 2, true);
        for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.round(Math.sin(i / rate * frequency * 2 * Math.PI) * 8000), true);
        let binary = '';
        new Uint8Array(view.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
        return 'data:audio/wav;base64,' + btoa(binary);
    };
    const throws = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const short = wav(0.15), long = wav(0.5, 220);
    const beep = await Sound.load({ src: short, name: 'beep', volume: 0.5 });
    check('son : chargé, durée, nom, volume', Math.abs(beep.duration - 0.15) < 0.01 && beep.name === 'beep' && beep.volume === 0.5 && beep.src === short && !beep.playing,
        `${beep.duration} ${beep.volume}`);
    check('son : options invalides refusées', (await throws(() => Sound.load({}))).includes('src') &&
        (await throws(() => Sound.load({ src: 'fixtures/missing.mp3' }))).includes('Failed to load sound') &&
        (await throws(() => Sound.load({ src: short, volume: -1 }))).includes('volume') &&
        (await throws(() => beep.play({ loop: 'yes' }))).includes('loop') && (await throws(() => beep.play({ onEnd: 3 }))).includes('onEnd'));
    check('son : audio débloqué (navigateur de test)', Sound.unlocked, Sound._context.state);

    // Played to the end: onEnd(sound, false)
    let ends = [];
    const first = beep.play({ onEnd: (sound, stopped) => ends.push(['first', sound.name, stopped]) });
    const second = beep.play({ volume: 0.3, onEnd: (sound, stopped) => ends.push(['second', sound.name, stopped]) });
    check('son : deux lectures en même temps', first.playing && second.playing && beep.playbacks.length === 2 && beep.playing && second.volume === 0.3 && !first.loop);
    await sleep(400);
    // Two playbacks started together: the browser does not tell which ends first
    check('son : fin de lecture, onEnd(sound, false) pour chacune', JSON.stringify(ends.map(String).sort()) === '["first,beep,false","second,beep,false"]' && first.ended && !beep.playing && beep.playbacks.length === 0,
        JSON.stringify(ends));

    // Loop: goes on past its length, ends with stop()
    ends = [];
    const music = await Sound.load({ src: long });
    const track = music.play({ loop: true, onEnd: (sound, stopped) => ends.push(stopped) });
    await sleep(700);
    check('son : boucle au-delà de sa durée', track.playing && track.loop && ends.length === 0);
    track.stop();
    track.stop(); // Twice: once only
    check('son : stop() -> onEnd(sound, true), une fois', JSON.stringify(ends) === '[true]' && track.ended && !music.playing, JSON.stringify(ends));
    // sound.stop() and Sound.stopAll()
    ends = [];
    music.play({ loop: true, onEnd: () => ends.push('a') });
    music.play({ onEnd: () => ends.push('b') });
    beep.play({ loop: true, onEnd: () => ends.push('c') });
    music.stop();
    check('son : sound.stop() arrête toutes ses lectures', ends.join() === 'a,b' && beep.playing, ends.join());
    Sound.stopAll();
    check('son : Sound.stopAll()', ends.join() === 'a,b,c' && !beep.playing);

    // Volume of all the sounds, mute
    Sound.volume = 0.4;
    Sound.muted = true;
    check('son : volume global et muet', Sound.volume === 0.4 && Sound.muted && (await throws(() => { Sound.volume = 'max'; })).includes('Sound.volume') &&
        (await throws(() => { Sound.muted = 1; })).includes('muted'));
    Sound.muted = false;
    Sound.volume = 1;

    // Audio locked (before the first interaction of the user): the playbacks wait, the first key starts them
    await Sound._context.suspend();
    check('son : bloqué', !Sound.unlocked);
    ends = [];
    const waitingLoop = music.play({ loop: true, onEnd: (s, stopped) => ends.push('loop ' + stopped) });
    const expired = beep.play({ onEnd: (s, stopped) => ends.push('expired ' + stopped) });
    const cancelled = beep.play({ onEnd: (s, stopped) => ends.push('cancelled ' + stopped) });
    check('son : en attente tant que bloqué', waitingLoop.waiting && !waitingLoop.playing && expired.waiting);
    cancelled.stop();
    await sleep(300); // Longer than beep: by the unlock, it would be over
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    for (let i = 0; i < 50 && !waitingLoop.playing; i++) await sleep(20);
    check('son : débloqué par une touche, la boucle démarre, le son court déjà fini est terminé', Sound.unlocked && waitingLoop.playing && expired.ended &&
        ends.join() === 'cancelled true,expired false', ends.join());
    waitingLoop.stop();

    // Pause / resume: the position is kept, onEnd is not called by the pause
    ends = [];
    const paused = music.play({ loop: true, onEnd: (sound, stopped) => ends.push(stopped) });
    await sleep(200);
    paused.pause();
    const at = paused.position;
    await sleep(300);
    check('son : pause, position gardée, pas de onEnd', paused.paused && !paused.playing && !music.playing && at > 0.1 && at < 0.4 && paused.position === at && ends.length === 0,
        `${at} ${paused.position}`);
    paused.resume();
    check('son : reprise à la même position', paused.playing && !paused.paused && Math.abs(paused.position - at) < 0.05, `${at} ${paused.position}`);
    paused.pause();
    paused.stop();
    check('son : stop() pendant une pause -> onEnd(sound, true)', paused.ended && JSON.stringify(ends) === '[true]', JSON.stringify(ends));
    // A short sound paused past its natural end ends after the resume
    ends = [];
    const shortOne = beep.play({ onEnd: (sound, stopped) => ends.push(stopped) });
    await sleep(50);
    shortOne.pause();
    await sleep(300);
    check('son : son court en pause ne finit pas', shortOne.paused && ends.length === 0);
    shortOne.resume();
    await sleep(300);
    check('son : son court repris, fini', shortOne.ended && JSON.stringify(ends) === '[false]', JSON.stringify(ends));
    // pauseAll / resumeAll: what the game paused itself stays paused
    const kept = music.play({ loop: true }), other = beep.play({ loop: true });
    kept.pause();
    Sound.pauseAll();
    check('son : pauseAll', kept.paused && other.paused && !beep.playing);
    Sound.resumeAll();
    check('son : resumeAll reprend ce que pauseAll a mis en pause', other.playing && kept.paused);
    {
        beep.pause();
        const pausedBySound = other.paused;
        beep.resume();
        check('son : sound.pause() / resume()', pausedBySound && other.playing);
    }
    Sound.stopAll();
    // Paused while waiting for the unlock: stays paused at the unlock, resume starts it
    await Sound._context.suspend();
    const early = music.play({ loop: true });
    early.pause();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    for (let i = 0; i < 50 && !Sound.unlocked; i++) await sleep(20);
    await sleep(50);
    check('son : en pause avant le déblocage, reste en pause', Sound.unlocked && early.paused && !early.waiting && !early.playing);
    early.resume();
    check('son : puis reprend', early.playing && early.position < 0.1, early.position);
    early.stop();

    // Project: the sounds are exported (relative paths, defaults left out) and loaded
    const project = Project.create({ sounds: [beep, music] });
    const json = project.toJSON();
    check('son : export du projet (volume par défaut omis, nom donné)', json.sounds.length === 2 && json.sounds[0].name === 'beep' && json.sounds[0].volume === 0.5 &&
        json.sounds[1].name === 'sound1' && !('volume' in json.sounds[1]) && json.sounds[1].src === long, JSON.stringify(json.sounds.map(({ name, volume }) => ({ name, volume }))));
    check('son : pas de clé sounds sans son', !('sounds' in Project.create({}).toJSON()) && Array.isArray(Project.create({ defaults: true }).toJSON().sounds));
    const loaded = await Project.load({ format: 'jsge', version: 1, sounds: [{ name: 'jump', src: short, volume: 0.7 }], scenes: [] });
    check('son : chargé par Project.load, project.sound(name)', loaded.sound('jump')?.volume === 0.7 && Math.abs(loaded.sound('jump').duration - 0.15) < 0.01 && loaded.sound('none') === null);
    const failure = await throws(() => Project.load({ format: 'jsge', version: 1, sounds: [{ name: 'gone', src: 'missing.ogg' }] }));
    check('son : fichier manquant signalé', failure.includes('sounds[0] ("gone")') && failure.includes('Failed to load sound'), failure);
});

// ---------------------------------------------------------------- Project.load: loading image and progress
await test('loading progress', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const rejects = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    // A short WAV file in a data URL (silence)
    const wav = () => {
        const count = 800, view = new DataView(new ArrayBuffer(44 + count * 2));
        const text = (offset, value) => [...value].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
        text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true);
        view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, count * 2, true);
        let binary = '';
        new Uint8Array(view.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
        return 'data:audio/wav;base64,' + btoa(binary);
    };
    const sound = wav();
    const json = { format: 'jsge', version: 1,
        sprites: [{ name: 'a', src: 'assets/red.png' }, { name: 'b', src: 'assets/red.png' }, { name: 'drawn', dimensions: { width: 2, height: 2 } }],
        sounds: [{ name: 's', src: sound }] };

    // Calls: the loading image is ready on the first call, before any project file starts loading
    const order = [], calls = [];
    const original = Sprite.load;
    Sprite.load = (...args) => { order.push('sprite'); return original.apply(Sprite, args); };
    let project;
    try {
        project = await Project.load(json, { baseUrl: 'fixtures/project/level.json', loadingImage: 'assets/red.png', onProgress: (p) => {
            if (calls.length === 0) order.push('start');
            calls.push({ ...p });
        } });
    } finally { Sprite.load = original; }
    const first = calls[0], last = calls.at(-1);
    check('progression : image prête au premier appel', first.loaded === 0 && first.file === null && first.image instanceof HTMLImageElement &&
        first.image.complete && first.image.naturalWidth > 0 && first.image.src.endsWith('/JSGE/tests/fixtures/project/assets/red.png'), first.image?.src);
    check('progression : image chargée avant les fichiers du projet', order[0] === 'start' && order.filter((o) => o === 'sprite').length === 2, order.join(','));
    check('progression : un appel par fichier (sprite créé non compté)', calls.length === 4 && calls.every((c) => c.total === 3) &&
        same(calls.map((c) => c.loaded), [0, 1, 2, 3]) && same(calls.map((c) => c.ratio), [0, 1 / 3, 2 / 3, 1]), JSON.stringify(calls.map((c) => [c.loaded, c.total])));
    check('progression : file = chemin écrit dans le projet', same(calls.slice(1).map((c) => c.file).sort(), ['assets/red.png', 'assets/red.png', sound].sort()) &&
        calls.every((c) => c.image === first.image));
    check('progression : projet chargé', last.ratio === 1 && project.sprite('a').width === 4 && project.sound('s') !== null);

    // From a file: the loading image is relative to the JSON file
    const fileCalls = [];
    const lw = await warnings(async () => {
        const fromFile = await Project.load('fixtures/project/level.json', { canvas: makeCanvas(40, 20, 'progression (fichier)'), loadingImage: 'assets/red.png', onProgress: (p) => fileCalls.push(p) });
        fromFile.scene('level1').get('play').destroy();
        fromFile.cameras.forEach((camera) => camera.deleteCamera(camera));
    });
    check('progression : fichier JSON, image relative au JSON', fileCalls.length === 2 && fileCalls[0].image?.naturalWidth > 0 && fileCalls[1].ratio === 1 && fileCalls[1].file === 'assets/red.png',
        JSON.stringify(fileCalls.map((c) => [c.loaded, c.total, c.file])) + lw.join('|'));

    // Without a loading image, without any file
    const bare = [];
    await Project.load({ format: 'jsge', version: 1 }, { onProgress: (p) => bare.push(p) });
    check('progression : sans fichier, un appel ratio 1, image null', bare.length === 1 && bare[0].total === 0 && bare[0].ratio === 1 && bare[0].image === null, JSON.stringify(bare));

    // Missing loading image: warning, the game still loads
    const missing = [];
    const mw = await warnings(() => Project.load(json, { baseUrl: 'fixtures/project/level.json', loadingImage: 'assets/nope.png', onProgress: (p) => missing.push(p) }));
    check('progression : image introuvable -> warning, image null', mw.some((m) => m.includes('loadingImage') && m.includes('nope.png')) && missing.length === 4 &&
        missing.every((c) => c.image === null), mw.join('|'));

    // An error in onProgress does not stop the loading
    const errors = [], originalError = console.error;
    console.error = (...args) => errors.push(args.join(' '));
    let survived;
    try {
        survived = await Project.load(json, { baseUrl: 'fixtures/project/level.json', onProgress: () => { throw new Error('boom'); } });
    } finally { console.error = originalError; }
    check('progression : erreur dans onProgress signalée, chargement continué', survived.sprite('b') !== null && errors.length === 4 && errors[0].includes('onProgress'), errors.join('|'));

    // Failed file: rejected as before, no call after the failure
    const failing = [];
    const failure = await rejects(() => Project.load({ format: 'jsge', version: 1, sprites: [{ name: 'gone', src: 'missing.png' }] }, { onProgress: (p) => failing.push(p) }));
    check('progression : fichier manquant, rejet, pas d\'appel après', failure.includes('sprites[0] ("gone")') && failing.length === 1 && failing[0].loaded === 0, failure);

    // Invalid options
    check('progression : options invalides refusées', (await rejects(() => Project.load(json, { loadingImage: 3 }))).includes('loadingImage') &&
        (await rejects(() => Project.load(json, { loadingImage: '' }))).includes('loadingImage') &&
        (await rejects(() => Project.load(json, { onProgress: 'go' }))).includes('onProgress'));
});

// ---------------------------------------------------------------- Fonts
await test('fonts', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const rejects = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const SQUARE = 'fixtures/project/assets/square.ttf'; // "A" is a filled square, 1 em wide, 0.8 em high
    // Draw "A" at 20px: with the square font, x 0..20, y 2..18 is filled
    const drawA = (font) => {
        const c = makeCanvas(30, 20, `police : ${font}`);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 30, 20);
        ctx.fillStyle = '#f00'; ctx.font = font; ctx.textBaseline = 'alphabetic';
        ctx.fillText('A', 0, 18);
        return c;
    };
    const square = (c) => [[2, 4], [17, 4], [2, 16], [17, 16], [10, 10]].every(([x, y]) => eq(px(c, x, y), RED));

    // ---- Font.load
    check('police : pas encore chargée', !square(drawA('20px "JSGE Square 1"')));
    const font = await Font.load({ family: 'JSGE Square 1', src: SQUARE });
    check('police : chargée, propriétés', font.family === 'JSGE Square 1' && font.src === SQUARE && font.weight === 'normal' && font.style === 'normal' &&
        font.face instanceof FontFace && document.fonts.has(font.face));
    check('police : utilisée par le canvas', square(drawA('20px "JSGE Square 1"')));
    check('police : toJSON', same(font.toJSON(), { family: 'JSGE Square 1', src: SQUARE, weight: 'normal', style: 'normal' }));
    const bold = await Font.load({ family: 'JSGE Square 1', src: SQUARE, weight: 'bold', style: 'italic' });
    check('police : variante grasse / italique', bold.weight === 'bold' && bold.style === 'italic' && square(drawA('italic bold 20px "JSGE Square 1"')));
    const fw = await warnings(() => Font.load({ family: 'JSGE Square 9', src: SQUARE, size: 3 }));
    check('police : option inconnue signalée', fw.some((m) => m.includes('"size"')), fw.join('|'));
    check('police : options invalides refusées', (await rejects(() => Font.load({ src: SQUARE }))).includes('family') &&
        (await rejects(() => Font.load({ family: 'X' }))).includes('src') &&
        (await rejects(() => Font.load({ family: 'X', src: SQUARE, weight: 0 }))).includes('weight') &&
        (await rejects(() => Font.load({ family: 'X', src: SQUARE, weight: 'heavy' }))).includes('weight') &&
        (await rejects(() => Font.load({ family: 'X', src: SQUARE, weight: 1001 }))).includes('weight') && (await Font.load({ family: 'JSGE Square 8', src: SQUARE, weight: '300' })).weight === '300' &&
        (await rejects(() => Font.load({ family: 'X', src: SQUARE, style: 'bold' }))).includes('style'));
    check('police : fichier manquant', (await rejects(() => Font.load({ family: 'X', src: 'fixtures/missing.woff2' }))).includes('Failed to load font fixtures/missing.woff2'));

    // ---- Project.load: loaded with the other files, counted in the progress, path relative to the JSON
    const json = { format: 'jsge', version: 1, fonts: [{ family: 'JSGE Square 2', src: 'assets/square.ttf' }, { family: 'JSGE Square 2', src: 'assets/square.ttf', weight: 700 }],
        sprites: [{ name: 'red', src: 'assets/red.png' }] };
    const calls = [];
    const project = await Project.load(json, { baseUrl: 'fixtures/project/level.json', onProgress: (p) => calls.push([p.loaded, p.total, p.file]) });
    check('police : Project.load', project.fonts.length === 2 && project.fonts[0].family === 'JSGE Square 2' && project.fonts[1].weight === 700 &&
        project.fonts[0].src.endsWith('/JSGE/tests/fixtures/project/assets/square.ttf') && square(drawA('20px "JSGE Square 2"')));
    check('police : comptée dans la progression', calls.length === 4 && calls.every((c) => c[1] === 3) && calls.filter((c) => c[2] === 'assets/square.ttf').length === 2, JSON.stringify(calls));
    const out = Project.create({ fonts: project.fonts, sprites: project.sprites, baseUrl: 'fixtures/project/level.json' }).toJSON();
    check('police : export, chemins relatifs, défauts omis', same(out.fonts, [{ family: 'JSGE Square 2', src: 'assets/square.ttf' }, { family: 'JSGE Square 2', src: 'assets/square.ttf', weight: 700 }]), JSON.stringify(out.fonts));
    const full = Project.create({ fonts: [font], defaults: true }).toJSON();
    check('police : export avec defaults', same(full.fonts[0], { family: 'JSGE Square 1', src: full.fonts[0].src, weight: 'normal', style: 'normal' }) &&
        !('fonts' in Project.create({}).toJSON()) && Array.isArray(Project.create({ defaults: true }).toJSON().fonts));

    // ---- Errors
    const base = { format: 'jsge', version: 1 };
    const missing = await rejects(() => Project.load({ ...base, fonts: [{ family: 'Gone', src: 'missing.woff2' }] }));
    check('police : fichier manquant dans le projet', missing.includes('fonts[0] ("Gone")') && missing.includes('Failed to load font'), missing);
    check('police : entrée invalide dans le projet', (await rejects(() => Project.load({ ...base, fonts: [3] }))).includes('fonts[0]') &&
        (await rejects(() => Project.load({ ...base, fonts: {} }))).includes('fonts must be an array'));
    const twin = await rejects(() => Project.load({ ...base, fonts: [{ family: 'JSGE Square 3', src: SQUARE }, { family: 'JSGE Square 3', src: SQUARE, weight: '400' }] }));
    check('police : doublon refusé au chargement (normal = 400)', twin.includes('fonts[0] and fonts[1] are the same font'), twin);
    const dupExport = (() => { try { Project.create({ fonts: [font, font] }).toJSON(); return ''; } catch (e) { return e.message; } })();
    check('police : doublon refusé à l\'export', dupExport.includes('same font'), dupExport);
    check('police : Project.create fonts invalide', (() => { try { Project.create({ fonts: ['x'] }); return ''; } catch (e) { return e.message; } })().includes('Font'));
});

// ---------------------------------------------------------------- Sound groups, fades, music
await test('sound groups', async () => {
    const wav = (seconds, frequency = 440) => {
        const rate = 8000, count = Math.round(seconds * rate);
        const view = new DataView(new ArrayBuffer(44 + count * 2));
        const text = (offset, value) => [...value].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
        text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, count * 2, true);
        for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.round(Math.sin(i / rate * frequency * 2 * Math.PI) * 8000), true);
        let binary = '';
        new Uint8Array(view.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
        return 'data:audio/wav;base64,' + btoa(binary);
    };
    const throws = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const tone = wav(1), other = wav(1, 330);
    const click = await Sound.load({ src: wav(0.3), name: 'click' });
    const theme = await Sound.load({ src: tone, name: 'theme', group: 'music' });
    const boss = await Sound.load({ src: other, name: 'boss', group: 'music' });
    // Groups
    check('groupes : "sfx" par défaut, option group', click.group === 'sfx' && theme.group === 'music' && Sound.group('music') === Sound.group('music') &&
        Sound.groups.some((group) => group.name === 'music') && Sound.group('music').volume === 1 && !Sound.group('music').muted);
    check('groupes : valeurs vérifiées', (await throws(() => Sound.group(''))).includes('group') && (await throws(() => { Sound.group('music').volume = -1; })).includes('volume') &&
        (await throws(() => { Sound.group('music').muted = 1; })).includes('muted') && (await throws(() => Sound.load({ src: tone, group: 3 }))).includes('group') &&
        (await throws(() => { click.group = ''; })).includes('group'));
    // The volume heard: an analyser after the master gain would need more; the groups are checked through their state
    const a = theme.play({ loop: true }), b = click.play({ loop: true });
    check('groupes : sons du groupe', JSON.stringify(Sound.group('music').sounds.map((sound) => sound.name)) === '["theme"]' &&
        JSON.stringify(Sound.group('sfx').sounds.map((sound) => sound.name)) === '["click"]');
    Sound.group('music').volume = 0.4; Sound.group('sfx').muted = true;
    check('groupes : volume et muet', Sound.group('music').volume === 0.4 && Sound.group('sfx').muted && a.playing && b.playing);
    Sound.group('music').pause();
    check('groupes : pause du groupe seulement', a.paused && b.playing);
    Sound.group('music').resume();
    check('groupes : reprise', a.playing);
    click.group = 'ui';
    check('groupes : son changé de groupe', click.group === 'ui' && Sound.group('ui').sounds[0] === click && b.playing && !Sound.group('sfx').sounds.length);
    Sound.group('ui').stop();
    check('groupes : stop du groupe', b.ended && a.playing);
    a.stop();
    Sound.group('music').volume = 1; Sound.group('sfx').muted = false;
    click.group = 'sfx';
    // Fades of a playback
    const up = theme.play({ loop: true, volume: 0.8, fadeIn: 0.3 });
    check('fondus : fadeIn part de 0', up._gainValue < 0.2 && up.fading && up.volume === 0.8, up._gainValue);
    await sleep(450);
    check('fondus : fadeIn atteint le volume', Math.abs(up._gainValue - 0.8) < 0.01 && !up.fading, up._gainValue);
    up.fadeTo(0.2, 0.3);
    await sleep(150);
    const middle = up._gainValue;
    await sleep(300);
    check('fondus : fadeTo', middle < 0.75 && middle > 0.25 && Math.abs(up._gainValue - 0.2) < 0.01 && up.volume === 0.2, `${middle} ${up._gainValue}`);
    up.fadeTo(1, 5);
    up.volume = 0.5;
    check('fondus : volume donné, le fondu s\'arrête', up._gainValue === 0.5 && !up.fading);
    let stopped = null;
    const down = theme.play({ loop: true, onEnd: (sound, wasStopped) => { stopped = wasStopped; } });
    down.fadeOut(0.25);
    check('fondus : fadeOut en cours', down.playing && down.fading);
    await sleep(500);
    check('fondus : fadeOut arrête la lecture (stopped true)', down.ended && stopped === true, `${down.ended} ${stopped}`);
    const cut = theme.play({ loop: true });
    cut.fadeTo(0, 2);
    cut.pause();
    check('fondus : pause pendant un fondu, valeur finale', cut.paused && cut._gainValue === 0 && cut.volume === 0);
    cut.stop();
    const cut2 = theme.play({ loop: true });
    cut2.fadeOut(2);
    cut2.pause();
    check('fondus : pause pendant un fadeOut, arrêtée', cut2.ended);
    check('fondus : valeurs vérifiées', (await throws(() => up.fadeTo(-1, 1))).includes('volume') && (await throws(() => up.fadeOut(-1))).includes('fadeOut') &&
        (await throws(() => theme.play({ fadeIn: 'x' }))).includes('fadeIn'));
    up.stop();
    // Music: crossfade
    check('musique : aucune au départ', Sound.music === null);
    const m1 = Sound.playMusic(theme, { fade: 0.3 });
    check('musique : jouée en boucle avec un fondu', Sound.music === m1 && m1.loop && m1.fading && m1.sound === theme);
    check('musique : la même ne recommence pas', Sound.playMusic(theme) === m1);
    await sleep(400);
    const m2 = Sound.playMusic(boss, { fade: 0.3 });
    await sleep(150);
    check('musique : fondu enchaîné', Sound.music === m2 && m1.playing && m1.fading && m2.fading && m1._gainValue < 0.9 && m2._gainValue > 0.1, `${m1._gainValue} ${m2._gainValue}`);
    await sleep(350);
    check('musique : l\'ancienne arrêtée', m1.ended && m2.playing && Math.abs(m2._gainValue - 1) < 0.01);
    Sound.stopMusic({ fade: 0 });
    check('musique : stopMusic', m2.ended && Sound.music === null);
    const m3 = Sound.playMusic(theme, { fade: 0, loop: false, volume: 0.5 });
    check('musique : options', !m3.loop && m3.volume === 0.5 && m3._gainValue === 0.5 && !m3.fading);
    Sound.stopMusic({ fade: 0.1 });
    await sleep(300);
    check('musique : stopMusic avec fondu', m3.ended && Sound.music === null);
    check('musique : valeurs vérifiées', (await throws(() => Sound.playMusic('theme'))).includes('Sound') && (await throws(() => Sound.playMusic(theme, { fade: -1 }))).includes('fade'));
    // Export: the group, "sfx" left out
    const json = Project.create({ sounds: [click, theme] }).toJSON();
    check('groupes : exportés ("sfx" omis)', !('group' in json.sounds[0]) && json.sounds[1].group === 'music' && theme.toJSON().group === 'music');
    const loaded = await Project.load({ format: 'jsge', version: 1, sounds: [{ name: 'song', src: tone, group: 'music' }], scenes: [] });
    check('groupes : chargés par Project.load', loaded.sound('song').group === 'music');
});

// ---------------------------------------------------------------- Sound speed, pan, place in the world
await test('sound speed position', async () => {
    const wav = (seconds, frequency = 440) => {
        const rate = 8000, count = Math.round(seconds * rate);
        const view = new DataView(new ArrayBuffer(44 + count * 2));
        const text = (offset, value) => [...value].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
        text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, count * 2, true);
        for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.round(Math.sin(i / rate * frequency * 2 * Math.PI) * 8000), true);
        let binary = '';
        new Uint8Array(view.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
        return 'data:audio/wav;base64,' + btoa(binary);
    };
    const throws = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;
    const tone = await Sound.load({ src: wav(2) });
    // Speed
    const plain = tone.play();
    check('vitesse : 1 par défaut, pan 0, pas placée', plain.speed === 1 && plain.pan === 0 && plain.at === null && plain.range === 0 && plain.distanceVolume === 1);
    plain.stop();
    const fast = tone.play({ speed: 2 });
    await sleep(200);
    const p1 = fast.position;
    check('vitesse : 2 avance deux fois plus vite', fast.speed === 2 && p1 > 0.3 && p1 < 0.6, p1);
    fast.speed = 0.5;
    const p2 = fast.position;
    await sleep(200);
    const p3 = fast.position;
    check('vitesse : changée en cours, repart de sa position', near(p2, p1, 0.06) && p3 - p2 > 0.05 && p3 - p2 < 0.16, `${p1} ${p2} ${p3}`);
    fast.pause();
    fast.speed = 3;
    const pausedAt = fast.position;
    fast.resume();
    await sleep(100);
    check('vitesse : changée en pause, appliquée à la reprise', fast.speed === 3 && fast.position - pausedAt > 0.2, `${pausedAt} ${fast.position}`);
    fast.stop();
    const speeds = Array.from({ length: 20 }, () => { const pb = tone.play({ speed: [0.8, 1.2], volume: 0 }); pb.stop(); return pb.speed; });
    check('vitesse : [min, max] tirée au hasard', speeds.every((v) => v >= 0.8 && v <= 1.2) && new Set(speeds).size > 1, speeds.join());
    check('vitesse : valeurs vérifiées', (await throws(() => tone.play({ speed: 0 }))).includes('speed') && (await throws(() => tone.play({ speed: 11 }))).includes('speed') &&
        (await throws(() => tone.play({ speed: [2, 1] }))).includes('speed') && (await throws(() => tone.play({ speed: '2' }))).includes('speed') &&
        (await throws(() => { plain.speed = 20; })).includes('speed'));
    // Pan
    const left = tone.play({ pan: -0.5, volume: 0 });
    check('pan : option', left.pan === -0.5);
    left.pan = 1;
    const later = tone.play({ volume: 0 });
    later.pan = -1;
    check('pan : propriété (aussi sur une lecture sans pan au départ)', left.pan === 1 && later.pan === -1 && later.playing);
    check('pan : valeurs vérifiées', (await throws(() => tone.play({ pan: 2 }))).includes('pan') && (await throws(() => { left.pan = -1.5; })).includes('pan'));
    left.stop(); later.stop();
    // Place in the world, listener: the main camera (center 200, 100)
    const savedCameras = Camera.cameras;
    const c = makeCanvas(400, 200, 'sound at');
    const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 200 }, backgroundColor: '#000' });
    Camera.cameras = [cam];
    try {
        const point = { x: 500, y: 100 };
        const right = tone.play({ at: point, loop: true });
        check('position : volume et pan depuis le centre de la caméra', right.at === point && right.range === 600 && near(right.distanceVolume, 0.5) && near(right.pan, 0.5),
            `${right.distanceVolume} ${right.pan}`);
        point.x = -100;
        await frame(cam);
        check('position : suit le point à chaque frame', near(right.distanceVolume, 0.5) && near(right.pan, -0.5), `${right.distanceVolume} ${right.pan}`);
        point.x = 900;
        await frame(cam);
        check('position : au-delà de la portée, volume 0', right.distanceVolume === 0 && right.pan === 1);
        cam.scroll.x = 500;
        await frame(cam);
        check('position : suit la caméra', near(right.distanceVolume, 1 - 200 / 600) && near(right.pan, 200 / 600), `${right.distanceVolume} ${right.pan}`);
        cam.scroll.x = 0;
        Time.pause();
        point.x = 200;
        await frame(cam);
        check('position : mise à jour aussi en pause', right.distanceVolume === 1 && right.pan === 0);
        Time.resume();
        check('position : pan en lecture seule', (await throws(() => { right.pan = 0; })).includes('pan'));
        right.stop();
        point.x = 500;
        await frame(cam);
        check('position : arrêtée, plus mise à jour', right.distanceVolume === 1 && right.ended);
        // Entity followed (center of its hitbox), range, falloffs
        const enemy = Entity.create({ sprite: rectSprite(20, 20, 'red'), position: { x: 290, y: 90 } });
        const step = tone.play({ at: enemy, range: 200, volume: 0 });
        check('position : entité (centre de la hitbox), range', near(step.distanceVolume, 0.5) && near(step.pan, 0.5), `${step.distanceVolume} ${step.pan}`);
        enemy.position = { x: 90, y: 90 };
        await frame(cam);
        check('position : entité suivie', near(step.distanceVolume, 0.5) && near(step.pan, -0.5), `${step.distanceVolume} ${step.pan}`);
        step.stop();
        const quad = tone.play({ at: { x: 500, y: 100 }, falloff: 'quadratic', volume: 0 });
        const custom = tone.play({ at: { x: 500, y: 100 }, falloff: (distance, range) => distance / range / 10, volume: 0 });
        check('position : falloff "quadratic" et fonction', near(quad.distanceVolume, 0.25) && near(custom.distanceVolume, 0.05), `${quad.distanceVolume} ${custom.distanceVolume}`);
        quad.stop(); custom.stop();
        // Defaults and listener
        Sound.range = 300; Sound.falloff = 'quadratic';
        const def = tone.play({ at: { x: 350, y: 100 }, volume: 0 });
        check('position : Sound.range et Sound.falloff par défaut', def.range === 300 && near(def.distanceVolume, 0.25), def.distanceVolume);
        Sound.listener = { x: 350, y: 100 };
        await frame(cam);
        check('position : Sound.listener', def.distanceVolume === 1 && def.pan === 0);
        Sound.listener = enemy;
        await frame(cam);
        check('position : Sound.listener entité', near(def.distanceVolume, (1 - 250 / 300) ** 2), def.distanceVolume);
        Sound.listener = null;
        Camera.cameras = [];
        await frame(cam);
        check('position : sans caméra ni listener, entendu au listener', def.distanceVolume === 1 && def.pan === 0 && Sound.listener === null);
        def.stop();
        Sound.range = 600; Sound.falloff = 'linear';
        const warned = await warnings(() => tone.play({ range: 100, volume: 0 }).stop());
        const errors = [
            await throws(() => tone.play({ at: { x: 1, y: 1 }, pan: 0 })), await throws(() => tone.play({ at: 'player' })),
            await throws(() => tone.play({ at: { x: 1, y: 1 }, range: 0 })), await throws(() => tone.play({ at: { x: 1, y: 1 }, falloff: 'log' })),
            await throws(() => { Sound.listener = { x: 0, y: 0 }; try { tone.play({ at: { x: 250, y: 100 }, falloff: () => NaN }); } finally { Sound.listener = null; } }), await throws(() => { Sound.range = -1; }),
            await throws(() => { Sound.falloff = 3; }), await throws(() => { Sound.listener = 'cam'; })];
        const expected = ['pan', 'at', 'range', 'falloff', 'falloff', 'Sound.range', 'Sound.falloff', 'Sound.listener'];
        check('position : valeurs vérifiées', errors.every((error, i) => error.includes(expected[i])), errors.join(' | '));
        check('position : range sans at, avertissement', warned.some((w) => w.includes('range')), warned.join());
    } finally {
        Sound.listener = null; Sound.range = 600; Sound.falloff = 'linear';
        Camera.cameras = savedCameras;
        Sound.stopAll();
    }
});

await test('templates', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const rejects = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    const handlers = { patrol() {}, click() {} };
    const json = { format: 'jsge', version: 1,
        sprites: [{ name: 's', dimensions: { width: 10, height: 10 } }],
        templates: [
            { name: 'slime', type: 'Entity', sprite: 's', physic: true, group: 'slime', script: 'scripts/slime.js', onUpdate: 'patrol', zOrder: 2, assigns: { direction: -1, speed: 1 } },
            { name: 'btn', type: 'Button', value: 'Template text', backgroundColor: 'red', dimensions: { width: 50, height: 20 }, onClick: 'click' },
            { name: 'boom', type: 'ParticleEmitter', emissionRate: 30 },
        ],
        scenes: [{ name: 'level', objects: [
            { template: 'slime', name: 'slime1', position: { x: 5, y: 6 } },
            { template: 'slime', name: 'slime2', physic: false, zOrder: 3, assigns: { speed: 2 } },
            { template: 'btn', name: 'play', value: 'Play' },
            { template: 'btn', name: 'blank' },
            { type: 'Entity', name: 'fox', sprite: 's', script: 'scripts/fox.js' },
        ] }] };
    let loaded;
    await warnings(async () => { loaded = await Project.load(structuredClone(json), { handlers }); });
    const level = loaded.scene('level');
    const [slime1, slime2, play, blank, fox] = ['slime1', 'slime2', 'play', 'blank', 'fox'].map((n) => level.get(n));
    check('templates : objet issu du modèle', slime1.physic && slime1.group === 'slime' && slime1.onUpdate === handlers.patrol && slime1.script === 'scripts/slime.js' &&
        slime1.template === 'slime' && slime1.direction === -1 && slime1.speed === 1 && slime1.position.x === 5 && slime1.sprite === loaded.sprite('s'));
    check('templates : clés de l\'objet prioritaires, assigns fusionnés', !slime2.physic && slime2.speed === 2 && slime2.direction === -1);
    check('templates : zOrder du modèle', level._items.find(({ el }) => el === slime1).zOrder === 2 && level._items.find(({ el }) => el === slime2).zOrder === 3);
    check('templates : texte d\'un bouton jamais hérité', play.value === 'Play' && !blank.value && blank.backgroundColor === 'red' && blank.onClick === handlers.click &&
        blank.template === 'btn', JSON.stringify([play.value, blank.value]));
    check('templates : objet sans modèle, avec son script', fox.template === null && fox.script === 'scripts/fox.js');
    check('templates : liste et copie', JSON.stringify(loaded.templates) === JSON.stringify(json.templates) && loaded.template('slime').assigns.speed === 1 &&
        loaded.template('nope') === null);
    // Export: the template and what differs from it
    let out;
    await warnings(() => { out = roundTrip(loaded); });
    // Same JSON whatever the order of the keys
    const sorted = (value) => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
        ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted(value[k])])) : value;
    const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
    const named = (json, name) => json.scenes[0].objects.find((o) => o.name === name);
    check('templates : export en différences', same(named(out, 'slime1'), { template: 'slime', name: 'slime1', position: { x: 5, y: 6 } }), JSON.stringify(named(out, 'slime1')));
    check('templates : export, valeur par défaut du moteur écrite', same(named(out, 'slime2'), { template: 'slime', zOrder: 3, name: 'slime2', physic: false, assigns: { speed: 2 } }),
        JSON.stringify(named(out, 'slime2')));
    check('templates : export des boutons', named(out, 'play').value === 'Play' && named(out, 'play').template === 'btn' && !('backgroundColor' in named(out, 'play')) &&
        !('type' in named(out, 'play')) && same(named(out, 'blank'), { template: 'btn', name: 'blank' }), JSON.stringify([named(out, 'play'), named(out, 'blank')]));
    check('templates : export sans modèle (script écrit)', named(out, 'fox').type === 'Entity' && named(out, 'fox').script === 'scripts/fox.js' && !('template' in named(out, 'fox')));
    check('templates : section exportée', JSON.stringify(out.templates) === JSON.stringify(json.templates));
    let again;
    await warnings(async () => { again = roundTrip(await Project.load(structuredClone(out), { handlers })); });
    check('templates : export stable', JSON.stringify(again) === JSON.stringify(out));
    // fromTemplate: a new object, in no scene
    const slime3 = loaded.fromTemplate('slime', { position: { x: 50, y: 0 }, name: 'slime3' }, [{ speed: 5 }]);
    check('fromTemplate : options et assigns', slime3.template === 'slime' && slime3.speed === 5 && slime3.direction === -1 && slime3.physic && slime3.position.x === 50 &&
        slime3.onUpdate === handlers.patrol && !level.get('slime3'));
    level.add(slime3);
    await warnings(() => { out = roundTrip(loaded); });
    check('fromTemplate : exporté en différences', same(named(out, 'slime3'), { template: 'slime', zOrder: 0, name: 'slime3', position: { x: 50, y: 0 }, assigns: { speed: 5 } }),
        JSON.stringify(named(out, 'slime3')));
    const fromBtn = loaded.fromTemplate('btn');
    check('fromTemplate : autres types', loaded.fromTemplate('boom').emissionRate === 30 && !fromBtn.value && fromBtn.backgroundColor === 'red');
    fromBtn.destroy();
    check('fromTemplate : modèle inconnu', throws(() => loaded.fromTemplate('nope')).includes('template "nope" not found'));
    // clone keeps the template, the script can be replaced
    check('clone : modèle gardé, script remplaçable', slime1.clone().template === 'slime' && slime1.clone().script === 'scripts/slime.js' &&
        slime1.clone({ script: 'scripts/boss.js' }).script === 'scripts/boss.js' && loaded.fromTemplate('boom').clone().template === 'boom');
    // Errors
    const bad = (change) => { const copy = structuredClone(json); change(copy); return rejects(() => Project.load(copy, { handlers })); };
    check('templates : erreurs', (await bad((j) => { j.templates.push({ name: 'slime', type: 'Entity' }); })).includes('another template is named "slime"') &&
        (await bad((j) => { j.templates[0].type = 'Nope'; })).includes('unknown type') &&
        (await bad((j) => { j.templates[2].template = 'slime'; })).includes('cannot use another template') &&
        (await bad((j) => { j.scenes[0].objects[0].template = 'nope'; })).includes('template "nope" not found') &&
        (await bad((j) => { j.scenes[0].objects[0].type = 'GameElement'; })).includes('is not the type of the template'),
        await bad((j) => { j.scenes[0].objects[0].type = 'GameElement'; }));
    check('templates : JSON seulement', throws(() => Project.create({ templates: [{ name: 'f', type: 'Entity', onUpdate: () => {} }] })).includes('must be JSON'));
    check('script : validé', throws(() => Entity.create({ sprite: loaded.sprite('s'), script: '' })).includes('Invalid Entity script'));
});

await test('bounds', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(100, 100, 'bounds');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'blue');
    const left = [];
    const scene = Scene.create({ bounds: { x: 0, y: 0, width: 100, height: 100 }, onLeaveBounds: (obj, sc) => { left.push([obj.name, sc === scene]); return obj.name === 'player' ? false : undefined; } });
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    const inScene = (obj) => scene._items.some(({ el }) => el === obj);

    // An arrow leaving the world on the right: destroyed once entirely out
    const arrow = Entity.create({ sprite: box, name: 'arrow', position: { x: 85, y: 10 }, velocity: { x: 5, y: 0 } });
    scene.add(arrow);
    await run(2);
    check('bounds : partiellement sortie, gardée', inScene(arrow) && left.length === 0, String(arrow.position.x));
    await run(3);
    check('bounds : entièrement sortie, détruite', !inScene(arrow) && left.length === 1 && left[0][0] === 'arrow' && left[0][1], JSON.stringify(left));
    // Falling debris (gravity, no blockedAt), any side
    const debris = Entity.create({ sprite: box, name: 'debris', physic: true, position: { x: 40, y: 80 }, gravity: { y: 2 } });
    scene.add(debris);
    await run(10);
    check('bounds : débris tombé détruit', !inScene(debris) && left.at(-1)[0] === 'debris');
    // onLeaveBounds returns false: kept, called once per exit
    left.length = 0;
    const player = Entity.create({ sprite: box, name: 'player', position: { x: -20, y: 10 } });
    scene.add(player);
    await run(3);
    check('bounds : false garde l’entité, un seul appel', inScene(player) && left.length === 1, JSON.stringify(left));
    player.position = { x: 10, y: 10 }; await run();
    player.position = { x: 10, y: 200 }; await run(2);
    check('bounds : rappelé à chaque nouvelle sortie', inScene(player) && left.length === 2, JSON.stringify(left));
    // GameElement: never destroyed, onLeaveBounds called once
    left.length = 0;
    const crate = GameElement.create({ sprite: box, name: 'crate', position: { x: 50, y: 50 } });
    scene.add(crate);
    await run();
    crate.position = { x: 150, y: 50 };
    await run(3);
    check('bounds : GameElement signalé, pas détruit', inScene(crate) && left.length === 1 && left[0][0] === 'crate', JSON.stringify(left));
    // No callback: destroyed silently. No bounds: nothing happens
    const plain = Scene.create({ bounds: { x: 0, y: 0, width: 100, height: 100 } });
    const lost = Entity.create({ sprite: box, position: { x: 500, y: 0 } });
    plain.add(lost);
    await frame(cam, () => plain.draw(cam));
    check('bounds : sans callback, détruite', plain._items.length === 0);
    const free = Scene.create();
    const far = Entity.create({ sprite: box, position: { x: 5000, y: 0 } });
    free.add(far);
    await frame(cam, () => free.draw(cam));
    check('bounds : null, aucune limite', free._items.length === 1 && free.bounds === null);
    check('bounds : validées', throws(() => { free.bounds = { x: 0, y: 0, width: 0, height: 10 }; }) && throws(() => { free.bounds = { x: 0, y: 0, width: 10 }; }) &&
        throws(() => { free.bounds = [0, 0, 1, 1]; }) && throws(() => { free.onLeaveBounds = 3; }));

    // destroy(): removed from every scene
    const shared = Entity.create({ sprite: box });
    const s1 = Scene.create(), s2 = Scene.create();
    s1.add(shared); s2.add(shared);
    shared.destroy();
    check('Entity.destroy : retirée de toutes ses scènes', s1._items.length === 0 && s2._items.length === 0);

    // JSON
    const handlers = { out() {} };
    const level = Scene.create({ name: 'world', bounds: { x: -10, y: 0, width: 400, height: 300 }, onLeaveBounds: handlers.out });
    const other = Scene.create({ name: 'other' });
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level, other], handlers })); });
    check('Project.toJSON : bounds, onLeaveBounds', JSON.stringify(json.scenes[0].bounds) === '{"x":-10,"y":0,"width":400,"height":300}' &&
        json.scenes[0].onLeaveBounds === 'out' && !('bounds' in json.scenes[1]) && !('onLeaveBounds' in json.scenes[1]), JSON.stringify(json.scenes));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json, { handlers }); });
    check('Project.load : bounds, onLeaveBounds relus', loaded.scene('world').bounds.width === 400 && loaded.scene('world').onLeaveBounds === handlers.out &&
        loaded.scene('other').bounds === null);
    cam.deleteCamera(cam);
});

await test('entity blocking', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(200, 100, 'entityblocking');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'blue');
    const scene = Scene.create();
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };

    // A guard (elevation 1) stops the player (blockedAt 1)
    const guard = Entity.create({ sprite: box, physic: true, elevation: 1, position: { x: 100, y: 10 } });
    const player = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 70, y: 10 }, velocity: { x: 4, y: 0 } });
    scene.add(guard); scene.add(player);
    await run(10);
    check('entités : arrêté par une autre entité', player.position.x === 90 && player.blocked.right, String(player.position.x));
    // Touching counts as a collision for addColisionWithEntity, on both sides
    let hits = 0, hitsBack = 0;
    player.addColisionWithEntity(guard, () => hits++);
    guard.addColisionWithEntity(player, () => hitsBack++);
    await run(2);
    check('entités : collision au contact (les deux sens)', hits >= 2 && hitsBack >= 1, `${hits} ${hitsBack}`);
    player.removeColisionWithEntity(guard); guard.removeColisionWithEntity(player);
    // An arrow (blockedAt 2) flies over the guard (elevation 1)
    const arrow = Entity.create({ sprite: box, physic: true, blockedAt: 2, position: { x: 80, y: 30 }, velocity: { x: 5, y: 0 } });
    guard.position = { x: 100, y: 30 };
    scene.add(arrow);
    await run(6);
    check('entités : la flèche passe au-dessus du garde', arrow.position.x === 110, String(arrow.position.x));
    scene.remove(arrow);
    // No elevation: blocks nobody
    guard.position = { x: 100, y: 10 };
    guard.elevation = null;
    player.position = { x: 90, y: 10 };
    await run(5);
    check('entités : elevation null, ne bloque pas', player.position.x === 110 && !player.blocked.right, String(player.position.x));
    // Other plane: no blocking
    guard.elevation = 1;
    player.position = { x: 70, y: 10 }; player.plane = 1;
    await run(10);
    check('entités : plans différents, pas de blocage', player.position.x === 110, String(player.position.x));
    player.plane = 0;
    player.position = { x: 70, y: 10 };
    await run(10);
    check('entités : même plan, blocage', player.position.x === 90);
    // Standing on another entity (gravity)
    player.velocity = { x: 0, y: 0 };
    const crate = Entity.create({ sprite: box, physic: true, elevation: 1, position: { x: 30, y: 60 } });
    const jumper = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 30, y: 10 }, gravity: { y: 1 } });
    scene.add(crate); scene.add(jumper);
    await run(15);
    check('entités : debout sur une entité (grounded)', jumper.position.y === 50 && jumper.grounded, String(jumper.position.y));
    // An entity is never blocked by itself; drawn directly (no scene) it blocks too
    const self = Entity.create({ sprite: box, physic: true, blockedAt: 1, elevation: 1, position: { x: 150, y: 80 }, velocity: { x: 1, y: 0 } });
    scene.add(self);
    await run(2);
    check('entités : pas bloquée par elle-même', self.position.x === 152);
    scene.remove(self);
    const wall = Entity.create({ sprite: box, physic: true, elevation: 2, position: { x: 170, y: 80 } });
    const walker = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 150, y: 80 }, velocity: { x: 3, y: 0 } });
    for (let i = 0; i < 5; i++) await frame(cam, () => { wall.draw(cam); walker.draw(cam); });
    check('entités : dessinée sans scène, bloque aussi', walker.position.x === 160, String(walker.position.x));

    // Validation, JSON
    check('elevation / plane : validés', throws(() => { guard.elevation = '1'; }) && throws(() => { guard.plane = 1.5; }) && throws(() => { guard.plane = null; }));
    const level = Scene.create({ name: 'eb' });
    level.add(Entity.create({ sprite: box, name: 'guard', elevation: 2, plane: 1 }));
    level.add(Entity.create({ sprite: box, name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); });
    const [g, p] = json.scenes[0].objects;
    check('Project.toJSON : elevation, plane', g.elevation === 2 && g.plane === 1 && !('elevation' in p) && !('plane' in p), JSON.stringify([g, p]));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    const back = loaded.scene('eb').get('guard');
    check('Project.load : elevation, plane relus', back.elevation === 2 && back.plane === 1 && loaded.scene('eb').get('plain').elevation === null);
    cam.deleteCamera(cam);
});

await test('element planes', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(200, 100, 'planes');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'blue');
    // Tiles of 10 px: 0 deck (elevation 0), 1 water / railing (elevation 1)
    const tileset = Sprite.create({ name: 'bridge', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    const map = TileMap.create({ tileset, columns: 20, rows: 10, layers: [{ name: 'water', plane: 0 }, { name: 'bridge', plane: 1 }] });
    map.fill(1, { layer: 'water', column: 10, columns: 1 });                 // water: x 100..110
    map.fill(1, { layer: 'bridge', column: 5, row: 0, columns: 10, rows: 1 }); // railing: y 0..10
    check('TileLayer plane : lu', map.layer('water').plane === 0 && map.layer('bridge').plane === 1 && TileMap.create({ tileset, columns: 1, rows: 1 }).layer(0).plane === null);
    check('elevationAt avec plan', map.elevationAt(10, 3) === 1 && map.elevationAt(10, 3, 1) === 0 && map.elevationAt(10, 3, 0) === 1 && map.elevationAt(7, 0, 0) === 0 && map.elevationAt(7, 0, 1) === 1);
    const scene = Scene.create();
    scene.add(map);
    const run = async (entity, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); entity.draw(cam); }); };

    // Plane 0: stopped by the water. Plane 1: crosses it on the bridge
    const player = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 80, y: 30 }, velocity: { x: 5, y: 0 } });
    await run(player, 6);
    check('calque plan 0 : bloque le plan 0', player.position.x === 90 && player.blocked.right, String(player.position.x));
    player.plane = 1;
    await run(player, 6);
    check('calque plan 0 : ne bloque pas le plan 1', player.position.x === 120, String(player.position.x));
    // The railing (plane 1) blocks plane 1, not plane 0
    player.velocity = { x: 0, y: -5 }; player.position = { x: 60, y: 30 };
    await run(player, 6);
    check('calque plan 1 : bloque le plan 1', player.position.y === 10 && player.blocked.top, String(player.position.y));
    player.plane = 0;
    await run(player, 2);
    check('calque plan 1 : ne bloque pas le plan 0', player.position.y === 0, String(player.position.y));
    // A layer without plane blocks every plane
    map.layer('water').plane = null;
    player.plane = 1; player.position = { x: 80, y: 30 }; player.velocity = { x: 5, y: 0 };
    await run(player, 6);
    check('calque plan null : bloque tous les plans', player.position.x === 90, String(player.position.x));
    map.layer('water').plane = 0;

    // GameElement plane
    const marked = [];
    const crate = GameElement.create({ sprite: box, plane: 1, position: { x: 160, y: 60 }, onCollision: (entity) => marked.push(entity.plane) });
    scene.add(crate);
    player.plane = 0; player.position = { x: 140, y: 60 }; player.velocity = { x: 5, y: 0 };
    await run(player, 4);
    check('GameElement plan 1 : ne bloque pas le plan 0, onCollision quand même', player.position.x === 160 && marked.includes(0), `${player.position.x} ${marked}`);
    player.plane = 1; player.position = { x: 140, y: 60 };
    await run(player, 4);
    check('GameElement plan 1 : bloque le plan 1', player.position.x === 150 && player.blocked.right, String(player.position.x));
    crate.plane = null; player.plane = 7; player.position = { x: 140, y: 60 };
    await run(player, 4);
    check('GameElement plan null : bloque tous les plans', player.position.x === 150);
    // Marker changing the plane (game code)
    const marker = GameElement.create({ sprite: box, elevation: 0, position: { x: 30, y: 80 }, onCollision: (entity) => { entity.plane = 1; } });
    scene.add(marker);
    player.plane = 0; player.position = { x: 15, y: 80 }; player.velocity = { x: 5, y: 0 };
    await run(player, 3);
    check('marqueur : onCollision change le plan', player.plane === 1);

    check('plane : validé', throws(() => { crate.plane = 1.5; }) && throws(() => { map.layer(0).plane = '1'; }) && throws(() => map.elevationAt(0, 0, 0.5)));
    // JSON
    crate.plane = 2;
    const level = Scene.create({ name: 'pl' });
    level.add(map); level.add(crate);
    level.add(GameElement.create({ sprite: box, name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); });
    const [m, cr, plain] = json.scenes[0].objects;
    check('Project.toJSON : plane des éléments et calques', cr.plane === 2 && !('plane' in plain) && m.layers[0].plane === 0 && m.layers[1].plane === 1, JSON.stringify([cr, plain, m.layers.map((l) => l.plane)]));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    const items = loaded.scene('pl')._items;
    check('Project.load : plane relus', items[1].el.plane === 2 && items[2].el.plane === null && items[0].el.layer('bridge').plane === 1);
    cam.deleteCamera(cam);
});

await test('camera follow', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(100, 100, 'follow');
    const cam = Camera.create({ canvas: c, name: 'main', dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const box = rectSprite(10, 10, 'blue');
    const hero = Entity.create({ sprite: box, name: 'hero', position: { x: 300, y: 200 } });   // center 305, 205
    const scene = Scene.create({ name: 'level', camera: cam });
    scene.add(hero);
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    const scroll = () => `${cam.scroll.x},${cam.scroll.y}`;

    // Centered, instant
    cam.follow(hero);
    await run();
    check('follow : entité centrée', scroll() === '255,155', scroll());
    check('follow : following', cam.following.entity === hero && cam.following.lerp === 1 && cam.following.bounds === null);
    hero.position.x += 20; await run();
    check('follow : suit le déplacement', scroll() === '275,155', scroll());
    // Drawn where it is: the entity is at the center of the canvas
    hero.position = { x: 300, y: 200 }; hero.sprite = rectSprite(10, 10, 'red');
    await run();
    check('follow : dessinée au centre', eq(px(c, 50, 50), RED) && eq(px(c, 30, 50), BLACK), JSON.stringify(px(c, 50, 50)));
    // Dead zone: no scroll while the center stays inside
    cam.follow(hero, { deadZone: { width: 40, height: 40 } });
    await run();
    hero.position.x += 15; await run();
    check('deadZone : pas de défilement à l’intérieur', scroll() === '255,155', scroll());
    hero.position.x += 15; await run();   // center 30 px right of the view center: 10 px past the zone
    check('deadZone : défile du dépassement', scroll() === '265,155', scroll());
    // Smooth: snap at the first frame, then half the distance per frame
    hero.position = { x: 300, y: 200 };
    cam.follow(hero, { lerp: 0.5 });
    await run();
    check('lerp : saut au premier frame (snap)', scroll() === '255,155', scroll());
    hero.position.x += 40; await run();
    check('lerp : moitié de la distance', scroll() === '275,155', scroll());
    await run();
    check('lerp : continue de rattraper', scroll() === '285,155', scroll());
    cam.follow(hero, { lerp: 0.5, snap: false });
    hero.position = { x: 300, y: 200 }; await run();
    check('lerp sans snap : pas de saut', scroll() === '270,155', scroll());
    // Bounds: never shows outside, centered when smaller than the camera
    cam.follow(hero, { bounds: { x: 0, y: 0, width: 400, height: 300 } });
    hero.position = { x: 10, y: 290 }; await run();
    check('bounds : bloquée au bord', scroll() === '0,200', scroll());
    hero.position = { x: 390, y: 10 }; await run();
    check('bounds : bloquée à l’autre bord', scroll() === '300,0', scroll());
    cam.follow(hero, { bounds: { x: 0, y: 0, width: 60, height: 300 } });
    await run();
    check('bounds plus petites que la caméra : centrées', cam.scroll.x === -20, scroll());
    // Stop
    cam.follow(null);
    hero.position = { x: 1000, y: 1000 }; await run();
    check('follow(null) : arrête de suivre', cam.following === null && cam.scroll.x === -20);
    check('follow : validé', throws(() => cam.follow({})) && throws(() => cam.follow(hero, { lerp: 0 })) && throws(() => cam.follow(hero, { lerp: 2 })) &&
        throws(() => cam.follow(hero, { deadZone: { width: -1, height: 0 } })) && throws(() => cam.follow(hero, { bounds: { x: 0, y: 0, width: 0, height: 1 } })) &&
        throws(() => cam.follow(hero, { snap: 1 })));

    // JSON: export by entity name, defaults left out, read back, followed again after a reset
    cam.follow(hero, { deadZone: { width: 40, height: 20 }, lerp: 0.2, bounds: { x: 0, y: 0, width: 800, height: 600 } });
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [scene] })); });
    check('Project.toJSON : follow', JSON.stringify(json.cameras[0].follow) === '{"entity":"hero","deadZone":{"width":40,"height":20},"lerp":0.2,"bounds":{"x":0,"y":0,"width":800,"height":600}}', JSON.stringify(json.cameras[0].follow));
    cam.follow(hero);
    let plain;
    await warnings(() => { plain = roundTrip(Project.create({ scenes: [scene] })); });
    check('Project.toJSON : follow, défauts omis', JSON.stringify(plain.cameras[0].follow) === '{"entity":"hero"}', JSON.stringify(plain.cameras[0].follow));
    const anonymous = Entity.create({ sprite: box });
    scene.add(anonymous);
    cam.follow(anonymous);
    let anon;
    const w = await warnings(() => { anon = roundTrip(Project.create({ scenes: [scene] })); });
    check('Project.toJSON : entité sans nom signalée', !('follow' in anon.cameras[0]) && w.some((m) => m.includes('without name')), w.join('|'));
    cam.follow(null);
    const c2 = makeCanvas(100, 100, 'follow2');
    let loaded;
    await warnings(async () => { loaded = await Project.load(json, { canvas: c2 }); });
    const lcam = loaded.camera('main'), lhero = loaded.scene('level').get('hero');
    check('Project.load : follow relu', lcam.following?.entity === lhero && lcam.following.lerp === 0.2 && lcam.following.deadZone.width === 40 && lcam.following.bounds.width === 800);
    let fresh;
    await warnings(() => { fresh = loaded.goTo('level', { reset: true }); });
    check('goTo reset : suit la nouvelle copie', lcam.following.entity === fresh.get('hero') && lcam.following.entity !== lhero && lcam.following.lerp === 0.2);
    const bad = roundTrip(json); bad.cameras[0].follow.entity = 'nobody';
    let err = '';
    await warnings(async () => { try { await Project.load(bad, { canvas: c2 }); } catch (e) { err = e.message; } });
    check('Project.load : entité suivie introuvable', err.includes('"nobody" not found'), err);
    Camera.cameras.filter((camera) => camera.canvas === c2).forEach((camera) => camera.deleteCamera(camera));
    cam.deleteCamera(cam);
});

await test('entity display', async () => {
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const c = makeCanvas(60, 20, 'display');
    const cam = Camera.create({ canvas: c, dimensions: { width: 60, height: 20 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    // visible / opacity
    const e = Entity.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 0, y: 0 }, velocity: { x: 1, y: 0 } });
    const el = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 30, y: 0 } });
    scene.add(e); scene.add(el);
    await run();
    check('visible : dessinés par défaut', eq(px(c, 5, 5), RED) && eq(px(c, 35, 5), RED));
    e.visible = false; el.visible = false;
    await run(2);
    check('visible false : non dessinés, entité mise à jour', eq(px(c, 5, 5), BLACK) && eq(px(c, 35, 5), BLACK) && e.position.x === 3, String(e.position.x));
    e.visible = true; el.visible = true; e.opacity = 0.5; el.opacity = 0.5;
    e.velocity = { x: 0, y: 0 };
    await run();
    const half = px(c, 5, 5), half2 = px(c, 35, 5);
    check('opacity 0.5 : à moitié transparent', Math.abs(half[0] - 128) < 4 && Math.abs(half2[0] - 128) < 4, JSON.stringify([half, half2]));
    e.opacity = 0;
    await run();
    check('opacity 0 : invisible', eq(px(c, 5, 5), BLACK));
    // Hidden element: still blocks and collides
    let touched = 0;
    const wall = GameElement.create({ sprite: rectSprite(10, 10, 'red'), visible: false, position: { x: 30, y: 0 }, onCollision: () => touched++ });
    const walker = Entity.create({ sprite: rectSprite(10, 10, 'blue'), physic: true, blockedAt: 1, position: { x: 12, y: 0 }, velocity: { x: 3, y: 0 } });
    const s2 = Scene.create(); s2.add(wall); s2.add(walker);
    for (let i = 0; i < 4; i++) await frame(cam, () => s2.draw(cam));
    check('GameElement caché : bloque et appelle onCollision', walker.position.x === 20 && touched > 0 && eq(px(c, 35, 5), BLACK), `${walker.position.x} ${touched}`);
    check('visible / opacity : validés', throws(() => { e.visible = 1; }) && throws(() => { e.opacity = NaN; }) && throws(() => { el.opacity = '0.5'; }) && (e.opacity = 2, e.opacity === 1) && (el.opacity = -0.1, el.opacity === 0) && (e.opacity = 1, el.opacity = 1, true) && throws(() => { el.visible = 'no'; }));

    // hitBox: public, world coordinates, animation hitbox
    const sheet = Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, frameRate: 1, list: [
        { name: 'walk', start: 0, end: 1, hitBox: { startWidth: 2, endWidth: 8, startHeight: 1, endHeight: 10 } },
        { name: 'jump', start: 2, end: 3 }] } });
    const hero = Entity.create({ sprite: sheet, currentAnimation: 'walk', position: { x: 100, y: 50 }, scale: 2 });
    check('hitBox : animation, échelle, monde', JSON.stringify(hero.hitBox) === '{"left":104,"right":116,"top":52,"bottom":70}', JSON.stringify(hero.hitBox));
    check('hitBox : GameElement', JSON.stringify(el.hitBox) === '{"left":30,"right":40,"top":0,"bottom":10}' && throws(() => { 'use strict'; hero.hitBox = {}; }));
    // currentAnimation: the same name does not restart
    hero.update();
    const frameBefore = hero.currentAnimation.currentFrame;
    hero.currentAnimation = 'walk';
    check('currentAnimation : même nom, pas de redémarrage', frameBefore === 1 && hero.currentAnimation.currentFrame === 1, String(frameBefore));
    hero.restartAnimation();
    check('restartAnimation : retour à la première image', hero.currentAnimation.currentFrame === 0 && hero.currentAnimation.elapsedFrames === 0);
    hero.update();
    // Changing the sprite: same animation name -> goes on from the same picture
    const copy = Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, frameRate: 1, list: [{ name: 'walk', start: 0, end: 1 }] } });
    hero.sprite = copy;
    check('sprite : animation conservée (même nom)', hero.currentAnimation.animationName === 'walk' && hero.currentAnimation.currentFrame === 1);
    hero.currentAnimation = 'walk';
    const other = Sprite.create({ dimensions: { width: 40, height: 10 }, animations: { column: 4, list: [{ name: 'run', start: 0, end: 3 }] } });
    hero.sprite = other;
    check('sprite : animation absente -> à redéfinir', hero.currentAnimation === undefined);
    hero.sprite = rectSprite(10, 10);
    check('sprite : non animé -> pas d’animation', hero.currentAnimation === undefined);

    // JSON
    const level = Scene.create({ name: 'disp' });
    level.add(Entity.create({ sprite: rectSprite(10, 10), name: 'ghost', visible: false, opacity: 0.4 }));
    level.add(GameElement.create({ sprite: rectSprite(10, 10), name: 'glass', opacity: 0.5 }));
    level.add(Entity.create({ sprite: rectSprite(10, 10), name: 'plain' }));
    let json;
    await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); });
    const [g, gl, plain] = json.scenes[0].objects;
    check('Project.toJSON : visible, opacity', g.visible === false && g.opacity === 0.4 && gl.opacity === 0.5 && !('visible' in gl) && !('visible' in plain) && !('opacity' in plain), JSON.stringify([g, gl, plain]));
    let loaded;
    await warnings(async () => { loaded = await Project.load(json); });
    const sc = loaded.scene('disp');
    check('Project.load : visible, opacity relus', sc.get('ghost').visible === false && sc.get('ghost').opacity === 0.4 && sc.get('glass').opacity === 0.5 && sc.get('plain').visible === true);
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Gadgets: default size
await test('gadget default size', async () => {
    const c = makeCanvas(300, 120, 'gadget default size');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 120 }, backgroundColor: '#fff' });
    const button = Button.create({ value: 'Go', position: { x: 10, y: 10 } });
    const area = TextArea.create({ value: 'Text', position: { x: 10, y: 60 } });
    check('Button.create : taille par défaut 120x40', button.dimensions.width === 120 && button.dimensions.height === 40, JSON.stringify(button.dimensions));
    check('TextArea.create : taille par défaut 200x60', area.dimensions.width === 200 && area.dimensions.height === 60, JSON.stringify(area.dimensions));
    // A gadget of size 0 without border is not drawn, without error
    const empty = Button.create({ dimensions: { width: 0, height: 0 }, border: null, hoverStyle: null, activeStyle: null });
    let error = null;
    try {
        await frame(cam, () => { button.draw(cam); area.draw(cam); empty.draw(cam); });
    } catch (e) { error = e; }
    check('gadget de taille 0 : pas d’erreur au dessin', !error, String(error));
    check('Button par défaut dessiné', !eq(px(c, 60, 30), WHITE), px(c, 60, 30).join());
    const json = button.toJSON();
    check('Button.toJSON : taille par défaut exportée', json.dimensions.width === 120 && json.dimensions.height === 40);
    [button, area, empty].forEach((g) => g.destroy());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Gadgets: background image
await test('gadget background image', async () => {
    // 30x30 image: a red frame of 10 pixels around a blue center
    const image = (frameColor, center) => {
        const t = document.createElement('canvas');
        t.width = 30; t.height = 30;
        const g = t.getContext('2d');
        g.fillStyle = frameColor; g.fillRect(0, 0, 30, 30);
        g.fillStyle = center; g.fillRect(10, 10, 10, 10);
        return t.toDataURL();
    };
    const FRAME = image('#f00', '#00f'), GREEN = image('#0f0', '#0f0');
    const c = makeCanvas(300, 160, 'image de fond : étirée, 9-slice, survol, TextArea');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 160 }, backgroundColor: '#fff' });
    const style = { border: null, borderRadius: [0], hoverStyle: null, activeStyle: null, backgroundImage: FRAME };
    const stretched = Button.create({ ...style, position: { x: 10, y: 10 }, dimensions: { width: 120, height: 60 } });
    const sliced = Button.create({ ...style, position: { x: 150, y: 10 }, dimensions: { width: 120, height: 60 }, backgroundSlice: 10,
        hoverStyle: { backgroundImage: GREEN } });
    const area = TextArea.create({ value: 'Hi', position: { x: 10, y: 90 }, dimensions: { width: 60, height: 60 }, backgroundImage: FRAME,
        backgroundSlice: { top: 10, right: 10, bottom: 10, left: 10 } });
    for (let i = 0; i < 100 && stretched.backgroundType !== 'image'; i++) await sleep(20);
    check('Button.backgroundType / backgroundInfo', stretched.backgroundType === 'image' && stretched.backgroundInfo.width === 30);
    const r = c.getBoundingClientRect();
    const move = (x, y) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + x, clientY: r.top + y }));
    move(295, 155);
    const draw = () => { stretched.draw(cam); sliced.draw(cam); area.draw(cam); };
    await frame(cam, draw);
    // Stretched x4 / x2: the frame is 40 pixels wide, 20 pixels high
    check('étirée : cadre agrandi', eq(px(c, 10 + 30, 10 + 30), RED) && eq(px(c, 10 + 60, 10 + 30), BLUE) && eq(px(c, 10 + 60, 10 + 15), RED),
        JSON.stringify([px(c, 40, 40), px(c, 70, 40), px(c, 70, 25)]));
    // 9-slice: the frame keeps its 10 pixels
    check('9-slice : coins et bords gardent leur taille', eq(px(c, 150 + 5, 10 + 30), RED) && eq(px(c, 150 + 30, 10 + 30), BLUE) &&
        eq(px(c, 150 + 60, 10 + 15), BLUE) && eq(px(c, 150 + 115, 10 + 55), RED), JSON.stringify([px(c, 155, 40), px(c, 180, 40), px(c, 210, 25)]));
    check('TextArea : image de fond 9-slice', eq(px(c, 10 + 5, 90 + 30), RED) && eq(px(c, 10 + 45, 90 + 45), BLUE) && eq(px(c, 10 + 45, 90 + 55), RED),
        JSON.stringify([px(c, 15, 120), px(c, 55, 135), px(c, 55, 145)]));
    move(210, 40);
    for (let i = 0; i < 10 && !eq(px(c, 210, 40), [0, 255, 0, 255]); i++) await frame(cam, draw);
    check('hoverStyle.backgroundImage', eq(px(c, 210, 40), [0, 255, 0, 255]), px(c, 210, 40).join());
    move(295, 155);
    await frame(cam, draw);
    check('fin du survol : image de base', eq(px(c, 210, 40), BLUE));
    sliced.backgroundImage = null;
    await frame(cam, draw);
    check('backgroundImage = null : couleur de fond', eq(px(c, 210, 40), [211, 211, 211, 255]), px(c, 210, 40).join());

    // Export / import
    const json = JSON.parse(JSON.stringify(area.toJSON()));
    check('TextArea.toJSON : backgroundImage / backgroundSlice', json.backgroundImage === FRAME && json.backgroundSlice === 10, JSON.stringify(json.backgroundSlice));
    const back = TextArea.create(json);
    check('TextArea.create(toJSON) : relu', back.backgroundImage === FRAME && back.backgroundSlice.left === 10);
    const btn = Button.create({ backgroundImage: 'fixtures/project/assets/red.png', backgroundSlice: [1, 2, 3, 4],
        hoverStyle: { backgroundImage: 'fixtures/project/assets/red.png', backgroundSlice: null } });
    const btnJSON = btn.toJSON();
    check('Button.toJSON : slice et styles', JSON.stringify(btnJSON.backgroundSlice) === '[1,2,3,4]' &&
        btnJSON.hoverStyle.backgroundImage === 'fixtures/project/assets/red.png' && btnJSON.hoverStyle.backgroundSlice === null, JSON.stringify(btnJSON.hoverStyle));
    const scene = Scene.create({ name: 'bg' });
    scene.add(btn);
    const pjson = JSON.parse(JSON.stringify(Project.create({ scenes: [scene], baseUrl: 'fixtures/project/level.json' })));
    const exported = pjson.scenes[0].objects[0];
    check('Project.toJSON : chemins relatifs (styles compris)', exported.backgroundImage === 'assets/red.png' && exported.hoverStyle.backgroundImage === 'assets/red.png',
        JSON.stringify(exported));
    const loaded = (await Project.load(pjson, { baseUrl: 'fixtures/project/level.json' })).scene('bg')._items[0].el;
    check('Project.load : chemins résolus (styles compris)', loaded.backgroundImage.endsWith('/tests/fixtures/project/assets/red.png') &&
        loaded.hoverStyle.backgroundImage.endsWith('/tests/fixtures/project/assets/red.png'), loaded.backgroundImage);
    let error = '';
    try { Button.create({ backgroundSlice: -1 }); } catch (e) { error = e.message; }
    check('backgroundSlice invalide refusé', error.includes('Invalid backgroundSlice'), error);
    [stretched, sliced, area, back, btn, loaded].forEach((g) => g.destroy());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- One-way platforms
await test('one-way platforms', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Tiles of 10 px: 1 solid, 2 one-way from the top. Floor on row 9 (y 90..100), one-way platforms on rows 7 (y 70..80)
    // and 5 (y 50..60), columns 2..8 (x 20..90)
    const tileset = Sprite.create({ name: 'oneway', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 1 }, oneWay: { 2: 'top' } } });
    check('tiles oneWay : lu par tuile', tileset.tileOneWay(2) === 'top' && tileset.tileOneWay(1) === null && tileset.tiles.oneWay[2] === 'top');
    check('tiles oneWay : valeurs invalides refusées', throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2, oneWay: { 0: 'up' } } })) &&
        throws(() => Sprite.create({ dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2, oneWay: { a: 'top' } } })));
    const c = makeCanvas(200, 100, 'one-way platforms');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const map = TileMap.create({ tileset, columns: 20, rows: 10 });
    map.fill(1, { row: 9, rows: 1 });
    map.fill(2, { column: 2, columns: 7, row: 7, rows: 1 });
    map.fill(2, { column: 2, columns: 7, row: 5, rows: 1 });
    const scene = Scene.create();
    scene.add(map);
    const run = async (entities, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); [entities].flat().forEach((e) => e.draw(cam)); }); };
    const box = rectSprite(8, 8, 'blue');
    const lands = [];
    const player = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 30, y: 82 }, gravity: { y: 1 }, maxFallSpeed: 4, onLand: (e, speed) => lands.push(speed) });
    await run(player, 2);
    check('oneWay : posé sur le sol plein', player.position.y === 82 && player.grounded);

    // Jump through both platforms from below (up to y 27), land on the upper one
    player.jump(11);
    await run(player, 11);
    check('oneWay : traversé en montant', player.position.y === 27, String(player.position.y));
    await run(player, 15);
    check('oneWay : atterrit dessus', player.position.y === 42 && player.grounded && player.blocked.bottom && lands.length === 1, `${player.position.y} ${lands}`);

    // Drop through the upper platform: stops on the next one, not on the floor
    check('dropThrough : sur une plateforme', player.dropThrough() === true);
    await run(player, 20);
    check('dropThrough : s\'arrête sur la plateforme suivante', player.position.y === 62 && player.grounded, String(player.position.y));
    player.dropThrough();
    await run(player, 20);
    check('dropThrough : puis le sol', player.position.y === 82 && player.grounded, String(player.position.y));
    check('dropThrough : rien sur un sol plein', player.dropThrough() === false);
    await run(player, 2);
    check('dropThrough : le sol plein tient', player.position.y === 82 && player.grounded);
    // The platforms block again once left
    player.jump(11);
    await run(player, 30);
    check('dropThrough : les plateformes bloquent de nouveau', player.position.y === 42 && player.grounded, String(player.position.y));

    // Across: walking through the platform band is not blocked
    const walker = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 0, y: 52 }, velocity: { x: 3, y: 0 } });
    await run(walker, 40);
    check('oneWay : traversé de côté', walker.position.x === 120 && !walker.blocked.right, String(walker.position.x));

    // A fast fall does not go through it
    const fast = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 50, y: 0 }, gravity: { y: 1 } });
    fast.fallSpeed = 80;
    await run(fast);
    check('oneWay : chute rapide arrêtée', fast.position.y === 42 && fast.grounded, String(fast.position.y));

    // A solid tile of another layer in the same cell blocks from every side
    map.addLayer({ name: 'solid' });
    map.setTile(8, 5, 1, 'solid');
    const bump = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 81, y: 82 }, gravity: { y: 1 } });
    await run(bump);
    bump.jump(11);
    await run(bump, 3);
    check('oneWay : une tuile pleine dans la cellule bloque', bump.position.y === 60 && bump.blocked.top, String(bump.position.y));

    // Elements: a "top" platform (x 120..160, y 60..70), a "left" wall (x 100..110, y 20..50), a "bottom" ceiling (x 165..195, y 30..40)
    const plank = GameElement.create({ sprite: rectSprite(40, 10), position: { x: 120, y: 60 }, oneWay: 'top' });
    const wall = GameElement.create({ sprite: rectSprite(10, 30), position: { x: 100, y: 20 }, oneWay: 'left' });
    const ceiling = GameElement.create({ sprite: rectSprite(30, 10), position: { x: 165, y: 30 }, oneWay: 'bottom' });
    [plank, wall, ceiling].forEach((el) => scene.add(el));
    const hopper = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 130, y: 82 }, gravity: { y: 1 } });
    await run(hopper);
    hopper.jump(11);
    await run(hopper, 30);
    check('GameElement oneWay top : traversé puis posé', hopper.position.y === 52 && hopper.grounded, String(hopper.position.y));
    const right = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 80, y: 30 }, velocity: { x: 3, y: 0 } });
    const left = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 115, y: 30 }, velocity: { x: -3, y: 0 } });
    await run([right, left], 10);
    check('GameElement oneWay left : bloque en venant de la gauche', right.position.x === 92 && right.blocked.right, String(right.position.x));
    check('GameElement oneWay left : traversé en venant de la droite', left.position.x === 85 && !left.blocked.left, String(left.position.x));
    const riser = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 170, y: 70 }, gravity: { y: -1 } });
    const faller = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 180, y: 0 }, gravity: { y: 1 } });
    await run([riser, faller], 20);
    check('GameElement oneWay bottom : gravité vers le haut, posé dessous', riser.position.y === 40 && riser.grounded, String(riser.position.y));
    check('GameElement oneWay bottom : traversé par le dessus', faller.position.y === 82 && faller.grounded, String(faller.position.y));
    // dropThrough on an element
    hopper.dropThrough();
    await run(hopper, 20);
    check('dropThrough : sur un GameElement', hopper.position.y === 82, String(hopper.position.y));

    // Entity platform (elevation + oneWay), x 120..160, y 35..45: the jump (top of the hitbox up to y 27) goes through it
    const lift = Entity.create({ sprite: rectSprite(40, 10), position: { x: 120, y: 35 }, elevation: 1, oneWay: 'top' });
    scene.add(lift);
    hopper.jump(11);
    await run(hopper, 40);
    check('Entity oneWay : traversée puis posé', hopper.position.y === 27 && hopper.grounded, String(hopper.position.y));
    hopper.dropThrough();
    await run(hopper, 20);
    check('dropThrough : sur une Entity', hopper.position.y === 52 && hopper.grounded, String(hopper.position.y));

    // Options, export, clone
    check('oneWay : valeur invalide refusée', throws(() => GameElement.create({ sprite: rectSprite(4, 4), oneWay: 'up' })) &&
        throws(() => { lift.oneWay = true; }));
    check('oneWay : toJSON et clone', plank.toJSON().oneWay === 'top' && lift.toJSON().oneWay === 'top' && plank.clone().oneWay === 'top' &&
        lift.clone().oneWay === 'top' && GameElement.create({ sprite: rectSprite(4, 4) }).oneWay === null);
    const pscene = Scene.create({ name: 'ow' });
    pscene.add(map); pscene.add(plank);
    const pjson = JSON.parse(JSON.stringify(Project.create({ scenes: [pscene] })));
    const sprite = pjson.sprites.find((s) => s.name === 'oneway');
    const element = pjson.scenes[0].objects.find((o) => o.type === 'GameElement');
    check('Project : oneWay des tuiles et de l\'élément exportés', sprite.tiles.oneWay[2] === 'top' && element.oneWay === 'top', JSON.stringify(sprite.tiles));
    const plainJSON = JSON.parse(JSON.stringify(Project.create({ sprites: [Sprite.create({ name: 'p', dimensions: { width: 4, height: 4 }, tiles: { width: 2, height: 2 } })] })));
    check('Project : oneWay vide non exporté', !('oneWay' in plainJSON.sprites[0].tiles), JSON.stringify(plainJSON.sprites[0].tiles));
    [player, walker, fast, bump, hopper, right, left, riser, faller].forEach((e) => e.destroy());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Anchoring
await test('anchoring', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const at = (e) => `${e.position.x},${e.position.y}`;
    const c = makeCanvas(300, 200, 'anchoring');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 200 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    // A player of 20 x 30, a hat of 10 x 6 on its head (drawn after it), a sword drawn before it
    const player = Entity.create({ name: 'player', sprite: rectSprite(20, 30, 'blue'), position: { x: 50, y: 50 } });
    const hat = Entity.create({ name: 'hat', sprite: rectSprite(10, 6, 'red'), velocity: { x: 5, y: 5 }, physic: true, gravity: { y: 1 } });
    const sword = Entity.create({ sprite: rectSprite(12, 4, 'white') });
    scene.add(player, 1); scene.add(hat, 2); scene.add(sword, 0);
    hat.attachTo(player, { offset: { x: 2, y: -6 } });
    sword.attachTo(player, { offset: { x: 20, y: 10 } });
    check('anchor : getter et children', hat.anchor.to === player && hat.anchor.offset.y === -6 && hat.anchor.flip && hat.anchor.rotate &&
        hat.anchor.destroyWithParent && player.children.length === 2);
    await run();
    check('anchor : placé sur le parent, vitesse et gravité ignorées', at(hat) === '52,44', at(hat));
    player.velocity = { x: 3, y: 0 };
    await run(2);
    check('anchor : suit le parent sans retard (dessiné après)', at(player) === '56,50' && at(hat) === '58,44', at(player) + ' ' + at(hat));
    check('anchor : sans retard même dessiné avant le parent', at(sword) === '76,60', at(sword));
    player.velocity = { x: 0, y: 0 };
    // Flip: the offset is mirrored, the child takes the flip
    player.flippedX = true;
    await run();
    check('anchor : flip miroite le décalage', at(hat) === '64,44' && hat.flippedX && at(sword) === '44,60' && sword.flippedX, at(hat) + ' ' + at(sword));
    const badge = Entity.create({ sprite: rectSprite(4, 4) });
    scene.add(badge, 2);
    badge.attachTo(player, { offset: { x: 2, y: 2 }, flip: false });
    await run();
    check('anchor : flip false garde le décalage', at(badge) === '58,52' && !badge.flippedX, at(badge));
    player.flippedX = false;
    // Rotation: the hat turns with the player around the player origin (center 10, 15)
    player.rotate(90, { relative: false });
    await run();
    const p = player.position;
    check('anchor : rotate tourne le décalage et prend l\'angle', hat.angle === 90 && Math.abs(hat.position.x - (p.x + 23)) < 1e-9 && Math.abs(hat.position.y - (p.y + 9)) < 1e-9,
        `${hat.position.x - p.x},${hat.position.y - p.y} ${hat.angle}`);
    const flat = Entity.create({ sprite: rectSprite(4, 4) });
    scene.add(flat, 2);
    flat.attachTo(player, { offset: { x: 0, y: 0 }, rotate: false });
    await run();
    check('anchor : rotate false', flat.angle === 0 && at(flat) === at(player), at(flat));
    player.rotate(0, { relative: false });

    // Emitter: emits from the offset, mirrored with the flip (no flip / rotation of its own)
    const emitter = ParticleEmitter.create({ name: 'flame', emissionDuration: 0 });
    scene.add(emitter, 3);
    emitter.attachTo(player, { offset: { x: 20, y: 15 } });
    await run();
    check('emitter : placé sur le parent', emitter.x === p.x + 20 && emitter.y === p.y + 15, `${emitter.x},${emitter.y}`);
    player.flippedX = true;
    await run();
    check('emitter : décalage miroité avec le parent', emitter.x === p.x && emitter.y === p.y + 15, `${emitter.x},${emitter.y}`);
    player.flippedX = false;

    // Errors
    check('anchor : refusé sur soi, en boucle, vers autre chose qu\'une entité, clé inconnue', throws(() => player.attachTo(player)) &&
        throws(() => player.attachTo(hat)) && throws(() => hat.attachTo(emitter)) && throws(() => hat.attachTo(player, { offst: { x: 1, y: 1 } })) &&
        throws(() => hat.attachTo(player, { flip: 'yes' })) && hat.anchor.to === player);

    // JSON: the parent by its name
    const json = JSON.parse(JSON.stringify(Project.create({ scenes: [Scene.create({ name: 's' })] })));
    const pscene = Scene.create({ name: 'anchors' });
    pscene.add(player, 1); pscene.add(hat, 2); pscene.add(emitter, 3); pscene.add(badge, 2);
    const pjson = JSON.parse(JSON.stringify(Project.create({ scenes: [pscene] })));
    const objs = pjson.scenes[0].objects;
    const hatJSON = objs.find((o) => o.name === 'hat'), flameJSON = objs.find((o) => o.name === 'flame'), badgeJSON = objs.find((o) => o.sprite && !o.name && o.anchor);
    check('anchor : exporté par nom, défauts omis', JSON.stringify(hatJSON.anchor) === '{"to":"player","offset":{"x":2,"y":-6}}' &&
        JSON.stringify(flameJSON.anchor) === '{"to":"player","offset":{"x":20,"y":15}}' && badgeJSON?.anchor.flip === false, JSON.stringify([hatJSON.anchor, flameJSON.anchor, badgeJSON?.anchor]));
    // The sprites are canvases: give them back by name
    const loaded = await Project.load(pjson);
    const lscene = loaded.scene('anchors');
    const lplayer = lscene.get('player'), lhat = lscene.get('hat'), lflame = lscene.get('flame');
    check('anchor : rechargé sur la nouvelle entité', lhat.anchor?.to === lplayer && lflame.anchor?.to === lplayer && lhat.anchor.offset.x === 2);
    let error = '';
    try { await Project.load({ ...pjson, scenes: [{ ...pjson.scenes[0], objects: [{ ...hatJSON, anchor: { to: 'nobody' } }] }] }); } catch (e) { error = e.message; }
    check('anchor : parent introuvable signalé', error.includes('"nobody" not found'), error);
    const anonymous = Entity.create({ sprite: rectSprite(4, 4) });
    const follower = Entity.create({ sprite: rectSprite(4, 4), anchor: { to: anonymous } });
    let warned = '';
    const warn = console.warn; console.warn = (m) => { warned += m; };
    const fjson = follower.toJSON();
    console.warn = warn;
    check('anchor : parent sans nom, non exporté avec un avertissement', !('anchor' in fjson) && warned.includes('without name'), warned);
    // Clone: a child keeps its parent, the copy of a parent has no children
    const hatCopy = hat.clone();
    check('clone : l\'enfant reste attaché, le parent copié n\'a pas d\'enfants', hatCopy.anchor?.to === player && player.clone().children.length === 0);
    hatCopy.detach();

    // Detach: stays, then moves by itself
    badge.detach();
    const where = at(badge);
    badge.velocity = { x: 1, y: 0 };
    await run();
    check('detach : libre, reste puis bouge seul', badge.anchor === null && badge.position.x === Number(where.split(',')[0]) + 1, where + ' ' + at(badge));
    // Destroying the parent destroys its children (destroyWithParent), or sets them free
    flat.anchor = { ...flat.anchor, to: player, destroyWithParent: false };
    player.destroy();
    const items = scene._items.map(({ el }) => el);
    check('destroy : enfants détruits avec le parent', !items.includes(hat) && !items.includes(sword) && !items.includes(emitter));
    check('destroy : destroyWithParent false libère l\'enfant', items.includes(flat) && flat.anchor === null);
    [badge, flat].forEach((e) => e.destroy());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Moving platforms
await test('moving platforms', async () => {
    // Tiles of 10 px: floor on row 19 (y 190..200), wall on column 25 (x 250..260)
    const tileset = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    const c = makeCanvas(300, 200, 'moving platforms');
    const cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 200 }, backgroundColor: '#000' });
    const map = TileMap.create({ tileset, columns: 30, rows: 20 });
    map.fill(1, { row: 19, rows: 1 });
    map.fill(1, { column: 25, columns: 1 });
    const scene = Scene.create();
    scene.add(map);
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam)); };
    const box = rectSprite(8, 8, 'blue');
    // Platform 40 x 10 at y 100; riders drawn before (zOrder 0) and after (zOrder 2) it
    const platform = Entity.create({ sprite: rectSprite(40, 10), position: { x: 40, y: 100 }, elevation: 1 });
    const before = Entity.create({ sprite: box, physic: true, blockedAt: 1, gravity: { y: 1 }, position: { x: 42, y: 92 } });
    const after = Entity.create({ sprite: box, physic: true, blockedAt: 1, gravity: { y: 1 }, position: { x: 60, y: 92 } });
    scene.add(before, 0); scene.add(platform, 1); scene.add(after, 2);
    await run(2);
    check('transport : posés, standingOn', before.standingOn === platform && after.standingOn === platform && before.grounded && after.grounded);
    // Sideways
    platform.velocity = { x: 2, y: 0 };
    await run(5);
    check('transport : emporté de côté (avant et après la plateforme)', before.position.x === 52 && after.position.x === 70 && before.position.y === 92 && after.position.y === 92,
        `${at(before)} ${at(after)}`);
    // Up and down: stays on it, grounded
    platform.velocity = { x: 0, y: -2 };
    await run(5);
    check('transport : monte avec la plateforme', platform.position.y === 90 && before.position.y === 82 && after.position.y === 82 && before.grounded && after.grounded,
        `${platform.position.y} ${at(before)} ${at(after)}`);
    platform.velocity = { x: 0, y: 3 };
    await run(5);
    check('transport : descend sans tomber à côté', platform.position.y === 105 && before.position.y === 97 && after.position.y === 97 && before.grounded && after.grounded,
        `${platform.position.y} ${at(before)} ${at(after)}`);
    // Moved by the game code (not velocity)
    platform.velocity = { x: 0, y: 0 };
    platform.position = { x: platform.position.x + 4, y: platform.position.y };
    await run();
    check('transport : déplacement fait par le code du jeu', before.position.x === 56 && after.position.x === 74, `${at(before)} ${at(after)}`);
    // carries false: the platform slides under the riders
    platform.carries = false;
    platform.velocity = { x: 1, y: 0 };
    await run(3);
    check('carries false : pas emporté', before.position.x === 56 && after.position.x === 74, `${at(before)} ${at(after)}`);
    platform.carries = true;
    // A jump leaves the platform
    after.jump(4);
    await run();
    const x = after.position.x;
    await run(2);
    check('transport : un saut libère', after.standingOn === null && after.position.x === x, `${x} ${at(after)}`);
    await run(10);
    // Against a wall: the rider stops, the platform goes on
    platform.velocity = { x: 4, y: 0 };
    await run(40);
    check('transport : arrêté par un mur', before.position.x <= 242 && after.position.x <= 242 && before.blocked.right !== undefined, `${at(before)} ${at(after)} ${platform.position.x}`);
    // One-way moving platform
    const lift = Entity.create({ sprite: rectSprite(40, 10), position: { x: 100, y: 150 }, elevation: 1, oneWay: 'top', velocity: { x: 0, y: -1 } });
    const rider = Entity.create({ sprite: box, physic: true, blockedAt: 1, gravity: { y: 1 }, position: { x: 110, y: 142 } });
    scene.add(lift, 1); scene.add(rider, 2);
    await run(10);
    check('transport : plateforme à sens unique mobile', rider.standingOn === lift && rider.position.y === lift.position.y - 8, `${at(rider)} ${lift.position.y}`);
    check('carries : export et clone', platform.toJSON().carries === true && Entity.create({ sprite: box, carries: false }).clone().carries === false &&
        (() => { try { platform.carries = 1; return false; } catch { return true; } })());
    [platform, before, after, lift, rider].forEach((e) => e.destroy());
    cam.deleteCamera(cam);
    function at(e) { return `${e.position.x},${e.position.y}`; }
});

// ---------------------------------------------------------------- Frame counters (JSGEE Stats overlay)
await test('frame stats', async () => {
    const stats = Camera._stats;
    const c = makeCanvas(200, 120, 'frame stats');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 120 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
    const floor = GameElement.create({ sprite: rectSprite(200, 10) }); floor.position = { x: 0, y: 100 }; floor.elevation = 1;
    const far = GameElement.create({ sprite: rectSprite(10, 10) }); far.position = { x: 500, y: 10 };
    const coin = GameElement.create({ sprite: rectSprite(8, 8, 'yellow') }); coin.position = { x: 50, y: 92 }; coin.group = 'coins';
    let contacts = 0;
    const hero = Entity.create({ sprite: rectSprite(8, 8, 'blue'), position: { x: 50, y: 92 }, physic: true, blockedAt: 1, gravity: { y: 1 },
        collidesWith: ['coins'], onCollision: () => { contacts++; busy(3); } });
    const label = Button.create({ value: 'ok', dimensions: { width: 40, height: 20 }, position: { x: 10, y: 10 } });
    scene.add(floor); scene.add(far); scene.add(coin); scene.add(hero); scene.add(label);
    cam.onUpdate = () => busy(2);
    // Off: nothing counted
    stats.enabled = false;
    stats.reset();
    await frame(cam, () => scene.draw(cam));
    check('stats : rien compté si désactivé', stats.objects.entities === 0 && stats.tests === 0 && stats.times.scripts === 0);
    stats.enabled = true;
    try {
        await frame(cam, () => scene.draw(cam)); // The hero lands
        stats.reset();
        await frame(cam, () => scene.draw(cam));
        const s = stats.snapshot();
        check('stats : objets par type', s.objects.entities === 1 && s.objects.elements === 3 && s.objects.gadgets === 1, JSON.stringify(s.objects));
        check('stats : dessinés (hors vue exclus)', s.drawn.entities === 1 && s.drawn.elements === 2 && s.drawn.gadgets === 1, JSON.stringify(s.drawn));
        check('stats : obstacles (élévation 1 par défaut des éléments)', s.obstacles === 3, s.obstacles);
        check('stats : tests, contacts, blocages', s.tests >= 1 && s.contacts === 1 && s.blocking === 1 && contacts >= 1, JSON.stringify(s));
        // onCollision (3 ms) runs inside the physics of the hero: counted as scripts, with the camera onUpdate (2 ms)
        check('stats : temps des scripts exclusif', s.times.scripts >= 4.5 && s.times.physics < 3, JSON.stringify(s.times));
        check('stats : Sound._playing', Sound._playing === 0);
    } finally {
        stats.enabled = false;
        stats.reset();
        [hero].forEach((e) => e.destroy());
        cam.deleteCamera(cam);
    }
});

// ---------------------------------------------------------------- Hitboxes debug drawing (JSGEE editor)
await test('hitboxes debug', async () => {
    const c = makeCanvas(200, 120, 'hitboxes debug');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 120 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const dark = (w, h) => rectSprite(w, h, '#000');
    const floor = GameElement.create({ sprite: dark(200, 10) }); floor.position = { x: 0, y: 100 };
    const decor = GameElement.create({ sprite: dark(20, 20) }); decor.position = { x: 150, y: 10 }; decor.elevation = 0;
    const platform = GameElement.create({ sprite: dark(40, 10) }); platform.position = { x: 100, y: 50 }; platform.oneWay = 'top';
    const coin = GameElement.create({ sprite: dark(8, 8) }); coin.position = { x: 50, y: 92 }; coin.elevation = 0; coin.group = 'coins';
    const hero = Entity.create({ sprite: dark(8, 8), position: { x: 50, y: 92 }, physic: true, blockedAt: 1, gravity: { y: 1 },
        collidesWith: ['coins'], onCollision: () => {} });
    const tileset = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    const map = TileMap.create({ tileset, columns: 20, rows: 12 });
    map.fill(1, { column: 2, columns: 1, row: 2, rows: 1 }); // Cell (20, 20) - (30, 30)
    scene.add(map); scene.add(floor); scene.add(decor); scene.add(platform); scene.add(coin); scene.add(hero);
    const draw = () => frame(cam, () => scene.draw(cam));
    await draw(); await draw();
    check('hitboxes : rien sans le mode debug', eq(px(c, 30, 100), BLACK) && eq(px(c, 150, 10), BLACK));
    Camera._debug.hitboxes = true;
    try {
        await draw();
        const near = (x, y, color) => eq(px(c, x, y), color);
        check('hitboxes : obstacle rouge', near(30, 100, [255, 92, 92, 255]), px(c, 30, 100));
        check('hitboxes : décor gris pointillé', near(152, 10, [154, 154, 154, 255]) && near(156, 10, BLACK), `${px(c, 152, 10)} ${px(c, 156, 10)}`);
        check('hitboxes : sens unique, côté bloquant épais', near(120, 49, [255, 92, 92, 255]) && near(120, 50, [255, 92, 92, 255]) && near(120, 60, BLACK), `${px(c, 120, 49)} ${px(c, 120, 50)}`);
        check('hitboxes : cellule bloquante de la TileMap', near(25, 20, [255, 92, 92, 255]) && near(25, 25, BLACK), `${px(c, 25, 20)} ${px(c, 25, 25)}`);
        check('hitboxes : entité bloquée (côté jaune) et en contact (remplie)', hero._contact && near(54, 99, [255, 216, 77, 255]) &&
            near(53, 95, [23, 49, 77, 255]), `${px(c, 54, 99)} ${px(c, 53, 95)}`);
    } finally {
        Camera._debug.hitboxes = false;
        hero.destroy();
        cam.deleteCamera(cam);
    }
});

// ---------------------------------------------------------------- Shadows of the lights
await test('light shadows', async () => {
    const c = makeCanvas(200, 200, 'lumières : ombres');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 200 }, backgroundColor: '#fff', light: { color: 'rgb(0, 0, 0)' } });
    const scene = Scene.create({ camera: cam });
    const white = (w, h) => rectSprite(w, h, '#fff');
    const wall = GameElement.create({ sprite: white(10, 80) }); wall.position = { x: 130, y: 60 };
    const post = GameElement.create({ sprite: white(3, 40) }); post.position = { x: 60, y: 80 }; post.oneWay = 'right';
    const tileset = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 } } });
    const map = TileMap.create({ tileset, columns: 20, rows: 20 });
    map.fill(1, { column: 10, columns: 1, row: 2, rows: 1 }); // Cell (100, 20) - (110, 30)
    const holder = Entity.create({ sprite: white(10, 10), position: { x: 95, y: 95 }, elevation: 1 });
    const lamp = Light.create({ position: { x: 100, y: 100 }, radius: 90, shadows: true });
    lamp.attachTo(holder, { offset: { x: 5, y: 5 } });
    scene.add(map); scene.add(wall); scene.add(post); scene.add(holder); scene.add(lamp);
    const draw = () => frame(cam, () => scene.draw());
    const lit = (x, y) => eq(px(c, x, y), WHITE), dark = (x, y) => eq(px(c, x, y), BLACK);
    Camera._stats.enabled = true;
    Camera._stats.reset();
    await draw();
    const rays = Camera._stats.rays;
    Camera._stats.enabled = false;
    check('ombres : devant le mur éclairé, derrière dans le noir', lit(120, 100) && dark(160, 100) && lit(100, 150), `${px(c, 120, 100)} ${px(c, 160, 100)}`);
    check('ombres : la lumière entre de 4 px dans le mur, pas plus', lit(132, 100) && dark(137, 100), `${px(c, 132, 100)} ${px(c, 137, 100)}`);
    check('ombres : poteau fin à sens unique, éclairé sans dépasser', lit(61, 100) && dark(57, 100), `${px(c, 61, 100)} ${px(c, 57, 100)}`);
    check('ombres : cellule bloquante de la TileMap', lit(105, 28) && dark(105, 22) && dark(105, 15) && lit(95, 15), `${px(c, 105, 28)} ${px(c, 105, 22)} ${px(c, 105, 15)}`);
    check('ombres : l\'entité porteuse ne fait pas d\'ombre', lit(100, 100) && lit(115, 100));
    check('ombres : rayons comptés', rays > 0, rays);
    // blockedAt above the elevation of the obstacles: no shadow
    lamp.blockedAt = 2;
    await draw();
    check('ombres : blockedAt 2, le mur d\'élévation 1 laisse passer', lit(160, 100) && lit(105, 15));
    lamp.blockedAt = 1; lamp.penetration = 0;
    await draw();
    check('ombres : pénétration 0', dark(131, 100) && dark(61, 100), `${px(c, 131, 100)}`);
    // The shadow follows a moving obstacle
    wall.position = { x: 110, y: 60 };
    lamp.penetration = 4;
    await draw();
    check('ombres : obstacle déplacé', dark(125, 100) && lit(112, 100));
    lamp.shadows = false;
    await draw();
    check('ombres : désactivées', lit(160, 100) && lit(125, 100));
    const json = Light.create({ shadows: true, blockedAt: 2, penetration: 6 }).toJSON();
    check('ombres : export, copie, valeurs refusées', json.shadows === true && json.blockedAt === 2 && json.penetration === 6 &&
        Light.create({ shadows: true }).clone().shadows === true && Light.create({}).toJSON().shadows === false &&
        [() => Light.create({ shadows: 1 }), () => Light.create({ blockedAt: 0 }), () => Light.create({ penetration: -1 })].every((f) => { try { f(); return false; } catch { return true; } }));
    holder.destroy();
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Frame rate on every screen
await test('frame rate', async () => {
    const c = makeCanvas(20, 20, 'frame rate');
    const realNow = performance.now;
    let now = 0;
    performance.now = () => now;
    try {
        // Frames run in one second of screen refreshes at `hz` (with some jitter), for a camera targeting `target`
        const run = (hz, target = 60, jitter = 0.5, seconds = 1) => {
            const cam = Camera.create({ canvas: c, dimensions: { width: 20, height: 20 }, targetFPS: target });
            let frames = 0;
            cam.onUpdate = () => frames++;
            now = 1000;
            let tick = 0;
            const refreshes = Math.round(hz * seconds);
            for (let i = 0; i < refreshes; i++) {
                now = 1000 + i * 1000 / hz + (tick++ % 2 ? jitter : -jitter);
                cam.clear();
                cam.flipBuffer();
            }
            cam.deleteCamera(cam);
            return frames / seconds;
        };
        for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
            const fps = run(hz, 60, 0.5, 4);
            check(`écran ${hz} Hz : 60 frames par seconde`, Math.abs(fps - 60) <= 1, fps);
        }
        check('écran 50 Hz : une frame par rafraîchissement', Math.abs(run(50, 60, 0.5, 4) - 50) <= 1);
        check('écran 144 Hz, targetFPS 30', Math.abs(run(144, 30, 0.5, 4) - 30) <= 1);
        // A long pause (hidden tab): the lost frames are not run afterwards
        const cam = Camera.create({ canvas: c, dimensions: { width: 20, height: 20 } });
        let frames = 0;
        cam.onUpdate = () => frames++;
        const step = () => { cam.clear(); cam.flipBuffer(); };
        now = 0; step();
        now = 5000; step();
        frames = 0;
        for (let i = 1; i <= 60; i++) { now = 5000 + i * 1000 / 60; step(); }
        check('après une pause : pas de rattrapage', frames === 60, frames);
        cam.deleteCamera(cam);
    } finally {
        performance.now = realNow;
    }
});

// ---------------------------------------------------------------- Pathfinding: TileMap.findPath / Entity.followPath
await test('pathfinding', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Tiles of 10 px: 0 floor, 1 crate (elevation 1), 2 wall (elevation 3)
    const tileset = Sprite.create({ name: 'pblocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 3 } } });
    const map = TileMap.create({ tileset, columns: 10, rows: 10, layers: [{ name: 'ground' }, { name: 'walls' }] });
    map.fill(0, { layer: 'ground' });
    const cellOf = (p) => map.cellAt(p.x, p.y);
    const blocked = (p) => { const cell = cellOf(p); return map.elevationAt(cell.column, cell.row, 0) >= 1; };
    const a = { x: 5, y: 5 }, b = { x: 95, y: 5 };

    const straight = map.findPath(a, b, { smooth: false });
    check('findPath : ligne droite de centre en centre', straight.length === 9 && straight[0].x === 15 && straight[0].y === 5 && straight[8].x === 95, JSON.stringify(straight));
    check('findPath : lissé sans obstacle, un seul point', JSON.stringify(map.findPath(a, b)) === JSON.stringify([b]));
    check('findPath : même cellule', JSON.stringify(map.findPath(a, { x: 7, y: 8 })) === JSON.stringify([{ x: 7, y: 8 }]));

    // Wall on column 5, rows 0..8: the way goes through the gap of row 9
    map.fill(2, { layer: 'walls', column: 5, columns: 1, row: 0, rows: 9 });
    const around = map.findPath(a, b, { smooth: false });
    check('findPath : contourne le mur par le trou', around && around.every((p) => !blocked(p)) && around.some((p) => cellOf(p).column === 5 && cellOf(p).row === 9), JSON.stringify(around));
    const steps = [a, ...around];
    check('findPath : pas plus d\'une cellule par pas', steps.every((p, i) => i === 0 || (Math.abs(p.x - steps[i - 1].x) <= 10 && Math.abs(p.y - steps[i - 1].y) <= 10)));
    const orthogonal = map.findPath(a, b, { smooth: false, diagonal: false });
    const orthSteps = [a, ...orthogonal.slice(0, -1)];
    check('findPath : diagonal false', orthogonal && orthSteps.every((p, i) => i === 0 || p.x === orthSteps[i - 1].x || p.y === orthSteps[i - 1].y) && orthogonal.length > around.length, `${orthogonal?.length} ${around.length}`);
    const smooth = map.findPath(a, b, { size: { width: 8, height: 8 } });
    check('findPath : lissé, moins de points, hors des murs', smooth.length < around.length && smooth.length >= 2 && smooth.every((p) => !blocked(p)) &&
        smooth.at(-1).x === 95 && smooth.at(-1).y === 5, JSON.stringify(smooth));

    // Blocked everywhere: no way; goal in a wall or outside the map
    map.setTile(5, 9, 2, 'walls');
    check('findPath : aucun chemin -> null', map.findPath(a, b) === null);
    check('findPath : but dans un mur / hors carte -> null', map.findPath(a, { x: 55, y: 5 }) === null && map.findPath(a, { x: 150, y: 5 }) === null && map.findPath({ x: -5, y: 5 }, b) === null);
    check('findPath : blockedAt null traverse tout', map.findPath(a, b, { blockedAt: null }).length === 1);
    // Crate (elevation 1) in the gap: blocks blockedAt 1, not blockedAt 2
    map.setTile(5, 9, 1, 'walls');
    check('findPath : hauteurs (caisse)', map.findPath(a, b) === null && map.findPath(a, b, { blockedAt: 2 }) !== null);
    // Plane: a layer of plane 1 only blocks plane 1
    map.layer('walls').plane = 1;
    check('findPath : plane', map.findPath(a, b, { plane: 0 }) !== null && map.findPath(a, b, { plane: 1 }) === null);
    map.layer('walls').plane = null;
    // Entity as from: its blockedAt, its plane, the center of its hitbox
    const box = rectSprite(8, 8, 'blue');
    const arrow = Entity.create({ sprite: box, physic: true, blockedAt: 2, position: { x: 1, y: 1 } });
    const hero = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 1, y: 1 } });
    check('findPath : entité de départ (blockedAt)', map.findPath(arrow, b) !== null && map.findPath(hero, b) === null);
    check('findPath : entité comme but', JSON.stringify(map.findPath(a, hero)) === JSON.stringify([{ x: 5, y: 5 }]));
    map.setTile(5, 9, -1, 'walls');

    // Cache of the blocking cells: every change of the layers is seen by the next search
    check('findPath : maxNodes', map.findPath(a, b, { maxNodes: 5 }) === null && map.findPath(a, b, { maxNodes: 1000 }) !== null &&
        throws(() => map.findPath(a, b, { maxNodes: 0 })) && throws(() => map.findPath(a, b, { maxNodes: 1.5 })));
    map.fill(2, { layer: 'walls', column: 5, columns: 1, row: 9, rows: 1 });
    check('cache : fill vu', map.findPath(a, b) === null);
    map.layer('walls').blocking = false;
    check('cache : blocking vu', map.findPath(a, b)?.length === 1);
    map.layer('walls').blocking = true;
    check('cache : blocking rétabli', map.findPath(a, b) === null);
    tileset.tiles = { width: 10, height: 10, elevations: { 1: 1 } }; // The wall tile (2) no longer blocks
    check('cache : élévations du tileset vues', map.findPath(a, b)?.length === 1);
    tileset.tiles = { width: 10, height: 10, elevations: { 1: 1, 2: 3 } };
    const walls = map.layer('walls').tiles;
    map.layer('walls').tiles = walls.map(() => -1);
    check('cache : layer.tiles vu', map.findPath(a, b)?.length === 1);
    map.layer('walls').tiles = walls;
    map.removeLayer('walls');
    check('cache : removeLayer vu', map.findPath(a, b)?.length === 1);
    map.addLayer({ name: 'walls', tiles: walls });
    check('cache : addLayer vu', map.findPath(a, b) === null);
    map.setTile(5, 9, -1, 'walls');
    check('cache : setTile vu (zones recalculées)', map.findPath(a, b, { smooth: false })?.some((p) => cellOf(p).column === 5));
    map.resize(12, 10);
    check('cache : resize vu', map.findPath(a, { x: 115, y: 5 })?.at(-1).x === 115);
    map.resize(10, 10);

    // Corner: the cells beside a diagonal move both blocked
    const corner = TileMap.create({ tileset, columns: 3, rows: 3 });
    corner.setTile(1, 0, 2); corner.setTile(0, 1, 2);
    check('findPath : diagonale entre deux murs refusée', corner.findPath({ x: 5, y: 5 }, { x: 15, y: 15 }) === null);
    // One-way tiles (blocking from the top): crossed upward, not downward
    const oneWaySet = Sprite.create({ name: 'pone', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 }, oneWay: { 1: 'top' } } });
    const floors = TileMap.create({ tileset: oneWaySet, columns: 3, rows: 3 });
    floors.fill(1, { row: 1, rows: 1 });
    check('findPath : oneWay traversé dans un seul sens', floors.findPath({ x: 15, y: 25 }, { x: 15, y: 5 }) !== null && floors.findPath({ x: 15, y: 5 }, { x: 15, y: 25 }) === null);
    check('findPath : options validées', throws(() => map.findPath(a, b, { foo: 1 })) && throws(() => map.findPath(a, b, { diagonal: 1 })) &&
        throws(() => map.findPath({ x: 'a' }, b)) && throws(() => map.findPath(a, b, { plane: 0.5 })));

    // followPath: walks around the wall, never inside it, then onArrive
    const c = makeCanvas(100, 100, 'pathfinding');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    scene.add(map);
    const run = async (entity, frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); entity.draw(cam); }); };
    const walker = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 1, y: 1 } });
    let arrived = 0, inWall = false;
    walker.followPath(map.findPath(walker, b), { speed: 3, onArrive: () => arrived++ });
    check('followPath : path lisible', walker.followedPath.length >= 2);
    for (let i = 0; i < 100 && walker.followedPath; i++) {
        await run(walker);
        const hb = walker.hitBox;
        if (map._obstaclesIn(hb.left + 0.01, hb.top + 0.01, hb.right - 0.01, hb.bottom - 0.01, 1, 0).length) inWall = true;
    }
    const center = { x: (walker.hitBox.left + walker.hitBox.right) / 2, y: (walker.hitBox.top + walker.hitBox.bottom) / 2 };
    check('pathDirection : null à l\'arrivée', walker.pathDirection === null);
    check('followPath : arrivé, onArrive une fois', walker.followedPath === null && arrived === 1 && Math.abs(center.x - 95) < 1e-6 && Math.abs(center.y - 5) < 1e-6, JSON.stringify(center));
    check('followPath : jamais dans le mur', !inWall);
    await run(walker, 2);
    check('followPath : reste sur place après', Math.abs(walker.position.x - 91) < 1e-6 && arrived === 1, String(walker.position.x));
    // Speed: 3 px per frame, through several points in one frame
    walker.followPath([{ x: 95, y: 7 }, { x: 95, y: 9 }], { speed: 3 });
    await run(walker);
    check('followPath : plusieurs points dans une frame', walker.followedPath.length === 1 && Math.abs(walker.position.y - 4) < 1e-6, JSON.stringify(walker.position));
    check('pathDirection : vers le point visé', walker.pathDirection.x === 0 && walker.pathDirection.y === 1, JSON.stringify(walker.pathDirection));
    walker.stopPath();
    check('pathDirection : null après stopPath', walker.pathDirection === null);
    await run(walker);
    check('followPath : stopPath', walker.followedPath === null && Math.abs(walker.position.y - 4) < 1e-6);
    // Velocity replaced while following, back afterwards
    walker.velocity = { x: -1, y: 0 };
    walker.followPath([{ x: 95, y: 15 }]);
    check('pathDirection : null avant la première mise à jour', walker.pathDirection === null);
    await run(walker);
    check('followPath : remplace la vélocité', Math.abs(walker.position.x - 91) < 1e-6 && Math.abs(walker.position.y - 5) < 1e-6, JSON.stringify(walker.position));
    walker.followPath(null);
    await run(walker);
    check('followPath : null arrête, la vélocité reprend', walker.followedPath === null && Math.abs(walker.position.x - 90) < 1e-6);
    check('followPath : validé', throws(() => walker.followPath([{ x: 1 }])) && throws(() => walker.followPath([], { speed: 0 })) &&
        throws(() => walker.followPath([], { onArrive: 1 })) && throws(() => walker.followPath([], { foo: 1 })) && throws(() => walker.followPath('a')));
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Flow field: TileMap.flowField / Entity.followField
await test('flow field', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    // Tiles of 10 px: 0 floor, 2 wall (elevation 3); wall on column 5, rows 0..8: the way goes through the gap of row 9
    const tileset = Sprite.create({ name: 'fblocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 3 } } });
    const map = TileMap.create({ tileset, columns: 10, rows: 10, layers: [{ name: 'ground' }, { name: 'walls' }] });
    map.fill(0, { layer: 'ground' });
    map.fill(2, { layer: 'walls', column: 5, columns: 1, row: 0, rows: 9 });
    const inWall = (x, y) => { const cell = map.cellAt(x, y); return map.elevationAt(cell.column, cell.row, 0) >= 1; };
    const goal = { x: 95, y: 5 };
    const field = map.flowField(goal);
    // Distances: those of findPath without smoothing (cell center to cell center)
    const wayLength = (from) => {
        const points = [from, ...map.findPath(from, goal, { smooth: false })];
        return points.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0, 0);
    };
    let same = true;
    for (const from of [{ x: 5, y: 5 }, { x: 45, y: 85 }, { x: 25, y: 45 }, { x: 75, y: 95 }])
        if (Math.abs(field.distanceAt(from.x, from.y) - wayLength(from)) > 1e-3) same = false;
    check('flowField : distances = findPath', same, `${field.distanceAt(5, 5)} ${wayLength({ x: 5, y: 5 })}`);
    check('flowField : 0 dans la cellule de la cible', field.distanceAt(91, 9) === 0);
    // Walking the directions from every free cell reaches the target, never inside the wall
    let reachedAll = true, wallHit = false;
    for (let column = 0; column < 10; column++) for (let row = 0; row < 10; row++) {
        if (column === 5 && row < 9) continue;
        let p = { x: column * 10 + 5, y: row * 10 + 5 };
        for (let i = 0; i < 400; i++) {
            const d = field.directionAt(p.x, p.y);
            if (!d) break;
            p = { x: p.x + d.x, y: p.y + d.y };
            if (inWall(p.x, p.y)) wallHit = true;
        }
        if (Math.hypot(p.x - goal.x, p.y - goal.y) > 1) reachedAll = false;
    }
    check('flowField : les directions mènent à la cible', reachedAll);
    check('flowField : jamais dans le mur', !wallHit);
    const open = field.directionAt(65, 5);
    check('directionAt : ligne droite quand rien ne gêne', Math.abs(open.x - 1) < 1e-9 && Math.abs(open.y) < 1e-9, JSON.stringify(open));
    check('directionAt : null sur la cible, hors carte', field.directionAt(95, 5) === null && field.directionAt(-5, 5) === null && field.distanceAt(150, 5) === Infinity);
    // A blocking cell (an entity inside a wall) gets a way out
    check('flowField : sortie d\'une cellule bloquante', field.distanceAt(55, 45) < Infinity && field.directionAt(55, 45) !== null);
    // Diagonal false: distances along the rows and columns
    const straight = map.flowField(goal, { diagonal: false });
    check('flowField : diagonal false', straight.distanceAt(45, 95) === 50 + 90 && field.distanceAt(45, 95) < 140, String(straight.distanceAt(45, 95)));
    // Target moved: computed again only when it changes cell
    check('update : même cellule -> pas de calcul', field.update({ x: 92, y: 8 }) === false && field.update() === false);
    check('update : autre cellule -> calculé', field.update({ x: 95, y: 95 }) === true && field.distanceAt(95, 85) === 10);
    // Map changed: the gap closed, the left side cut from the target
    map.setTile(5, 9, 2, 'walls');
    check('flowField : setTile vu', field.distanceAt(5, 5) === Infinity && field.directionAt(5, 5) === null && field.distanceAt(65, 5) < Infinity);
    map.setTile(5, 9, -1, 'walls');
    check('flowField : setTile rétabli', field.distanceAt(5, 5) < Infinity);
    // Blocked target, blockedAt null, unreachable target
    check('flowField : cible dans un mur', map.flowField({ x: 55, y: 5 }).distanceAt(5, 5) === Infinity);
    check('flowField : blockedAt null', map.flowField(goal, { blockedAt: null }).distanceAt(5, 5) === 90);
    // Corner: no diagonal between two walls
    const corner = TileMap.create({ tileset, columns: 3, rows: 3 });
    corner.setTile(1, 0, 2); corner.setTile(0, 1, 2);
    check('flowField : diagonale entre deux murs refusée', corner.flowField({ x: 15, y: 15 }).distanceAt(5, 5) === Infinity);
    // One-way tiles (blocking from the top): crossed upward, not downward
    const oneWaySet = Sprite.create({ name: 'fone', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 }, oneWay: { 1: 'top' } } });
    const floors = TileMap.create({ tileset: oneWaySet, columns: 3, rows: 3 });
    floors.fill(1, { row: 1, rows: 1 });
    check('flowField : oneWay traversé dans un seul sens', floors.flowField({ x: 15, y: 5 }).distanceAt(15, 25) < Infinity && floors.flowField({ x: 15, y: 25 }).distanceAt(15, 5) === Infinity);
    check('flowField : options validées', throws(() => map.flowField(goal, { foo: 1 })) && throws(() => map.flowField(goal, { diagonal: 1 })) &&
        throws(() => map.flowField({ x: 'a' })) && throws(() => map.flowField(goal, { plane: 0.5 })) && throws(() => field.update(null)));

    // followField: entities with their own speed (assigns) chase an entity target
    field.update(goal);
    const c = makeCanvas(100, 100, 'flow field');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    scene.add(map);
    const box = rectSprite(8, 8, 'blue');
    const target = Entity.create({ sprite: box, position: { x: 91, y: 1 } });
    const chased = map.flowField(target);
    const slow = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 1, y: 1 } }, [{ speed: 1 }]);
    const fast = Entity.create({ sprite: box, physic: true, blockedAt: 1, position: { x: 1, y: 91 } }, [{ speed: 4 }]);
    const walkers = [slow, fast], arrivals = new Map(walkers.map((e) => [e, 0]));
    const run = async (frames = 1) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); for (const e of walkers) e.draw(cam); }); };
    const centerOf = (e) => ({ x: (e.hitBox.left + e.hitBox.right) / 2, y: (e.hitBox.top + e.hitBox.bottom) / 2 });
    const chase = { speed: (e) => e.speed, onArrive: (e) => arrivals.set(e, arrivals.get(e) + 1) };
    for (const e of walkers) e.followField(chased, chase);
    check('followField : followedPath null, pathDirection null avant', slow.followedPath === null && slow.pathDirection === null);
    const before = centerOf(slow);
    await run();
    const moved = Math.hypot(centerOf(slow).x - before.x, centerOf(slow).y - before.y);
    check('followField : vitesse lue dans les assigns', Math.abs(moved - 1) < 1e-6 && Math.abs(centerOf(fast).x - 5) + Math.abs(centerOf(fast).y - 95) > 3.9, `${moved} ${JSON.stringify(centerOf(fast))}`);
    check('pathDirection : vers la cible', slow.pathDirection && Math.hypot(slow.pathDirection.x, slow.pathDirection.y) > 0.999);
    let touched = false, fastFirst = null;
    for (let i = 0; i < 300 && [...arrivals.values()].some((n) => !n); i++) {
        await run();
        for (const e of walkers) {
            const hb = e.hitBox;
            if (map._obstaclesIn(hb.left + 0.01, hb.top + 0.01, hb.right - 0.01, hb.bottom - 0.01, 1, 0).length) touched = true;
        }
        if (fastFirst === null && arrivals.get(fast) && !arrivals.get(slow)) fastFirst = true;
    }
    check('followField : tous arrivés, onArrive une fois', arrivals.get(slow) === 1 && arrivals.get(fast) === 1, JSON.stringify([...arrivals.values()]));
    check('followField : le rapide arrive avant', fastFirst === true);
    check('followField : jamais dans le mur', !touched);
    check('followField : sur la cible, pathDirection null', Math.hypot(centerOf(slow).x - 95, centerOf(slow).y - 5) < 1e-6 && slow.pathDirection === null, JSON.stringify(centerOf(slow)));
    await run(2);
    check('followField : reste sur la cible, onArrive pas rappelé', Math.hypot(centerOf(slow).x - 95, centerOf(slow).y - 5) < 1e-6 && arrivals.get(slow) === 1);
    // The target moves: the field follows it, the entities too, onArrive again
    target.position = { x: 91, y: 31 };
    for (let i = 0; i < 60 && arrivals.get(fast) < 2; i++) await run();
    check('followField : la cible bouge, suivie', arrivals.get(fast) === 2 && Math.hypot(centerOf(fast).x - 95, centerOf(fast).y - 35) < 1e-6, JSON.stringify(centerOf(fast)));
    // Speed changed by the game (assigns), speed 0: no move
    slow.speed = 0;
    const still = centerOf(slow);
    await run(2);
    check('followField : vitesse 0, immobile', centerOf(slow).x === still.x && centerOf(slow).y === still.y);
    slow.speed = 2;
    await run();
    check('followField : vitesse changée en jeu', Math.abs(Math.hypot(centerOf(slow).x - still.x, centerOf(slow).y - still.y) - 2) < 1e-6);
    // No way: no move; stopPath
    const lost = map.flowField({ x: 55, y: 5 });
    slow.followField(lost);
    const here = centerOf(slow);
    await run();
    check('followField : pas de chemin, immobile', centerOf(slow).x === here.x && centerOf(slow).y === here.y && slow.pathDirection === null);
    slow.followField(chased, { speed: 3 });
    slow.stopPath();
    await run();
    check('followField : stopPath', centerOf(slow).x === here.x && slow.pathDirection === null);
    slow.followField(chased);
    slow.followField(null);
    await run();
    check('followField : null arrête', centerOf(slow).x === here.x);
    // followPath takes a speed function too
    slow.followPath([{ x: here.x, y: here.y + 6 }], { speed: (e) => e.speed });
    await run();
    check('followPath : vitesse en fonction', Math.abs(centerOf(slow).y - here.y - 2) < 1e-6);
    slow.stopPath();
    // Entity blocked differently from the field: one warning per field
    const flyer = Entity.create({ sprite: box, physic: true, blockedAt: 5, position: { x: 1, y: 1 } });
    const logged = await warnings(() => { flyer.followField(chased); flyer.followField(chased); slow.followField(chased); });
    check('followField : avertit une fois (blockedAt différent)', logged.length === 1 && logged[0].includes('blockedAt'), logged.join(' | '));
    check('followField : validé', throws(() => slow.followField({})) && throws(() => slow.followField(chased, { speed: 0 })) &&
        throws(() => slow.followField(chased, { onArrive: 1 })) && throws(() => slow.followField(chased, { foo: 1 })));
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Pathfinding of entities bigger than a cell
await test('pathfinding big', async () => {
    // Tiles of 10 px: 0 floor, 2 wall (elevation 3). Wall on column 6 with a gap of one cell (row 8)
    const tileset = Sprite.create({ name: 'gblocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 3 } } });
    const map = TileMap.create({ tileset, columns: 12, rows: 10, layers: [{ name: 'ground' }, { name: 'walls' }] });
    map.fill(0, { layer: 'ground' });
    map.fill(2, { layer: 'walls', column: 6, columns: 1, row: 0, rows: 10 });
    map.setTile(6, 8, -1, 'walls');
    const box16 = rectSprite(16, 16, 'blue'), box8 = rectSprite(8, 8, 'blue');
    const big = Entity.create({ sprite: box16, physic: true, blockedAt: 1, position: { x: 2, y: 2 } });
    const small = Entity.create({ sprite: box8, physic: true, blockedAt: 1, position: { x: 1, y: 1 } });
    const goal = { x: 100, y: 20 };
    check('grande entité : couloir d\'une case trop étroit', map.findPath(small, goal) !== null && map.findPath(big, goal) === null);
    // A gap of two cells (rows 2 and 3): the big entity passes, its points on the corners of the cells (blocks of 2 x 2)
    map.setTile(6, 2, -1, 'walls'); map.setTile(6, 3, -1, 'walls');
    const raw = map.findPath(big, goal, { smooth: false });
    check('grande entité : passe par le passage de deux cases', raw !== null && raw.some((p) => p.x === 60 && p.y === 30), JSON.stringify(raw));
    check('grande entité : centres des blocs', raw.slice(0, -1).every((p) => p.x % 10 === 0 && p.y % 10 === 0), JSON.stringify(raw));
    check('grande entité : finit sur le but quand elle y tient', raw.at(-1).x === 100 && raw.at(-1).y === 20);
    check('size : option sans entité', map.findPath({ x: 10, y: 10 }, goal, { size: { width: 16, height: 16 } }) !== null &&
        map.findPath({ x: 10, y: 10 }, goal, { size: { width: 16, height: 16 } }).length === map.findPath(big, goal).length);
    // Against the wall the entity does not fit centered on the goal: the way ends at the closest place where it fits
    const near = map.findPath(big, { x: 75, y: 75 });
    check('grande entité : but contre un mur -> place la plus proche', near && near.at(-1).x === 80 && near.at(-1).y === 80, JSON.stringify(near?.at(-1)));
    // Cache: closing the gap of two cells is seen by the blocks
    map.setTile(6, 3, 2, 'walls');
    check('grande entité : setTile vu par les blocs', map.findPath(big, goal) === null && map.findPath(small, goal) !== null);
    map.setTile(6, 3, -1, 'walls');
    check('grande entité : setTile rétabli', map.findPath(big, goal) !== null);
    // A rectangular hitbox: 25 x 8 needs 3 columns, 1 row; a horizontal gap of 2 columns stops it, not a 18 x 8 one, nor
    // a 8 x 25 one (1 column, 3 rows: it goes through upright)
    const room = TileMap.create({ tileset, columns: 10, rows: 10 });
    room.fill(2, { row: 5, rows: 1 }); room.setTile(3, 5, -1); room.setTile(4, 5, -1);
    const up = { x: 50, y: 15 }, down = { x: 50, y: 85 };
    check('grande entité : hitbox rectangulaire', room.findPath(up, down, { size: { width: 25, height: 8 } }) === null &&
        room.findPath(up, down, { size: { width: 18, height: 8 } }) !== null && room.findPath(up, down, { size: { width: 8, height: 25 } }) !== null);
    // One-way floors (blocking from the top), two cells wide: crossed upward only
    const oneWaySet = Sprite.create({ name: 'gone', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1 }, oneWay: { 1: 'top' } } });
    const floors = TileMap.create({ tileset: oneWaySet, columns: 6, rows: 6 });
    floors.fill(1, { row: 3, rows: 1 });
    const size = { width: 16, height: 16 };
    check('grande entité : oneWay dans un seul sens', floors.findPath({ x: 30, y: 50 }, { x: 30, y: 10 }, { size }) !== null &&
        floors.findPath({ x: 30, y: 10 }, { x: 30, y: 50 }, { size }) === null);
    // Bigger than the map
    check('grande entité : plus grande que la carte -> null', room.findPath(up, down, { size: { width: 200, height: 8 } }) === null);

    // Walking: followPath and followField, never inside a wall
    const c = makeCanvas(120, 100, 'pathfinding big');
    const cam = Camera.create({ canvas: c, dimensions: { width: 120, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    scene.add(map);
    const run = async (entity) => await frame(cam, () => { scene.draw(cam); entity.draw(cam); });
    const inWall = (e) => { const hb = e.hitBox; return map._obstaclesIn(hb.left + 0.01, hb.top + 0.01, hb.right - 0.01, hb.bottom - 0.01, 1, 0).length > 0; };
    const centerOf = (e) => ({ x: (e.hitBox.left + e.hitBox.right) / 2, y: (e.hitBox.top + e.hitBox.bottom) / 2 });
    let arrived = 0, touched = false;
    big.followPath(map.findPath(big, { x: 75, y: 75 }), { speed: 3, onArrive: () => arrived++ });
    for (let i = 0; i < 150 && !arrived; i++) { await run(big); if (inWall(big)) touched = true; }
    check('grande entité : followPath arrive, jamais dans le mur', arrived === 1 && !touched && Math.hypot(centerOf(big).x - 80, centerOf(big).y - 80) < 1e-6, JSON.stringify(centerOf(big)));
    // Flow field made for the size: back to the left side through the gap of two cells
    const field = map.flowField({ x: 15, y: 85 }, { size });
    const tooSmall = map.flowField({ x: 15, y: 85 });
    map.setTile(6, 3, 2, 'walls');
    check('flowField size : passage trop étroit', field.distanceAt(80, 80) === Infinity && tooSmall.distanceAt(80, 80) < Infinity);
    map.setTile(6, 3, -1, 'walls');
    check('flowField size : passage de deux cases', field.distanceAt(80, 80) < Infinity);
    arrived = 0; touched = false;
    big.followField(field, { speed: 3, onArrive: () => arrived++ });
    for (let i = 0; i < 200 && !arrived; i++) { await run(big); if (inWall(big)) touched = true; }
    check('grande entité : followField arrive, jamais dans le mur', arrived === 1 && !touched, JSON.stringify(centerOf(big)));
    check('grande entité : followField sur la cible où elle tient', Math.hypot(centerOf(big).x - 15, centerOf(big).y - 85) < 1e-6, JSON.stringify(centerOf(big)));
    // A target against the wall: the closest place where it fits (block of columns 7-8, rows 1-2)
    arrived = 0; touched = false;
    big.followField(map.flowField({ x: 75, y: 15 }, { size }), { speed: 3, onArrive: () => arrived++ });
    for (let i = 0; i < 200 && !arrived; i++) { await run(big); if (inWall(big)) touched = true; }
    check('grande entité : followField, cible contre un mur -> place la plus proche', arrived === 1 && !touched && Math.hypot(centerOf(big).x - 80, centerOf(big).y - 20) < 1e-6, JSON.stringify(centerOf(big)));
    big.stopPath();
    // An entity bigger than the size of its field: one warning
    const logged = await warnings(() => { big.followField(tooSmall); big.followField(tooSmall); small.followField(tooSmall); });
    check('followField : avertit une grande entité', logged.length === 1 && logged[0].includes('bigger'), logged.join(' | '));
    big.stopPath(); small.stopPath();
    check('flowField : size validée', (() => { try { map.flowField(goal, { size: 3 }); return false; } catch { return true; } })());
    cam.deleteCamera(cam);
});

// ---------------------------------------------------------------- Flow field: maxDistance
await test('flow field maxDistance', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const tileset = Sprite.create({ name: 'mblocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 1: 1, 2: 3 } } });
    const map = TileMap.create({ tileset, columns: 20, rows: 20 });
    const field = map.flowField({ x: 5, y: 5 }, { maxDistance: 50 });
    check('maxDistance : dans la limite', field.distanceAt(55, 5) === 50 && field.directionAt(45, 5) !== null);
    check('maxDistance : au-delà, pas de chemin', field.distanceAt(65, 5) === Infinity && field.directionAt(65, 5) === null);
    // Moved target: nothing left of the previous computation (no clearing between two)
    field.update({ x: 105, y: 5 });
    check('maxDistance : cible déplacée, ancienne zone oubliée', field.distanceAt(5, 5) === Infinity && field.distanceAt(65, 5) === 40 && field.directionAt(5, 5) === null);
    // Same distances as without a limit, up to the limit, over many computations
    const free = map.flowField({ x: 5, y: 5 });
    map.fill(2, { column: 7, columns: 1, row: 2, rows: 15 }); map.fill(2, { column: 3, columns: 10, row: 12, rows: 1 });
    let seed = 3, same = true;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 25; i++) {
        const target = { x: rnd() * 200, y: rnd() * 200 };
        field.update(target); free.update(target);
        for (let column = 0; column < 20; column++) for (let row = 0; row < 20; row++) {
            const x = column * 10 + 5, y = row * 10 + 5, limited = field.distanceAt(x, y), all = free.distanceAt(x, y);
            if (limited !== (all <= 50 ? all : Infinity)) same = false;
        }
    }
    check('maxDistance : mêmes distances que sans limite, jusqu\'à la limite', same);
    // Along the way, not in a straight line: behind the wall, near in a straight line but far around it
    field.update({ x: 65, y: 55 }); free.update({ x: 65, y: 55 });
    check('maxDistance : distance le long du chemin', field.distanceAt(85, 55) === Infinity && free.distanceAt(85, 55) > 50);
    check('maxDistance : validé', throws(() => map.flowField({ x: 5, y: 5 }, { maxDistance: -1 })) && throws(() => map.flowField({ x: 5, y: 5 }, { maxDistance: 'a' })));

    // An entity out of reach waits, then chases when the target comes closer
    const open = TileMap.create({ tileset, columns: 20, rows: 3 });
    const c = makeCanvas(200, 30, 'flow field maxDistance');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 30 }, backgroundColor: '#000' });
    const scene = Scene.create();
    scene.add(open);
    const target = Entity.create({ sprite: rectSprite(8, 8, 'yellow'), position: { x: 181, y: 11 } });
    const enemy = Entity.create({ sprite: rectSprite(8, 8, 'blue'), physic: true, blockedAt: 1, position: { x: 1, y: 11 } });
    enemy.followField(open.flowField(target, { maxDistance: 80 }), { speed: 2 });
    const run = async (frames) => { for (let i = 0; i < frames; i++) await frame(cam, () => { scene.draw(cam); enemy.draw(cam); }); };
    await run(3);
    check('maxDistance : trop loin, attend', enemy.position.x === 1 && enemy.pathDirection === null);
    target.position = { x: 61, y: 11 };
    await run(3);
    check('maxDistance : cible proche, poursuit', enemy.position.x === 7, String(enemy.position.x));
    cam.deleteCamera(cam);

    // Cost: the cells within the limit only, whatever the size of the map
    const huge = TileMap.create({ tileset, columns: 2000, rows: 2000 });
    const near = huge.flowField({ x: 10005, y: 10005 }, { maxDistance: 300 });
    near.update();
    const start = performance.now();
    near.update({ x: 10015, y: 10005 });
    const time = performance.now() - start;
    check('maxDistance : coût limité à la zone (2000 x 2000)', time < 20 && near.distanceAt(10315, 10005) === 300 && near.distanceAt(10335, 10005) === Infinity, `${time.toFixed(1)} ms`);
});

// ---------------------------------------------------------------- Screen space (HUD objects)
await test('screen space', async () => {
    const c = makeCanvas(200, 100, 'screen space');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const world = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 10, y: 10 }, elevation: 0 });
    const hud = Entity.create({ sprite: rectSprite(10, 10, 'blue'), position: { x: 10, y: 10 }, space: 'screen' });
    const hudElement = GameElement.create({ sprite: rectSprite(10, 10, 'white'), position: { x: 180, y: 80 }, space: 'screen' });
    scene.add(world); scene.add(hud, 1); scene.add(hudElement);
    await frame(cam, () => scene.draw(cam));
    check('space : défaut "world", option "screen"', world.space === 'world' && hud.space === 'screen' && hudElement.space === 'screen');
    check('space : scroll 0, objet écran à sa position', eq(px(c, 15, 15), BLUE) && eq(px(c, 185, 85), WHITE), px(c, 15, 15));
    cam.scrollX(1000); cam.scrollY(500);
    await frame(cam, () => scene.draw(cam));
    check('space : scrollé, objets écran toujours dessinés en place', eq(px(c, 15, 15), BLUE) && eq(px(c, 185, 85), WHITE), `${px(c, 15, 15)} ${px(c, 185, 85)}`);
    // Culling in pixels of the camera: out of the camera, not drawn even if the world point is in view
    hud.position = { x: 1050, y: 520 };
    await frame(cam, () => scene.draw(cam));
    check('space : objet écran hors de la caméra non dessiné', eq(px(c, 55, 25), BLACK), px(c, 55, 25));
    check('space : worldToScreen / screenToWorld', JSON.stringify(cam.worldToScreen({ x: 1010, y: 520 })) === '{"x":10,"y":20}' &&
        JSON.stringify(cam.screenToWorld({ x: 10, y: 20 })) === '{"x":1010,"y":520}');
    let thrown = false; try { cam.worldToScreen({ x: 1 }); } catch { thrown = true; }
    check('space : worldToScreen vérifie le point', thrown);
    let badSpace = false; try { hud.space = 'camera'; } catch { badSpace = true; }
    check('space : valeur invalide refusée', badSpace && hud.space === 'screen');
    // zOrder kept between the two spaces: a world element over a screen one
    cam.scrollX(0, 'absolute'); cam.scrollY(0, 'absolute');
    hud.position = { x: 10, y: 10 };
    const over = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 10, y: 10 }, elevation: 0 });
    scene.add(over, 2);
    await frame(cam, () => scene.draw(cam));
    check('space : zOrder respecté entre monde et écran', eq(px(c, 15, 15), RED), px(c, 15, 15));
    scene.remove(over);
    cam.deleteCamera(cam);

    // Physics: a screen entity is not blocked, does not fall, collides with nothing; the world does not see it
    const c2 = makeCanvas(200, 100, 'screen space physique');
    const cam2 = Camera.create({ canvas: c2, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const s2 = Scene.create({ bounds: { x: 0, y: 0, width: 200, height: 100 } });
    const hits = [];
    const wall = GameElement.create({ sprite: rectSprite(10, 100), position: { x: 50, y: 0 }, space: 'screen' });
    const coin = GameElement.create({ sprite: rectSprite(8, 8), position: { x: 0, y: 40 }, elevation: 0, group: 'coins', space: 'screen' });
    const runner = Entity.create({ sprite: rectSprite(8, 8, 'blue'), position: { x: 0, y: 40 }, physic: true, blockedAt: 1, velocity: { x: 10, y: 0 },
        collidesWith: ['coins'], onCollision: (e, o) => hits.push('runner ' + o.group) });
    const flyer = Entity.create({ sprite: rectSprite(8, 8, 'blue'), position: { x: 100, y: 10 }, physic: true, blockedAt: 1, gravity: { y: 1 },
        collidesWith: ['coins'], onCollision: () => hits.push('flyer'), space: 'screen' });
    const lost = Entity.create({ sprite: rectSprite(8, 8, 'blue'), position: { x: 500, y: 500 }, space: 'screen' });
    s2.add(wall); s2.add(coin); s2.add(runner); s2.add(flyer); s2.add(lost);
    for (let i = 0; i < 8; i++) await frame(cam2, () => s2.draw(cam2));
    check('space : un mur écran ne bloque pas une entité monde', runner.position.x === 80, String(runner.position.x));
    check('space : pas de collision avec un objet écran', hits.length === 0, hits.join());
    check('space : pas de gravité en espace écran', flyer.position.y === 10 && !flyer.grounded, String(flyer.position.y));
    check('space : bounds de la scène ignorées pour un objet écran', s2._items.some(({ el }) => el === lost));
    // Back to the world: physics again
    flyer.space = 'world';
    await frame(cam2, () => s2.draw(cam2));
    check('space : retour au monde, gravité', flyer.position.y > 10, String(flyer.position.y));
    cam2.deleteCamera(cam2);

    // Anchors between the spaces: refused with a warning
    const parent = Entity.create({ sprite: rectSprite(8, 8), name: 'parent' });
    const screenChild = Entity.create({ sprite: rectSprite(8, 8), space: 'screen' });
    let w = await warnings(() => { screenChild.attachTo(parent); });
    check('space : ancre monde / écran refusée', screenChild.anchor === null && w.length === 1 && w[0].includes('anchor ignored'), w.join());
    const emitter = ParticleEmitter.create({});
    const light = Light.create({ radius: 10 });
    const child = Entity.create({ sprite: rectSprite(8, 8) });
    emitter.attachTo(parent); light.attachTo(parent); child.attachTo(parent);
    w = await warnings(() => { parent.space = 'screen'; });
    check('space : changer d\'espace libère les enfants de l\'autre espace', parent.children.length === 0 && emitter.anchor === null &&
        light.anchor === null && child.anchor === null && w.length === 3, w.join(' | '));
    w = await warnings(() => { light.attachTo(parent); });
    check('space : lumière ancrée à une entité écran refusée', light.anchor === null && w.length === 1);
    w = await warnings(() => { screenChild.attachTo(parent); });
    check('space : ancre écran / écran acceptée', screenChild.anchor?.to === parent && w.length === 0);
    w = await warnings(() => { screenChild.space = 'world'; });
    check('space : l\'enfant changé d\'espace est libéré', screenChild.anchor === null && w.length === 1, w.join());

    // Gadgets: drawn and hovered in pixels of the camera
    const c3 = makeCanvas(200, 100, 'screen space bouton');
    const cam3 = Camera.create({ canvas: c3, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const btn = Button.create({ value: '', dimensions: { width: 40, height: 20 }, position: { x: 20, y: 20 }, backgroundColor: 'blue',
        border: null, borderRadius: [0], hoverStyle: null, activeStyle: null, space: 'screen' });
    cam3.scrollX(700);
    const r3 = c3.getBoundingClientRect();
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: r3.left + 30, clientY: r3.top + 30 }));
    await frame(cam3, () => btn.draw(cam3));
    check('space : bouton écran dessiné en place', eq(px(c3, 40, 30), BLUE), px(c3, 40, 30));
    check('space : bouton écran survolé (coordonnées caméra)', btn.mouseOver);
    btn.destroy();
    cam3.deleteCamera(cam3);

    // Hitboxes of the developer tools: drawn where the screen object is
    const c4 = makeCanvas(100, 60, 'screen space hitboxes');
    const cam4 = Camera.create({ canvas: c4, dimensions: { width: 100, height: 60 }, backgroundColor: '#000' });
    const s4 = Scene.create();
    s4.add(GameElement.create({ sprite: rectSprite(20, 20, '#000'), position: { x: 10, y: 10 }, space: 'screen' }));
    cam4.scrollX(300);
    Camera._debug.hitboxes = true;
    try { await frame(cam4, () => s4.draw(cam4)); } finally { Camera._debug.hitboxes = false; }
    check('space : hitbox d\'un objet écran à sa place', eq(px(c4, 10, 20), [255, 92, 92, 255]), px(c4, 10, 20));
    cam4.deleteCamera(cam4);

    // Export / import
    const json = hud.toJSON();
    check('space : export', json.space === 'screen' && world.toJSON().space === 'world' && hudElement.toJSON().space === 'screen');
    check('space : clone', hud.clone().space === 'screen' && hudElement.clone().space === 'screen');
    const pc = makeCanvas(60, 40, 'screen space projet');
    const pcam = Camera.create({ canvas: pc, name: 'main', dimensions: { width: 60, height: 40 } });
    const pscene = Scene.create({ name: 'hud', camera: pcam });
    pscene.add(Button.create({ name: 'pause', value: 'II', space: 'screen' }));
    pscene.add(Button.create({ name: 'sign', value: 'A' }));
    const projectJSON = Project.create({ scenes: [pscene] }).toJSON();
    pcam.deleteCamera(pcam);
    const loaded = await Project.load(projectJSON, { canvas: pc });
    check('space : projet chargé', loaded.scene('hud').get('pause').space === 'screen' && loaded.scene('hud').get('sign').space === 'world' &&
        projectJSON.scenes[0].objects[0].space === 'screen' && !('space' in projectJSON.scenes[0].objects[1]));
    loaded.scene('hud')._items.forEach(({ el }) => el.destroy?.());
    loaded.cameras.forEach((camera) => camera.deleteCamera(camera));
});

// ---------------------------------------------------------------- Camera effects: shake, fades, flash
await test('camera effects', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(100, 50, 'camera effects');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 50 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const wall = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 40, y: 20 }, elevation: 0 });
    const hud = Entity.create({ sprite: rectSprite(10, 10, 'blue'), position: { x: 0, y: 0 }, space: 'screen' });
    scene.add(wall); scene.add(hud, 1);
    const draw = () => frame(cam, () => scene.draw(cam));
    // Left side of the red square on its row (-1: none)
    const redLeft = () => { for (let x = 0; x < 100; x++) if (eq(px(c, x, 25), RED)) return x; return -1; };
    await draw();
    check('effets : rien par défaut', !cam.shaking && !cam.fading && cam.fadeOpacity === 0 && redLeft() === 40 && eq(px(c, 5, 5), BLUE));
    // Shake: the world picture moves, not the scroll, the HUD or the mouse conversion
    cam.shake({ intensity: 4, duration: 0.2 }); // Less than half the square: its row 25 stays red
    const lefts = [];
    let hudSteady = true;
    for (let i = 0; i < 5; i++) {
        await draw();
        lefts.push(redLeft());
        hudSteady &&= eq(px(c, 1, 1), BLUE) && eq(px(c, 8, 8), BLUE);
    }
    check('shake : le monde bouge', cam.shaking && lefts.some((x) => x !== 40) && lefts.every((x) => x >= 36 && x <= 44), lefts.join());
    check('shake : HUD, scroll et worldToScreen inchangés', hudSteady && cam.scroll.x === 0 && cam.scroll.y === 0 &&
        JSON.stringify(cam.worldToScreen({ x: 40, y: 20 })) === '{"x":40,"y":20}');
    for (let i = 0; i < 12; i++) await draw();
    check('shake : fini après sa durée, image en place', !cam.shaking && redLeft() === 40, redLeft());
    cam.shake({ intensity: 10, duration: 0.1 });
    cam.shake({ intensity: 2, duration: 1 });
    for (let i = 0; i < 9; i++) await draw();
    check('shake : un plus faible est ignoré', !cam.shaking);
    cam.shake({ intensity: 2, duration: 0.05 });
    cam.shake({ intensity: 10, duration: 0.3 });
    for (let i = 0; i < 6; i++) await draw();
    check('shake : un plus fort remplace', cam.shaking);
    cam.stopShake();
    await draw();
    check('shake : stopShake', !cam.shaking && redLeft() === 40);
    // Fade out: covers everything, HUD included, then stays covered
    let ends = 0, result;
    cam.fadeOut({ duration: 0.1, color: '#fff', onEnd: () => ends++ }).then((r) => { result = r; });
    await draw();
    const half = px(c, 5, 5);
    check('fadeOut : en cours, couvre peu à peu le HUD', cam.fading && cam.fadeOpacity > 0 && cam.fadeOpacity < 1 && half[0] > 0 && half[0] < 255 && half[2] === 255, `${cam.fadeOpacity} ${half}`);
    for (let i = 0; i < 7; i++) await draw();
    await sleep(0);
    check('fadeOut : couvert, onEnd une fois, Promise true', !cam.fading && cam.fadeOpacity === 1 && eq(px(c, 5, 5), WHITE) && eq(px(c, 45, 25), WHITE) && ends === 1 && result === true,
        `${cam.fadeOpacity} ${px(c, 5, 5)} ${ends} ${result}`);
    for (let i = 0; i < 3; i++) await draw();
    check('fadeOut : reste couvert', eq(px(c, 45, 25), WHITE) && ends === 1);
    // Fade in: from the color of the fade out
    cam.fadeIn({ duration: 0.1 });
    await draw();
    const back = px(c, 45, 25);
    check('fadeIn : repart de la couleur du fadeOut', cam.fadeOpacity < 1 && cam.fadeOpacity > 0.5 && back[1] > 128, `${cam.fadeOpacity} ${back}`);
    for (let i = 0; i < 7; i++) await draw();
    check('fadeIn : découvert', !cam.fading && cam.fadeOpacity === 0 && redLeft() === 40 && eq(px(c, 5, 5), BLUE));
    // Fade in with nothing covering the camera: from the full color (opening a scene)
    cam.fadeIn({ duration: 0.1, color: '#0f0' });
    check('fadeIn : sans voile, part de la couleur pleine', cam.fadeOpacity === 1);
    await draw();
    const green = px(c, 45, 25);
    check('fadeIn : couleur donnée', green[1] > 128 && green[0] < 128, green);
    // A fade replaced by another one: false, no onEnd
    let replaced, replacedEnd = false;
    cam.fadeOut({ duration: 1, onEnd: () => { replacedEnd = true; } }).then((r) => { replaced = r; });
    cam.fadeIn({ duration: 0 });
    await sleep(0);
    check('fade : remplacée, Promise false sans onEnd, durée 0 immédiate', replaced === false && !replacedEnd && !cam.fading && cam.fadeOpacity === 0);
    // Flash: fades out by itself
    cam.flash({ duration: 0.1, color: '#fff', opacity: 1 });
    await draw();
    const lit = px(c, 80, 40);
    check('flash : éclaire', lit[0] > 100 && lit[0] === lit[1] && lit[1] === lit[2], lit);
    for (let i = 0; i < 7; i++) await draw();
    check('flash : s\'efface', eq(px(c, 80, 40), BLACK), px(c, 80, 40));
    // The effects go on while the game is paused
    Time.pause();
    try {
        cam.fadeOut({ duration: 0.05, color: '#fff' });
        cam.shake({ intensity: 4, duration: 0.05 });
        for (let i = 0; i < 6; i++) await draw();
        check('effets : continuent pendant la pause', cam.fadeOpacity === 1 && !cam.shaking && eq(px(c, 80, 40), WHITE));
    } finally {
        Time.resume();
    }
    cam.fadeIn({ duration: 0 });
    // Options checked
    check('effets : options vérifiées', throws(() => cam.shake({ intensity: -1 })).includes('shake intensity') &&
        throws(() => cam.shake({ duration: NaN })).includes('shake duration') &&
        throws(() => cam.fadeOut({ color: 3 })).includes('fadeOut color') &&
        throws(() => cam.fadeIn({ onEnd: 1 })).includes('fadeIn onEnd') &&
        throws(() => cam.flash({ duration: -1 })).includes('flash duration') && !cam.fading);
});

// ---------------------------------------------------------------- Camera zoom
await test('camera zoom', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(100, 50, 'camera zoom');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 50 }, backgroundColor: '#000', zoom: 2 });
    const scene = Scene.create();
    const wall = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 20, y: 10 }, elevation: 0 });
    const far = GameElement.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 60, y: 10 }, elevation: 0 });
    const hud = Entity.create({ sprite: rectSprite(10, 10, 'blue'), position: { x: 80, y: 0 }, space: 'screen' });
    scene.add(wall); scene.add(far); scene.add(hud, 1);
    const draw = () => frame(cam, () => scene.draw(cam));
    await draw();
    check('zoom : option, scroll gardé à (0, 0)', cam.zoom === 2 && cam.scroll.x === 0 && cam.scroll.y === 0);
    check('zoom : monde dessiné deux fois plus grand', eq(px(c, 41, 21), RED) && eq(px(c, 58, 38), RED) && eq(px(c, 39, 21), BLACK) && eq(px(c, 61, 21), BLACK),
        `${px(c, 41, 21)} ${px(c, 58, 38)} ${px(c, 61, 21)}`);
    check('zoom : HUD (espace écran) pas zoomé', eq(px(c, 89, 5), BLUE) && eq(px(c, 91, 5), BLACK));
    check('zoom : objet hors de la partie vue non dessiné', !cam._isInView(60, 10, 10, 10) && cam._isInView(45, 10, 10, 10));
    check('zoom : worldToScreen / screenToWorld', JSON.stringify(cam.worldToScreen({ x: 20, y: 10 })) === '{"x":40,"y":20}' &&
        JSON.stringify(cam.screenToWorld({ x: 40, y: 20 })) === '{"x":20,"y":10}');
    // Mouse: the world point under the pointer
    const rect = c.getBoundingClientRect();
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + 40, clientY: rect.top + 20 }));
    check('zoom : worldMousePosition', cam.worldMousePosition.x === 20 && cam.worldMousePosition.y === 10 && cam.cameraMousePosition.x === 40, JSON.stringify(cam.worldMousePosition));
    // The setter keeps the center of the view (25, 12.5)
    cam.zoom = 1;
    check('zoom : le setter garde le centre', cam.scroll.x === -25 && cam.scroll.y === -12.5, JSON.stringify(cam.scroll));
    await draw();
    check('zoom : 1, taille normale', eq(px(c, 46, 24), RED) && eq(px(c, 56, 24), BLACK) && eq(px(c, 86, 24), RED), `${px(c, 46, 24)} ${px(c, 56, 24)}`);
    cam.zoom = 0.5;
    check('zoom : dézoom autour du centre', cam.scroll.x === -75 && cam.scroll.y === -37.5, JSON.stringify(cam.scroll));
    // zoomAt: the point stays at its place in the camera
    cam.zoom = 1; cam.scrollX(0, 'absolute'); cam.scrollY(0, 'absolute');
    cam.zoomAt(4, { x: 30, y: 20 });
    check('zoomAt : le point garde sa place', cam.zoom === 4 && JSON.stringify(cam.worldToScreen({ x: 30, y: 20 })) === '{"x":30,"y":20}', JSON.stringify(cam.scroll));
    // centerOn: the point at the center, zoom counted
    cam.centerOn({ x: 100, y: 60 });
    check('centerOn : le point au centre', JSON.stringify(cam.worldToScreen({ x: 100, y: 60 })) === '{"x":50,"y":25}' && cam.zoom === 4, JSON.stringify(cam.scroll));
    check('zoomAt / centerOn : vérifiés', throws(() => cam.zoomAt(0, { x: 0, y: 0 })).includes('zoom') && throws(() => cam.zoomAt(2, { x: 1 })).includes('zoomAt') &&
        throws(() => cam.centerOn(null)).includes('centerOn') && cam.zoom === 4);
    // Follow: the view size is the part of the world seen
    cam.zoom = 2;
    const hero = Entity.create({ sprite: rectSprite(10, 10, 'red'), position: { x: 200, y: 100 } });
    cam.follow(hero);
    await draw();
    check('zoom : follow centre l\'entité', cam.scroll.x === 205 - 25 && cam.scroll.y === 105 - 12.5, JSON.stringify(cam.scroll));
    cam.follow(hero, { bounds: { x: 0, y: 0, width: 210, height: 110 } });
    await draw();
    check('zoom : follow et bounds avec la vue zoomée', cam.scroll.x === 210 - 50 && cam.scroll.y === 110 - 25, JSON.stringify(cam.scroll));
    cam.follow(null);
    // Tile map: the cells of the part seen, zoomed
    const tiles = Sprite.create({ dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10 } });
    tiles.ctx.fillStyle = '#f00'; tiles.ctx.fillRect(0, 0, 10, 10);
    tiles.ctx.fillStyle = '#00f'; tiles.ctx.fillRect(10, 0, 10, 10);
    const map = TileMap.create({ tileset: tiles, columns: 10, rows: 5 });
    map.fill(0); map.setTile(9, 4, 1);
    const c2 = makeCanvas(100, 50, 'camera zoom : tilemap');
    const cam2 = Camera.create({ canvas: c2, dimensions: { width: 100, height: 50 }, backgroundColor: '#000', zoom: 2 });
    cam2.scrollX(50); cam2.scrollY(25);
    const mapScene = Scene.create(); mapScene.add(map);
    await frame(cam2, () => mapScene.draw(cam2));
    check('zoom : tilemap, cellules vues zoomées', eq(px(c2, 85, 35), BLUE) && eq(px(c2, 75, 35), RED) && eq(px(c2, 5, 5), RED), `${px(c2, 85, 35)} ${px(c2, 75, 35)}`);
    // Night: the lights follow the zoom
    const c3 = makeCanvas(100, 50, 'camera zoom : lumière');
    const cam3 = Camera.create({ canvas: c3, dimensions: { width: 100, height: 50 }, backgroundColor: '#fff', light: { color: 'rgb(0, 0, 0)' }, zoom: 2 });
    const lit = Scene.create();
    lit.add(Light.create({ position: { x: 25, y: 12 }, radius: 10 }));
    await frame(cam3, () => lit.draw(cam3));
    check('zoom : lumière zoomée', eq(px(c3, 50, 24), WHITE) && eq(px(c3, 64, 24), WHITE) && eq(px(c3, 74, 24), BLACK) && eq(px(c3, 5, 5), BLACK),
        `${px(c3, 64, 24)} ${px(c3, 74, 24)}`);
    // Background image: kept by default, zoomed around the center with backgroundImageZoom
    const bg = await bgCam('camera zoom : fond', 120, 60, (cam) => { cam.backgroundImageFillStyle = 'imageSize'; cam.backgroundImageLoop = true; });
    const before = [px(bg.c, 2, 2), px(bg.c, 31, 2)];
    bg.cam.zoom = 2;
    await frame(bg.cam);
    check('zoom : fond pas zoomé par défaut', eq(px(bg.c, 2, 2), before[0]) && eq(px(bg.c, 31, 2), before[1]) && !bg.cam.backgroundImageZoom);
    bg.cam.backgroundImageZoom = true;
    await frame(bg.cam);
    // Around the center (60, 30): the point s of the camera shows the point 60 + (s - 60) / 2 of the pattern (tiles 30 x 30).
    // s = (66, 36): pattern (63, 33), tile pixel (3, 3) red (not zoomed: (6, 6), white); s = (80, 46): tile pixel (10, 8) white
    const RED_TILE = [238, 34, 34, 255];
    check('zoom : backgroundImageZoom zoome le fond autour du centre', eq(px(bg.c, 66, 36), RED_TILE) && eq(px(bg.c, 80, 46), WHITE) &&
        eq(before[0], RED_TILE) && px(bg.c, 0, 0)[3] > 0 && px(bg.c, 119, 59)[3] > 0, `${px(bg.c, 66, 36)} ${px(bg.c, 80, 46)}`);
    // Options checked, exported
    check('zoom : valeurs vérifiées', throws(() => { cam.zoom = 0; }).includes('zoom') && throws(() => { cam.zoom = '2'; }).includes('zoom') &&
        throws(() => Camera.create({ canvas: c, zoom: -1 })).includes('zoom') && throws(() => { cam.backgroundImageZoom = 1; }).includes('backgroundImageZoom') && cam.zoom === 2);
    const json = Camera.create({ canvas: c, zoom: 3, backgroundImageZoom: true }).toJSON();
    check('zoom : exporté', json.zoom === 3 && json.backgroundImageZoom === true && Camera.create({ ...json, canvas: c }).zoom === 3);
});

// ---------------------------------------------------------------- Display (the game in the window)
await test('display', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    // In an iframe: its window is the window of the game, its own engine (Display places the canvas on the page)
    const frameEl = document.createElement('iframe');
    frameEl.style.cssText = 'width:500px;height:300px;border:0;display:block';
    const engineUrl = new URL('../jsge.js', import.meta.url).href;
    frameEl.srcdoc = `<!DOCTYPE html><body style="margin:0"><canvas id="c" width="160" height="90"></canvas><script type="module">
        import * as JSGE from ${JSON.stringify(engineUrl)}; window.JSGE = JSGE; window.__ready = true;<\/script>`;
    zone.append(frameEl);
    const win = await new Promise((resolve, reject) => {
        const started = performance.now();
        const wait = () => frameEl.contentWindow?.__ready ? resolve(frameEl.contentWindow)
            : performance.now() - started > 5000 ? reject(new Error('iframe not ready')) : setTimeout(wait, 20);
        wait();
    });
    try {
        const { Display, Camera, Project } = win.JSGE;
        const o = (value) => win.JSON.parse(JSON.stringify(value)); // Objects of the iframe (the engine checks their prototype)
        const canvas = win.document.getElementById('c');
        const cam = Camera.create(Object.assign(o({ name: 'main', dimensions: { width: 160, height: 90 } }), { canvas }));
        const rectOf = () => { const r = canvas.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 100) / 100); };
        const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.02);

        check('display : options invalides refusées', throws(() => Display.fit({})).includes('invalid canvas') &&
            throws(() => Display.fit(canvas, { mode: 'zoom' })).includes('Invalid display mode') && throws(() => Display.fit(canvas, { size: 2 })).includes('unknown option size') &&
            throws(() => Display.fit(canvas, { smoothing: 'yes' })).includes('smoothing') && throws(() => Display.fit(canvas, { background: 3 })).includes('background') && throws(() => Display.fit(canvas, { fullscreenKey: '' })).includes('fullscreenKey') &&
            Display.canvas === null);

        // fit: as big as possible, ratio kept, centered (500 x 300 window, 160 x 90 game: scale 3.125)
        let resized = 0;
        Display.onResize = () => resized++;
        Display.fit(canvas);
        check('display : fit, ratio gardé, centré', same(rectOf(), [0, 10, 500, 281]) && same(Object.values(Display.rect), [0, 10, 500, 281]) &&
            Math.abs(Display.scale - 500 / 160) < 1e-9 && Display.mode === 'fit' && Display.canvas === canvas && resized === 1, JSON.stringify([rectOf(), Display.rect, resized]));
        check('display : fond de la page, canvas lissé (caméra lissée)', win.getComputedStyle(win.document.documentElement).backgroundColor === 'rgb(0, 0, 0)' &&
            canvas.style.imageRendering === 'auto' && canvas.width === 160 && canvas.height === 90);
        cam.smoothing = false;
        Display.update();
        check('display : fit pixelisé quand la caméra n’est pas lissée', canvas.style.imageRendering === 'pixelated');
        cam.smoothing = true;

        // pixel: whole scale only (3), centered
        Display.mode = 'pixel';
        check('display : pixel, échelle entière', same(rectOf(), [10, 15, 480, 270]) && Display.scale === 3 && canvas.style.imageRendering === 'pixelated', JSON.stringify(rectOf()));
        // Mouse: a point of the page to the pixel of the game
        win.dispatchEvent(new win.PointerEvent('pointermove', { clientX: 10 + 3 * 40 + 1, clientY: 15 + 3 * 20 + 1 }));
        check('display : position de la souris convertie', Math.abs(cam.cameraMousePosition.x - (40 + 1 / 3)) < 1e-9 && Math.abs(cam.cameraMousePosition.y - (20 + 1 / 3)) < 1e-9,
            JSON.stringify(cam.cameraMousePosition));
        // stretch
        Display.mode = 'stretch';
        check('display : stretch, toute la fenêtre', same(rectOf(), [0, 0, 500, 300]) && Display.smoothing === null);
        Display.smoothing = false;
        check('display : lissage forcé', canvas.style.imageRendering === 'pixelated');
        Display.smoothing = null;

        // Resized window: done by itself, onResize called
        Display.mode = 'fit';
        resized = 0;
        frameEl.style.width = '200px';
        await sleep(150);
        check('display : fenêtre redimensionnée, recalculé', same(rectOf(), [0, 94, 200, 113]) && resized === 1, JSON.stringify([rectOf(), resized]));
        // Game bigger than the window in pixel mode: fit
        Display.mode = 'pixel';
        frameEl.style.width = '100px';
        await sleep(150);
        check('display : pixel plus grand que la fenêtre = fit', same(rectOf(), [0, 122, 100, 56]), JSON.stringify(rectOf()));
        frameEl.style.width = '500px';
        await sleep(150);
        // Size of the canvas changed
        canvas.width = 100; canvas.height = 100;
        await sleep(50);
        check('display : taille du canvas changée, recalculé', same(rectOf(), [100, 0, 300, 300]), JSON.stringify(rectOf()));
        canvas.width = 160; canvas.height = 90;
        await sleep(50);
        // devicePixelRatio 1.5: a whole number of pixels of the screen per pixel of the game, placed on screen pixels
        Object.defineProperty(win, 'devicePixelRatio', { configurable: true, value: 1.5 });
        Display.update();
        const r = Display.rect;
        check('display : devicePixelRatio, échelle entière en pixels de l’écran', Math.abs(r.width * 1.5 - 640) < 1e-9 && Math.abs(r.height * 1.5 - 360) < 1e-9 &&
            Math.abs(r.x * 1.5 - Math.round(r.x * 1.5)) < 1e-9 && Math.abs(r.y * 1.5 - Math.round(r.y * 1.5)) < 1e-9, JSON.stringify(r));
        delete win.devicePixelRatio;

        // Fullscreen: refused without an action of the player
        Display.fullscreenKey = 'KeyF';
        check('display : fullscreenKey', Display.fullscreenKey === 'KeyF' && throws(() => { Display.fullscreenKey = 3; }).includes('fullscreenKey'));
        Display.fullscreenKey = null;
        check('display : plein écran refusé sans geste', await Display.fullscreen() === false && Display.isFullscreen === false && typeof Display.fullscreenEnabled === 'boolean');
        // Refused while a finger is down (a touch press is not an action of the player): asked again at its release
        {
            const page = win.document.documentElement;
            const calls = [];
            page.requestFullscreen = function () { calls.push(this === page); return Promise.reject(new Error('no gesture')); };
            const touch = (type, id = 7) => win.dispatchEvent(new win.PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: 1, clientY: 1 }));
            check('display : refusé sans doigt, pas de nouvel essai', await Display.fullscreen() === false && calls.length === 1);
            calls.length = 0;
            touch('pointerdown');
            let result = 'pending';
            Display.fullscreen().then((r) => { result = r; });
            await sleep(20);
            const before = calls.length;
            touch('pointerup');
            await sleep(20);
            check('display : redemandé au lever du doigt', before === 1 && calls.length === 2 && calls[1] === true && result === false, `${before} ${calls.length} ${result}`);
            touch('pointerup');
            await sleep(20);
            check('display : un seul nouvel essai', calls.length === 2);
            calls.length = 0;
            touch('pointerdown', 8);
            result = 'pending';
            Display.fullscreen().then((r) => { result = r; });
            await sleep(20);
            touch('pointercancel', 8);
            await sleep(20);
            check('display : toucher annulé, pas de nouvel essai', calls.length === 1 && result === false && !win.JSGE.Input._touchDown);
            delete page.requestFullscreen;
        }

        // none and release: the page is restored
        Display.mode = 'none';
        check('display : none, canvas rendu à la page', canvas.style.cssText === '' && win.document.documentElement.style.background === '' && same(rectOf(), [0, 0, 160, 90]));
        Display.mode = 'fit';
        Display.release();
        check('display : release restaure la page', canvas.style.cssText === '' && Display.canvas === null && win.document.documentElement.style.background === '');
        frameEl.style.width = '300px';
        await sleep(100);
        check('display : release, plus d’écoute', canvas.style.cssText === '');
        Display.onResize = null;

        // Project: display settings read, exported, checked; not applied
        const scene = win.JSGE.Scene.create(Object.assign(o({ name: 's' }), { camera: cam }));
        const json = Project.create(Object.assign(o({ display: { mode: 'pixel', background: '#123', fullscreenKey: 'fullscreen' } }), { scenes: win.Array.of(scene) })).toJSON();
        check('display : exporté par le projet', JSON.stringify(json.display) === '{"mode":"pixel","background":"#123","fullscreenKey":"fullscreen"}' &&
            !('display' in Project.create(Object.assign(o({}), { scenes: win.Array.of(scene) })).toJSON()), JSON.stringify(json.display));
        cam.deleteCamera(cam);
        const loaded = await Project.load(json, Object.assign(o({}), { canvas }));
        check('display : lu par le projet, pas appliqué', JSON.stringify(loaded.display) === '{"mode":"pixel","background":"#123","fullscreenKey":"fullscreen"}' && Display.canvas === null &&
            canvas.style.cssText === '');
        loaded.cameras.forEach((camera) => camera.deleteCamera(camera));
        const bad = await Project.load(Object.assign(o(json), o({ display: { mode: 'big' } })), Object.assign(o({}), { canvas })).then(() => '', (e) => e.message);
        check('display : réglage invalide du projet refusé', bad.includes('Project.load: display') && bad.includes('Invalid display mode'), bad);
    } finally {
        frameEl.remove();
    }
});

// ---------------------------------------------------------------- Collision shapes (box turning, fixedBox, circle) and contacts
await test('collision shapes', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
    const ent = (w, h, options = {}) => Entity.create({ sprite: rectSprite(w, h), ...options });
    const el = (w, h, options = {}) => GameElement.create({ sprite: rectSprite(w, h), ...options });

    // Options, export, copies
    check('formes : box par défaut, invalides refusées', ent(10, 10).shape === 'box' && el(10, 10).shape === 'box' &&
        throws(() => ent(10, 10, { shape: 'oval' })).includes('Invalid shape') && throws(() => { el(10, 10).shape = null; }).includes('Invalid shape'));
    const ball = ent(10, 10, { shape: 'circle', name: 'ball' });
    check('formes : clone et toJSON', ball.clone().shape === 'circle' && ball.toJSON().shape === 'circle' && el(4, 4, { shape: 'fixedBox' }).clone().shape === 'fixedBox' &&
        el(4, 4, { shape: 'fixedBox' }).toJSON().shape === 'fixedBox');
    const sprite = rectSprite(10, 10); sprite.name = 'square';
    const scene0 = Scene.create({ name: 's' });
    scene0.add(Entity.create({ sprite, name: 'a', shape: 'circle' })); scene0.add(Entity.create({ sprite, name: 'b' })); scene0.add(GameElement.create({ sprite, name: 'c', shape: 'fixedBox' }));
    const json = Project.create({ sprites: [sprite], scenes: [scene0] }).toJSON();
    const objects = json.scenes[0].objects;
    check('formes : export du projet (défaut retiré)', objects[0].shape === 'circle' && !('shape' in objects[1]) && objects[2].shape === 'fixedBox', JSON.stringify(objects));
    const loaded = await Project.load(json, {});
    check('formes : relu par le projet', loaded.scenes[0].get('a').shape === 'circle' && loaded.scenes[0].get('b').shape === 'box' && loaded.scenes[0].get('c').shape === 'fixedBox');

    // collisionShape
    const plain = ent(20, 10, { position: { x: 5, y: 7 } }).collisionShape;
    check('formes : boîte sans angle = hitBox', plain.type === 'box' && JSON.stringify(plain.points) === '[{"x":5,"y":7},{"x":25,"y":7},{"x":25,"y":17},{"x":5,"y":17}]', JSON.stringify(plain));
    const round = ent(20, 10, { position: { x: 5, y: 7 }, shape: 'circle', scale: 2 }).collisionShape;
    check('formes : cercle inscrit dans la hitbox (échelle)', round.type === 'circle' && round.x === 25 && round.y === 17 && round.radius === 10, JSON.stringify(round));
    const turned = el(40, 20, { position: { x: 30, y: 40 }, angle: 90 }); // Center 50,50: 90° -> x 40-60, y 30-70
    const pts = turned.collisionShape.points;
    check('formes : boîte tournée de 90°', near(pts[0].x, 60) && near(pts[0].y, 30) && near(pts[2].x, 40) && near(pts[2].y, 70) &&
        near(turned._collisionBounds.left, 40) && near(turned._collisionBounds.bottom, 70) && JSON.stringify(turned.hitBox) === '{"left":30,"right":70,"top":40,"bottom":60}', JSON.stringify(pts));
    const fixed = el(40, 20, { position: { x: 30, y: 40 }, angle: 90, shape: 'fixedBox' });
    check('formes : fixedBox = hitBox', JSON.stringify(fixed.collisionShape.points.map((p) => [p.x, p.y])) === '[[30,40],[70,40],[70,60],[30,60]]');
    const anim = Sprite.create({ dimensions: { width: 40, height: 20 }, animations: { column: 2, row: 1, list: [{ name: 'idle', start: 0, end: 0, hitBox: { startWidth: 4, endWidth: 16, startHeight: 2, endHeight: 18 } }] } });
    const animated = Entity.create({ sprite: anim, currentAnimation: 'idle', shape: 'circle' }).collisionShape;
    check('formes : cercle de la hitbox d\'animation', animated.x === 10 && animated.y === 10 && animated.radius === 6, JSON.stringify(animated));

    // overlaps
    const at = (x, y, options) => ent(10, 10, { position: { x, y }, ...options });
    check('formes : cercles en diagonale ne se touchent pas (les boîtes oui)', !at(0, 0, { shape: 'circle' }).overlaps(at(8, 8, { shape: 'circle' })) && at(0, 0).overlaps(at(8, 8)) &&
        at(0, 0, { shape: 'circle' }).overlaps(at(6, 6, { shape: 'circle' })));
    check('formes : cercle et coin d\'une boîte', !at(0, 0, { shape: 'circle' }).overlaps(at(9, 9)) && at(9, 9).overlaps(at(0, 0)) && !at(9, 9).overlaps(at(0, 0, { shape: 'circle' })) &&
        at(0, 0, { shape: 'circle' }).overlaps(at(8, 2)) && at(0, 0, { shape: 'circle' }).overlaps(el(2, 2, { position: { x: 4, y: 4 } })));
    check('formes : se toucher n\'est pas se chevaucher', !at(0, 0).overlaps(at(10, 0)) && !at(0, 0, { shape: 'circle' }).overlaps(at(10, 0, { shape: 'circle' })) &&
        !at(0, 0, { shape: 'circle' }).overlaps(at(10, 0)));
    const diamond = () => at(0, 0, { angle: 45 }); // Center 5,5, corners 7.07 away
    check('formes : boîte tournée (losange)', diamond().overlaps(at(11, 0)) && !at(0, 0, { angle: 45, shape: 'fixedBox' }).overlaps(at(11, 0)) &&
        !diamond().overlaps(ent(4, 4, { position: { x: 9, y: 9 } })) && at(0, 0, { angle: 45, shape: 'fixedBox' }).overlaps(ent(4, 4, { position: { x: 9, y: 9 } })) &&
        diamond().overlaps(ent(4, 4, { position: { x: 8, y: 8 } })), '');
    check('formes : deux boîtes tournées', diamond().overlaps(at(13, 0, { angle: 45 })) && !diamond().overlaps(at(15, 0, { angle: 45 })) &&
        diamond().overlaps(at(10, 10, { angle: 45, shape: 'circle' })) === (Math.hypot(10, 10) < 7.0710678 + 5));
    check('formes : cercle dans une boîte tournée', diamond().overlaps(ent(2, 2, { position: { x: 4, y: 4 }, shape: 'circle' })) &&
        el(10, 10, { angle: 30 }).overlaps(at(0, 0, { shape: 'circle' })));
    check('formes : overlaps refuse autre chose', throws(() => at(0, 0).overlaps({})).includes('overlaps') && throws(() => el(2, 2).overlaps(null)).includes('overlaps'));
    check('formes : boîte sans surface ne touche rien', !ent(10, 10, { scale: 0, position: { x: 2, y: 2 }, angle: 10 }).overlaps(at(0, 0)) &&
        !ent(10, 10, { scale: 0, position: { x: 2, y: 2 }, shape: 'circle' }).overlaps(at(0, 0)));

    // Contacts given to onCollision
    const c = makeCanvas(200, 100, 'formes : contacts');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    try {
        const run = async (mover, others) => {
            const scene = Scene.create();
            const contacts = [];
            mover.physic = true;
            mover.collidesWith = ['target'];
            mover.onCollision = (self, other, contact) => contacts.push({ other, contact });
            others.forEach((other) => { other.group = 'target'; scene.add(other); });
            scene.add(mover);
            await frame(cam, () => scene.draw(cam));
            scene.remove(mover); others.forEach((o) => scene.remove(o));
            return contacts;
        };
        let got = await run(at(0, 0), [at(8, 0)]);
        check('contact : boîtes, normale vers l\'entité, profondeur', got.length === 1 && got[0].contact.normal.x === -1 && got[0].contact.normal.y === 0 && got[0].contact.depth === 2,
            JSON.stringify(got.map((g) => g.contact)));
        got = await run(at(0, 0), [at(1, 7)]);
        check('contact : boîtes, axe le moins profond', got[0]?.contact.normal.y === -1 && got[0].contact.depth === 3, JSON.stringify(got.map((g) => g.contact)));
        got = await run(at(0, 0, { shape: 'circle' }), [at(6, 6, { shape: 'circle' })]);
        const n = got[0]?.contact.normal;
        check('contact : cercles en diagonale', got.length === 1 && near(n.x, -Math.SQRT1_2) && near(n.y, -Math.SQRT1_2) && near(got[0].contact.depth, 10 - Math.hypot(6, 6)),
            JSON.stringify(got.map((g) => g.contact)));
        got = await run(at(0, 0, { shape: 'circle' }), [el(10, 10, { position: { x: 8, y: 0 }, elevation: 0 })]);
        check('contact : cercle contre la face d\'un élément', got.length === 1 && near(got[0].contact.normal.x, -1) && near(got[0].contact.normal.y, 0) && near(got[0].contact.depth, 2),
            JSON.stringify(got.map((g) => g.contact)));
        got = await run(at(4, 1, { shape: 'circle' }), [ent(20, 20, { position: { x: 0, y: 0 } })]); // Center 9,6: out through the top side
        check('contact : centre du cercle dans la boîte', got.length === 1 && near(got[0].contact.normal.x, 0) && near(got[0].contact.normal.y, -1) && near(got[0].contact.depth, 11),
            JSON.stringify(got.map((g) => g.contact)));
        got = await run(at(0, 0, { angle: 45 }), [at(11, 0)]);
        const d = got[0]?.contact;
        check('contact : boîte tournée, normale unitaire', got.length === 1 && near(Math.hypot(d.normal.x, d.normal.y), 1) && d.normal.x < 0 && d.depth > 0, JSON.stringify(d));

        // Blocked by an element (no overlap): depth 0, normal of the side stopped; the element gets the contact too
        const scene = Scene.create();
        const wallContacts = [];
        const wall = el(10, 40, { position: { x: 30, y: 0 }, onCollision: (entity, element, contact) => wallContacts.push(contact) });
        const walker = ent(10, 10, { position: { x: 15, y: 10 }, physic: true, blockedAt: 1, velocity: { x: 10, y: 0 }, shape: 'circle' });
        scene.add(wall); scene.add(walker);
        await frame(cam, () => scene.draw(cam));
        check('contact : bloqué par un mur, profondeur 0', walker.position.x === 20 && wallContacts.length === 1 && wallContacts[0].depth === 0 &&
            wallContacts[0].normal.x === -1 && wallContacts[0].normal.y === 0, JSON.stringify([walker.position, wallContacts]));
        // Blocked by an entity (an obstacle of the group): seen from both sides
        const scene2 = Scene.create();
        const seen = [];
        const block = ent(10, 40, { position: { x: 60, y: 0 }, elevation: 1, group: 'block', physic: true, collidesWith: ['runner'], onCollision: (s, o, contact) => seen.push(['block', contact]) });
        const runner = ent(10, 10, { position: { x: 45, y: 10 }, physic: true, blockedAt: 1, velocity: { x: 10, y: 0 }, group: 'runner', collidesWith: ['block'],
            onCollision: (s, o, contact) => seen.push(['runner', contact]) });
        scene2.add(block); scene2.add(runner);
        await frame(cam, () => scene2.draw(cam));
        await frame(cam, () => scene2.draw(cam)); // The block is updated first: it sees the runner stopped at the next frame
        const of = (who) => seen.find(([name]) => name === who)?.[1];
        check('contact : bloqué par une entité, normales opposées', runner.position.x === 50 && of('runner')?.normal.x === -1 && of('runner').depth === 0 &&
            of('block')?.normal.x === 1 && of('block').depth === 0, JSON.stringify(seen));
        // Bounce: the velocity reflected on the normal
        const v = { x: 3, y: 1 }, nn = got[0].contact.normal, dot = v.x * nn.x + v.y * nn.y;
        check('contact : rebond v - 2(v·n)n sort de l\'objet', (v.x - 2 * dot * nn.x) * nn.x + (v.y - 2 * dot * nn.y) * nn.y > 0);

        // Spatial grid of a group: a long turned bar reaches an object out of its hitBox
        const gridMin = Camera._gridMin;
        Camera._gridMin = 2;
        try {
            const scene3 = Scene.create();
            const hit = [];
            for (let i = 0; i < 6; i++) scene3.add(ent(4, 4, { position: { x: 150 + i * 6, y: 90 }, group: 'bars' }));
            const bar = ent(100, 4, { position: { x: 50, y: 48 }, angle: 90, group: 'bars' }); // Vertical, x 98-102, y 0-100
            scene3.add(bar);
            const probe = ent(4, 4, { position: { x: 99, y: 5 }, physic: true, collidesWith: ['bars'], onCollision: (s, o) => hit.push(o) });
            scene3.add(probe);
            await frame(cam, () => scene3.draw(cam));
            check('formes : grille des groupes avec la forme tournée', hit.length === 1 && hit[0] === bar && !(probe.hitBox.top < bar.hitBox.bottom && probe.hitBox.bottom > bar.hitBox.top &&
                probe.hitBox.left < bar.hitBox.right && probe.hitBox.right > bar.hitBox.left), JSON.stringify([hit.length, bar.hitBox]));
        } finally {
            Camera._gridMin = gridMin;
        }

        // Debug drawing: the circle, not its box
        const scene4 = Scene.create();
        scene4.add(ent(40, 40, { position: { x: 20, y: 20 }, physic: true, shape: 'circle', sprite: rectSprite(40, 40, '#000') }));
        Camera._debug.hitboxes = true;
        try {
            await frame(cam, () => scene4.draw(cam));
            check('formes : debug dessine le cercle', !eq(px(c, 40, 20), BLACK) && eq(px(c, 21, 21), BLACK), `${px(c, 40, 20)} ${px(c, 21, 21)}`);
        } finally {
            Camera._debug.hitboxes = false;
        }
    } finally {
        cam.deleteCamera(cam);
    }
});

// ---------------------------------------------------------------- Slopes of the tile maps (Sprite tiles slopes)
await test('slopes', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const EPS = 0.01;
    // Tiles: 0 full, 1 ◢ [0,1], 2 ◣ [1,0], 3 [0,0.5], 4 [0.5,1], 5 ceiling ◤ [1,0], 6 ceiling [0,1], 7 one-way ◢
    const slopes = { 1: [0, 1], 2: [1, 0], 3: [0, 0.5], 4: [0.5, 1], 5: { ceiling: [1, 0] }, 6: { ceiling: [0, 1] }, 7: [0, 1] };
    const elevations = Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((t) => [t, 1]));
    const tileset = Sprite.create({ dimensions: { width: 128, height: 16 }, tiles: { width: 16, height: 16, elevations, slopes, oneWay: { 7: 'top' } } });
    const CHARS = { '#': 0, '/': 1, '\\': 2, a: 3, b: 4, v: 5, w: 6, o: 7 };
    const c = makeCanvas(320, 128, 'pentes');
    const cam = Camera.create({ canvas: c, dimensions: { width: 320, height: 128 }, backgroundColor: '#000' });
    // A map from rows of characters (8 rows of 20 cells of 16 pixels), an entity, n frames: the states of the entity
    const level = (rows) => {
        const map = TileMap.create({ tileset, columns: 20, rows: 8 });
        rows.forEach((line, row) => [...line].forEach((ch, column) => { if (ch in CHARS) map.setTile(column, row, CHARS[ch]); }));
        return map;
    };
    const play = async (rows, options, frames, each = null) => {
        const scene = Scene.create();
        const map = level(rows);
        const entity = Entity.create({ sprite: rectSprite(8, 8), physic: true, blockedAt: 1, ...options });
        scene.add(map); scene.add(entity);
        const states = [];
        for (let i = 0; i < frames; i++) {
            each?.(entity, i);
            await frame(cam, () => scene.draw(cam));
            const box = entity.hitBox;
            states.push({ ...box, foot: (box.left + box.right) / 2, grounded: entity.grounded, blocked: entity.blocked });
        }
        scene.remove(entity);
        return { states, entity, map };
    };
    const ground = '####################';
    try {
        // ---- Tileset option
        check('pentes : valeurs invalides refusées', throws(() => Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16, slopes: { 0: [0, 2] } } })).includes('from 0 to 1') &&
            throws(() => Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16, slopes: { 0: [0, 0] } } })).includes('above 0') &&
            throws(() => Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16, slopes: { 0: { floor: [0, 1] } } } })).includes('ceiling') &&
            throws(() => Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16, slopes: { x: [0, 1] } } })).includes('not a tile number') &&
            throws(() => Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16, slopes: [] } })).includes('slopes must be'));
        check('pentes : tileSlope', JSON.stringify(tileset.tileSlope(1)) === '{"kind":"floor","left":0,"right":1}' && JSON.stringify(tileset.tileSlope(5)) === '{"kind":"ceiling","left":1,"right":0}' &&
            tileset.tileSlope(0) === null && tileset.tileSlope(1) !== tileset.tileSlope(1));
        const copy = tileset.tiles;
        copy.slopes[5].ceiling[0] = 0.2;
        check('pentes : tiles copié, export', tileset.tiles.slopes[5].ceiling[0] === 1 && JSON.stringify(tileset.toJSON().tiles.slopes) === JSON.stringify(slopes));
        tileset.name = 'slopes';
        const json = Project.create({ sprites: [tileset, (() => { const p = Sprite.create({ dimensions: { width: 16, height: 16 }, tiles: { width: 16, height: 16 } }); p.name = 'plain'; return p; })()] }).toJSON();
        check('pentes : projet (vide retiré)', JSON.stringify(json.sprites[0].tiles.slopes) === JSON.stringify(slopes) && !('slopes' in json.sprites[1].tiles), JSON.stringify(json.sprites[1].tiles));

        // ---- Walking up a 45° slope onto a plateau: grounded all along, the foot on the line, never stopped
        const up = ['', '', '', '', '', '', '......./##########', ground];
        let { states } = await play(up, { position: { x: 60, y: 104 }, gravity: { y: 1 }, velocity: { x: 2, y: 0 } }, 55);
        const onLine = (st) => st.foot < 112 || st.foot > 128 || Math.abs(st.bottom - (112 - (st.foot - 112))) < EPS;
        check('pentes : monter, pied sur la pente, toujours au sol', states.slice(1).every((st) => st.grounded && !st.blocked.right) && states.every(onLine) &&
            states.some((st) => st.foot > 113 && st.foot < 127), JSON.stringify(states.filter((st) => !onLine(st) || !st.grounded).slice(0, 3)));
        const last = states.at(-1);
        check('pentes : monter, arrive sur le plateau', last.bottom === 96 && last.left > 150, JSON.stringify(last));

        // ---- Walking down: no frame in the air
        ({ states } = await play(up, { position: { x: 150, y: 88 }, gravity: { y: 1 }, velocity: { x: -2, y: 0 } }, 55));
        check('pentes : descendre sans décoller', states.slice(1).every((st) => st.grounded) && states.every(onLine) && states.at(-1).bottom === 112 && states.at(-1).left < 90,
            JSON.stringify(states.filter((st) => !st.grounded || !onLine(st)).slice(0, 3)));

        // ---- A gentle slope on two tiles
        const gentle = ['', '', '', '', '', '', '......ab##########', ground];
        ({ states } = await play(gentle, { position: { x: 60, y: 104 }, gravity: { y: 1 }, velocity: { x: 2, y: 0 } }, 55));
        const onGentle = (st) => st.foot < 96 || st.foot > 128 || Math.abs(st.bottom - (112 - (st.foot - 96) / 2)) < EPS;
        check('pentes : pente douce sur deux tuiles', states.slice(1).every((st) => st.grounded && !st.blocked.right) && states.every(onGentle) && states.at(-1).bottom === 96,
            JSON.stringify(states.filter((st) => !st.grounded || !onGentle(st)).slice(0, 3)));
        ({ states } = await play(gentle, { position: { x: 150, y: 88 }, gravity: { y: 1 }, velocity: { x: -2, y: 0 } }, 55));
        check('pentes : pente douce, descendre', states.slice(1).every((st) => st.grounded) && states.every(onGentle) && states.at(-1).bottom === 112,
            JSON.stringify(states.filter((st) => !st.grounded || !onGentle(st)).slice(0, 3)));

        // ---- The vertical side of a lone triangle is a wall
        const lone = ['', '', '', '', '', '', '......\\.....', ground];
        ({ states } = await play(lone, { position: { x: 70, y: 104 }, gravity: { y: 1 }, velocity: { x: 2, y: 0 } }, 20));
        check('pentes : côté vertical = mur', states.at(-1).right === 96 && states.at(-1).blocked.right && states.at(-1).bottom === 112, JSON.stringify(states.at(-1)));
        // ... and the other side is a slope (◣ going up to the left)
        ({ states } = await play(lone, { position: { x: 130, y: 104 }, gravity: { y: 1 }, velocity: { x: -2, y: 0 } }, 30));
        check('pentes : l\'autre côté se monte', states.some((st) => st.bottom < 108) && states.slice(1).every((st) => st.grounded || st.foot < 96), JSON.stringify(states.slice(-3)));

        // ---- Standing on a slope: it does not slide
        ({ states } = await play(up, { position: { x: 116, y: 100 - 8 }, gravity: { y: 1 } }, 15));
        check('pentes : immobile sur la pente', states.slice(2).every((st) => st.left === 116 && Math.abs(st.bottom - 104) < EPS && st.grounded), JSON.stringify(states.slice(-2)));

        // ---- Landing on a slope (onLand once)
        let landed = 0;
        ({ states } = await play(up, { position: { x: 116, y: 40 }, gravity: { y: 1 }, onLand: () => landed++ }, 25));
        check('pentes : atterrir sur la pente', landed === 1 && Math.abs(states.at(-1).bottom - 104) < EPS && states.at(-1).grounded, JSON.stringify([landed, states.at(-1)]));

        // ---- A slanted ceiling stops the head under its middle
        const ceiling = ['', '', '', '', '.......v', '', '', ground]; // Its line at y 72 under the middle of the entity
        ({ states } = await play(ceiling, { position: { x: 116, y: 104 }, gravity: { y: 1 } }, 30, (e, i) => { if (i === 2) e.jump(9); }));
        const highest = Math.min(...states.map((st) => st.top));
        check('pentes : plafond en pente arrête la tête', Math.abs(highest - 72) < EPS && states.at(-1).bottom === 112, JSON.stringify([highest, states.at(-1)]));
        // Walking under it from its low side: a grounded entity is stopped where its head touches the line
        const low = ['', '', '', '', '', '', '.......v', ground]; // Line from y 112 (x 112) to y 96 (x 128)
        ({ states } = await play(low, { position: { x: 150, y: 104 }, gravity: { y: 1 }, velocity: { x: -2, y: 0 } }, 30));
        const under = (st) => st.foot < 112 || st.foot > 128 || st.top >= 96 + (128 - st.foot) - EPS;
        check('pentes : sous un plafond en pente, arrêté', states.at(-1).left >= 116 && states.at(-1).left <= 118 && states.at(-1).bottom === 112 && states.every(under) &&
            states.at(-1).blocked.left, JSON.stringify(states.slice(-2)));

        // ---- Gravity up: the slanted ceilings are the ground
        const upside = ['####################', '.......w##########', '', '', '', '', '', ''];
        ({ states } = await play(upside, { position: { x: 60, y: 16 }, gravity: { y: -1 }, velocity: { x: 2, y: 0 } }, 55));
        const onCeiling = (st) => st.foot < 112 || st.foot > 128 || Math.abs(st.top - (16 + (st.foot - 112))) < EPS;
        check('pentes : gravité vers le haut', states.slice(1).every((st) => st.grounded && !st.blocked.right) && states.every(onCeiling) && states.at(-1).top === 32,
            JSON.stringify(states.filter((st) => !st.grounded || !onCeiling(st)).slice(0, 3)));

        // ---- The side of the hitbox right at the edge of the next cell, the feet in the ground by a rounding error (left by a
        // knock-back in a game): the next cell is not a wall
        const atEdge = async (rows, position, gravity, vx, error) => (await play(rows, { position, gravity: { y: gravity } }, 30, (e, i) => {
            if (i === 10) { e.position.y += error * gravity; e.velocity = { x: vx, y: 0 }; }
        })).states;
        for (const [name, rows, position, gravity, vx] of [
            ['pente douce vers la droite', gentle, { x: 104, y: 98 }, 1, 2],
            ['pente raide vers la gauche', ['', '', '', '', '', '', '#######\\', ground], { x: 112, y: 92 }, 1, -2],
            ['gravité vers le haut', upside, { x: 120, y: 28 }, -1, 2],
        ]) {
            for (const error of [0, 1e-12, 1e-9]) {
                states = await atEdge(rows, { ...position }, gravity, vx, error);
                check(`pentes : bord de case, erreur d'arrondi ${error} (${name})`, states[9].left === position.x && states.slice(1).every((st) => st.grounded) &&
                    Math.abs(states.at(-1).left - position.x - 20 * vx) < EPS, JSON.stringify([states[9], states.at(-1)]));
            }
        }

        // ---- One-way slope: jumped through from below, stood on, dropped through
        const oneWay = ['', '', '', '', '.......o', '', '', ground];
        let dropAt = -1;
        ({ states } = await play(oneWay, { position: { x: 116, y: 104 }, gravity: { y: 1 }, maxFallSpeed: 6 }, 70, (e, i) => {
            if (i === 2) e.jump(12);
            if (i === 45 && e.grounded) { dropAt = i; e.dropThrough(); }
        }));
        const onIt = states.slice(30, 45);
        check('pentes : sens unique, traversée par dessous et posée dessus', Math.min(...states.map((st) => st.bottom)) < 64 && onIt.every((st) => Math.abs(st.bottom - 72) < EPS && st.grounded),
            JSON.stringify(onIt.slice(-2)));
        check('pentes : sens unique, dropThrough', dropAt === 45 && states.at(-1).bottom === 112, JSON.stringify([dropAt, states.at(-1)]));

        // ---- Top-down (no gravity): sliding along a diagonal, out of the solid part at every frame
        const field = ['', '', '', '', '........../', '', '', ''];
        const outside = (st) => st.right <= 160 || st.left >= 176 || st.bottom <= 64 || st.top >= 80 || st.bottom <= 80 - (Math.min(st.right, 176) - 160) + EPS;
        ({ states } = await play(field, { position: { x: 140, y: 72 }, velocity: { x: 2, y: 0 } }, 40));
        const sliding = states.filter((st, i) => i && st.right > 160 && st.bottom > 64);
        check('pentes : vue de dessus, glisse le long de la diagonale', states.every(outside) && sliding.length > 3 && states.at(-1).left > 176 && states.at(-1).bottom <= 64,
            JSON.stringify(states.filter((st) => !outside(st)).slice(0, 2)));
        const steps = sliding.slice(1).map((st, i) => [st.left - sliding[i].left, st.top - sliding[i].top]);
        check('pentes : vue de dessus, vitesse projetée sur la pente', steps.length > 1 && steps.every(([dx, dy]) => Math.abs(dx - 1) < EPS && Math.abs(dy + 1) < EPS), JSON.stringify(steps.slice(0, 3)));
        ({ states } = await play(field, { position: { x: 166, y: 40 }, velocity: { x: 0, y: 2 } }, 30));
        check('pentes : vue de dessus, en descendant glisse sur le côté', states.every(outside) && states.at(-1).right <= 160 && states.at(-1).top > 72, JSON.stringify(states.slice(-2)));
        ({ states } = await play(field, { position: { x: 190, y: 72 }, velocity: { x: -2, y: 0 } }, 15));
        check('pentes : vue de dessus, côté vertical = mur', states.at(-1).left === 176 && states.at(-1).top === 72 && states.at(-1).blocked.left, JSON.stringify(states.at(-1)));

        // ---- Debug drawing: the slanted line, not the whole cell
        const debugScene = Scene.create();
        debugScene.add(level(['', '', '', '', '', '', '......./', '']));
        Camera._debug.hitboxes = true;
        try {
            await frame(cam, () => debugScene.draw(cam));
            check('pentes : debug dessine la pente', !eq(px(c, 120, 104), BLACK) && eq(px(c, 113, 97), BLACK), `${px(c, 120, 104)} ${px(c, 113, 97)}`);
        } finally {
            Camera._debug.hitboxes = false;
        }
    } finally {
        cam.deleteCamera(cam);
    }
});

// ---------------------------------------------------------------- Save (saved data of the game)
await test('save', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const rejects = (promise) => promise.then(() => '', (e) => e.message);
    const tick = () => sleep(0); // The automatic write is done after the current task
    // A memory storage that logs its writes
    const logged = (inner = Save.memoryStorage()) => {
        const log = [];
        return { log, inner, get: (k) => inner.get(k), set: (k, t) => { log.push('set ' + k); inner.set(k, t); }, remove: (k) => { log.push('remove ' + k); inner.remove(k); } };
    };
    const stored = (storage, key) => { const text = storage.get(key); return text === null ? null : JSON.parse(text); };
    const errors = [];

    check('save : utilisé avant load refusé', !Save.loaded && Save.gameName === null && throws(() => Save.get('a')).includes('Save.load') &&
        throws(() => Save.set('a', 1)).includes('Save.load') && throws(() => Save.slot(1)).includes('Save.load') && throws(() => Save.slots).includes('Save.load') &&
        throws(() => Save.data).includes('Save.load'));
    const invalid = await Promise.all([rejects(Save.load()), rejects(Save.load({})), rejects(Save.load({ name: ' ' })), rejects(Save.load({ name: 'g', size: 1 })),
        rejects(Save.load({ name: 'g', version: 0 })), rejects(Save.load({ name: 'g', version: 1.5 })), rejects(Save.load({ name: 'g', migrate: 'x' })),
        rejects(Save.load({ name: 'g', storage: { get() {} } })), rejects(Save.load({ name: 'g', persist: 'yes' }))]);
    check('save : options invalides refusées', invalid[0].includes('invalid options') && invalid[1].includes('invalid name') && invalid[2].includes('invalid name') &&
        invalid[3].includes('unknown option size') && invalid[4].includes('invalid version') && invalid[5].includes('invalid version') && invalid[6].includes('invalid migrate') &&
        invalid[7].includes('invalid storage') && invalid[8].includes('invalid persist') && !Save.loaded, JSON.stringify(invalid));
    check('save : onError invalide refusé', throws(() => { Save.onError = 'x'; }).includes('onError'));
    Save.onError = (e) => errors.push(e.message);

    // ---- Global data
    let s = logged();
    await Save.load({ name: 'g', storage: s });
    check('save : chargé, vide', Save.loaded && Save.gameName === 'g' && Save.version === 1 && Save.available && JSON.stringify(Save.data) === '{}' &&
        Save.slots.length === 0 && Save.get('a') === undefined && Save.get('a', 5) === 5 && !Save.has('a'));
    const options = { volume: 0.5, keys: ['KeyA'] };
    Save.set('options', options);
    Save.set('name', 'Zoe');
    Save.set('empty', null);
    options.keys.push('KeyB');
    const read = Save.get('options');
    read.volume = 1;
    check('save : valeurs copiées à l’écriture et à la lecture', Save.get('options').keys.length === 1 && Save.get('options').volume === 0.5 && Save.get('empty', 3) === null && Save.has('empty'));
    const data = Save.data; data.name = 'x';
    check('save : data est une copie', Save.get('name') === 'Zoe' && JSON.stringify(Object.keys(Save.data)) === '["options","name","empty"]');
    check('save : écriture groupée, après la tâche en cours', s.log.length === 0);
    await tick();
    check('save : une seule écriture pour plusieurs changements', JSON.stringify(s.log) === '["set g:global"]', JSON.stringify(s.log));
    const rec = stored(s.inner, 'g:global');
    check('save : enregistrement {version, savedAt, data}', rec.version === 1 && Number.isFinite(rec.savedAt) && Math.abs(rec.savedAt - Date.now()) < 5000 &&
        rec.data.name === 'Zoe' && rec.data.options.keys.length === 1, JSON.stringify(rec));
    Save.remove('name'); Save.remove('nothing');
    await Save.flush();
    check('save : remove', !Save.has('name') && !('name' in stored(s.inner, 'g:global').data));
    s.log.length = 0;
    Save.remove('nothing');
    await tick();
    check('save : remove sans valeur, rien écrit', s.log.length === 0);
    const bad = [() => Save.set('f', () => 1), () => Save.set('n', NaN), () => Save.set('i', Infinity), () => Save.set('d', new Date()), () => Save.set('m', new Map()),
        () => Save.set('u', undefined), () => { const o = {}; o.self = o; Save.set('c', o); }, () => Save.set('deep', { list: [1, { f: Symbol('s') }] }),
        () => Save.set('', 1), () => Save.get(3)].map(throws);
    check('save : seulement des valeurs JSON', bad[0].includes('function') && bad[1].includes('NaN') && bad[2].includes('Infinity') && bad[3].includes('Date object') &&
        bad[4].includes('Map object') && bad[5].includes('("u"): undefined cannot be saved') && bad[6].includes('containing itself') && bad[7].includes('("deep").list[1].f') &&
        bad[8].includes('invalid key') && bad[9].includes('invalid key') && !Save.has('f') && !Save.has('deep'), JSON.stringify(bad));
    const shared = { x: 1 };
    Save.set('twice', [shared, shared]);
    check('save : même objet deux fois accepté', JSON.stringify(Save.get('twice')) === '[{"x":1},{"x":1}]');
    Save.clear();
    await Save.flush();
    check('save : clear', JSON.stringify(Save.data) === '{}' && JSON.stringify(stored(s.inner, 'g:global').data) === '{}');

    // ---- best
    check('save : best, plus haut', Save.best('score', 10) && !Save.best('score', 5) && !Save.best('score', 10) && Save.best('score', 12) && Save.get('score') === 12);
    check('save : best, plus bas', Save.best('time', 30, { lower: true }) && Save.best('time', 20, { lower: true }) && !Save.best('time', 25, { lower: true }) && Save.get('time') === 20);
    Save.set('text', 'abc');
    check('save : best remplace une valeur qui n’est pas un nombre', Save.best('text', 1) && Save.get('text') === 1);
    check('save : best, valeur invalide refusée', throws(() => Save.best('score', '3')).includes('Save.best') && throws(() => Save.best('score', NaN)).includes('Save.best'));

    // ---- Slots
    await Save.flush();
    s.log.length = 0;
    const one = Save.slot(1);
    check('save : slot pas encore créé', one === Save.slot(1) && one === Save.slot('1') && one.id === 1 && !one.exists && one.savedAt === null &&
        one.get('level', 0) === 0 && !one.has('level') && JSON.stringify(one.data) === '{}' && Save.slots.length === 0);
    one.remove('level'); one.clear();
    await tick();
    check('save : remove / clear d’un slot vide ne le crée pas', !one.exists && s.log.length === 0);
    check('save : id invalide refusé', throws(() => Save.slot(1.5)).includes('invalid id') && throws(() => Save.slot('')).includes('invalid id') &&
        throws(() => Save.slot(null)).includes('invalid id') && throws(() => one.copyTo({})).includes('invalid id'));
    check('save : set chaîné, slot créé', one.set('level', 3).set('items', ['key']) === one && one.exists && one.savedAt instanceof Date && one.get('level') === 3);
    const items = one.get('items'); items.push('sword');
    check('save : slot, copie à la lecture', one.get('items').length === 1 && one.data.items.length === 1);
    Save.slot('auto').set('x', 1);
    await tick();
    check('save : slots écrits avec l’index', JSON.stringify(stored(s.inner, 'g:index')) === '[1,"auto"]' && stored(s.inner, 'g:slot:1').data.level === 3 &&
        stored(s.inner, 'g:slot:auto').data.x === 1 && !s.log.includes('set g:global'), JSON.stringify(s.log));
    check('save : Save.slots', JSON.stringify(Save.slots.map((x) => x.id)) === '[1,"auto"]' && Save.slots.every((x) => x.savedAt instanceof Date));
    check('save : données globales séparées des slots', !Save.has('level') && !one.has('score'));
    const two = one.copyTo(2);
    one.set('level', 4);
    check('save : copyTo, copie indépendante', two === Save.slot(2) && two.get('level') === 3 && two.get('items').length === 1 && one.copyTo(1) === one);
    Save.slot(7).copyTo(8);
    check('save : copyTo depuis un slot vide', Save.slot(8).exists && JSON.stringify(Save.slot(8).data) === '{}' && !Save.slot(7).exists);
    Save.slot(8).delete();
    Save.slot('auto').delete();
    Save.slot('none').delete();
    await Save.flush();
    check('save : delete', !Save.slot('auto').exists && s.inner.get('g:slot:auto') === null && JSON.stringify(stored(s.inner, 'g:index')) === '[1,2]' &&
        s.log.includes('remove g:slot:auto'), JSON.stringify(s.log));
    two.clear();
    await Save.flush();
    check('save : clear d’un slot, il existe encore', two.exists && JSON.stringify(stored(s.inner, 'g:slot:2').data) === '{}' && JSON.stringify(stored(s.inner, 'g:index')) === '[1,2]');
    two.set('level', 1);

    // ---- Load again: the pending changes are written first, ids kept as given
    Save.set('pending', true);
    Save.slot('named').set('y', 2);
    await Save.load({ name: 'g', storage: s });
    check('save : rechargé, changements en attente écrits avant', Save.get('pending') === true && Save.get('score') === 12 && Save.slot(1).get('level') === 4 &&
        Save.slot('named').get('y') === 2 && JSON.stringify(Save.slots.map((x) => x.id)) === '[1,2,"named"]' && Save.slot(1).id === 1 && Save.slot('1') === Save.slot(1));
    check('save : nouveaux objets Slot après un rechargement', Save.slot(1) !== one);
    check('save : savedAt relu', Save.slot(1).savedAt.getTime() === stored(s.inner, 'g:slot:1').savedAt);
    s.log.length = 0;
    await tick();
    check('save : rien réécrit après un chargement normal', s.log.length === 0, JSON.stringify(s.log));
    await Save.load({ name: 'other', storage: s });
    check('save : autre nom, autres données', !Save.has('score') && Save.slots.length === 0 && Save.gameName === 'other');

    // ---- Versions: migrate, newer saves, broken saves
    const old = Save.memoryStorage();
    old.set('m:global', JSON.stringify({ version: 1, savedAt: 1000, data: { music: 1 } }));
    old.set('m:index', JSON.stringify([1, 'b']));
    old.set('m:slot:1', JSON.stringify({ version: 1, savedAt: 2000, data: { lvl: 2 } }));
    old.set('m:slot:b', JSON.stringify({ version: 2, savedAt: 3000, data: { lvl: 5 } }));
    const calls = [];
    await Save.load({ name: 'm', storage: old, version: 2, migrate: (d, from, slot) => { calls.push([from, slot]); return { ...d, from }; } });
    check('save : migrate appelé pour les données plus anciennes', JSON.stringify(calls) === '[[1,null],[1,1]]' && Save.get('from') === 1 && Save.slot(1).get('from') === 1 &&
        Save.slot('b').get('lvl') === 5 && !Save.slot('b').has('from') && Save.slot(1).savedAt.getTime() === 2000, JSON.stringify(calls));
    await Save.flush();
    check('save : données migrées réécrites avec la version actuelle', stored(old, 'm:global').version === 2 && stored(old, 'm:global').data.from === 1 &&
        stored(old, 'm:slot:1').version === 2 && stored(old, 'm:global').savedAt === 1000);
    await Save.load({ name: 'm', storage: old, version: 3 });
    await Save.flush();
    check('save : sans migrate, données gardées telles quelles', Save.get('music') === 1 && Save.slot('b').get('lvl') === 5 && stored(old, 'm:slot:b').version === 3);

    errors.length = 0;
    const newer = stored(old, 'm:global');
    const newerText = old.get('m:global');
    await Save.load({ name: 'm', storage: old, version: 2 });
    await Save.flush();
    check('save : sauvegarde plus récente gardée à part, pas écrasée', !Save.has('music') && !Save.slot(1).exists && old.get('m:global:backup') === newerText &&
        old.get('m:global') === newerText && old.get('m:slot:1:backup') !== null && errors.some((m) => m.includes('newer version')) && newer.version === 3, JSON.stringify(errors));
    check('save : index réécrit sans les slots illisibles', JSON.stringify(stored(old, 'm:index')) === '[]');

    errors.length = 0;
    const broken = Save.memoryStorage();
    broken.set('b:global', '{oops');
    broken.set('b:index', JSON.stringify([1, 2, 3, 4, 5, 6, 2.5, '', null]));
    broken.set('b:slot:1', JSON.stringify({ a: 1 }));
    broken.set('b:slot:2', JSON.stringify({ version: 1, data: [1] }));
    broken.set('b:slot:3', JSON.stringify({ version: 1, data: { ok: true } }));
    broken.set('b:slot:4', JSON.stringify({ version: 1, data: { m: 1 } }));
    broken.set('b:slot:5', JSON.stringify({ version: 1, data: { m: 1 } }));
    let migrations = 0;
    await Save.load({ name: 'b', storage: broken, version: 2, migrate: (d, from, slot) => {
        migrations++;
        if (slot === 4) throw new Error('no way');
        if (slot === 5) return [1];
        return d;
    } });
    await Save.flush();
    check('save : sauvegardes cassées gardées à part', broken.get('b:global:backup') === '{oops' && broken.get('b:slot:1:backup') !== null &&
        broken.get('b:slot:2:backup') !== null && broken.get('b:slot:4:backup') !== null && broken.get('b:slot:5:backup') !== null &&
        JSON.stringify(Save.slots.map((x) => x.id)) === '[3]' && Save.slot(3).get('ok') === true && Save.slot(3).savedAt === null && migrations === 3 &&
        JSON.stringify(stored(broken, 'b:index')) === '[3]', JSON.stringify(Save.slots));
    check('save : erreurs signalées', errors.some((m) => m.includes('not readable')) && errors.some((m) => m.includes('not a save of JSGE')) &&
        errors.some((m) => m.includes('could not be migrated (no way)')) && errors.some((m) => m.includes('migrate must return')), JSON.stringify(errors));
    broken.set('b:index', 'nope');
    errors.length = 0;
    await Save.load({ name: 'b', storage: broken, version: 2 });
    check('save : index illisible, signalé', Save.slots.length === 0 && errors.some((m) => m.includes('list of the slots')), JSON.stringify(errors));

    // ---- Storage errors never stop the game
    errors.length = 0;
    let full = true;
    const failing = logged();
    const setInner = failing.set;
    failing.set = (k, t) => { if (full) throw new Error('quota'); setInner(k, t); };
    await Save.load({ name: 'f', storage: failing });
    Save.set('a', 1);
    await Save.flush();
    check('save : écriture impossible, onError, données en mémoire', Save.get('a') === 1 && errors.some((m) => m.includes('"f:global"') && m.includes('quota')) &&
        failing.inner.get('f:global') === null, JSON.stringify(errors));
    full = false;
    Save.slot(1).set('b', 2);
    await Save.flush();
    check('save : réessayé avec le changement suivant', stored(failing.inner, 'f:global').data.a === 1 && stored(failing.inner, 'f:slot:1').data.b === 2);
    errors.length = 0;
    await Save.load({ name: 'r', storage: { get: () => { throw new Error('denied'); }, set() {}, remove() {} } });
    check('save : lecture impossible, le jeu démarre sans', Save.loaded && Save.slots.length === 0 && errors.some((m) => m.includes('cannot be read (denied)')), JSON.stringify(errors));
    Save.onError = () => { throw new Error('bad handler'); };
    const consoleError = console.error;
    let logged2 = 0;
    console.error = () => logged2++;
    await Save.load({ name: 'r', storage: { get: () => { throw new Error('denied'); }, set() {}, remove() {} } });
    console.error = consoleError;
    check('save : erreur de onError attrapée', Save.loaded && logged2 > 0);
    Save.onError = null;
    const warn = console.warn;
    const warned = [];
    console.warn = (m) => warned.push(m);
    await Save.load({ name: 'r', storage: { get: () => { throw new Error('denied'); }, set() {}, remove() {} } });
    console.warn = warn;
    check('save : sans onError, un avertissement', warned.some((m) => String(m).startsWith('[JSGE] Save:')), JSON.stringify(warned));
    Save.onError = (e) => errors.push(e.message);

    // ---- Async storage (native storage of a mobile app)
    const map = new Map();
    const slow = { get: async (k) => { await sleep(2); return map.get(k) ?? null; }, set: async (k, t) => { await sleep(2); map.set(k, t); }, remove: async (k) => { await sleep(2); map.delete(k); } };
    await Save.load({ name: 'a', storage: slow });
    Save.slot(1).set('l', 1);
    Save.set('g', 1);
    Save.slot(1).delete();
    Save.slot(1).set('l', 2);
    await Save.flush();
    await Save.load({ name: 'a', storage: slow });
    check('save : adaptateur asynchrone, écritures dans l’ordre', Save.slot(1).get('l') === 2 && Save.get('g') === 1 && JSON.stringify(Save.slots.map((x) => x.id)) === '[1]');

    // ---- localStorage by default
    const name = 'jsge-test-' + Date.now();
    errors.length = 0;
    await Save.load({ name });
    Save.set('hi', 'there');
    Save.slot(1).set('l', 1);
    await Save.flush();
    const local = JSON.parse(localStorage.getItem(name + ':global'));
    await Save.load({ name });
    check('save : localStorage par défaut', Save.available && local?.data?.hi === 'there' && Save.get('hi') === 'there' && Save.slot(1).get('l') === 1 && errors.length === 0,
        JSON.stringify([local, errors]));
    Save.slot(1).delete();
    Save.clear();
    await Save.flush();
    for (const key of [':global', ':index', ':slot:1']) localStorage.removeItem(name + key);
    Save.onError = null;
});

await test('parallax', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const red = () => rectSprite(10, 10, 'red');
    // ---- Options, export, clone
    const el = GameElement.create({ sprite: red(), parallax: 0.5, repeat: 'x' });
    check('parallax : option nombre -> {x, y}', JSON.stringify(el.parallax) === '{"x":0.5,"y":0.5}' && el.repeat === 'x');
    el.parallax = { x: 0, y: 1 };
    check('parallax : {x, y}, getter copie', JSON.stringify(el.parallax) === '{"x":0,"y":1}' && (el.parallax.x = 3, el.parallax.x === 0));
    check('parallax : vérifié', throws(() => { el.parallax = -1; }).includes('parallax') && throws(() => { el.parallax = { x: 1 }; }).includes('parallax') &&
        throws(() => { el.repeat = 'z'; }).includes('repeat') && throws(() => Entity.create({ sprite: red(), parallax: 'a' })).includes('parallax'));
    const ent = Entity.create({ sprite: red(), parallax: 0.3 });
    const map = TileMap.create({ tileset: Sprite.create({ dimensions: { width: 10, height: 10 }, tiles: { width: 10, height: 10 } }), columns: 2, rows: 2, parallax: { x: 0.2, y: 0 } });
    check('parallax : toJSON', JSON.stringify(el.toJSON().parallax) === '{"x":0,"y":1}' && el.toJSON().repeat === 'x' && ent.toJSON().parallax === 0.3 &&
        JSON.stringify(map.toJSON().parallax) === '{"x":0.2,"y":0}' && GameElement.create({ sprite: red() }).toJSON().parallax === 1 && GameElement.create({ sprite: red() }).toJSON().repeat === null,
        JSON.stringify([el.toJSON(), ent.toJSON().parallax, map.toJSON().parallax]));
    check('parallax : clone', JSON.stringify(el.clone().parallax) === '{"x":0,"y":1}' && el.clone().repeat === 'x' && ent.clone().parallax.x === 0.3);

    // ---- Drawing: moved by (1 - parallax) * scroll
    const c = makeCanvas(100, 50, 'parallax : dessin');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 50 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const sky = GameElement.create({ sprite: red(), position: { x: 20, y: 10 }, parallax: 0, elevation: 0 });
    const hills = GameElement.create({ sprite: red(), position: { x: 60, y: 10 }, parallax: 0.5, elevation: 0 });
    const ground = GameElement.create({ sprite: red(), position: { x: 60, y: 30 }, elevation: 0 });
    scene.add(sky); scene.add(hills); scene.add(ground);
    const draw = () => frame(cam, () => scene.draw(cam));
    cam.scrollX(40);
    await draw();
    check('parallax : 0 ne bouge pas', eq(px(c, 21, 11), RED) && eq(px(c, 29, 19), RED) && eq(px(c, 31, 11), BLACK), `${px(c, 21, 11)}`);
    check('parallax : 0.5 à mi-vitesse', eq(px(c, 41, 11), RED) && eq(px(c, 39, 11), BLACK) && eq(px(c, 51, 11), BLACK), `${px(c, 41, 11)}`);
    check('parallax : 1 avec le monde', eq(px(c, 21, 31), RED) && eq(px(c, 31, 31), BLACK));
    cam.scrollX(1000);
    await draw();
    check('parallax : 0 reste dans la vue (culling décalé)', eq(px(c, 21, 11), RED) && eq(px(c, 21, 31), BLACK));
    const fore = GameElement.create({ sprite: red(), position: { x: 140, y: 30 }, parallax: 2, elevation: 0 });
    scene.add(fore);
    cam.scrollX(0, 'absolute'); cam.scrollX(60);
    await draw();
    check('parallax : 2, premier plan plus rapide', eq(px(c, 21, 31), RED) && eq(px(c, 19, 31), BLACK) && eq(px(c, 81, 31), BLACK) && eq(px(c, 1, 31), RED), `${px(c, 21, 31)} ${px(c, 81, 31)}`);
    scene.remove(fore);

    // ---- Zoom: a parallax 0 decor zoomed around the center of the camera
    const cz = makeCanvas(100, 50, 'parallax : zoom');
    const camZ = Camera.create({ canvas: cz, dimensions: { width: 100, height: 50 }, backgroundColor: '#000', zoom: 2 });
    const zScene = Scene.create();
    zScene.add(GameElement.create({ sprite: red(), position: { x: 45, y: 20 }, parallax: 0, elevation: 0 }));
    await frame(camZ, () => zScene.draw(camZ));
    check('parallax : 0 zoomé autour du centre', eq(px(cz, 41, 16), RED) && eq(px(cz, 58, 33), RED) && eq(px(cz, 38, 25), BLACK) && eq(px(cz, 62, 25), BLACK),
        `${px(cz, 41, 16)} ${px(cz, 58, 33)} ${px(cz, 38, 25)}`);
    camZ.scrollX(300);
    await frame(camZ, () => zScene.draw(camZ));
    check('parallax : 0 zoomé, ne bouge pas au scroll', eq(px(cz, 41, 16), RED) && eq(px(cz, 38, 25), BLACK));

    // ---- Repeat
    const cr = makeCanvas(100, 50, 'parallax : repeat');
    const camR = Camera.create({ canvas: cr, dimensions: { width: 100, height: 50 }, backgroundColor: '#000' });
    const rScene = Scene.create();
    const band = GameElement.create({ sprite: rectSprite(20, 10, 'red', 'blue'), position: { x: 5, y: 10 }, parallax: 0.5, repeat: 'x', angle: 90 });
    rScene.add(band);
    camR.scrollX(1000); camR.scrollY(3);
    await frame(camR, () => rScene.draw(camR));
    // Moved by 500 in x (multiple of 20: same pattern as without scroll), 1.5 rounded to 2 in y: band from y 9 to 18
    check('repeat x : bande sur toute la largeur, sans rotation', eq(px(cr, 6, 9), RED) && eq(px(cr, 16, 9), BLUE) && eq(px(cr, 2, 9), BLUE) && eq(px(cr, 86, 17), RED) && eq(px(cr, 99, 9), BLUE) &&
        eq(px(cr, 50, 6), BLACK) && eq(px(cr, 50, 19), BLACK), `${px(cr, 6, 9)} ${px(cr, 2, 9)} ${px(cr, 50, 19)} ${px(cr, 50, 6)}`);
    band.repeat = 'both';
    await frame(camR, () => rScene.draw(camR));
    check('repeat both : toute la vue', eq(px(cr, 6, 1), RED) && eq(px(cr, 16, 48), BLUE) && eq(px(cr, 90, 30), RED), `${px(cr, 6, 1)} ${px(cr, 16, 48)}`);
    band.repeat = 'y'; band.rotate(0, { relative: false }); camR.scrollX(0, 'absolute');
    await frame(camR, () => rScene.draw(camR));
    check('repeat y : colonne', eq(px(cr, 6, 1), RED) && eq(px(cr, 6, 48), RED) && eq(px(cr, 30, 30), BLACK), `${px(cr, 6, 1)} ${px(cr, 30, 30)}`);

    // ---- Tile map with a parallax: cells in view moved
    const tiles = Sprite.create({ dimensions: { width: 10, height: 10 }, tiles: { width: 10, height: 10 } });
    tiles.ctx.fillStyle = '#f00'; tiles.ctx.fillRect(0, 0, 10, 10);
    const back = TileMap.create({ tileset: tiles, columns: 3, rows: 1, parallax: 0, position: { x: 0, y: 30 } });
    back.fill(0);
    const ct = makeCanvas(100, 50, 'parallax : tilemap');
    const camT = Camera.create({ canvas: ct, dimensions: { width: 100, height: 50 }, backgroundColor: '#000' });
    const tScene = Scene.create(); tScene.add(back);
    camT.scrollX(500);
    await frame(camT, () => tScene.draw(camT));
    check('parallax : tilemap dessinée et décalée', eq(px(ct, 1, 31), RED) && eq(px(ct, 29, 39), RED) && eq(px(ct, 31, 31), BLACK), `${px(ct, 1, 31)} ${px(ct, 31, 31)}`);

    // ---- Decors: no blocking, no gravity, no collision
    const cp = makeCanvas(100, 50, 'parallax : décor');
    const camP = Camera.create({ canvas: cp, dimensions: { width: 100, height: 50 }, backgroundColor: '#000' });
    const pScene = Scene.create();
    const floor = GameElement.create({ sprite: rectSprite(100, 10, 'red'), position: { x: 0, y: 40 }, parallax: 0.5 });
    const coin = GameElement.create({ sprite: red(), position: { x: 50, y: 0 }, group: 'coin', repeat: 'x' });
    const blocker = TileMap.create({ tileset: tiles, columns: 10, rows: 1, parallax: 0.9, position: { x: 0, y: 45 } });
    blocker.fill(0);
    pScene.add(floor); pScene.add(coin); pScene.add(blocker);
    const hits = [];
    const hero = Entity.create({ sprite: rectSprite(8, 8, 'blue'), physic: true, blockedAt: 1, position: { x: 50, y: 0 }, gravity: { y: 2 }, collidesWith: ['coin'], onCollision: () => hits.push(1) });
    const cloud = Entity.create({ sprite: rectSprite(8, 8, 'blue'), physic: true, blockedAt: 1, position: { x: 50, y: 0 }, gravity: { y: 2 }, parallax: 0.5 });
    pScene.add(hero); pScene.add(cloud);
    for (let i = 0; i < 12; i++) await frame(camP, () => pScene.draw(camP));
    check('parallax : élément / tilemap décor ne bloquent pas', hero.position.y > 50 && !hero.grounded, JSON.stringify(hero.position));
    check('repeat : pas de collision de groupe', hits.length === 0);
    check('parallax : entité décor sans gravité', cloud.position.y === 0 && !cloud.grounded, JSON.stringify(cloud.position));
    check('parallax : décors hors des obstacles', !camP._obstacles?.includes?.(floor) && !camP._obstacles?.includes?.(blocker));
});

// ---------------------------------------------------------------- Path: the object, and the entities following it
await test('path', async () => {
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
    const at = (p, x, y, e = 1e-6) => near(p.x, x, e) && near(p.y, y, e);

    // ---- Geometry
    const corner = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }];
    const open = Path.create({ name: 'open', points: corner });
    const middle = open.pointAt(120);
    check('path : longueur', open.length === 150);
    check('path : pointAt et angle', at(middle, 100, 20) && near(middle.angle, 90) && near(open.pointAt(100).angle, 90) && open.pointAt(99).angle === 0, JSON.stringify(middle));
    check('path : pointAt limité aux extrémités', at(open.pointAt(-5), 0, 0) && at(open.pointAt(999), 100, 50));
    const close = open.nearest({ x: 110, y: 30 });
    check('path : nearest', at(close, 100, 30) && near(close.distance, 130) && near(close.gap, 10) && !('index' in close), JSON.stringify(close));
    const closed = Path.create({ points: [...corner, { x: 0, y: 50 }], closed: true });
    check('path : fermé, longueur et tours', closed.length === 300 && at(closed.pointAt(275), 0, 25) && at(closed.pointAt(310), 10, 0) && at(closed.pointAt(-10), 0, 10));
    const byHand = Path.create({ points: [...corner, { x: 0, y: 50 }, { x: 0, y: 0 }], closed: true });
    check('path : fermé à la main, pas de segment nul', byHand.length === 300 && byHand._line.points.length === 5);
    const bend = [{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 0 }, { x: 150, y: 40 }];
    const smooth = Path.create({ points: bend, smooth: true });
    check('path : courbe passant par les points', bend.every((p) => smooth.nearest(p).gap < 1e-6) && smooth.length > Path.create({ points: bend }).length &&
        smooth._line.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
    const turn = (path) => { // Biggest change of direction between two segments of the line
        const l = path._line.points;
        let max = 0;
        for (let i = 2; i < l.length; i++) {
            const a = Math.atan2(l[i - 1].y - l[i - 2].y, l[i - 1].x - l[i - 2].x), b = Math.atan2(l[i].y - l[i - 1].y, l[i].x - l[i - 1].x);
            max = Math.max(max, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))));
        }
        return max * 180 / Math.PI;
    };
    check('path : courbe sans angle vif', turn(smooth) < 30 && turn(Path.create({ points: bend })) > 60, String(turn(smooth)));
    const ring = Path.create({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], smooth: true, closed: true });
    check('path : courbe fermée', at(ring._line.points.at(-1), 0, 0) && ring.length > 400 && turn(ring) < 30, String(ring.length));
    const still = Path.create({ points: [{ x: 5, y: 5 }, { x: 5, y: 5 }], smooth: true, closed: true });
    check('path : longueur nulle', still.length === 0 && at(still.pointAt(10), 5, 5) && still.nearest({ x: 5, y: 8 }).gap === 3);
    const points = open.points; points[0].x = 999;
    check('path : points copiés, recalculés quand ils changent', open.points[0].x === 0 && (() => {
        const p = Path.create({ points: corner }); p.length; p.points = [{ x: 0, y: 0 }, { x: 0, y: 7 }]; return p.length === 7; })());
    check('path : validé', throws(() => Path.create({ points: [{ x: 0, y: 0 }] })) && throws(() => Path.create({ points: [{ x: 0, y: 0 }, { x: NaN, y: 0 }] })) &&
        throws(() => Path.create({ closed: 1 })) && throws(() => Path.create({ smooth: 1 })) && throws(() => open.pointAt('a')) && throws(() => open.nearest(null)));
    const copy = open.clone({ name: 'copy' }, [{ kind: 'rail' }]);
    check('path : clone et export', copy.length === 150 && copy.kind === 'rail' && JSON.stringify(copy.toJSON()) ===
        JSON.stringify({ name: 'copy', points: corner, closed: false, smooth: false, assigns: { kind: 'rail' } }), JSON.stringify(copy.toJSON()));
    check('path : exporté par le module', JSGE.Path === Path);

    // ---- Following
    const c = makeCanvas(200, 100, 'path');
    const cam = Camera.create({ canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const box = rectSprite(10, 10, 'blue');
    const center = (e) => ({ x: e.position.x + 5, y: e.position.y + 5 });
    const put = (x, y, options = {}) => { const e = Entity.create({ sprite: box, position: { x: x - 5, y: y - 5 }, ...options }); scene.add(e); return e; };
    const run = async (n = 1) => { for (let i = 0; i < n; i++) await frame(cam, () => scene.draw(cam)); };
    const line = Path.create({ name: 'line', points: [{ x: 20, y: 20 }, { x: 60, y: 20 }] });
    scene.add(line);
    await run();
    check('path : rien de dessiné en jeu', eq(px(c, 40, 20), BLACK));
    Camera._debug.hitboxes = true;
    await run();
    const debug = px(c, 40, 20).some((v, i) => v !== BLACK[i]) || px(c, 40, 19).some((v, i) => v !== BLACK[i]);
    Camera._debug.hitboxes = false;
    check('path : dessiné en debug', debug);

    let ends = 0;
    const once = put(20, 20), loop = put(20, 20), pong = put(20, 20);
    once.followPath(line, { speed: 10, onArrive: () => ends++ });
    loop.path = { to: line, speed: 10, mode: 'loop' };
    pong.followPath(line, { speed: 10, mode: 'pingpong' });
    check('followPath Path : points restants avant le départ', once.followedPath.length === 2 && once.followedPath[1].x === 60);
    await run(3);
    check('followPath Path : avance', at(center(once), 50, 20) && once.pathDirection.x === 1);
    await run(4); // End after 4 updates, then 3 more
    check('mode once : arrêt, onArrive une fois', at(center(once), 60, 20) && ends === 1 && once.path === null && once.followedPath === null);
    check('mode loop : retour direct au départ', at(center(loop), 30, 20), JSON.stringify(center(loop)));
    check('mode pingpong : demi-tour', at(center(pong), 30, 20) && pong.pathDirection.x === -1, JSON.stringify(center(pong)));
    await run(3);
    check('mode pingpong : repart', at(center(pong), 40, 20) && pong.pathDirection.x === 1, JSON.stringify(center(pong)));
    [once, loop, pong].forEach((e) => e.destroy());

    // onArrive of the entity: at each end, after the one given with the way; also without a Path
    const calls = [];
    const courier = put(20, 20, { onArrive: (e) => calls.push(e === courier ? 'entity' : '?'), path: { to: line, speed: 40, mode: 'pingpong', onArrive: () => calls.push('way') } });
    await run(3); // Reached (1), then turned back (2), then turned back again (3)
    check('onArrive : de l\'entité, à chaque bout, après celui du trajet', calls.join() === 'way,entity,way,entity', calls.join());
    const second = courier.clone();
    check('onArrive : copié par clone', second.onArrive === courier.onArrive);
    calls.length = 0;
    courier.followPath([{ x: 60, y: 20 }], { speed: 100 });
    await run(2);
    check('onArrive : pour une liste de points', calls.join() === 'entity', calls.join());
    calls.length = 0;
    courier.followPath(line, { speed: 100, onArrive: (e) => e.destroy() });
    await run(2);
    check('onArrive : pas appelé une fois détruite', calls.length === 0, calls.join());
    check('onArrive : validé', throws(() => Entity.create({ sprite: box, onArrive: 'end' })) && Entity.create({ sprite: box }).onArrive === null);

    // faces: the sprite turned toward its moves, from the first one, whatever its flip before
    const u = Path.create({ points: [{ x: 60, y: 20 }, { x: 60, y: 60 }, { x: 20, y: 60 }] });
    const fish = put(10, 10, { flippedX: true, flippedY: true, path: { to: u, speed: 20, mode: 'pingpong', faces: { horizontal: 'right' } } });
    const flips = [];
    for (let i = 0; i < 12; i++) { await run(); flips.push([fish.pathDirection.x, fish.flippedX]); }
    check('faces : regarde du côté de son déplacement', flips[0][0] > 0 && flips[0][1] === false && flips.some(([x]) => x < -0.05) &&
        flips.every(([x, flipped]) => Math.abs(x) <= 0.05 || flipped === x < 0) && fish.flippedY, JSON.stringify(flips));
    const drop = put(40, 10, { flippedX: true });
    const face = async (faces, to) => { drop.position = { x: 35, y: 35 }; drop.followPath([to], { speed: 1, faces }); await run(); return `${drop.flippedX},${drop.flippedY}`; };
    const left = { x: 10, y: 40 }, down = { x: 40, y: 80 }, up = { x: 40, y: 10 };
    const seenFaces = [await face({ horizontal: 'left' }, left), await face({ horizontal: 'right', vertical: 'up' }, down), await face({ horizontal: false, vertical: 'up' }, up),
        await face({ vertical: 'down' }, up), await face(null, left)];
    check('faces : gauche, haut, bas, axe laissé', seenFaces.join(' ') === 'false,false false,true false,false false,true false,true', seenFaces.join(' '));
    drop.followPath(line, { faces: { horizontal: 'left', vertical: null } });
    check('faces : lu, copié, validé', JSON.stringify(drop.path.faces) === '{"horizontal":"left"}' && JSON.stringify(drop.clone().path.faces) === '{"horizontal":"left"}' &&
        throws(() => drop.followPath(line, { faces: 'left' })) && throws(() => drop.followPath(line, { faces: { horizontal: 'up' } })) && throws(() => drop.followPath(line, { faces: { x: 'left' } })));
    fish.destroy(); drop.destroy();

    // Closed loop, faster than its length: never stuck
    const square = Path.create({ points: [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }], closed: true });
    const fast = put(10, 10);
    let turns = 0;
    fast.followPath(square, { speed: 95, mode: 'loop', onArrive: () => turns++ });
    await run();
    check('boucle fermée : plusieurs tours dans une frame', turns === 2 && at(center(fast), 20, 15), `${turns} ${JSON.stringify(center(fast))}`);
    fast.followPath(still, { mode: 'loop' });
    await run(60);
    check('longueur nulle en boucle : pas de blocage', at(center(fast), 5, 5, 0.01));
    fast.destroy();

    // Joining: the nearest point of the path; relative: the path starts at the entity (its position at the first update)
    const joining = put(40, 30), wave = put(0, 0);
    joining.followPath(line, { speed: 10 });
    wave.followPath(line, { speed: 10, relative: true });
    wave.position = { x: 95, y: 45 };
    await run();
    check('followPath Path : rejoint le point le plus proche', at(center(joining), 40, 20), JSON.stringify(center(joining)));
    check('relative : part de l\'entité', at(center(wave), 110, 50), JSON.stringify(center(wave)));
    await run(4);
    check('relative : arrivée décalée', at(center(wave), 140, 50) && at(center(joining), 60, 20), JSON.stringify(center(wave)));
    joining.destroy(); wave.destroy();

    // Wait at the ends, in game time (stopped by the pause)
    const lift = put(20, 20);
    lift.followPath(line, { speed: 40, mode: 'pingpong', wait: 0.1 });
    await run(2); // Reached, then the wait starts
    const start = Time.now;
    check('wait : attend au bout', at(center(lift), 60, 20) && lift.pathDirection === null && lift.path !== null);
    Time.pause();
    await run(12);
    Time.resume();
    check('wait : arrêté par la pause', at(center(lift), 60, 20));
    let waited = 0;
    while (center(lift).x === 60 && waited < 40) { await run(); waited++; }
    check('wait : repart après le délai', at(center(lift), 20, 20) && Time.now - start >= 0.1 - 1e-6 && Time.now - start < 0.15, `${Time.now - start}`);
    lift.destroy();

    // Walking with a gravity: the points are under / above the ground, only x is followed
    const floor = GameElement.create({ sprite: rectSprite(200, 10, 'red'), position: { x: 0, y: 80 }, elevation: 1 });
    scene.add(floor);
    const patrol = Path.create({ points: [{ x: 50, y: 60 }, { x: 90, y: 95 }] });
    const slime = put(50, 75, { physic: true, blockedAt: 1, gravity: { y: 0.5 } });
    slime.followPath(patrol, { speed: 10, mode: 'pingpong' });
    const seen = [];
    for (let i = 0; i < 9; i++) { await run(); seen.push(Math.round(center(slime).x)); }
    check('gravité : patrouille au sol', Math.max(...seen) === 90 && seen[7] === 50 && seen[8] === 60 && near(slime.position.y, 70) && slime.grounded, seen.join());
    slime.destroy();

    // Platform carrying a rider
    const rail = Path.create({ points: [{ x: 50, y: 60 }, { x: 90, y: 40 }] });
    const plank = put(50, 60, { elevation: 1 });
    const rider = put(50, 50, { physic: true, blockedAt: 1, gravity: { y: 0.5 } });
    await run(3);
    plank.followPath(rail, { speed: 4, mode: 'pingpong' });
    let off = 0;
    for (let i = 0; i < 25; i++) { await run(); off = Math.max(off, Math.abs(rider.position.x - plank.position.x), Math.abs(rider.position.y + 10 - plank.position.y)); }
    check('plateforme : le passager suit l\'aller et le retour', off < 0.01 && rider.standingOn === plank, String(off));
    plank.destroy(); rider.destroy();

    // Property, stop, errors, clone
    const guard = put(20, 20, { path: { to: line, speed: 3, mode: 'loop', wait: 1, relative: true } });
    const twin = guard.clone();
    check('path : propriété', guard.path.to === line && guard.path.speed === 3 && guard.path.mode === 'loop' && guard.path.wait === 1 && guard.path.relative);
    check('path : clone suit le même tracé', twin.path.to === line && twin.path.speed === 3 && twin.path.relative);
    guard.path = null;
    guard.followPath([{ x: 1, y: 1 }]);
    check('path : null pour une liste de points', guard.path === null && guard.followedPath.length === 1);
    check('followPath Path : validé', throws(() => guard.followPath(line, { mode: 'back' })) && throws(() => guard.followPath(line, { wait: -1 })) &&
        throws(() => guard.followPath(line, { relative: 1 })) && throws(() => guard.followPath([{ x: 1, y: 1 }], { mode: 'loop' })) && throws(() => { guard.path = { to: 'line' }; }) &&
        throws(() => { guard.path = { to: line, foo: 1 }; }));
    cam.deleteCamera(cam);

    // ---- Project: by the name of the path, whatever the order of the objects; templates
    const json = {
        format: 'jsge', version: 1, sprites: [{ name: 'box', dimensions: { width: 10, height: 10 } }], cameras: [],
        templates: [{ name: 'ship', type: 'Entity', sprite: 'box', path: { to: 'rail', speed: 4, relative: true } }],
        scenes: [{ name: 'level', objects: [
            { type: 'Entity', zOrder: 0, name: 'plank', sprite: 'box', path: { to: 'rail', speed: 2, mode: 'pingpong', wait: 0.5 }, onArrive: 'lift.turn' },
            { type: 'Entity', zOrder: 0, name: 'slow', sprite: 'box', path: { to: 'rail', faces: { vertical: 'up' } } },
            { type: 'Entity', zOrder: 0, name: 'ship1', template: 'ship', position: { x: 50, y: 0 } },
            { type: 'Entity', zOrder: 0, name: 'ship2', template: 'ship', path: null },
            { type: 'Path', zOrder: 0, name: 'rail', points: corner, smooth: true },
        ] }],
    };
    const handlers = { 'lift.turn': () => {} };
    const project = await Project.load(structuredClone(json), { handlers });
    const level = project.scene('level');
    const loadedRail = level.get('rail');
    check('projet : tracé chargé', loadedRail instanceof Path && loadedRail.smooth && loadedRail.points.length === 3);
    check('projet : entité liée à son tracé', level.get('plank').path.to === loadedRail && level.get('plank').path.mode === 'pingpong' && level.get('plank').path.wait === 0.5);
    check('projet : tracé par le modèle', level.get('ship1').path.to === loadedRail && level.get('ship1').path.relative && level.get('ship2').path === null);
    const spawned = project.fromTemplate('ship', { position: { x: 9, y: 9 } });
    check('projet : fromTemplate', spawned.path.to === loadedRail && project.fromTemplate('ship', { path: null }).path === null);
    const out = project.toJSON().scenes[0].objects;
    const byName = (name) => out.find((obj) => obj.name === name);
    check('projet : export du suivi sans les défauts', JSON.stringify(byName('plank').path) === JSON.stringify({ to: 'rail', speed: 2, mode: 'pingpong', wait: 0.5 }) &&
        JSON.stringify(byName('slow').path) === JSON.stringify({ to: 'rail', faces: { vertical: 'up' } }), JSON.stringify(byName('plank')));
    check('projet : export du modèle en différences', !('path' in byName('ship1')) && byName('ship2').path === null, JSON.stringify(byName('ship2')));
    check('projet : export du tracé', JSON.stringify(byName('rail')) === JSON.stringify({ type: 'Path', zOrder: 0, name: 'rail', points: corner, smooth: true }), JSON.stringify(byName('rail')));
    check('projet : onArrive par son nom', level.get('plank').onArrive === handlers['lift.turn'] && byName('plank').onArrive === 'lift.turn');
    const again = await Project.load(project.toJSON(), { handlers });
    check('projet : aller-retour', JSON.stringify(again.toJSON()) === JSON.stringify(project.toJSON()));
    let message = '';
    const broken = structuredClone(json);
    broken.scenes[0].objects.pop();
    try { await Project.load(broken); } catch (error) { message = error.message; }
    check('projet : tracé introuvable signalé', message.includes('path "rail" not found'), message);
});

// ---------------------------------------------------------------- Scenes opened over the current one: openScene, closeScene, draw
await test('scenes superposees', async () => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
    const color = (c) => rectSprite(20, 20, c);
    const calls = [];
    const take = () => calls.splice(0).join('|');
    const named = { onEnter: (scene, previous) => calls.push(`enter ${scene.name} from ${previous?.name ?? null}`), onLeave: (scene, next) => calls.push(`leave ${scene.name} to ${next.name}`) };
    const c = makeCanvas(200, 100, 'openScene');
    c.scrollIntoView(); // The mouse tests need real positions
    const main = Camera.create({ name: 'main', canvas: c, dimensions: { width: 200, height: 100 }, backgroundColor: '#000000', light: { color: 'rgba(0, 0, 0, 1)' } });
    const ui = Camera.create({ name: 'ui', canvas: c, dimensions: { width: 200, height: 100 } });
    const button = (name, x, options = {}) => Button.create({ name, value: '', position: { x, y: 40 }, dimensions: { width: 40, height: 20 }, backgroundColor: '#00ff00',
        hoverStyle: null, activeStyle: null, onClick: () => calls.push(`click ${name}`), ...options });
    const element = (c, x, y = 0) => GameElement.create({ sprite: color(c), position: { x, y } });

    const game = Scene.create({ name: 'game', camera: main, onUpdate: () => calls.push('update game'), ...named });
    game.add(element('#ff0000', 0), 0); // In the night
    game.add(button('shop', 140), 1000);
    const pause = Scene.create({ name: 'pause', camera: main, pauseMode: 'always', navigation: true, onUpdate: () => calls.push('update pause'), ...named });
    pause.add(element('#0000ff', 0, 40), 0);
    pause.add(button('resume', 100, { space: 'screen' }), 1);
    pause.add(button('quit', 50, { space: 'screen' }), 1);
    pause.firstFocus = 'resume';
    const options = Scene.create({ name: 'options', camera: ui, navigation: true, ...named });
    options.add(element('#ffffff', 100, 80));
    options.add(button('back', 10));
    const hud = Scene.create({ name: 'hud', camera: ui, ...named });
    hud.add(element('#ffff00', 180, 0));
    const naked = Scene.create({ name: 'naked' });
    const project = Project.create({ scenes: [game, pause, options, hud, naked] });
    await sleep(1100); // The camera of another test is no longer the clock of the inputs
    const step = async () => { await sleep(20); return project.draw(); };
    const tap = async (code) => { key('keydown', code); await step(); key('keyup', code); await step(); };
    const click = async (x, y) => {
        const box = c.getBoundingClientRect();
        const at = { clientX: box.left + x * box.width / c.width, clientY: box.top + y * box.height / c.height, bubbles: true };
        for (const [Type, type] of [[PointerEvent, 'pointermove'], [MouseEvent, 'mousemove'], [PointerEvent, 'pointerdown'], [MouseEvent, 'mousedown'], [MouseEvent, 'mouseup'], [MouseEvent, 'click']])
            c.dispatchEvent(new Type(type, at));
        await step();
    };
    const clicks = async (x, y) => { await click(x, y); return calls.splice(0).filter((call) => call.startsWith('click')).join('|'); };
    try {
        check('openScene : sans scène courante', throws(() => project.openScene('pause')).includes('goTo() first') && throws(() => project.draw()).includes('goTo() first') && project.closeScene() === false);
        project.goTo('game');
        check('openScene : arguments refusés', throws(() => project.openScene('x')).includes('scene "x" not found') && throws(() => project.openScene('game')).includes('current scene') &&
            throws(() => project.openScene('naked')).includes('no camera') && throws(() => project.openScene('pause', { pause: 1 })).includes('pause must be a boolean') &&
            throws(() => project.openScene('pause', { reset: true })).includes('cannot be reset') && project.openScenes.length === 0 && !Time.paused);
        await step();
        check('draw : la scène courante seule (nuit comprise)', eq(px(c, 5, 5), [0, 0, 0, 255]) && eq(px(c, 150, 50), [0, 255, 0, 255]), px(c, 5, 5).join());
        check('draw : le bouton du jeu se clique', await clicks(150, 50) === 'click shop');
        check('draw : false entre deux frames', await step() === true && project.draw() === false);
        take();

        // Same camera: over the night whatever the zOrder, the game still drawn, paused and under the menu
        check('openScene : rend la scène, onEnter', project.openScene('pause', { pause: true }) === pause && take() === 'enter pause from game' && same(project.openScenes.map((s) => s.name), ['pause']) &&
            project.currentScene === game && Time.paused);
        await step();
        check('openScene : dessinée par-dessus la nuit, le jeu reste dessous', eq(px(c, 5, 45), [0, 0, 255, 255]) && eq(px(c, 150, 50), [0, 255, 0, 255]), px(c, 5, 45).join());
        check('openScene : jeu en pause, scène ouverte en marche', take() === 'update pause');
        check('openScene : déjà ouverte = rien', project.openScene('pause') === pause && take() === '' && project.openScenes.length === 1);
        check('openScene : pas de clic sous une scène modale', await clicks(150, 50) === '' && await clicks(60, 50) === 'click quit');
        await tap('ArrowRight');
        check('openScene : menu au clavier', pause.focused.name === 'resume');
        await tap('ArrowLeft');
        take();

        // Own camera, hiding the pause menu
        project.openScene('options', { hidePrevious: true });
        check('openScene : deux scènes, onEnter depuis celle du dessous', take() === 'enter options from pause' && same(project.openScenes.map((s) => s.name), ['pause', 'options']));
        await step();
        check('openScene : hidePrevious cache la précédente, pas le jeu', eq(px(c, 5, 45), [0, 0, 0, 255]) && eq(px(c, 150, 50), [0, 255, 0, 255]) && eq(px(c, 105, 85), [255, 255, 255, 255]),
            [px(c, 5, 45), px(c, 150, 50), px(c, 105, 85)].join(' '));
        check('openScene : clic sur la scène du dessus seulement', await clicks(60, 50) === '' && await clicks(20, 50) === 'click back');
        // One of the two cameras has no new frame: the picture stays whole
        main.clear(); main.flipBuffer();
        await sleep(1);
        ui.targetFPS = 10;
        await step(); await step();
        check('draw : images gardées quand une caméra n\'a pas de nouvelle frame', eq(px(c, 105, 85), [255, 255, 255, 255]) && eq(px(c, 150, 50), [0, 255, 0, 255]), px(c, 105, 85).join());
        ui.targetFPS = 60;
        await sleep(120);
        take();
        check('closeScene : la dernière ouverte, onLeave', project.closeScene() === true && take() === 'leave options to pause' && Time.paused);
        key('keydown', 'F9'); key('keyup', 'F9');
        await step();
        check('closeScene : le menu du dessous revient avec sa sélection', eq(px(c, 5, 45), [0, 0, 255, 255]) && eq(px(c, 105, 85), [0, 0, 0, 255]) && pause.focused.name === 'quit', pause.focused?.name);
        check('closeScene : les boutons fermés ne se cliquent plus', await clicks(20, 50) === '');
        check('closeScene : reprend le jeu', project.closeScene('pause') === true && !Time.paused && project.openScenes.length === 0 && project.closeScene('pause') === false);
        await step();
        check('closeScene : le jeu reçoit de nouveau les clics', await clicks(60, 50) === '' && await clicks(150, 50) === 'click shop');
        project.openScene('pause');
        await tap('F9');
        check('openScene : firstFocus à chaque ouverture', pause.focused.name === 'resume' && !Time.paused, pause.focused?.name);
        project.closeScene();

        // Own camera opened again: its frame counter did not move while it was closed
        options.firstFocus = 'back';
        options.add(button('other', 60));
        project.openScene('options'); await step(); options.focused = options.get('other'); await step();
        project.closeScene(); project.openScene('options'); await step();
        check('openScene : firstFocus avec sa propre caméra', options.focused.name === 'back');
        project.closeScene();
        take();

        // Not modal: HUD
        project.openScene('hud', { modal: false });
        await step();
        check('openScene : modal false laisse les clics au jeu', eq(px(c, 185, 5), [255, 255, 0, 255]) && await clicks(150, 50) === 'click shop');

        // Closing one closes the ones over it; a pause already there is kept
        Time.pause();
        project.openScene('pause', { pause: true }); project.openScene('options', { pause: true });
        take();
        project.closeScene('pause');
        check('closeScene : ferme aussi celles du dessus', take() === 'leave options to pause|leave pause to hud' && same(project.openScenes.map((s) => s.name), ['hud']));
        check('closeScene : une pause déjà là reste', Time.paused);
        Time.resume();

        // goTo closes everything
        project.openScene('pause', { pause: true });
        take();
        check('goTo : la scène courante ferme les autres', project.goTo('game') === game && take() === 'leave pause to game|leave hud to game' && !Time.paused && project.openScenes.length === 0);
        project.openScene('pause', { pause: true });
        take();
        project.goTo('options');
        check('goTo : ferme les scènes ouvertes puis quitte', take() === 'leave pause to options|leave game to options|enter options from game' && !Time.paused && project.openScenes.length === 0);
        await step();
        check('goTo : les boutons de la scène quittée ne se cliquent plus', await clicks(150, 50) === '');

        // Loaded project: reset, and an open scene closing itself in its onUpdate
        const json = { format: 'jsge', version: 1, cameras: [{ name: 'main', dimensions: { width: 20, height: 10 } }], scenes: [{ name: 'game', camera: 'main' },
            { name: 'message', camera: 'main', onUpdate: 'm.update', objects: [{ type: 'Button', name: 'ok', value: 'a' }] }] };
        let loaded;
        loaded = await Project.load(json, { canvas: makeCanvas(20, 10, 'openScene reset'), handlers: { 'm.update': () => loaded.closeScene() } });
        loaded.goTo('game');
        const old = loaded.openScene('message');
        old.get('ok').value = 'b';
        loaded.draw();
        check('closeScene : dans le onUpdate de la scène', loaded.openScenes.length === 0);
        const fresh = loaded.openScene('message', { reset: true });
        check('openScene reset : scène neuve', fresh !== old && fresh.get('ok').value === 'a' && loaded.openScenes[0] === fresh && loaded.scene('message') === fresh);
        loaded.closeScene();
        loaded.cameras[0].deleteCamera(loaded.cameras[0]);
    } finally {
        Time.resume();
        [game, pause, options].forEach((scene) => scene._items.forEach(({ el }) => { if (el instanceof Button) el.destroy(); }));
        main.deleteCamera(main); ui.deleteCamera(ui);
    }
});

// ---------------------------------------------------------------- Menus with the keyboard and the gamepads (Scene navigation)
await test('navigation', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(400, 300, 'navigation');
    const cam = Camera.create({ canvas: c, dimensions: { width: 400, height: 300 } });
    const log = [];
    const pad = { index: 0, id: 'menu pad', mapping: 'standard', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{ ...pad, buttons: pad.buttons.map((b) => ({ ...b })), axes: [...pad.axes] }] });
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
    const button = (i, down) => { pad.buttons[i] = { pressed: down, value: down ? 1 : 0 }; };
    const make = (name, x, y, options = {}) => Button.create({ name, value: name, position: { x, y }, dimensions: { width: 80, height: 30 },
        onClick: () => log.push(`click ${name}`), onPress: () => log.push(`press ${name}`), ...options });
    // play
    // options  quit
    // minus    plus
    const play = make('play', 50, 40), options = make('options', 50, 90), quit = make('quit', 150, 90), minus = make('minus', 50, 140), plus = make('plus', 150, 140);
    const menu = Scene.create({ camera: cam, navigation: true, onFocus: (gadget, scene) => log.push(`focus ${gadget.name} ${scene === menu}`), onCancel: () => log.push('cancel') });
    menu.addArray([minus, plus, quit, options, play]);
    menu.add(TextArea.create({ value: 'title', name: 'title', position: { x: 50, y: 5 } }));
    menu.add(make('outside', 600, 40));
    menu.add(make('off', 150, 40, { focusable: false }));
    let scenes = [menu];
    const step = () => frame(cam, () => scenes.forEach((scene) => scene.draw(cam)));
    const tap = async (code) => { key('keydown', code); await step(); key('keyup', code); await step(); };
    const name = () => menu.focused?.name;
    const take = () => log.splice(0).join();
    try {
        check('navigation : valeurs par défaut et refusées', Scene.create().navigation === false && Scene.create().focused === null && play.focusable && !menu.get('title').focusable &&
            play.focusStyle === null && throws(() => Scene.create({ navigation: 1 })).includes('navigation') && throws(() => Scene.create({ firstFocus: 1 })).includes('firstFocus') &&
            throws(() => Scene.create({ onCancel: 1 })).includes('onCancel') && throws(() => Button.create({ focusable: 1 })).includes('focusable') && throws(() => { menu.focused = make('x', 0, 0); }).includes('focused'));
        Input.isDown('KeyJ');
        await sleep(1100);
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 1, bubbles: true }));
        GadgetModule._device = null;
        await step(); await step();
        check('ouverture : bouton en haut à gauche, surligné, sans onFocus', name() === 'play' && play.focused && take() === '');
        await tap('ArrowDown');
        check('flèche bas', name() === 'options' && options.focused && !play.focused && take() === 'focus options true');
        await tap('ArrowRight'); const right = name();
        await tap('ArrowRight'); const stay = name();
        await tap('ArrowDown'); const down = name();
        await tap('ArrowLeft'); await tap('ArrowUp'); await tap('ArrowUp');
        check('grille parcourue, bord sans effet, bouton hors écran ou exclu ignorés', right === 'quit' && stay === 'quit' && down === 'plus' && name() === 'play', [right, stay, down, name()].join());
        await tap('ArrowRight');
        check('direction sans voisin en face : le plus proche en diagonale', name() === 'quit');
        menu.focused = play; await step(); take();

        // Confirm: pressed then clicked on release
        key('keydown', 'Enter'); await step();
        const pressed = take();
        await step(); const heldLog = take();
        key('keyup', 'Enter'); await step();
        check('Entrée : onPress puis onClick au relâchement', pressed === 'press play' && heldLog === '' && take() === 'click play');
        key('keydown', 'Space'); key('keyup', 'Space'); await step(); await step();
        check('appui plus court qu’une frame', take() === 'press play,click play');
        key('keydown', 'Enter'); await step(); key('keydown', 'ArrowDown'); await step(); key('keyup', 'Enter'); key('keyup', 'ArrowDown'); await step();
        check('sélection changée pendant l’appui : pas de clic', take() === 'press play,focus options true' && name() === 'options');

        // Keys used by the menu are hidden from the scripts, the others are not
        const seen = [];
        cam.onUpdate = () => seen.push(['ArrowUp', 'ArrowLeft', 'Enter', 'Escape', 'KeyJ'].filter((code) => Input.wasPressed(code)).join());
        await tap('ArrowUp'); await tap('ArrowLeft'); await tap('Enter'); await tap('Escape'); await tap('KeyJ');
        cam.onUpdate = null;
        check('touches utilisées par le menu invisibles des scripts', seen.filter(Boolean).join('|') === 'ArrowLeft|KeyJ', seen.join('|'));
        check('Échap : onCancel', take() === 'focus play true,press play,click play,cancel');

        // Gamepad
        button(13, true); await step(); button(13, false); await step();
        const dpad = name();
        pad.axes[0] = 1; await step(); pad.axes[0] = 0; await step();
        const stick = name();
        take();
        button(0, true); await step(); button(0, false); await step(); button(1, true); await step(); button(1, false); await step();
        check('manette : croix, stick, A, B', dpad === 'options' && stick === 'quit' && take() === 'press quit,click quit,cancel', [dpad, stick].join());

        // Held: repeated after a delay
        menu.focused = play; await step(); take();
        key('keydown', 'ArrowDown'); await step(); await step();
        const before = name();
        await sleep(450); await step();
        const after = name();
        key('keyup', 'ArrowDown'); await step();
        check('direction maintenue : répétée après un délai', before === 'options' && after === 'minus', [before, after].join());
        key('keydown', 'ArrowUp'); scenes = []; await step(); scenes = [menu]; take();
        await sleep(450); await step(); await step();
        check('direction déjà tenue à l’ouverture : ignorée', name() === 'minus' && take() === '');
        key('keyup', 'ArrowUp'); await step();

        // Mouse: the last device used decides
        const rect = c.getBoundingClientRect();
        const move = (x, y) => {
            const options = { clientX: c.getBoundingClientRect().left + x, clientY: c.getBoundingClientRect().top + y, bubbles: true };
            c.dispatchEvent(new PointerEvent('pointermove', options)); c.dispatchEvent(new MouseEvent('mousemove', options));
        };
        c.scrollIntoView(); move(190, 105); await step(); await step();
        check('souris : bouton survolé sélectionné', quit.mouseOver && name() === 'quit' && !minus.focused && take().includes('focus quit'), `${quit.mouseOver} ${name()} ${rect.width}`);
        await tap('ArrowLeft');
        check('touche : repart du bouton survolé, survol éteint', name() === 'options' && options.focused && !quit.mouseOver);
        move(190, 105); await step(); // Same place: not a move
        check('souris immobile : pas de survol', !quit.mouseOver && options.focused);
        move(350, 250); await step();
        check('souris dans le vide : rien de surligné', !options.focused && name() === 'options');
        take(); await tap('Enter');
        check('première touche : la sélection réapparaît, sans clic', options.focused && take() === '');

        // Styles
        const color = () => px(c, 55, 115);
        options.hoverStyle = { backgroundColor: '#ff0000' }; await step();
        const hover = color();
        options.focusStyle = { backgroundColor: '#0000ff' }; await step();
        check('focusStyle, sinon hoverStyle', eq(hover, RED) && eq(color(), BLUE), `${hover} ${color()}`);
        options.activeStyle = { backgroundColor: '#ffffff' }; key('keydown', 'Enter'); await step();
        check('activeStyle pendant l’appui', eq(color(), WHITE)); key('keyup', 'Enter'); await step(); take();

        // Two menus: the one on top; first gadget selected at each opening
        const yes = make('yes', 100, 200), no = make('no', 200, 200);
        const popup = Scene.create({ camera: cam, navigation: true, firstFocus: 'no' });
        popup.addArray([yes, no]);
        scenes = [menu, popup]; await step();
        const first = popup.focused;
        await tap('ArrowLeft'); await tap('Enter');
        check('menu du dessus seul actif, firstFocus', first === no && popup.focused === yes && name() === 'options' && !options.focused && take() === 'press yes,click yes');
        scenes = [menu]; await step(); await step();
        check('menu du dessous repris où il en était', name() === 'options' && options.focused);
        scenes = [menu, popup]; await step();
        check('firstFocus à chaque ouverture', popup.focused === no);
        scenes = [menu]; await step();

        // The selected button disappears
        menu.remove(options); await step();
        check('bouton sélectionné retiré : le plus proche', name() === 'play' || name() === 'minus', name());
        // Actions of the game replace the keys
        Input.bind('menuDown', 'KeyS'); menu.focused = play; await step();
        await tap('ArrowDown'); const arrow = name(); await tap('KeyS');
        check('action menuDown : remplace les touches', arrow === 'play' && name() !== 'play');
        Input.unbind('menuDown');
        // Destroyed by its own click, scene no longer a menu
        const bye = make('bye', 50, 200, { onClick: () => { bye.destroy(); menu.remove(bye); } });
        menu.add(bye); menu.focused = bye; await step(); await tap('Enter'); await step();
        check('bouton détruit par son clic', !bye.focused && menu.focused !== bye);
        menu.navigation = false; await step();
        check('navigation coupée : rien de surligné', !menu.focused.focused);
        // Paused game, screen space with a scroll
        Time.pause(); cam.scrollX(1000, 'absolute'); menu.navigation = true; menu._items.forEach(({ el }) => { if (el instanceof Button) el.space = 'screen'; });
        menu.focused = play; await step(); take(); await tap('Enter');
        check('en pause, dans l’espace écran', take() === 'press play,click play');
        Time.resume();

        // Project
        const project = Project.create({ cameras: [], scenes: [Scene.create({ name: 'm', navigation: true, firstFocus: 'a' }), Scene.create({ name: 'n' })] });
        project.scenes[0].add(Button.create({ name: 'a', focusStyle: { backgroundColor: 'red' } })); project.scenes[0].add(Button.create({ name: 'b', focusable: false }));
        project.scenes[0].add(TextArea.create({ name: 't' }));
        const json = project.toJSON();
        const [a, b, t] = json.scenes[0].objects;
        check('projet : export sans les défauts', json.scenes[0].navigation === true && json.scenes[0].firstFocus === 'a' && !('navigation' in json.scenes[1]) && !('firstFocus' in json.scenes[1]) &&
            a.focusStyle.backgroundColor === 'red' && !('focusable' in a) && b.focusable === false && !('focusStyle' in b) && !('focusable' in t), JSON.stringify(json.scenes));
        json.scenes[0].onFocus = 'tick'; json.scenes[0].onCancel = 'back';
        const handlers = { back: () => {}, tick: () => {} };
        const loaded = await Project.load(structuredClone(json), { handlers });
        check('projet : rechargé', loaded.scenes[0].navigation && loaded.scenes[0].firstFocus === 'a' && loaded.scenes[0].onCancel === handlers.back && loaded.scenes[0].onFocus === handlers.tick &&
            JSON.stringify(loaded.toJSON()) === JSON.stringify(json), JSON.stringify(loaded.toJSON()));
    } finally {
        delete navigator.getGamepads;
        GadgetModule._device = null;
        if (Time.paused) Time.resume();
    }
});

// ---------------------------------------------------------------- Lines of a text whatever its baseline, mouse zone of the gadgets
await test('texte et zone souris', async () => {
    // Rows of pixels covered by the text: [[first, last], ...], one per line
    const linesOf = async (textBaseline, textAlign, value = 'HHH\nHHH\nHHH') => {
        const size = { width: 120, height: 140 };
        const area = TextArea.create({ value, dimensions: size, font: '20px arial', color: '#000', textBaseline, textAlign });
        const c = makeCanvas(120, 140, 'lignes'), cam = Camera.create({ canvas: c, dimensions: size, backgroundColor: '#ffffff' });
        for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); cam.clear(); area.draw(cam); cam.flipBuffer(); }
        const { data } = c.getContext('2d').getImageData(0, 0, 120, 140);
        const out = []; let start = -1;
        for (let y = 0; y <= 140; y++) {
            let ink = false;
            for (let x = 0; y < 140 && x < 120 && !ink; x++) ink = data[(y * 120 + x) * 4] < 128;
            if (ink && start < 0) start = y;
            if (!ink && start >= 0) { out.push([start, y - 1]); start = -1; }
        }
        area.destroy(); cam.deleteCamera(cam); c.remove();
        return out;
    };
    for (const align of ['left', 'right', 'center']) {
        const expected = await linesOf('alphabetic', align);
        check(`texte ${align} : trois lignes séparées`, expected.length === 3, JSON.stringify(expected));
        for (const baseline of ['top', 'hanging', 'middle', 'ideographic', 'bottom']) {
            const lines = await linesOf(baseline, align);
            check(`texte ${align} ${baseline} : même interligne`, lines.length === 3 && lines.every((line, i) => Math.abs((line[0] - lines[0][0]) - (expected[i][0] - expected[0][0])) <= 1), JSON.stringify([lines, expected]));
        }
    }
    const effects = await linesOf('top', 'left', '{color:#000000}HHH{/color}\nHHH');
    check('texte avec effet : lignes séparées', effects.length >= 2, JSON.stringify(effects));

    const c = makeCanvas(300, 200, 'zone souris'), cam = Camera.create({ canvas: c, dimensions: { width: 300, height: 200 } });
    const clicks = [];
    const up = Button.create({ position: { x: 50, y: 50 }, dimensions: { width: 100, height: 30 }, onClick: () => clicks.push('up') });
    const down = Button.create({ position: { x: 50, y: 80 }, dimensions: { width: 100, height: 30 }, onClick: () => clicks.push('down') });
    c.scrollIntoView();
    const at = async (x, y) => {
        const rect = c.getBoundingClientRect(), point = { clientX: rect.left + x, clientY: rect.top + y, bubbles: true };
        c.dispatchEvent(new PointerEvent('pointermove', point));
        c.dispatchEvent(new MouseEvent('mousemove', point));
        for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); cam.clear(); up.draw(cam); down.draw(cam); cam.flipBuffer(); }
        return `${up.mouseOver ? 'up' : ''}${down.mouseOver ? 'down' : ''}`;
    };
    const seen = [await at(100, 65), await at(100, 78), await at(100, 82), await at(100, 45), await at(100, 115), await at(45, 65), await at(155, 65)];
    check('boutons collés : un seul survolé, rien autour', JSON.stringify(seen) === JSON.stringify(['up', 'up', 'down', '', '', '', '']), JSON.stringify(seen));
    await at(100, 82);
    c.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    check('boutons collés : clic sur le bon', clicks.join() === 'down', clicks.join());
    up.destroy(); down.destroy(); cam.deleteCamera(cam); c.remove();
});

await test('objects added while the scene is drawn', async () => {
    // A script adds objects under the last ones of the scene during the frame: none is skipped, none is processed twice
    const c = makeCanvas(120, 100, 'objets ajoutés pendant le dessin'), cam = Camera.create({ canvas: c, dimensions: { width: 120, height: 100 } });
    const scene = Scene.create({ camera: cam });
    const sprite = rectSprite(10, 10);
    const updates = { shooter: 0, hud: 0 };
    let shots = 0;
    const entity = (position, onUpdate) => Entity.create({ sprite, position, onUpdate });
    scene.add(entity({ x: 0, y: 60 }, () => {
        updates.shooter++;
        // Three objects after it, one before it
        if (shots++ === 2) {
            for (const x of [20, 40, 60]) scene.add(entity({ x, y: 60 }, null), 5);
            scene.add(entity({ x: 80, y: 60 }, null), 1);
        }
    }), 4);
    for (let i = 0; i < 4; i++) scene.add(entity({ x: i * 20, y: 0 }, () => updates.hud++), 20);
    const shown = [];
    for (let i = 0; i < 5; i++) {
        await frame(cam, () => scene.draw());
        shown.push([0, 20, 40, 60].map((x) => eq(px(c, x + 5, 5), RED) ? 1 : 0).join(''));
    }
    check('ajouts pendant une frame : les derniers objets de la scène restent dessinés', shown.every((s) => s === '1111'), shown.join());
    check('ajouts pendant une frame : une mise à jour par objet et par frame', updates.shooter === 5 && updates.hud === 20, JSON.stringify(updates));
    check('ajouts pendant une frame : dessinés ensuite', eq(px(c, 45, 65), RED) && eq(px(c, 85, 65), RED));
    cam.deleteCamera(cam); c.remove();
});

await test('raycast', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
    // Tiles of 16: 0 wall (elevation 1), 1 floor slope ◢ [0, 1], 2 platform one way "top", 3 high wall (elevation 3)
    const tileset = Sprite.create({ dimensions: { width: 64, height: 16 }, tiles: { width: 16, height: 16, elevations: { 0: 1, 1: 1, 2: 1, 3: 3 }, slopes: { 1: [0, 1] }, oneWay: { 2: 'top' } } });
    const c = makeCanvas(320, 128, 'raycast');
    const cam = Camera.create({ canvas: c, dimensions: { width: 320, height: 128 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const map = TileMap.create({ tileset, columns: 20, rows: 8 });
    map.fill(0, { column: 10, columns: 1, row: 0, rows: 8 }); // Wall x 160-176
    map.setTile(5, 7, 1);  // Slope x 80-96, y 112-128
    map.setTile(2, 3, 2);  // One way platform x 32-48, y 48-64
    map.setTile(14, 0, 3); // High wall x 224-240, y 0-16
    const zombie = Entity.create({ sprite: rectSprite(16, 16), position: { x: 240, y: 32 }, shape: 'circle', group: 'zombie' }); // Center 248, 40, radius 8
    const crate = GameElement.create({ sprite: rectSprite(20, 20), position: { x: 260, y: 80 }, angle: 45, group: 'crate', elevation: 0 }); // Center 270, 90
    const pillar = GameElement.create({ sprite: rectSprite(8, 16), position: { x: 120, y: 96 }, elevation: 2, plane: 1 }); // x 120-128, y 96-112
    scene.add(map); scene.add(zombie); scene.add(crate); scene.add(pillar);
    const draw = () => frame(cam, () => scene.draw(cam));
    try {
        await draw();
        // ---- Options
        check('rayon : options invalides refusées', throws(() => cam.raycast({ x: 0, y: 0 }, { x: 1, y: 1 }, { far: 1 })).includes('unknown option far') &&
            throws(() => cam.raycast({ x: 0, y: 0 }, { x: 1, y: 1 }, { blockedAt: 0 })).includes('blockedAt') &&
            throws(() => cam.raycast({ x: 0, y: 0 }, { x: 1, y: 1 }, { groups: 'zombie' })).includes('groups') &&
            throws(() => cam.raycast({ x: 0 }, { x: 1, y: 1 })).includes('from') && throws(() => cam.lineOfSight({ x: 0, y: 0 }, 3)).includes('to'));
        check('rayon : sans blockedAt ni groups, ne touche rien', cam.raycast({ x: 20, y: 40 }, { x: 300, y: 40 }) === null && cam.lineOfSight({ x: 20, y: 40 }, { x: 300, y: 40 }));

        // ---- Walls of the tile map
        let hit = cam.raycast({ x: 20, y: 40 }, { x: 300, y: 40 }, { blockedAt: 1 });
        check('rayon : mur de la map', hit && hit.object === map && hit.x === 160 && hit.y === 40 && hit.distance === 140 && hit.normal.x === -1 && hit.normal.y === 0 &&
            hit.cell.column === 10 && hit.cell.row === 2, JSON.stringify(hit && { ...hit, object: undefined }));
        hit = cam.raycast({ x: 300, y: 40 }, { x: 20, y: 40 }, { blockedAt: 1 });
        check('rayon : mur de la map, de l\'autre côté', hit && hit.x === 176 && hit.normal.x === 1 && hit.cell.column === 10);
        check('rayon : lineOfSight', !cam.lineOfSight({ x: 20, y: 40 }, { x: 300, y: 40 }, { blockedAt: 1 }) && cam.lineOfSight({ x: 20, y: 40 }, { x: 150, y: 40 }, { blockedAt: 1 }));
        hit = cam.raycast({ x: 200, y: 8 }, { x: 300, y: 8 }, { blockedAt: 2 });
        check('rayon : blockedAt, seuls les murs assez hauts', hit && hit.x === 224 && hit.cell.column === 14 && cam.raycast({ x: 20, y: 40 }, { x: 300, y: 40 }, { blockedAt: 2 }) === null);
        check('rayon : départ dans un mur, pas rencontré', cam.raycast({ x: 165, y: 40 }, { x: 200, y: 40 }, { blockedAt: 1 }) === null);
        check('rayon : le long d\'un mur sans y entrer', cam.raycast({ x: 160, y: 140 }, { x: 160, y: -10 }, { blockedAt: 1 }) === null);
        const end = { x: 319, y: 127 };
        hit = cam.raycast({ x: 0, y: 0 }, end, { blockedAt: 1 });
        check('rayon : en diagonale', hit && hit.object === map && near(hit.x, 160) && near(hit.y, 160 * 127 / 319) && hit.cell.column === 10, JSON.stringify(hit && hit.cell));
        hit = cam.raycast({ x: 30, y: 300 }, { x: 30, y: -200 }, { blockedAt: 1 });
        check('rayon : départ et fin hors de la map', hit === null);
        hit = cam.raycast({ x: -50, y: 40 }, { x: 400, y: 40 }, { blockedAt: 1 });
        check('rayon : entre dans la map par le côté', hit && hit.x === 160);

        // ---- Slope: its line, not its cell
        hit = cam.raycast({ x: 92, y: 70 }, { x: 92, y: 127 }, { blockedAt: 1 });
        check('rayon : pente, sur sa ligne', hit && near(hit.y, 116) && near(hit.normal.x, -Math.SQRT1_2) && near(hit.normal.y, -Math.SQRT1_2), JSON.stringify(hit && { ...hit, object: undefined }));
        check('rayon : pente, la partie vide est traversée', cam.raycast({ x: 81, y: 113 }, { x: 81, y: 100 }, { blockedAt: 1 }) === null &&
            cam.raycast({ x: 70, y: 114 }, { x: 90, y: 114 }, { blockedAt: 1 }) === null);

        // ---- One way platform: only from its blocking side
        hit = cam.raycast({ x: 40, y: 20 }, { x: 40, y: 100 }, { blockedAt: 1 });
        check('rayon : sens unique, par le dessus', hit && hit.y === 48 && hit.normal.y === -1);
        check('rayon : sens unique, traversé par dessous et de côté', cam.raycast({ x: 40, y: 100 }, { x: 40, y: 20 }, { blockedAt: 1 }) === null &&
            cam.raycast({ x: 20, y: 56 }, { x: 60, y: 56 }, { blockedAt: 1 }) === null);

        // ---- Elements and planes
        hit = cam.raycast({ x: 100, y: 104 }, { x: 150, y: 104 }, { blockedAt: 1 });
        check('rayon : élément obstacle', hit && hit.object === pillar && hit.x === 120);
        check('rayon : plan de l\'élément', cam.raycast({ x: 100, y: 104 }, { x: 150, y: 104 }, { blockedAt: 1, plane: 0 }) === null &&
            cam.raycast({ x: 100, y: 104 }, { x: 150, y: 104 }, { blockedAt: 1, plane: 1 })?.object === pillar &&
            cam.raycast({ x: 100, y: 104 }, { x: 150, y: 104 }, { blockedAt: 3 }) === null);

        // ---- Groups: their collision shape
        hit = cam.raycast({ x: 200, y: 40 }, { x: 300, y: 40 }, { groups: ['zombie'] });
        check('rayon : groupe, cercle', hit && hit.object === zombie && near(hit.x, 240) && near(hit.normal.x, -1) && hit.cell === null);
        hit = cam.raycast({ x: 200, y: 33 }, { x: 300, y: 33 }, { groups: ['zombie'] });
        check('rayon : groupe, bord du cercle', hit && near(hit.x, 248 - Math.sqrt(64 - 49)), JSON.stringify(hit && hit.x));
        hit = cam.raycast({ x: 200, y: 88 }, { x: 300, y: 88 }, { groups: ['crate'] });
        check('rayon : groupe, boîte tournée', hit && hit.object === crate && near(hit.x, 270 - 10 * Math.SQRT2 + 2) && near(hit.normal.x, -Math.SQRT1_2) && near(hit.normal.y, -Math.SQRT1_2),
            JSON.stringify(hit && { ...hit, object: undefined }));
        check('rayon : à côté du cercle', cam.raycast({ x: 200, y: 20 }, { x: 300, y: 20 }, { groups: ['zombie'] }) === null);
        const all = cam.raycastAll({ x: 20, y: 40 }, { x: 300, y: 40 }, { blockedAt: 1, groups: ['zombie'] });
        check('rayon : raycastAll, du plus proche au plus loin', all.length === 2 && all[0].object === map && all[1].object === zombie && near(all[1].distance, 220));
        check('rayon : le premier seulement avec raycast', cam.raycast({ x: 20, y: 40 }, { x: 300, y: 40 }, { blockedAt: 1, groups: ['zombie'] }).object === map);
        check('rayon : ignore', cam.raycast({ x: 200, y: 40 }, { x: 300, y: 40 }, { groups: ['zombie'], ignore: zombie }) === null &&
            cam.raycast({ x: 200, y: 40 }, { x: 300, y: 40 }, { groups: ['zombie'], ignore: [crate, zombie] }) === null);
        check('rayon : les objets de départ et d\'arrivée ignorés', cam.raycast(zombie, { x: 300, y: 40 }, { groups: ['zombie'] }) === null &&
            cam.raycast({ x: 200, y: 40 }, zombie, { groups: ['zombie'] }) === null && cam.raycast(crate, { x: 200, y: 90 }, { groups: ['crate'] }) === null);
        zombie.destroy();
        check('rayon : objet détruit pendant la frame, pas rencontré', cam.raycast({ x: 200, y: 40 }, { x: 300, y: 40 }, { groups: ['zombie'] }) === null);

        // ---- Entity: raycast, canSee
        const guard = Entity.create({ sprite: rectSprite(8, 8), position: { x: 16, y: 36 }, physic: true }); // Center 20, 40
        const player = Entity.create({ sprite: rectSprite(8, 8), position: { x: 296, y: 36 }, physic: true, elevation: 1 }); // Center 300, 40
        const near1 = Entity.create({ sprite: rectSprite(8, 8), position: { x: 96, y: 36 }, physic: true, elevation: 1 });
        check('rayon : canSee, entité non dessinée', guard.canSee(near1) === false);
        scene.add(guard); scene.add(player); scene.add(near1);
        await draw();
        check('rayon : canSee, mur (blockedAt 1 par défaut)', !guard.canSee(player) && guard.canSee(near1) && guard.canSee(player, { blockedAt: null }));
        check('rayon : canSee, range', !guard.canSee(near1, { range: 50 }) && guard.canSee(near1, { range: 80 }) &&
            throws(() => guard.canSee(near1, { range: -1 })).includes('range') && throws(() => guard.canSee(near1, { far: 1 })).includes('unknown option far'));
        check('rayon : canSee, portée par défaut 2 écrans', guard.canSee({ x: 20 + 639, y: 40 }, { blockedAt: null }) && !guard.canSee({ x: 20 + 641, y: 40 }, { blockedAt: null }) &&
            guard.canSee({ x: 20 + 2000, y: 40 }, { blockedAt: null, range: null }));
        guard.blockedAt = 2;
        check('rayon : canSee, blockedAt de l\'entité', guard.canSee(player) && !guard.canSee({ x: 300, y: 8 }));
        guard.plane = 1;
        guard.position = { x: 16, y: 100 }; // Center 20, 104: the pillar on the way
        check('rayon : canSee, plan de l\'entité', guard.canSee({ x: 150, y: 104 }, { blockedAt: 1 }) === false && guard.canSee({ x: 150, y: 104 }, { blockedAt: 1, plane: 0 }) &&
            guard.raycast({ x: 150, y: 104 }, { blockedAt: 1 })?.object === pillar);
        guard.blockedAt = null; guard.plane = 0; guard.position = { x: 16, y: 36 };
        hit = guard.raycast({ x: 300, y: 40 }, { blockedAt: null, groups: ['zombie'] });
        check('rayon : Entity.raycast, rien sans mur', hit === null);
        hit = guard.raycast(player);
        check('rayon : Entity.raycast, l\'entité obstacle d\'abord', hit && hit.object === near1 && hit.x === 96);
        hit = guard.raycast(player, { ignore: near1 });
        check('rayon : Entity.raycast, le mur', hit && hit.object === map && hit.x === 160);

        // ---- Debug drawing of the rays of the frame
        Camera._debug.hitboxes = true;
        guard.onUpdate = (e) => { e.raycast({ x: 300, y: 40 }); e.raycast({ x: 20, y: 120 }, { blockedAt: null }); };
        await draw();
        // Lines of one pixel between two rows / columns: two half tinted pixels
        const red = ([r, g]) => r > 80 && r > 2 * g, green = ([r, g]) => g > 60 && g > 1.5 * r;
        check('rayon : debug, rouge jusqu\'à l\'obstacle, vert sans rien', red(px(c, 60, 40)) && green(px(c, 20, 100)) && eq(px(c, 130, 40), BLACK),
            `${px(c, 60, 40)} ${px(c, 20, 100)} ${px(c, 130, 40)}`);
    } finally {
        Camera._debug.hitboxes = false;
        cam.deleteCamera(cam);
    }
});

await test('fast entities', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const c = makeCanvas(320, 100, 'fast');
    const cam = Camera.create({ canvas: c, dimensions: { width: 320, height: 100 }, backgroundColor: '#000' });
    const scene = Scene.create();
    const target = GameElement.create({ sprite: rectSprite(2, 40), position: { x: 100, y: 20 }, group: 'target', elevation: 0 }); // x 100-102
    scene.add(target);
    const shoot = async (fast, velocity = 40, frames = 4) => {
        const hits = [];
        const bullet = Entity.create({ sprite: rectSprite(4, 4), position: { x: 50, y: 30 }, physic: true, velocity: { x: velocity, y: 0 }, fast,
            collidesWith: ['target'], onCollision: (e, other, contact) => hits.push({ other, contact, x: e.position.x }) });
        scene.add(bullet);
        for (let i = 0; i < frames; i++) await frame(cam, () => scene.draw(cam));
        bullet.destroy();
        return hits;
    };
    try {
        check('rapide : option', Entity.create({ sprite: rectSprite(4, 4) }).fast === false && throws(() => Entity.create({ sprite: rectSprite(4, 4), fast: 1 })).includes('fast'));
        const fastOne = Entity.create({ sprite: rectSprite(4, 4), fast: true });
        check('rapide : clone et toJSON', fastOne.clone().fast === true && fastOne.toJSON().fast === true && !('fast' in Entity.create({ sprite: rectSprite(4, 4) }).toJSON()));
        let hits = await shoot(false);
        check('rapide : sans fast, la cible fine est sautée', hits.length === 0, JSON.stringify(hits.map((h) => h.x)));
        hits = await shoot(true);
        check('rapide : avec fast, touchée une fois', hits.length === 1 && hits[0].other === target && hits[0].x === 130, JSON.stringify(hits.map((h) => h.x)));
        const contact = hits[0]?.contact;
        check('rapide : contact.at sur le trajet', contact && contact.at.x === 100 && contact.at.y === 32 && contact.normal.x === -1 && contact.depth > 0, JSON.stringify(contact));
        hits = await shoot(true, -40);
        check('rapide : dans l\'autre sens, pas de cible', hits.length === 0);
        hits = await shoot(true, 3, 20);
        check('rapide : lente, touchée pendant le chevauchement', hits.length >= 1 && hits.every((h) => h.contact.at.x <= h.x + 2 && h.contact.at.x > h.x + 2 - 3), JSON.stringify(hits.map((h) => h.x)));
        // An element with onCollision (not a group)
        let touched = 0;
        const wire = GameElement.create({ sprite: rectSprite(2, 40), position: { x: 200, y: 20 }, elevation: 0, onCollision: () => { touched++; } });
        scene.add(wire);
        const runner = Entity.create({ sprite: rectSprite(4, 4), position: { x: 150, y: 30 }, physic: true, velocity: { x: 40, y: 0 }, fast: true });
        scene.add(runner);
        for (let i = 0; i < 3; i++) await frame(cam, () => scene.draw(cam));
        check('rapide : élément avec onCollision', touched === 1, String(touched));
        runner.destroy();
    } finally {
        cam.deleteCamera(cam);
    }
});

await test('tile transforms', async () => {
    const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const roundTrip = (json) => JSON.parse(JSON.stringify(json));
    const GREEN = [0, 255, 0, 255], YELLOW = [255, 255, 0, 255];
    // Tile 0: four quarters, red top left, green top right, blue bottom left, yellow bottom right; tile 1 plain white
    const tileset = Sprite.create({ name: 'quarters', dimensions: { width: 20, height: 10 }, tiles: { width: 10, height: 10 } });
    [['#f00', 0, 0], ['#0f0', 5, 0], ['#00f', 0, 5], ['#ff0', 5, 5]].forEach(([color, x, y]) => { tileset.ctx.fillStyle = color; tileset.ctx.fillRect(x, y, 5, 5); });
    tileset.ctx.fillStyle = '#fff'; tileset.ctx.fillRect(10, 0, 10, 10);
    const c = makeCanvas(100, 20, 'tile transforms');
    const cam = Camera.create({ canvas: c, dimensions: { width: 100, height: 20 }, backgroundColor: '#000' });
    try {
        // ---- API
        const map = TileMap.create({ tileset, columns: 5, rows: 1, scale: 2, name: 'turned' });
        map.setTile(0, 0, 0);
        map.setTile(1, 0, 0, 0, { flippedX: true });
        map.setTile(2, 0, 0, 0, { flippedY: true });
        map.setTile(3, 0, 0, 0, { rotation: 90 });
        map.setTile(4, 0, 0, 0, { flippedX: true, rotation: 90 });
        check('transform : getTileTransform', same(map.getTileTransform(0, 0), { flippedX: false, flippedY: false, rotation: 0 }) &&
            same(map.getTileTransform(1, 0), { flippedX: true, flippedY: false, rotation: 0 }) && same(map.getTileTransform(4, 0, 0), { flippedX: true, flippedY: false, rotation: 90 }) &&
            map.getTile(4, 0) === 0, JSON.stringify(map.getTileTransform(4, 0)));
        check('transform : codes du calque', same(map.layer(0).transforms, [0, 1, 2, 4, 5]), JSON.stringify(map.layer(0).transforms));
        check('transform : valeurs invalides refusées', throws(() => map.setTile(0, 0, 0, 0, { rotation: 45 })).includes('0, 90, 180 or 270') &&
            throws(() => map.setTile(0, 0, 0, 0, { flippedX: 1 })).includes('booleans') && throws(() => map.setTile(0, 0, 0, 0, 'x')).includes('must be an object') &&
            throws(() => { map.layer(0).transforms = [0, 0, 0, 0, 16]; }).includes('from 0 to 15') && throws(() => { map.layer(0).transforms = [0]; }).includes('5 cells'));
        const unknown = await warnings(() => map.setTile(0, 0, 0, 0, { flip: true }));
        check('transform : option inconnue signalée', unknown.length === 1 && unknown[0].includes('"flip"'), JSON.stringify(unknown));
        const tall = Sprite.create({ dimensions: { width: 10, height: 20 }, tiles: { width: 10, height: 20 } });
        const tallMap = TileMap.create({ tileset: tall, columns: 2, rows: 1 });
        check('transform : quart de tour refusé pour des tuiles non carrées', throws(() => tallMap.setTile(0, 0, 0, 0, { rotation: 90 })).includes('square') &&
            throws(() => tallMap.fill(0, { rotation: 270 })).includes('square') && throws(() => tallMap.addLayer({ tiles: [0, 0], transforms: [4, 0] })).includes('square') &&
            (tallMap.setTile(0, 0, 0, 0, { rotation: 180, flippedX: true }), tallMap.layer(0).transforms[0] === 9));

        // ---- Drawing: the quarters of each cell (20 px)
        const scene = Scene.create();
        scene.add(map);
        await frame(cam, () => scene.draw(cam));
        const quarters = (column) => [[5, 5], [15, 5], [5, 15], [15, 15]].map(([x, y]) => px(c, column * 20 + x, y));
        const expect = [
            [RED, GREEN, BLUE, YELLOW], // as in the tileset
            [GREEN, RED, YELLOW, BLUE], // flippedX
            [BLUE, YELLOW, RED, GREEN], // flippedY
            [BLUE, RED, YELLOW, GREEN], // rotation 90: the top left quarter goes top right
            [YELLOW, GREEN, BLUE, RED], // flippedX then rotation 90
        ];
        expect.forEach((colors, column) => check(`transform : dessin de la cellule ${column}`, quarters(column).every((p, i) => eq(p, colors[i])), JSON.stringify(quarters(column))));

        // ---- Changes: a new tile without transform resets it, an empty cell keeps none, fill, resize
        map.setTile(1, 0, 1);
        map.setTile(2, 0, -1, 0, { flippedY: true });
        check('transform : setTile sans transform la retire, cellule vide sans transform', map.layer(0).transforms[1] === 0 && map.layer(0).transforms[2] === 0);
        map.fill(0, { column: 1, columns: 2, rotation: 180 });
        check('transform : fill', same(map.layer(0).transforms, [0, 8, 8, 4, 5]), JSON.stringify(map.layer(0).transforms));
        map.layer(0).tiles = [0, -1, 0, 0, 0];
        check('transform : tiles vide la transform des cellules vides', same(map.layer(0).transforms, [0, 0, 8, 4, 5]));
        map.resize(6, 2);
        check('transform : resize les garde', same(map.layer(0).transforms, [0, 0, 8, 4, 5, 0, 0, 0, 0, 0, 0, 0]), JSON.stringify(map.layer(0).transforms));
        map.resize(5, 1);

        // ---- JSON: left out without transform, loaded back
        const plain = TileMap.create({ tileset, columns: 2, rows: 1, layers: [{ tiles: [0, 1] }] });
        check('transform : pas de transforms dans le JSON sans transformation', !('transforms' in plain.toJSON().layers[0]));
        const level = Scene.create({ name: 'level' });
        level.add(map);
        let json;
        await warnings(() => { json = roundTrip(Project.create({ scenes: [level] })); });
        check('transform : transforms exporté', same(json.scenes[0].objects[0].layers[0].transforms, [0, 0, 8, 4, 5]), JSON.stringify(json.scenes[0].objects[0].layers[0]));
        let loaded;
        await warnings(async () => { loaded = await Project.load(json); });
        const back = loaded.scene('level').get('turned');
        check('transform : relu', same(back.getTileTransform(4, 0), { flippedX: true, flippedY: false, rotation: 90 }) &&
            same(back.layer(0).transforms, [0, 0, 8, 4, 5]) && same(back.layer(0).tiles, [0, -1, 0, 0, 0]), JSON.stringify(roundTrip(back).layers));

        // ---- Collisions: one-way side and slopes turned with the tile
        // Tiles of 10 px: 0 full, 1 one-way from the top, 2 slope [0, 1]
        const blocks = Sprite.create({ name: 'tblocks', dimensions: { width: 30, height: 10 }, tiles: { width: 10, height: 10, elevations: { 0: 1, 1: 1, 2: 1 }, oneWay: { 1: 'top' }, slopes: { 2: [0, 1] } } });
        const cell = TileMap.create({ tileset: blocks, columns: 1, rows: 1 });
        const obstacle = (tile, transform) => { cell.setTile(0, 0, tile, 0, transform); const [o] = cell._obstaclesIn(0, 0, 10, 10, 1); return o; };
        const sides = [undefined, { rotation: 90 }, { rotation: 180 }, { rotation: 270 }, { flippedX: true }, { flippedY: true }, { flippedX: true, rotation: 90 }].map((t) => obstacle(1, t).oneWay);
        check('transform : côté oneWay tourné', same(sides, ['top', 'right', 'bottom', 'left', 'top', 'bottom', 'right']), JSON.stringify(sides));
        const slopeOf = (transform) => obstacle(2, transform).slope;
        check('transform : pente flippedX, heights échangées', same(slopeOf({ flippedX: true }), { kind: 'floor', left: 1, right: 0 }), JSON.stringify(slopeOf({ flippedX: true })));
        check('transform : pente flippedY, plafond', same(slopeOf({ flippedY: true }), { kind: 'ceiling', left: 0, right: 1 }));
        check('transform : pente demi-tour', same(slopeOf({ rotation: 180 }), { kind: 'ceiling', left: 1, right: 0 }) && same(slopeOf({ flippedX: true, rotation: 180 }), slopeOf({ flippedY: true })) &&
            slopeOf({ flippedX: true }) === slopeOf({ flippedX: true }) && same(slopeOf(), { kind: 'floor', left: 0, right: 1 }));
        let turned;
        const warned = await warnings(() => { turned = obstacle(2, { rotation: 90 }); obstacle(2, { rotation: 270 }); });
        check('transform : pente en quart de tour, carré plein et un seul avertissement', turned.slope === null && turned.oneWay === null && warned.length === 1 && warned[0].includes('full square'), JSON.stringify(warned));

        // Pathfinding: a one-way floor turned upside down is crossed downward only
        const floors = TileMap.create({ tileset: blocks, columns: 3, rows: 3 });
        floors.fill(1, { row: 1, rows: 1, rotation: 180 });
        check('transform : findPath suit le côté tourné', floors.findPath({ x: 15, y: 5 }, { x: 15, y: 25 }) !== null && floors.findPath({ x: 15, y: 25 }, { x: 15, y: 5 }) === null);
        floors.setTile(1, 1, 1);
        check('transform : findPath après setTile', floors.findPath({ x: 15, y: 25 }, { x: 15, y: 5 }) !== null);

        // An entity falling on a flipped slope lands on the mirrored line
        const ramps = Sprite.create({ name: 'tramps', dimensions: { width: 32, height: 16 }, tiles: { width: 16, height: 16, elevations: { 0: 1, 1: 1 }, slopes: { 1: [0, 1] } } });
        const land = async (transform) => {
            const ground = TileMap.create({ tileset: ramps, columns: 6, rows: 8 });
            ground.fill(0, { row: 7, rows: 1 });
            ground.setTile(2, 6, 1, 0, transform);
            const s = Scene.create();
            const e = Entity.create({ sprite: rectSprite(8, 8), physic: true, blockedAt: 1, position: { x: 34, y: 60 }, gravity: { y: 1 } });
            s.add(ground); s.add(e);
            for (let i = 0; i < 30; i++) await frame(cam, () => s.draw(cam));
            return e.hitBox.bottom;
        };
        const normal = await land(), flipped = await land({ flippedX: true });
        check('transform : entité posée sur la pente retournée', Math.abs(normal - 106) < 0.01 && Math.abs(flipped - 102) < 0.01, `${normal} ${flipped}`);
    } finally {
        cam.deleteCamera(cam);
    }
});

await test('easing functions', async () => {
    const names = Object.getOwnPropertyNames(Bezier).filter((name) => typeof Bezier[name] === 'function');
    check('Bezier : 31 fonctions', names.length === 31, String(names.length));
    for (const name of names) {
        let detail = '', ok = true;
        // From the first value to the last one, going up and down
        for (const [from, to] of [[0, 1], [10, 100], [100, 40]]) {
            try {
                const values = [0, 0.25, 0.5, 0.75, 1].map((t) => Bezier[name](t, from, to - from, 1));
                const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.abs(to - from);
                if (!values.every(Number.isFinite) || !near(values[0], from) || !near(values[4], to)) { ok = false; detail = values.join(); }
            } catch (e) { ok = false; detail = e.message; }
        }
        check(`Bezier.${name} : du départ à l'arrivée`, ok, detail);
    }
});

window.__results = results;
window.__done = true;
