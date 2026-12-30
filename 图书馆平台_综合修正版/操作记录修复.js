/* 统一操作记录：正文只写动作与对象，名称和上下文在操作时保存快照。 */
function operationRecordLabel(record) {
  const target = db.forms.find(item => item.id === record.form);
  return target?.metrics.find(item => item.id === record.metric)?.name || record.metricName || '原指标已删除或不可用';
}

function operationDetail(operation) {
  let text = operation.action + operation.type + (operation.name ? ' ' + operation.name : '');
  if (operation.assigneeName) text += ' → ' + operation.assigneeName;
  if (operation.targetDept) text += ' → ' + operation.targetDept;
  if (operation.reason) text += '（原因：' + operation.reason + '）';
  return text;
}

function logOperation(action, type, name, context = {}) {
  const operation = {...context, action, type, name:String(name ?? '')};
  log(operationDetail(operation), {operation});
}

function logRecords(action, records, context = {}) {
  // unshift 写入时倒序遍历，使一次批量操作的指标仍按表格顺序显示。
  for (const record of [...records].reverse()) {
    const target = db.forms.find(item => item.id === record.form);
    logOperation(action, '指标', operationRecordLabel(record), {
      recordId:record.id, metricId:record.metric, formId:record.form,
      formName:target?.name || record.formName || '', year:target?.year || record.year || '',
      dept:record.dept, ...context
    });
  }
}

function legacyOperationMetricName(metricId) {
  const names = new Set();
  for (const target of db.forms) {
    for (const metric of target.metrics || []) if (metric.id === metricId && metric.name) names.add(metric.name);
  }
  if (!names.size) {
    for (const record of db.archivedRecords || []) {
      if (record.metric === metricId && record.metricName) names.add(record.metricName);
    }
  }
  return names.size === 1 ? [...names][0] :
    (names.size ? '原指标名称无法唯一确定' : '原指标已删除或不可用');
}

function compactLegacyMetricLabel(label) {
  const parts = label.split(' · ');
  // 兼容上一修复版的“指标 · 部门 · 年度 · 表名”，保留指标名称中的分隔符。
  if (parts.length >= 3 && /^\d{4}(?:[-/—]\d{4})?$/.test(parts[parts.length - 2])) {
    parts.splice(-2);
    if (parts.length > 1 && depts.includes(parts[parts.length - 1])) parts.pop();
  }
  return parts.join(' · ');
}

function operationLogDetail(detail) {
  const text = String(detail ?? '').trim();
  const fill = /^(填报并提交|填报暂存|代填并提交|代填暂存)(指标)?[\s：:]+(.+)$/.exec(text);
  if (fill) {
    const actions = {填报并提交:'提交', 填报暂存:'暂存', 代填并提交:'代填提交', 代填暂存:'代填暂存'};
    const name = !fill[2] && /^[a-z0-9]+$/.test(fill[3]) ? legacyOperationMetricName(fill[3]) : compactLegacyMetricLabel(fill[3]);
    return actions[fill[1]] + '指标 ' + name;
  }
  return text.replace(/^(提交|暂存)指标[：:]\s*/, '$1指标 ')
    .replace(/^(表内编辑并保存|保存填报表配置)\s*/, '保存填报表 ')
    .replace(/^表内修改模板\s*/, '保存模板 ')
    .replace(/^(删除填报表 .+)（\d+条记录）$/, '$1')
    .replace(/^(提交复审|撤回复审)$/, '$1指标（旧记录未保存指标名称）')
    .replace(/^退回非本部门指标$/, '退回管理员指标（旧记录未保存指标名称）')
    .replace(/^代填数据[，,]提供人\s*(.*)$/, '代填提交指标（旧记录未保存指标名称）')
    .replace(/^分配 (.+) (\d+)\s*项$/, '分配指标 $2 项 → $1（旧记录未保存指标名称）')
    .replace(/^(生成正式 Excel 表格|导出正式表格)$/, '导出正式表格（旧记录未保存表名）')
    .replace(/^(生成|导出)分析报表$/, '导出分析报表')
    .replace(/^(生成|导出)分析报告框架\s*/, '导出分析报告框架 ');
}

function operationTimeSecond(value) {
  const time = Date.parse(String(value ?? ''));
  return Number.isNaN(time) ? null : Math.floor(time / 1000);
}

function recoverOperationEvents(entry, count, actions, recipient) {
  const second = operationTimeSecond(entry.time);
  if (second === null) return [];
  const found = new Map();
  for (const record of [...db.records, ...(db.archivedRecords || [])]) {
    for (const event of record.events || []) {
      if (event.by !== entry.by || operationTimeSecond(event.time) !== second || !actions.includes(event.action) ||
          (recipient && event.detail !== recipient)) continue;
      const key = JSON.stringify([record.id, event.time, event.by, event.action, event.detail]);
      found.set(key, {record, event});
    }
  }
  // 同秒存在多次操作而无法确定归属时，不猜测指标。
  return found.size === count ? [...found.values()] : [];
}

function operationEntryDetails(entry) {
  if (entry.operation) return [operationDetail(entry.operation)];
  const text = String(entry.detail ?? '').trim();
  const batch = /^(审核处理|审核通过|退回|提交|暂存)\s*(\d+)\s*项$/.exec(text);
  if (batch) {
    const actions = {审核处理:['初审通过','复审通过','退回修改'], 审核通过:['初审通过','复审通过'],
      退回:['退回修改'], 提交:['填报并提交'], 暂存:['填报暂存']};
    const found = recoverOperationEvents(entry, Number(batch[2]), actions[batch[1]]);
    if (!found.length) return [batch[1] + ' ' + batch[2] + ' 项（旧记录未保存指标名称）'];
    return found.map(({record, event}) => {
      const action = {初审通过:'初审通过',复审通过:'复审通过',退回修改:'退回',填报并提交:'提交',填报暂存:'暂存'}[event.action];
      return operationDetail({action, type:'指标', name:event.metricName || operationRecordLabel(record),
        reason:event.action === '退回修改' ? event.detail : ''});
    });
  }
  const assign = /^(?:分配填报给\s*|分配\s+)(.+?)(?:\s+填报)?$/.exec(text);
  if (assign) {
    const found = recoverOperationEvents(entry, 1, ['馆员分配'], assign[1]);
    return [operationDetail({action:'分配',type:'指标',
      name:found.length ? (found[0].event.metricName || operationRecordLabel(found[0].record)) : '（旧记录未保存指标名称）',
      assigneeName:assign[1]})];
  }
  return [operationLogDetail(text)];
}

function renderOperationLog() {
  const rows = db.log.flatMap(entry => operationEntryDetails(entry).map(detail =>
    '<tr><td data-label="时间">' + esc(entry.time) + '</td><td data-label="操作人">' + esc(entry.by) +
    '</td><td data-label="操作内容">' + esc(String(detail).replaceAll("\u6307\u6d3e","分配")) + '</td></tr>')).join('');
  return '<div class="operation-log-wrapper"><table class="operation-log-table" aria-label="操作记录">' +
    '<thead><tr><th scope="col">时间</th><th scope="col">操作人</th><th scope="col">操作内容</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="3">暂无记录</td></tr>') + '</tbody></table></div>';
}
