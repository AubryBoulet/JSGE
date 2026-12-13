// Script of the templates "barrel", "explosion" and "spark"
import { explode } from './game.js';

/** A bullet or another barrel lit its fuse (frames before the explosion) */
export function update(barrel) {
    if (barrel.fuse > 0 && --barrel.fuse === 0) explode(barrel);
}

/** The explosion and the spark disappear after their last picture (life: frames) */
export function burn(explosion) {
    if (--explosion.life <= 0) explosion.destroy();
}
