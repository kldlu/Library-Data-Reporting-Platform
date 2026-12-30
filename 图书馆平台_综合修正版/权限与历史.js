// 部门标识和明确分配独立于当前账号的角色。
const deptKey=(name,data=db)=>data.units?.find(d=>!d.deleted&&d.name===name)?.id||'';
const activeUnit=(key,data=db)=>data.units?.some(d=>d.id===key&&!d.deleted&&!d.paused);
const rootAccess=()=>role===ROOT&&allowed('组织架构');
const personal=(r,u)=>r.assignment==='个人'&&r.assignee===u.id&&r.departmentId===u.departmentId;
function route(r,u,kind){
 r.assignee=u?.id||'';r.assignment=kind;r.assignedBy=user?.id||'';r.assignedAt=new Date().toISOString();
}
function migrate(){
 db.units??=db.departments.map(name=>({id:id(),name}));
 db.versions??=[];
 for(const u of db.people){
   u.departmentId=deptKey(u.dept);
   u.permissions??={};
   for(const r of Object.keys(defaults))if(Array.isArray(u.permissions[r]))u.permissions[r]=u.permissions[r].filter(p=>defaults[r].includes(p));
 }
 for(const r of [...db.records,...getArchives()]){
   if(r.departmentId===undefined){
     const matches=db.units.filter(d=>d.name===r.dept);
     r.departmentId=matches.length===1&&!matches[0].deleted&&!r.archivedAt?matches[0].id:'';
   }
   if(!r.assignment){
     const u=users.find(x=>x.id===r.assignee);
     const explicit=r.events?.some(e=>['分配','馆员分配'].includes(e.action)&&e.detail===u?.name);
     r.assignment=explicit&&u?.roles.includes(STAFF)?'个人':'部门';
     if(!explicit&&u&&!u.roles.includes(HEAD)){r.legacyRecipient=r.assignee;r.assignee=''}
   }
   if(!r.versionSeeded){
     if(r.filler||hasRecordHistory(r))snapshot(r,'旧版留存（更早的原值无法还原）',true);
     r.versionSeeded=true;
   }
 }
}
function snapshot(r,action,legacy=false){
 const f=db.forms.find(x=>x.id===r.form),m=f?.metrics.find(x=>x.id===r.metric);
 db.versions.push({id:id(),task:r.id,form:r.form,metric:r.metric,formName:r.formName||f?.name,metricName:r.metricName||m?.name,year:r.year||f?.year,dept:r.dept,departmentId:r.departmentId,action,
 time:legacy?'原时间未知':new Date().toISOString(),actor:legacy?r.fillerId:user.id,by:legacy?r.filler:user.name,role:legacy?'旧版':role,
 own:legacy?!!r.fillerId:/^(填报|代填)(并提交|暂存)$/.test(action),status:r.status,value:r.value,note:r.note,provider:r.provider,filler:r.filler,reason:r.reason,
 extra:Object.entries(r.customValues||{}).map(([k,v])=>[(r.fields||getFields(f)).find(x=>x.id===k)?.name||k,v])});
}
function visibleVersion(v){
 return allowed('历史数据')&&(admin()||role===HEAD&&!!user.departmentId&&v.departmentId===user.departmentId||role===STAFF&&v.own&&v.actor===user.id);
}
function historicalRows(){
 const archived=new Map(getArchives().map(r=>[r.id,r]));
 const versions=db.versions.filter(visibleVersion).map(v=>({...v,archive:archived.get(v.task)?.archiveAction}));
 if(role!==STAFF)for(const r of [...db.records,...getArchives()]){
   if(!historicalEligible(r))continue;
   const f=db.forms.find(x=>x.id===r.form);
   versions.push({...r,task:r.id,year:r.year||f?.year,formName:r.formName||f?.name,metricName:r.metricName||f?.metrics.find(m=>m.id===r.metric)?.name,action:r.archiveAction||'当前记录',archive:r.archiveAction,time:r.archivedAt||'',extra:Object.entries(r.customValues||{}).map(([k,v])=>[(r.fields||getFields(f)).find(x=>x.id===k)?.name||k,v])});
 }
 return versions.reverse();
}
historicalEligible=r=>allowed('历史数据')&&(admin()||role===HEAD&&!!user.departmentId&&user.departmentId===r.departmentId||role===STAFF&&r.fillerId===user.id);
previous=function(m,r){
 if(!year||!allowed('历史数据')||!r.departmentId)return '—';
 const v=historicalRows().find(v=>String(v.year)===String(year)&&v.departmentId===r.departmentId&&v.formName===form()?.name&&(v.metric===m.id||v.metricName===m.name));
 return v&&v.value!==''&&v.value!=null?esc(v.value):'—';
};
const showVal=x=>esc(x==null||x===''?'—':x);
let historyTableKey='',historyDetailKey='';
const historyRowKey=v=>[v.task||v.id,v.metric||'',v.metricName||''].join('|');
function historySourceRows(){
 const seen=new Set(),out=[];
 for(const v of historicalRows()){
  const key=historyRowKey(v);
  if(seen.has(key))continue;
  seen.add(key);
  out.push({...v,tableKey:String(v.year||'未知')+'|'+(v.formName||'未命名数据表')});
 }
 return out;
}
function historyFilteredRows(){
 const y=$('#histYear')?.value||'',q=($('#histSearch')?.value||'').trim().toLowerCase(),only=$('#onlyReviewed')?.checked;
 return historySourceRows().filter(v=>(!y||String(v.year||'未知')===y)&&(!q||[v.formName,v.metricName,v.dept,v.value,v.filler,v.provider,v.note].join(' ').toLowerCase().includes(q))&&(!only||v.status==='复审通过'||v.action==='复审通过'));
}
function historyBadgeClass(v){
 const s=v.status||v.action||'';
 if(s==='复审通过')return 'reviewed';
 if(s==='初审通过')return 'initial';
 if(String(s).includes('退回'))return 'returned';
 return 'pending';
}
function historyTableMap(rows){
 const map=new Map();
 for(const v of rows){
  const key=v.tableKey,item=map.get(key)||{key,year:v.year||'未知',name:v.formName||'未命名数据表',count:0};
  item.count++;map.set(key,item);
 }
 return [...map.values()].sort((a,b)=>String(b.key).localeCompare(String(a.key)));
}
history=function(){
 if(!allowed('历史数据'))return;
 const all=historySourceRows(),years=[...new Set(all.map(v=>String(v.year||'未知')))].sort().reverse();
 panel('历史数据','<div class="history-intro">查看历年历史数据。选择左侧数据表，或输入关键词筛选后查看明细；勾选“仅复审通过”可只看已复审归档数据。</div><div class="toolbar"><select id="histYear" onchange="paintHistory()"><option value="">全部年度</option>'+options(years,'')+'</select><input id="histSearch" placeholder="搜索数据表、指标、部门或数值" oninput="paintHistory()"><label><input id="onlyReviewed" type="checkbox" onchange="paintHistory()"> 仅复审通过</label>'+(rootAccess()?'<button onclick="backup()">导出数据备份</button><button onclick="document.getElementById(\'restore\').click()">恢复数据备份</button><input hidden type="file" id="restore" accept=".json" onchange="restoreData(this)">':'')+'</div><div class="history-meta" id="historyMeta"></div><div class="history-layout"><aside class="history-table-list" id="historyTableList"></aside><section class="history-table-view" id="historyRows"></section></div><div id="historyDetail"></div>');
 paintHistory();
};
function paintHistory(){
 if(!allowed('历史数据'))return;
 const rows=historyFilteredRows(),tables=historyTableMap(rows),only=$('#onlyReviewed')?.checked;
 if(!tables.some(t=>t.key===historyTableKey))historyTableKey=tables[0]?.key||'';
 const meta=$('#historyMeta');
 if(meta)meta.textContent='共 '+rows.length+' 条'+(only?'已复审':'历史')+'数据 · '+tables.length+' 张数据表';
 const list=$('#historyTableList');
 if(list)list.innerHTML='<div class="history-list-title">数据表</div>'+(tables.map(t=>'<button type="button" class="history-table-item'+(t.key===historyTableKey?' active':'')+'" onclick="chooseHistoryTable(decodeURIComponent(\''+encodeURIComponent(t.key)+'\'))"><span>'+esc(String(t.year)+' · '+t.name)+'</span><em>'+t.count+' 条</em></button>').join('')||'<p class="history-empty">未找到数据表</p>');
 const current=rows.filter(v=>v.tableKey===historyTableKey),detail=$('#historyDetail');
 if(detail&&!current.some(v=>historyRowKey(v)===historyDetailKey)){historyDetailKey='';detail.innerHTML=''}
 const view=$('#historyRows');
 if(view)view.innerHTML='<div class="history-view-title">'+esc(tables.find(t=>t.key===historyTableKey)?.name||'请选择数据表')+'</div><table class="history-grid"><thead><tr><th>指标</th><th>部门</th><th>数值</th><th>填报人</th><th>状态</th><th>归档时间</th><th>操作</th></tr></thead><tbody>'+(current.map(v=>'<tr><td>'+esc(v.metricName||v.metric||'—')+'</td><td>'+esc(v.dept||'—')+'</td><td class="num">'+showVal(v.value)+'</td><td>'+esc(v.filler||'—')+'</td><td><span class="history-badge '+historyBadgeClass(v)+'">'+esc(v.status||v.action||'—')+'</span></td><td>'+esc(v.archivedAt||v.time||'—')+'</td><td><button type="button" class="history-link" onclick="showHistoryDetail(decodeURIComponent(\''+encodeURIComponent(historyRowKey(v))+'\'))">查看</button></td></tr>').join('')||'<tr><td colspan="7" class="history-empty">该数据表暂无符合条件的数据</td></tr>')+'</tbody></table>';
 if(detail&&historyDetailKey){const v=current.find(item=>historyRowKey(item)===historyDetailKey);if(v)detail.innerHTML=historyDetailHtml(v)}
}
function chooseHistoryTable(key){historyTableKey=key;historyDetailKey='';paintHistory()}
function showHistoryDetail(key){historyDetailKey=key;paintHistory();$('#historyDetail')?.scrollIntoView({block:'nearest'})}
function historyDetailHtml(v){
 const fields=[['数据表',v.formName],['年度',v.year],['指标',v.metricName||v.metric],['部门',v.dept],['数值',v.value],['负责人',users.find(u=>u.id===v.assignee)?.name||v.assignee],['填报人',v.filler],['数据来源',v.provider],['备注',v.note],['审核状态',v.status],['归档操作',v.archive||v.action],['归档时间',v.archivedAt||v.time],['操作人',v.by||v.archivedBy||v.filler],...(v.extra||[])];
 return '<section class="history-detail"><h3>'+esc([v.year,v.formName,v.metricName||v.metric].filter(Boolean).join(' · '))+'</h3><dl>'+fields.filter(([k,x])=>x!=null&&x!=='').map(([k,x])=>'<dt>'+esc(k)+'</dt><dd>'+showVal(x)+'</dd>').join('')+'</dl>'+(v.reason?'<p>退回原因：'+esc(v.reason)+'</p>':'')+'</section>';
}
eligible=function(r){
 if(!user)return false;
 if(page==='历史数据')return historicalEligible(r);
 if(admin())return true;
 return !!r.departmentId&&activeUnit(r.departmentId)&&r.departmentId===user.departmentId&&(role===HEAD||role===STAFF&&personal(r,user));
};
const originalEvent=recordEvent;
recordEvent=function(r,a,d){
 originalEvent(r,a,d);Object.assign(r.events.at(-1),{actor:user.id,role});
 if(!r.departmentId)r.departmentId=deptKey(r.dept);
 if(!r.assignment)route(r,users.find(u=>u.id===r.assignee),'部门');
 r.versionSeeded=true;
 if(a!=='分配')snapshot(r,a);
};
let revision=localStorage.getItem(KEY);
function currentTab(){
 if(localStorage.getItem(KEY)===revision)return true;
 alert('数据或权限已有更新，请刷新后重试。');return false;
}
log=function(detail,meta={}){
 db.log.unshift({...meta,time:new Date().toISOString(),by:user?.name||'系统',actor:user?.id,role,module:page,detail});
};
save=function(msg){
 if(!currentTab()){location.reload();throw Error('数据已更新')}
 try{const next=JSON.stringify(db);localStorage.setItem(KEY,next);revision=next}
 catch(e){alert('保存失败，请先导出备份并检查存储空间。'+e.message);throw e}
 if(msg)alert(msg);
};
function auditPage(){
 if(!rootAccess())return;
 panel('数据日志','<div class="toolbar"><input id="logDate" type="date" onchange="auditRows(0)"><input id="logWho" placeholder="姓名或账号" oninput="auditRows(0)"><select id="logModule" onchange="auditRows(0)"><option value="">全部模块</option>'+options([...new Set(db.log.map(l=>l.module).filter(Boolean))],'')+'</select><button onclick="auditRows(0,true)">导出筛选日志</button></div><div id="auditRows"></div>');auditRows(0);
}
function auditRows(n,exporting=false){
 if(!rootAccess())return;
 const list=db.log.filter(l=>(!$('#logDate').value||new Date(l.time).toLocaleDateString('sv-SE')===$('#logDate').value)&&[l.by,l.actor].join(' ').includes($('#logWho').value)&&(!$('#logModule').value||l.module===$('#logModule').value));
 if(exporting){download('数据日志_'+stamp()+'.json',JSON.stringify(list,null,2),'application/json');log('导出日志 '+list.length+' 条');save();return}
 $('#auditRows').innerHTML='<p>共 '+list.length+' 条　<button '+(!n?'disabled':'')+' onclick="auditRows('+(n-1)+')">上一页</button> '+(n+1)+' <button '+((n+1)*40>=list.length?'disabled':'')+' onclick="auditRows('+(n+1)+')">下一页</button></p>'+list.slice(n*40,n*40+40).map(l=>'<details class="custom-field-card"><summary>'+[l.time,l.by,l.role,l.module,l.detail].filter(Boolean).map(esc).join(' · ')+'</summary><pre style="white-space:pre-wrap">'+esc(JSON.stringify(l,null,2))+'</pre></details>').join('');
}

