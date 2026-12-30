/* 管理填报表的指标、部门分配、历史记录和自定义字段。 */
const getFields = target => target?.customFields || [];
const getArchives = () => db.archivedRecords || [];
const recordsFor = target => db.records.filter(record => record.form === target.id);
const ordinary = metric => metric.type !== 'sum';

function unassignedMetrics(target, records = recordsFor(target)) {
  const assigned = new Set(records.filter(record => record.dept).map(record => record.metric));
  return target.metrics.filter(metric => ordinary(metric) && !assigned.has(metric.id));
}

function refreshFormStage(target, allocationsChanged) {
  const active = recordsFor(target);
  const missing = unassignedMetrics(target, active).length > 0;
  if (!missing && active.length && active.every(record => record.status === '复审通过')) {
    target.stage = '复审完成';
  } else if (active.some(record => record.status === '初审通过' && record.reviewPending === true)) {
    target.stage = '待复审';
  } else {
    target.stage = '填报中';
  }
}

function recordEvent(record, action, detail = '') {
  const metricName = db.forms.find(target => target.id === record.form)?.metrics.find(metric => metric.id === record.metric)?.name || record.metricName || '';
  (record.events ||= []).push({time: new Date().toISOString(), by: user.name, action, detail, metricName});
}

function hasRecordHistory(record) {
  return record.status !== '待填报' || [record.value, record.filler, record.note, record.provider, record.reason]
    .some(value => value != null && value !== '') ||
    Object.values(record.customValues || {}).some(value => value != null && value !== '') ||
    (record.events || []).some(event => event.action !== '分配');
}

function archiveTask(target, metric, record, action) {
  const snapshot = structuredClone(record);
  snapshot.archivedAt = new Date().toISOString();
  snapshot.archivedBy = user.name;
  snapshot.archiveAction = action;
  snapshot.formName = target.name;
  snapshot.year = target.year;
  snapshot.metricName = metric.name;
  snapshot.fields = structuredClone(getFields(target));
  (db.archivedRecords ||= []).push(snapshot);
}

function newAssignedTask(target, metricId, dept) {
  const director = users.find(account => validReceiver({departmentId:deptKey(dept)},account,'部门',db));
  const task = {id:id(), form:target.id, metric:metricId, dept, assignee:director?.id || '',
    value:'', note:'', provider:'', status:'待填报', reason:'', filler:'', reviewPending:false};
  recordEvent(task, '分配', dept);
  return task;
}

const allocationEditForm = editForm;
const allocationEditTemplate = editTemplate;
const allocationAppend = appendMetricRow;
const allocationAppendTemplate = appendTemplateRow;

editForm = function () {
  if (!allowed('填报表管理') || !form()) return;
  allocationEditForm();
  const target = form();
  $('.notice').textContent = '分别选择每条部门分配；点击单个部门框内的“×”可移除该分配。改派已填报任务会保留原部门的历史记录，并给新部门建立空白任务。删除或变更在保存表格修改后生效。';
  document.querySelectorAll('#editableMetrics tr').forEach(row => prepareMetricRow(row, target, true));
  mountFieldEditor(target);
};

editTemplate = function (templateId) {
  if (!allowed('填报表管理')) return;
  const target = db.templates.find(template => template.id === templateId);
  if (!target) return;
  allocationEditTemplate(templateId);
  const explanation = $('#templateRows').closest('.panel').querySelector('p');
  explanation.textContent = '选择上级求和指标。更改上级名称后，子项仍归原上级。';
  document.querySelectorAll('#templateRows tr').forEach(row => prepareMetricRow(row, target, false));
  mountFieldEditor(target);
};

