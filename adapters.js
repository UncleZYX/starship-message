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
   * Two modes, three styles each — one style per background, so switching
   * the background changes both the in-game music and the letter music:
   *  - "play":   lively ~160 BPM bright square chiptune (cloud);
   *              romantic ~60 BPM slow warm sine arpeggio (aurora);
   *              epic ~120 BPM heavy sawtooth + kick drum, D minor (nebula).
   *  - "letter": same three moods, gentler: lively bright & quick,
   *              romantic slow & warm, epic grand & slow.
   * A tiny lookahead scheduler keeps the loop tight without drift.
   */
  function noteFreq(semitonesFromA4) {
    return 440 * Math.pow(2, semitonesFromA4 / 12);
  }

  // Lively (cloud): bright C-major chiptune, 4 bars x 16 steps.
  // Roots per bar (semitones from A4): C3=-21, F2=-28, G2=-26, C3=-21.
  var CHIP_BASS = [-21, -28, -26, -21]; // C F G C, one root per bar
  // Lead riff: 16 steps per bar, semitone offsets from A4 (null = rest).
  // C-major pentatonic: C5=3, D5=5, E5=7, G5=10, A5=12, C6=15, E6=19.
  var CHIP_LEAD = [
    3, null, 7, null, 10, 7, 5, 3,
    7, null, 10, null, 12, 10, 7, null,
    12, null, 10, null, 7, 10, 12, null,
    15, 12, 10, 7, 10, null, 7, null,
    3, null, 7, null, 10, 7, 5, 3,
    7, null, 5, null, 3, null, 0, null,
    7, null, 10, null, 12, 10, 7, 5,
    3, 5, 7, null, 10, null, 12, null
  ];
  // Play-mode music styles (v7 redesign — the v4 trio sounded too alike):
  // lively is fast + bright, romantic is slow + soft, epic is heavy +
  // driving. Tempo, waveform, bass and percussion all differ on purpose.
  var PLAY_STYLES = {
    lively:   { stepDur: 0.094, label: 'lively' },   // 16ths @ ~160 BPM
    romantic: { stepDur: 0.25,  label: 'romantic' }, // 8ths @ ~60 BPM
    epic:     { stepDur: 0.125, label: 'epic' }      // 16ths @ ~120 BPM
  };
  // Romantic lead: slow warm arpeggio over Cmaj7 / Am7 / Fmaj7 / G7,
  // one note every other step, soft sine, long notes.
  var ROMANTIC_LEAD = [
    3, null, 7, null, 10, null, 14, null,
    12, null, 10, null, 7, null, 3, null,
    0, null, 3, null, 7, null, 10, null,
    12, null, 10, null, 7, null, 3, null,
    -4, null, 0, null, 3, null, 7, null,
    10, null, 7, null, 3, null, 0, null,
    -2, null, 2, null, 5, null, 8, null,
    10, null, 8, null, 5, null, 2, null
  ];
  // Warm pad roots per bar for the romantic style.
  var ROMANTIC_PAD = [-21, -24, -28, -26]; // C3 A2 F2 G2
  // Epic: driving D-minor lead + heavy sawtooth bass + kick drum.
  var EPIC_LEAD = [
    5, null, 5, null, 8, null, 5, null,
    12, null, 8, null, 5, null, 3, null,
    5, null, 5, null, 8, null, 12, null,
    17, 12, 8, null, 5, null, 3, null,
    5, null, 5, null, 8, null, 5, null,
    12, null, 10, null, 8, null, 5, null,
    12, null, 10, null, 8, null, 5, null,
    3, null, 1, null, 0, null, null, null
  ];
  var EPIC_BASS = [-31, -31, -35, -33]; // D2 D2 Bb1 C2, one root per bar

  // Letter music, one per background (v7): the same three moods as the
  // play music, but gentler — each background has its own letter song.
  // stepDur is per step; notes are semitone offsets from A4.
  var LETTER_STYLES = {
    lively: {
      stepDur: 0.30, wave: 'sine', vol: 0.15, pad: -21,
      notes: [15, 19, 22, 27, 24, 22, 19, 15,
              17, 19, 22, 24, 27, 24, 19, 15]
    },
    romantic: {
      stepDur: 0.55, wave: 'sine', vol: 0.14, pad: -21,
      notes: [15, 19, 22, 26, 22, 19, 15, 12,
              12, 15, 19, 24, 19, 15, 12, 7]
    },
    epic: {
      stepDur: 0.50, wave: 'triangle', vol: 0.13, pad: -19,
      notes: [17, 20, 24, 29, 24, 20, 17, 12,
              12, 17, 20, 24, 20, 17, 12, 5]
    }
  };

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
        // Slow + soft: long sine notes over warm chords, low pad per bar.
        var rn = ROMANTIC_LEAD[step % ROMANTIC_LEAD.length];
        if (rn !== null && rn !== undefined) {
          this._tone(noteFreq(rn), when, 0.9, 'sine', 0.11);
        }
        if (step % 16 === 0) this._tone(noteFreq(ROMANTIC_PAD[bar]), when, 3.5, 'triangle', 0.04);
      } else if (this.style === 'epic') {
        // Heavy + driving: kick thump on every beat, sawtooth bass on
        // every 8th, sustained sawtooth lead in D minor.
        if (inBar % 4 === 0) {
          this._tone(noteFreq(-36), when, 0.2, 'sine', 0.30);
        }
        if (inBar % 2 === 0) {
          this._tone(noteFreq(EPIC_BASS[bar]), when, 0.18, 'sawtooth', 0.20);
        }
        var en = EPIC_LEAD[step % EPIC_LEAD.length];
        if (en !== null && en !== undefined) {
          this._tone(noteFreq(en), when, 0.22, 'sawtooth', 0.10);
        }
      } else {
        // Lively: fast + bright — square lead, bouncy triangle bass on
        // every beat, tiny high tick on the off-beats for sparkle.
        if (inBar % 4 === 0) {
          this._tone(noteFreq(CHIP_BASS[bar]), when, 0.16, 'triangle', 0.20);
        }
        if (inBar % 2 === 1) {
          this._tone(6000, when, 0.03, 'sine', 0.03);
        }
        var n = CHIP_LEAD[step % CHIP_LEAD.length];
        if (n !== null && n !== undefined) {
          this._tone(noteFreq(n), when, 0.10, 'square', 0.10);
        }
      }
    } else if (this.mode === 'letter') {
      // One letter song per background: same mood as its play music,
      // gentler. Notes/wave/tempo all come from LETTER_STYLES.
      var ls = LETTER_STYLES[this.style] || LETTER_STYLES.lively;
      var note = ls.notes[step % ls.notes.length];
      this._tone(noteFreq(note), when, ls.stepDur * 1.6, ls.wave, ls.vol);
      // Soft low pad every bar.
      if (step % 8 === 0) {
        this._tone(noteFreq(ls.pad), when, ls.stepDur * 8, 'triangle', 0.04);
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
    // Style (v7): lively / romantic / epic; unknown -> lively. The style
    // picks both the play music and the letter music for the background.
    this.style = PLAY_STYLES[style] ? style : 'lively';
    this._stepDur = mode === 'play'
      ? PLAY_STYLES[this.style].stepDur
      : LETTER_STYLES[this.style].stepDur;
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.06;
    if (!this._timer) {
      var self = this;
      this._timer = setInterval(function () { self._tick(); }, 40);
    }
  };

  // Test hook: the playback parameters for a style, play + letter.
  AudioEngine.prototype.getStyleParams = function (style) {
    var name = style && PLAY_STYLES[style] ? style : 'lively';
    return {
      style: name,
      stepDur: PLAY_STYLES[name].stepDur,
      leadNotes: name === 'romantic' ? ROMANTIC_LEAD : name === 'epic' ? EPIC_LEAD : CHIP_LEAD,
      letterStepDur: LETTER_STYLES[name].stepDur,
      letterWave: LETTER_STYLES[name].wave,
      letterNotes: LETTER_STYLES[name].notes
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
   * Two backends, one interface:
   *  - Online (hosted on GitHub Pages, *.github.io): Supabase, the
   *    free cloud database. Data lives in public.games and is only
   *    reachable through three security-definer RPC functions (RLS is
   *    on with no permissive table policies, so the table itself
   *    cannot be read directly).
   *  - Local (localhost / 127.0.0.1 / file): the same-origin server.py.
   * Trial mode (0000) never touches any backend.
   * The anon key below is Supabase's publishable client key: it is
   * meant to be embedded in frontend code. The key alone cannot read
   * the table — RLS + RPC-only access is what protects the data.
   */
  var SUPABASE_URL = 'https://zjtdvaqgpskpexygvbkn.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpqdGR2YXFncHNrcGV4eWd2YmtuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzODEwMzMsImV4cCI6MjExMTk1NzAzM30.w7ZWAFhv-o73pSTqzhuTpuNgwUsIZ5p4lFYvKoMEdm0';

  function useSupabase() {
    try {
      var host = (global.location && global.location.hostname) || '';
      return /\.github\.io$/.test(host);
    } catch (e) {
      return false;
    }
  }

  // Invite codes: 6 chars, ambiguous 0/O/1/I excluded — the same
  // alphabet as server.py, so codes look identical on both backends.
  var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function makeCode() {
    var code = '';
    for (var i = 0; i < 6; i++) {
      code += CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length));
    }
    return code;
  }

  function supabaseRpc(fn, params) {
    return global.fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(params)
    }).then(function (res) {
      if (!res.ok) throw new Error('network_error');
      return res.json();
    });
  }

  // Supabase rows use snake_case; the UI uses camelCase — normalize
  // here so the rest of the app never sees the difference.
  function mapGameRow(row) {
    if (!row) return null;
    return {
      code: row.code,
      message: row.message,
      recipient: row.recipient || '',
      author: row.author || '',
      difficulty: row.difficulty || 'medium',
      rocketType: row.rocket_type || 'classic',
      backgroundType: row.background_type || 'nebula',
      planetType: row.planet_type || 'earth',
      musicStyle: row.music_style || 'lively',
      assistMode: row.assist_mode === true,
      clears: row.clears || 0
    };
  }

  var MAX_CODE_ATTEMPTS = 20; // give up instead of ever overwriting a game

  var Net = {
    createGame: function (payload) {
      if (!useSupabase()) {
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
      }
      // Online: the client generates the code. If the RPC answers
      // {"error":"code_exists"} the code is taken — try a fresh one.
      var attempt = 0;
      function tryOnce() {
        var code = makeCode();
        return supabaseRpc('create_game', {
          p_code: code,
          p_recipient: payload.recipient || '',
          p_message: payload.message,
          p_author: payload.author || '',
          p_difficulty: payload.difficulty || 'medium',
          p_rocket_type: payload.rocketType || 'classic',
          p_background_type: payload.backgroundType || 'nebula',
          p_planet_type: payload.planetType || 'earth',
          p_music_style: payload.musicStyle || 'lively',
          p_assist_mode: payload.assistMode === true
        }).then(function (row) {
          if (row && row.error === 'code_exists') {
            attempt++;
            if (attempt >= MAX_CODE_ATTEMPTS) throw new Error('code_exhausted');
            return tryOnce();
          }
          return { code: code };
        });
      }
      return tryOnce();
    },
    getGame: function (code) {
      if (!useSupabase()) {
        return global.fetch('/api/game?code=' + encodeURIComponent(code))
          .then(function (res) {
            if (res.status === 404) throw new Error('not_found');
            if (!res.ok) throw new Error('network_error');
            return res.json();
          });
      }
      return supabaseRpc('get_game', { p_code: code }).then(function (row) {
        if (!row) throw new Error('not_found');
        return mapGameRow(row);
      }).catch(function (e) {
        if (e && e.message === 'not_found') throw e;
        throw new Error('network_error');
      });
    },
    // Report one win for a real invite code (v4 clear count).
    // Resolves to {clears} — the latest count for that code.
    postClear: function (code) {
      if (!useSupabase()) {
        return global.fetch('/api/clear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code })
        }).then(function (res) {
          if (!res.ok) throw new Error('clear_failed');
          return res.json();
        });
      }
      return supabaseRpc('increment_clears', { p_code: code }).then(function (n) {
        if (n === null || n === undefined) throw new Error('not_found');
        return { clears: n };
      }).catch(function (e) {
        if (e && e.message === 'not_found') throw e;
        throw new Error('clear_failed');
      });
    }
  };

  global.StarshipAdapters = {
    Storage: Storage,
    Audio: new AudioEngine(),
    Net: Net
  };
})(typeof window !== 'undefined' ? window : globalThis);
