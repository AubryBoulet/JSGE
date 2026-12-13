// Script of the template "tracer": the bullets of the machine gun of the levels seen from above, in all directions. State (assigns): damage, life (frames)
import { spawn } from './game.js';
import { hurtZombie } from './zombie.js';
import { hurtRobot } from './robot.js';

export function update(bullet) {
    const { left, right, top, bottom } = bullet.blocked;
    if (left || right || top || bottom) {
        spawn('spark', { x: bullet.position.x - 5, y: bullet.position.y - 12 });
        return bullet.destroy();
    }
    if (--bullet.life <= 0) bullet.destroy();
}

export function hit(bullet, zombie) {
    if (bullet.used) return; // One zombie for each bullet
    bullet.used = true;
    if (zombie.boss) hurtRobot(zombie, bullet);
    else hurtZombie(zombie, bullet);
    bullet.destroy();
}