function prepareMetricRow(row, target, isForm) {
  const metric = target.metrics.find(metric => metric.id === row.dataset.row);
  const original = row.querySelector('[data-field="parentName"]');
  const parent = document.createElement('select');
  parent.dataset.field = 'parent';
  parent.dataset.parentValue = metric?.parent || '';
  parent.setAttribute('aria-label', '上级求和指标');
  original.replaceWith(parent);
  if (isForm) {
    const originalDepartment = row.querySelector('[data-field="dept"]');
    const cell = originalDepartment.closest('td');
    cell.replaceChildren();
    const box = document.createElement('div');
    box.className = 'department-choices';
    cell.append(box);
    const assignments = recordsFor(target).filter(record => record.metric === row.dataset.row);
    assignments.forEach(record => addDepartmentChoice(box, record));
    if (!assignments.length) addDepartmentChoice(box);
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = '另加部门';
    add.onclick = () => addDepartmentChoice(box);
    cell.append(add);
  }
  row.querySelectorAll('[data-field="name"],[data-field="type"]').forEach(control => {
    control.addEventListener('input', () => updateParentChoices(row.closest('tbody')));
  });
  parent.onchange = () => { parent.dataset.parentValue = parent.value; };
  updateParentChoices(row.closest('tbody'));
}

function addDepartmentChoice(box, record) {
  const item = document.createElement('div');
  item.className = 'department-item';
  const wrap = document.createElement('span');
  wrap.className = 'department-select-wrap';
  const select = document.createElement('select');
  select.dataset.assignment = record?.id || '';
  select.setAttribute('aria-label', record ? '原负责部门 ' + record.dept : '新增负责部门');
  select.title = '选择填报部门';
  const choices = [...new Set([...depts, ...(record?.dept ? [record.dept] : [])])];
  select.innerHTML = '<option value="">未分配</option>' + opts(choices.map(dept => ({value:dept,label:dept})), record?.dept);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'department-remove';
  remove.textContent = '×';
  remove.title = '移除此填报部门，保存表格修改后生效';
  remove.setAttribute('aria-label', '删除部门 ' + (record?.dept || '未分配'));
  remove.onclick = () => {
    if (record) {
      const pending = document.createElement('input');
      pending.type = 'hidden';
      pending.dataset.assignment = record.id;
      pending.value = '';
      item.replaceWith(pending);
    } else {
      item.remove();
    }
  };
  const arrow = document.createElement('span');
  arrow.className = 'department-select-arrow';
  arrow.textContent = '▾';
  arrow.setAttribute('aria-hidden', 'true');
  wrap.append(select, remove, arrow);
  item.append(wrap);
  box.append(item);
}

function updateParentChoices(tbody) {
  const metricRows = [...tbody.rows];
  const parents = metricRows.filter(row => row.querySelector('[data-field="type"]').value === 'sum')
    .map(row => ({value:row.dataset.row,label:row.querySelector('[data-field="name"]').value.trim() || '未命名求和指标'}));
  for (const row of metricRows) {
    const select = row.querySelector('[data-field="parent"]');
    if (!select) continue;
    const value = select.dataset.parentValue;
    const choices = parents.filter(parent => parent.value !== row.dataset.row);
    if (value && !choices.some(parent => parent.value === value)) choices.push({value,label:'原上级不可用，请重新选择'});
    select.innerHTML = '<option value="">无上级</option>' + opts(choices, value);
  }
}

appendMetricRow = function () {
  allocationAppend();
  prepareMetricRow($('#editableMetrics tr:last-child'), form(), true);
};
appendTemplateRow = function () {
  allocationAppendTemplate();
  prepareMetricRow($('#templateRows tr:last-child'), {metrics:[]}, false);
};

function readMetrics(selector) {
  return [...document.querySelectorAll(selector + ' tr')].map(row => {
    const value = field => row.querySelector('[data-field="' + field + '"]').value.trim();
    return {presets:rowPresets(row),id:row.dataset.row, name:value('name'), type:value('type'), parent:value('parent'), note:value('note')};
  });
}

function validateMetrics(metrics) {
  if (metrics.some(metric => !metric.name)) throw Error('请填写所有指标名称。');
  if (new Set(metrics.map(metric => metric.name)).size !== metrics.length) throw Error('指标名称不能重复。');
  const byId = new Map(metrics.map(metric => [metric.id, metric]));
  for (const metric of metrics) {
    const seen = new Set([metric.id]);
    let parentId = metric.parent;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent || ordinary(parent) || seen.has(parentId)) throw Error('请检查“' + metric.name + '”的上级，求和关系不能自引用或循环。');
      seen.add(parentId);
      parentId = parent.parent;
    }
  }
}

