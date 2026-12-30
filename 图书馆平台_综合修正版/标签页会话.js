/* Keep the simulated identity and working location in this browser tab. */
const tabSessionKey = 'library.tabSession.v1';
const tabPages = new Set(['首页','填报任务','数据看板','历史数据','填报表管理','审核中心']);
const formPages = new Set(['数据上报表','填报任务','历史数据','审核中心']);
const adminPages = new Set(['填报表管理','审核中心']);
const leaveWarning = '当前有未保存的修改。取消可返回暂存或保存，确定将放弃本次未保存的修改。';
let editorLocation = null;
let savedEditorInputs = null;
let savedSheetInputs = null;

function editorInputs() {
  const editor = document.getElementById('customFieldRows');
  if (!editor) return null;
  const ids = [...document.querySelectorAll('#editableMetrics tr,#templateRows tr')].map(item => item.dataset.row);
  const controls = [...document.querySelectorAll('#content .panel input,#content .panel select,#content .panel textarea')]
    .filter(control => !editor.contains(control));
  return {
    indicators:JSON.stringify([ids, controlValues(controls)]),
    fields:[...editor.querySelectorAll('[data-custom-id]')].map(fieldEditorInputs)
  };
}

function fieldEditorInputs(row) {
  return [row.dataset.customId, JSON.stringify(controlValues(row.querySelectorAll('input,select,textarea')))];
}

function markFieldConfirmed(row) {
  if (!savedEditorInputs) return;
  const state = fieldEditorInputs(row);
  const fields = savedEditorInputs.fields;
  const index = fields.findIndex(entry => entry[0] === state[0]);
  if (index < 0) fields.push(state);
  else fields[index] = state;
}

function controlValues(controls) {
  return [...controls].map(input => {
    if (input.type === 'checkbox' || input.type === 'radio') return input.checked;
    if (input.multiple) return [...input.selectedOptions].map(option => option.value);
    return [input.value, !!input.validity?.badInput];
  });
}

function sheetInputs() {
  const sheet = document.getElementById('recordSheet');
  if (!sheet) return null;
  return JSON.stringify(controlValues(sheet.querySelectorAll('.sheet-form-grid input:enabled,.sheet-form-grid textarea:enabled,.sheet-form-grid select:enabled')));
}

function hasUnsavedWork() {
  const currentEditor = editorInputs(), currentSheet = sheetInputs();
  return (savedEditorInputs !== null && currentEditor !== null &&
    JSON.stringify(currentEditor) !== JSON.stringify(savedEditorInputs)) ||
    (savedSheetInputs !== null && currentSheet !== null && currentSheet !== savedSheetInputs);
}

function canLeaveWork() {
  return !hasUnsavedWork() || confirm(leaveWarning);
}

window.addEventListener('beforeunload', event => {
  if (!hasUnsavedWork()) return;
  event.preventDefault();
  event.returnValue = '';
});

function persistTabLocation() {
  if (!user) return;
  try {
    sessionStorage.setItem(tabSessionKey, JSON.stringify({
      accountId:user.id, role, page, formId:fid, editor:editorLocation,
      year, boardYear, boardDept, boardCat
    }));
  } catch (error) { console.warn('无法保存当前标签页的位置。', error); }
}

function clearTabLocation() {
  try { sessionStorage.removeItem(tabSessionKey); } catch {}
}

function clearEditorLocation() {
  editorLocation = null;
  savedEditorInputs = null;
}

const renderWithoutTabSession = render;
render = function () {
  clearEditorLocation();
  renderWithoutTabSession();
  const selector = document.querySelector('#who select');
  if (user && selector) {
    selector.removeAttribute('onchange');
    selector.addEventListener('change', () => {
      const nextRole = selector.value;
      if (!user.roles.includes(nextRole) || !canLeaveWork()) {
        selector.value = role;
        return;
      }
      role = nextRole;boardYear=null;boardDept='';boardCat='';
      page = '首页';
      fid = '';
      year = '';
      if (!admin()) boardDept = '';
      acceptSheetChanges();
      tabCloseRecordSheet();
      render();
    });
  }
  persistTabLocation();
};

