/* 应用外壳：视图切换、首页设定、导入界面、错题本/历史、弹层 */
const App = (() => {
  const $ = (id) => document.getElementById(id);

  const VIEWS = ['home', 'quiz', 'result', 'catalog', 'wrong', 'history'];
  const TITLES = {
    home: 'AI 题库工作流', quiz: '刷题', result: '本轮成绩',
    catalog: '目录', wrong: '错题本', history: '历史记录',
  };
  let currentView = 'home';

  /* ---------- 视图切换 ---------- */

  function show(view) {
    currentView = view;
    VIEWS.forEach(v => {
      $('view-' + v).hidden = v !== view;
    });
    $('view-title').textContent = TITLES[view] || '';
    $('btn-back').hidden = view === 'home' || view === 'quiz' || view === 'result';
    $('topbar-timer').hidden = view !== 'quiz';
    window.scrollTo(0, 0);
    if (view === 'home') renderHome();
    if (view === 'catalog') Dirs.renderCatalog();
    if (view === 'wrong') renderWrong();
    if (view === 'history') renderHistory();
  }

  /* ---------- 弹层 ---------- */

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  function confirm(title, text, onOk) {
    const modal = $('modal');
    modal.innerHTML = '<div class="modal-title">' + escapeHtml(title) + '</div>' +
      '<div>' + escapeHtml(text) + '</div>' +
      '<div class="btn-row">' +
      '<button class="btn btn-ghost" id="m-cancel">取消</button>' +
      '<button class="btn btn-primary" id="m-ok">确定</button></div>';
    $('modal-mask').hidden = false;
    modal.querySelector('#m-cancel').addEventListener('click', hideModal);
    modal.querySelector('#m-ok').addEventListener('click', () => { hideModal(); onOk(); });
  }

  /** 表单弹层：onOk 返回 false 表示校验没过，不关弹层 */
  function form(title, fieldsHtml, onOk) {
    const modal = $('modal');
    modal.innerHTML = '<div class="modal-title">' + escapeHtml(title) + '</div>' +
      '<div class="form-body">' + fieldsHtml + '</div>' +
      '<div class="btn-row">' +
      '<button class="btn btn-ghost" id="m-cancel">取消</button>' +
      '<button class="btn btn-primary" id="m-ok">保存</button></div>';
    $('modal-mask').hidden = false;
    modal.querySelector('#m-cancel').addEventListener('click', hideModal);
    modal.querySelector('#m-ok').addEventListener('click', () => {
      if (onOk() !== false) hideModal();
    });
  }

  /** 二选一弹窗（继续上一轮 / 重新开始） */
  function choice(title, text, okText, cancelText, onOk, onCancel) {
    const modal = $('modal');
    modal.innerHTML = '<div class="modal-title">' + escapeHtml(title) + '</div>' +
      '<div>' + escapeHtml(text) + '</div>' +
      '<div class="btn-row">' +
      '<button class="btn btn-ghost" id="m-cancel">' + escapeHtml(cancelText) + '</button>' +
      '<button class="btn btn-primary" id="m-ok">' + escapeHtml(okText) + '</button></div>';
    $('modal-mask').hidden = false;
    modal.querySelector('#m-cancel').addEventListener('click', () => { hideModal(); onCancel && onCancel(); });
    modal.querySelector('#m-ok').addEventListener('click', () => { hideModal(); onOk(); });
  }

  function hideModal() { $('modal-mask').hidden = true; }

  /* ---------- 首页 ---------- */

  function renderHome() {
    const qs = Store.getQuestions();
    const wrong = Store.getWrong();
    const attempts = Store.getAttempts();
    const history = Store.getHistory();
    const errCount = qs.filter(q => {
      const att = attempts[q.id] || 0;
      const wr = (wrong[q.id] && wrong[q.id].count) || 0;
      return att >= 5 && wr >= 1;
    }).length;
    const fewCount = qs.filter(q => (attempts[q.id] || 0) < 5).length;
    $('home-stats').innerHTML = [
      [qs.length, '题库'],
      [errCount, '易错题'],
      [fewCount, '刷得少'],
      [history.length, '已刷轮数'],
    ].map(([n, label]) =>
      '<div class="stat-tile"><div class="stat-num">' + n + '</div><div class="stat-label">' + label + '</div></div>'
    ).join('');

    // 回填设定
    const s = Store.getSettings();
    $('set-immediate').checked = s.immediateJudge;
    $('set-autonext').value = s.autoNextSec;
    $('set-timer').checked = s.timerMin > 0;
    $('set-timermin').value = s.timerMin || 30;
    $('row-timermin').hidden = !(s.timerMin > 0);
    $('row-autonext').style.display = s.immediateJudge ? '' : 'none';
    $('shuffle-q').checked = s.shuffleQuestions;
    $('shuffle-opt').checked = s.shuffleOptions;
    document.querySelector('input[name=range][value=' + s.rangeMode + ']').checked = true;
    $('range-from').value = s.rangeFrom || '';
    $('range-to').value = s.rangeTo || '';
    $('dir-total').value = s.dirTotal || 20;
    renderDirAllocEditor(s);
    $('dir-alloc-editor').hidden = s.rangeMode !== 'percent';
  }

  /* ---------- 百分比（目录配比）编辑器 ---------- */

  function renderDirAllocEditor(s) {
    const box = $('dir-alloc-list');
    const dirs = Store.getDirs();
    const qs = Store.getQuestions();
    // 只列出有题的目录（含子目录合计）
    const candidates = dirs.filter(d => Dirs.questionsInSubtree(dirs, d.id, qs).length);
    const allocs = s.dirAllocs || [];
    box.innerHTML = candidates.map(d => {
      const a = allocs.find(x => x.dirId === d.id) || { on: false, percent: 0, freqOn: false, freqPercent: 70 };
      return '<div class="alloc-row" data-dir="' + d.id + '">' +
        '<label class="alloc-main"><input type="checkbox" class="alloc-on" ' + (a.on ? 'checked' : '') + '>' +
        '<span class="alloc-name">' + escapeHtml(d.name) + '</span>' +
        '<input type="number" class="input-num alloc-pct" min="0" max="100" value="' + (a.percent || 0) + '" ' + (a.on ? '' : 'disabled') + '> %</label>' +
        '<label class="alloc-freq" ' + (a.on ? '' : 'hidden') + '>' +
        '<input type="checkbox" class="alloc-freqon" ' + (a.freqOn ? 'checked' : '') + '> 高频易错' +
        '<input type="number" class="input-num alloc-freqpct" min="0" max="100" value="' + (a.freqPercent == null ? 70 : a.freqPercent) + '" ' + (a.freqOn ? '' : 'disabled') + '> %</label>' +
        '</div>';
    }).join('') || '<div class="hint">还没有目录，先去「目录」页新建。</div>';

    box.querySelectorAll('.alloc-row').forEach(row => {
      const dirId = row.dataset.dir;
      const on = row.querySelector('.alloc-on');
      const pct = row.querySelector('.alloc-pct');
      const freqRow = row.querySelector('.alloc-freq');
      const freqOn = row.querySelector('.alloc-freqon');
      const freqPct = row.querySelector('.alloc-freqpct');
      on.addEventListener('change', () => {
        pct.disabled = !on.checked;
        freqRow.hidden = !on.checked;
        updateSum();
      });
      freqOn.addEventListener('change', () => {
        freqPct.disabled = !freqOn.checked;
        if (freqOn.checked && (+freqPct.value === 0)) freqPct.value = 70;
        updateSum();
      });
      pct.addEventListener('input', updateSum);
      freqPct.addEventListener('input', updateSum);
    });
    updateSum();
  }

  function allocSum() {
    let sum = 0;
    document.querySelectorAll('#dir-alloc-list .alloc-row').forEach(row => {
      if (row.querySelector('.alloc-on').checked) sum += +row.querySelector('.alloc-pct').value || 0;
    });
    return sum;
  }

  function updateSum() {
    const sum = allocSum();
    const el = $('dir-alloc-sum');
    el.textContent = '当前合计：' + sum + '%（必须正好 100%）';
    el.className = 'alloc-sum' + (sum === 100 ? ' ok' : ' bad');
  }

  function collectDirAllocs() {
    const out = [];
    document.querySelectorAll('#dir-alloc-list .alloc-row').forEach(row => {
      const on = row.querySelector('.alloc-on').checked;
      if (!on) return;
      out.push({
        dirId: row.dataset.dir,
        percent: +row.querySelector('.alloc-pct').value || 0,
        freqOn: row.querySelector('.alloc-freqon').checked,
        freqPercent: +row.querySelector('.alloc-freqpct').value || 0,
      });
    });
    return out;
  }

  function saveSettingsFromUI() {
    const s = Store.getSettings();
    s.immediateJudge = $('set-immediate').checked;
    s.autoNextSec = Math.max(0.1, +$('set-autonext').value || 3);
    s.timerMin = $('set-timer').checked ? Math.max(1, +$('set-timermin').value || 30) : 0;
    s.shuffleQuestions = $('shuffle-q').checked;
    s.shuffleOptions = $('shuffle-opt').checked;
    s.rangeMode = document.querySelector('input[name=range]:checked').value;
    s.rangeFrom = +$('range-from').value || 1;
    s.rangeTo = +$('range-to').value || null;
    s.dirTotal = Math.max(1, +$('dir-total').value || 20);
    s.dirAllocs = collectDirAllocs();
    Store.saveSettings(s);
  }

  function startQuiz() {
    const qs = Store.getQuestions();
    if (!qs.length) { toast('先导入题库再开刷'); show('home'); return; }
    saveSettingsFromUI();
    const s = Store.getSettings();
    if (s.rangeMode === 'percent') {
      const sum = s.dirAllocs.reduce((t, a) => t + a.percent, 0);
      if (!s.dirAllocs.length) { toast('先勾选至少一个目录并填百分比'); return; }
      if (sum !== 100) { toast('各目录百分比加起来必须正好 100%，现在是 ' + sum + '%'); return; }
    }
    if (Quiz.hasUnfinished()) {
      choice('继续上一轮？', '检测到上一轮还没做完，可以接着做，也可以重开一轮。', '继续上一轮', '重新开始',
        () => { show('quiz'); Quiz.start(qs, Store.getRound()); },
        () => { Store.clearRound(); show('quiz'); Quiz.start(qs, null); });
    } else {
      Store.clearRound();
      show('quiz');
      Quiz.start(qs, null);
    }
  }

  /* ---------- 导入 ---------- */

  const PROMPT_TEMPLATE = `你是题目转换工具，不是答题者。禁止回答题目、解题、分析或点评。
你的唯一任务：把用户提供的资料原样转换成题库 JSON。

输出要求：
1. 只输出一个 \`\`\`json 代码块，代码块外一个字都不要有（不要解释、不要前言、不要总结、不要复述题目）；
2. 代码块里是题目数据，不是答案；
3. correctAnswer 填资料里的标准答案，不是你的作答。

JSON 格式：
{
  "questions": [
    {
      "stem": "题干原文，与资料一致，开头带题号",
      "optionA": "选项A内容", "optionB": "选项B内容",
      "optionC": "选项C内容", "optionD": "选项D内容",
      "correctAnswer": "A",
      "explanation": "解析，没有可省略",
      "number": 1,
      "category": "章节名"
    }
  ]
}

最后再读一遍：只输出一个 json 代码块，里面是题目数据不是答案；不足四个选项留空字符串；按资料原题号填 number。`;

  function doImport(text) {
    const box = $('import-result');
    try {
      const r = Importer.importFromText(text);
      box.innerHTML = '<span class="ok">✓ 导入成功：新增 ' + r.added + ' 题</span>' +
        (r.duplicated ? '，重复跳过 ' + r.duplicated + ' 题' : '') +
        (r.skipped ? '，<span class="err">无效跳过 ' + r.skipped + ' 题</span>' : '');
      renderHome();
    } catch (e) {
      box.innerHTML = '<span class="err">✗ 导入失败：' + escapeHtml(e.message) + '</span>';
    }
  }

  /* ---------- 错题本 / 历史 ---------- */

  function renderWrong() {
    const qs = Store.getQuestions();
    const wrong = Store.getWrong();
    const box = $('wrong-list');
    const items = qs.filter(q => wrong[q.id]);
    if (!items.length) { box.innerHTML = '<div class="card hint">错题本是空的，继续保持！</div>'; return; }
    box.innerHTML = '<div class="card">' + items.map(q => {
      const ans = Store.getAnswers()[q.id];
      return '<div class="list-item"><div class="li-title">' + escapeHtml(q.stem) + '</div>' +
        '<div class="li-sub"><span class="badge bad">答错 ' + wrong[q.id].count + ' 次</span>' +
        '正确答案：' + q.correctAnswer +
        (ans ? '　你选了：' + ans.chosen : '') + '</div>' +
        (q.explanation ? '<div class="li-exp">' + escapeHtml(q.explanation) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }

  function renderHistory() {
    const list = Store.getHistory();
    const box = $('history-list');
    if (!list.length) { box.innerHTML = '<div class="card hint">还没有刷题记录。</div>'; return; }
    box.innerHTML = list.map(h => {
      const rate = h.answered ? Math.round(h.correct / h.answered * 100) : 0;
      const d = new Date(h.at);
      const time = d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return '<div class="list-item"><div class="li-title">' + time +
        '　<span class="badge ' + (rate >= 60 ? 'ok' : 'bad') + '">' + h.correct + '/' + h.answered + '（' + rate + '%）</span></div>' +
        '<div class="li-sub">' + h.mode + '模式' + (h.auto ? ' · 到点自动交卷' : '') +
        ' · 用时 ' + Math.max(1, Math.round(h.durationSec / 60)) + ' 分钟</div></div>';
    }).join('');
  }

  /* ---------- 结果页 ---------- */

  function showResult(r) {
    const rate = r.answered ? Math.round(r.correct / r.answered * 100) : 0;
    $('result-card').innerHTML =
      '<div class="result-line">' + (r.auto ? '⏰ 限时到点，自动交卷' : '本轮已完成') + '</div>' +
      '<div class="result-score">' + rate + '%</div>' +
      '<div class="result-line">答对 ' + r.correct + ' 题 / 共作答 ' + r.answered + ' 题（本轮 ' + r.total + ' 题）</div>' +
      '<div class="result-line">用时 ' + Math.max(1, Math.round(r.durationSec / 60)) + ' 分钟，错题已收进错题本</div>';
    show('result');
  }

  /* ---------- 工具 ---------- */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function updateTimer(text) {
    const el = $('topbar-timer');
    el.textContent = text;
    el.hidden = currentView !== 'quiz';
  }

  function setQuizPos(pos, total) {
    $('quiz-pos').textContent = '第 ' + pos + ' 题';
    $('quiz-total').textContent = '共 ' + total + ' 题';
    $('quiz-progress-fill').style.width = (pos / total * 100) + '%';
  }

  /* ---------- 事件绑定 ---------- */

  function bind() {
    // 首页设定联动
    $('set-immediate').addEventListener('change', (e) => {
      $('row-autonext').style.display = e.target.checked ? '' : 'none';
    });
    $('set-timer').addEventListener('change', (e) => {
      $('row-timermin').hidden = !e.target.checked;
    });
    document.querySelectorAll('input[name=range]').forEach(r => {
      r.addEventListener('change', () => {
        $('dir-alloc-editor').hidden = document.querySelector('input[name=range]:checked').value !== 'percent';
      });
    });
    $('btn-start').addEventListener('click', startQuiz);

    // 导航
    $('nav-import').addEventListener('click', () => {
      $('card-import').scrollIntoView({ behavior: 'smooth' });
    });
    $('nav-catalog').addEventListener('click', () => show('catalog'));
    $('nav-wrong').addEventListener('click', () => show('wrong'));
    $('nav-history').addEventListener('click', () => show('history'));
    $('btn-back').addEventListener('click', () => show('home'));

    // 导入
    $('btn-import').addEventListener('click', () => {
      const text = $('import-text').value;
      if (!text.trim()) { toast('先粘贴内容或选择文件'); return; }
      doImport(text);
    });
    $('import-file').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { $('import-text').value = reader.result; doImport(reader.result); };
      reader.readAsText(f, 'utf-8');
    });
    $('prompt-template').textContent = PROMPT_TEMPLATE;
    $('btn-copy-prompt').addEventListener('click', () => {
      navigator.clipboard.writeText(PROMPT_TEMPLATE).then(() => toast('模板已复制'));
    });
    $('link-prompt').addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelector('.prompt-box').open = true;
      document.querySelector('.prompt-box').scrollIntoView({ behavior: 'smooth' });
    });

    // 结果页
    $('btn-result-home').addEventListener('click', () => show('home'));
    $('btn-result-again').addEventListener('click', () => {
      Store.clearRound();
      show('quiz');
      Quiz.start(Store.getQuestions(), null);
    });

    // 错题本
    $('btn-clear-wrong').addEventListener('click', () => {
      confirm('清空错题本', '确定清空所有错题记录吗？此操作不可恢复。', () => {
        Store.clearWrong();
        renderWrong();
        toast('错题本已清空');
      });
    });

    // 刷题页离开保护
    window.addEventListener('beforeunload', (e) => {
      if (currentView === 'quiz' && !Quiz.state.finished) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    $('modal-mask').addEventListener('click', (e) => {
      if (e.target === $('modal-mask')) hideModal();
    });
  }

  function init() {
    bind();
    renderHome();
    show('home');
    // Service Worker（PWA 离线）
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return { show, toast, confirm, choice, form, showResult, updateTimer, setQuizPos, escapeHtml };
})();