function readAllocationChanges(target, metrics) {
  const old = new Map(recordsFor(target).map(record => [record.id, record]));
  const changes = [];
  for (const metric of metrics) {
    const row = [...$('#editableMetrics').rows].find(item => item.dataset.row === metric.id);
    const choices = [...row.querySelectorAll('[data-assignment]')];
    const departments = choices.map(input => input.value).filter(Boolean);
    if (new Set(departments).size !== departments.length) throw Error('“' + metric.name + '”选了重复部门。');
    if (!ordinary(metric) && departments.length) throw Error('求和指标“' + metric.name + '”无需分配部门，请清空其部门。');
    if (!ordinary(metric) && choices.some(input => hasExistingTask(old.get(input.dataset.assignment)))) {
      throw Error('请先保存撤销“' + metric.name + '”的分配，再将它改为求和指标。');
    }
    for (const input of choices) {
      const record = old.get(input.dataset.assignment);
      const dept = input.value;
      if ((record?.dept || '') !== dept) changes.push({metric, record, dept});
    }
  }
  return changes;
}

function hasExistingTask(record) { return !!record && hasRecordHistory(record); }

function confirmAllocations(changes) {
  const removals = changes.filter(change => change.record);
  if (!removals.length) return true;
  const preview = removals.slice(0, 12).map(({metric, record, dept}) =>
    metric.name + '：' + record.dept + ' → ' + (dept || '未分配')).join('\n');
  return confirm('确认以下分配变更？\n' + preview + (removals.length > 12 ? '\n另有 ' + (removals.length - 12) + ' 项' : '') +
    '\n已填报或审核的任务会进入历史，新任务从待填报开始。');
}

saveTableEdits = function () {
  const target = form();
  if (!allowed('填报表管理') || !target) return;
  const name = $('#editName').value.trim(), yearValue = $('#editYear').value.trim();
  if (!name || !yearValue) return alert('请填写表名和年度。');
  try {
    const metrics = readMetrics('#editableMetrics');
    validateMetrics(metrics);
    const fields = readFieldConfiguration(target, metrics);
    const changes = readAllocationChanges(target, metrics);if(changes.some(c=>c.dept&&!activeUnit(deptKey(c.dept))))throw Error('请先启用接收部门。');
    if (!confirmAllocations(changes)) return;
    const structureChanged = metrics.some(metric => {
      const old = target.metrics.find(item => item.id === metric.id);
      return !old || metric.type !== old.type || metric.parent !== old.parent;
    });
    for (const {metric, record, dept} of changes) {
      if (record && hasRecordHistory(record)) {
        archiveTask(target, target.metrics.find(item => item.id === metric.id) || metric, record, dept ? '更换负责部门' : '撤销分配');
      }
      if (record) db.records = db.records.filter(item => item.id !== record.id);
      if (dept) db.records.push(newAssignedTask(target, metric.id, dept));
    }
    Object.assign(target, {name, year:yearValue, metrics, customFields:fields});
    refreshFormStage(target, structureChanged || changes.length > 0);
    logOperation('保存', '填报表', name, {formId:target.id});
    for (const {metric, record, dept} of changes.slice().reverse()) {
      logOperation(dept ? (record ? '改派' : '分配') : '撤销分配', '指标', metric.name,
        {metricId:metric.id, formId:target.id, dept:record?.dept || '', targetDept:dept || record?.dept || ''});
    }
    save('表格已保存');
    editForm();
  } catch (error) { if (!(error instanceof FieldConfigError)) alert(error.message); }
};

saveTemplateTable = function (templateId) {
  const target = db.templates.find(template => template.id === templateId);
  if (!allowed('填报表管理') || !target) return;
  const name = $('#templateName').value.trim();
  if (!name) return alert('请填写模板名称。');
  try {
    const metrics = readMetrics('#templateRows');
    validateMetrics(metrics);
    const customFields = readFieldConfiguration(target, metrics);
    Object.assign(target, {name, metrics, customFields});
    logOperation('保存', '模板', name, {templateId:target.id});
    save('模板已保存');
    editTemplate(templateId);
  } catch (error) { if (!(error instanceof FieldConfigError)) alert(error.message); }
};

