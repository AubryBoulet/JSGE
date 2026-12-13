// Script of the templates "jackBullet" and "enemyBullet". What stops them is in the templates: blockedAt 1 for the ones of
// Jack (the barrels, elevation 1, and the walls, elevation 2), blockedAt 2 for the enemies (the walls only).
// State (assigns): damage, life (frames before it disappears)
import { centerOf, hurtEnemy, hurtJack, lightFuse } from './game.js';

const FADE = 5;

export function update(bullet) {
    const { left, right, top, bottom } = bullet.blocked;
    if (left || right || top || bottom) bullet.life = Math.min(bullet.life, FADE); // A wall, during the last move
    if (--bullet.life <= 0) return bullet.destroy();
    if (bullet.life < FADE) {
        bullet.velocity = { x: 0, y: 0 };
        bullet.opacity = bullet.life / FADE;
    }
}

export function hit(bullet, other) {
    if (bullet.life < FADE) return; // Already stopped
    const direction = Math.sign(bullet.velocity.x);
    if (other.group === 'barrel') lightFuse(other, 2);
    else if (other.group === 'enemy') hurtEnemy(other, bullet.damage, direction, { at: { x: centerOf(other).x, y: centerOf(bullet).y } });
    else hurtJack(other, bullet.damage, direction);
    bullet.destroy();
}
