/* 单项复审资格独立保存；表阶段只汇总，不再控制其他指标的复审权限。 */
function isPendingFinal(record) {
  return record.status === '初审通过' && record.reviewPending === true;
}

function canFillRecord(record, proxyMode = false) {
  if (!record || !user || !eligible(record) || !editableStatuses.includes(record.status) || record.reviewPending) return false;
  if (proxyMode) return page === '审核中心' && reviewer() === '初审管理员';
  if (page !== '填报任务' || !allowed('数据填报')) return false;
  if(role===ROOT)return true; if (role === '部门主任') return record.dept === user.dept;
  return role === '填报馆员' && record.assignee === user.id;
}

function unsubmittedReviewRecords(target) {
  return recordsFor(target).filter(record => record.status !== '复审通过' && !isPendingFinal(record));
}

function canSubmitFinal(target) {
  if (!target || unassignedMetrics(target).length) return false;
  const batch = unsubmittedReviewRecords(target);
  return batch.length > 0 && batch.every(record => record.status === '初审通过');
}

function updateReviewButtons() {
  if (page !== '审核中心') return;
  const current = form(), chosen = selected();
  for (const button of document.querySelectorAll('[data-review-action]')) {
    const action = button.dataset.reviewAction;
    const candidates = action === 'all' ? rows() : chosen;
    button.disabled = !candidates.some(record => reviewAllowed(record, action === 'all' ? 'approve' : action, current?.stage));
    button.title = button.disabled ? (action === 'all' ? '当前没有待审核指标' : '请勾选可执行此操作的指标') : '';
  }
}

function reviewWorkflowMessage(target) {
  if (!target) return '请先选择填报表。';
  const records = recordsFor(target);
  const waiting = records.filter(isPendingFinal).length;
  const corrections = records.filter(record => ['退回修改','退回管理员','待初审','待填报'].includes(record.status)).length;
  if (reviewer() === '复审管理员') return '可继续复审 ' + waiting + ' 项。已通过项需要更正时，勾选后使用“退回选中项”。' +
    (corrections ? '另有 ' + corrections + ' 项需由负责人填报、初审并重新提交复审。' : '');
  return '已提交复审 ' + waiting + ' 项。退回项由原负责人修改，重新初审后点击“统一提交复审”；其他指标可继续复审。';
}

function initializeReviewWorkflow(target) {
  if (target.reviewWorkflowVersion === 1) return false;
  const records = recordsFor(target);
  const reviewed = target.roundReviewed || records.some(record => record.status === '复审通过');
  for (const record of records) {
    if (typeof record.reviewPending === 'boolean') continue;
    let submitted = target.stage === '待复审';
    if (!submitted && reviewed && record.status === '初审通过') {
      // 旧版退回会把整表改成填报中。仅恢复有复审历史的原待审项，修正后重新初审的项仍须提交。
      const latestEdit = Math.max(0, ...(record.events || []).filter(event =>
        ['退回修改','初审通过','复审退回','重新开启'].includes(event.action)).map(event => Date.parse(event.time) || 0));
      const submittedAt = Math.max(0, ...db.log.filter(entry => entry.operation?.recordId === record.id &&
        entry.operation.action === '提交复审').map(entry => Date.parse(entry.time) || 0),
        ...(record.events || []).filter(event => event.action === '提交复审').map(event => Date.parse(event.time) || 0));
      const corrected = (record.events || []).some(event => ['退回修改','复审退回','重新开启'].includes(event.action));
      submitted = (submittedAt > 0 && submittedAt >= latestEdit) || !corrected;
    }
    record.reviewPending = submitted && record.status === '初审通过';
  }
  target.reviewWorkflowVersion = 1;
  if (reviewed) target.roundReviewed = true;
  refreshFormStage(target, false);
  return true;
}

const renderBeforeReviewWorkflow = render;
render = function () {
  let migrated = false;
  for (const target of db.forms) migrated = initializeReviewWorkflow(target) || migrated;
  if (migrated) {
    try { save(); }
    catch (error) { console.warn('审核流转兼容信息未能保存。', error); }
  }
  renderBeforeReviewWorkflow();
};