saveTemplate = function (formId) {
  const target = db.forms.find(item => item.id === formId);
  if (!allowed('填报表管理') || !target) return;
  const name = prompt('模板名称', target.name + '模板')?.trim();
  if (!name) return;
  db.templates.push({id:id(), name, metrics:structuredClone(target.metrics), customFields:structuredClone(getFields(target))});
  logOperation('保存', '模板', name);
  save('模板已保存');
  render();
};

createFormInline = function (useTemplate) {
  if (!allowed('填报表管理')) return;
  const name = $('#newFormName').value.trim(), yearValue = $('#newFormYear').value.trim();
  if (!name || !yearValue) return alert('请填写表名和年度。');
  const template = useTemplate ? db.templates.find(item => item.id === $('#newFormTemplate').value) : null;
  if (useTemplate && !template) return alert('请选择模板。');
  const mapping = new Map((template?.metrics || []).map(metric => [metric.id, id()]));
  const metrics = (template?.metrics || []).map(metric => ({...metric, id:mapping.get(metric.id), parent:mapping.get(metric.parent) || ''}));
  const customFields = structuredClone(getFields(template)).map(field => ({...field, id:id(),
    metrics:(field.metrics || []).map(metricId => mapping.get(metricId)).filter(Boolean)}));
  for(const m of metrics)m.presets=Object.fromEntries(getFields(template).map((f,i)=>[customFields[i].id,m.presets?.[f.id]??'']));
  const target = {id:id(), name, year:yearValue, metrics, customFields, stage:'填报中'};
  db.forms.push(target);
  fid = target.id;
  logOperation('新建', '填报表', name, {formId:target.id});
  save();
  editForm();
};

function historicalEligible(record) {
  if (!user) return false;
  if (admin()) return true;
  return role===HEAD ? record.dept===user.dept : role===STAFF && record.fillerId===user.id;
}

previous = function (metric, record) {
  const current = form();
  if (!allowed('历史数据') || !current || !year) return '—';
  const prior = db.forms.filter(target => String(target.year) === String(year) && target.name === current.name);
  const candidates = [...db.records, ...getArchives().slice().reverse()];
  for (const old of prior) {
    const oldMetric = old.metrics.find(item => item.id === metric.id) || old.metrics.find(item => item.name === metric.name);
    const previousRecord = candidates.find(item => item.form === old.id &&
      (item.metric === oldMetric?.id || (item.archivedAt && (item.metric === metric.id || item.metricName === metric.name))) &&
      item.dept === record.dept && historicalEligible(item));
    if (previousRecord) return previousRecord.value == null || previousRecord.value === '' ? '—' : esc(previousRecord.value);
  }
  return '—';
};

const taskHistory = history;
history = function () {
  taskHistory();
  if (role!==ROOT) {
    $('#content .toolbar button[onclick="backup()"]')?.remove();
    $('#restore')?.closest('label').remove();
    $('#content .panel:nth-child(2)')?.remove();
    const intro = $('#content .panel p');
    if (intro) intro.textContent = '历史数据按当前角色的可见范围展示。';
  }
  const archives = getArchives().filter(historicalEligible).slice().reverse();
  if (!archives.length) return;
  $('#content').insertAdjacentHTML('beforeend', '<section class="panel"><h2>已归档的部门任务</h2>' +
    archives.map(record => '<details class="custom-field-card"><summary>' +
      esc([record.year, record.formName, record.metricName, record.dept, record.archiveAction].join(' · ')) + '</summary><dl>' +
      [['审核状态',record.status],['负责人',users.find(account => account.id === record.assignee)?.name || record.assignee],
       ['填报人',record.filler],['数值',record.value],['数据提供人 / 来源',record.provider],['备注',record.note],
       ['审核说明',record.reason],['归档时间',record.archivedAt],['归档操作人',record.archivedBy],
       ...Object.entries(record.customValues || {}).map(([key,value]) => [record.fields?.find(field => field.id === key)?.name || key,value])]
        .map(([label,value]) => '<dt>' + esc(label) + '</dt><dd>' + esc(value === '' || value == null ? '—' : value) + '</dd>').join('') +
      '</dl>' + (record.events || []).map(event => '<p>' + esc([event.time,event.by,event.action,event.detail].join(' · ')) + '</p>').join('') +
      '</details>').join('') + '</section>');
};

