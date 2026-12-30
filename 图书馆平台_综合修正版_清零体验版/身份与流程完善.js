/* 身份精简 + 分配填报闭环 + 填报人/数据来源记录（加载于 界面优化.js 之后） */

/* ---------- 1. 模拟身份：仅按需求文档角色 + 示例表部门设计，不写具体老师姓名 ---------- */
const XLSX_DEPTS = ['数据管理与支持中心', '系统保障部', '仙林读者服务部', '鼓楼分部', '浦口分部', '苏州分部'];
const CAMPUS_IDENTITY = [
  { dept: '仙林读者服务部', director: 'campus_director_0', staff: 'campus_staff_0' },
  { dept: '鼓楼分部', director: 'campus_director_1', staff: 'campus_staff_1' },
  { dept: '浦口分部', director: 'campus_director_2', staff: 'campus_staff_2' },
  { dept: '苏州分部', director: 'campus_director_3', staff: 'campus_staff_3' }
];
const identityUsers = [
  { id: 'a', name: '初审管理员（数据管理与支持中心）', dept: '数据管理与支持中心', roles: ['初审管理员', '填报馆员'] },
  { id: 'b', name: '复审管理员（数据管理与支持中心）', dept: '数据管理与支持中心', roles: ['复审管理员', '部门主任'] },
  { id: 'center_staff', name: '填报馆员（数据管理与支持中心）', dept: '数据管理与支持中心', roles: ['填报馆员'] },
  { id: 'sys_director', name: '部门主任（系统保障部）', dept: '系统保障部', roles: ['部门主任'] },
  { id: 'sys_staff', name: '填报馆员（系统保障部）', dept: '系统保障部', roles: ['填报馆员'] }
].concat(CAMPUS_IDENTITY.reduce((arr, x) => arr.concat([
  { id: x.director, name: '部门主任（' + x.dept + '）', dept: x.dept, roles: ['部门主任'] },
  { id: x.staff, name: '填报馆员（' + x.dept + '）', dept: x.dept, roles: ['填报馆员'] }
]), []));

// 兼容旧数据里出现的旧账号 ID
const LEGACY_USER = { d1: 'sys_director', m1: 'sys_staff', m2: 'sys_staff', d2: 'sys_director', m3: 'sys_staff' };
let userMigrated = false;
db.records.forEach(r => {
  if (LEGACY_USER[r.assignee]) { r.assignee = LEGACY_USER[r.assignee]; userMigrated = true; }
});
users.splice(0, users.length, ...identityUsers);
depts.splice(0, depts.length, ...XLSX_DEPTS);
$('#loginUser').innerHTML = opts(users.map(u => ({ value: u.id, label: u.name })), '');
if (userMigrated) save();

function staffOf(dept) { return users.filter(u => u.dept === dept && grants(u,STAFF).includes('数据填报')); }
function isStaff(uid) { return !!users.find(u => u.id === uid && u.roles.includes('填报馆员')); }
function assignedStaff(r) { return r && r.assignee && isStaff(r.assignee) && r.assignee !== user.id; }

/* ---------- 2. 侧栏填报、独立分配与初审代填 ---------- */
const editableStatuses = ['待填报', '退回修改', '待初审'];
const baseOpenRecordSheet = openRecordSheet;

function sheetRecord(recordId) {
  return rows().find(r => r.id === recordId);
}

