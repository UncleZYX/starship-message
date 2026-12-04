/* ui.js — DOM UI layer for 星语飞船 (Starship Message).
 *
 * Owns everything the browser DOM touches: screens, forms, i18n,
 * input events, the animation loop driver, and HUD updates. It talks
 * to the game core (game.js) only through createGame()'s small
 * interface, and to the platform only through StarshipAdapters.
 * For a future WeChat Mini Program port this file is replaced by
 * Mini Program pages (WXML/WXSS) driving the same game.js core.
 */
(function () {
  'use strict';

  var A = window.StarshipAdapters;
  var LOGICAL_W = 420;
  var LOGICAL_H = 640;

  /* ---------------- i18n ---------------- */
  var I18N = {
    zh: {
      title: '星语飞船',
      subtitle: '躲开陨石，飞向目标星球，读出那封写给你的信。',
      createGame: '创建游戏',
      enterCode: '输入邀请码',
      langBtn: 'English',
      createTitle: '创建你的星语飞船',
      yourMessage: '想说的话（通关后对方会看到）',
      messagePh: '在这里写下你想说的话……',
      recipient: '收件人（可选）',
      recipientPh: '写给谁……',
      author: '作者（可选）',
      authorPh: '落款写谁……',
      toPrefix: '致 ',
      signPrefix: '—— ',
      trialRecipient: '勇敢的旅人',
      trialAuthor: '星语飞船',
      difficulty: '通关难度',
      easy: '简单', medium: '中等', hard: '困难', challenge: '挑战',
      musicStyle: '音乐风格',
      musicLively: '轻快', musicRomantic: '浪漫', musicEpic: '史诗',
      unlockAt: '解锁时间（可选，留空=马上可玩）',
      easyAfterLabel: '变简单时间（可选，到了自动变简单）',
      easyAfterFutureSuffix: '后自动变为简单模式',
      easyAfterPassed: '已变为简单模式',
      customize: '自定义外观',
      rocketLabel: '火箭类型',
      rocketClassic: '经典火箭', rocketCartoon: '卡通飞船', rocketFuture: '未来星舰',
      bgLabel: '背景类型',
      bgNebula: '深空星云', bgAurora: '极光夜空', bgCloud: '梦幻彩云',
      planetLabel: '星球类型',
      planetEarth: '蓝色地球', planetPink: '粉色梦幻', planetCrystal: '冰蓝水晶',
      assistLabel: '辅助模式：小导弹绕飞船护航',
      clearCountPrefix: '当前通关次数：',
      clearCountSuffix: '',
      letterHookWith: '有一封写给 {name} 的信在等你，飞到那颗星球才能读到',
      letterHookNoName: '有一封信在等你，飞到那颗星球才能读到',
      createBtn: '生成邀请码',
      messageRequired: '请先写下想说的话。',
      createFailed: '创建失败，请稍后再试。',
      yourCode: '你的邀请码',
      codeHint: '把邀请码或链接发给对方，对方通关后就能看到你的信。',
      copyCode: '复制邀请码',
      copyLink: '复制链接',
      copied: '已复制！',
      playMine: '试玩我的游戏',
      backHome: '返回首页',
      enterTitle: '输入邀请码',
      codePh: '例如：K7M2Q9',
      codeLengthHint: '邀请码为 6 位字符。没有邀请码？输入 0000 可直接选难度试玩。',
      trialTitle: '选择难度试玩',
      trialHint: '试玩模式：通关后没有信件，想写信就创建一个自己的游戏吧。',
      trialLetter: '恭喜你抵达了目标星球！\n\n这只是一次试玩，没有信件等着你。\n\n但你可以建一颗星、发给你想给的人：写下一段话，生成一个邀请码，对方通关后就能读到你的信。',
      createYourOwn: '创建我的游戏',
      startBtn: '开始游戏',
      codeNotFound: '邀请码不存在，请检查后重试。',
      loadFailed: '加载失败，请检查网络后重试。',
      lockedTitle: '这封信还没到解锁时间',
      lockedHint: '对方设定了这封信的解锁时间，倒计时结束后才能启程。',
      unlockIn: '距离解锁还有',
      playNow: '现在启程',
      lives: '生命',
      score: '分数',
      progress: '前往目标星球',
      gameOver: '飞船坠毁了……',
      yourScore: '你的分数',
      retry: '再飞一次',
      winTitle: '你抵达了目标星球！',
      letterFrom: '来自创建者的一封信',
      playAgain: '再玩一次',
      musicOn: '音乐：开',
      musicOff: '音乐：关',
      howTo: '拖动飞船或用方向键 / WASD 移动，躲开陨石！',
      codeLabel: '邀请码',
      days: '天', hours: '时', minutes: '分', seconds: '秒'
    },
    en: {
      title: 'Starship Message',
      subtitle: 'Dodge the meteors, reach the target planet, and read the letter written for you.',
      createGame: 'Create a Game',
      enterCode: 'Enter Invite Code',
      langBtn: '中文',
      createTitle: 'Create your Starship Message',
      yourMessage: 'Your message (shown when they win)',
      messagePh: 'Write what you want to say…',
      recipient: 'To (optional)',
      recipientPh: 'Who is this for…',
      author: 'From (optional)',
      authorPh: 'Sign off as…',
      toPrefix: 'To: ',
      signPrefix: '— ',
      trialRecipient: 'Brave Traveler',
      trialAuthor: 'Starship Message',
      difficulty: 'Difficulty',
      easy: 'Easy', medium: 'Medium', hard: 'Hard', challenge: 'Challenge',
      musicStyle: 'Music style',
      musicLively: 'Upbeat', musicRomantic: 'Romantic', musicEpic: 'Epic',
      unlockAt: 'Unlock time (optional — leave empty to play now)',
      easyAfterLabel: 'Become Easy at (optional — switches to Easy after this time)',
      easyAfterFuturePrefix: 'Becomes Easy mode automatically after ',
      easyAfterPassed: 'Now in Easy mode',
      customize: 'Customise Look',
      rocketLabel: 'Rocket',
      rocketClassic: 'Classic Rocket', rocketCartoon: 'Cartoon Ship', rocketFuture: 'Future Starship',
      bgLabel: 'Background',
      bgNebula: 'Deep Nebula', bgAurora: 'Aurora Night', bgCloud: 'Dreamy Clouds',
      planetLabel: 'Planet',
      planetEarth: 'Blue Earth', planetPink: 'Pink Dream', planetCrystal: 'Ice Crystal',
      assistLabel: 'Assist mode: a mini-missile orbits and guards your ship',
      clearCountPrefix: 'Cleared ',
      clearCountSuffix: ' times',
      letterHookWith: 'A letter for {name} is waiting — fly to that planet to read it',
      letterHookNoName: 'A letter is waiting for you — fly to that planet to read it',
      createBtn: 'Generate Invite Code',
      messageRequired: 'Please write your message first.',
      createFailed: 'Could not create the game. Please try again.',
      yourCode: 'Your Invite Code',
      codeHint: 'Send the code or link to them — after they win, they will see your letter.',
      copyCode: 'Copy Code',
      copyLink: 'Copy Link',
      copied: 'Copied!',
      playMine: 'Play My Game',
      backHome: 'Back to Home',
      enterTitle: 'Enter Invite Code',
      codePh: 'e.g. K7M2Q9',
      codeLengthHint: 'Codes are 6 characters. No code? Enter 0000 to pick a difficulty and try it out.',
      trialTitle: 'Pick a Difficulty to Try',
      trialHint: 'Trial mode: no letter at the end — create your own game to write one.',
      trialLetter: 'You made it to the target planet!\n\nThis was just a trial run — no letter was waiting for you.\n\nBut you can build a star of your own and send it to someone: write a message, get an invite code, and they will read your letter when they win.',
      createYourOwn: 'Create My Game',
      startBtn: 'Start Game',
      codeNotFound: 'Code not found. Please check and try again.',
      loadFailed: 'Could not load the game. Please check your connection.',
      lockedTitle: 'This letter is not unlocked yet',
      lockedHint: 'The creator set an unlock time. You can set off once the countdown ends.',
      unlockIn: 'Unlocks in',
      playNow: 'Set Off Now',
      lives: 'Lives',
      score: 'Score',
      progress: 'To the target planet',
      gameOver: 'Your ship was destroyed…',
      yourScore: 'Your score',
      retry: 'Fly Again',
      winTitle: 'You reached the target planet!',
      letterFrom: 'A letter from the creator',
      playAgain: 'Play Again',
      musicOn: 'Music: On',
      musicOff: 'Music: Off',
      howTo: 'Drag the ship or use arrow keys / WASD to move. Dodge the meteors!',
      codeLabel: 'Code',
      days: 'd', hours: 'h', minutes: 'm', seconds: 's'
    }
  };

  var lang = A.Storage.get('sm_lang', 'zh');
  if (!I18N[lang]) lang = 'zh';
  function t(key) { return (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key; }

  function applyLang() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('title');
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = t(els[i].getAttribute('data-i18n'));
    }
    var phs = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < phs.length; j++) {
      phs[j].setAttribute('placeholder', t(phs[j].getAttribute('data-i18n-ph')));
    }
    updateMusicBtn();
    A.Storage.set('sm_lang', lang);
  }

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function showScreen(id) {
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) screens[i].classList.remove('active');
    $(id).classList.add('active');
  }
  function copyText(text, btn) {
    function done() {
      var old = btn.textContent;
      btn.textContent = t('copied');
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  /* ---------------- music ---------------- */
  function updateMusicBtn() {
    var btn = $('musicBtn');
    if (btn) btn.textContent = '♪ ' + (A.Audio.isMuted() ? t('musicOff') : t('musicOn'));
  }

  /* ---------------- game wiring ---------------- */
  var canvas = $('gameCanvas');
  var ctx = canvas.getContext('2d');
  var game = null;
  var currentConfig = null; // {message, difficulty, unlockAt, code}
  var rafId = null;
  var lastTs = 0;
  var keys = {};
  var dragging = false;
  var countdownTimer = null;
  var pendingConfig = null; // config loaded by code, waiting for the player to tap 开始游戏
  var custom = { rocket: 'classic', background: 'nebula', planet: 'earth' };
  var assistMode = false;

  // "Becomes easy after" (v4): if the easyAfter time has passed, the
  // game plays on easy no matter what difficulty was picked at create.
  // Judged once, when the game starts.
  function effectiveDifficulty(cfg) {
    if (cfg.easyAfter) {
      var ms = Date.parse(cfg.easyAfter);
      if (!isNaN(ms) && ms <= Date.now()) return 'easy';
    }
    return cfg.difficulty || 'medium';
  }

  function fmtEasyDate(ms) {
    var d = new Date(ms);
    if (lang === 'zh') return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // Enter-page info (v4), shown after a code loads its config: how many
  // times this code has been cleared, the letter hook, and the easyAfter
  // hint if one is set.
  function showEnterInfo(cfg) {
    var cc = $('clearCountHint');
    cc.textContent = t('clearCountPrefix') + (cfg.clears || 0) + t('clearCountSuffix');
    cc.style.display = '';
    var hook = $('letterHookHint');
    hook.textContent = cfg.recipient
      ? t('letterHookWith').replace('{name}', cfg.recipient)
      : t('letterHookNoName');
    hook.style.display = '';
    var ea = $('easyAfterHint');
    if (cfg.easyAfter) {
      var ms = Date.parse(cfg.easyAfter);
      if (!isNaN(ms)) {
        ea.textContent = ms <= Date.now()
          ? t('easyAfterPassed')
          : (lang === 'zh' ? fmtEasyDate(ms) + t('easyAfterFutureSuffix') : t('easyAfterFuturePrefix') + fmtEasyDate(ms));
        ea.style.display = '';
      } else {
        ea.textContent = '';
        ea.style.display = 'none';
      }
    } else {
      ea.textContent = '';
      ea.style.display = 'none';
    }
  }

  function hideEnterInfo() {
    var ids = ['clearCountHint', 'letterHookHint', 'easyAfterHint'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      el.textContent = '';
      el.style.display = 'none';
    }
    pendingConfig = null;
  }

  function sizeCanvas() {
    var dpr = window.devicePixelRatio || 1;
    canvas.width = LOGICAL_W * dpr;
    canvas.height = LOGICAL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateHud(h) {
    $('livesVal').textContent = '♥'.repeat(Math.max(0, h.lives)) || '—';
    $('scoreVal').textContent = String(h.score);
    $('progressFill').style.width = Math.min(100, h.progress) + '%';
    $('progressPct').textContent = Math.floor(Math.min(100, h.progress)) + '%';
  }

  // Three-part letter: "To: <recipient>" on top, the message in the
  // middle, "— <author>" at the bottom. Empty recipient/author lines
  // are omitted entirely (no blank line, no default text).
  function renderLetter(recipient, message, author) {
    var toEl = $('letterTo');
    if (recipient) {
      toEl.textContent = t('toPrefix') + recipient;
      toEl.style.display = '';
    } else {
      toEl.textContent = '';
      toEl.style.display = 'none';
    }
    $('letterText').textContent = message;
    var signEl = $('letterSign');
    if (author) {
      signEl.textContent = t('signPrefix') + author;
      signEl.style.display = '';
    } else {
      signEl.textContent = '';
      signEl.style.display = 'none';
    }
  }

  function loop(ts) {
    if (!game) return;
    var dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
    lastTs = ts;
    // Keyboard velocity.
    var mx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    var my = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
    if (!dragging) game.setMove(mx, my);
    game.update(dt);
    game.render(ctx);
    var st = game.getState().state;
    if (st === 'playing' || st === 'landing') {
      rafId = requestAnimationFrame(loop);
    }
  }

  function startGame() {
    if (!currentConfig) return;
    sizeCanvas();
    showScreen('screen-play');
    game = window.StarshipGame.createGame({
      width: LOGICAL_W,
      height: LOGICAL_H,
      difficulty: effectiveDifficulty(currentConfig),
      lang: lang,
      rocketType: currentConfig.rocketType || 'classic',
      backgroundType: currentConfig.backgroundType || 'nebula',
      planetType: currentConfig.planetType || 'earth',
      assistMode: currentConfig.assistMode === true,
      callbacks: {
        onHud: updateHud,
        onHit: function () { A.Audio.sfx('hit'); },
        onClear: function () { A.Audio.sfx('win'); },
        onWin: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.sfx('win');
          A.Audio.startMusic('letter');
          // Count one win for a real invite code (trial never counts,
          // and one win adds exactly one — onWin fires once per game).
          if (currentConfig && !currentConfig.trial && currentConfig.code) {
            A.Net.postClear(currentConfig.code).catch(function () { /* ignore */ });
          }
          $('finalScore').textContent = String(r.score);
          if (currentConfig.trial) {
            // Trial win: open a letter that guides the player to create
            // their own game instead of a plain congratulations screen.
            renderLetter(t('trialRecipient'), t('trialLetter'), t('trialAuthor'));
            $('letterCreateBtn').style.display = '';
            showScreen('screen-letter');
          } else {
            renderLetter(currentConfig.recipient || '', currentConfig.message, currentConfig.author || '');
            $('letterCreateBtn').style.display = 'none';
            showScreen('screen-letter');
          }
        },
        onGameOver: function (r) {
          cancelAnimationFrame(rafId);
          A.Audio.stopMusic();
          $('overScore').textContent = String(r.score);
          showScreen('screen-over');
        }
      }
    });
    game.start();
    A.Audio.resume();
    A.Audio.startMusic('play', currentConfig.musicStyle || 'lively');
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }

  function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function fmtCountdown(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); var sec = s - m * 60;
    var parts = [];
    if (d > 0) parts.push(d + t('days'));
    parts.push(String(h).padStart(2, '0') + t('hours'));
    parts.push(String(m).padStart(2, '0') + t('minutes'));
    parts.push(String(sec).padStart(2, '0') + t('seconds'));
    return parts.join(' ');
  }

  function showLocked(cfg) {
    showScreen('screen-locked');
    $('lockCode').textContent = cfg.code || '';
    var unlockMs = new Date(cfg.unlockAt).getTime();
    $('lockTime').textContent = new Date(cfg.unlockAt).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');
    var playBtn = $('lockedPlayBtn');
    function tick() {
      var remain = unlockMs - Date.now();
      if (remain <= 0) {
        stopCountdown();
        $('countdownVal').textContent = '0' + t('seconds');
        playBtn.disabled = false;
        playBtn.textContent = t('playNow');
        return;
      }
      $('countdownVal').textContent = fmtCountdown(remain);
      playBtn.disabled = true;
      playBtn.textContent = t('unlockIn') + ' ' + fmtCountdown(remain);
    }
    stopCountdown();
    tick();
    countdownTimer = setInterval(tick, 1000);
    playBtn.onclick = function () { stopCountdown(); startGame(); };
  }

  function enterGame(cfg) {
    currentConfig = cfg;
    if (cfg.unlockAt) {
      var unlockMs = new Date(cfg.unlockAt).getTime();
      if (!isNaN(unlockMs) && unlockMs > Date.now()) {
        showLocked(cfg);
        return;
      }
    }
    startGame();
  }

  function loadByCode(code, errEl) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    if (code === '0000') {
      // Trial mode: no invite needed, pick a difficulty and play.
      errEl.textContent = '';
      hideEnterInfo();
      showScreen('screen-trial');
      return;
    }
    errEl.textContent = '';
    A.Net.getGame(code).then(function (cfg) {
      cfg.code = code;
      // Show the enter-page info (clear count, letter hook, easyAfter
      // hint) and wait for the player to tap 开始游戏 to set off.
      pendingConfig = cfg;
      showEnterInfo(cfg);
    }).catch(function (e) {
      pendingConfig = null;
      errEl.textContent = e.message === 'not_found' ? t('codeNotFound') : t('loadFailed');
    });
  }

  /* ---------------- init ---------------- */
  function init() {
    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);
    applyLang();

    // Music starts only after a user gesture (autoplay policy).
    function firstGesture() {
      A.Audio.resume();
      document.removeEventListener('pointerdown', firstGesture);
      document.removeEventListener('keydown', firstGesture);
    }
    document.addEventListener('pointerdown', firstGesture);
    document.addEventListener('keydown', firstGesture);

    $('langBtn').addEventListener('click', function () {
      lang = lang === 'zh' ? 'en' : 'zh';
      applyLang();
      A.Audio.sfx('click');
    });
    $('musicBtn').addEventListener('click', function () {
      A.Audio.setMuted(!A.Audio.isMuted());
      updateMusicBtn();
    });

    // Home.
    $('goCreateBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('createError').textContent = '';
      hideEnterInfo();
      showScreen('screen-create');
    });
    $('goEnterBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      $('enterError').textContent = '';
      $('codeInput').value = '';
      hideEnterInfo();
      showScreen('screen-enter');
    });

    // Create form.
    $('customToggle').addEventListener('click', function () {
      var panel = $('customPanel');
      panel.style.display = panel.style.display === 'none' ? '' : 'none';
      A.Audio.sfx('click');
    });
    var optBtns = document.querySelectorAll('.opt-btn');
    for (var oi = 0; oi < optBtns.length; oi++) {
      optBtns[oi].addEventListener('click', function () {
        var group = this.getAttribute('data-group');
        var value = this.getAttribute('data-value');
        custom[group] = value;
        var sibs = document.querySelectorAll('.opt-btn[data-group="' + group + '"]');
        for (var si = 0; si < sibs.length; si++) {
          sibs[si].classList.toggle('selected', sibs[si] === this);
        }
        A.Audio.sfx('click');
      });
    }
    $('assistCheck').addEventListener('change', function () {
      assistMode = !!this.checked;
    });
    $('createForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var message = $('msgInput').value.trim();
      var recipient = $('recipientInput').value.trim();
      var author = $('authorInput').value.trim();
      var errEl = $('createError');
      if (!message) { errEl.textContent = t('messageRequired'); return; }
      errEl.textContent = '';
      A.Net.createGame({
        message: message,
        recipient: recipient,
        author: author,
        difficulty: $('diffSelect').value,
        musicStyle: $('musicSelect').value,
        unlockAt: $('unlockInput').value || '',
        easyAfter: $('easyAfterInput').value || '',
        rocketType: custom.rocket,
        backgroundType: custom.background,
        planetType: custom.planet,
        assistMode: assistMode
      }).then(function (res) {
        var link = window.location.origin + window.location.pathname + '?code=' + res.code;
        $('codeBig').textContent = res.code;
        $('shareLink').textContent = link;
        $('shareLink').href = link;
        currentConfig = { message: message, recipient: recipient, author: author, difficulty: $('diffSelect').value, musicStyle: $('musicSelect').value, unlockAt: $('unlockInput').value || '', easyAfter: $('easyAfterInput').value || '', rocketType: custom.rocket, backgroundType: custom.background, planetType: custom.planet, assistMode: assistMode, code: res.code };
        showScreen('screen-code');
      }).catch(function () {
        errEl.textContent = t('createFailed');
      });
    });

    // Code screen.
    $('copyCodeBtn').addEventListener('click', function () { copyText($('codeBig').textContent, this); });
    $('copyLinkBtn').addEventListener('click', function () {
      copyText($('shareLink').textContent, this);
    });
    $('playMineBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      if (currentConfig) enterGame(currentConfig);
    });

    // Enter-code form.
    $('enterForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = $('codeInput').value;
      var clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
      // Config already loaded (clear count / letter hook / easyAfter
      // shown): same code + tap again = set off.
      if (pendingConfig && clean === pendingConfig.code) {
        var cfg = pendingConfig;
        hideEnterInfo();
        enterGame(cfg);
        return;
      }
      hideEnterInfo();
      loadByCode(code, $('enterError'));
    });

    // Trial mode: pick a difficulty and play right away.
    var trialBtns = document.querySelectorAll('.trial-diff');
    for (var ti = 0; ti < trialBtns.length; ti++) {
      trialBtns[ti].addEventListener('click', function () {
        A.Audio.sfx('click');
        currentConfig = { message: '', difficulty: this.getAttribute('data-diff'), unlockAt: '', code: '0000', trial: true };
        startGame();
      });
    }
    // Letter screen: create-your-own-game (shown for trial wins).
    $('letterCreateBtn').addEventListener('click', function () {
      A.Audio.sfx('click');
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      $('createError').textContent = '';
      showScreen('screen-create');
    });

    // Back buttons.
    var backs = document.querySelectorAll('[data-back]');
    for (var i = 0; i < backs.length; i++) {
      backs[i].addEventListener('click', function () {
        stopCountdown();
        hideEnterInfo();
        if (game) { game.stop(); game = null; }
        cancelAnimationFrame(rafId);
        A.Audio.stopMusic();
        showScreen('screen-home');
      });
    }

    // Game over / win buttons.
    $('retryBtn').addEventListener('click', function () { A.Audio.sfx('click'); startGame(); });
    $('againBtn').addEventListener('click', function () { A.Audio.sfx('click'); startGame(); });
    $('overHomeBtn').addEventListener('click', function () {
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      showScreen('screen-home');
    });
    $('letterHomeBtn').addEventListener('click', function () {
      if (game) { game.stop(); game = null; }
      cancelAnimationFrame(rafId);
      A.Audio.stopMusic();
      showScreen('screen-home');
    });

    // Keyboard input.
    window.addEventListener('keydown', function (e) {
      keys[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });

    // Pointer (mouse / touch) drag on the canvas.
    function pointerPos(e) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (LOGICAL_W / rect.width),
        y: (e.clientY - rect.top) * (LOGICAL_H / rect.height)
      };
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!game || game.getState().state !== 'playing') return;
      dragging = true;
      var p = pointerPos(e);
      game.setTarget(p.x, p.y);
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!dragging || !game) return;
      var p = pointerPos(e);
      game.setTarget(p.x, p.y);
      e.preventDefault();
    });
    function endDrag() { dragging = false; if (game) game.clearTarget(); }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // Deep link: ?code=XXXX loads that game straight away.
    var params = new URLSearchParams(window.location.search);
    var codeParam = params.get('code');
    if (codeParam) {
      var errEl = $('enterError');
      var cleanCode = codeParam.toUpperCase().replace(/[^A-Z0-9]/g, '');
      showScreen('screen-enter');
      $('codeInput').value = cleanCode;
      if (cleanCode === '0000') {
        // Trial code: straight to the difficulty picker, as before.
        loadByCode(codeParam, errEl);
      }
      // Any other code stays pre-filled here until the player taps
      // 开始游戏 — the enter form submit below loads it.
    } else {
      showScreen('screen-home');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
