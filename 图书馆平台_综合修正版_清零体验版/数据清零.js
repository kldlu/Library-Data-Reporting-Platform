/* 清零体验版：首次打开清空历史数据，仅保留超级管理员账号；部门配置保留，由管理员自行配置身份与权限。 */
(function () {
  const CLEAR_KEY = 'nju_library_clean_tour_v1';
  const SEED_KEY = 'nju_library_example_seed_v1';
  const REPORT_KEY = 'library_report_sheet_v1';
  const BOARD_KEY = 'library_board_show_v1';
  const TAB_KEY = 'library_tab_session_v1';

  function rootOnlyPeople() {
    return [{id: 'root', name: '超级管理员', dept: '', roles: ['超级管理员']}];
  }

  function emptyDb() {
    return {forms: [], templates: [], records: [], log: [], archivedRecords: [], versions: [], reportSheets: [], reportSheetTemplates: [], people: rootOnlyPeople()};
  }

  function clearData() {
    try {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(REPORT_KEY);
      localStorage.removeItem(BOARD_KEY);
      sessionStorage.removeItem(TAB_KEY);
      // 阻止示例数据脚本再次写入演示表单，保持纯净空数据。
      localStorage.setItem(SEED_KEY, '1');
      localStorage.setItem(CLEAR_KEY, '1');
      localStorage.setItem(KEY, JSON.stringify(emptyDb()));
    } catch (error) {}
  }

  function applyCleanState() {
    clearData();
    db = emptyDb();
    // 组织与权限.js 先于本脚本执行，已把默认账号写入全局 users 和登录下拉框；此处重建为仅 root。
    try {
      if (typeof users !== 'undefined' && Array.isArray(users)) users.splice(0, users.length, ...db.people);
      if (typeof directory === 'function') directory();
    } catch (error) {}
  }

  // 首次打开或标记丢失时自动清零一次，避免旧数据干扰完整体验。
  let firstOpen = true;
  try { firstOpen = localStorage.getItem(CLEAR_KEY) !== '1'; } catch (error) {}
  if (firstOpen) applyCleanState();

  window.resetCleanTour = function () {
    if (!confirm('确定清空全部填报数据、模板、上报表和操作记录吗？\n账号只保留超级管理员，部门配置会保留，此操作用于重新体验完整流程。')) return;
    applyCleanState();
    try { save(); } catch (error) {}
    alert('数据已清零，账号只剩超级管理员，页面即将刷新。');
    location.reload();
  };

  const beforeRender = window.render;
  window.render = function (...args) {
    if (typeof beforeRender === 'function') beforeRender(...args);
    if (!user || role !== '超级管理员' || page !== '历史数据') return;
    const toolbar = document.querySelector('#content .toolbar');
    if (!toolbar || document.getElementById('cleanTourReset')) return;
    const button = document.createElement('button');
    button.id = 'cleanTourReset';
    button.className = 'red';
    button.textContent = '数据清零（重新体验）';
    button.onclick = () => window.resetCleanTour();
    toolbar.append(button);
  };
})();
