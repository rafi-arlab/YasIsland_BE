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
// YasFlow: owns the game flow. Intro (3-2-1 countdown) -> 11 TRUE/FALSE questions -> end card.
// Holds the answer key, the question / indicator images and the clips, keeps the score and
// broadcasts what happens as events. The other scripts only listen and draw:
//   ScreenFader (screens), AnswerView (question + buttons), ClipPlayer (video), EndCard (score + replay).
// It also swaps the countdown image itself (that is flow timing, not a view).
//
// Events it emits (args):
//   yas_phase    [phase]  'intro' | 'question' | 'answered' | 'clip' | 'swap' | 'end'
//                         ('swap' = the answered question fades out before the next one)
//   yas_question [index, total, questionTexture, indicatorTexture]
//   yas_answer   [pickedTrue, isRight, hasClip]
//   yas_clip     [videoTexture]
//   yas_result   [score, total]
//   yas_countdown [step, steps]  each time the countdown image changes (step 0 = "3 Sec")
// Events it listens to: yas_pick [side] (TiltInput), yas_clip_done (ClipPlayer),
//   yas_replay (EndCard), RecordStart.
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.YasFlow = void 0;
let YasFlow = class YasFlow extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Theme & Assets
        this.questions = [];
        this.indicators = [];
        this.answers = [];
        this.clips = [];
        this.clipForQuestion = [];
        this.countdownTextures = [];
        // ---- Gameplay Tuning
        this.countdownStep = 1;
        this.feedbackTime = 1.2;
        this.clipTimeout = 10;
        this.swapTime = 0.3;
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.evQuestion = APJS.EventManager.defineUserEventType('yas_question');
        this.evAnswer = APJS.EventManager.defineUserEventType('yas_answer');
        this.evClip = APJS.EventManager.defineUserEventType('yas_clip');
        this.evResult = APJS.EventManager.defineUserEventType('yas_result');
        this.evCountdown = APJS.EventManager.defineUserEventType('yas_countdown');
        this.evPick = APJS.EventManager.defineUserEventType('yas_pick');
        this.evClipDone = APJS.EventManager.defineUserEventType('yas_clip_done');
        this.evReplay = APJS.EventManager.defineUserEventType('yas_replay');
        this.initDone = false;
        this.countdownImg = undefined;
        this.phase = 'none';
        this.phaseTime = 0;
        this.qIndex = -1;
        this.score = 0;
        this.shownStep = -1;
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evPick, this.onPick, this);
        g.on(this.evClipDone, this.onClipDone, this);
        g.on(this.evReplay, this.onReplay, this);
        g.on(APJS.EventType.RecordStart, this.onRecordStart, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evPick, this.onPick, this);
        g.off(this.evClipDone, this.onClipDone, this);
        g.off(this.evReplay, this.onReplay, this);
        g.off(APJS.EventType.RecordStart, this.onRecordStart, this);
    }
    onUpdate(dt) {
        if (!this.initDone) {
            // serialized refs resolve after onStart
            if (this.questions.length === 0 || !this.countdownObj) {
                return;
            }
            this.countdownImg = this.countdownObj.getComponent('Image');
            this.initDone = true;
            console.log('[Yas] ready: ' + this.total() + ' questions, ' + this.clips.length + ' clips');
            this.restart();
            return;
        }
        this.phaseTime += dt;
        if (this.phase === 'intro') {
            const step = this.clamp(this.countdownStep, 0.5, 2, 1);
            const n = this.countdownTextures.length;
            const k = Math.floor(this.phaseTime / step);
            if (k >= n) {
                this.nextQuestion();
                return;
            }
            this.showCountdown(k);
        }
        else if (this.phase === 'answered') {
            if (this.phaseTime >= this.clamp(this.feedbackTime, 0.4, 3, 1.2)) {
                const clip = this.clipOf(this.qIndex);
                if (clip) {
                    this.setPhase('clip');
                    this.emit(this.evClip, [clip]);
                }
                else {
                    this.setPhase('swap');
                }
            }
        }
        else if (this.phase === 'clip') {
            if (this.phaseTime >= this.clamp(this.clipTimeout, 3, 20, 10)) {
                console.log('[Yas] clip timeout on Q' + (this.qIndex + 1));
                this.setPhase('swap');
            }
        }
        else if (this.phase === 'swap') {
            if (this.phaseTime >= this.clamp(this.swapTime, 0.05, 1.5, 0.3)) {
                if (this.qIndex + 1 < this.total()) {
                    this.nextQuestion();
                }
                else {
                    this.showResult();
                }
            }
        }
    }
    // ---------------------------------------------------------------- flow
    restart() {
        this.qIndex = -1;
        this.score = 0;
        this.shownStep = -1;
        this.setPhase('intro');
        this.showCountdown(0);
    }
    nextQuestion() {
        this.qIndex++;
        const i = this.qIndex;
        const ind = i < this.indicators.length ? this.indicators[i] : null;
        this.emit(this.evQuestion, [i, this.total(), this.questions[i], ind]);
        this.setPhase('question');
    }
    resolve(pickedTrue) {
        const i = this.qIndex;
        const correct = i < this.answers.length ? this.answers[i] : true;
        const ok = pickedTrue === correct;
        if (ok) {
            this.score++;
        }
        const hasClip = this.clipOf(i) !== null;
        console.log('[Yas] Q' + (i + 1) + ' picked ' + (pickedTrue ? 'TRUE' : 'FALSE') + ' (answer ' + (correct ? 'TRUE' : 'FALSE') + ') -> ' + this.score + '/' + this.total() + (hasClip ? ' + clip' : ''));
        this.setPhase('answered');
        this.emit(this.evAnswer, [pickedTrue, ok, hasClip]);
    }
    showResult() {
        this.setPhase('end');
        this.emit(this.evResult, [this.score, this.total()]);
        console.log('[Yas] end: ' + this.score + '/' + this.total());
    }
    setPhase(p) {
        this.phase = p;
        this.phaseTime = 0;
        this.emit(this.evPhase, [p]);
    }
    showCountdown(k) {
        if (k === this.shownStep || !this.countdownImg) {
            return;
        }
        if (k < 0 || k >= this.countdownTextures.length) {
            return;
        }
        this.shownStep = k;
        this.countdownImg.texture = this.countdownTextures[k];
        this.emit(this.evCountdown, [k, this.countdownTextures.length]);
    }
    // ---------------------------------------------------------------- input
    onPick(ev) {
        if (this.phase !== 'question') {
            return;
        }
        const side = ev.args[0];
        // TRUE is the left button, FALSE the right one
        if (side === 'left') {
            this.resolve(true);
        }
        else if (side === 'right') {
            this.resolve(false);
        }
    }
    onClipDone() {
        if (this.phase === 'clip') {
            this.setPhase('swap');
        }
    }
    onReplay() {
        if (this.initDone && this.phase === 'end') {
            this.restart();
        }
    }
    onRecordStart() {
        if (this.initDone) {
            this.restart();
        }
    }
    // ---------------------------------------------------------------- helpers
    total() {
        return this.questions.length;
    }
    clipOf(i) {
        if (i < 0 || i >= this.clipForQuestion.length) {
            return null;
        }
        const c = Math.floor(this.clipForQuestion[i]);
        if (!Number.isFinite(c) || c < 0 || c >= this.clips.length) {
            return null;
        }
        return this.clips[c] || null;
    }
    emit(type, args) {
        const ev = APJS.EventManager.createEvent(type);
        ev.args = args;
        APJS.EventManager.getGlobalEmitter().emit(ev);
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
    tooltip('Question images, in order')
], YasFlow.prototype, "questions", void 0);
__decorate([
    serializeProperty,
    tooltip('"Question N of 11" images, same order as the questions')
], YasFlow.prototype, "indicators", void 0);
__decorate([
    serializeProperty,
    tooltip('Correct answer per question: ticked = TRUE, unticked = FALSE')
], YasFlow.prototype, "answers", void 0);
__decorate([
    serializeProperty,
    tooltip('Video clips (MP4 textures)')
], YasFlow.prototype, "clips", void 0);
__decorate([
    serializeProperty,
    tooltip('Clip to play after each question: index into Clips, -1 = no clip')
], YasFlow.prototype, "clipForQuestion", void 0);
__decorate([
    serializeProperty,
    tooltip('Countdown images: "3 Sec", "2 Sec", "1 Sec"')
], YasFlow.prototype, "countdownTextures", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds per countdown step (0.5-2)'),
    slider(0.5, 2, 0.1)
], YasFlow.prototype, "countdownStep", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds the picked answer and tick/cross stay before the clip or next question (0.4-3)'),
    slider(0.4, 3, 0.1)
], YasFlow.prototype, "feedbackTime", void 0);
__decorate([
    serializeProperty,
    tooltip('Longest a clip may run before the game moves on anyway (3-20)'),
    slider(3, 20, 0.5)
], YasFlow.prototype, "clipTimeout", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds a question fades out before the next one (match ScreenFader fade, 0.05-1.5)'),
    slider(0.05, 1.5, 0.05)
], YasFlow.prototype, "swapTime", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Countdown image object on the start screen')
], YasFlow.prototype, "countdownObj", void 0);
YasFlow = __decorate([
    component()
], YasFlow);
exports.YasFlow = YasFlow;
