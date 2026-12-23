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
// TiltInput: turns head tilt (face roll) into left/right picks (from TriviaFC).
// A pick needs a tilt of at least `threshold` degrees held for `hold` seconds.
// After a pick the head must come back near centre (`rearm` degrees) before
// another pick counts, so one long tilt can't answer two questions.
// Side is in SCREEN terms: tilting toward the answer you see on the left = 'left' (TRUE).
//
// Emits: yas_lean [side, amount 0..1]  every frame while a question is up (drives the button nudge)
//        yas_pick [side]               when a pick locks in
// Listens: yas_phase (only active during 'question').
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TiltInput = void 0;
let TiltInput = class TiltInput extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.threshold = 15;
        this.hold = 0.3;
        this.rearm = 8;
        this.invert = false;
        this.tapToPick = false;
        this.evLean = APJS.EventManager.defineUserEventType('yas_lean');
        this.evPick = APJS.EventManager.defineUserEventType('yas_pick');
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.phase = 'none';
        this.armed = true;
        this.holdSide = 'none';
        this.holdTime = 0;
        this.roll = 0; // smoothed, degrees, + = head top toward screen-left
        this.hasFace = false;
        this.dbg = undefined;
        this.dbgChecked = false;
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evPhase, this.onPhase, this);
        g.on(APJS.EventType.Touch, this.onTouch, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evPhase, this.onPhase, this);
        g.off(APJS.EventType.Touch, this.onTouch, this);
    }
    // testing aid: a tap on the left/right half picks that side (normalized x, 0 = left)
    onTouch(e) {
        if (!this.tapToPick || this.phase !== 'question') {
            return;
        }
        const touch = e.args[0];
        if (touch.phase !== APJS.TouchPhase.Began) {
            return;
        }
        this.emit(this.evPick, [touch.position.x < 0.5 ? 'left' : 'right']);
    }
    onPhase(ev) {
        this.phase = ev.args[0];
        this.holdSide = 'none';
        this.holdTime = 0;
        // a new question only counts tilts that start from the centre,
        // so a head that is still tilted when the question appears can't answer it unread
        if (this.phase === 'question') {
            this.armed = false;
        }
    }
    onUpdate(dt) {
        this.readRoll(dt);
        const thr = this.clamp(this.threshold, 5, 40, 15);
        const rearm = Math.min(this.clamp(this.rearm, 2, 20, 8), thr - 1);
        const active = this.phase === 'question';
        const holdNeed = this.clamp(this.hold, 0.1, 1.5, 0.3);
        if (!this.armed && this.hasFace && Math.abs(this.roll) < rearm) {
            this.armed = true;
        }
        let side = 'none';
        if (this.hasFace) {
            if (this.roll >= thr) {
                side = 'left';
            }
            else if (this.roll <= -thr) {
                side = 'right';
            }
        }
        let amount = 0;
        let leanSide = 'none';
        if (active && this.armed) {
            if (side !== 'none' && side === this.holdSide) {
                this.holdTime += dt;
            }
            else if (side !== 'none') {
                this.holdSide = side;
                this.holdTime = dt;
            }
            else if (!this.hasFace) {
                this.holdTime = Math.max(0, this.holdTime - dt * 2); // brief face loss: decay, don't reset
            }
            else {
                this.holdSide = 'none';
                this.holdTime = 0;
            }
            // visual lean: angle approach (35%) + hold progress (65%)
            if (this.hasFace && Math.abs(this.roll) > 2) {
                leanSide = this.roll > 0 ? 'left' : 'right';
                const approach = Math.min(1, Math.abs(this.roll) / thr) * 0.35;
                const prog = leanSide === this.holdSide ? Math.min(1, this.holdTime / holdNeed) * 0.65 : 0;
                amount = approach + prog;
            }
            if (this.holdSide !== 'none' && this.holdTime >= holdNeed) {
                const picked = this.holdSide;
                this.armed = false;
                this.holdSide = 'none';
                this.holdTime = 0;
                this.emit(this.evLean, ['none', 0]);
                this.emit(this.evPick, [picked]);
                this.showDebug(thr, 'PICK ' + picked);
                return;
            }
        }
        if (active) {
            this.emit(this.evLean, [leanSide, amount]);
        }
        this.showDebug(thr, this.armed ? (this.holdSide === 'none' ? 'ready' : this.holdSide + ' ' + Math.round(this.holdTime * 1000) + 'ms') : 'centre head');
    }
    readRoll(dt) {
        let raw = 0;
        this.hasFace = false;
        try {
            const res = APJS.AlgorithmManager.getResult();
            if (res && res.getFaceCount() > 0) {
                const f = res.getFaceBaseInfo(0);
                if (f) {
                    raw = f.roll * 180 / Math.PI;
                    this.hasFace = true;
                }
            }
        }
        catch (e) {
            this.hasFace = false;
        }
        if (!this.hasFace) {
            return;
        }
        if (this.invert) {
            raw = -raw;
        }
        const k = Math.min(1, dt / 0.06); // light smoothing against jitter
        this.roll += (raw - this.roll) * k;
    }
    showDebug(thr, state) {
        if (!this.dbgChecked) {
            this.dbgChecked = true;
            if (this.debugText) {
                this.dbg = this.debugText.getComponent('Text');
            }
        }
        if (this.dbg) {
            this.dbg.text = (this.hasFace ? 'tilt ' + Math.round(this.roll) + '°' : 'no face') + ' / ' + thr + '°  ' + state;
        }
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
    tooltip('Tilt angle in degrees needed to pick (5-40)'),
    slider(5, 40, 1)
], TiltInput.prototype, "threshold", void 0);
__decorate([
    serializeProperty,
    tooltip('Seconds the tilt must be held to lock an answer (0.1-1.5)'),
    slider(0.1, 1.5, 0.05)
], TiltInput.prototype, "hold", void 0);
__decorate([
    serializeProperty,
    tooltip('Head must return under this angle before the next pick (2-20)'),
    slider(2, 20, 1)
], TiltInput.prototype, "rearm", void 0);
__decorate([
    serializeProperty,
    tooltip('Swap left/right if a device reports tilt the other way')
], TiltInput.prototype, "invert", void 0);
__decorate([
    serializeProperty,
    tooltip('TESTING ONLY: tapping the left/right half of the screen also picks. Keep off for publishing')
], TiltInput.prototype, "tapToPick", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Optional Text that shows the live tilt angle (for tuning on a phone)')
], TiltInput.prototype, "debugText", void 0);
TiltInput = __decorate([
    component()
], TiltInput);
exports.TiltInput = TiltInput;