openRecordSheet = function (recordId, mode = 'fill') {
  const r = sheetRecord(recordId);
  if (!r) return;
  const proxyMode = mode === 'proxy' && page === '审核中心' && reviewer() === '初审管理员';
  const normalEdit = mode === 'fill' && page === '填报任务' && allowed('数据填报');
  const canEdit = editableStatuses.includes(r.status);
  const director = normalEdit && role === '部门主任';
  const editing = canFillRecord(r, proxyMode) && (proxyMode || normalEdit);
  baseOpenRecordSheet(recordId, editing ? 'fill' : 'review');
  const sheet = document.getElementById('recordSheet');
  const grid = sheet.querySelector('.sheet-form-grid');
  const note = document.getElementById('sheetNote');
  grid.querySelector('#sheetAssignee')?.closest('label').remove();
  const source = document.createElement('label');
  source.className = 'wide';
  source.innerHTML = '<span>数据提供人 / 数据来源 <em>选填</em></span>';
  const input = document.createElement('input');
  input.id = 'sheetProvider';
  input.value = r.provider || '';
  input.disabled = !editing;
  source.append(input);
  grid.insertBefore(source, note.closest('label'));
  mountCustomInputs(grid, form(), r, editing);
  const filler = grid.querySelector('input:not([id])');
  if (filler) filler.value = editing ? user.name : (r.filler || '—');
  const footer = sheet.querySelector('.sheet-footer');
  footer.innerHTML = '<button onclick="closeRecordSheet()">' + (editing ? '取消' : '关闭') + '</button>';
  function button(container, label, action, primary = false) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    if (primary) el.className = 'primary';
    el.onclick = action;
    container.append(el);
  }
  if (editing) {
    button(footer, '暂存', () => saveSideRecord(recordId, false, proxyMode));
    button(footer, proxyMode ? '代填并提交初审' : '确定并提交', () => saveSideRecord(recordId, true, proxyMode), true);
  }
};

function saveSideRecord(recordId, submit, proxyMode) {
  const r = sheetRecord(recordId);
  if (!canFillRecord(r, proxyMode)) return alert('当前账号无权填报此指标，或指标已锁定。');
  const value = document.getElementById('sheetValue');
  if (!value.checkValidity()) return value.reportValidity();
  const customValues = readCustomInputs(form(), r, submit);
  if (!customValues) return;
  const before={value:r.value,note:r.note,provider:r.provider,custom:r.customValues};
  r.customValues = customValues;
  r.value = value.value;
  r.note = document.getElementById('sheetNote').value.trim();
  r.provider = document.getElementById('sheetProvider').value.trim();
  r.fillerId=user.id; r.filler = user.name;
  if (submit) {
    r.status = '待初审';
    r.reviewPending = false;
    r.reason = '';
  }
  const action = (proxyMode ? '代填' : '填报') + (submit ? '并提交' : '暂存');
  recordEvent(r, action);log(action+' · '+r.id,{before,after:db.versions.at(-1)});
  refreshFormStage(form(), false);
  // 每条指标记录保存当时的名称与操作类型。
  logRecords(submit ? (proxyMode ? '代填提交' : '提交') : (proxyMode ? '代填暂存' : '暂存'), [r]);
  save(); acceptSheetChanges(); closeRecordSheet(); render();
  showPageNotice(submit ? '已提交，等待管理员初审。' : '已暂存。');
}

/* ---------- 3. 列表补充“填报人 / 来源”列，并标注已分配状态 ---------- */
const baseRenderForFiller = render;
render = function () {
  baseRenderForFiller();
  if (!['填报任务', '审核中心', '历史数据'].includes(page)) return;
  const table = document.querySelector('#content .compact-table table');
  if (!table) return;
  const head = table.querySelector('thead tr');
  if (!head || [...head.children].some(th => th.textContent.trim() === '填报人 / 来源')) return;
  const th = document.createElement('th');
  th.textContent = '填报人 / 来源';
  const refTh = [...head.children].find(x => x.textContent.trim() === '负责人');
  if (refTh) refTh.after(th); else head.appendChild(th);

  table.querySelectorAll('tbody tr').forEach(tr => {
    const td = document.createElement('td');
    const cb = tr.querySelector('.recCheck');
    if (cb) {
      const r = db.records.find(x => x.id === cb.value);
      if (r) {
        let text = esc(r.filler) || '—';
        if (r.provider) text += '<small class="cell-meta">来源：' + esc(r.provider) + '</small>';
        td.innerHTML = text;
        if (r.status === '待填报' && assignedStaff(r)) {
          const badge = tr.querySelector('.badge');
          if (badge) { badge.textContent = '已分配·待填报'; badge.classList.add('status-assigned'); }
        }
      } else td.textContent = '—';
    } else {
      td.textContent = '求和项';
    }
    const refTd = tr.children[3];
    if (refTd) refTd.after(td); else tr.appendChild(td);
  });
  if (page === '审核中心' || page === '填报任务') mountRecordSelection(table);
};

