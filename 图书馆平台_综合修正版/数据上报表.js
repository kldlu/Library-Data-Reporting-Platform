// 数据上报表：配置指标与数据来源，自动填入当前数值并导出 Excel。
const REPORT_SESSION_KEY = 'library_report_sheet_v1';
function reportSheets() {
  if (!Array.isArray(db.reportSheets)) db.reportSheets = [];
  return db.reportSheets;
}
function reportTemplates() {
  if (!Array.isArray(db.reportSheetTemplates)) db.reportSheetTemplates = [];
  return db.reportSheetTemplates;
}
function rememberReportSheet(id) {
  reportSheetId = id || '';
  try { sessionStorage.setItem(REPORT_SESSION_KEY, reportSheetId); } catch (error) {}
}
let reportSheetId = '';
try { reportSheetId = sessionStorage.getItem(REPORT_SESSION_KEY) || ''; } catch (error) {}

function currentReportSheet() {
  const sheets = reportSheets();
  if (!sheets.some(sheet => sheet.id === reportSheetId)) rememberReportSheet(sheets[0]?.id || '');
  return sheets.find(sheet => sheet.id === reportSheetId) || null;
}

function reportDataItems(formId) {
  const source = db.forms.find(form => form.id === formId);
  if (!source) return [];
  const items = [];
  source.metrics.forEach(metric => items.push({value: 'metric:' + metric.id, label: '指标 · ' + metric.name}));
  getFields(source).forEach(field => items.push({value: 'field:' + field.id, label: '字段 · ' + field.name}));
  return items;
}

function reportSourceInfo(item) {
  const source = db.forms.find(form => form.id === item.form);
  const [kind, key] = String(item.item || '').split(':');
  let dataItem = '';
  if (kind === 'metric') dataItem = source?.metrics.find(metric => metric.id === key)?.name || '';
  if (kind === 'field') dataItem = getFields(source).find(field => field.id === key)?.name || '';
  return {form: source?.name || '原数据表已删除', item: dataItem || '未选择数据项'};
}

function reportValue(item) {
  const source = db.forms.find(form => form.id === item.form);
  if (!source) return '';
  const [kind, key] = String(item.item || '').split(':');
  const records = db.records.filter(record => record.form === source.id);
  if (kind === 'metric') {
    const metric = source.metrics.find(row => row.id === key);
    if (!metric) return '';
    if (metric.type === 'sum') return sumMetric(source, metric.id, () => true);
    return records.filter(record => record.metric === metric.id)
      .reduce((total, record) => total + (Number(record.value) || 0), 0);
  }
  if (kind === 'field') {
    const values = records.map(record => record.customValues?.[key]).filter(value => value != null && value !== '');
    if (!values.length) return '';
    const numbers = values.map(value => Number(value));
    if (numbers.every(number => Number.isFinite(number))) return numbers.reduce((total, number) => total + number, 0);
    return [...new Set(values.map(String))].join('、');
  }
  return '';
}

