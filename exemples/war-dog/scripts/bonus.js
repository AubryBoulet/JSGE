// Script of the templates "bonusTriple" and "bonusRapid", left by the zombies. State (assigns): kind, life (frames on the ground)
import { run, spawn, LIFE } from './game.js';
import { play } from './common.js';

export const BONUS_FRAMES = 480;
const CHANCE = 0.05, MOST = 16;     // Chance of a bonus for each zombie; there is one after 16 zombies without any
const SHOWN = 720, LAST = 180;      // Frames on the ground, the last ones it blinks

export function drop(at, zombie) {
    run.withoutBonus = (run.withoutBonus ?? 0) + 1;
    if (!zombie.big && Math.random() > CHANCE && run.withoutBonus < MOST) return;
    run.withoutBonus = 0;
    const hurt = LIFE - run.jack.life;  // The more he is hurt, the more it is a first aid kit
    const template = Math.random() < hurt * 0.14 ? 'medkitTop' : Math.random() < 0.5 ? 'bonusTriple' : 'bonusRapid';
    spawn(template, { x: at.x - 16, y: at.y - 16 }, {}, { life: SHOWN });
}

export function update(bonus) {
    if (bonus.life === null) return;    // Placed in the editor: it stays there
    if (--bonus.life <= 0) return bonus.destroy();
    bonus.opacity = bonus.life < LAST && Math.floor(bonus.life / 8) % 2 ? 0.3 : 1;
}

export function take(jack, bonus) {
    if (jack.group !== 'player' || jack.dying || bonus.taken) return;
    if (bonus.kind === 'life') {
        if (jack.life >= LIFE) return;
        jack.life = Math.min(LIFE, jack.life + 2);
        play('pickup');
    } else {
        jack[bonus.kind] = BONUS_FRAMES;
        play('bonus');
    }
    bonus.taken = true;
    bonus.destroy();
}

/** The time left of each bonus, at the bottom of the screen (postProcess of the camera) */
export function drawBonusBars(ctx) {
    [['triple', 'TRIPLE SHOT', '#ff9d52'], ['rapid', 'RAPID FIRE', '#6cc4ff']].filter(([kind]) => run.jack[kind] > 0).forEach(([kind, label, color], i) => {
        const y = 332 - i * 24;
        ctx.fillStyle = '#140d10cc';
        ctx.fillRect(10, y - 4, 152, 20);
        ctx.fillStyle = color;
        ctx.fillRect(14, y + 10, Math.round(144 * run.jack[kind] / BONUS_FRAMES), 3);
        ctx.font = '16px VT323, monospace';
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillText(label, 14, y + 7);
    });
}
