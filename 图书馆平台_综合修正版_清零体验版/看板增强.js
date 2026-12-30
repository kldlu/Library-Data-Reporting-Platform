/* 数据可视化看板增强：采集进度 + 年度总览 + 业务分类统计 + 部门数据 + 报表导出
   依据业务需求文档第 3 部分“数据可视化看板”及 1119 示例的进度显示效果。 */

const CATEGORY_RULES = [
  ['经费', /经费|预算|支出|金额|费用|采购费/],
  ['馆舍与读者服务', /入馆|座位|研讨|读者服务|咨询|场馆|馆舍|开放时间|阅览/],
  ['文献资源利用', /借阅|利用|电子资源|下载|访问|检索|浏览/],
  ['文献资源建设', /馆藏|采购|文献|图书|资源建设|数据库建设|入藏/],
  ['教育培训与文化活动', /培训|活动|推广|讲座|展览|教育|阅读/]
];
const CATEGORIES = CATEGORY_RULES.map(x => x[0]).concat(['其他']);
function categoryOf(name) {
  for (const [cat, re] of CATEGORY_RULES) if (re.test(name)) return cat;
  return '其他';
}
let boardYear = null, boardDept = '', boardCat = '', boardShow = null;
const BOARD_SHOW_KEY = 'library_board_show_v1';
try { boardShow = JSON.parse(localStorage.getItem(BOARD_SHOW_KEY)) } catch (e) { }
if (!Array.isArray(boardShow)) boardShow = null;

function boardYears() {
  return [...new Set(db.forms.map(f => String(f.year)))].sort((a, b) => b.localeCompare(a));
}
function boardRecords() {
  return db.records.filter(r => {
    if (!eligible(r)) return false;
    const f = db.forms.find(x => x.id === r.form);
    if (!f) return false;
    if (boardYear && String(f.year) !== String(boardYear)) return false;
    if (boardDept && r.departmentId !== deptKey(boardDept)) return false;
    const metric = f.metrics.find(m => m.id === r.metric);
    return !!metric && (!boardCat || categoryOf(topBoardMetric(f, metric).name) === boardCat);
  });
}
function topBoardMetric(f, metric) {
  const seen = new Set();
  while (metric.parent && !seen.has(metric.id)) {
    seen.add(metric.id);
    const parent = f.metrics.find(m => m.id === metric.parent);
    if (!parent) break;
    metric = parent;
  }
  return metric;
}
function boardOverview(records) {
  const byForm = new Map();
  const included = new Set(records);
  for (const record of records) {
    const f = db.forms.find(form => form.id === record.form);
    const metric = topBoardMetric(f, f.metrics.find(m => m.id === record.metric));
    if (!byForm.has(f.id)) byForm.set(f.id, new Set());
    byForm.get(f.id).add(metric.id);
  }
  return db.forms.flatMap(f => f.metrics.filter(m => byForm.get(f.id)?.has(m.id)).map(m => ({
    id: m.id, form: f.name, year: f.year, name: m.name, unit: unitOf(m), cat: categoryOf(m.name),
    val: metricValue(f, m, r => included.has(r))
  })));
}
function metricValue(f, m, filter) {
  if (m.type === 'sum') {
    const leaves = new Set();
    (function collect(id) {
      f.metrics.filter(x => x.parent === id).forEach(x => x.type === 'sum' ? collect(x.id) : leaves.add(x.id));
    })(m.id);
    const related = db.records.filter(x => x.form === f.id && leaves.has(x.metric) && filter(x));
    return related.some(x => x.value !== '' && x.value != null) ? sumMetric(f, m.id, filter) : '';
  }
  const records = db.records.filter(x => x.form === f.id && x.metric === m.id && filter(x) && x.value !== '' && x.value != null);
  if (records.length <= 1) return records[0]?.value ?? '';
  return records.reduce((sum, record) => sum + (Number(record.value) || 0), 0);
}
function unitOf(m) { return (String(m.note || '').match(/单位[：:]\s*([^；;，,]+)/) || [])[1] || ''; }
function fmt(v) { return v === '' || v == null ? '—' : Number(v).toLocaleString('zh-CN'); }

