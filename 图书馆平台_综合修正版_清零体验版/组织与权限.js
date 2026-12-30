// 组织、账号和模块授权。业务角色分别授权，切换时不叠加权限。
const ROOT='超级管理员', FIRST='初审管理员', LAST='复审管理员', HEAD='部门主任', STAFF='填报馆员';
const defaults={
 [HEAD]:['数据填报','任务分配','历史数据'],[STAFF]:['数据填报','历史数据'],
 [FIRST]:['审核中心·初审','填报表管理','数据上报表','数据看板','历史数据'],
 [LAST]:['审核中心·复审','填报表管理','数据上报表','数据看板','历史数据']
};
const basePeople=structuredClone(users),baseDepts=[...depts];
function directory(persist=true){
 const root={id:'root',name:ROOT,dept:'',roles:[ROOT]};
 db.people??=[root,...structuredClone(basePeople)];
 if(!db.people.some(u=>u.id==='root'))db.people.unshift(root);
 db.departments??=[...new Set([...baseDepts,...db.records.map(r=>r.dept).filter(Boolean)])];
 users.splice(0,users.length,...db.people);
 depts.splice(0,depts.length,...db.departments);
 for(const u of users)u.roles=u.roles.map(r=>r==='馆员'?STAFF:r);
 for(const r of [...db.records,...getArchives()]){
   if(r.fillerId!=null||!r.filler)continue;
   const matches=users.filter(u=>u.name===r.filler||u.name===r.filler.replace(/^馆员（/,'填报馆员（'));
   r.fillerId=matches.length===1?matches[0].id:'';
 }
 $('#loginUser').innerHTML=opts(users.filter(u=>!u.disabled&&u.roles.length).map(u=>({value:u.id,label:u.name+(u.id==='root'?'':' · '+u.roles.join(' / '))+(u.dept&&!u.name.includes(u.dept)?' · '+u.dept:'')})),'');
 migrate();loginRoles();if(persist)save();
}
function grants(u,r){return u&&!u.disabled&&u.roles.includes(r)?(u.permissions?.[r]||defaults[r]||[]):[]}
function allowed(p){return !!user&&!user.disabled&&user.roles.includes(role)&&(role===ROOT||grants(user,role).includes(p))}
let reviewStage=sessionStorage.getItem('reviewStage')===LAST?LAST:FIRST;
function reviewer(){const r=role===ROOT?reviewStage:role;return allowed('审核中心·'+(r===FIRST?'初审':'复审'))?r:''}
function pagesFor(){
 const pages=[];
 if(role===ROOT)pages.push('组织架构','用户管理');
 if(allowed('数据填报')||allowed('任务分配'))pages.push('填报任务');
 if(reviewer())pages.push('审核中心');
 for(const p of ['填报表管理','数据上报表','数据看板','历史数据'])if(allowed(p)&&!(p==='数据看板'&&(role===HEAD||role===STAFF)))pages.push(p);
 if(role===ROOT)pages.push('数据日志');
 return pages.length?pages:['暂无权限'];
}
function renderWorkspace(){
 if(!user)return;
 const pages=pagesFor();
 if(!pages.includes(page))page=pages[0];
 $('#who').innerHTML=esc(user.name)+' <select aria-label="切换角色">'+opts(user.roles.map(value=>({value,label:value})),role)+'</select> <button onclick="logout()">退出</button>';
 $('#nav').innerHTML=pages.map(p=>`<button class="${p===page?'active':''}" onclick="setPage('${p}')">${p}</button>`).join('');
 ({组织架构:orgView,用户管理:peopleView,填报任务:fill,审核中心:review,填报表管理:manage,数据上报表:reportPage,数据看板:board,历史数据:history,数据日志:auditPage,暂无权限:()=>panel('暂无权限','请联系超级管理员开通模块。')})[page]();
 if(!allowed('历史数据'))$('#content select[onchange^="year="]')?.closest('label')?.remove();
 if(page==='审核中心'){
   if(!allowed('数据上报表'))$('#content [onclick="exportFinal()"]')?.remove();
   if(role===ROOT)$('#content h1').innerHTML='审核中心 <select onchange="reviewStage=this.value;sessionStorage.setItem(\'reviewStage\',reviewStage);render()">'+options([FIRST,LAST],reviewStage)+'</select>';
 }
 if(page==='填报任务'&&allowed('任务分配')){
   const bar=$('#content .filter-toolbar');
   bar.querySelector('.red').insertAdjacentHTML('beforebegin','<button class="primary" onclick="batchPanel()">批量分配填报任务</button>');
   bar.insertAdjacentHTML('afterend','<div id="allocation"></div>');
 }

}
function options(list,v){return opts(list.map(value=>({value,label:value})),v)}
function panel(title,html){$('#content').innerHTML='<section class="panel directory"><h1>'+title+'</h1>'+html+'</section>'}
function reportPage(){
 const picker=pickForm(),f=form(),msg=finalExportMessage(f,rows());
 panel('数据上报表','<div class="toolbar">'+picker+'<button class="primary" onclick="exportFinal()" '+(!f||!rows().length||unassignedMetrics(f,rows()).length||rows().some(r=>r.status!=='复审通过')?'disabled':'')+'>下载正式 Excel</button></div><p id="finalExportStatus">'+esc(msg)+'</p>'+recordTable('history'));
}
function canAssign(r){return page==='填报任务'&&allowed('任务分配')&&r&&r.form===fid&&(role===ROOT||r.dept===user.dept)&&editableStatuses.includes(r.status)&&!r.reviewPending}
function batchPanel(){
 const list=selected(),dept=list[0]?.dept;
 if(!list.length||!list.every(r=>canAssign(r)&&r.dept===dept))return alert('请选择同一部门的可分配任务。');
 const people=staffOf(dept);
 $('#allocation').innerHTML='<div class="assignBox">'+esc(dept)+' · 已选 '+list.length+' 项 '+(people.length?'<select id="recipient" aria-label="本部门填报馆员">'+opts(people.map(u=>({value:u.id,label:u.name})),people[0].id)+'</select> <button class="primary" onclick="batchAssign()">确认分配</button>':'暂无可用馆员，请联系超级管理员设置组织架构。')+' <button onclick="render()">取消</button><p>重新分配的任务回到待填报，保留已有内容和实际填报人。已由该馆员负责的任务保持原状。</p></div>';
 $('#allocation').dataset.ids=JSON.stringify(list.map(r=>r.id));
}
function batchAssign(){
 const list=selected(),person=users.find(u=>u.id===$('#recipient').value);
 if(!person||JSON.stringify(list.map(r=>r.id))!==$('#allocation').dataset.ids||!list.every(r=>canAssign(r)&&staffOf(r.dept).includes(person)))return alert('选择已变化，请重新点击批量分配。');
 const changed=list.filter(r=>!personal(r,person));
 if(!changed.length)return alert('所选任务已由该馆员负责。');
 if(changed.some(r=>r.status==='待初审')&&!confirm('待初审任务将回到待填报，是否继续？'))return;
 for(const r of changed){route(r,person,'个人');delete r.legacyRecipient;r.status='待填报';recordEvent(r,'分配',person.name)}
 refreshFormStage(form(),false);logRecords('分配',changed,{assigneeName:person.name});save();render();showPageNotice('已向'+person.name+'分配 '+changed.length+' 项任务。');
}
function adminSave(detail){log(detail);save();directory();render();showPageNotice(detail)}
function orgView(){
 if(role!==ROOT)return;
 panel('组织架构','<div class="toolbar"><button class="primary" onclick="editDept(-1)">新增部门</button><button onclick="setPage(\'用户管理\')">管理账号与权限</button></div><div id="dirEdit"></div><div class="table"><table><thead><tr><th>部门</th><th>部门主任</th><th>填报馆员</th><th>操作</th></tr></thead><tbody>'+depts.map((d,i)=>'<tr><td>'+esc(d)+'</td>'+[HEAD,STAFF].map(r=>'<td>'+esc(users.filter(u=>!u.disabled&&u.dept===d&&u.roles.includes(r)).map(u=>u.name).join('、')||'—')+'</td>').join('')+'<td><button onclick="editDept('+i+')">修改 / 设置人员</button> <button class="red" onclick="removeDept('+i+')">删除</button></td></tr>').join('')+'</tbody></table></div>');
}
function removeDept(i){
 const d=depts[i];if(role!==ROOT||!d)return;
 if(users.some(u=>u.dept===d)||db.records.some(r=>r.dept===d))return alert('请先转移部门人员及当前任务，再删除部门。归档记录会保留。');
 if(confirm('删除部门“'+d+'”？')){db.units.find(x=>x.id===deptKey(d)).deleted=true;db.departments.splice(i,1);adminSave('删除部门 '+d)}
}
function check(label,attr,on){return '<label><input type="checkbox" '+attr+(on?' checked':'')+'> '+esc(label)+'</label>'}
function editDept(i){
 if(role!==ROOT)return;
 const d=depts[i]||'';
 $('#dirEdit').innerHTML='<div class="assignBox"><label>部门名称 <input id="deptName" value="'+esc(d)+'"></label><p>勾选本部门或尚未归属部门的人员。跨部门调动请在用户管理中修改。一个账号可以兼任多个角色。</p>'+users.map((u,j)=>u.id==='root'||u.disabled||u.dept&&u.dept!==d?'':'<div class="toolbar"><strong>'+esc(u.name)+'</strong>'+[HEAD,STAFF].map(r=>check(r,'data-person="'+j+'" value="'+r+'"',u.dept===d&&u.roles.includes(r))).join('')+'</div>').join('')+'<button class="primary" onclick="saveDept('+i+')">保存部门</button> <button onclick="render()">取消</button></div>';
}
function saveDept(i){
 if(role!==ROOT)return;
 const old=depts[i],name=$('#deptName').value.trim();
 if(!name||name!==old&&depts.includes(name))return alert('部门名称为空或重复。');
 if(old){
   db.units.find(x=>x.id===deptKey(old)).name=name;db.departments[i]=name;
   for(const u of users)if(u.dept===old&&[HEAD,STAFF,FIRST,LAST].some(r=>u.name===r+'（'+old+'）'))u.name=u.name.replace('（'+old+'）','（'+name+'）');
   for(const r of [...db.records,...users])if(r.dept===old)r.dept=name;
 }
 else {db.departments.push(name);db.units.push({id:id(),name})}
 for(const box of document.querySelectorAll('[data-person]')){
   const u=users[+box.dataset.person],r=box.value;
   if(box.checked){u.dept=name;if(!u.roles.includes(r))u.roles.push(r)}
   else if(u.dept===name)u.roles=u.roles.filter(x=>x!==r);
 }
 adminSave('保存部门及人员 '+(old&&old!==name?old+' → ':'')+name+' · '+users.filter(u=>u.dept===name&&!u.disabled).map(u=>u.name+' '+u.roles.join('/')).join('、'));
}
function peopleView(){
 if(role!==ROOT)return;
 panel('用户管理','<button class="primary" onclick="editUser(-1)">新增用户</button><p>按角色分别设置模块权限。多角色用户可在右上角切换，权限随当前身份生效。</p><div id="dirEdit"></div><div class="table"><table><tr><th>姓名</th><th>部门</th><th>角色</th><th>状态</th><th>操作</th></tr>'+users.map((u,i)=>'<tr><td>'+esc(u.name)+'</td><td>'+esc(u.dept||'—')+'</td><td>'+esc(u.roles.join(' / ')||'未配置')+'</td><td>'+(u.disabled?'已停用':u.roles.length?'启用':'未配置角色')+'</td><td>'+(u.id==='root'?'系统账号':'<button onclick="editUser('+i+')">修改角色及权限</button>')+'</td></tr>').join('')+'</table></div>');
}
function editUser(i){
 if(role!==ROOT)return;
 const u=users[i]||{roles:[]};
 $('#dirEdit').innerHTML='<div class="assignBox"><div class="toolbar"><label>姓名 <input id="personName" value="'+esc(u.name)+'"></label><label>部门 <select id="personDept">'+options(['',...depts],u.dept)+'</select></label>'+check('停用账号','id="inactiveUser"',u.disabled)+'</div>'+Object.entries(defaults).map(([r,ps])=>'<fieldset>'+check(r,'class="roleBox" value="'+r+'" onchange="this.closest(\'fieldset\').querySelector(\'div\').hidden=!this.checked"',u.roles.includes(r))+'<div '+(u.roles.includes(r)?'':'hidden')+'>'+ps.map(p=>check(p,'value="'+p+'"',(u.permissions?.[r]||ps).includes(p))).join('')+'</div></fieldset>').join('')+'<button class="primary" onclick="savePerson('+i+')">保存用户</button> <button onclick="render()">取消</button></div>';
}
function savePerson(i){
 if(role!==ROOT||users[i]?.id==='root')return;
 const name=$('#personName').value.trim(),dept=$('#personDept').value,roles=[],permissions={...users[i]?.permissions};
 for(const box of document.querySelectorAll('.roleBox:checked')){
   roles.push(box.value);permissions[box.value]=[...box.closest('fieldset').querySelectorAll(':scope > div input:checked')].map(b=>b.value);
 }
 if(!name||(!dept&&roles.some(r=>[HEAD,STAFF].includes(r))))return alert('请填写姓名，并为主任或馆员设置部门。');
 const u={id:users[i]?.id||id(),name,dept,roles,permissions,disabled:$('#inactiveUser').checked};
 if(i<0)db.people.push(u);else db.people[i]=u;
 adminSave('保存用户 '+name+' · '+dept+' · '+roles.join(' / ')+(u.disabled?' · 已停用':'')+' '+JSON.stringify(permissions));
}

