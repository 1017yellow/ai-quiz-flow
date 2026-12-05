/* 导入层：剥代码块围栏 + 解析 + 校验 + 去重 */
const Importer = (() => {

  /** 剥掉 AI 输出常见的 ```json ... ``` 围栏，返回中间的纯文本 */
  function stripFence(text) {
    const trimmed = text.trim();
    // 匹配 ```json / ```JSON / ``` 等开头的围栏
    const m = trimmed.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/);
    if (m) return m[1].trim();
    return trimmed;
  }

  /** 从文本中提取 JSON（兼容围栏外有多余文字的情况） */
  function extractJson(text) {
    const cleaned = stripFence(text);
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      // 兜底：找第一个 { 或 [ 到最后一个 } 或 ]
      const s = cleaned.search(/[{[]/);
      const e1 = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
      if (s >= 0 && e1 > s) {
        return JSON.parse(cleaned.slice(s, e1 + 1));
      }
      throw new Error('没有找到有效的 JSON 内容');
    }
  }

  /** 规范化一道题：补全字段、校验必填项，不合格返回 null */
  function normalizeQuestion(raw, index) {
    if (!raw || typeof raw !== 'object') return null;
    const stem = String(raw.stem || raw.question || '').trim();
    let answer = String(raw.correctAnswer || raw.answer || '').trim().toUpperCase();
    // 兼容 "正确答案是D" 这类写法
    const am = answer.match(/[ABCD]/);
    if (am) answer = am[0]; else answer = '';
    if (!stem || !answer) return null;

    const opts = {};
    for (const k of ['A', 'B', 'C', 'D']) {
      const v = raw['option' + k];
      opts[k] = (v === undefined || v === null) ? '' : String(v).trim();
    }
    // 答案指向的选项不能是空的
    if (!opts[answer]) return null;

    return {
      id: raw.id != null ? String(raw.id) : 'q' + Date.now().toString(36) + '_' + index,
      stem,
      optionA: opts.A,
      optionB: opts.B,
      optionC: opts.C,
      optionD: opts.D,
      correctAnswer: answer,
      explanation: raw.explanation ? String(raw.explanation).trim() : '',
      number: Number.isFinite(+raw.number) && raw.number !== null ? +raw.number : index + 1,
      category: raw.category ? String(raw.category).trim() : '未分类',
    };
  }

  /**
   * 导入入口：text 为原始文本（可带围栏）。
   * 返回 { added, skipped, duplicated, total } 或抛错。
   */
  function importFromText(text) {
    const data = extractJson(text);
    let rawList = null;
    if (Array.isArray(data)) {
      rawList = data;
    } else if (data && Array.isArray(data.questions)) {
      rawList = data.questions;
    } else {
      throw new Error('JSON 里没有 questions 数组');
    }
    if (!rawList.length) throw new Error('题库文件里没有可导入的题目');

    const existing = Store.getQuestions();
    const seenStems = new Set(existing.map(q => q.stem));
    const result = { added: 0, skipped: 0, duplicated: 0, total: rawList.length };

    // 目录映射：category 同名的归到已有目录，没有就新建
    const dirs = Store.getDirs();
    const dirByName = {};
    dirs.filter(d => !d.parentId).forEach(d => { dirByName[d.name] = d.id; });
    const dirFor = (cat) => {
      if (!dirByName[cat]) {
        const d = Store.addDir(cat, null);
        dirByName[cat] = d.id;
      }
      return dirByName[cat];
    };

    rawList.forEach((raw, i) => {
      const q = normalizeQuestion(raw, i);
      if (!q) { result.skipped++; return; }
      if (seenStems.has(q.stem)) { result.duplicated++; return; }
      seenStems.add(q.stem);
      q.dirId = dirFor(q.category || '未分类');
      existing.push(q);
      result.added++;
    });

    if (!result.added && !existing.length) throw new Error('题库文件里没有可导入的题目');

    // 按 number 从小到大排序
    existing.sort((a, b) => (a.number - b.number) || a.stem.localeCompare(b.stem));
    Store.saveQuestions(existing);
    return result;
  }

  return { importFromText, stripFence };
})();
