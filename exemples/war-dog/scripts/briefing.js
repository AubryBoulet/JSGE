// Script of the scene "briefing": the radio call before a level (run.next, see game.js).
// The lines are written letter by letter in the speech bubble of the one who speaks: a key shows the whole line, then the
// next one. The bubbles and the portrait are in project.json, the static over the picture is drawn here.
import { GameElement, Input, Sound, Sprite } from 'jsge';
import { newRun, run } from './game.js';
import { goTo, play, isLeaving, keyName, touchShown } from './common.js';

const COMMANDER = 'commander', JACK = 'jack';
const KRALL = 'krall';          // He talks in the bubble of the commander, in red
// The lines of each call: [who, text, sound heard behind Jack (optional)]
const CALLS = {
    level1: [
        [COMMANDER, 'Jack, this is Command. Do you read me?'],
        [JACK, 'Loud and clear, Commander. I hope this call comes with a paycheck.'],
        [COMMANDER, 'It does. The Iron Veil militia has taken Varkov. No flag, no uniform, no government to answer for them.'],
        [JACK, 'Somebody is paying for their bullets.'],
        [COMMANDER, 'Their leader, General Krall. He is preparing a coup. This country first, then all the others.'],
        [JACK, 'They all say that.'],
        [COMMANDER, 'This one has a laboratory. Whole villages disappeared around it. We do not know why.'],
        [JACK, '...I already hate this job.'],
        [COMMANDER, 'Cross the city, find his hangar, and stop him. Officially, you were never there.'],
        [JACK, 'Same as last time, then. Jack out.'],
    ],
    level2: [
        [COMMANDER, 'Good work, Jack. The city is quiet.'],
        [JACK, 'It was quiet before I came, too. Where is Krall?'],
        [COMMANDER, 'Behind the industrial zone. The Iron Veil closed it a month ago. Trucks go in at night. Full.'],
        [JACK, 'Full of what?'],
        [COMMANDER, 'Of people. The trucks come out empty.'],
        [JACK, '...'],
        [COMMANDER, 'Their riot squad guards the yards. Those shields stop bullets. Not blades.'],
        [JACK, 'Then I will knock on the door. Or go around it. Jack out.'],
    ],
    level3: [
        [JACK, 'Command, I found cages. Dozens of them. All empty.'],
        [COMMANDER, 'Then he no longer needs them. Krall is in the hangar, behind his base. You are close.'],
        [JACK, 'What does he do with all these people?'],
        [COMMANDER, 'Our last agent spoke of soldiers who never sleep, never eat and never ask why.'],
        [JACK, 'And where is he now, your last agent?'],
        [COMMANDER, 'On one of the posters, Jack.'],
        [COMMANDER, 'Their artillery covers the base: watch the ground. And we hear an engine near the gate. A big one.'],
        [JACK, 'Good. I was getting bored. Jack out.'],
    ],
    level4: [
        [JACK, 'Command, the tank is scrap. It no longer needs its machine gun, so I took it.'],
        [COMMANDER, 'You are carrying the gun of a tank?'],
        [JACK, 'It is heavier than my pistol. It is also faster. I am inside the hangar.'],
        [COMMANDER, 'What do you see?'],
        [JACK, 'Beds. Vats. And people, Commander. Doctors, workers... the whole village. They stand in the dark.'],
        [COMMANDER, 'Alive?'],
        [JACK, 'They do not answer. Wait. They just turned their heads. All of them.'],
        [COMMANDER, 'Krall has finished his work, then. They are not people anymore, Jack. Get out of there!'],
        [JACK, 'The gate just closed behind me. I will call you back.'],
    ],
    level5: [
        [JACK, 'Command. It is over. The people of Varkov are in this room. All of them.'],
        [COMMANDER, 'Alive?'],
        [JACK, 'They walked. They did not talk, they did not fear anything. I do not call that alive.'],
        [COMMANDER, 'So this is his army. First a village, then a country. He must not leave this place, Jack.'],
        [JACK, 'I found his notes. The people were only the first part. There is a second one, and it is not...', 'thud'],
        [JACK, '...'],
        [COMMANDER, 'Jack? What was that noise?'],
        [JACK, 'Something heavy. Behind the wall.', 'thud'],
        [COMMANDER, 'Jack, get out of there right n-'],
        [JACK, 'Quiet. I am cutting the radio.', 'thud'],
    ],
    level6: [
        [COMMANDER, 'Jack! Jack, answer me!'],
        [JACK, 'I am here. The second part was a robot. Now it is a lot of small parts.'],
        [COMMANDER, 'And Krall?'],
        [JACK, 'Not here. But there is a door at the back. And I hear engines.'],
        [COMMANDER, 'We see them. A convoy on the old highway, to the east. If he reaches the border, we lose him.'],
        [JACK, 'They left a motorbike behind. The keys are still on it.'],
        [COMMANDER, 'A motorbike against a convoy? With what weapon?'],
        [JACK, 'I still have the gun of the tank. And some wire.'],
        [COMMANDER, 'Nobody has used this road for years, Jack. Wrecks, holes... Watch the signs, one mistake will be enough.'],
        [JACK, 'Then I will not make one. Jack out.'],
    ],
    level7: [
        [COMMANDER, 'Jack, the convoy is gone! The border is thirty kilometers away, and we do not see Kr-', 'buzz'],
        [JACK, 'Commander? You are breaking up.'],
        [KRALL, 'He cannot hear you anymore, dog.', 'power_off'],
        [JACK, 'Krall.'],
        [KRALL, 'My soldiers. My tank. My machine. My convoy. One man did all this.'],
        [JACK, 'I was in a bad mood.'],
        [KRALL, 'I should have started with you, not with these peasants.'],
        [JACK, 'They had names.'],
        [KRALL, 'They had fear. I took it away from them. You, I will simply run over.'],
        [JACK, 'You will have to catch me first.'],
        [KRALL, 'Look behind you.', 'roar'],
    ],
    ending: [
        [COMMANDER, 'Jack! We hear you again! Where is Krall?'],
        [JACK, 'On the road. On the side of the road. And a little in the ditch.'],
        [COMMANDER, 'And his army?'],
        [JACK, 'Nobody is left to give the orders. Varkov can bury its people now.'],
        [COMMANDER, 'You saved more than one country today. Of course, we will deny everything.'],
        [JACK, 'Officially, I was never there. I know. One more thing, Commander. About that paycheck...'],
        [COMMANDER, 'What paych- ...Jack? You are breaking up. Jack?', 'codec_static'],
        [JACK, '...'],
        [JACK, 'Very funny. Jack out.'],
    ],
};
const BRIGHT = '#8dffba', DIM = '#2c6b47';
const RED = '#ff7a5e', DARK_RED = '#6b2c22';
const NEXT = ['Space', 'Enter', 'NumpadEnter', 'PadSouth', 'MouseLeft'];
const SKIP = ['Escape', 'PadEast', 'PadStart', 'TouchSkip']; // TouchSkip: button of the touch layout "dialog"
const BLIP_FRAMES = 4;  // A blip every 4 frames: one letter out of two
const CALL_FRAMES = 70; // The radio rings before the first line
const SWITCH_FRAMES = 18; // Static while the picture goes from one speaker to the other