const originalBackup = backup, originalRestoreData = restoreData;
backup = function () { if (role===ROOT) originalBackup(); };
restoreData = function (input) { if (role===ROOT) originalRestoreData(input); };

const fieldKinds = new Map([
  ['text','单行文字'], ['textarea','多行文字'], ['number','数字'],
  ['date','日期'], ['choice','单选'], ['boolean','是否']
]);
const fieldKindsAsOptions = [...fieldKinds].map(([value,label]) => ({value,label}));
const nonempty = value => value != null && value !== '';
const fieldApplicable = (field, metricId) => field.scope !== 'selected' || (field.metrics || []).includes(metricId);

function mountFieldEditor(target) {
  const section = document.createElement('section');
  section.className = 'custom-fields-editor';
  section.innerHTML = '<h2>自定义填报字段</h2><p>展开字段设置列位置。相同位置按上移、下移排序，点击确定更新下表。逐行填写预填值后请保存表格。预填值供尚未填报的任务使用，不覆盖已保存数据。</p><div id="customFieldRows"></div>';
  const table = ($('#editableMetrics') || $('#templateRows')).closest('.table');
  table.before(section);
  const toolbar = table.closest('.panel').querySelectorAll('.toolbar')[1];
  const add = document.createElement('button');
  add.type = 'button';
  add.id = 'addCustomField';
  add.textContent = '新增自定义字段';
  toolbar.append(add);
  const list = section.querySelector('#customFieldRows');
  const metrics = target.metrics;
  getFields(target).forEach(field => addFieldEditorRow(list, metrics, field, target));
  add.onclick = () => {
    const selector = $('#editableMetrics') ? '#editableMetrics' : '#templateRows';
    const card = addFieldEditorRow(list, readMetrics(selector), {id:id(), type:'text'}, target);
    card.open = true;
    card.querySelector('[data-config="name"]').focus();
  };
  const metricBody = $('#editableMetrics') || $('#templateRows');
  renderFieldColumns(target, metricBody);
  const syncScopeOptions = () => {
    const selector = '#' + metricBody.id;
    const available = readMetrics(selector);
    list.querySelectorAll('[data-config="metrics"]').forEach(group => {
      renderMetricChoices(group, available, chosenMetricIds(group));
    });
    renderFieldColumns(target, metricBody);
  };
  metricBody.addEventListener('input', event => {
    if (['name','type'].includes(event.target.dataset.field)) syncScopeOptions();
  });
  new MutationObserver(records => {
    if (records.some(record => record.target === metricBody)) syncScopeOptions();
  }).observe(metricBody, {childList:true});
}

function chosenMetricIds(group) {
  return [...group.querySelectorAll('input:checked')].map(input => input.value);
}

function renderMetricChoices(group, metrics, ids) {
  const selected = new Set(ids);
  const list = group.querySelector('.metric-choice-list');
  list.innerHTML = metrics.map(metric =>
    '<label class="metric-choice"><input type="checkbox" value="' + esc(metric.id) + '"' +
    (selected.has(metric.id) ? ' checked' : '') + '><span>' + esc(metric.name || '未命名指标') + '</span></label>'
  ).join('') || '<p class="muted">没有可选的指标。</p>';
  updateMetricChoices(group);
}

function updateMetricChoices(group) {
  const total = group.querySelectorAll('input').length;
  group.querySelector('output').textContent = '已选 ' + chosenMetricIds(group).length + ' / ' + total + ' 项';
  group.querySelectorAll('button').forEach(button => { button.disabled = !total; });
}