function mountRecordSelection(table) {
  const controls = [...table.querySelectorAll('input.recCheck')];
  if (!controls.length) return;
  const fillMode = page === '填报任务';
  const activeRecords = new Map(rows().map(record => [record.id, record]));
  for (const box of controls) {
    const record = activeRecords.get(box.value);
    if (!record || (fillMode && !canFillRecord(record) && !canAssign(record))) box.disabled = true;
    const cell = box.closest('td');
    cell.classList.add('selection-cell');
    if (box.disabled) cell.title = '当前状态暂无可执行的批量操作';
    else cell.addEventListener('click', event => { if (event.target === cell) box.click(); });
  }
  const header = table.querySelector('thead .check-col');
  const label = document.createElement('label');
  label.className = 'selection-all';
  const all = document.createElement('input');
  all.type = 'checkbox';
  label.append(all, '全选');
  header.replaceChildren(label);
  const count = document.createElement('span');
  count.className = 'muted selection-count';
  count.setAttribute('role', 'status');
  $('#content .toolbar')?.append(count);
  const selectable = controls.filter(box => !box.disabled);
  const update = () => {
    const checked = selectable.filter(box => box.checked).length;
    all.disabled = !selectable.length;
    all.checked = !!selectable.length && checked === selectable.length;
    all.indeterminate = checked > 0 && checked < selectable.length;
    count.textContent = selectable.length ? '已选 ' + checked + ' / 可选 ' + selectable.length + ' 项' :
      '当前状态暂无可勾选的记录';
    for (const box of controls) box.closest('tr').classList.toggle('record-selected', !box.disabled && box.checked);
    if (!fillMode) updateReviewButtons();
  };
  all.addEventListener('change', () => {
    selectable.forEach(box => { box.checked = all.checked; });
    update();
  });
  controls.forEach(box => box.addEventListener('change', update));
  update();
}

selected = function () {
  const checked = new Set([...document.querySelectorAll('#content .recCheck:checked:not(:disabled)')].map(box => box.value));
  return rows().filter(record => checked.has(record.id));
};

/* ---------- 4. 审核状态与正式导出 ---------- */
function reviewAllowed(record, action, stage) {
  if (!record || !['approve','return','reopen'].includes(action)) return false;
  if (reviewer() === '初审管理员') {
    if (action === 'reopen' || record.reviewPending) return false;
    return action === 'approve' ? record.status === '待初审' :
      ['待初审', '初审通过', '退回管理员'].includes(record.status);
  }
  if (reviewer() !== '复审管理员') return false;
  if (action === 'reopen') return record.status === '复审通过';
  return isPendingFinal(record) || (action==='return' && record.status==='复审通过');
}

// 首页跨填报表汇总，复用审核中心的通过条件；未提交复审的不计入复审待办。
function pendingReviewCount(records) {
  if (!admin()) return records.filter(record => record.status === '待初审').length;
  const stages = new Map(db.forms.map(target => [target.id, target.stage]));
  return records.filter(record => stages.has(record.form) &&
    reviewAllowed(record, 'approve', stages.get(record.form))).length;
}

review = function () {
  const picker = pickForm();
  const current = form();
  const available = action => rows().some(r => reviewAllowed(r, action, current?.stage));
  const ready = canSubmitFinal(current);
  const disabled = flag => flag ? '' : ' disabled';
  const primary = reviewer() === '初审管理员';
  $('#content').innerHTML = '<div class="panel"><h1>审核中心（' + esc(role) + '）</h1><p>当前阶段：' +
    esc(current?.stage || '未选择填报表') + '</p><div class="toolbar">' + picker + yearSelect() +
    '<button data-review-action="return" onclick="reviewSelected(\'return\')"' + disabled(available('return')) + '>退回选中项</button>' +
    '<button data-review-action="approve" onclick="reviewSelected(\'approve\')"' + disabled(available('approve')) + '>通过选中项</button>' +
    '<button class="primary" data-review-action="all" onclick="approveAll()"' + disabled(available('approve')) + '>一键全部通过</button>' +
    (primary ? '<button onclick="sendFinal()"' + disabled(ready) +
      '>统一提交复审</button><button onclick="withdraw()"' + disabled(current?.stage === '待复审' && !current?.roundReviewed && !legacyReviewStarted(current)) + '>撤回提交复审</button>' :
      '') +
    '<button onclick="exportFinal()">导出正式表格</button></div>' +
    '<p id="finalExportStatus" class="muted" role="status">' + esc(finalExportMessage(current, rows())) +
    '</p>' + recordTable('review') + '</div>';
  $('#content').querySelectorAll('.recCheck').forEach(box => {
    const record = rows().find(r => r.id === box.value);
    box.disabled = !record || !['approve', 'return', 'reopen'].some(action => reviewAllowed(record, action, current.stage));
    if (!primary || !canFillRecord(record, true)) return;
    const button = document.createElement('button');
    button.textContent = '代填';
    button.onclick = () => openRecordSheet(record.id, 'proxy');
    box.closest('tr').lastElementChild.append(' ', button);
  });
};