function reportEditorHtml(sheet) {
  const rows = sheet.metrics.map(item => {
    const source = reportSourceInfo(item);
    const value = reportValue(item);
    const formOptions = '<option value="">请选择数据表</option>' + db.forms.map(form =>
      '<option value="' + esc(form.id) + '"' + (item.form === form.id ? ' selected' : '') + '>' +
      esc(String(form.year || '') + ' · ' + form.name) + '</option>').join('');
    const itemOptions = '<option value="">请选择数据项</option>' + reportDataItems(item.form).map(option =>
      '<option value="' + esc(option.value) + '"' + (item.item === option.value ? ' selected' : '') + '>' +
      esc(option.label) + '</option>').join('');
    return '<tr>' +
      '<td><input value="' + esc(item.name) + '" onchange="setReportMetric(\'' + esc(item.id) + '\',\'name\',this.value)"></td>' +
      '<td><select onchange="setReportMetric(\'' + esc(item.id) + '\',\'form\',this.value)">' + formOptions + '</select></td>' +
      '<td><select onchange="setReportMetric(\'' + esc(item.id) + '\',\'item\',this.value)">' + itemOptions + '</select></td>' +
      '<td class="report-auto">' + esc(value === '' ? '—' : value) + '</td>' +
      '<td><button class="red" onclick="removeReportMetric(\'' + esc(item.id) + '\')">删除</button></td>' +
      '</tr>';
  }).join('') || '<tr><td colspan="5" class="report-empty">暂无指标，请点击“添加指标”。</td></tr>';
  return '<section class="report-editor">' +
    '<div class="toolbar space"><div><h2>' + esc(sheet.name) + ' · ' + esc(sheet.year) + '</h2>' +
    '<p>关联数据表和数据项后，系统会自动汇总当前数值。求和指标按子指标汇总，普通指标按各部门数值求和，自定义字段为数字时求和、文字时合并显示。</p></div>' +
    '<button class="primary" onclick="addReportMetric()">添加指标</button><button onclick="renameReportSheet()">重命名</button><button class="red" onclick="deleteReportSheet()">删除本表</button></div>' +
    '<table class="report-grid"><thead><tr><th>指标名称</th><th>关联数据表</th><th>关联数据项</th><th>自动填入值</th><th>操作</th></tr></thead><tbody>' +
    rows + '</tbody></table></section>';
}

reportPage = function () {
  if (!allowed('数据上报表')) return;
  const sheets = reportSheets(), templates = reportTemplates(), sheet = currentReportSheet();
  const sheetRows = sheets.map(item =>
    '<tr><td>' + esc(item.name) + '</td><td>' + esc(item.year) + '</td><td>' + (item.metrics || []).length +
    '</td><td>' + esc(item.updatedAt ? new Date(item.updatedAt).toLocaleString('zh-CN') : '—') +
    '</td><td><button onclick="selectReportSheet(\'' + esc(item.id) + '\')">' + (item.id === sheet?.id ? '正在编辑' : '编辑') +
    '</button></td></tr>').join('') || '<tr><td colspan="5" class="report-empty">暂无数据上报表，请先新建。</td></tr>';
  const templateOptions = '<option value="">选择模板</option>' + templates.map(item =>
    '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>').join('');
  panel('数据上报表',
    '<div class="report-intro">新建上报表后，可保存为模板复用；配置指标名称、关联数据表和关联数据项，系统会自动填入对应数值并可导出 Excel。</div>' +
    '<div class="toolbar"><button class="primary" onclick="newReportSheet()">新建上报表</button>' +
    '<select id="reportTemplateSelect">' + templateOptions + '</select><button onclick="applyReportTemplate()">应用模板</button>' +
    (sheet ? '<button onclick="saveReportAsTemplate()">保存为模板</button><button class="primary" onclick="exportReportSheet()">导出 Excel</button>' : '') +
    '</div>' +
    '<table class="report-grid report-sheet-list"><thead><tr><th>上报表名称</th><th>年度</th><th>指标数</th><th>最近更新</th><th>操作</th></tr></thead><tbody>' +
    sheetRows + '</tbody></table>' +
    (sheet ? reportEditorHtml(sheet) : ''));
};