let project;
let lines;              // Lines of this call
let line;               // Number of the current line, -1: the radio rings
let frames;
let picture;            // Canvas of the scrambled portrait
let shown;              // Who is on the picture
let intruder;           // Krall took the frequency
let switching;          // Frames of static left before the new face is clear

export function init(loaded) {
    project = loaded;
}

export function enter(scene) {
    lines = CALLS[run.next] ?? CALLS.level1;
    line = -1;
    frames = 0;
    shown = COMMANDER;
    intruder = false;
    switching = 0;
    Sound.stopMusic({ fade: 0.8 });
    play('codec_call');
    const face = scene.get('face');
    picture = Sprite.create({ dimensions: { width: face.sprite.width, height: face.sprite.height } });
    scene.add(GameElement.create({ sprite: picture, position: { ...face.position } }), 2);
    for (const who of [COMMANDER, JACK]) light(scene, who, false);
    scene.camera.postProcess = drawScreen;
}
export function leave(scene) {
    scene.camera.postProcess = null;
}

const place = (who) => who === KRALL ? COMMANDER : who;
const bubble = (scene, who) => scene.get(`${place(who)}Text`);
const speaker = () => lines[line]?.[0];

function light(scene, who, on) {
    const color = who === KRALL ? (on ? RED : DARK_RED) : on ? BRIGHT : DIM;
    bubble(scene, who).color = color;
    bubble(scene, who).border = { color, lineWidth: 2 };
    scene.get(`${place(who)}Name`).color = color;
}
function nextLine(scene) {
    line++;
    if (line >= lines.length) return end();
    const [who, text, noise] = lines[line];
    if (noise) { // Something happens around Jack
        play(noise);
        scene.camera.shake({ intensity: 7, duration: 0.5 });
        switching = SWITCH_FRAMES;
    }
    if (who === KRALL) intruder = true;
    const right = intruder ? KRALL : COMMANDER;
    scene.get('commanderName').value = right.toUpperCase();
    scene.get('frequency').value = intruder ? '???.??' : '141.80';
    for (const other of [right, JACK]) light(scene, other, other === who);
    bubble(scene, who).value = text;
    if (who !== shown) switching = SWITCH_FRAMES;
    shown = who;
}
function end() {
    newRun();
    play('codec_static');
    goTo(run.next ?? 'level1');
}