let pendingChange=null,changeLabel='';
function bindData(data){
 db=data;users.splice(0,users.length,...db.people);depts.splice(0,depts.length,...db.departments);user=users.find(u=>u.id===user?.id)||null;
}
adminSave=detail=>{changeLabel=detail};
function validReceiver(r,u,kind,data){
 if(!u||!activeUnit(r.departmentId,data)||u.departmentId!==r.departmentId)return false;
 const p=grants(u,kind==='个人'?STAFF:HEAD);
 return p.includes('数据填报')||kind==='部门'&&p.includes('任务分配');
}
function stageChange(fn){
 if(!rootAccess()||!currentTab())return;
 const old=db,next=structuredClone(db);changeLabel='';pendingChange=null;
 bindData(next);
 try{fn();if(!changeLabel)return;migrate()}finally{bindData(old)}
 const affected=next.records.filter(r=>r.assignee&&!validReceiver(r,next.people.find(u=>u.id===r.assignee),r.assignment,next));
 pendingChange={next,affected,label:changeLabel};
 if(!affected.length)return commitChange();
 const box=$('#dirEdit');box.innerHTML='<div class="assignBox"><h2>请移交 '+affected.length+' 项任务</h2><p>已填内容和审核状态将保留。选择接收人或退回本部门待分配。</p>'+affected.map((r,i)=>{
 const f=next.forms.find(f=>f.id===r.form);
 const choices=[{value:'pool',label:'本部门待分配'},...next.people.flatMap(u=>['部门','个人'].filter(k=>validReceiver(r,u,k,next)).map(k=>({value:k+'|'+u.id,label:u.name+' · '+(k==='个人'?STAFF:HEAD)})))];
 return '<p>'+[r.dept,f?.name,f?.metrics.find(m=>m.id===r.metric)?.name,r.status].map(esc).join(' · ')+' <select id="move'+i+'"><option value="">请选择接收方式</option>'+opts(choices,'')+'</select></p>';
 }).join('')+'<button class="primary" onclick="commitChange()">确认移交并保存</button> <button onclick="pendingChange=null;render()">取消</button></div>';box.scrollIntoView();
}
function commitChange(){
 if(!rootAccess()||!currentTab()||!pendingChange)return;
 const {next,affected,label}=pendingChange;
 const moves=affected.map((r,i)=>$('#move'+i)?.value);
 if(moves.some((v,i)=>{if(v==='pool')return false;const [kind,uid]=(v||'').split('|');return !['个人','部门'].includes(kind)||!validReceiver(affected[i],next.people.find(u=>u.id===uid),kind,next)}))return alert('请为每项任务选择有效接收方式。');
 const old=db;bindData(next);
 affected.forEach((r,i)=>{const [kind,uid]=moves[i].split('|'),before=r.assignee;route(r,users.find(u=>u.id===uid),uid?kind:'部门');recordEvent(r,'任务移交',before+' → '+(uid||'待分配'));log('移交任务 '+r.id,{before,after:r.assignee})});
 log(label,{before:{人员:old.people,部门:old.units},after:{人员:db.people,部门:db.units}});
 try{save()}catch(e){bindData(old);return}
 pendingChange=null;directory();render();showPageNotice('已保存，移交 '+affected.length+' 项任务。');
}
const oldOrg=orgView,oldPerson=savePerson,oldDept=saveDept,oldRemove=removeDept;
savePerson=i=>stageChange(()=>oldPerson(i));
saveDept=i=>stageChange(()=>oldDept(i));
removeDept=i=>stageChange(()=>oldRemove(i));
function pauseUnit(i){stageChange(()=>{const d=db.units.find(x=>x.id===deptKey(depts[i]));d.paused=!d.paused;adminSave((d.paused?'停用':'恢复')+d.name)})}
orgView=function(){
 if(!rootAccess())return;oldOrg();
 document.querySelectorAll('#content tbody tr').forEach((tr,i)=>{
 const key=deptKey(depts[i]),active=activeUnit(key);
 tr.lastElementChild.insertAdjacentHTML('beforeend',' <button onclick="pauseUnit('+i+')">'+(active?'停用':'恢复')+'</button>');
 if(!active)tr.firstElementChild.append(' · 已停用');
 else if(!users.some(u=>validReceiver({departmentId:key},u,'部门',db)))tr.firstElementChild.append(' · 请配置有效主任');
 });
 const unresolved=[...db.records,...getArchives()].filter(r=>!r.departmentId||r.legacyRecipient);
 if(unresolved.length)$('#content').insertAdjacentHTML('beforeend','<section class="panel"><h2>旧任务待核对</h2>'+unresolved.map(r=>'<p>'+esc(r.dept+' · '+(r.metricName||r.metric)+' · '+(r.legacyRecipient||'部门不明'))+' '+(!r.departmentId?'<select id="resolve'+esc(r.id)+'">'+options(['',...depts],'')+'</select> <button onclick="resolveUnit(this)" data-id="'+esc(r.id)+'">确认归属</button>':'请在填报任务中重新分配')+'</p>').join('')+'</section>');
};
function resolveUnit(button){
 if(!rootAccess()||!currentTab())return;
 const r=[...db.records,...getArchives()].find(x=>x.id===button.dataset.id&&!x.departmentId),name=document.getElementById('resolve'+button.dataset.id)?.value;
 if(!r||!deptKey(name))return;r.departmentId=deptKey(name);if(!r.archivedAt)r.dept=name;
 for(const v of db.versions)if(v.task===r.id&&!v.departmentId)v.departmentId=r.departmentId;
 log('核对旧任务 '+r.id+' · '+name);save();render();
}
const deny=()=>alert('该入口不可用，请使用当前角色有权限的页面。');
proxy=assignPerson=assignDept=saveValues=saveRecordSheet=commitFillDialog=addMetric=modifyMetric=renameForm=deny;
const originalBoard=board,originalManage=manage;
board=()=>allowed('数据看板')&&originalBoard();
manage=()=>allowed('填报表管理')&&originalManage();
renderOperationLog=()=>rootAccess()?db.log.map(l=>esc(l.detail)).join('<br>'):'';
const oldAssign=canAssign;
canAssign=r=>oldAssign(r)&&activeUnit(r.departmentId)&&(role===ROOT||r.departmentId===user.departmentId);
const oldFill=canFillRecord;
canFillRecord=(r,p)=>!!r&&activeUnit(r.departmentId)&&oldFill(r,p);
const oldSelection=selected;
selected=function(){
 const list=oldSelection(),boxes=[...document.querySelectorAll('#content .recCheck:checked')];
 if(list.length!==boxes.length||boxes.some(b=>b.disabled)||!currentTab())return [];
 return list;
};
const oldWrong=wrongDept;
wrongDept=()=>selected().length&&selected().every(r=>canFillRecord(r))?oldWrong():alert('请只选择可退回的本部门任务。');
const oldBackup=backup;
backup=()=>{if(rootAccess()&&currentTab()){log('导出全量备份');save();oldBackup()}};
restoreData=async input=>{
 if(!rootAccess()||!input.files[0])return;
 const old=db;
 try{
 const x=JSON.parse(await input.files[0].text());
 if(!['forms','templates','records','log'].every(k=>Array.isArray(x[k])))throw Error('备份格式不正确');
 if(!rootAccess()||!currentTab()||!confirm('恢复将覆盖本机数据，请确认已备份。'))return;
 db=x;db.reportSheets??=[];db.reportSheetTemplates??=[];directory(false);user=users.find(u=>u.id==='root');log('恢复备份',{before:old.records.length,after:x.records.length});save();fid='';render();showPageNotice('备份已恢复');
 }catch(e){bindData(old);alert('恢复失败 '+e.message)}
};

// 所有写操作都在读取表单前检查最新存储，防止其他标签页撤权后继续保存。
function checkedWrite(fn){return function(...args){if(!currentTab()||!user||user.disabled||!user.roles.includes(role))return;return fn.apply(this,args)}}
saveSideRecord=checkedWrite(saveSideRecord);
reviewSelected=checkedWrite(reviewSelected);
sendFinal=checkedWrite(sendFinal);withdraw=checkedWrite(withdraw);
batchAssign=checkedWrite(batchAssign);
saveTableEdits=checkedWrite(saveTableEdits);saveTemplateTable=checkedWrite(saveTemplateTable);
confirmCustomField=checkedWrite(confirmCustomField);
exportFinal=checkedWrite(exportFinal);
const openAllowed=openRecordSheet;
openRecordSheet=function(r,mode){if(currentTab()&&pagesFor().includes(page)&&['填报任务','审核中心','数据上报表'].includes(page)&&sheetRecord(r))return openAllowed(r,mode)};
const showReport=reportPage,showReview=review,showFill=fill;
reportPage=()=>allowed('数据上报表')&&showReport();
review=()=>reviewer()&&showReview();
fill=()=>pagesFor().includes('填报任务')&&showFill();
directory();restoreTabLocation();