function selectReportSheet(id) {
  rememberReportSheet(id);
  render();
}
function newReportSheet() {
  if (!allowed('数据上报表')) return;
  const name = prompt('请输入数据上报表名称');
  if (!name) return;
  const year = prompt('请输入年度', String(new Date().getFullYear()));
  if (year === null) return;
  const sheet = {id: id(), name, year, metrics: [], updatedAt: new Date().toISOString()};
  reportSheets().push(sheet);
  rememberReportSheet(sheet.id);
  logOperation('新建', '数据上报表', name, {reportSheetId: sheet.id});
  save('数据上报表已创建');
  render();
}
function renameReportSheet() {
  const sheet = currentReportSheet();
  if (!sheet) return;
  const name = prompt('上报表名称', sheet.name);
  if (!name) return;
  sheet.name = name;
  sheet.updatedAt = new Date().toISOString();
  logOperation('修改', '数据上报表', name, {reportSheetId: sheet.id});
  save();
  render();
}
function deleteReportSheet() {
  const sheet = currentReportSheet();
  if (!sheet || !confirm('确定删除数据上报表“' + sheet.name + '”吗？模板不会被删除。')) return;
  const list = reportSheets();
  list.splice(list.indexOf(sheet), 1);
  rememberReportSheet(list[0]?.id || '');
  logOperation('删除', '数据上报表', sheet.name, {reportSheetId: sheet.id});
  save();
  render();
}
function addReportMetric() {
  const sheet = currentReportSheet();
  if (!sheet) return alert('请先新建或选择数据上报表。');
  const name = prompt('请输入指标名称');
  if (!name) return;
  sheet.metrics.push({id: id(), name, form: '', item: ''});
  sheet.updatedAt = new Date().toISOString();
  save();
  render();
}
function setReportMetric(metricId, key, value) {
  const sheet = currentReportSheet();
  const item = sheet?.metrics.find(row => row.id === metricId);
  if (!item) return;
  item[key] = value;
  if (key === 'form') item.item = '';
  sheet.updatedAt = new Date().toISOString();
  save();
  render();
}
function removeReportMetric(metricId) {
  const sheet = currentReportSheet();
  if (!sheet) return;
  const item = sheet.metrics.find(row => row.id === metricId);
  if (!item || !confirm('确定删除指标“' + item.name + '”吗？')) return;
  sheet.metrics.splice(sheet.metrics.indexOf(item), 1);
  sheet.updatedAt = new Date().toISOString();
  save();
  render();
}
function saveReportAsTemplate() {
  const sheet = currentReportSheet();
  if (!sheet) return;
  const name = prompt('模板名称', sheet.name + '模板');
  if (!name) return;
  reportTemplates().push({id: id(), name, metrics: structuredClone(sheet.metrics)});
  logOperation('保存模板', '数据上报表', name, {reportSheetId: sheet.id});
  save('模板已保存');
  render();
}
function applyReportTemplate() {
  const templateId = $('#reportTemplateSelect')?.value;
  const template = reportTemplates().find(item => item.id === templateId);
  if (!template) return alert('请先选择模板。');
  const name = prompt('新数据上报表名称', String(template.name || '').replace(/模板$/, ''));
  if (!name) return;
  const year = prompt('年度', String(new Date().getFullYear()));
  if (year === null) return;
  const sheet = {id: id(), name, year, metrics: structuredClone(template.metrics || []).map(item => ({...item, id: id()})), updatedAt: new Date().toISOString()};
  reportSheets().push(sheet);
  rememberReportSheet(sheet.id);
  logOperation('新建', '数据上报表', name, {fromTemplate: template.name});
  save('已应用模板');
  render();
}
function exportReportSheet() {
  const sheet = currentReportSheet();
  if (!sheet) return alert('请先选择数据上报表。');
  if (!sheet.metrics.length) return alert('请先添加指标再导出。');
  const table = [['指标名称', '关联数据表', '关联数据项', '自动填入值']];
  sheet.metrics.forEach(item => {
    const source = reportSourceInfo(item);
    const value = reportValue(item);
    table.push([item.name, source.form, source.item, value === '' ? '' : finalNumericValue(value)]);
  });
  try {
    const workbook = makeFinalWorkbook(table);
    if (download('数据上报表_' + sheet.name + '_' + stamp() + '.xlsx', workbook, finalWorkbookType)) {
      logOperation('导出', '数据上报表', sheet.name, {reportSheetId: sheet.id, count: sheet.metrics.length});
      save();
    }
  } catch (error) {
    alert('导出失败：' + error.message);
  }
}

reportSheets();
reportTemplates();
if (user && page === '数据上报表') render();