function addFieldEditorRow(list, metrics, field, target) {
  const row = document.createElement('details');
  row.className = 'custom-field-card';
  row.dataset.customId = field.id;
  row.innerHTML = '<summary></summary><div class="custom-config-grid">' +
    '<label>字段名称<input data-config="name" value="' + esc(field.name || '') + '"></label>' +
    '<label>类型<select data-config="type">' + opts(fieldKindsAsOptions,field.type) + '</select></label>' +
    '<label>适用指标<select data-config="scope"><option value="all">全部指标</option>' +
    '<option value="selected"' + (field.scope === 'selected' ? ' selected' : '') + '>指定指标</option></select></label>' +
    '<label>填写说明<input data-config="help" value="' + esc(field.help || '') + '"></label>' +
    '<fieldset class="custom-wide metric-choices" data-config="metrics" tabindex="-1"><legend>适用指标</legend>' +
    '<div class="toolbar"><button type="button" data-select-metrics="all">全选</button>' +
    '<button type="button" data-select-metrics="none">清空</button><output aria-live="polite"></output></div>' +
    '<div class="metric-choice-list"></div></fieldset>' +
    '<label class="custom-wide">单选项（每行一个）<textarea data-config="options" rows="3">' +
    esc((field.options || []).join('\n')) + '</textarea></label></div>' +
    '<div class="toolbar"><label><input type="checkbox" data-config="required"' + (field.required?' checked':'') +
    '>必填</label><label><input type="checkbox" data-config="inactive"' + (field.inactive?' checked':'') +
    '>停用</label><button type="button" data-move="up">上移</button><button type="button" data-move="down">下移</button>' +
    '<button type="button" class="primary" data-confirm-field>确定</button>' +
    (getFields(target).some(existing => existing.id === field.id) ? '' : '<button type="button" data-remove-field>移除此草稿字段</button>') +
    '</div><p class="custom-error" role="alert"></p>';
  const input = key => row.querySelector('[data-config="' + key + '"]');
  input('name').closest('label').insertAdjacentHTML('afterend','<label>列位置<select data-config="position">'+opts(['指标名称前','指标名称后','指标类型后','上级指标后','备注后','表格末尾'].map((label,i)=>({value:String(i),label})),String(field.position??1))+'</select></label>');
  const group = input('metrics');
  renderMetricChoices(group, metrics, field.metrics || []);
  group.addEventListener('change', () => updateMetricChoices(group));
  group.querySelectorAll('[data-select-metrics]').forEach(button => {
    button.onclick = () => {
      group.querySelectorAll('input').forEach(box => { box.checked = button.dataset.selectMetrics === 'all'; });
      updateMetricChoices(group);
    };
  });
  const sync = () => {
    group.hidden = input('scope').value !== 'selected';
    input('options').closest('label').hidden = input('type').value !== 'choice';
    row.querySelector('summary').textContent = [input('name').value.trim() || '未命名字段', fieldKinds.get(input('type').value),
      input('required').checked ? '必填' : '选填', ...(input('inactive').checked ? ['已停用'] : [])].join(' · ');
  };
  row.addEventListener('input', sync);
  row.addEventListener('change', sync);
  sync();
  row.querySelector('[data-move="up"]').onclick = () => {row.previousElementSibling?.before(row);previewOrder()};
  row.querySelector('[data-move="down"]').onclick = () => {row.nextElementSibling?.after(row);previewOrder()};
  function previewOrder(){
    const ids=[...list.children].map(c=>c.dataset.customId);
    const customFields=[...getFields(target)].sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)).map(f=>({...f,position:+list.querySelector('[data-custom-id="'+f.id+'"] [data-config="position"]').value}));
    renderFieldColumns({...target,customFields},$('#editableMetrics')||$('#templateRows'));
  }
  input('position').addEventListener('change',previewOrder);
  row.querySelector('[data-remove-field]')?.addEventListener('click', () => row.remove());
  row.querySelector('[data-confirm-field]').onclick = () => confirmCustomField(row, target);
  list.append(row);
  return row;
}