export function update(scene) {
    frames++;
    if (switching > 0) switching--;
    drawPicture(project.sprite(shown));
    const pad = Input.gamepads.length > 0;
    const hint = touchShown() && !pad ? '[TAP] NEXT' : `[${pad ? keyName('PadSouth') : 'SPACE'}] NEXT\u00a0\u00a0\u00a0\u00a0[${pad ? keyName('PadEast') : 'ESC'}] SKIP`;
    if (scene.get('hint').value !== hint) scene.get('hint').value = hint;
    if (isLeaving()) return;

    if (Input.wasPressed(...SKIP)) return end();
    if (line < 0) {
        if (frames > CALL_FRAMES || Input.wasPressed(...NEXT)) {
            play('codec_static');
            nextLine(scene);
        }
        return;
    }
    const text = bubble(scene, speaker());
    if (Input.wasPressed(...NEXT)) {
        if (text.revealed) nextLine(scene);
        else text.revealAll();
    } else if (!text.revealed && frames % BLIP_FRAMES === 0) play(`blip_${speaker()}`);
}

/** The portrait of the speaker with a bad reception: lines moved aside, a bar rolling down, static */
function drawPicture(sprite) {
    const { ctx, width, height } = picture;
    const weak = shown === COMMANDER ? 0.3 : 0.1; // The commander is hard to recognize
    const bad = line < 0 ? 1 : Math.max(weak, switching / SWITCH_FRAMES * 3, Math.sin(frames / 47) * Math.sin(frames / 13) * 0.9); // 1: very bad
    const bar = (frames * 1.3) % (height + 60) - 30;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#03130b';
    ctx.fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 2) {
        const near = Math.max(0, 1 - Math.abs(y - bar) / 14);
        const shift = Math.sin(y / 9 + frames / 6) * 1.5 + (Math.random() - 0.5) * (bad * 14 + near * 24);
        ctx.drawImage(sprite.image, 0, y, width, 2, Math.round(shift), y, width, 2);
    }
    for (let i = 0; i < 160 + bad * 900; i++) {
        ctx.fillStyle = Math.random() < 0.5 ? '#02130a' : '#6fd79b';
        ctx.globalAlpha = 0.25 + Math.random() * 0.5;
        ctx.fillRect(Math.floor(Math.random() * width), Math.floor(Math.random() * height), 1 + Math.floor(Math.random() * 4), 1);
    }
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#c8ffdc';
    ctx.fillRect(0, Math.round(bar) - 8, width, 16);
    ctx.globalAlpha = 1;
}

/** Over the whole screen: voice level, points of the bubbles, scan lines, dark corners (postProcess of the camera) */
function drawScreen(camera) {
    const ctx = camera.cameraCtx;
    const { width, height } = camera.dimensions;
    const scene = project.currentScene;
    if (scene.name !== 'briefing') return;
    ctx.save();
    const talking = line >= 0 && line < lines.length && !bubble(scene, speaker()).revealed;
    for (let i = 0; i < 12; i++) {
        const level = talking ? Math.round(2 + Math.abs(Math.sin(frames / 5 + i * 1.7) * Math.sin(frames / 11 + i)) * 12) : 2;
        ctx.fillStyle = talking ? BRIGHT : DIM;
        ctx.fillRect(width / 2 - 60 + i * 10, 280 - level, 7, level);
    }
    // The point of each bubble, on the side of its name
    for (const [who, x, side] of [[JACK, 226, 1], [COMMANDER, 414, -1]]) {
        ctx.beginPath();
        ctx.moveTo(x, 104); ctx.lineTo(x + side * 13, 112); ctx.lineTo(x, 120);
        ctx.fillStyle = '#04170d'; ctx.fill();
        ctx.strokeStyle = bubble(scene, who).color; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    for (let y = 0; y < height; y += 3) ctx.fillRect(0, y, width, 1);
    const corners = ctx.createRadialGradient(width / 2, height / 2, height * 0.45, width / 2, height / 2, width * 0.6);
    corners.addColorStop(0, 'rgba(0, 0, 0, 0)');
    corners.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
    ctx.fillStyle = corners;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
}
