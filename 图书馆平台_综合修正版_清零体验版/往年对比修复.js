/* 往年数据对比：稳定指标标识 + 改名/新增/删除/求和兼容。 */
(function () {
  const normName = value => String(value || '').toLowerCase().replace(/[\s（）()·、，,。.:：;；\-—_]/g, '');
  const keyOf = metric => metric?.metricKey || '';

  function priorFormFor(target, compareYear) {
    if (!target || !compareYear) return null;
    return db.forms.find(f => f.id !== target.id && f.name === target.name && String(f.year) === String(compareYear)) || null;
  }

  // 稳定标识回填：同模版创建的年度表共享 metricKey，改名后仍能对应。
  function ensureCompareIdentity() {
    let changed = false;
    const assign = metric => {
      if (!metric || metric.metricKey) return;
      metric.metricKey = 'mk_' + id();
      changed = true;
    };
    (db.templates || []).forEach(template => (template.metrics || []).forEach(assign));
    const byName = new Map();
    (db.forms || []).forEach(form => {
      if (!byName.has(form.name)) byName.set(form.name, []);
      byName.get(form.name).push(form);
    });
    byName.forEach(list => {
      const forms = list.slice().sort((a, b) => String(a.year).localeCompare(String(b.year)));
      const base = forms[0];
      if (!base) return;
      (base.metrics || []).forEach(assign);
      forms.slice(1).forEach(form => {
        (form.metrics || []).forEach(metric => {
          if (metric.metricKey) return;
          let hit = (base.metrics || []).find(item => item.name === metric.name);
          if (!hit) hit = (base.metrics || []).find(item => normName(item.name) === normName(metric.name));
          if (hit && hit.metricKey) { metric.metricKey = hit.metricKey; changed = true; }
          else assign(metric);
        });
      });
    });
    if (changed) { try { save(); } catch (error) {} }
  }

  // 找出当前指标在对比年度表中对应的指标：手动绑定 > 稳定标识 > 原名 > 归一化名 > 同级顺序。
  function priorMetricFor(currentForm, metric, prior) {
    if (!metric || !prior) return null;
    const list = prior.metrics || [];
    if (metric.compareTo && metric.compareTo.formName === prior.name) {
      const bound = list.find(item => item.id === metric.compareTo.metricId);
      if (bound) return bound;
    }
    let hit = keyOf(metric) ? list.find(item => keyOf(item) === keyOf(metric)) : null;
    if (!hit) hit = list.find(item => item.name === metric.name);
    if (!hit) hit = list.find(item => normName(item.name) === normName(metric.name));
    if (!hit && metric.parent) {
      const parentNow = (currentForm.metrics || []).find(item => item.id === metric.parent);
      const parentOld = parentNow ? priorMetricFor(currentForm, parentNow, prior) : null;
      if (parentOld) {
        const nowSiblings = (currentForm.metrics || []).filter(item => item.parent === metric.parent && item.type !== 'sum');
        const oldSiblings = list.filter(item => item.parent === parentOld.id && item.type !== 'sum');
        const at = nowSiblings.indexOf(metric);
        if (at >= 0 && nowSiblings.length === oldSiblings.length) hit = oldSiblings[at];
      }
    }
    return hit || null;
  }

  function priorValue(currentForm, metric, record) {
    if (!year || !allowed('历史数据') || !record || !record.departmentId) return '—';
    const prior = priorFormFor(currentForm, year);
    if (!prior) return '—';
    const target = priorMetricFor(currentForm, metric, prior);
    if (!target) return '—';
    const found = historicalRows().find(v =>
      String(v.year) === String(year) && v.formName === prior.name &&
      String(v.departmentId || '') === String(record.departmentId || '') &&
      (v.metric === target.id || v.metricName === target.name)
    );
    return found && found.value !== '' && found.value != null ? esc(String(found.value)) : '—';
  }

  function priorSum(currentForm, sumId) {
    if (!year || !allowed('历史数据')) return '';
    const prior = priorFormFor(currentForm, year);
    if (!prior) return '';
    const leaves = [];
    const collect = metricId => (currentForm.metrics || []).filter(item => item.parent === metricId).forEach(item => {
      if (item.type === 'sum') collect(item.id); else leaves.push(item);
    });
    collect(sumId);
    let total = 0, any = false;
    leaves.forEach(metric => {
      db.records.filter(r => r.form === currentForm.id && r.metric === metric.id && eligible(r)).forEach(record => {
        const value = priorValue(currentForm, metric, record);
        if (value !== '—' && value !== '') {
          const number = Number(value);
          if (Number.isFinite(number)) { total += number; any = true; }
        }
      });
    });
    return any ? String(total) : '';
  }

  // 覆盖最终生效的 previous：支持稳定标识、改名与手动绑定。
  window.previous = function (metric, record) {
    return priorValue(form(), metric, record);
  };
  window.priorValue = priorValue;
  window.priorMetricFor = priorMetricFor;
  window.priorFormFor = priorFormFor;
  window.priorSum = priorSum;

  window.setPriorBinding = function (recordId, metricId) {
    const current = form(), record = db.records.find(item => item.id === recordId);
    if (!current || !record) return;
    const metric = (current.metrics || []).find(item => item.id === record.metric);
    const prior = priorFormFor(current, year);
    if (!metric || !prior) return;
    if (metricId) metric.compareTo = {formName: prior.name, year: String(year), metricId};
    else delete metric.compareTo;
    save('往年对应关系已更新');
    if (typeof closeRecordSheet === 'function') closeRecordSheet();
    render();
  };

  window.setPriorSumBinding = function (metricId, targetId) {
    const current = form();
    const metric = (current?.metrics || []).find(item => item.id === metricId);
    const prior = priorFormFor(current, year);
    if (!metric || !prior) return;
    if (targetId) metric.compareTo = {formName: prior.name, year: String(year), metricId: targetId};
    else delete metric.compareTo;
    save('往年对应关系已更新');
    if (typeof closeRecordSheet === 'function') closeRecordSheet();
    render();
  };

  function bindingSelectHtml(current, metric, prior, includeSum, onchange) {
    const items = (prior.metrics || []).filter(item => includeSum || item.type !== 'sum');
    const auto = priorMetricFor(current, metric, prior);
    const options = items.map(item =>
      '<option value="' + esc(item.id) + '"' + (item.id === auto?.id ? ' selected' : '') + '>' + esc(item.name) + '</option>'
    ).join('');
    return '<label class="wide"><span>往年对应指标 <em>改名或新增时手动指定</em></span>' +
      '<select onchange="' + onchange + '"><option value="">自动匹配</option>' + options + '</select></label>';
  }

  const oldOpenRecordSheet = window.openRecordSheet;
  window.openRecordSheet = function (recordId, mode) {
    if (typeof oldOpenRecordSheet === 'function') oldOpenRecordSheet(recordId, mode);
    const record = db.records.find(item => item.id === recordId), current = form();
    if (!record || !current || !year) return;
    const metric = (current.metrics || []).find(item => item.id === record.metric);
    const prior = priorFormFor(current, year);
    const grid = document.querySelector('#recordSheet .sheet-form-grid');
    if (!metric || !prior || !grid) return;
    grid.insertAdjacentHTML('beforeend', bindingSelectHtml(
      current, metric, prior, false, "setPriorBinding('" + esc(record.id) + "',this.value)"
    ));
  };

  const oldOpenMetricInfo = window.openMetricInfo;
  window.openMetricInfo = function (metricId) {
    if (typeof oldOpenMetricInfo === 'function') oldOpenMetricInfo(metricId);
    const current = form(), prior = priorFormFor(current, year);
    const metric = (current?.metrics || []).find(item => item.id === metricId);
    const grid = document.querySelector('#recordSheet .detail-list');
    if (!metric || !prior || !grid) return;
    grid.insertAdjacentHTML('beforeend', bindingSelectHtml(
      current, metric, prior, true, "setPriorSumBinding('" + esc(metric.id) + "',this.value)"
    ));
  };

  ensureCompareIdentity();
  if (user && page === '填报任务') render();
})();

