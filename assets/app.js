/* 深语录 · 前端查询逻辑
 * 纯静态：加载 data/ 下的 JSON，在浏览器里建索引后本地检索。
 * 没有框架、没有构建步骤，改完刷新即可。
 *
 * 检索以「简体」为键：字表以大陆规范字形的繁体立目，条目自带简体，
 * 输入简体或繁体都先归一到简体，再取该简体下的各个字形。
 */
(function () {
  'use strict';

  var state = {
    points: [],
    bySimp: new Map(),      // 简体 -> Map(字形 -> Map(方言点 -> 行数组))
    byChar: new Map(),      // 字形 -> { simp, perPoint }，供直接按字形兜底
    pyIndex: new Map(),     // 带调拼音 -> [{ pid, row }]
    py2Index: new Map(),    // 不带调拼音 -> [{ pid, row }]
    t2s: {},                // 繁体 -> 简体
    pinyinTables: null,     // 声母 / 韵母（拼音 × 六点）、声调
    scheme: null,           // 声母 / 韵母的整合排布（按音类，来自 scheme.json）
    total: 0,
    ready: false
  };

  // 说明页的静态资料，改这里即可
  var REFS = [
    '丘学强，温育霖，廖楷狄. 南头方言志[M]. 北京: 九州出版社, 2019.',
    '甘于恩，丘学强，林柏松等编纂. 珠江三角洲方言调查报告之一: 珠江三角洲方言字音对照[M]. 广州: 广东人民出版社, 1987.',
    '深圳市地方志编纂委员会编. 深圳市志: 社会风俗卷[M]. 北京: 方志出版社, 2014.',
    '周佳凡. 深圳坪山占米话研究[D]. 厦门: 厦门大学, 2014.'
  ];

  /* 市域示意图。轮廓取自阿里云 DataV·GeoAtlas 的深圳市边界（基于高德数据），
   * 用 Douglas-Peucker 简化到 357 个点后按 x=(lon-113.751)*890+40、
   * y=(22.87-lat)*890+40 线性投影成 SVG 坐标，仅供示意，不作地理依据。
   * 新增方言点时在 points 里补一条即可，坐标用同一公式换算。 */
  var MAP = {
    box: '30 38 800 394',
    outline:
      'M578 133 ' +
      'L578 133 L578 123 L570 122 L567 117 L575 109 L573 103 L576 96 L573 96 ' +
      'L571 94 L556 94 L555 97 L550 98 L545 96 L541 102 L539 99 L533 101 ' +
      'L525 100 L521 95 L515 95 L513 100 L506 108 L501 109 L501 112 L494 119 ' +
      'L488 117 L486 119 L480 111 L470 108 L466 91 L463 90 L458 95 L456 94 ' +
      'L446 111 L437 115 L431 115 L425 120 L421 121 L421 126 L424 127 L423 123 ' +
      'L429 129 L424 131 L424 133 L429 135 L440 133 L439 137 L445 140 L442 142 ' +
      'L443 146 L445 144 L449 147 L447 152 L453 156 L454 160 L447 165 L447 178 ' +
      'L443 177 L437 182 L439 186 L437 194 L439 197 L437 202 L432 202 L433 206 ' +
      'L437 207 L428 216 L428 221 L425 223 L421 230 L415 232 L410 225 L408 225 ' +
      'L408 229 L405 229 L406 226 L405 222 L398 226 L400 219 L404 219 L407 222 ' +
      'L411 216 L410 211 L411 210 L405 204 L397 200 L395 192 L391 190 L392 186 ' +
      'L389 183 L390 179 L384 177 L382 181 L377 177 L372 178 L366 171 L363 173 ' +
      'L357 171 L355 164 L350 160 L352 158 L349 149 L344 150 L344 149 L337 146 ' +
      'L328 155 L325 148 L318 147 L319 142 L314 143 L312 141 L305 141 L308 135 ' +
      'L305 133 L305 127 L297 134 L293 132 L289 134 L286 132 L285 135 L278 138 ' +
      'L264 135 L257 128 L260 123 L256 118 L253 102 L245 103 L247 102 L248 99 ' +
      'L242 103 L242 102 L239 101 L239 104 L237 100 L239 97 L242 97 L240 93 ' +
      'L231 91 L230 88 L227 90 L222 89 L221 84 L214 78 L208 76 L206 73 ' +
      'L186 76 L176 73 L175 67 L178 68 L187 68 L190 72 L193 71 L188 67 ' +
      'L193 65 L204 66 L196 64 L190 64 L187 67 L177 67 L177 64 L175 65 ' +
      'L177 62 L175 63 L173 61 L171 64 L172 62 L166 60 L168 58 L165 55 ' +
      'L168 57 L172 51 L168 54 L163 52 L165 47 L160 50 L163 53 L159 56 ' +
      'L156 57 L155 54 L154 56 L155 53 L153 53 L150 63 L147 62 L148 69 ' +
      'L141 69 L139 73 L134 73 L134 71 L129 69 L121 72 L115 83 L118 85 ' +
      'L119 93 L117 101 L111 105 L108 104 L109 106 L106 109 L97 110 L95 112 ' +
      'L97 115 L93 118 L84 117 L85 123 L77 129 L78 136 L77 141 L74 145 ' +
      'L50 158 L40 178 L41 186 L46 210 L53 222 L60 242 L68 257 L87 286 ' +
      'L112 307 L118 314 L114 334 L118 336 L131 331 L134 334 L141 355 L136 373 ' +
      'L140 391 L146 405 L156 417 L162 420 L169 420 L214 389 L220 380 L222 381 ' +
      'L220 380 L225 365 L231 361 L283 361 L289 365 L312 370 L317 367 L319 360 ' +
      'L323 357 L330 356 L334 358 L340 355 L342 351 L336 346 L345 339 L348 339 ' +
      'L352 341 L361 341 L363 339 L364 344 L366 345 L382 335 L389 333 L398 334 ' +
      'L401 330 L399 328 L401 323 L405 322 L409 317 L411 319 L415 317 L424 319 ' +
      'L424 322 L427 324 L445 321 L460 322 L467 328 L469 334 L492 317 L522 313 ' +
      'L533 308 L539 299 L548 292 L576 289 L608 278 L627 281 L642 290 L651 314 ' +
      'L669 329 L678 340 L682 353 L678 377 L684 401 L689 411 L698 419 L713 424 ' +
      'L729 422 L742 414 L750 400 L783 393 L806 385 L810 382 L819 371 L821 361 ' +
      'L820 352 L810 331 L804 327 L786 325 L773 320 L765 312 L759 301 L759 295 ' +
      'L765 286 L771 278 L784 269 L798 246 L800 238 L798 231 L790 227 L778 226 ' +
      'L754 230 L719 231 L718 228 L720 226 L716 222 L710 219 L700 218 L691 220 ' +
      'L687 225 L679 221 L665 218 L662 222 L646 226 L643 212 L654 207 L658 201 ' +
      'L657 198 L655 193 L641 191 L639 188 L640 183 L636 179 L633 181 L625 181 ' +
      'L626 179 L621 171 L624 168 L624 164 L630 159 L632 152 L630 145 L636 143 ' +
      'L636 141 L633 140 L638 138 L637 136 L635 137 L630 126 L622 119 L614 122 ' +
      'L613 138 L607 140 L589 133 L581 135 L578 133 Z',
    water: [
      { text: '珠江口', x: 38, y: 264, rotate: -72 }
    ],
    points: {
      shajing:    [75, 174, 'right'],
      xixiang:    [146, 307, 'right'],
      nantou:     [190, 343, 'down'],
      shatoujiao: [475, 325, 'right'],
      henggang:   [431, 254, 'right'],
      pingshan:   [573, 200, 'right']
    }
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function groupClass(group) {
    if (group === '粤语') return 'yue';
    if (group === '客家话') return 'ke';
    return 'zhan';
  }

  /* ---------------- 数据加载与索引 ---------------- */

  function buildIndex(data) {
    state.points = data.points || [];
    state.total = (data.meta && data.meta.total) || 0;

    state.points.forEach(function (p) {
      var rows = (data.rows && data.rows[p.id]) || [];
      rows.forEach(function (row) {
        var fanti = row[0];
        var simp = state.t2s[fanti] || row[1] || fanti;

        // 简体 -> 字形 -> 方言点 -> 行
        var byChar = state.bySimp.get(simp);
        if (!byChar) { byChar = new Map(); state.bySimp.set(simp, byChar); }
        var perPoint = byChar.get(fanti);
        if (!perPoint) { perPoint = new Map(); byChar.set(fanti, perPoint); }
        var arr = perPoint.get(p.id);
        if (!arr) { arr = []; perPoint.set(p.id, arr); }
        arr.push(row);

        if (!state.byChar.has(fanti)) {
          state.byChar.set(fanti, { simp: simp, perPoint: perPoint });
        }

        var hit = { pid: p.id, row: row };
        addTo(state.pyIndex, (row[3] || '').toLowerCase(), hit);
        addTo(state.py2Index, (row[2] || '').toLowerCase(), hit);
      });
    });
  }

  function addTo(map, key, value) {
    if (!key) return;
    var list = map.get(key);
    if (!list) { list = []; map.set(key, list); }
    list.push(value);
  }

  var loadingPromise = null;

  function loadData() {
    if (loadingPromise) return loadingPromise;
    loadingPromise = Promise.all([
      fetch('data/dialects.json?v=20261208n').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }),
      fetch('data/variants.json?v=20261208n').then(function (r) {
        return r.ok ? r.json() : null;
      }).catch(function () { return null; })
    ]).then(function (res) {
      state.t2s = (res[1] && res[1].t2s) || {};
      buildIndex(res[0]);
      state.ready = true;
      renderStatic();
    });
    return loadingPromise;
  }

  /* ---------------- 查询 ---------------- */

  var HAN = /[\u3400-\u9fff\uf900-\ufaff]/;

  function detectMode(raw) {
    var q = raw.trim();
    if (!q) return 'empty';
    if (HAN.test(q)) return 'han';
    if (/[a-z]/i.test(q)) return 'roman';
    return 'unknown';
  }

  /* 输入的一串汉字 -> 若干张卡片，每张对应一个字形
     同一个字在输入里出现多次（開開闢）只算一次，否则会重复出卡片 */
  function hanziEntries(input) {
    var entries = [];
    var seen = new Set();
    function add(entry) {
      if (seen.has(entry.char)) return;
      seen.add(entry.char);
      entries.push(entry);
    }
    for (var i = 0; i < input.length; i++) {
      var ch = input[i];
      if (!HAN.test(ch)) continue;
      var simp = state.t2s[ch] || ch;
      var byChar = state.bySimp.get(simp) || null;

      if (!byChar) {
        // 归一后没命中，再看这个字形本身是否在表里（覆盖 衆、裡 这类被规范化掉的写法）
        var rec = state.byChar.get(ch);
        if (rec) {
          add({ char: ch, simp: rec.simp, input: ch, map: rec.perPoint });
        } else {
          add({ char: ch, simp: simp, input: ch, map: null });
        }
        continue;
      }
      var chars = Array.from(byChar.keys());
      // 输入的本身就是其中一个字形时，把它排在前面
      if (chars.indexOf(ch) > 0) {
        chars.splice(chars.indexOf(ch), 1);
        chars.unshift(ch);
      }
      chars.forEach(function (fanti) {
        add({ char: fanti, simp: simp, input: ch, map: byChar.get(fanti) });
      });
    }
    return entries;
  }

  function pinyinHits(q) {
    var key = q.trim().toLowerCase().replace(/\s+/g, '');
    var exact = (state.pyIndex.get(key) || []).concat(state.py2Index.get(key) || []);
    var hits = dedupe(exact);
    var fuzzy = false;
    if (!hits.length) {
      // 没命中就退一步做前缀匹配，照顾不带调、记不清调类的输入
      state.py2Index.forEach(function (list, k) {
        if (k.indexOf(key) === 0) hits = hits.concat(list);
      });
      state.pyIndex.forEach(function (list, k) {
        if (k.indexOf(key) === 0) hits = hits.concat(list);
      });
      hits = dedupe(hits);
      fuzzy = true;
    }
    return { hits: hits, fuzzy: fuzzy, key: key };
  }

  function dedupe(list) {
    var seen = new Set();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      var id = h.pid + '|' + h.row.join('|');
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(h);
    }
    return out;
  }

  /* ---------------- 渲染：汉字结果 ---------------- */

  function renderHan(input, entries) {
    var totalRows = entries.reduce(function (n, e) { return n + countRows(e.map); }, 0);
    var found = entries.filter(function (e) { return e.map; }).length;
    var forms = entries.map(function (e) { return e.char; }).join('、');

    var meta = '按汉字查询 <strong>' + esc(input) + '</strong>：' +
      (entries.length > 1
        ? '<strong>' + entries.length + '</strong> 个字形（' + esc(forms) + '），共 <strong>' + totalRows + '</strong> 条读音'
        : '共 <strong>' + totalRows + '</strong> 条读音');

    // 输入的写法被规范过（豬→猪、罵→骂）时提示一句，省得以为查错了。
    // 注意别拿 char !== input 判断：查「表」会同时列「錶」，那是异体同查，不算归一
    if (entries.some(function (e) {
      var norm = state.t2s[e.input];
      return norm && norm !== e.input;
    })) {
      meta += ' <span class="norm-hint">已按规范字形归一</span>';
    }

    var html = '<p class="result-meta">' + meta + '</p>';
    entries.forEach(function (e) { html += charCard(e); });
    return html;
  }

  function countRows(map) {
    if (!map) return 0;
    var n = 0;
    map.forEach(function (rows) { n += rows.length; });
    return n;
  }

  /* ---------------- 结果卡片里的读音地图 ---------------- */

  /* 把一个字在六个方言点的读音标到地图上；点标记会跳到下方对应的一行 */
  function pronMap(entry) {
    var map = entry.map;
    var svg = '<svg class="map-svg pron-map" viewBox="' + MAP.box + '" role="img" ' +
      'aria-label="' + esc(entry.char) + ' 在各点的读音">';
    svg += '<path class="map-land" d="' + MAP.outline + '"/>';
    svg += '<text class="map-water" x="38" y="264" transform="rotate(-72 38 264)">珠江口</text>';

    state.points.forEach(function (p) {
      var pos = MAP.points[p.id];
      if (!pos) return;
      var x = pos[0], y = pos[1], side = pos[2];
      var rows = map ? (map.get(p.id) || []) : [];
      var cls = groupClass(p.group) + (rows.length ? '' : ' void');
      var reads = rows.map(function (r) { return r[3]; });
      var label = reads.length
        ? (reads.length > 2 ? reads.slice(0, 2).join(' / ') + ' ⋯' : reads.join(' / '))
        : '—';

      svg += '<g class="map-pin ' + cls + '" data-pid="' + p.id + '" tabindex="0" role="button">';
      svg += '<circle class="map-halo" cx="' + x + '" cy="' + y + '" r="17"/>';
      svg += '<circle class="map-dot" cx="' + x + '" cy="' + y + '" r="6"/>';

      var lx = x + 15, ly = y + 1, anchor = 'start';
      if (side === 'left') { lx = x - 13; anchor = 'end'; }
      if (side === 'down') { lx = x - 12; ly = y + 19; }
      if (side === 'up') { ly = y - 16; }

      svg += '<text class="read-label" x="' + lx + '" y="' + ly + '" text-anchor="' + anchor + '">' +
        '<tspan class="read-py" x="' + lx + '" dy="0">' + esc(label) + '</tspan>' +
        '<tspan class="read-name" x="' + lx + '" dy="15">' + esc(p.name) + '</tspan>' +
      '</text>';
      svg += '</g>';
    });

    svg += '</svg>';
    return '<div class="char-map">' + svg + '</div>';
  }

  function charCard(entry) {
    var map = entry.map;

    var subParts = [];
    if (map && entry.simp && entry.simp !== entry.char) subParts.push('简体 ' + entry.simp);
    if (!map) subParts.push('未收录');
    else subParts.push(countRows(map) + ' 条读音');

    var body = '';
    state.points.forEach(function (p) {
      var rows = map ? (map.get(p.id) || []) : [];
      var cls = groupClass(p.group);
      if (!rows.length) {
        body += '<div class="pron-row empty" data-pid="' + p.id + '">' +
          '<div class="point ' + cls + '"><span class="dot"></span><span class="name">' + esc(p.name) + '</span></div>' +
          '<div class="pinyin">未收录</div><div class="ipa">—</div>' +
          '<div class="note"></div></div>';
        return;
      }
      rows.forEach(function (row, i) {
        body += '<div class="pron-row" data-pid="' + p.id + '">' +
          '<div class="point ' + cls + '">' +
            (i === 0 ? '<span class="dot"></span><span class="name">' + esc(p.name) + '</span>' : '') +
          '</div>' +
          '<div class="pinyin">' + esc(row[3]) + '</div>' +
          '<div class="ipa">' + (row[4] ? esc(row[4]) : '—') + '</div>' +
          '<div class="note">' + (row[5] ? esc(row[5]) : '') + '</div>' +
        '</div>';
      });
    });

    return '<article class="char-card">' +
      '<div class="char-head">' +
        '<div class="char-main">' + esc(entry.char) + '</div>' +
        '<div class="char-sub">' + esc(subParts.join(' · ')) + '</div>' +
      '</div>' +
      (map ? pronMap(entry) : '') +
      '<div class="char-body">' + body + '</div>' +
    '</article>';
  }

  /* ---------------- 渲染：拼音结果 ---------------- */

  function renderHits(input, hits, fuzzy, total) {
    if (!hits.length) return '';

    var byPoint = new Map();
    hits.forEach(function (h) {
      if (!byPoint.has(h.pid)) byPoint.set(h.pid, []);
      byPoint.get(h.pid).push(h.row);
    });

    var counts = state.points.filter(function (p) { return byPoint.has(p.id); })
      .map(function (p) { return p.name + ' ' + byPoint.get(p.id).length; }).join(' · ');
    var totalText = (total && total > hits.length)
      ? '共 <strong>' + total + '</strong> 条，仅显示前 ' + hits.length + ' 条'
      : '共 <strong>' + hits.length + '</strong> 条';

    var html = '<p class="result-meta">按拼音反查 <strong>' + esc(input) + '</strong>' +
      (fuzzy ? '（未精确命中，以下是读音以它开头的结果）' : '') +
      '：' + totalText + '，' + esc(counts) + '</p>';

    state.points.forEach(function (p) {
      var rows = byPoint.get(p.id);
      if (!rows || !rows.length) return;
      html += pyGroup(p, rows);
    });
    return html;
  }

  function pyGroup(point, rows) {
    var LIMIT = 12;
    var cls = groupClass(point.group);
    var html = '<section class="py-group">' +
      '<div class="py-group-head">' +
        '<span class="point ' + cls + '"><span class="dot"></span><span class="name">' + esc(point.full) + '</span></span>' +
        '<span class="count">' + rows.length + ' 条</span>' +
      '</div>' +
      '<table class="py-table"><thead><tr>' +
        '<th>繁</th><th>简</th><th>拼音</th><th>IPA</th><th>备注</th>' +
      '</tr></thead><tbody>';

    rows.forEach(function (row, i) {
      var hidden = i >= LIMIT ? ' data-hidden="1" hidden' : '';
      html += '<tr' + hidden + '>' +
        '<td class="t-char">' + esc(row[0]) + '</td>' +
        '<td class="t-char">' + esc(row[1]) + '</td>' +
        '<td class="t-py">' + esc(row[3]) + '</td>' +
        '<td class="t-ipa">' + esc(row[4]) + '</td>' +
        '<td class="t-note">' + esc(row[5] || '') + '</td>' +
      '</tr>';
    });

    html += '</tbody></table>';
    if (rows.length > LIMIT) {
      html += '<button type="button" class="more" data-more>展开其余 ' + (rows.length - LIMIT) + ' 条</button>';
    }
    return html + '</section>';
  }

  /* ---------------- 查询入口 ---------------- */

  var statusEl, resultsEl, welcomeEl;

  function setStatus(msg, isError) {
    if (!msg) { statusEl.hidden = true; statusEl.innerHTML = ''; return; }
    statusEl.hidden = false;
    statusEl.className = 'status' + (isError ? ' error' : '');
    statusEl.innerHTML = msg;
  }

  function showEmpty(title, desc) {
    setStatus('');
    resultsEl.hidden = false;
    welcomeEl.hidden = true;
    resultsEl.innerHTML = '<div class="empty-state">' +
      '<p class="empty-title">' + esc(title) + '</p>' +
      '<p>' + (desc || '') + '</p></div>';
  }

  function search(raw, opts) {
    opts = opts || {};
    var q = (raw || '').trim();
    if (!state.ready) { loadData().then(function () { search(q, opts); }); return; }

    if (opts.syncUrl !== false) syncUrl(q);

    if (!q) {
      document.body.classList.remove('searching');
      resultsEl.hidden = true;
      resultsEl.innerHTML = '';
      welcomeEl.hidden = false;
      setStatus('');
      return;
    }

    document.body.classList.add('searching');
    welcomeEl.hidden = true;
    resultsEl.hidden = false;

    var mode = detectMode(q);
    var html = '';

    if (mode === 'han') {
      var entries = hanziEntries(q);
      if (!entries.length) {
        showEmpty('没有识别到汉字', '请检查输入，或换一个汉字试试。');
        return;
      }
      html = renderHan(q, entries);
      var none = entries.every(function (e) { return !e.map; });
      setStatus(none ? '「' + esc(q) + '」在六个方言点的字表中都没有收录，可以换一个字试试。' : '');
    } else if (mode === 'roman') {
      var res = pinyinHits(q);
      if (!res.hits.length) {
        showEmpty('没有找到读音为「' + q + '」的字',
          '拼音查询区分调类，例如 <code>baa1</code> 与 <code>baa3</code>；去掉数字可以查同声韵母的字。');
        return;
      }
      // 前缀匹配可能命中上千条，只渲染前 300 条，避免一次性塞满 DOM
      var totalHits = res.hits.length;
      var shown = totalHits > 300 ? res.hits.slice(0, 300) : res.hits;
      html = renderHits(q, shown, res.fuzzy, totalHits);
      setStatus('');
    } else {
      showEmpty('暂时只支持汉字和拼音查询', '输入一个汉字，或 <code>baa1</code> 这样的拼音。');
      return;
    }

    resultsEl.innerHTML = html;
    if (!opts.noScroll) {
      var top = resultsEl.getBoundingClientRect().top + window.pageYOffset - 78;
      window.scrollTo({ top: top, behavior: 'smooth' });
    }
  }

  function syncUrl(q) {
    try {
      var url = new URL(window.location.href);
      if (q) url.searchParams.set('q', q); else url.searchParams.delete('q');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 地图 ---------------- */

  function renderMap() {
    var host = $('#dialect-map');
    if (!host) return;

    var svg = '<svg class="map-svg" viewBox="' + MAP.box + '" ' +
      'role="img" aria-label="六个方言点在深圳市域内的示意分布">';

    // 陆地
    svg += '<path class="map-land" d="' + MAP.outline + '"/>';

    // 水域名
    MAP.water.forEach(function (w) {
      var rot = w.rotate ? ' transform="rotate(' + w.rotate + ' ' + w.x + ' ' + w.y + ')"' : '';
      svg += '<text class="map-water" x="' + w.x + '" y="' + w.y + '"' + rot + '>' + esc(w.text) + '</text>';
    });

    // 方言点
    state.points.forEach(function (p) {
      var pos = MAP.points[p.id];
      if (!pos) return;
      var x = pos[0], y = pos[1], side = pos[2];
      var cls = groupClass(p.group);

      svg += '<g class="map-pin ' + cls + '" data-pid="' + p.id + '" tabindex="0" role="button">';
      svg += '<circle class="map-halo" cx="' + x + '" cy="' + y + '" r="15"/>';
      svg += '<circle class="map-dot" cx="' + x + '" cy="' + y + '" r="6.5"/>';

      var lx = x, ly = y, anchor = 'middle', dy = -20;
      if (side === 'right') { lx = x + 14; ly = y + 5; anchor = 'start'; dy = 0; }
      if (side === 'left') { lx = x - 14; ly = y + 5; anchor = 'end'; dy = 0; }
      if (side === 'down') { lx = x + 10; ly = y + 26; anchor = 'start'; dy = 0; }
      if (side === 'up') { ly = y - 18; dy = 0; }

      svg += '<text class="map-label" x="' + lx + '" y="' + ly + '" text-anchor="' + anchor + '">' +
        esc(p.name) + '</text>';
      svg += '</g>';
    });

    svg += '</svg>';
    svg += '<p class="map-note">示意图，仅表示各方言点的相对位置，不作地理依据</p>';
    host.innerHTML = svg;
  }

  function renderPointsList() {
    var host = $('#points-list');
    if (!host) return;
    host.innerHTML = state.points.map(function (p) {
      return '<button type="button" class="point-row" data-pid="' + p.id + '">' +
        '<span class="point ' + groupClass(p.group) + '"><span class="dot"></span>' +
          '<span class="name">' + esc(p.name) + '</span></span>' +
        '<span class="pr-group">' + esc(p.group) + '</span>' +
        '<span class="pr-count">' + countPoint(p.id) + ' 条</span>' +
        '<span class="pr-src">来源 ' + esc(p.source) + '</span>' +
      '</button>';
    }).join('');
  }

  /* ---------------- 静态内容渲染 ---------------- */

  function renderStatic() {
    renderMap();
    renderPointsList();

    var aboutPoints = $('#about-points');
    if (aboutPoints) {
      var head = '<thead><tr><th>方言点</th><th>汉语方言</th><th>地图标注</th><th>数据来源</th><th>收录</th></tr></thead>';
      var rows = state.points.map(function (p) {
        return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.group) + '</td>' +
          '<td><span class="point ' + groupClass(p.group) + '"><span class="dot"></span>' +
            esc(colorName(p)) + '</span></td>' +
          '<td>' + esc(p.source) + '</td><td>' + countPoint(p.id) + '</td></tr>';
      }).join('');
      aboutPoints.innerHTML = head + '<tbody>' + rows + '</tbody>';
    }

    var totalEl = $('#about-total');
    if (totalEl) totalEl.textContent = state.total.toLocaleString('zh-CN');

    var refsHtml = REFS.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
    ['#refs', '#refs-query'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.innerHTML = refsHtml;
    });

    renderTables();
  }

  function countPoint(pid) {
    var n = 0;
    state.bySimp.forEach(function (byChar) {
      byChar.forEach(function (perPoint) {
        var rows = perPoint.get(pid);
        if (rows) n += rows.length;
      });
    });
    return n;
  }

  function colorName(p) {
    if (p.group === '粤语') return '红色';
    if (p.group === '客家话') return '蓝色';
    return '紫色';
  }

  function shortPointName(name) {
    for (var i = 0; i < state.points.length; i++) {
      if (state.points[i].full === name) return state.points[i].name;
    }
    return name;
  }

  /* 方案表的一行：首格是分组名，其后每两格为一组「拼音 + 音标」；
     两格都空时并成一格，免得表格出现碎空格 */
  function schemeRow(cells) {
    var out = '<th class="rowlab" scope="row">' + esc(cells[0]) + '</th>';
    for (var i = 1; i < cells.length; i += 2) {
      var py = cells[i] || '';
      var ipa = cells[i + 1] || '';
      if (!py && !ipa) {
        out += '<td class="void" colspan="2"></td>';
      } else {
        out += '<td class="py">' + esc(py) + '</td>' +
          '<td class="ipa">' + esc(ipa) + '</td>';
      }
    }
    return '<tr>' + out + '</tr>';
  }

  function tableHtml(head, rows, wide) {
    return '<table class="scheme-table matrix' + (wide ? ' wide' : '') + '">' +
      (head ? '<thead><tr>' + head + '</tr></thead>' : '') +
      '<tbody>' + rows + '</tbody></table>';
  }

  /* 没有 scheme.json 时退回旧的「拼音 × 六点」表，页面不至于空着 */
  function legacyTable(table) {
    if (!table || !table.length) return '';
    var head = table[0].map(function (c) {
      return '<th>' + esc(shortPointName(c)) + '</th>';
    }).join('');
    var rows = table.slice(1).map(function (r) {
      return '<tr>' + r.map(function (c) {
        return '<td>' + esc(c) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<table class="scheme-table">' +
      '<thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderTables() {
    var s = state.scheme;

    var iniHost = document.getElementById('table-initials');
    if (iniHost) {
      if (s && s.initials) {
        var cols = s.initials.cols.map(function (c) {
          return '<th colspan="2">' + esc(c) + '</th>';
        }).join('');
        iniHost.innerHTML = tableHtml('<th class="rowlab">声母</th>' + cols,
          s.initials.rows.map(schemeRow).join(''), true);
      } else if (state.pinyinTables) {
        iniHost.innerHTML = legacyTable(state.pinyinTables.initials);
      }
    }

    var finHost = document.getElementById('table-finals');
    if (finHost) {
      if (s && s.finals) {
        finHost.innerHTML = tableHtml('', s.finals.rows.map(schemeRow).join(''));
      } else if (state.pinyinTables) {
        finHost.innerHTML = legacyTable(state.pinyinTables.finals);
      }
    }

    var toneHost = document.getElementById('table-tones');
    if (toneHost && state.pinyinTables && state.pinyinTables.tones) {
      toneHost.innerHTML = legacyTable(state.pinyinTables.tones);
    }
  }

  /* ---------------- 路由 ---------------- */

  var ROUTES = { '': 'query', '#/': 'query', '#/scheme': 'scheme', '#/about': 'about', '#/about-refs': 'about', '#/contribute': 'contribute' };

  var pendingRefs = false;

  function scrollToRefs() {
    var refs = document.getElementById('refs');
    if (!refs || !refs.children.length) return;
    var box = refs.closest('.panel') || refs;
    box.scrollIntoView({ block: 'start' });
    box.classList.add('flash');
    setTimeout(function () { box.classList.remove('flash'); }, 1400);
    pendingRefs = false;
  }

  function route() {
    var key = window.location.hash || '';
    var view = ROUTES[key] || 'query';
    ['query', 'scheme', 'about', 'contribute'].forEach(function (name) {
      var el = document.getElementById('view-' + name);
      if (el) el.hidden = name !== view;
    });
    $$('.site-nav a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === view);
    });
    if (view === 'query') {
      var q = new URLSearchParams(window.location.search).get('q');
      if (q) {
        $('#q').value = q;
        if (state.ready) search(q, { noScroll: true, syncUrl: false });
      }
    } else if (key === '#/about-refs') {
      // 首页的「来源 [n]」跳过来时直接落到参考文献；数据没加载完就先记下
      if (state.ready) scrollToRefs();
      else pendingRefs = true;
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }

  /* ---------------- 事件绑定 ---------------- */

  // 点左上角标识 = 回首页：清掉查询词和 ?q=，让页面回到空白欢迎态
  function goHome() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete('q');
      url.hash = '#/';
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch (e) { /* 忽略 */ }
    if ($('#q')) $('#q').value = '';
    resultsEl.hidden = true;
    resultsEl.innerHTML = '';
    welcomeEl.hidden = false;
    document.body.classList.remove('searching');
    setStatus('');
    route();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if ($('#q')) $('#q').blur();
  }

  function init() {
    statusEl = $('#status');
    resultsEl = $('#results');
    welcomeEl = $('#welcome');

    var brand = $('.brand');
    if (brand) {
      brand.addEventListener('click', function (e) {
        e.preventDefault();
        goHome();
      });
    }

    $('#search-form').addEventListener('submit', function (e) {
      e.preventDefault();
      search($('#q').value);
    });

    $('#examples').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-q]');
      if (!btn) return;
      $('#q').value = btn.getAttribute('data-q');
      search(btn.getAttribute('data-q'));
    });

    resultsEl.addEventListener('click', function (e) {
      // 卡片里的地图标记 -> 高亮该点对应的读音行
      var pin = e.target.closest('.char-map [data-pid]');
      if (pin) {
        var card = pin.closest('.char-card');
        var row = card && $('.pron-row[data-pid="' + pin.getAttribute('data-pid') + '"]', card);
        if (row) {
          row.classList.add('flash');
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
          setTimeout(function () { row.classList.remove('flash'); }, 1200);
        }
        return;
      }
      var btn = e.target.closest('[data-more]');
      if (!btn) return;
      $$('tr[data-hidden]', btn.closest('.py-group')).forEach(function (tr) {
        tr.hidden = false;
      });
      btn.remove();
    });

    // 地图标记 -> 高亮列表里对应的一行
    var mapHost = $('#dialect-map');
    if (mapHost) {
      mapHost.addEventListener('click', function (e) {
        var pin = e.target.closest('[data-pid]');
        if (!pin) return;
        var pid = pin.getAttribute('data-pid');
        var row = $('.point-row[data-pid="' + pid + '"]');
        if (!row) return;
        row.classList.add('flash');
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(function () { row.classList.remove('flash'); }, 1200);
      });
    }

    window.addEventListener('hashchange', route);

    setStatus('正在加载字表…');
    route();

    loadData().then(function () {
      setStatus('');
      welcomeEl.hidden = false;
      var q = new URLSearchParams(window.location.search).get('q');
      if (q) { $('#q').value = q; search(q, { noScroll: true, syncUrl: false }); }
      else if (window.location.hash === '' || window.location.hash === '#/') {
        resultsEl.hidden = true;
      }
      if (pendingRefs) scrollToRefs();
      window.__shenyuluReady = true;
    }).catch(function (err) {
      setStatus('字表加载失败：' + esc(err.message) + '<br>' +
        '如果直接双击打开了 index.html，浏览器会因跨域限制拒绝读取本地 JSON。' +
        '请在项目目录运行 <code>python -m http.server 8000</code>，再访问 <code>http://localhost:8000</code>。', true);
    });
  }

  // 拼音表与方案排布单独加载，失败不影响主功能
  Promise.all([
    fetch('data/pinyin.json?v=20261208n').then(function (r) { return r.ok ? r.json() : null; }),
    fetch('data/scheme.json?v=20261208n').then(function (r) { return r.ok ? r.json() : null; })
  ]).then(function (res) {
    if (res[0]) {
      state.pinyinTables = { initials: res[0].initials, finals: res[0].finals, tones: res[0].tones };
    }
    if (res[1]) state.scheme = res[1];
    if (state.ready) renderTables();
  }).catch(function () { /* 忽略 */ });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
