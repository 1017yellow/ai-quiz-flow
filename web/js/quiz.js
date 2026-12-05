/* 刷题引擎：组卷（含高频易错配比）、作答、判分、限时、答题卡 */
const Quiz = (() => {
  const LETTERS = ['A', 'B', 'C', 'D'];
  const MATURE = 5; // 做满 5 次才算「熟练/易错」，不满 5 次算「刷得少」

  const state = {
    queue: [],        // 本轮题目（按出题顺序）
    optOrders: {},    // 每题的选项展示顺序 { qid: ['A','B',...] }
    index: 0,         // 当前位置
    picks: {},        // 已选答案 { qid: 'A' }
    judged: {},       // 已判分记录 { qid: {chosen, correct} }
    immediate: true,
    autoNextSec: 3,
    timerMin: 0,
    timerId: null,
    remainSec: 0,
    startedAt: 0,
    finished: false,
    autoNextTimer: null,
    cdTimer: null,    // 倒计时短提示
  };

  /* ---------- 组卷 ---------- */

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** 题目分类：err=易错（做满5次且错过） / few=刷得少（不满5次） / master=熟练（做满5次全对） */
  function classify(q) {
    const att = (Store.getAttempts()[q.id] || 0);
    const wr = (Store.getWrong()[q.id] && Store.getWrong()[q.id].count) || 0;
    if (att >= MATURE && wr >= 1) return 'err';
    if (att < MATURE) return 'few';
    return 'master';
  }

  const wrongCount = (q) => (Store.getWrong()[q.id] && Store.getWrong()[q.id].count) || 0;

  /**
   * 从一个池里抽 n 题。
   * freqOn=false：纯随机。
   * freqOn=true：前 h=round(n*freqPercent/100) 题从易错池按错误次数从多到少取；
   *   易错不够从「刷得少」随机补，再不够从「熟练」随机补，还不够从错得最少的易错随机补；
   *   其余 n-h 题优先从「刷得少」随机选，再从「熟练」，最后从错得最少的易错补，保证刷满。
   */
  function pickFromPool(pool, n, freqOn, freqPercent) {
    if (n <= 0 || !pool.length) return [];
    if (!freqOn) return shuffle(pool).slice(0, Math.min(n, pool.length));

    const errPool = pool.filter(q => classify(q) === 'err')
      .sort((a, b) => wrongCount(b) - wrongCount(a));
    const fewPool = shuffle(pool.filter(q => classify(q) === 'few'));
    const masterPool = shuffle(pool.filter(q => classify(q) === 'master'));

    const picked = [];
    const taken = new Set();
    const take = (q) => { if (!taken.has(q.id) && picked.length < n) { picked.push(q); taken.add(q.id); return true; } return false; };

    // 高频部分：易错按错误次数从多到少
    const h = Math.round(n * (freqPercent == null ? 70 : freqPercent) / 100);
    for (const q of errPool) { if (picked.length >= h) break; take(q); }
    if (picked.length < h) fewPool.forEach(take);
    if (picked.length < h) masterPool.forEach(take);
    for (let i = errPool.length - 1; i >= 0; i--) { if (picked.length >= h) break; take(errPool[i]); }

    // 非高频部分：刷得少优先 → 熟练 → 错得最少的易错
    fewPool.forEach(take);
    masterPool.forEach(take);
    for (let i = errPool.length - 1; i >= 0; i--) { if (picked.length >= n) break; take(errPool[i]); }

    return picked;
  }

  /** 按首页设定从题库里抽题 */
  function buildQueue(all) {
    const s = Store.getSettings();
    let pool = all.slice();
    if (s.rangeMode === 'range') {
      const from = Math.max(1, +s.rangeFrom || 1);
      const to = Math.max(from, +s.rangeTo || all.length);
      pool = all.filter(q => q.number >= from && q.number <= to);
      if (s.shuffleQuestions) pool = shuffle(pool);
      return pool;
    }
    if (s.rangeMode === 'percent') {
      // 百分比模式：跨目录配比，总和 100%；每目录可开高频易错
      const total = Math.max(1, +s.dirTotal || 20);
      const dirs = Store.getDirs();
      let result = [];
      (s.dirAllocs || []).forEach(a => {
        if (!a.on || !(a.percent > 0)) return;
        const ids = new Set(Dirs.descendantIds(dirs, a.dirId).concat(a.dirId));
        const sub = all.filter(q => ids.has(q.dirId));
        const n = Math.round(total * a.percent / 100);
        result = result.concat(pickFromPool(sub, n, !!a.freqOn, a.freqPercent));
      });
      // 去重（理论上不会重复，保险起见）
      const seen = new Set();
      result = result.filter(q => !seen.has(q.id) && seen.add(q.id));
      if (s.shuffleQuestions) {
        // 易错在前、错得多的排最前，非高频随机排后面：整体不再打乱
      }
      return result;
    }
    if (s.shuffleQuestions) pool = shuffle(pool);
    return pool;
  }

  function start(all, resumeRound) {
    stopTimer();
    state.finished = false;
    state.autoNextTimer && clearTimeout(state.autoNextTimer);
    stopCountdown();
    if (resumeRound) {
      Object.assign(state, {
        queue: resumeRound.queue, optOrders: resumeRound.optOrders,
        index: resumeRound.index, picks: resumeRound.picks,
        judged: resumeRound.judged, immediate: resumeRound.immediate,
        autoNextSec: resumeRound.autoNextSec, timerMin: resumeRound.timerMin,
        remainSec: resumeRound.remainSec, startedAt: Date.now(),
      });
    } else {
      const s = Store.getSettings();
      const queue = buildQueue(all);
      if (!queue.length) throw new Error('没有可刷的题目，先导入题库或调整范围');
      const optOrders = {};
      queue.forEach(q => {
        const letters = LETTERS.filter(k => q['option' + k]);
        optOrders[q.id] = s.shuffleOptions ? shuffle(letters) : letters;
      });
      Object.assign(state, {
        queue, optOrders, index: 0, picks: {}, judged: {},
        immediate: s.immediateJudge, autoNextSec: s.autoNextSec,
        timerMin: s.timerMin, remainSec: s.timerMin * 60, startedAt: Date.now(),
      });
    }
    persist();
    render();
    startTimer();
  }

  function persist() {
    Store.saveRound({
      queue: state.queue, optOrders: state.optOrders, index: state.index,
      picks: state.picks, judged: state.judged, immediate: state.immediate,
      autoNextSec: state.autoNextSec, timerMin: state.timerMin, remainSec: state.remainSec,
    });
  }

  /* ---------- 计时 ---------- */

  function startTimer() {
    stopTimer();
    if (!state.timerMin) return;
    state.timerId = setInterval(() => {
      state.remainSec--;
      App.updateTimer(formatTime(state.remainSec));
      if (state.remainSec <= 0) { finish(true); }
    }, 1000);
    App.updateTimer(formatTime(state.remainSec));
  }

  function stopTimer() {
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
  }

  function formatTime(sec) {
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  /* ---------- 倒计时短提示（单行小气泡） ---------- */

  function stopCountdown() {
    if (state.cdTimer) { clearInterval(state.cdTimer); state.cdTimer = null; }
  }

  function startCountdown() {
    stopCountdown();
    const el = document.getElementById('quiz-cd');
    if (!el) return;
    let remain = state.autoNextSec;
    const paint = () => { el.textContent = Math.max(0, remain).toFixed(1) + '秒…'; };
    paint();
    state.cdTimer = setInterval(() => {
      remain -= 0.1;
      if (remain <= 0) { stopCountdown(); paint(); return; }
      paint();
    }, 100);
  }

  /* ---------- 作答 ---------- */

  function currentQuestion() { return state.queue[state.index]; }

  function choose(letter) {
    const q = currentQuestion();
    if (!q || state.finished) return;
    if (state.immediate && state.judged[q.id]) return; // 已判分的不能再改
    state.picks[q.id] = letter;
    if (state.immediate) {
      const correct = letter === q.correctAnswer;
      state.judged[q.id] = { chosen: letter, correct };
      Store.recordAnswer(q.id, letter, correct);
      render();
      if (correct && state.autoNextSec > 0) {
        state.autoNextTimer && clearTimeout(state.autoNextTimer);
        state.autoNextTimer = setTimeout(() => next(), state.autoNextSec * 1000);
        startCountdown();
      }
    } else {
      render();
    }
    persist();
  }

  function next() {
    state.autoNextTimer && clearTimeout(state.autoNextTimer);
    stopCountdown();
    if (state.index < state.queue.length - 1) {
      state.index++;
      persist();
      render();
    } else if (!state.immediate) {
      finish(false); // 考试模式最后一题交卷
    }
  }

  function prev() {
    stopCountdown();
    if (state.index > 0) { state.index--; persist(); render(); }
  }

  /** 答题卡跳转：逐题模式只能去已答或当前之后的题；考试模式任意跳 */
  function jumpTo(i) {
    if (state.finished) return;
    const q = state.queue[i];
    if (!q) return;
    if (state.immediate && state.judged[q.id] === undefined && i < state.index) {
      // 逐题模式：跳过未答的题会排到后面，不允许往回跳到未答题
      App.toast('这题还没轮到，稍后会回来');
      return;
    }
    state.autoNextTimer && clearTimeout(state.autoNextTimer);
    stopCountdown();
    state.index = i;
    persist();
    render();
  }

  /* ---------- 交卷 ---------- */

  function finish(auto) {
    if (state.finished) return;
    state.finished = true;
    stopTimer();
    state.autoNextTimer && clearTimeout(state.autoNextTimer);
    stopCountdown();

    // 考试模式：此刻统一判分
    if (!state.immediate) {
      state.queue.forEach(q => {
        const chosen = state.picks[q.id];
        if (chosen) {
          const correct = chosen === q.correctAnswer;
          state.judged[q.id] = { chosen, correct };
          Store.recordAnswer(q.id, chosen, correct);
        }
      });
    }

    const total = state.queue.length;
    const answered = Object.keys(state.judged).length;
    const correct = Object.values(state.judged).filter(r => r.correct).length;
    const durationSec = Math.round((Date.now() - state.startedAt) / 1000);
    Store.addHistory({
      at: Date.now(), total, answered, correct,
      mode: state.immediate ? '逐题' : '考试',
      auto: !!auto, durationSec,
    });
    Store.clearRound();
    App.showResult({ total, answered, correct, durationSec, auto: !!auto });
  }

  /** 中断恢复：有进行中的一轮时询问用户 */
  function hasUnfinished() {
    const r = Store.getRound();
    return !!(r && r.queue && r.index < r.queue.length);
  }

  /* ---------- 渲染 ---------- */

  function render() {
    const q = currentQuestion();
    if (!q) return;
    const judged = state.judged[q.id];
    const showJudge = state.immediate && judged;

    App.setQuizPos(state.index + 1, state.queue.length);

    // 题干与选项
    document.getElementById('quiz-meta').textContent =
      (q.category || '') + (q.number ? ' · 第 ' + q.number + ' 题' : '');
    document.getElementById('quiz-stem').textContent = q.stem;

    const optBox = document.getElementById('quiz-options');
    optBox.innerHTML = '';
    state.optOrders[q.id].forEach(k => {
      const btn = document.createElement('button');
      btn.className = 'opt';
      btn.innerHTML = '<span class="opt-key">' + k + '</span><span>' +
        escapeHtml(q['option' + k]) + '</span>';
      const chosen = state.picks[q.id] === k;
      if (chosen) btn.classList.add('selected');
      if (showJudge) {
        if (k === q.correctAnswer) btn.classList.add('correct');
        else if (chosen) btn.classList.add('wrong');
        else btn.classList.add('dim');
      }
      btn.addEventListener('click', () => choose(k));
      optBox.appendChild(btn);
    });

    // 反馈卡
    const fb = document.getElementById('quiz-feedback');
    if (showJudge) {
      fb.hidden = false;
      fb.className = 'feedback ' + (judged.correct ? 'good' : 'bad');
      let html = '<div class="fb-title">' + (judged.correct ? '✓ 回答正确' : '✗ 回答错误') +
        '　正确答案：' + q.correctAnswer + '</div>';
      if (q.explanation) html += '<div class="fb-exp">' + escapeHtml(q.explanation) + '</div>';
      if (judged.correct && state.autoNextSec > 0) {
        html += '<div class="fb-cd"><span id="quiz-cd"></span></div>';
      }
      fb.innerHTML = html;
      if (judged.correct && state.autoNextSec > 0) startCountdown();
    } else {
      fb.hidden = true;
    }

    // 操作按钮（强制单行：按钮文字不换行）
    const acts = document.getElementById('quiz-actions');
    acts.innerHTML = '';
    if (state.immediate) {
      if (state.index > 0) addBtn(acts, '上一题', 'btn-ghost', prev);
      const last = state.index === state.queue.length - 1;
      const needJudge = state.judged[q.id] === undefined;
      if (!last || !needJudge) addBtn(acts, '下一题', 'btn-primary', next);
      if (last && !needJudge) addBtn(acts, '完成本轮', 'btn-primary', () => finish(false));
    } else {
      if (state.index > 0) addBtn(acts, '上一题', 'btn-ghost', prev);
      addBtn(acts, state.index === state.queue.length - 1 ? '交卷' : '下一题', 'btn-primary', next);
      addBtn(acts, '交卷判分', 'btn-ghost', () => {
        App.confirm('交卷判分', '交卷后将按当前答案统一判分，确定交卷吗？', () => finish(false));
      });
    }

    renderSheet();
  }

  function addBtn(box, text, cls, fn) {
    const b = document.createElement('button');
    b.className = 'btn ' + cls;
    b.textContent = text;
    b.addEventListener('click', fn);
    box.appendChild(b);
  }

  function renderSheet() {
    const sheet = document.getElementById('answer-sheet');
    sheet.innerHTML = '';
    state.queue.forEach((q, i) => {
      const b = document.createElement('button');
      b.className = 'sheet-num';
      b.textContent = q.number || (i + 1);
      const judged = state.judged[q.id];
      if (state.immediate && judged) b.classList.add(judged.correct ? 'correct' : 'wrong');
      else if (state.picks[q.id]) b.classList.add('answered');
      if (i === state.index) b.classList.add('current');
      b.addEventListener('click', () => jumpTo(i));
      sheet.appendChild(b);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  return { start, choose, next, prev, finish, hasUnfinished, state, LETTERS, pickFromPool, classify };
})();