/* 组织名称统一 + 文本型指标支持（最后加载，统一覆盖前序页面逻辑）。 */
(function () {
  const CAMPUS_DEPT = {
    '仙林馆': '仙林读者服务部',
    '鼓楼馆': '鼓楼分部',
    '浦口馆': '浦口分部',
    '苏州馆': '苏州分部'
  };
  const CAMPUS_SHORT = Object.keys(CAMPUS_DEPT);

  function canonicalDept(dept) {
    const name = String(dept || '').trim();
    return CAMPUS_DEPT[name] || name;
  }

  function canonicalPersonName(name) {
    let text = String(name || '');
    CAMPUS_SHORT.forEach(short => {
      const full = CAMPUS_DEPT[short];
      text = text.split('（' + short + '）').join('（' + full + '）').split('(' + short + ')').join('（' + full + '）');
      const campus = short.slice(0, 2);
      text = text.replace(new RegExp('^' + campus + '馆主任[（(]模拟[）)]$'), '部门主任（' + full + '）');
      text = text.replace(new RegExp('^' + campus + '馆填报馆员[（(]模拟[）)]$'), '填报馆员（' + full + '）');
    });
    return text;
  }

  function normalizeOrganization() {
    let changed = false;
    const fixDept = value => {
      const next = canonicalDept(value);
      if (next !== value) changed = true;
      return next;
    };
    if (Array.isArray(db.departments)) db.departments = db.departments.map(fixDept);
    if (Array.isArray(db.units)) db.units.forEach(unit => { unit.name = fixDept(unit.name); });
    if (Array.isArray(db.people)) db.people.forEach(person => {
      person.dept = fixDept(person.dept);
      const name = canonicalPersonName(person.name);
      if (name !== person.name) { person.name = name; changed = true; }
    });
    [db.records, db.archivedRecords].forEach(list => {
      if (!Array.isArray(list)) return;
      list.forEach(record => { record.dept = fixDept(record.dept); });
    });
    if (changed) { try { save(); } catch (error) {} }
    if (typeof directory === 'function') directory();
  }

  // 组织架构和用户管理显示真实配置名称；填报/审核列表仍保留短校区名。
  const compactBeforeOrgFix = window.compactCampusNames;
  window.compactCampusNames = function () {
    if (typeof page !== 'undefined' && (page === '组织架构' || page === '用户管理')) return;
    if (typeof compactBeforeOrgFix === 'function') return compactBeforeOrgFix();
  };

  const metricOf = record => {
    const target = typeof form === 'function' ? form() : null;
    return record && target ? (target.metrics || []).find(metric => metric.id === record.metric) : null;
  };
  const isTextMetric = metric => !!metric && metric.type === 'text';

  function addTextTypeOption(select, currentType) {
    if (!select) return;
    if (!Array.from(select.options || []).some(option => option.value === 'text')) {
      const option = document.createElement('option');
      option.value = 'text';
      option.textContent = '文本指标';
      select.append(option);
    }
    if (currentType) select.value = currentType;
  }

  function applyTypeOptions(bodySelector, metrics) {
    const list = typeof metrics === 'function' ? metrics() : metrics;
    document.querySelectorAll(bodySelector + ' tr').forEach(row => {
      const metric = (list || []).find(item => item.id === row.dataset.row);
      addTextTypeOption(row.querySelector('[data-field="type"]'), metric?.type);
    });
  }

  const editFormBeforeText = window.editForm;
  window.editForm = function (...args) {
    if (typeof editFormBeforeText === 'function') editFormBeforeText(...args);
    applyTypeOptions('#editableMetrics', () => form()?.metrics || []);
    const notice = document.querySelector('#content .notice');
    if (notice && !notice.textContent.includes('文本指标')) notice.textContent += ' 文本指标请选择“文本指标”，填报时可输入多行文字；文本指标不能作为求和项的子项。';
  };
  const editTemplateBeforeText = window.editTemplate;
  window.editTemplate = function (...args) {
    if (typeof editTemplateBeforeText === 'function') editTemplateBeforeText(...args);
    const template = db.templates.find(item => item.id === args[0]);
    applyTypeOptions('#templateRows', template?.metrics || []);
  };
  const appendMetricBeforeText = window.appendMetricRow;
  window.appendMetricRow = function (...args) {
    if (typeof appendMetricBeforeText === 'function') appendMetricBeforeText(...args);
    addTextTypeOption(document.querySelector('#editableMetrics tr:last-child [data-field="type"]'), 'normal');
  };
  const appendTemplateBeforeText = window.appendTemplateRow;
  window.appendTemplateRow = function (...args) {
    if (typeof appendTemplateBeforeText === 'function') appendTemplateBeforeText(...args);
    addTextTypeOption(document.querySelector('#templateRows tr:last-child [data-field="type"]'), 'normal');
  };

  const validateBeforeText = window.validateMetrics;
  window.validateMetrics = function (metrics) {
    if (typeof validateBeforeText === 'function') validateBeforeText(metrics);
    (metrics || []).forEach(metric => {
      if (isTextMetric(metric) && metric.parent) throw Error('文本指标“' + metric.name + '”不能作为求和指标的子项。');
    });
  };

  function replaceValueWithTextarea(input, id, labelText, placeholder, rows) {
    if (!input || input.tagName === 'TEXTAREA') return input;
    const label = input.closest('label');
    const heading = label?.querySelector('span');
    if (heading) heading.innerHTML = labelText;
    label?.classList.add('wide');
    const area = document.createElement('textarea');
    area.id = id;
    area.rows = rows;
    area.value = input.value;
    area.disabled = input.disabled;
    area.placeholder = placeholder;
    input.replaceWith(area);
    return area;
  }

  function patchSheetTextValue(recordId) {
    const record = db.records.find(item => item.id === recordId);
    if (!isTextMetric(metricOf(record))) return;
    const input = document.querySelector('#recordSheet #sheetValue');
    replaceValueWithTextarea(input, 'sheetValue', '指标内容 <em>选填</em>', '可填写长文本、获奖明细、情况说明等，支持换行', 6);
  }

  const openSheetBeforeText = window.openRecordSheet;
  window.openRecordSheet = function (recordId, mode) {
    if (typeof openSheetBeforeText === 'function') openSheetBeforeText(recordId, mode);
    patchSheetTextValue(recordId);
  };

  function patchDialogTextValue(recordId) {
    const record = db.records.find(item => item.id === recordId);
    if (!isTextMetric(metricOf(record))) return;
    const dialog = document.getElementById('fillDialog');
    replaceValueWithTextarea(dialog?.querySelector('#dialogValue'), 'dialogValue', '指标内容 <span class="optional">选填</span>', '可填写长文本、获奖明细、情况说明等，支持换行', 6);
    const instruction = dialog?.querySelector('.dialog-instruction');
    if (instruction) instruction.innerHTML = instruction.innerHTML.replace('所有数值默认非必填，可留空。', '所有内容默认非必填，可留空。');
  }

  const openDialogBeforeText = window.openFillDialog;
  window.openFillDialog = function (recordId) {
    if (typeof openDialogBeforeText === 'function') openDialogBeforeText(recordId);
    patchDialogTextValue(recordId);
  };

  function decorateTextMetricCells() {
    document.querySelectorAll('#content tr').forEach(row => {
      const opener = row.querySelector('[data-open-record]');
      if (!opener) return;
      const record = db.records.find(item => item.id === opener.dataset.openRecord);
      if (!isTextMetric(metricOf(record))) return;
      const cells = row.querySelectorAll('td');
      [4, 5].forEach(index => {
        if (!cells[index]) return;
        cells[index].classList.remove('number-cell');
        cells[index].classList.add('text-cell');
      });
    });
  }

  const renderBeforeTextDecorator = window.render;
  window.render = function (...args) {
    if (typeof renderBeforeTextDecorator === 'function') renderBeforeTextDecorator(...args);
    decorateTextMetricCells();
  };

  const reportValueBeforeText = window.reportValue;
  window.reportValue = function (item) {
    const [kind, key] = String(item?.item || '').split(':');
    const source = db.forms.find(formItem => formItem.id === item?.form);
    const metric = kind === 'metric' ? (source?.metrics || []).find(metricItem => metricItem.id === key) : null;
    if (metric?.type === 'text') {
      const values = db.records
        .filter(record => record.form === item.form && record.metric === key)
        .map(record => record.value)
        .filter(value => value != null && String(value).trim() !== '');
      return values.join('；');
    }
    return typeof reportValueBeforeText === 'function' ? reportValueBeforeText(item) : '';
  };

  const style = document.createElement('style');
  style.id = 'text-metric-style';
  style.textContent = '.text-cell{white-space:pre-wrap;word-break:break-word;max-width:420px;line-height:1.55;vertical-align:top}textarea#sheetValue,textarea#dialogValue{min-height:150px;resize:vertical;line-height:1.6;font-family:inherit;font-size:14px;padding:10px 12px;width:100%;box-sizing:border-box}';
  if (!document.getElementById(style.id)) document.head.append(style);

  // 模板编辑行补上“删除”，与填报表编辑保持一致；新增行未保存时可直接移除。
  let activeTemplateId = '';
  function addTemplateDeleteButton(row) {
    if (!row || row.querySelector('.template-metric-delete')) return;
    row.insertAdjacentHTML('beforeend', '<td><button type="button" class="red template-metric-delete" onclick="deleteTemplateMetricRow(' +
      JSON.stringify(row.dataset.row || '') + ')">删除</button></td>');
  }

  const editTemplateBeforeRowDelete = window.editTemplate;
  window.editTemplate = function (...args) {
    activeTemplateId = args[0] || activeTemplateId;
    if (typeof editTemplateBeforeRowDelete === 'function') editTemplateBeforeRowDelete(...args);
    const body = document.querySelector('#templateRows');
    if (!body) return;
    const head = body.closest('table')?.querySelector('thead tr');
    if (head && !head.dataset.templateDeleteHead) {
      head.insertAdjacentHTML('beforeend', '<th class="template-row-action">操作</th>');
      head.dataset.templateDeleteHead = '1';
    }
    [...body.rows].forEach(addTemplateDeleteButton);
  };

  const appendTemplateBeforeRowDelete = window.appendTemplateRow;
  window.appendTemplateRow = function (...args) {
    if (typeof appendTemplateBeforeRowDelete === 'function') appendTemplateBeforeRowDelete(...args);
    addTemplateDeleteButton(document.querySelector('#templateRows tr:last-child'));
  };

  window.deleteTemplateMetricRow = function (metricId) {
    const template = db.templates.find(item => item.id === activeTemplateId);
    const row = document.querySelector('#templateRows tr[data-row="' + metricId + '"]');
    const metric = template?.metrics.find(item => item.id === metricId);
    if (!template || !metric) { row?.remove(); return; }
    const descendants = new Set([metricId]);
    let changed = true;
    while (changed) {
      changed = false;
      template.metrics.forEach(item => {
        if (descendants.has(item.parent) && !descendants.has(item.id)) { descendants.add(item.id); changed = true; }
      });
    }
    const extra = descendants.size > 1 ? '及其 ' + (descendants.size - 1) + ' 个下级指标' : '';
    if (!confirm('确定删除模板指标“' + metric.name + '”' + extra + '吗？\n保存后立即生效，已经用它创建的填报表不受影响。')) return;
    template.metrics = template.metrics.filter(item => !descendants.has(item.id));
    (template.customFields || []).forEach(field => {
      field.metrics = (field.metrics || []).filter(id => !descendants.has(id));
    });
    try { logOperation('删除', '模板指标', metric.name, {templateId:template.id, metricId:metric.id}); }
    catch (error) { log('删除模板指标 ' + metric.name); }
    save('模板指标已删除');
    editTemplate(template.id);
  };

  normalizeOrganization();
  if (user && typeof render === 'function') render();
})();