const tabEditForm = editForm, tabEditTemplate = editTemplate;
editForm = function () {
  tabEditForm();
  if (!allowed('填报表管理') || !form() || !document.getElementById('editableMetrics')) return;
  editorLocation = {kind:'form', id:fid};
  savedEditorInputs = editorInputs();
  persistTabLocation();
};
editTemplate = function (templateId) {
  tabEditTemplate(templateId);
  if (!admin() || !db.templates.some(template => template.id === templateId) || !document.getElementById('templateRows')) return;
  editorLocation = {kind:'template', id:templateId};
  savedEditorInputs = editorInputs();
  persistTabLocation();
};

const tabManage = manage;
manage = function () {
  if (!canLeaveWork()) return;
  clearEditorLocation();
  tabManage();
  persistTabLocation();
};

const tabOpenRecordSheet = openRecordSheet, tabCloseRecordSheet = closeRecordSheet;
openRecordSheet = function (recordId, mode) {
  if (!canLeaveWork()) return;
  savedSheetInputs = null;
  tabOpenRecordSheet(recordId, mode);
  savedSheetInputs = sheetInputs();
};
closeRecordSheet = function () {
  const current = sheetInputs();
  if (savedSheetInputs !== null && current !== null && current !== savedSheetInputs && !confirm(leaveWarning)) return;
  savedSheetInputs = null;
  tabCloseRecordSheet();
};

function acceptSheetChanges() {
  savedSheetInputs = null;
}

const tabSetPage = setPage;
setPage = function (nextPage) {
  if (!canLeaveWork()) return;
  acceptSheetChanges();
  tabCloseRecordSheet();
  tabSetPage(nextPage);
};

const tabLogin = login, tabLogout = logout;
login = function () {
  if (!users.some(account => !account.disabled && account.roles.length && account.id === $('#loginUser').value)) return;
  page = '首页';
  fid = '';
  year = '';
  boardYear = null;
  boardDept = '';
  boardCat = '';
  clearEditorLocation();
  tabLogin();
};
logout = function () {
  if (!canLeaveWork()) return;
  clearTabLocation();
  clearEditorLocation();
  acceptSheetChanges();
  tabCloseRecordSheet();
  tabLogout();
};

// Guard the existing inline change handlers before they replace the current view.
document.addEventListener('change', event => {
  const select = event.target;
  if (!select.matches('select[onchange]')) return;
  const handler = select.getAttribute('onchange');
  const previousByTarget = {role, fid, year, boardYear, boardDept, boardCat};
  const target = handler.split('=')[0].trim();
  if (!Object.hasOwn(previousByTarget,target) || !handler.includes('render()')) return;
  if (!canLeaveWork()) {
    select.value = previousByTarget[target] ?? '';
    event.stopImmediatePropagation();
    return;
  }
  acceptSheetChanges();
  tabCloseRecordSheet();
}, true);

function restoreTabLocation() {
  let state;
  try { state = JSON.parse(sessionStorage.getItem(tabSessionKey)); }
  catch { return; }
  if (!state || typeof state !== 'object') return; if(state.role==='馆员')state.role=STAFF;
  const account = users.find(item => item.id === state.accountId);
  if (!account || account.disabled || !account.roles.includes(state.role)) { clearTabLocation(); return; }

  user = account;
  role = state.role;
  $('#loginUser').value = account.id;
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');

  const canOpenPage=pagesFor().includes(state.page);
  const target = db.forms.find(item => item.id === state.formId);
  const formIsVisible = !!target && (admin() || db.records.some(record => record.form === target.id && (state.page==="历史数据"?historicalEligible(record):eligible(record))));
  const editor = state.editor;
  const validEditor = !editor || (admin() && state.page === '填报表管理' &&
    ((editor.kind === 'form' && formIsVisible && editor.id === target.id) ||
     (editor.kind === 'template' && db.templates.some(item => item.id === editor.id))));
  const lostPlace = !canOpenPage || !validEditor || (state.page!=='历史数据' && formPages.has(state.page) && !!state.formId && !formIsVisible);
  page = lostPlace ? '首页' : state.page;
  fid = formIsVisible ? target.id : '';
  year = typeof state.year === 'string' ? state.year : '';
  boardYear = typeof state.boardYear === 'string' ? state.boardYear : null;
  boardDept = admin() && db.records.some(record => record.dept === state.boardDept) ? state.boardDept : '';
  boardCat = CATEGORIES.includes(state.boardCat) ? state.boardCat : '';
  render();
  if (lostPlace) showPageNotice('原工作位置已不可用，已返回可访问页面。');
  else if (editor?.kind === 'form') editForm();
  else if (editor?.kind === 'template') editTemplate(editor.id);
}