function board() {
  const years = boardYears();
  if (boardYear === null || (boardYear !== '' && !years.includes(boardYear))) boardYear = years[0] || '';
  if (!admin()) boardDept = '';
  const all = db.records.filter(eligible);
  const rs = boardRecords();
  const count = arr => arr.length;
  const filled = rs.filter(r => r.value !== '' && r.value != null);
  const pending = rs.filter(r => r.status === '待初审' || r.status === '初审通过');
  const returned = rs.filter(r => r.status.includes('退回'));
  const passed = rs.filter(r => r.status === '复审通过');
  const total = count(rs);
  const pct = n => total ? Math.round(n / total * 100) : 0;
  const stages = [
    ['待填报', rs.filter(r => r.status === '待填报').length, '#8fa6b8'],
    ['填报完成', filled.length, '#5b9bd5'],
    ['待初审', rs.filter(r => r.status === '待初审').length, '#ed9d3b'],
    ['初审通过', rs.filter(r => r.status === '初审通过').length, '#3aa76d'],
    ['复审通过', passed.length, '#1c639e']
  ];
  const overview = boardOverview(rs);
  const visible = overview.filter(o => boardShow === null || boardShow.includes(o.id));

  // 业务分类统计：按类别聚合顶级指标
  const catGroups = CATEGORIES.map(cat => {
    const items = visible.filter(o => o.cat === cat && o.val !== '');
    const max = items.reduce((s, o) => Math.max(s, Number(o.val) || 0), 0);
    return { cat, items, max };
  }).filter(g => g.items.length);

  // 部门数据查看：筛选后的记录表格
  const detail = rs.slice(0, 120);

  const deptOptions = [...new Set(all.map(r => r.dept))].filter(d => !boardDept || admin() || d === boardDept);
  $('#content').innerHTML = `<div class="panel">
    <div class="page-heading"><div><h1>数据可视化看板</h1><p>${admin() ? '全馆数据' : '本部门 / 被分配数据'} · 可按年度、部门、指标类别筛选，数据以当前浏览器保存为准。</p></div></div>
    <div class="toolbar filter-toolbar board-filters">
      <label>年度 <select onchange="boardYear=this.value;render()"><option value="">全部年度</option>${opts(years.map(y => ({ value: y, label: y + ' 年' })), boardYear)}</select></label>
      ${admin() ? `<label>部门 <select onchange="boardDept=this.value;render()"><option value="">全馆</option>${opts(deptOptions.map(d => ({ value: d, label: d })), boardDept)}</select></label>` : ''}
      <label>指标类别 <select onchange="boardCat=this.value;render()">${opts([{ value: '', label: '全部类别' }].concat(CATEGORIES.map(c => ({ value: c, label: c }))), boardCat)}</select></label>
      <button onclick="exportBoardReport()">导出分析报告框架</button>
    </div>
    <div class="kpi-grid">
      <div class="kpi"><span>指标记录</span><strong>${total}</strong><small>当前筛选范围内</small></div>
      <div class="kpi ok"><span>已完成填报</span><strong>${filled.length}</strong><small>已有数值 ${pct(filled.length)}%</small></div>
      <div class="kpi warn"><span>待审核 / 审核中</span><strong>${count(pending)}</strong><small>初审与复审队列</small></div>
      <div class="kpi danger"><span>退回待修改</span><strong>${count(returned)}</strong><small>请跟进修改原因</small></div>
      <div class="kpi done"><span>已复审通过</span><strong>${count(passed)}</strong><small>正式数据</small></div>
    </div>
    <h2 class="subheading">年度采集进度</h2>
    <div class="progress-list">${stages.map(([label, n, color]) => `<div class="progress-row"><span class="progress-label">${label}</span><div class="progress-track"><i style="width:${pct(n)}%;background:${color}"></i></div><b>${n} / ${total}</b><em>${pct(n)}%</em></div>`).join('')}</div>
    <h2 class="subheading">年度数据总览</h2>
    <details open><summary>选择要展示的指标（${visible.length} / ${overview.length}）</summary><div class="toolbar board-metric-choices">${overview.map(o => `<label><input type="checkbox" value="${esc(o.id)}" ${visible.includes(o) ? 'checked' : ''}>${esc((boardYear ? '' : o.year + ' · ') + o.name)}</label>`).join('')}</div></details>
    <div class="overview-cards">${visible.length ? visible.map(o => `<div class="overview-card"><span>${esc((boardYear ? '' : o.year + ' · ') + o.name)}</span><strong>${fmt(o.val)} ${esc(o.unit)}</strong><small>${esc(o.cat)}</small></div>`).join('') : '<p>没有可展示的指标，可在上方勾选。</p>'}</div>
    <h2 class="subheading">业务分类统计分析</h2>
    ${catGroups.length ? catGroups.map(g => `<div class="cat-block"><h3>${esc(g.cat)} <small>${g.items.length} 项</small></h3>${g.items.map(o => `<div class="cat-row"><span>${esc(o.name)}</span><div class="cat-track"><i style="width:${g.max ? Math.round(Number(o.val) / g.max * 100) : 0}%"></i></div><b>${fmt(o.val)} ${esc(o.unit)}</b></div>`).join('')}</div>`).join('') : '<p class="muted">当前暂无可展示的分类统计。</p>'}
    <h2 class="subheading">部门数据查看 <small class="muted">最多显示 120 条</small></h2>
    <div class="table"><table><thead><tr><th>指标</th><th>部门</th><th>类别</th><th>数值</th><th>填报人</th><th>数据来源</th><th>状态</th></tr></thead><tbody>${detail.map(r => {
      const f = db.forms.find(x => x.id === r.form), m = f?.metrics.find(x => x.id === r.metric);
      return `<tr><td>${esc(m?.name || '—')}</td><td>${esc(r.dept)}</td><td>${esc(m ? categoryOf(topBoardMetric(f, m).name) : '—')}</td><td class="number-cell">${esc(r.value === '' ? '—' : r.value)}</td><td>${esc(r.filler || '—')}</td><td>${esc(r.provider || '—')}</td><td><span class="badge ${statusClass(r.status)}">${esc(statusLabel(r.status))}</span></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="empty-state">当前筛选条件下暂无数据</td></tr>'}</tbody></table></div>
    <div class="toolbar"><button onclick="report()">按字段导出分析报表</button><button onclick="exportBoardReport()">导出年度分析报告框架</button></div>
  </div>`;
  $('#content .board-metric-choices').addEventListener('change', event => {
    const control = event.target;
    if (!control.matches('input[type="checkbox"]')) return;
    const focused = document.activeElement === control;
    toggleBoardMetric(control.value, control.checked);
    if (focused) {
      const next = [...document.querySelectorAll('#content .board-metric-choices input')]
        .find(input => input.value === control.value);
      next?.focus({preventScroll:true});
    }
  });
}
function toggleBoardMetric(mid, checked) {
  const currently = new Set(boardShow ?? boardOverview(boardRecords()).map(m => m.id));
  if (checked) currently.add(mid);
  else currently.delete(mid);
  boardShow = [...currently];
  try { localStorage.setItem(BOARD_SHOW_KEY, JSON.stringify(boardShow)); }
  catch (error) { console.warn('无法保存看板勾选状态。', error); }
  render();
}
function csv(rows) {
  return '\ufeff' + rows.map(row => row.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
}
function exportBoardReport() {
  const records = boardRecords();
  const overview = boardOverview(records);
  const years = boardYear ? [boardYear] : [...new Set(records.map(r => db.forms.find(f => f.id === r.form).year))];
  const rows = [
    ['图书馆事实数据年度分析报告框架'], ['统计年度', years.join('、')],
    ['部门', boardDept || (admin() ? '全馆' : user.dept)], ['指标类别', boardCat || '全部类别'],
    ['生成时间', new Date().toLocaleString('zh-CN')], [], ['一、年度数据总览'],
    ['年度', '填报表', '指标', '类别', '单位', '数值']
  ];
  overview.forEach(m => rows.push([m.year, m.form, m.name, m.cat, m.unit, m.val]));
  rows.push([], ['二、业务分类统计分析'], ['类别', '年度', '指标', '数值', '单位']);
  overview.filter(m => m.val !== '').forEach(m => rows.push([m.cat, m.year, m.name, m.val, m.unit]));
  rows.push([], ['三、部门数据明细'], ['年度', '填报表', '指标', '部门', '数值', '填报人', '数据来源', '状态', '备注']);
  records.forEach(r => {
    const f = db.forms.find(x => x.id === r.form), m = f.metrics.find(x => x.id === r.metric);
    rows.push([f.year, f.name, m.name, r.dept, r.value, r.filler, r.provider, r.status, r.note]);
  });
  if (download('图书馆数据分析报告框架_' + (boardYear || '全部年度') + '_' + stamp() + '.csv', csv(rows), 'text/csv')) {
    logOperation('导出', '分析报告框架', boardYear || '全部年度'); save();
  }
}
report = function () {
  const fields = prompt('输入要导出的字段，用逗号分隔：指标,部门,数值,填报人,数据来源,状态,备注,类别', '指标,部门,数值,填报人,数据来源,状态');
  if (!fields) return;
  const keys = fields.split(/[,，]/).map(x => x.trim());
  const data = [keys];
  boardRecords().forEach(r => {
    const f = db.forms.find(x => x.id === r.form), m = f?.metrics.find(x => x.id === r.metric);
    const o = { '指标': m?.name, '部门': r.dept, '数值': r.value, '填报人': r.filler, '数据来源': r.provider, '状态': r.status, '备注': r.note, '类别': m ? categoryOf(topBoardMetric(f, m).name) : '' };
    data.push(keys.map(k => o[k] ?? ''));
  });
  if (download('数据分析_' + stamp() + '.csv', csv(data), 'text/csv')) {
    logOperation('导出', '分析报表', boardYear || '全部年度'); save();
  }
};