reviewSelected = function (action, all = false) {
  const current = form();
  if (page!=='审核中心'||!current || !['approve', 'return', 'reopen'].includes(action)) return;
  const candidates = all ? rows() : selected();
  const batch = candidates.filter(r => r && reviewAllowed(r, action, current.stage));
  if(!all&&batch.length!==candidates.length)return alert('选择中含有不适用的任务，本次未处理。');
  if (!batch.length) return alert(action === 'reopen' ? '请勾选已复审通过的指标。' :
    '请勾选符合当前操作条件的指标。');
  const reason = action === 'approve' ? '' : prompt(action === 'reopen' ? '重新开启已复审指标，请填写更正原因（可留空）' : '退回理由（可留空）', '');
  if (reason === null) return;
  if (reviewer() === '复审管理员') current.roundReviewed = true;
  for (const record of batch) {
    record.status = action === 'approve' ? (reviewer() === '初审管理员' ? '初审通过' : '复审通过') : '退回修改';
    record.reason = reason;
    record.reviewPending = false;
    if (action !== 'approve') record.returnedFrom = reviewer() === '复审管理员' ? '复审' : '初审';
    recordEvent(record, reviewer() === '复审管理员' && action !== 'approve' ?
      (action === 'reopen' ? '重新开启' : '复审退回') : record.status, reason);
  }
  refreshFormStage(current, false);
  const logAction = action === 'approve' ? (reviewer() === '初审管理员' ? '初审通过' : '复审通过') :
    (action === 'reopen' ? '重新开启' : (reviewer() === '初审管理员' ? '初审退回' : '复审退回'));
  logRecords(logAction, batch, {reason});
  save(); render(); showPageNotice('已处理 ' + batch.length + ' 项。' +
    (!all && candidates.length > batch.length ? '其余 ' + (candidates.length - batch.length) + ' 项不适用此操作，已跳过。' : ''));
};

function legacyReviewStarted(current) {
  return current?.roundReviewed === undefined && rows().some(r => r.status === '复审通过');
}

sendFinal = function () {
  const current = form();
  if (reviewer() !== '初审管理员' || !canSubmitFinal(current)) {
    return alert('所有普通指标须先分配，本批未提交的指标须全部初审通过；已在复审中的指标不受影响。');
  }
  const batch = unsubmittedReviewRecords(current);
  const alreadyPending = recordsFor(current).some(isPendingFinal);
  if (!alreadyPending) current.roundReviewed = false;
  for (const record of batch) {
    record.reviewPending = true;
    recordEvent(record, '提交复审');
  }
  refreshFormStage(current, false);
  logRecords('提交复审', batch); save(); render(); showPageNotice('已提交 ' + batch.length + ' 项复审。');
};

withdraw = function () {
  const current = form(), batch = current ? recordsFor(current).filter(isPendingFinal) : [];
  if (reviewer() !== '初审管理员' || !current || !batch.length ||
      current.roundReviewed || legacyReviewStarted(current)) return alert('仅可在本轮复审开始前撤回。');
  for (const record of batch) {
    record.reviewPending = false;
    recordEvent(record, '撤回复审');
  }
  refreshFormStage(current, false);
  logRecords('撤回复审', batch); save(); render(); showPageNotice('已撤回本批复审。');
};