function rowPresets(row){
 const values={...(row.cachedPresets||{})};
 for(const el of row.querySelectorAll('[data-preset]'))values[el.dataset.preset]=el.value;
 return values;
}
function renderFieldColumns(target,body){
 const table=body.closest('table'),head=table.tHead.rows[0];
 for(const row of body.rows)row.cachedPresets={...(target.metrics.find(m=>m.id===row.dataset.row)?.presets||{}),...rowPresets(row)};
 table.querySelectorAll('[data-field-preview]').forEach(el=>el.remove());
 const anchors=new Map([head,...body.rows].map(row=>[row,[...row.cells]]));
 const place=(row,cell,f)=>{cell.dataset.fieldPreview=f.id;row.insertBefore(cell,f.position===5?null:anchors.get(row)[f.position??1]||null)};
 for(const f of getFields(target).filter(f=>!f.inactive)){
   const th=document.createElement('th');th.textContent=f.name+(f.required?'（提交必填）':'')+' · 预填';place(head,th,f);
   for(const row of body.rows){
     const td=document.createElement('td');place(row,td,f);
     if(!fieldApplicable(f,row.dataset.row)){td.textContent='—';continue}
     const el=document.createElement(['choice','boolean'].includes(f.type)?'select':f.type==='textarea'?'textarea':'input');
     const v=row.cachedPresets[f.id]??'';
     if(el.tagName==='SELECT')el.innerHTML=options(['',...(f.type==='boolean'?['是','否']:f.options)],String(v));
     else{if(el.tagName==='INPUT'){el.type=f.type;if(f.type==='number')el.step='any'}el.value=v;el.placeholder=f.help||'可预填'}
     el.dataset.preset=f.id;el.setAttribute('aria-label',f.name+' · '+row.querySelector('[data-field="name"]').value);td.append(el);
   }
 }
}
// 对旧页面保留的全局操作也执行当前模块权限检查。
const guarded=(permission,action)=>function(...args){if(allowed(permission))return action.apply(this,args)};
deleteForm=guarded('填报表管理',deleteForm);
deleteTemplate=guarded('填报表管理',deleteTemplate);
deleteMetricRow=guarded('填报表管理',deleteMetricRow);
editForm=guarded('填报表管理',editForm);
editTemplate=guarded('填报表管理',editTemplate);
exportBoardReport=guarded('数据看板',exportBoardReport);
report=guarded('数据看板',report);
$('#loginUser').insertAdjacentHTML('afterend','<div id="roleChoice"><label for="loginRole">登录角色</label><select id="loginRole"></select></div>');
function loginRoles(){
 const account=users.find(u=>u.id===$('#loginUser').value);
 const roles=account?.roles||[];
 $('#loginRole').innerHTML=options(roles,roles[0]);
 $('#roleChoice').hidden=roles.length<2;
}
$('#loginUser').addEventListener('change',loginRoles);
const priorLogout=logout;
logout=function(){priorLogout();if(!user)loginRoles()};

window.addEventListener('storage',e=>{if(e.key===KEY&&e.newValue&&e.newValue!==JSON.stringify(db)){
 acceptSheetChanges();clearEditorLocation();tabCloseRecordSheet();$('#content').replaceChildren();user=null;
 location.reload();
}});
