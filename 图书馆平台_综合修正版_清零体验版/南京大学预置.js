/* 南京大学图书馆示例指标与表内编辑功能；所有示例数值均留空。 */
const campuses=['仙林','鼓楼','浦口','苏州'];
const campusDepts=['仙林读者服务部','鼓楼分部','浦口分部','苏州分部'];
campusDepts.forEach((dept,i)=>{
  if(!users.some(u=>u.dept===dept&&u.roles.includes('部门主任'))) users.push({id:'campus_director_'+i,name:campuses[i]+'馆主任（模拟）',dept,roles:['部门主任']});
  if(!users.some(u=>u.dept===dept&&u.roles.includes('填报馆员'))) users.push({id:'campus_staff_'+i,name:campuses[i]+'馆填报馆员（模拟）',dept,roles:['填报馆员']});
});
$('#loginUser').innerHTML=opts(users.map(u=>({value:u.id,label:u.name+' · '+u.dept+' · '+u.roles.join(' / ')})),'');
const seedKey='nju_library_example_seed_v1';
if(!localStorage.getItem(seedKey)){
  const definitions=[
    {name:'年度读者服务与借阅数据',groups:[['年度入馆量','人次','统计年度各校区图书馆实际入馆人次'],['年度借阅量','册次','统计年度各校区纸本资源借出册次'],['年度读者咨询服务量','人次','统计年度各校区读者咨询服务人次']]},
    {name:'年度场馆与设施数据',groups:[['阅览座位数','个','统计年度末各校区可供读者使用的阅览座位'],['研讨间数','间','统计年度末各校区面向读者开放的研讨间']]},
    {name:'年度阅读推广与培训数据',groups:[['阅读推广活动场次','场','统计年度各校区组织的阅读推广活动'],['阅读推广活动参与人次','人次','统计年度各校区阅读推广活动参与人次'],['读者培训场次','场','统计年度各校区组织的读者培训场次']]}
  ];
  definitions.forEach(def=>{
    if(db.forms.some(f=>f.name===def.name&&String(f.year)==='2026')) return;
    let f={id:id(),name:def.name,year:'2026',metrics:[],stage:'填报中'};
    def.groups.forEach(([name,unit,note])=>{
      let parent={id:id(),name,type:'sum',parent:'',note:'单位：'+unit+'；'+note};f.metrics.push(parent);
      campuses.forEach((campus,i)=>{
        let m={id:id(),name:campus+'馆'+name,type:'normal',parent:parent.id,note:'单位：'+unit+'；'+note};f.metrics.push(m);
        let director=users.find(u=>u.dept===campusDepts[i]&&u.roles.includes('部门主任'));
        db.records.push({id:id(),form:f.id,metric:m.id,dept:campusDepts[i],assignee:director?.id||'',value:'',note:'',provider:'',status:'待填报',reason:'',filler:''});
      });
    });
    db.forms.push(f);
    db.templates.push({id:id(),name:def.name+'模板',metrics:structuredClone(f.metrics)});
  });
  save();localStorage.setItem(seedKey,'1');
}
function directInput(value,field,mid,extra=''){return `<input data-metric="${mid}" data-field="${field}" value="${esc(value)}" ${extra}>`}
function editForm(){
 let f=form();if(!f)return;
 $('#content').innerHTML=`<div class="panel"><div class="toolbar space"><div><h1>编辑填报表</h1><p>直接修改表内内容后点击保存；空白数值表示尚未填报。已有填报数据不会被预置示例覆盖。</p></div><button onclick="manage()">返回列表</button></div><div class="toolbar"><label>年度 <input id="editYear" value="${esc(f.year)}" style="width:90px"></label><label>表名 <input id="editName" value="${esc(f.name)}" style="width:280px"></label><button class="primary" onclick="saveTableEdits()">保存表格修改</button><button onclick="appendMetricRow()">新增空白行</button></div><div class="notice">下级指标填写上级求和指标名称；填报部门一列可以直接选择。修改分配部门时，已经产生的数据和审核状态会保留，填写前请核对。</div><div class="table"><table><thead><tr><th>指标名称</th><th>类型</th><th>上级求和指标名称</th><th>备注、单位与统计口径</th><th>填报部门</th></tr></thead><tbody id="editableMetrics">${f.metrics.map(m=>editableRow(f,m)).join('')}</tbody></table></div></div>`;
}
function editableRow(f,m){
 let r=db.records.find(x=>x.form===f.id&&x.metric===m.id);let dep=r?.dept||'';
 return `<tr data-row="${m.id}"><td>${directInput(m.name,'name',m.id,'placeholder="指标名称"')}</td><td><select data-metric="${m.id}" data-field="type"><option value="normal" ${m.type==='normal'?'selected':''}>普通指标</option><option value="sum" ${m.type==='sum'?'selected':''}>求和指标</option></select></td><td>${directInput(f.metrics.find(x=>x.id===m.parent)?.name||'','parentName',m.id,'placeholder="顶级留空"')}</td><td>${directInput(m.note||'','note',m.id,'placeholder="单位、统计口径等" style="width:300px"')}</td><td><select data-metric="${m.id}" data-field="dept"><option value="">未分配</option>${opts(depts.map(d=>({value:d,label:d})),dep)}</select>${db.records.filter(x=>x.form===f.id&&x.metric===m.id).length>1?' <span class="muted">另有其他部门，保持不变</span>':''}</td></tr>`;
}
function appendMetricRow(){let mid=id();$('#editableMetrics').insertAdjacentHTML('beforeend',editableRow(form(),{id:mid,name:'',type:'normal',parent:'',note:''}));}
function saveTableEdits(){
 let f=form(),name=$('#editName').value.trim(),yr=$('#editYear').value.trim();if(!name||!yr)return alert('请填写表名和年度');
 let edits=[...document.querySelectorAll('#editableMetrics tr')].map(tr=>{let obj={id:tr.dataset.row};tr.querySelectorAll('[data-field]').forEach(el=>obj[el.dataset.field]=el.value.trim());return obj});
 if(edits.some(x=>!x.name))return alert('请填写所有行的指标名称，或刷新页面放弃空白行。');
 if(new Set(edits.map(x=>x.name)).size!==edits.length)return alert('同一填报表中的指标名称不能重复，以便识别上级指标。');
 for(const e of edits){if(e.parentName){let p=edits.find(x=>x.name===e.parentName);if(!p||p.type!=='sum'||p.id===e.id)return alert('“'+e.name+'”的上级必须是其他求和指标。');let seen=new Set([e.id]),q=p;while(q){if(seen.has(q.id))return alert('指标上级不能形成循环。');seen.add(q.id);q=q.parentName?edits.find(x=>x.name===q.parentName):null}}let old=f.metrics.find(m=>m.id===e.id);if(old&&old.type!==e.type&&db.records.some(r=>r.form===f.id&&r.metric===e.id))return alert('已有分配记录的指标不能更改类型。')}
 f.name=name;f.year=yr;edits.forEach(e=>{let m=f.metrics.find(x=>x.id===e.id);if(!m){m={id:e.id};f.metrics.push(m)}m.name=e.name;m.type=e.type;m.note=e.note;m.parent=edits.find(x=>x.name===e.parentName)?.id||'';let rs=db.records.filter(r=>r.form===f.id&&r.metric===e.id);if(e.type==='normal'&&e.dept){let director=users.find(u=>u.dept===e.dept&&u.roles.includes('部门主任'));if(rs.length&&rs[0].dept!==e.dept){rs[0].dept=e.dept;rs[0].assignee=director?.id||''}else if(!rs.length)db.records.push({id:id(),form:f.id,metric:e.id,dept:e.dept,assignee:director?.id||'',value:'',note:'',provider:'',status:'待填报',reason:'',filler:''})}});log('表内编辑并保存 '+f.name);save('表格已保存');editForm();
}
function editTemplate(tid){
 let t=db.templates.find(x=>x.id===tid);if(!t)return;
 $('#content').innerHTML=`<div class="panel"><div class="toolbar space"><h1>表内编辑模板</h1><button onclick="manage()">返回列表</button></div><div class="toolbar"><label>模板名称 <input id="templateName" value="${esc(t.name)}"></label><button class="primary" onclick="saveTemplateTable('${tid}')">保存模板</button><button onclick="appendTemplateRow()">新增空白行</button></div><p>直接编辑各列；上级填写本模板中的求和指标名称。</p><div class="table"><table><thead><tr><th>指标名称</th><th>类型</th><th>上级指标名称</th><th>备注、单位与统计口径</th></tr></thead><tbody id="templateRows">${t.metrics.map(m=>templateRow(t,m)).join('')}</tbody></table></div></div>`;
}
function templateRow(t,m){return `<tr data-row="${m.id}"><td>${directInput(m.name,'name',m.id)}</td><td><select data-field="type"><option value="normal" ${m.type==='normal'?'selected':''}>普通指标</option><option value="sum" ${m.type==='sum'?'selected':''}>求和指标</option></select></td><td>${directInput(t.metrics.find(x=>x.id===m.parent)?.name||'','parentName',m.id)}</td><td>${directInput(m.note||'','note',m.id,'style="width:300px"')}</td></tr>`}
function appendTemplateRow(){let t={metrics:[]},m={id:id(),name:'',type:'normal',parent:'',note:''};$('#templateRows').insertAdjacentHTML('beforeend',templateRow(t,m))}
function saveTemplateTable(tid){let t=db.templates.find(x=>x.id===tid),n=$('#templateName').value.trim();let es=[...document.querySelectorAll('#templateRows tr')].map(tr=>{let x={id:tr.dataset.row};tr.querySelectorAll('[data-field]').forEach(el=>x[el.dataset.field]=el.value.trim());return x});if(!n||es.some(x=>!x.name))return alert('请填写模板名称和每行指标名称');if(new Set(es.map(x=>x.name)).size!==es.length)return alert('指标名称不能重复');for(const e of es){let seen=new Set([e.id]),p=e.parentName?es.find(x=>x.name===e.parentName):null;if(e.parentName&&(!p||p.type!=='sum'))return alert('上级指标必须是求和指标');while(p){if(seen.has(p.id))return alert('上级指标不能形成循环');seen.add(p.id);p=p.parentName?es.find(x=>x.name===p.parentName):null}}t.name=n;t.metrics=es.map(e=>({id:e.id,name:e.name,type:e.type,note:e.note,parent:es.find(x=>x.name===e.parentName)?.id||''}));log('表内修改模板 '+n);save('模板已保存');editTemplate(tid)}
const originalFill=fill;
fill=function(){originalFill();let toolbar=$('#content .toolbar');toolbar.insertAdjacentHTML('beforeend','<button onclick="saveVisible()">保存当前表格</button>')};
function saveVisible(){document.querySelectorAll('.recCheck').forEach(c=>{if(document.getElementById('v_'+c.value))c.checked=true});saveValues(false)}
function newForm(){createFormScreen(false)}
function fromTemplate(){createFormScreen(true)}
function createFormScreen(useTemplate){$('#content').innerHTML=`<div class="panel"><h1>${useTemplate?'从模板创建填报表':'新建填报表'}</h1><p>填写表名和年度后，在表格中直接维护指标。</p><div class="toolbar"><label>表名 <input id="newFormName" placeholder="例如：年度读者服务数据"></label><label>年度 <input id="newFormYear" value="2026" style="width:90px"></label>${useTemplate?`<label>模板 <select id="newFormTemplate">${opts(db.templates.map(t=>({value:t.id,label:t.name})),db.templates[0]?.id||'')}</select></label>`:''}<button class="primary" onclick="createFormInline(${useTemplate})">创建并编辑指标</button><button onclick="manage()">返回</button></div></div>`}
function createFormInline(useTemplate){let name=$('#newFormName').value.trim(),y=$('#newFormYear').value.trim();if(!name||!y)return alert('请填写表名和年度');let metrics=[];if(useTemplate){let t=db.templates.find(x=>x.id===$('#newFormTemplate').value);if(!t)return alert('请先保存模板');metrics=structuredClone(t.metrics);let map={};metrics.forEach(m=>map[m.id]=id());metrics.forEach(m=>{m.id=map[m.id];m.parent=map[m.parent]||''})}let f={id:id(),name,year:y,metrics,stage:'填报中'};db.forms.push(f);fid=f.id;log('新建填报表 '+name);save();editForm()}
