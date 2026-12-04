/* adapters.js — platform adapters for 星语飞船 (Starship Message).
 *
 * All platform-specific capabilities live here, behind tiny interfaces,
 * so the game core (game.js) and the UI layer (ui.js) never touch the
 * platform directly. For a future WeChat Mini Program port, swap only
 * this file:
 *   Storage  -> wx.getStorageSync / wx.setStorageSync
 *   Audio    -> wx.createInnerAudioContext (or WebAudio via wx.createWebAudioContext)
 *   Net      -> wx.request
 * Everything else stays the same.
 */
(function (global) {
  'use strict';

  /* ---------------- Storage ---------------- */
  var Storage = {
    get: function (key, fallback) {
      try {
        var v = global.localStorage.getItem(key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        global.localStorage.setItem(key, JSON.stringify(value));
      } catch (e) { /* storage unavailable: ignore */ }
    }
  };

  /* ---------------- Audio (WebAudio, synthesized, no audio files) ----------------
   * Two modes:
   *  - "play":   upbeat chiptune loop, ~140 BPM, square lead + triangle bass
   *  - "letter": gentle lyrical arpeggio, ~70 BPM, soft sine
   * A tiny lookahead scheduler keeps the loop tight without drift.
   */
  function noteFreq(semitonesFromA4) {
    return 440 * Math.pow(2, semitonesFromA4 / 12);
  }

  // Chiptune: 4 bars, 16 steps each. Roots per bar (semitones from A4):
  // Am (-3 => A2 = -24... we use midi-ish offsets from A4: A2=-24, F2=-28, C3=-21, G2=-26)
  var CHIP_BASS = [-24, -28, -21, -26]; // A2 F2 C3 G2, one root per bar
  // Lead riff: 16 steps per bar, values are semitone offsets from A4 (null = rest).
  // A-minor pentatonic flavour: A4=0, C5=3, D5=5, E5=7, G5=10, A5=12
  var CHIP_LEAD = [
    0, null, 3, null, 5, null, 7, 5,
    3, null, 0, null, 3, 5, 7, null,
    0, null, 3, null, 5, null, 7, 10,
    12, 10, 7, 5, 3, 5, 0, null,
    0, null, 3, null, 5, null, 7, 5,
    3, null, 5, 7, 10, 7, 5, 3,
    0, null, 3, null, 5, null, 3, null,
    0, null, -4, null, 0, null, null, null
  ];
  // Gentle letter arpeggio (C major, soft sine): one note per step, 8 steps/bar.
  var LETTER_NOTES = [12, 16, 19, 24, 19, 16, 12, 7, 9, 12, 16, 21, 16, 12, 9, 7];

  // Play-mode music styles (v4): lively = the original chiptune;
  // romantic = soft slow sine arpeggio; epic = heavy bass + driving
  // beat. The letter screen always uses the gentle LETTER_NOTES.
  var PLAY_STYLES = {
    lively:   { stepDur: 0.107, label: 'lively' },
    romantic: { stepDur: 0.22,  label: 'romantic' },
    epic:     { stepDur: 0.13,  label: 'epic' }
  };
  // Romantic lead: slow C-major arpeggio, soft sine, one note per step.
  var ROMANTIC_LEAD = [
    12, null, 16, null, 19, null, 24, 19,
    16, null, 12, null, 16, 19, 21, null,
    12, null, 16, null, 19, null, 24, 19,
    16, 12, 9, 7, 12, null, null, null
  ];
  // Epic: driving minor-key lead + heavy bass roots per bar.
  var EPIC_LEAD = [
    0, null, 0, null, 7, null, 0, null,
    12, null, 10, 7, 0, null, -5, null,
    0, null, 0, null, 7, null, 3, null,
    5, 3, 0, null, -5, null, 0, null
  ];
  var EPIC_BASS = [-24, -24, -19, -26]; // A2 A2 E2 G2, one root per bar

  function AudioEngine() {
    this.ctx = null;
    this.master = null;
    this.mode = null;          // 'play' | 'letter' | null
    this.muted = !!Storage.get('sm_muted', false);
    this._timer = null;
    this._step = 0;
    this._nextTime = 0;
    this._stepDur = 0.107;     // 16th note @ ~140 BPM
  }

  AudioEngine.prototype._ensure = function () {
    if (this.ctx) return true;
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      return true;
    } catch (e) {
      return false;
    }
  };

  AudioEngine.prototype.resume = function () {
    if (this._ensure() && this.ctx.state === 'suspended') this.ctx.resume();
  };

  AudioEngine.prototype._tone = function (freq, when, dur, type, vol) {
    var osc = this.ctx.createOscillator();
    var g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  };

  AudioEngine.prototype._scheduleStep = function (step, when) {
    if (this.mode === 'play') {
      var bar = Math.floor(step / 16) % 4;
      var inBar = step % 16;
      if (this.style === 'romantic') {
        // Soft slow arpeggio (sine) + a very soft low pad each bar.
        var rn = ROMANTIC_LEAD[step % ROMANTIC_LEAD.length];
        if (rn !== null && rn !== undefined) {
          this._tone(noteFreq(rn), when, 0.5, 'sine', 0.12);
        }
        if (step % 16 === 0) this._tone(noteFreq(-12), when, 1.8, 'sine', 0.05);
      } else if (this.style === 'epic') {
        // Heavy bass on every 8th + driving minor-key lead.
        if (inBar % 2 === 0) {
          this._tone(noteFreq(EPIC_BASS[bar]), when, 0.2, 'sawtooth', 0.28);
        }
        var en = EPIC_LEAD[step % EPIC_LEAD.length];
        if (en !== null && en !== undefined) {
          this._tone(noteFreq(en), when, 0.16, 'square', 0.11);
        }
      } else {
        // Lively: the original chiptune (square lead + triangle bass).
        if (inBar % 4 === 0) {
          this._tone(noteFreq(CHIP_BASS[bar]), when, 0.22, 'triangle', 0.22);
        }
        var n = CHIP_LEAD[step % CHIP_LEAD.length];
        if (n !== null && n !== undefined) {
          this._tone(noteFreq(n), when, 0.14, 'square', 0.10);
        }
      }
    } else if (this.mode === 'letter') {
      var note = LETTER_NOTES[step % LETTER_NOTES.length];
      this._tone(noteFreq(note), when, 0.9, 'sine', 0.16);
      // Soft low pad every bar.
      if (step % 8 === 0) {
        this._tone(noteFreq(-12), when, 1.8, 'triangle', 0.05);
      }
    }
  };

  AudioEngine.prototype._tick = function () {
    if (!this.ctx || !this.mode) return;
    while (this._nextTime < this.ctx.currentTime + 0.15) {
      this._scheduleStep(this._step, this._nextTime);
      this._nextTime += this._stepDur;
      this._step += 1;
    }
  };

  AudioEngine.prototype.startMusic = function (mode, style) {
    if (!this._ensure()) return;
    this.resume();
    this.mode = mode;
    // Play-mode style (v4): lively / romantic / epic; unknown -> lively.
    // The letter mode always uses the same gentle arpeggio.
    this.style = mode === 'play' && PLAY_STYLES[style] ? style : 'lively';
    this._stepDur = mode === 'play' ? PLAY_STYLES[this.style].stepDur : 0.45;
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.06;
    if (!this._timer) {
      var self = this;
      this._timer = setInterval(function () { self._tick(); }, 40);
    }
  };

  // Test hook: the playback parameters for a style (tempo + lead notes).
  AudioEngine.prototype.getStyleParams = function (style) {
    var name = style && PLAY_STYLES[style] ? style : 'lively';
    return {
      style: name,
      stepDur: PLAY_STYLES[name].stepDur,
      leadNotes: name === 'romantic' ? ROMANTIC_LEAD : name === 'epic' ? EPIC_LEAD : CHIP_LEAD
    };
  };

  AudioEngine.prototype.stopMusic = function () {
    this.mode = null;
  };

  AudioEngine.prototype.setMuted = function (muted) {
    this.muted = !!muted;
    Storage.set('sm_muted', this.muted);
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
  };

  AudioEngine.prototype.isMuted = function () { return this.muted; };

  // One-shot sound effects.
  AudioEngine.prototype.sfx = function (kind) {
    if (!this._ensure()) return;
    this.resume();
    var t = this.ctx.currentTime;
    if (kind === 'hit') {
      var osc = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.25);
      g.gain.setValueAtTime(0.25, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + 0.3);
    } else if (kind === 'win') {
      var self = this;
      [0, 3, 7, 12, 16].forEach(function (n, i) {
        self._tone(noteFreq(n), t + i * 0.12, 0.5, 'sine', 0.18);
      });
    } else if (kind === 'click') {
      this._tone(880, t, 0.06, 'square', 0.06);
    }
  };

  /* ---------------- Network ----------------
   * Talks to the same origin (server.py). Later: wx.request.
   */
  var Net = {
    createGame: function (payload) {
      return global.fetch('/api/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) return res.json().then(function (j) {
          throw new Error(j.error || 'create_failed');
        });
        return res.json();
      });
    },
    getGame: function (code) {
      return global.fetch('/api/game?code=' + encodeURIComponent(code))
        .then(function (res) {
          if (res.status === 404) throw new Error('not_found');
          if (!res.ok) throw new Error('network_error');
          return res.json();
        });
    },
    // Report one win for a real invite code (v4 clear count).
    // Resolves to {clears} — the latest count for that code.
    postClear: function (code) {
      return global.fetch('/api/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code })
      }).then(function (res) {
        if (!res.ok) throw new Error('clear_failed');
        return res.json();
      });
    }
  };

  global.StarshipAdapters = {
    Storage: Storage,
    Audio: new AudioEngine(),
    Net: Net
  };
})(typeof window !== 'undefined' ? window : globalThis);
