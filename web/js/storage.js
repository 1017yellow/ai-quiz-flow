/* 本地存储层：所有数据只存在浏览器 localStorage，不上传任何服务器 */
const Store = (() => {
  const KEYS = {
    questions: 'aqf.questions.v1',
    settings: 'aqf.settings.v1',
    history: 'aqf.history.v1',
    wrong: 'aqf.wrong.v1',
    answers: 'aqf.answers.v1',
    attempts: 'aqf.attempts.v1',
    round: 'aqf.round.v1',
    dirs: 'aqf.dirs.v1',
    collapsed: 'aqf.collapsed.v1',
  };

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      console.warn('读取存储失败', key, e);
      return fallback;
    }
  }

  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  const DEFAULT_SETTINGS = {
    immediateJudge: true,   // 立即判断对错
    autoNextSec: 3,         // 答对后自动进下一题的秒数（支持小数）
    timerMin: 0,            // 限时分钟数，0 = 不限时
    shuffleQuestions: false,// 题目乱序
    shuffleOptions: false,  // 选项乱序
    rangeMode: 'all',       // all | range | percent
    rangeFrom: 1,
    rangeTo: null,
    percent: 50,
    dirTotal: 20,           // 百分比模式：总题数
    dirAllocs: [],          // 百分比模式：[{dirId, percent, freqOn, freqPercent}]
  };

  /* ---------- 目录 ---------- */

  function uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /**
   * 目录迁移：老版本题目只有 category 字符串。
   * 首次升级时按 category 建同名目录，并把 dirId 补上；之后新题都挂目录 id。
   */
  function ensureDirs() {
    let dirs = read(KEYS.dirs, null);
    if (dirs === null) {
      dirs = [];
      const qs = read(KEYS.questions, []);
      const byName = {};
      qs.forEach(q => {
        const cat = q.category || '未分类';
        if (!byName[cat]) {
          const d = { id: uid(), name: cat, parentId: null, order: Object.keys(byName).length };
          byName[cat] = d;
          dirs.push(d);
        }
        q.dirId = byName[cat].id;
      });
      write(KEYS.dirs, dirs);
      write(KEYS.questions, qs);
    }
    return dirs;
  }

  function saveDirs(dirs) { write(KEYS.dirs, dirs); }

  function addDir(name, parentId) {
    const dirs = ensureDirs();
    const siblings = dirs.filter(d => (d.parentId || null) === (parentId || null));
    const d = { id: uid(), name: name, parentId: parentId || null, order: siblings.length };
    dirs.push(d);
    saveDirs(dirs);
    return d;
  }

  function renameDir(id, name) {
    const dirs = ensureDirs();
    const d = dirs.find(x => x.id === id);
    if (d) { d.name = name; saveDirs(dirs); }
  }

  /** 删除目录：子目录与题目一并归到「未分类」（没有就先建一个） */
  function deleteDir(id) {
    const dirs = ensureDirs();
    const target = dirs.find(d => d.id === id);
    if (!target) return;
    const ids = new Set([id]);
    // 收集所有子孙目录
    let grew = true;
    while (grew) {
      grew = false;
      dirs.forEach(d => {
        if (d.parentId && ids.has(d.parentId) && !ids.has(d.id)) { ids.add(d.id); grew = true; }
      });
    }
    let orphan = dirs.find(d => d.name === '未分类' && !d.parentId && !ids.has(d.id));
    if (!orphan) {
      orphan = { id: uid(), name: '未分类', parentId: null, order: 999 };
      dirs.push(orphan);
    }
    const qs = read(KEYS.questions, []);
    qs.forEach(q => { if (ids.has(q.dirId)) q.dirId = orphan.id; });
    write(KEYS.questions, qs);
    saveDirs(dirs.filter(d => !ids.has(d.id)));
  }

  /* ---------- 作答统计 ---------- */

  function getAttempts() { return read(KEYS.attempts, {}); }

  /* ---------- 折叠状态 ---------- */

  function getCollapsed() { return read(KEYS.collapsed, []); }
  function saveCollapsed(list) { write(KEYS.collapsed, list); }

  return {
    KEYS,
    getQuestions: () => read(KEYS.questions, []),
    saveQuestions: (list) => write(KEYS.questions, list),

    getSettings: () => Object.assign({}, DEFAULT_SETTINGS, read(KEYS.settings, {})),
    saveSettings: (s) => write(KEYS.settings, s),

    getHistory: () => read(KEYS.history, []),
    addHistory: (round) => {
      const list = read(KEYS.history, []);
      list.unshift(round);
      write(KEYS.history, list.slice(0, 200)); // 最多保留 200 条
    },

    getWrong: () => read(KEYS.wrong, {}),
    recordWrong: (qid) => {
      const map = read(KEYS.wrong, {});
      const item = map[qid] || { count: 0, lastAt: 0 };
      item.count += 1;
      item.lastAt = Date.now();
      map[qid] = item;
      write(KEYS.wrong, map);
    },
    removeWrong: (qid) => {
      const map = read(KEYS.wrong, {});
      delete map[qid];
      write(KEYS.wrong, map);
    },
    clearWrong: () => write(KEYS.wrong, {}),

    getAnswers: () => read(KEYS.answers, {}),
    recordAnswer: (qid, chosen, correct) => {
      const map = read(KEYS.answers, {});
      map[qid] = { chosen, correct, at: Date.now() };
      write(KEYS.answers, map);
      const att = read(KEYS.attempts, {});
      att[qid] = (att[qid] || 0) + 1;
      write(KEYS.attempts, att);
      if (!correct) Store.recordWrong(qid);
    },
    getAttempts,

    // 目录
    ensureDirs, saveDirs, addDir, renameDir, deleteDir,
    getDirs: () => ensureDirs(),

    // 目录折叠状态
    getCollapsed, saveCollapsed,

    // 进行中的一轮（用于中断后继续）
    getRound: () => read(KEYS.round, null),
    saveRound: (r) => write(KEYS.round, r),
    clearRound: () => localStorage.removeItem(KEYS.round),
  };
})();
