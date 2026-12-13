// Script of the templates "shell" (it falls on the ground or on a platform, then explodes), "target" (where it will fall)
// and "smoke". Used by the tank and by the artillery of level 3.
// State (assigns): life (frames)
import { run, spawn, centerOf, hurtJack, blast } from './game.js';

const GRAVITY = 0.22;                   // As in the template
const RADIUS = 46;                      // Around the explosion
const DAMAGE = 1;

/** A shell from a point, falling at x, at the height of the ground of Jack, after these frames */
export function fireShell(from, x, frames) {
    const ground = groundOfJack();
    const shell = spawn('shell', { x: from.x - 13, y: from.y - 7 }, { velocity: { x: (x - from.x) / frames, y: 0 } });
    shell.fallSpeed = (ground - from.y - GRAVITY * frames * frames / 2) / frames;
    spawn('target', { x: x - 26, y: ground - 10 }, {}, { life: frames });
}
/** The feet of Jack when he stands, else the main ground */
let last = 313;
function groundOfJack() {
    const { jack } = run;
    if (jack.grounded) last = jack.hitBox.bottom;
    return last;
}

export function update(shell) {
    const { left, right, top, bottom } = shell.blocked;
    shell.rotate(Math.atan2(shell.fallSpeed, shell.velocity.x) * 180 / Math.PI, { relative: false });
    if (!(left || right || top || bottom) && --shell.life > 0) return;
    const center = centerOf(shell), jack = centerOf(run.jack);
    blast({ x: center.x, y: shell.hitBox.bottom });
    // The nearest point of Jack: his feet count as much as his middle
    const y = Math.min(Math.max(center.y, run.jack.hitBox.top), run.jack.hitBox.bottom);
    if (Math.hypot(jack.x - center.x, (y - center.y) * 1.3) < RADIUS) hurtJack(run.jack, DAMAGE, Math.sign(jack.x - center.x) || 1);
    shell.destroy();
}
export function target(mark) {
    mark.opacity = Math.floor(mark.life / 4) % 2 ? 0.45 : 1;
    if (--mark.life <= 0) mark.destroy();
}
export function smoke(puff) {
    puff.velocity = { x: 0.4, y: -1 };
    puff.opacity = Math.max(0, puff.life / 50) * 0.7;
    if (--puff.life <= 0) puff.destroy();
}