function confirmCustomField(row, target) {
  if (!allowed('填报表管理')) return;
  const before = target.customFields;
  const fields = getFields(target);
  const otherNames = fields.filter(field => field.id !== row.dataset.customId).map(field => field.name);
  try {
    const [field] = readFieldConfiguration(target, readMetrics($('#editableMetrics')?'#editableMetrics':'#templateRows'), [row], otherNames);
    const selected = chosenMetricIds(row.querySelector('[data-config="metrics"]'));
    if (field.scope === 'selected' && selected.length !== field.metrics.length) {
      fieldConfigError(row, row.querySelector('[data-config="metrics"]'), '请先保存新指标，再确认此字段。');
    }
    target.customFields = fields.some(existing => existing.id === field.id)
      ? fields.map(existing => existing.id === field.id ? field : existing)
      : [...fields, field];
    const order=[...document.querySelectorAll('#customFieldRows [data-custom-id]')].map(c=>c.dataset.customId);
    target.customFields.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
    try { log('保存字段 '+field.name);save(); }
    catch {
      target.customFields = before;
      fieldConfigError(row, row.querySelector('[data-config="name"]'), '保存失败。请检查浏览器存储后重试。');
    }
    markFieldConfirmed(row);
    row.querySelector('[data-remove-field]')?.remove();
    row.dispatchEvent(new Event('input'));
    row.open = false;
    renderFieldColumns(target, $('#editableMetrics') || $('#templateRows'));
    showPageNotice('字段已保存。下方可逐行预填，完成后请保存表格。');
  } catch (error) {
    if (!(error instanceof FieldConfigError)) alert(error.message);
  }
}

class FieldConfigError extends Error {}

function fieldConfigError(row, control, message) {
  row.open = true;
  row.querySelector('.custom-error').textContent = message;
  control.setAttribute('aria-invalid', 'true');
  control.focus();
  throw new FieldConfigError(message);
}

function readFieldConfiguration(target, metrics, cards = [...document.querySelectorAll('#customFieldRows [data-custom-id]')], reservedNames = []) {
  const names = new Set(reservedNames);
  const metricIds = new Set(metrics.map(metric => metric.id));
  const activeAndHistory = [...recordsFor(target), ...getArchives().filter(record => record.form === target.id)];
  for (const card of cards) {
    card.querySelector('.custom-error').textContent = '';
    card.querySelectorAll('[aria-invalid]').forEach(control => control.removeAttribute('aria-invalid'));
  }
  return cards.map(row => {
    const input = key => row.querySelector('[data-config="' + key + '"]');
    const field = {position:+input('position').value,id:row.dataset.customId, name:input('name').value.trim(), type:input('type').value,
      help:input('help').value.trim(), required:input('required').checked, inactive:input('inactive').checked,
      scope:input('scope').value, metrics:chosenMetricIds(input('metrics')).filter(id => metricIds.has(id)),
      options:input('type').value === 'choice' ? input('options').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean) : []};
    if (!field.name || names.has(field.name)) fieldConfigError(row,input('name'),'请填写唯一的字段名称。');
    if (field.scope === 'selected' && !field.inactive && !chosenMetricIds(input('metrics')).length) {
      fieldConfigError(row,input('metrics'),'请勾选至少一项指标。');
    }
    names.add(field.name);
    if (field.type === 'choice' && (!field.options.length || new Set(field.options).size !== field.options.length)) {
      fieldConfigError(row,input('options'),'请填写至少一个单选项，选项不能重复。');
    }
    const old = getFields(target).find(item => item.id === field.id);
    const previousValues = [...activeAndHistory.map(record => record.customValues?.[field.id]),...metrics.map(m=>m.presets?.[field.id])].filter(nonempty);
    if (old && previousValues.length && (old.type !== field.type ||
        (old.type === 'choice' && previousValues.some(value => !field.options.includes(value))))) {
      const control = old.type === field.type ? input('options') : input('type');
      fieldConfigError(row,control,'已有填报值，请保留原类型和已选用的选项。');
    }
    return field;
  });
}

