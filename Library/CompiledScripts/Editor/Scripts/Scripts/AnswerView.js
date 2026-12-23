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
// AnswerView: draws the question screen.
//   yas_question -> sets the question and "Question N of 11" images, both buttons back to white
//   yas_lean     -> the button the head leans toward grows a little (shows the tilt is counting)
//   yas_answer   -> picked button turns yellow and pops, the other one dims, tick or cross pops in
//   yas_phase 'clip' -> picked button slides to the centre, the other button, badge and
//                       indicator fade out (the clip plays underneath)
// Everything is recomputed from timers each frame (never read back), and it only writes
// `opacity`, so ScreenFader's colour-alpha fade multiplies on top.
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnswerView = void 0;
let AnswerView = class AnswerView extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.buttonOffset = 125;
        this.badgeOffset = 16;
        this.dimOpacity = 0.5;
        this.leanGrow = 0.08;
        this.slideTime = 0.35;
        this.evQuestion = APJS.EventManager.defineUserEventType('yas_question');
        this.evLean = APJS.EventManager.defineUserEventType('yas_lean');
        this.evAnswer = APJS.EventManager.defineUserEventType('yas_answer');
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.ready = false;
        this.btnY = 0;
        this.badgeY = 0;
        this.picked = 0; // 0 none, 1 TRUE, 2 FALSE
        this.answerT = -1; // seconds since the answer, -1 = not answered
        this.slideT = -1; // seconds since the slide started, -1 = not sliding
        this.leanT = 0; // smoothed lean amount toward TRUE
        this.leanF = 0; // smoothed lean amount toward FALSE
        this.leanTargetT = 0;
        this.leanTargetF = 0;
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evQuestion, this.onQuestion, this);
        g.on(this.evLean, this.onLean, this);
        g.on(this.evAnswer, this.onAnswer, this);
        g.on(this.evPhase, this.onPhase, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evQuestion, this.onQuestion, this);
        g.off(this.evLean, this.onLean, this);
        g.off(this.evAnswer, this.onAnswer, this);
        g.off(this.evPhase, this.onPhase, this);
    }
    init() {
        if (this.ready) {
            return true;
        }
        if (!this.questionObj || !this.indicatorObj || !this.trueBtn || !this.falseBtn || !this.badgeObj) {
            return false;
        }
        this.qImg = this.questionObj.getComponent('Image');
        this.iImg = this.indicatorObj.getComponent('Image');
        this.tImg = this.trueBtn.getComponent('Image');
        this.fImg = this.falseBtn.getComponent('Image');
        this.bImg = this.badgeObj.getComponent('Image');
        this.tTf = this.trueBtn.getComponent('ScreenTransform');
        this.fTf = this.falseBtn.getComponent('ScreenTransform');
        this.bTf = this.badgeObj.getComponent('ScreenTransform');
        if (!this.qImg || !this.iImg || !this.tImg || !this.fImg || !this.bImg || !this.tTf || !this.fTf || !this.bTf) {
            return false;
        }
        // only y is read back: nothing animates it
        this.btnY = this.tTf.anchoredPosition.y;
        this.badgeY = this.bTf.anchoredPosition.y;
        this.ready = true;
        return true;
    }
    // ---------------------------------------------------------------- events
    // yas_question [index, total, questionTexture, indicatorTexture]
    onQuestion(ev) {
        if (!this.init()) {
            return;
        }
        const a = ev.args;
        const qTex = a[2];
        const iTex = a[3];
        if (qTex) {
            this.qImg.texture = qTex;
        }
        if (iTex) {
            this.iImg.texture = iTex;
        }
        if (this.trueOff) {
            this.tImg.texture = this.trueOff;
        }
        if (this.falseOff) {
            this.fImg.texture = this.falseOff;
        }
        this.picked = 0;
        this.answerT = -1;
        this.slideT = -1;
        this.leanT = 0;
        this.leanF = 0;
        this.leanTargetT = 0;
        this.leanTargetF = 0;
    }
    // yas_lean [side, amount 0..1]
    onLean(ev) {
        const side = ev.args[0];
        const amt = ev.args[1];
        this.leanTargetT = side === 'left' ? amt : 0;
        this.leanTargetF = side === 'right' ? amt : 0;
    }
    // yas_answer [pickedTrue, isRight, hasClip]
    onAnswer(ev) {
        if (!this.init()) {
            return;
        }
        const pickedTrue = ev.args[0];
        const isRight = ev.args[1];
        this.picked = pickedTrue ? 1 : 2;
        this.answerT = 0;
        this.leanTargetT = 0;
        this.leanTargetF = 0;
        if (pickedTrue && this.trueOn) {
            this.tImg.texture = this.trueOn;
        }
        if (!pickedTrue && this.falseOn) {
            this.fImg.texture = this.falseOn;
        }
        const badge = isRight ? this.goodTex : this.wrongTex;
        if (badge) {
            this.bImg.texture = badge;
        }
    }
    onPhase(ev) {
        const p = ev.args[0];
        if (p === 'clip') {
            this.slideT = 0;
        }
    }
    // ---------------------------------------------------------------- drawing
    onUpdate(dt) {
        if (!this.init()) {
            return;
        }
        const off = this.clamp(this.buttonOffset, 60, 250, 125);
        const k = Math.min(1, dt / 0.08);
        this.leanT += (this.leanTargetT - this.leanT) * k;
        this.leanF += (this.leanTargetF - this.leanF) * k;
        if (this.answerT >= 0) {
            this.answerT += dt;
        }
        if (this.slideT >= 0) {
            this.slideT += dt;
        }
        // slide progress 0..1 (eased)
        const sp = this.slideT >= 0 ? this.ease(Math.min(1, this.slideT / this.clamp(this.slideTime, 0.1, 1, 0.35))) : 0;
        const grow = this.clamp(this.leanGrow, 0, 0.3, 0.08);
        const dim = this.clamp(this.dimOpacity, 0, 1, 0.5);
        let tx = -off, fx = off;
        let tOp = 1, fOp = 1;
        let tS = 1 + grow * this.leanT, fS = 1 + grow * this.leanF;
        let bOp = 0, bS = 0;
        if (this.picked !== 0) {
            const pop = this.popScale(this.answerT, 0.3); // picked button: 1.12 -> 1
            const dimP = Math.min(1, this.answerT / 0.15); // other button dims over 0.15 s
            if (this.picked === 1) {
                tS = pop;
                fS = 1;
                fOp = (1 - dimP * (1 - dim)) * (1 - sp);
                tx = -off * (1 - sp);
            }
            else {
                fS = pop;
                tS = 1;
                tOp = (1 - dimP * (1 - dim)) * (1 - sp);
                fx = off * (1 - sp);
            }
            const bt = this.answerT - 0.08; // badge lands just after the button
            bS = bt <= 0 ? 0 : this.backOut(Math.min(1, bt / 0.3));
            bOp = (bt <= 0 ? 0 : Math.min(1, bt / 0.1)) * (1 - sp);
            const bx = this.clamp(this.badgeOffset, 0, 120, 16);
            this.bTf.anchoredPosition = new APJS.Vector2f(this.picked === 1 ? -bx - off * sp : bx + off * sp, this.badgeY);
        }
        this.tTf.anchoredPosition = new APJS.Vector2f(tx, this.btnY);
        this.fTf.anchoredPosition = new APJS.Vector2f(fx, this.btnY);
        this.tTf.localScale = new APJS.Vector3f(tS, tS, 1);
        this.fTf.localScale = new APJS.Vector3f(fS, fS, 1);
        this.bTf.localScale = new APJS.Vector3f(bS, bS, 1);
        this.tImg.opacity = tOp;
        this.fImg.opacity = fOp;
        this.bImg.opacity = bOp;
        this.iImg.opacity = 1 - sp;
    }
    // 1.12 at t=0 easing back to 1 over `dur`
    popScale(t, dur) {
        const p = Math.min(1, Math.max(0, t / dur));
        return 1 + 0.12 * (1 - this.ease(p));
    }
    backOut(p) {
        const s = 1.7;
        const q = p - 1;
        return 1 + (s + 1) * q * q * q + s * q * q;
    }
    ease(p) {
        return p * p * (3 - 2 * p);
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
    tooltip('TRUE button, normal')
], AnswerView.prototype, "trueOff", void 0);
__decorate([
    serializeProperty,
    tooltip('TRUE button, picked (yellow)')
], AnswerView.prototype, "trueOn", void 0);
__decorate([
    serializeProperty,
    tooltip('FALSE button, normal')
], AnswerView.prototype, "falseOff", void 0);
__decorate([
    serializeProperty,
    tooltip('FALSE button, picked (yellow)')
], AnswerView.prototype, "falseOn", void 0);
__decorate([
    serializeProperty,
    tooltip('Tick badge (right answer)')
], AnswerView.prototype, "goodTex", void 0);
__decorate([
    serializeProperty,
    tooltip('Cross badge (wrong answer)')
], AnswerView.prototype, "wrongTex", void 0);
__decorate([
    serializeProperty,
    tooltip('Distance of each button from the centre, px (60-250)'),
    slider(60, 250, 1)
], AnswerView.prototype, "buttonOffset", void 0);
__decorate([
    serializeProperty,
    tooltip('Distance of the tick/cross from the centre, px (0-120)'),
    slider(0, 120, 1)
], AnswerView.prototype, "badgeOffset", void 0);
__decorate([
    serializeProperty,
    tooltip('Opacity of the button that was not picked (0-1)'),
    slider(0, 1, 0.05)
], AnswerView.prototype, "dimOpacity", void 0);
__decorate([
    serializeProperty,
    tooltip('How much the leaned-toward button grows while tilting (0-0.3)'),
    slider(0, 0.3, 0.01)
], AnswerView.prototype, "leanGrow", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds for the picked answer to slide to the centre (0.1-1)'),
    slider(0.1, 1, 0.05)
], AnswerView.prototype, "slideTime", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Question image')
], AnswerView.prototype, "questionObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('"Question N of 11" image')
], AnswerView.prototype, "indicatorObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('TRUE button (left)')
], AnswerView.prototype, "trueBtn", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('FALSE button (right)')
], AnswerView.prototype, "falseBtn", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Tick/cross badge')
], AnswerView.prototype, "badgeObj", void 0);
AnswerView = __decorate([
    component()
], AnswerView);
exports.AnswerView = AnswerView;
