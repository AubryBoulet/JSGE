// Script of the templates "medkit" and "checkpoint"
import { run, LIFE } from './game.js';
import { play } from './common.js';

/** Jack walks on the first aid kit: left there when he does not need it */
export function heal(jack, medkit) {
    if (jack.group !== 'player' || jack.life >= LIFE || jack.dying) return;
    jack.life = Math.min(LIFE, jack.life + medkit.heal);
    play('pickup');
    medkit.destroy();
}

/** The radio: Jack starts again there when he dies */
export function reach(jack, radio) {
    if (jack.group !== 'player' || jack.dying || run.checkpoint?.name === radio.name) return;
    const before = run.checkpoint;
    if (before && before.x > radio.position.x) return; // An older one
    run.checkpoint = { name: radio.name, x: radio.position.x, y: radio.position.y + radio.sprite.height - 101, kills: run.kills };
    radio.lit = 120;
    play('checkpoint');
}
