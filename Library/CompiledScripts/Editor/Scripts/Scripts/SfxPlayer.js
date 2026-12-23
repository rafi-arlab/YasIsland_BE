const APJS = globalThis.orion['@orion/orion-sdk/EditorFramework'].APJS;

const {BasicScriptNode} = require('../../BasicScriptNode');
const {
  customNode,
  component,
  input,
  output,
  serializeSceneObjectFlag,
  serializeProperty,
  label, readOnly, slider, spinBox, dropDown,
  textArea, header, showIf, tooltip, separator,
  space, groupBegin, groupEnd, disablePin,
} = require('../../OrionDecorators');

"use strict";
// SfxPlayer: plays every sound in the effect; the gameplay scripts never touch audio.
//   yas_countdown            -> countdown tick (each "Game Starts in N Sec" step)
//   yas_question (first one) -> game start sting
//   yas_phase 'question'     -> thinking loop, starts after a short delay (longer on the first
//                               question so it doesn't sit under the start sting)
//   leaving 'question'       -> thinking loop fades out
//   yas_answer               -> correct or wrong
//   yas_phase 'end'          -> final score
//   yas_phase 'intro'        -> everything stops (restart, replay, recording start)
// Each sound is an Audio Player object whose AudioComponent holds the clip.
// The source files are mastered to -9 dBFS peak because TikTok boosts effect audio ~5 dB.
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SfxPlayer = void 0;
let SfxPlayer = class SfxPlayer extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.loopVolume = 70;
        this.loopDelayFirst = 1.2;
        this.loopDelay = 0.2;
        this.loopFade = 0.15;
        this.logPlays = false;
        this.evCountdown = APJS.EventManager.defineUserEventType('yas_countdown');
        this.evQuestion = APJS.EventManager.defineUserEventType('yas_question');
        this.evAnswer = APJS.EventManager.defineUserEventType('yas_answer');
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.ready = false;
        this.tick = null;
        this.start = null;
        this.correct = null;
        this.wrong = null;
        this.fin = null;
        this.loop = null;
        this.firstQuestion = false;
        this.loopWait = -1; // seconds until the loop starts, -1 = not scheduled
        this.loopOn = false;
        this.fadeT = -1; // seconds into the loop fade-out, -1 = not fading
        this.clock = 0;
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evCountdown, this.onCountdown, this);
        g.on(this.evQuestion, this.onQuestion, this);
        g.on(this.evAnswer, this.onAnswer, this);
        g.on(this.evPhase, this.onPhase, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evCountdown, this.onCountdown, this);
        g.off(this.evQuestion, this.onQuestion, this);
        g.off(this.evAnswer, this.onAnswer, this);
        g.off(this.evPhase, this.onPhase, this);
    }
    init() {
        if (this.ready) {
            return true;
        }
        if (!this.tickObj || !this.startObj || !this.correctObj || !this.wrongObj || !this.finalObj || !this.loopObj) {
            return false;
        }
        this.tick = this.audio(this.tickObj);
        this.start = this.audio(this.startObj);
        this.correct = this.audio(this.correctObj);
        this.wrong = this.audio(this.wrongObj);
        this.fin = this.audio(this.finalObj);
        this.loop = this.audio(this.loopObj);
        this.ready = true;
        return true;
    }
    audio(o) {
        return o.getComponent('AudioComponent') || null;
    }
    // ---------------------------------------------------------------- events
    onCountdown() {
        if (!this.init()) {
            return;
        }
        this.play(this.tick, 'tick');
    }
    // yas_question [index, total, questionTexture, indicatorTexture]
    onQuestion(ev) {
        if (!this.init()) {
            return;
        }
        this.firstQuestion = ev.args[0] === 0;
        if (this.firstQuestion) {
            this.play(this.start, 'start');
        }
    }
    // yas_answer [pickedTrue, isRight, hasClip]
    onAnswer(ev) {
        if (!this.init()) {
            return;
        }
        this.stopLoop(true);
        if (ev.args[1]) {
            this.play(this.correct, 'correct');
        }
        else {
            this.play(this.wrong, 'wrong');
        }
    }
    onPhase(ev) {
        if (!this.init()) {
            return;
        }
        const p = ev.args[0];
        if (p === 'question') {
            this.loopWait = this.firstQuestion
                ? this.clamp(this.loopDelayFirst, 0, 3, 1.2)
                : this.clamp(this.loopDelay, 0, 2, 0.2);
            return;
        }
        this.stopLoop(p !== 'intro');
        if (p === 'intro') {
            this.stopAll();
        }
        else if (p === 'end') {
            this.play(this.fin, 'final');
        }
    }
    // ---------------------------------------------------------------- loop
    onUpdate(dt) {
        if (!this.ready) {
            return;
        }
        this.clock += dt;
        if (this.loopWait >= 0) {
            this.loopWait -= dt;
            if (this.loopWait < 0) {
                this.startLoop();
            }
        }
        if (this.fadeT >= 0 && this.loop) {
            this.fadeT += dt;
            const f = this.clamp(this.loopFade, 0.05, 1, 0.15);
            const k = Math.max(0, 1 - this.fadeT / f);
            this.loop.volume = this.clamp(this.loopVolume, 0, 100, 70) * k;
            if (k <= 0) {
                this.loop.stop();
                this.fadeT = -1;
            }
        }
    }
    startLoop() {
        if (!this.loop) {
            return;
        }
        this.fadeT = -1;
        this.loop.loopCount = -1;
        this.loop.volume = this.clamp(this.loopVolume, 0, 100, 70);
        this.loop.stop();
        this.loop.play();
        this.loopOn = true;
        this.log('loop', this.loop);
    }
    stopLoop(fade) {
        this.loopWait = -1;
        if (!this.loopOn || !this.loop) {
            return;
        }
        this.loopOn = false;
        if (fade) {
            this.fadeT = 0;
        }
        else {
            this.fadeT = -1;
            this.loop.stop();
        }
    }
    stopAll() {
        const all = [this.tick, this.start, this.correct, this.wrong, this.fin];
        for (let i = 0; i < all.length; i++) {
            const a = all[i];
            if (a) {
                a.stop();
            }
        }
    }
    // ---------------------------------------------------------------- helpers
    play(a, name) {
        if (!a) {
            return;
        }
        a.stop(); // retrigger from the start
        a.play();
        this.log(name, a);
    }
    log(name, a) {
        if (this.logPlays) {
            console.log('[Sfx] ' + name + ' at ' + this.clock.toFixed(2) + ' s (clip ' + a.duration.toFixed(2) + ' s)');
        }
    }
    clamp(v, lo, hi, def) {
        if (!Number.isFinite(v)) {
            return def;
        }
        return Math.min(hi, Math.max(lo, v));
    }
};
__decorate([
    serializeProperty,
    tooltip('Thinking loop volume (0-100)'),
    slider(0, 100, 1)
], SfxPlayer.prototype, "loopVolume", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds before the thinking loop starts on the first question, after the start sting (0-3)'),
    slider(0, 3, 0.05)
], SfxPlayer.prototype, "loopDelayFirst", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds before the thinking loop starts on the other questions (0-2)'),
    slider(0, 2, 0.05)
], SfxPlayer.prototype, "loopDelay", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds for the thinking loop to fade out when an answer is picked (0.05-1)'),
    slider(0.05, 1, 0.05)
], SfxPlayer.prototype, "loopFade", void 0);
__decorate([
    serializeProperty,
    tooltip('Log every sound played to the console (for checking timing)')
], SfxPlayer.prototype, "logPlays", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: countdown tick')
], SfxPlayer.prototype, "tickObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: game start sting')
], SfxPlayer.prototype, "startObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: correct answer')
], SfxPlayer.prototype, "correctObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: wrong answer')
], SfxPlayer.prototype, "wrongObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: final score')
], SfxPlayer.prototype, "finalObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Audio Player: thinking loop')
], SfxPlayer.prototype, "loopObj", void 0);
SfxPlayer = __decorate([
    component()
], SfxPlayer);
exports.SfxPlayer = SfxPlayer;