/* 四项新增优化：部门批量多选、模板保存部门分配、上报表指标编号、上报表按校区取子指标（最后加载）。 */
(function () {
  /* ---------- 通用：一次勾选多个部门的面板 ---------- */
  function addTemplateDeptChoice(box, dept) {
    const item = document.createElement('div');
    item.className = 'department-item';
    const wrap = document.createElement('span');
    wrap.className = 'department-select-wrap';
    const select = document.createElement('select');
    select.dataset.tplDept = '1';
    select.setAttribute('aria-label', '填报部门');
    select.innerHTML = '<option value="">未分配</option>' + opts(depts.map(d => ({value:d,label:d})), dept || '');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'department-remove';
    remove.textContent = '×';
    remove.title = '移除此部门';
    remove.onclick = () => item.remove();
    const arrow = document.createElement('span');
    arrow.className = 'department-select-arrow';
    arrow.textContent = '▾';
    wrap.append(select, remove, arrow);
    item.append(wrap);
    box.append(item);
  }

  function openDeptBatchPicker(box, isTemplate) {
    const cell = box.parentElement;
    cell.querySelectorAll('.department-batch-panel').forEach(panel => panel.remove());
    const assigned = new Set([...box.querySelectorAll('select')].map(select => select.value).filter(Boolean));
    const panel = document.createElement('div');
    panel.className = 'department-batch-panel';
    const list = depts.map(dept =>
      '<label><input type="checkbox" value="' + esc(dept) + '"' + (assigned.has(dept) ? ' checked disabled' : '') +
      '><span>' + esc(dept) + '</span></label>').join('');
    panel.innerHTML = '<div class="dept-batch-title">勾选要添加的部门（可多选，已分配部门不可重复）</div>' +
      '<div class="dept-batch-list">' + list + '</div>' +
      '<div class="toolbar"><button type="button" data-batch="all">全选</button>' +
      '<button type="button" data-batch="none">清空</button>' +
      '<button type="button" class="primary" data-batch="ok">确定添加</button>' +
      '<button type="button" data-batch="close">取消</button></div>';
    cell.append(panel);
    panel.querySelector('[data-batch="all"]').onclick = () => panel.querySelectorAll('input:not(:disabled)').forEach(input => { input.checked = true; });
    panel.querySelector('[data-batch="none"]').onclick = () => panel.querySelectorAll('input:not(:disabled)').forEach(input => { input.checked = false; });
    panel.querySelector('[data-batch="close"]').onclick = () => panel.remove();
    panel.querySelector('[data-batch="ok"]').onclick = () => {
      const picked = [...panel.querySelectorAll('input:checked')].map(input => input.value);
      picked.forEach(dept => {
        if (isTemplate) {
          addTemplateDeptChoice(box, dept);
        } else {
          addDepartmentChoice(box);
          const last = box.lastElementChild?.querySelector('[data-assignment]');
          if (last) last.value = dept;
        }
      });
      panel.remove();
    };
  }

  /* ---------- 优化 1：填报表分配部门支持批量多选 ---------- */
  const prepareBeforeBatch = window.prepareMetricRow;
  window.prepareMetricRow = function (row, target, isForm) {
    if (typeof prepareBeforeBatch === 'function') prepareBeforeBatch(row, target, isForm);
    if (isForm) {
      const box = row.querySelector('.department-choices');
      const cell = box?.closest('td');
      if (!box || !cell) return;
      const single = [...cell.querySelectorAll('button')].find(button => button.textContent.trim() === '另加部门');
      if (single) {
        const batch = document.createElement('button');
        batch.type = 'button';
        batch.className = 'dept-batch-open';
        batch.textContent = '批量选择部门';
        batch.onclick = () => openDeptBatchPicker(box, false);
        single.replaceWith(batch);
      }
      return;
    }
    const metric = (target?.metrics || []).find(item => item.id === row.dataset.row);
    if (row.querySelector('[data-tpl-dept-cell]')) return;
    const cell = row.insertCell(-1);
    cell.dataset.tplDeptCell = '1';
    const box = document.createElement('div');
    box.className = 'department-choices';
    (metric?.depts || []).forEach(dept => addTemplateDeptChoice(box, dept));
    const batch = document.createElement('button');
    batch.type = 'button';
    batch.className = 'dept-batch-open';
    batch.textContent = '批量选择部门';
    batch.onclick = () => openDeptBatchPicker(box, true);
    cell.append(box, batch);
  };

  /* ---------- 优化 2：模板编辑保存部门分配列 ---------- */
  const editTemplateBeforeBatch = window.editTemplate;
  window.editTemplate = function (...args) {
    if (typeof editTemplateBeforeBatch === 'function') editTemplateBeforeBatch(...args);
    const head = document.querySelector('#templateRows')?.closest('table')?.querySelector('thead tr');
    if (head && !head.querySelector('[data-tpl-dept-head]')) {
      const th = document.createElement('th');
      th.dataset.tplDeptHead = '1';
      th.textContent = '填报部门';
      const action = [...head.children].find(item => item.textContent.trim() === '操作');
      if (action) head.insertBefore(th, action);
      else head.append(th);
    }
  };

  const saveTemplateTableBeforeDepts = window.saveTemplateTable;
  window.saveTemplateTable = function (templateId) {
    const picked = {};
    document.querySelectorAll('#templateRows tr').forEach(row => {
      picked[row.dataset.row] = [...row.querySelectorAll('select[data-tpl-dept]')].map(select => select.value).filter(Boolean);
    });
    if (typeof saveTemplateTableBeforeDepts === 'function') saveTemplateTableBeforeDepts(templateId);
    const template = db.templates.find(item => item.id === templateId);
    if (!template) return;
    template.metrics.forEach(metric => { metric.depts = picked[metric.id] || []; });
    save('模板部门分配已保存');
    editTemplate(templateId);
  };

  const saveTemplateBeforeDepts = window.saveTemplate;
  window.saveTemplate = function (formId) {
    const before = db.templates.length;
    if (typeof saveTemplateBeforeDepts === 'function') saveTemplateBeforeDepts(formId);
    if (db.templates.length <= before) return;
    const template = db.templates[db.templates.length - 1];
    template.metrics.forEach(metric => {
      metric.depts = [...new Set(db.records
        .filter(record => record.form === formId && record.metric === metric.id && record.dept)
        .map(record => record.dept))];
    });
    save('模板已包含部门分配');
  };

  const createFormInlineBeforeDepts = window.createFormInline;
  window.createFormInline = function (useTemplate) {
    const template = useTemplate ? db.templates.find(item => item.id === document.getElementById('newFormTemplate')?.value) : null;
    if (typeof createFormInlineBeforeDepts === 'function') createFormInlineBeforeDepts(useTemplate);
    if (!template) return;
    const target = db.forms.find(item => item.id === fid);
    if (!target) return;
    let added = 0;
    (template.metrics || []).forEach((old, index) => {
      const metric = target.metrics[index];
      if (!metric || metric.type === 'sum') return;
      (old.depts || []).forEach(dept => {
        if (!dept) return;
        if (db.records.some(record => record.form === target.id && record.metric === metric.id && record.dept === dept)) return;
        db.records.push(newAssignedTask(target, metric.id, dept));
        added++;
      });
    });
    if (added) {
      refreshFormStage(target, true);
      save('已按模板预分配部门任务');
      editForm();
    }
  };

  /* ---------- 优化 3 & 4：上报表指标编号 + 按校区带入子指标 ---------- */
  const reportDataItemsBeforeDept = window.reportDataItems;
  window.reportDataItems = function (formId) {
    const source = db.forms.find(item => item.id === formId);
    if (!source) return reportDataItemsBeforeDept(formId);
    const items = [];
    source.metrics.forEach(metric => {
      items.push({value: 'metric:' + metric.id, label: '指标 · ' + metric.name + '（全校区）'});
      const used = [...new Set(db.records
        .filter(record => record.form === formId && record.metric === metric.id && record.dept)
        .map(record => record.dept))].sort((a, b) => depts.indexOf(a) - depts.indexOf(b));
      used.forEach(dept => items.push({
        value: 'metric:' + metric.id + '@' + dept,
        label: '指标 · ' + metric.name + ' · ' + dept
      }));
    });
    getFields(source).forEach(field => items.push({value: 'field:' + field.id, label: '字段 · ' + field.name}));
    return items;
  };

  const reportSourceInfoBeforeDept = window.reportSourceInfo;
  window.reportSourceInfo = function (item) {
    const raw = String(item?.item || '');
    const at = raw.indexOf('@');
    const info = reportSourceInfoBeforeDept({...item, item: at < 0 ? raw : raw.slice(0, at)});
    if (at >= 0) info.item = info.item + ' · ' + raw.slice(at + 1);
    return info;
  };

  const reportValueBeforeDept = window.reportValue;
  window.reportValue = function (item) {
    const raw = String(item?.item || '');
    const at = raw.indexOf('@');
    if (at < 0) return reportValueBeforeDept(item);
    const key = raw.slice(0, at), dept = raw.slice(at + 1);
    const [kind, metricId] = key.split(':');
    const source = db.forms.find(item2 => item2.id === item?.form);
    if (!source || !dept) return '';
    const records = db.records.filter(record => record.form === source.id && record.dept === dept);
    if (kind === 'metric') {
      const metric = source.metrics.find(item2 => item2.id === metricId);
      if (!metric) return '';
      if (metric.type === 'sum') return sumMetric(source, metric.id, record => record.dept === dept);
      if (metric.type === 'text') {
        return records.filter(record => record.metric === metricId)
          .map(record => record.value).filter(value => value != null && String(value).trim() !== '').join('；');
      }
      return records.filter(record => record.metric === metricId)
        .reduce((total, record) => total + (Number(record.value) || 0), 0);
    }
    if (kind === 'field') {
      const values = records.map(record => record.customValues?.[metricId]).filter(value => value != null && value !== '');
      if (!values.length) return '';
      const numbers = values.map(value => Number(value));
      if (numbers.every(number => Number.isFinite(number))) return numbers.reduce((total, number) => total + number, 0);
      return [...new Set(values.map(String))].join('、');
    }
    return '';
  };

  window.reportEditorHtml = function (sheet) {
    const rows = sheet.metrics.map((item, index) => {
      const source = reportSourceInfo(item);
      const value = reportValue(item);
      const formOptions = '<option value="">请选择数据表</option>' + db.forms.map(form =>
        '<option value="' + esc(form.id) + '"' + (item.form === form.id ? ' selected' : '') + '>' +
        esc(String(form.year || '') + ' · ' + form.name) + '</option>').join('');
      const itemOptions = '<option value="">请选择数据项</option>' + reportDataItems(item.form).map(option =>
        '<option value="' + esc(option.value) + '"' + (item.item === option.value ? ' selected' : '') + '>' +
        esc(option.label) + '</option>').join('');
      return '<tr>' +
        '<td class="report-no">' + esc(item.no || (index + 1)) + '</td>' +
        '<td><input value="' + esc(item.name) + '" onchange="setReportMetric(\'' + esc(item.id) + '\',\'name\',this.value)"></td>' +
        '<td><select onchange="setReportMetric(\'' + esc(item.id) + '\',\'form\',this.value)">' + formOptions + '</select></td>' +
        '<td><select onchange="setReportMetric(\'' + esc(item.id) + '\',\'item\',this.value)">' + itemOptions + '</select></td>' +
        '<td class="report-auto">' + esc(value === '' ? '—' : value) + '</td>' +
        '<td><button class="red" onclick="removeReportMetric(\'' + esc(item.id) + '\')">删除</button></td>' +
        '</tr>';
    }).join('') || '<tr><td colspan="6" class="report-empty">暂无指标，请点击“添加指标”。</td></tr>';
    return '<section class="report-editor">' +
      '<div class="toolbar space"><div><h2>' + esc(sheet.name) + ' · ' + esc(sheet.year) + '</h2>' +
      '<p>关联数据表和数据项后，系统会自动汇总当前数值。选择带“· 部门”的数据项可只带入该校区/部门的数据；求和指标按子指标汇总，普通指标按各部门数值求和，自定义字段为数字时求和、文字时合并显示。</p></div>' +
      '<button class="primary" onclick="addReportMetric()">添加指标</button><button onclick="renameReportSheet()">重命名</button><button class="red" onclick="deleteReportSheet()">删除本表</button></div>' +
      '<table class="report-grid"><thead><tr><th>指标编号</th><th>指标名称</th><th>关联数据表</th><th>关联数据项</th><th>自动填入值</th><th>操作</th></tr></thead><tbody>' +
      rows + '</tbody></table></section>';
  };

  const addReportMetricBeforeNo = window.addReportMetric;
  window.addReportMetric = function () {
    const sheet = currentReportSheet();
    const next = sheet ? sheet.metrics.length + 1 : 1;
    if (typeof addReportMetricBeforeNo === 'function') addReportMetricBeforeNo();
    const current = currentReportSheet();
    if (current?.metrics.length && !current.metrics[current.metrics.length - 1].no) {
      current.metrics[current.metrics.length - 1].no = next;
      save();
    }
  };

  const removeReportMetricBeforeNo = window.removeReportMetric;
  window.removeReportMetric = function (metricId) {
    if (typeof removeReportMetricBeforeNo === 'function') removeReportMetricBeforeNo(metricId);
    const sheet = currentReportSheet();
    if (!sheet) return;
    sheet.metrics.forEach((metric, index) => { metric.no = index + 1; });
    save();
  };

  window.exportReportSheet = function () {
    const sheet = currentReportSheet();
    if (!sheet) return alert('请先选择数据上报表。');
    if (!sheet.metrics.length) return alert('请先添加指标再导出。');
    const table = [['指标编号', '指标名称', '关联数据表', '关联数据项', '自动填入值']];
    sheet.metrics.forEach((item, index) => {
      const source = reportSourceInfo(item);
      const value = reportValue(item);
      table.push([item.no || (index + 1), item.name, source.form, source.item, value === '' ? '' : finalNumericValue(value)]);
    });
    try {
      const workbook = makeFinalWorkbook(table);
      if (download('数据上报表_' + sheet.name + '_' + stamp() + '.xlsx', workbook, finalWorkbookType)) {
        logOperation('导出', '数据上报表', sheet.name, {reportSheetId: sheet.id, count: sheet.metrics.length});
        save();
      }
    } catch (error) { alert('导出失败：' + error.message); }
  };

  const style = document.createElement('style');
  style.id = 'batch-dept-report-style';
  style.textContent = '.dept-batch-open{margin-top:2px;font-size:12px;min-height:28px;padding:3px 8px}' +
    '.department-batch-panel{position:relative;margin-top:6px;padding:10px;border:1px solid #d6e3ef;border-radius:8px;background:#fbfdff;max-width:280px}' +
    '.dept-batch-title{font-size:12px;color:#5c7187;margin-bottom:6px}' +
    '.dept-batch-list{max-height:150px;overflow:auto;display:grid;gap:2px;margin-bottom:6px}' +
    '.dept-batch-list label{display:flex;align-items:center;gap:6px;font-size:13px}.dept-batch-list label input{margin:0}' +
    '.department-batch-panel .toolbar{margin:0;gap:4px}.department-batch-panel .toolbar button{min-height:26px;padding:2px 7px;font-size:12px}' +
    '.report-no{white-space:nowrap;color:#536b80;font-variant-numeric:tabular-nums}';
  if (!document.getElementById(style.id)) document.head.append(style);
})();