function fieldsForSheet(target, record) {
  return [...getFields(target)].sort((a,b)=>(a.position??1)-(b.position??1)).filter(field =>
    (!field.inactive && fieldApplicable(field, record.metric)) || nonempty(record.customValues?.[field.id]));
}

function mountCustomInputs(grid, target, record, editing) {
  const fields = fieldsForSheet(target, record);
  if (!fields.length) return;
  const box = document.createElement('fieldset');
  box.className = 'wide custom-field-card';
  const legend = document.createElement('legend');
  legend.textContent = '自定义填报字段';
  box.append(legend);
  for (const field of fields) {
    const label = document.createElement('label');
    const heading = document.createElement('span');
    const editable = editing && !field.inactive && fieldApplicable(field, record.metric);
    heading.textContent = field.name + (field.inactive ? '（已停用）' : field.required && editable ? '（必填）' : '');
    label.append(heading);
    const value = record.customValues?.[field.id] ?? (editable && !record.filler && ['待填报','退回修改'].includes(record.status) ? target.metrics.find(m=>m.id===record.metric)?.presets?.[field.id] : '');
    let input;
    if (field.type === 'choice' || field.type === 'boolean') {
      input = document.createElement('select');
      const options = field.type === 'boolean' ? ['是','否'] : [...(field.options || [])];
      if (nonempty(value) && !options.includes(value)) options.push(value);
      input.innerHTML = '<option value="">请选择</option>' + opts(options.map(value => ({value,label:value})),value);
    } else if (field.type === 'textarea') {
      input = document.createElement('textarea');
      input.rows = 3;
      input.value = value ?? '';
    } else {
      input = document.createElement('input');
      input.type = field.type === 'number' || field.type === 'date' ? field.type : 'text';
      if (field.type === 'number') input.step = 'any';
      input.value = value ?? '';
    }
    input.disabled = !editable;
    input.dataset.customValue = field.id;
    const feedback = document.createElement('small');
    feedback.className = 'custom-error';
    feedback.id = 'custom-error-' + field.id;
    feedback.setAttribute('aria-live','polite');
    input.setAttribute('aria-describedby',feedback.id);
    label.append(input);
    if (field.help) {
      const help = document.createElement('small');
      help.textContent = field.help;
      label.append(help);
    }
    label.append(feedback);
    box.append(label);
  }
  grid.querySelector('#sheetProvider').closest('label').before(box);
}

function hasUnsavedCustomInputs(record) {
  return [...document.querySelectorAll('#recordSheet [data-custom-value]:enabled')].some(input =>
    input.validity.badInput || input.value.trim() !== String(record.customValues?.[input.dataset.customValue] ?? '').trim());
}

function readCustomInputs(target, record, submit) {
  const values = {...record.customValues};
  let firstError;
  for (const input of document.querySelectorAll('#recordSheet [data-custom-value]:enabled')) {
    const field = getFields(target).find(item => item.id === input.dataset.customValue);
    if (!field) continue;
    const value = input.value.trim();
    let error = '';
    if (!input.validity.valid) error = '请输入有效的' + fieldKinds.get(field.type) + '。';
    else if (submit && field.required && !value) error = '请填写' + field.name + '。';
    else if (field.type === 'number' && value && !Number.isFinite(input.valueAsNumber)) error = '请输入有效数字。';
    else if (field.type === 'choice' && value && !field.options.includes(value)) error = '请选择配置中的选项。';
    else if (field.type === 'boolean' && value && !['是','否'].includes(value)) error = '请选择是或否。';
    document.getElementById('custom-error-' + field.id).textContent = error;
    if (error) {
      input.setAttribute('aria-invalid','true');
      firstError ||= input;
    } else {
      input.removeAttribute('aria-invalid');
      if (value) values[field.id] = field.type === 'number' ? input.valueAsNumber : value;
      else delete values[field.id];
    }
  }
  if (firstError) { firstError.focus(); return null; }
  return values;
}

function exportCustomFields(target, records) {
  return [...getFields(target)].sort((a,b)=>(a.position??1)-(b.position??1)).filter(field =>
    !field.inactive || records.some(record => nonempty(record.customValues?.[field.id])));
}