function finalExportMessage(current, records) {
  if (!current) return '请先选择要导出的填报表。';
  const missing = unassignedMetrics(current, records);
  if (missing.length) return '有 ' + missing.length + ' 个普通指标尚未分配：' +
    missing.map(metric => metric.name).join('、') + '。请到填报表管理分配部门。';
  if (!records.length) return '当前表暂无已分配的填报记录。';
  const pending = records.filter(record => record.status !== '复审通过');
  if (!pending.length) return '全部指标已复审通过，可导出正式 Excel 表格。';
  const counts = new Map();
  for (const record of pending) {
    const label = record.status === '初审通过' ? (isPendingFinal(record) ? '等待复审' : '初审通过·未提交复审') : (record.status || '状态未登记');
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const detail = [...counts].map(([label, count]) => label + ' ' + count + ' 项').join('、');
  return '正式表格还不能导出。已有 ' + (records.length - pending.length) + '/' + records.length +
    ' 项复审通过，剩余 ' + detail + '。';
}

let lastDownloadUrl;
download = function (name, data, type) {
  const panel = document.querySelector('#content .panel') || document.querySelector('#content');
  const status = document.createElement('div');
  status.className = 'notice download-status';
  status.setAttribute('role', 'status');
  const old = panel.querySelector('.download-status');
  if (old) old.replaceWith(status);
  else {
    const toolbar = panel.querySelector('.toolbar');
    if (toolbar) toolbar.after(status);
    else panel.prepend(status);
  }
  try {
    const blob = data instanceof Blob ? data : new Blob([data], {type: type + ';charset=utf-8'});
    const file = URL.createObjectURL(blob);
    const previous = lastDownloadUrl;
    lastDownloadUrl = file;
    if (previous) setTimeout(() => URL.revokeObjectURL(previous), 60000);
    const link = document.createElement('a');
    link.href = file;
    link.download = name;
    link.textContent = '手动下载 ' + name;
    status.append('文件已生成。若未自动下载，请点击 ', link, '。');
    // Keep the link available for a second click if the browser blocks the first.
    try { link.click(); } catch (error) { console.warn('自动下载未启动', error); }
    status.scrollIntoView({block: 'nearest'});
    return true;
  } catch (error) {
    status.textContent = '文件生成失败，请用 Edge 或 Chrome 直接打开 index.html 后重试。';
    console.error('文件生成失败', error);
    return false;
  }
};

exportFinal = function () {
  const current = form(), records = rows();
  if (!allowed('数据上报表') || !current || !records.length || unassignedMetrics(current, records).length ||
      records.some(r => r.status !== '复审通过')) {
    const status = document.getElementById('finalExportStatus');
    if (status && admin()) {
      status.textContent = finalExportMessage(current, records);
      status.className = 'notice';
      status.scrollIntoView({block: 'nearest'});
    }
    return;
  }
  const customFields = exportCustomFields(current, records);
  const header = ['指标','部门','数值','填报人','数据提供人 / 来源','备注','状态'];
  const table = [[...header, ...customFields.map(field => field.name + (field.inactive ? '（已停用）' : ''))]];
  for (const {m} of metricOrder(current)) {
    if (m.type === 'sum') table.push([m.name, '', finalNumericValue(metricValue(current, m, () => true)), '求和项', '', m.note, '']);
    else records.filter(r => r.metric === m.id).forEach(r => {
      const custom = customFields.map(field => {
        const value = r.customValues?.[field.id];
        return field.type === 'number' ? finalNumericValue(value) : value;
      });
      table.push([m.name, r.dept, finalNumericValue(r.value), r.filler, r.provider, r.note, r.status, ...custom]);
    });
  }
  try {
    const workbook = makeFinalWorkbook(table);
    if (download('事实数据_' + current.year + '_' + stamp() + '.xlsx', workbook, finalWorkbookType)) {
      logOperation('导出', '正式表格', current.name, {formId:current.id, year:current.year}); save();
    }
  } catch (error) {
    const status = document.getElementById('finalExportStatus');
    status.textContent = 'Excel 生成失败：' + error.message;
    status.className = 'notice';
  }
};