/* 界面细节优化：提示精简、保存状态、居中对齐、上报表提示、审核勾选（最后加载）。 */
(function () {
  const style = document.createElement('style');
  style.id = 'ui-detail-fix-style';
  style.textContent =
    'th,td{vertical-align:middle}' +
    '#editableMetrics td,#templateRows td{vertical-align:middle}' +
    '.panel{padding:14px 16px}' +
    '.panel h1{font-size:20px;margin-bottom:6px}' +
    '.toolbar{margin:8px 0}' +
    '.table th,.table td{padding:7px 9px}' +
    '.directory fieldset,.assignBox{padding:9px 11px;margin:8px 0}' +
    '.directory label{margin:3px 12px 3px 0;font-size:13px}' +
    '.directory input[type=checkbox]{width:14px;height:14px;min-height:0}' +
    '.directory fieldset>label{font-size:13px;margin-bottom:3px}' +
    '.directory fieldset>div{margin-top:3px}' +
    '.directory input:not([type=checkbox]),.directory select{padding:5px 7px;font-size:13px;min-height:28px}' +
    '.directory button,.assignBox button{min-height:28px;padding:4px 10px;font-size:13px}' +
    '.assignBox .toolbar{margin:6px 0}' +
    '.assignBox p{margin:4px 0}' +
    '.directory table{margin-top:10px}' +
    '.custom-fields-editor{margin:10px 0;padding:9px 11px}' +
    '.custom-field-card{padding:9px 11px;margin:8px 0}' +
    '.custom-config-grid{gap:6px 8px}' +
    '.custom-config-grid label{margin-bottom:5px}' +
    '.sheet-section{padding:14px 16px;margin-bottom:10px}' +
    '.sheet-form-grid{gap:10px 14px}' +
    '.sheet-body{padding:18px 22px}';
  if (!document.getElementById(style.id)) document.head.append(style);

  const editFormBeforeNotice = window.editForm;
  window.editForm = function (...args) {
    const result = typeof editFormBeforeNotice === 'function' ? editFormBeforeNotice.apply(this, args) : undefined;
    document.querySelectorAll('#content .notice').forEach(node => {
      const text = node.textContent || '';
      if (text.includes('分别选择每条部门分配') || text.includes('文本指标请选择')) node.remove();
    });
    return result;
  };

  function editorStillOpen() {
    return typeof editorInputs === 'function' && !!document.getElementById('customFieldRows');
  }
  function acceptEditorNow() {
    if (!editorStillOpen()) return;
    try { savedEditorInputs = editorInputs(); } catch (error) {}
    if (typeof acceptSheetChanges === 'function') acceptSheetChanges();
  }
  function dbSignature() {
    try {
      return JSON.stringify({
        forms: db.forms, templates: db.templates, records: db.records,
        logCount: (db.log || []).length
      });
    } catch (error) { return ''; }
  }

  const saveTableEditsBeforeAccept = window.saveTableEdits;
  window.saveTableEdits = function (...args) {
    const before = dbSignature();
    const result = typeof saveTableEditsBeforeAccept === 'function'
      ? saveTableEditsBeforeAccept.apply(this, args) : undefined;
    if (dbSignature() !== before) acceptEditorNow();
    return result;
  };

  const saveTemplateTableBeforeAccept = window.saveTemplateTable;
  window.saveTemplateTable = function (...args) {
    const before = dbSignature();
    const result = typeof saveTemplateTableBeforeAccept === 'function'
      ? saveTemplateTableBeforeAccept.apply(this, args) : undefined;
    if (dbSignature() !== before) acceptEditorNow();
    return result;
  };

  const confirmCustomFieldBeforeAccept = window.confirmCustomField;
  window.confirmCustomField = function (...args) {
    const before = dbSignature();
    const result = typeof confirmCustomFieldBeforeAccept === 'function'
      ? confirmCustomFieldBeforeAccept.apply(this, args) : undefined;
    if (dbSignature() !== before) acceptEditorNow();
    return result;
  };

  const mountSelectionBeforeReview = window.mountRecordSelection;
  window.mountRecordSelection = function (table) {
    if (page === '审核中心' && table) {
      table.querySelectorAll('input.recCheck').forEach(box => {
        box.disabled = false;
        const cell = box.closest('td');
        if (cell) cell.removeAttribute('title');
      });
      const all = table.querySelector('thead .check-col input');
      if (all) all.disabled = false;
    }
    if (typeof mountSelectionBeforeReview === 'function') mountSelectionBeforeReview(table);
  };

  const reportPageBeforeTitle = window.reportPage;
  window.reportPage = function (...args) {
    const result = typeof reportPageBeforeTitle === 'function'
      ? reportPageBeforeTitle.apply(this, args) : undefined;
    document.querySelectorAll('#content .report-editor select').forEach(select => {
      const handler = select.getAttribute('onchange') || '';
      select.title = handler.includes(",'form',") ? '选择关联数据表' : '选择具体数据项，可按指标或部门筛选';
    });
    return result;
  };
})();
