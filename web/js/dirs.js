/* 目录管理：目录树、前缀排序、拖动排序、折叠、批量勾选、题目增删改 */
const Dirs = (() => {
  const LETTERS = ['A', 'B', 'C', 'D'];
  const selected = new Set();   // 批量选中的题目 id

  /* ---------- 排序规则 ---------- */

  /** 只有名字开头就是数字（含「第1章」）才算带前缀；GB30871 这类中间含数字不算 */
  function prefixNum(name) {
    const m = String(name).match(/^(?:第)?(\d+)/);
    return m ? +m[1] : null;
  }

  /** 带前缀的按数字从小到大排前面；无前缀的按手动顺序排后面 */
  function sortSiblings(list) {
    return list.slice().sort((a, b) => {
      const na = prefixNum(a.name), nb = prefixNum(b.name);
      if (na !== null && nb !== null) return (na - nb) || a.name.localeCompare(b.name);
      if (na !== null) return -1;
      if (nb !== null) return 1;
      return (a.order || 0) - (b.order || 0);
    });
  }

  function childrenOf(dirs, parentId) {
    return sortSiblings(dirs.filter(d => (d.parentId || null) === (parentId || null)));
  }

  function descendantIds(dirs, id) {
    const out = [];
    let frontier = [id];
    while (frontier.length) {
      const next = [];
      dirs.forEach(d => { if (d.parentId && frontier.includes(d.parentId)) next.push(d.id); });
      out.push(...next);
      frontier = next;
    }
    return out;
  }

  /** 目录及其全部子目录下的题目 */
  function questionsInSubtree(dirs, id, all) {
    const ids = new Set([id, ...descendantIds(dirs, id)]);
    return all.filter(q => ids.has(q.dirId));
  }

  /* ---------- 折叠 ---------- */

  function isCollapsed(id) { return Store.getCollapsed().includes(id); }
  function toggleCollapse(id) {
    const list = Store.getCollapsed();
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    Store.saveCollapsed(list);
  }

  /* ---------- 拖动排序（无前缀目录） ---------- */

  let drag = null; // {id, placeholder}

  function bindDrag(handle, dirId, container, rerender) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const row = handle.closest('.dir-row');
      if (!row) return;
      drag = { id: dirId, row };
      row.classList.add('dragging');
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const siblings = [...container.querySelectorAll('.dir-row')].filter(r => r !== row);
        const target = siblings.find(r => {
          const b = r.getBoundingClientRect();
          return ev.clientY < b.top + b.height / 2;
        });
        if (target) container.insertBefore(row, target);
        else container.appendChild(row);
      };
      const up = () => {
        handle.releasePointerCapture(e.pointerId);
        row.classList.remove('dragging');
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        // 按新视觉顺序写回 order
        const rows = [...container.querySelectorAll('.dir-row')];
        const dirs = Store.getDirs();
        const idsInOrder = rows.map(r => r.dataset.dir);
        let order = 0;
        idsInOrder.forEach(id => {
          const d = dirs.find(x => x.id === id);
          if (d && prefixNum(d.name) === null) d.order = order++;
        });
        Store.saveDirs(dirs);
        rerender();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  /* ---------- 批量选择 ---------- */

  function clearSelection() { selected.clear(); }

  function dirCheckState(dirs, id, all) {
    const qs = questionsInSubtree(dirs, id, all);
    const inSel = qs.filter(q => selected.has(q.id)).length;
    if (!qs.length || inSel === 0) return 'none';
    return inSel === qs.length ? 'all' : 'some';
  }

  function toggleDir(dirs, id, all) {
    const state = dirCheckState(dirs, id, all);
    const qs = questionsInSubtree(dirs, id, all);
    if (state === 'all') qs.forEach(q => selected.delete(q.id));
    else qs.forEach(q => selected.add(q.id));
  }

  /* ---------- 渲染 ---------- */

  function renderCatalog() {
    const box = document.getElementById('catalog-list');
    const dirs = Store.getDirs();
    const all = Store.getQuestions();
    const roots = childrenOf(dirs, null);

    const toolbar = '<div class="btn-row catalog-toolbar">' +
      '<button class="btn btn-ghost" id="btn-add-dir">＋ 新建目录</button>' +
      '<button class="btn btn-primary" id="btn-add-q">＋ 添加题目</button></div>';

    if (!all.length) { box.innerHTML = toolbar + '<div class="card hint">题库还是空的，先去导入题库。</div>'; bindToolbar(box); return; }

    box.innerHTML = toolbar + (roots.length
      ? roots.map(d => renderDir(dirs, d, all, 0, box)).join('')
      : '<div class="card hint">还没有目录，点「新建目录」开始整理。</div>');

    bindToolbar(box);
    bindTreeEvents(box, dirs, all);
    renderBatchBar();
  }

  function renderDir(dirs, d, all, depth, container) {
    const kids = childrenOf(dirs, d.id);
    const qs = all.filter(q => q.dirId === d.id);
    const collapsed = isCollapsed(d.id);
    const check = dirCheckState(dirs, d.id, all);
    const prefixed = prefixNum(d.name) !== null;
    const total = questionsInSubtree(dirs, d.id, all).length;

    let html = '<div class="dir-block">' +
      '<div class="dir-row' + (collapsed ? ' collapsed' : '') + '" data-dir="' + d.id + '" style="margin-left:' + (depth * 18) + 'px">' +
      '<button class="dir-arrow" data-act="toggle">' + (collapsed ? '▸' : '▾') + '</button>' +
      '<input type="checkbox" class="dir-check" data-act="check" ' +
      (check === 'all' ? 'checked' : check === 'some' ? 'class="indeterminate"' : '') + '>' +
      '<span class="dir-name" data-act="toggle">' + App.escapeHtml(d.name) + '</span>' +
      '<span class="dir-count">' + total + ' 题</span>' +
      (prefixed ? '' : '<button class="dir-handle" data-act="drag" title="拖动排序">≡</button>') +
      '<button class="dir-act" data-act="rename" title="重命名">✎</button>' +
      '<button class="dir-act" data-act="addsub" title="加子目录">＋</button>' +
      '<button class="dir-act" data-act="del" title="删除">🗑</button>' +
      '</div>';

    if (!collapsed) {
      if (kids.length) html += kids.map(k => renderDir(dirs, k, all, depth + 1, container)).join('');
      if (qs.length) {
        html += '<div class="dir-questions" style="margin-left:' + ((depth + 1) * 18) + 'px">' +
          '<div class="dir-q-head" data-dir="' + d.id + '">题目（' + qs.length + '）</div>' +
          '<div class="dir-q-list" hidden>' +
          qs.map(q => renderQRow(q)).join('') +
          '</div></div>';
      }
    }
    html += '</div>';
    return html;
  }

  function renderQRow(q) {
    const st = Store.getAttempts()[q.id] || 0;
    const wr = (Store.getWrong()[q.id] && Store.getWrong()[q.id].count) || 0;
    return '<div class="q-row' + (selected.has(q.id) ? ' picked' : '') + '" data-q="' + q.id + '">' +
      '<input type="checkbox" class="q-check" ' + (selected.has(q.id) ? 'checked' : '') + '>' +
      '<div class="q-row-main" data-act="edit">' +
      '<div class="li-title">' + App.escapeHtml(q.stem) + '</div>' +
      '<div class="li-sub">答案：' + q.correctAnswer +
      (st ? '　刷 ' + st + ' 次' : '') +
      (wr ? '　<span class="badge bad">错 ' + wr + '</span>' : '') + '</div></div>' +
      '<button class="dir-act" data-act="delq" title="删除题目">🗑</button>' +
      '</div>';
  }

  function bindToolbar(box) {
    const addDir = box.querySelector('#btn-add-dir');
    const addQ = box.querySelector('#btn-add-q');
    if (addDir) addDir.addEventListener('click', () => promptDirName('新建目录', '', null, () => renderCatalog()));
    if (addQ) addQ.addEventListener('click', () => openQuestionForm(null, null, () => renderCatalog()));
  }

  function bindTreeEvents(box, dirs, all) {
    // 半选状态（indeterminate 是 DOM 属性，渲染后补设）
    box.querySelectorAll('input.dir-check.indeterminate').forEach(el => { el.indeterminate = true; });
    // 目录行事件（委托）
    box.querySelectorAll('.dir-row').forEach(row => {
      const id = row.dataset.dir;
      const rerender = () => renderCatalog();
      row.querySelectorAll('[data-act]').forEach(el => {
        const act = el.dataset.act;
        if (act === 'toggle') el.addEventListener('click', (e) => { e.stopPropagation(); toggleCollapse(id); rerender(); });
        else if (act === 'check') el.addEventListener('click', (e) => { e.stopPropagation(); toggleDir(dirs, id, all); rerender(); });
        else if (act === 'drag') bindDrag(el, id, box, rerender);
        else if (act === 'rename') el.addEventListener('click', (e) => {
          e.stopPropagation();
          const d = Store.getDirs().find(x => x.id === id);
          promptDirName('重命名目录', d.name, id, () => renderCatalog());
        });
        else if (act === 'addsub') el.addEventListener('click', (e) => {
          e.stopPropagation();
          promptDirName('新建子目录', '', id, () => renderCatalog());
        });
        else if (act === 'del') el.addEventListener('click', (e) => {
          e.stopPropagation();
          const d = Store.getDirs().find(x => x.id === id);
          App.confirm('删除目录', '「' + d.name + '」和它的子目录会删掉，里面的题目移到「未分类」。确定删除吗？', () => {
            Store.deleteDir(id); clearSelection(); renderCatalog();
          });
        });
      });
    });
    // 题目行事件
    box.querySelectorAll('.q-row').forEach(rowEl => {
      const qid = rowEl.dataset.q;
      rowEl.querySelector('.q-check').addEventListener('change', (e) => {
        if (e.target.checked) selected.add(qid); else selected.delete(qid);
        rowEl.classList.toggle('picked', e.target.checked);
        renderBatchBar();
      });
      rowEl.querySelectorAll('[data-act]').forEach(el => {
        if (el.dataset.act === 'delq') return; // 删除按钮单独绑定
        el.addEventListener('click', () => {
          const q = Store.getQuestions().find(x => x.id === qid);
          openQuestionForm(q, q.dirId, () => renderCatalog());
        });
      });
      rowEl.querySelector('[data-act="delq"]').addEventListener('click', () => {
        App.confirm('删除题目', '确定删除这道题吗？', () => {
          Store.saveQuestions(Store.getQuestions().filter(x => x.id !== qid));
          selected.delete(qid);
          renderCatalog();
        });
      });
    });
    // 题目分组展开/收起（默认收起）
    box.querySelectorAll('.dir-q-head').forEach(head => {
      head.addEventListener('click', () => {
        const list = head.nextElementSibling;
        list.hidden = !list.hidden;
        head.classList.toggle('open', !list.hidden);
      });
    });
  }

  /* ---------- 批量操作栏 ---------- */

  function renderBatchBar() {
    let bar = document.getElementById('batch-bar');
    const n = selected.size;
    if (!n) { if (bar) bar.hidden = true; return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'batch-bar';
      bar.className = 'batch-bar';
      document.getElementById('view-catalog').appendChild(bar);
      bar.addEventListener('click', (e) => {
        const act = e.target.dataset.act;
        if (act) batchAction(act);
      });
    }
    bar.hidden = false;
    bar.innerHTML = '<span>已选 ' + n + ' 题</span>' +
      '<button class="btn btn-ghost" data-act="move">移入目录</button>' +
      '<button class="btn btn-ghost" data-act="export">导出</button>' +
      '<button class="btn btn-danger" data-act="del">删除</button>' +
      '<button class="btn btn-ghost" data-act="clear">取消</button>';
  }

  function batchAction(act) {
    const dirs = Store.getDirs();
    if (act === 'clear') { clearSelection(); renderCatalog(); return; }
    if (act === 'del') {
      App.confirm('删除题目', '确定删除选中的 ' + selected.size + ' 道题吗？', () => {
        Store.saveQuestions(Store.getQuestions().filter(q => !selected.has(q.id)));
        clearSelection(); renderCatalog(); App.toast('已删除');
      });
      return;
    }
    if (act === 'move') {
      const opts = flatDirOptions(dirs);
      App.form('移入目录', '<label class="form-row">目标目录<select id="f-dir">' +
        opts.map(o => '<option value="' + o.id + '">' + App.escapeHtml(o.label) + '</option>').join('') +
        '</select></label>', () => {
        const target = document.getElementById('f-dir').value;
        const qs = Store.getQuestions();
        qs.forEach(q => { if (selected.has(q.id)) q.dirId = target; });
        Store.saveQuestions(qs);
        clearSelection(); renderCatalog(); App.toast('已移入');
      });
      return;
    }
    if (act === 'export') {
      const qs = Store.getQuestions().filter(q => selected.has(q.id));
      const blob = new Blob([JSON.stringify({ questions: qs }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'questions-export.json';
      a.click();
      URL.revokeObjectURL(a.href);
    }
  }

  /* ---------- 弹层表单 ---------- */

  function flatDirOptions(dirs) {
    const out = [];
    const walk = (pid, prefix) => {
      childrenOf(dirs, pid).forEach(d => {
        out.push({ id: d.id, label: prefix + d.name });
        walk(d.id, prefix + '　');
      });
    };
    walk(null, '');
    return out;
  }

  function promptDirName(title, initial, parentId, onDone) {
    App.form(title, '<label class="form-row">名称<input id="f-name" value="' + App.escapeHtml(initial || '') + '"></label>', () => {
      const name = document.getElementById('f-name').value.trim();
      if (!name) { App.toast('名字不能为空'); return false; }
      if (parentId === null) Store.addDir(name, null);
      else Store.addDir(name, parentId);
      onDone();
    });
  }

  /** 新增 / 编辑题目表单。q 为 null 表示新增 */
  function openQuestionForm(q, presetDirId, onDone) {
    const dirs = Store.getDirs();
    const opts = flatDirOptions(dirs);
    const v = (s) => App.escapeHtml(q ? q[s] : '');
    const dirSel = '<label class="form-row">所在目录<select id="f-dir">' +
      opts.map(o => '<option value="' + o.id + '" ' + ((q ? q.dirId : presetDirId) === o.id ? 'selected' : '') + '>' +
        App.escapeHtml(o.label) + '</option>').join('') + '</select></label>';
    const answerSel = '<label class="form-row">正确答案<select id="f-ans">' +
      LETTERS.map(k => '<option ' + (q && q.correctAnswer === k ? 'selected' : '') + '>' + k + '</option>').join('') +
      '</select></label>';
    const html = dirSel +
      '<label class="form-row">题干<textarea id="f-stem" rows="3">' + v('stem') + '</textarea></label>' +
      LETTERS.map(k => '<label class="form-row">选项' + k + '<input id="f-opt' + k + '" value="' + v('option' + k) + '"></label>').join('') +
      answerSel +
      '<label class="form-row">解析（可空）<textarea id="f-exp" rows="2">' + v('explanation') + '</textarea></label>';
    App.form(q ? '编辑题目' : '添加题目', html, () => {
      const stem = document.getElementById('f-stem').value.trim();
      const ans = document.getElementById('f-ans').value;
      const opt = {};
      LETTERS.forEach(k => { opt[k] = document.getElementById('f-opt' + k).value.trim(); });
      if (!stem) { App.toast('题干不能为空'); return false; }
      if (!opt[ans]) { App.toast('正确答案指向的选项不能为空'); return false; }
      const list = Store.getQuestions();
      if (q) {
        q.stem = stem; q.optionA = opt.A; q.optionB = opt.B; q.optionC = opt.C; q.optionD = opt.D;
        q.correctAnswer = ans;
        q.explanation = document.getElementById('f-exp').value.trim();
        q.dirId = document.getElementById('f-dir').value;
        Store.saveQuestions(list);
      } else {
        const maxNum = list.reduce((m, x) => Math.max(m, +x.number || 0), 0);
        list.push({
          id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
          stem, optionA: opt.A, optionB: opt.B, optionC: opt.C, optionD: opt.D,
          correctAnswer: ans,
          explanation: document.getElementById('f-exp').value.trim(),
          number: maxNum + 1,
          dirId: document.getElementById('f-dir').value,
        });
        Store.saveQuestions(list);
      }
      onDone();
      App.toast(q ? '已保存' : '已添加');
    });
  }

  return {
    renderCatalog, sortSiblings, childrenOf, descendantIds, questionsInSubtree,
    prefixNum, clearSelection, selected,
  };
})();
