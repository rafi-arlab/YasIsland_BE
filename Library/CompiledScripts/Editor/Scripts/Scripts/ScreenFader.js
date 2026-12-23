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
// ScreenFader: fades whole screens in and out instead of switching them (from TriviaFC).
// It owns which screen group is showing. On every phase change each group
// fades toward its target over `fade` seconds (0.3 s by default):
//   intro                       -> start screen
//   question / answered / clip  -> game screen
//   swap                        -> game screen fades out so the next question can fade in
//   end                         -> end screen
// The fade is applied to the alpha of every Image and Text inside a group, in
// onLateUpdate (after the other scripts), so it always has the final say on alpha.
// Other scripts keep using `opacity` for their own effects; the two multiply.
// Listens: yas_phase.
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScreenFader = void 0;
let ScreenFader = class ScreenFader extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.fade = 0.3;
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.ready = false;
        this.groups = [];
        this.imgs = [];
        this.texts = [];
        this.alpha = [1, 0, 0];
        this.target = [1, 0, 0];
        this.shown = [true, false, false];
    }
    onStart() { APJS.EventManager.getGlobalEmitter().on(this.evPhase, this.onPhase, this); }
    onDestroy() { APJS.EventManager.getGlobalEmitter().off(this.evPhase, this.onPhase, this); }
    onPhase(ev) {
        const p = ev.args[0];
        const playing = p === 'question' || p === 'answered' || p === 'clip';
        this.target = [
            p === 'intro' ? 1 : 0,
            playing ? 1 : 0,
            p === 'end' ? 1 : 0,
        ];
    }
    init() {
        if (this.ready) {
            return true;
        }
        if (!this.startScreen || !this.gameScreen || !this.endScreen) {
            return false;
        }
        this.groups = [this.startScreen, this.gameScreen, this.endScreen];
        for (let g = 0; g < this.groups.length; g++) {
            const im = [];
            const tx = [];
            this.collect(this.groups[g], im, tx);
            this.imgs.push(im);
            this.texts.push(tx);
            this.groups[g].setEnabledInHierarchy(this.shown[g]);
        }
        this.ready = true;
        return true;
    }
    collect(o, im, tx) {
        const kids = o.getChildren();
        for (let i = 0; i < kids.length; i++) {
            const k = kids[i];
            const a = k.getComponent('Image');
            if (a) {
                im.push(a);
            }
            const t = k.getComponent('Text');
            if (t) {
                tx.push(t);
            }
            this.collect(k, im, tx);
        }
    }
    onUpdate(dt) {
        if (!this.init()) {
            return;
        }
        const f = Number.isFinite(this.fade) ? Math.min(1.5, Math.max(0.05, this.fade)) : 0.3;
        const step = dt / f;
        for (let g = 0; g < 3; g++) {
            const a = this.alpha[g];
            const t = this.target[g];
            this.alpha[g] = t > a ? Math.min(t, a + step) : Math.max(t, a - step);
            const want = this.alpha[g] > 0.001 || t > 0;
            if (want !== this.shown[g]) {
                this.groups[g].setEnabledInHierarchy(want);
                this.shown[g] = want;
            }
        }
    }
    onLateUpdate() {
        if (!this.ready) {
            return;
        }
        for (let g = 0; g < 3; g++) {
            if (!this.shown[g]) {
                continue;
            }
            const t = this.alpha[g];
            const a = t * t * (3 - 2 * t); // smoothstep for a soft fade
            const im = this.imgs[g];
            for (let i = 0; i < im.length; i++) {
                const c = im[i].color;
                im[i].color = new APJS.Color(c.r, c.g, c.b, a);
            }
            const tx = this.texts[g];
            for (let i = 0; i < tx.length; i++) {
                const c = tx[i].color;
                tx[i].color = new APJS.Color(c.r, c.g, c.b, a);
            }
        }
    }
};
__decorate([
    serializeProperty,
    tooltip('Seconds for every screen fade in/out (0.05-1.5)'),
    slider(0.05, 1.5, 0.05)
], ScreenFader.prototype, "fade", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Start screen group')
], ScreenFader.prototype, "startScreen", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Question screen group')
], ScreenFader.prototype, "gameScreen", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('End screen group')
], ScreenFader.prototype, "endScreen", void 0);
ScreenFader = __decorate([
    component()
], ScreenFader);
exports.ScreenFader = ScreenFader;
