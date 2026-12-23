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
// EndCard: the end screen's moving parts.
//   yas_result [score, total] -> score Text shows "score/total"
//   tap on the replay button (while the end screen is up) -> emits yas_replay
// The replay button pulses gently so it reads as tappable.
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EndCard = void 0;
let EndCard = class EndCard extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.pulse = 0.06;
        this.tapDelay = 0.6;
        this.evResult = APJS.EventManager.defineUserEventType('yas_result');
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.evReplay = APJS.EventManager.defineUserEventType('yas_replay');
        this.ready = false;
        this.active = false;
        this.t = 0;
        this.pressT = -1;
        this.sent = false;
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evResult, this.onResult, this);
        g.on(this.evPhase, this.onPhase, this);
        g.on(APJS.EventType.Touch, this.onTouch, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evResult, this.onResult, this);
        g.off(this.evPhase, this.onPhase, this);
        g.off(APJS.EventType.Touch, this.onTouch, this);
    }
    init() {
        if (this.ready) {
            return true;
        }
        if (!this.scoreText || !this.replayBtn) {
            return false;
        }
        this.text = this.scoreText.getComponent('Text');
        this.img = this.replayBtn.getComponent('Image');
        this.tf = this.replayBtn.getComponent('ScreenTransform');
        if (!this.text || !this.img || !this.tf) {
            return false;
        }
        this.ready = true;
        return true;
    }
    // yas_result [score, total]
    onResult(ev) {
        if (!this.init()) {
            return;
        }
        this.text.text = ev.args[0] + '/' + ev.args[1];
    }
    onPhase(ev) {
        this.active = ev.args[0] === 'end';
        this.t = 0;
        this.pressT = -1;
        this.sent = false;
    }
    onTouch(e) {
        if (!this.active || this.sent || !this.ready) {
            return;
        }
        const touch = e.args[0];
        if (touch.phase !== APJS.TouchPhase.Began) {
            return;
        }
        if (this.t < this.clamp(this.tapDelay, 0, 2, 0.6)) {
            return;
        }
        if (!APJS.TouchUtils.isScreenPointOnImage(touch.position, this.img)) {
            return;
        }
        this.sent = true;
        this.pressT = 0;
        const ev = APJS.EventManager.createEvent(this.evReplay);
        ev.args = [];
        APJS.EventManager.getGlobalEmitter().emit(ev);
    }
    onUpdate(dt) {
        if (!this.init()) {
            return;
        }
        this.t += dt;
        let s = 1 + Math.sin(this.t * Math.PI * 2 * 0.8) * this.clamp(this.pulse, 0, 0.2, 0.06);
        if (this.pressT >= 0) {
            this.pressT += dt;
            s = 1 - 0.15 * Math.max(0, 1 - this.pressT / 0.2);
        }
        this.tf.localScale = new APJS.Vector3f(s, s, 1);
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
    tooltip('How much the replay button pulses (0-0.2)'),
    slider(0, 0.2, 0.01)
], EndCard.prototype, "pulse", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds after the end screen appears before replay can be tapped (0-2)'),
    slider(0, 2, 0.1)
], EndCard.prototype, "tapDelay", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Score Text ("8/11")')
], EndCard.prototype, "scoreText", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Replay button image')
], EndCard.prototype, "replayBtn", void 0);
EndCard = __decorate([
    component()
], EndCard);
exports.EndCard = EndCard;
