import {maps,colors,roles,uid,copy,floors,blankStep,newTactic,stepFromPositions,snapshot,seed,validateBackup} from './model.js';
import { LocalBookStore, STORAGE_KEY, LARGE_DATA_BYTES } from './storage.js';
import { parseBackup, prepareImport, MAX_BACKUP_BYTES } from './backup.js';
import { callouts } from './callouts.js';
import { moveTacticToTrash, restoreTrashedTactic } from './recycle.js';
import { CloudBookStore } from './cloud-store.js';
const cloudMode=typeof location!=='undefined'&&new URLSearchParams(location.search).get('cloud')==='1';
let bridge=null;
if(cloudMode){try{bridge=window.parent.__cs2Cloud;}catch{}if(!bridge){document.querySelector('#app').textContent='请从登录后的团队页面打开战术库。';throw Error('Missing authenticated team bridge');}}
const storage = cloudMode ? new CloudBookStore(bridge) : new LocalBookStore(() => window.localStorage);
let db = storage.load();
let storageError = Boolean(storage.issue);
const state={map:'Mirage',side:'T',team:db.teams[0].id,id:null,step:0,tool:'select',role:0,selected:null,status:'全部状态',search:'',training:false,labels:true,undo:[],redo:[],routeStart:null,lock:false};
state.id=db.tactics.find(t=>t.map===state.map&&t.team===state.team)?.id;
let saveTimer,toastTimer,releaseLock,gesture,lockGeneration=0,lockQueue=Promise.resolve(),pendingHistoryId=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const current=()=>db.tactics.find(t=>t.id===state.id);
const step=()=>current()?.steps[state.step];
const team=()=>db.teams.find(t=>t.id===state.team);
const phone=()=>matchMedia('(max-width:850px) and (pointer:coarse)').matches;
const editable=()=>!storage.protected&&!state.training&&!state.lock&&!phone()&&(!cloudMode||storage.editable(state.id));
const filtered=()=>db.tactics.filter(t=>t.team===state.team&&t.map===state.map&&t.side===state.side&&(state.status==='全部状态'||t.status===state.status)&&(!state.training||t.status==='可用')&&(t.title+' '+t.tags).toLowerCase().includes(state.search.toLowerCase()));
function toast(s){const e=document.querySelector('#toast');e.textContent=s;e.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.remove('show'),3200);}
function persist(){const ok=storage.save(db);updateStorageUI();return ok;}
function checkpoint(){const t=current();if(!t||!editable())return false;if(!cloudMode&&!t.history.length)t.history.push(snapshot(t,'初始版本'));state.undo.push(copy(t));if(state.undo.length>60)state.undo.shift();state.redo=[];return true;}
function changed(){const t=current();if(!t)return;if(pendingHistoryId&&pendingHistoryId!==t.id)flush();t.updated=Date.now();storage.markDirty();persist();clearTimeout(saveTimer);pendingHistoryId=t.id;saveTimer=setTimeout(flush,1000);}
function flush(){clearTimeout(saveTimer);const t=db.tactics.find(t=>t.id===pendingHistoryId);pendingHistoryId=null;if(cloudMode){storage.drain();return;}if(!t||storage.protected)return;const last=t.history[0];if(!last||last.data.updated!==t.updated){t.history.unshift(snapshot(t));t.history=t.history.slice(0,30);storage.markDirty();persist();}}
function choose(id){flush();state.id=id;state.step=0;state.selected=null;state.undo=[];state.redo=[];state.routeStart=null;render();acquireLock();}
function acquireLock(){if(cloudMode){storage.acquire(state.id);return;}const generation=++lockGeneration;releaseLock?.();releaseLock=null;if(!navigator.locks||!state.id){state.lock=false;render();return;}state.lock=true;const id=state.id;const request=async()=>{if(generation!==lockGeneration)return;await navigator.locks.request('tactic-edit-'+id,{ifAvailable:true},async lock=>{if(state.id!==id||generation!==lockGeneration)return;state.lock=!lock;render();if(!lock)return;await new Promise(resolve=>{releaseLock=resolve;});});};lockQueue=lockQueue.then(request,request);}
const tools=[['select','↖','选择'],['player','⊕','站位'],['route','⤴','路线'],['smoke','◉','Smoke'],['flash','✦','Flash'],['molotov','♨','Molotov'],['he','✹','HE'],['text','T','文字']];
function render(){
 const list=filtered();if(!list.some(t=>t.id===state.id)){const previous=state.id;state.id=list[0]?.id;state.step=0;state.selected=null;state.routeStart=null;state.undo=[];state.redo=[];if(previous!==state.id)queueMicrotask(acquireLock);}
 const t=current();if(t)state.step=Math.min(state.step,t.steps.length-1);
 document.querySelector('#app').innerHTML=`<div class="app ${state.training?'training':''} ${state.lock?'readonly':''}">
 <aside class="sidebar"><div class="brand"><img src="favicon.svg" alt="">战术本<small>CS2</small></div><button class="team-btn" data-action="team"><span class="team-avatar">五</span><span>${esc(team()?.name)}<small>团队空间 · 本地演示</small></span><span style="margin-left:auto">⌄</span></button><nav aria-label="地图"><div class="section-label">地图战术库</div><div class="map-nav">${maps.map((m,i)=>`<button data-map="${m}" class="${m===state.map?'active':''}"><span class="map-symbol">${String(i+1).padStart(2,'0')}</span>${m}<span>${db.tactics.filter(t=>t.map===m&&t.team===state.team).length||'—'}</span></button>`).join('')}</div></nav><div class="sidebar-bottom"><button class="quiet" data-action="team">♧　团队成员 <span class="muted">· 演示</span></button><button class="quiet" data-action="help">ⓘ　使用指南</button><div class="version">本地原型 v0.4<br>协作与云端同步将在后续接入</div></div></aside>
 <main class="workspace"><header class="topbar"><span class="crumb">团队空间　/　<strong>战术库</strong></span><div class="top-actions"><span class="local-label">本地原型</span><span class="muted" id="save-status">${storageError?'保存异常 · 请导出备份':'已保存到本机'}</span><span class="avatar">我</span></div></header><div class="content"><div class="page-heading"><div><div class="eyebrow">战术库 / ${state.side} 方</div><h1>${state.map}<span style="font-size:14px;color:var(--muted);font-weight:400;margin-left:14px">${state.map==='Mirage'?'荒漠迷城':state.map==='Nuke'?'核子危机':''}</span></h1><p>规划每一步，让五个人打出同一个想法。</p></div><div class="heading-actions"><button data-action="recycle" title="查看当前团队已删除的战术">回收站（${db.trash.filter(entry=>entry.tactic.team===state.team).length}）</button><button data-action="export" title="导出本地数据备份">导出备份</button><button class="primary edit-only" data-action="create">＋ 新建战术</button></div></div><div class="mobile-notice">当前为查阅模式。请在电脑上编辑地图和任务。</div><div class="library-bar"><div class="segmented" aria-label="阵营"><button data-side="T" class="${state.side==='T'?'active':''}">T　进攻方</button><button data-side="CT" class="${state.side==='CT'?'active':''}">CT　防守方</button></div><div class="library-controls"><input id="search" aria-label="搜索战术" placeholder="⌕  搜索战术或标签" value="${esc(state.search)}"><select id="status-filter" aria-label="战术状态">${['全部状态','草稿','可用','归档'].map(s=>`<option ${s===state.status?'selected':''}>${s}</option>`).join('')}</select></div></div><div class="tactic-strip">${list.map(x=>`<button class="tactic-card ${x.id===state.id?'active':''}" data-tactic="${x.id}"><strong>${esc(x.title)}</strong><span class="meta"><span>${esc(x.economy)} · ${x.steps.length} 个步骤</span><span class="status ${x.status==='草稿'?'draft':''}">${x.status}</span></span></button>`).join('')}</div>
 ${t?editor(t):`<section class="editor empty"><div class="eyebrow">${state.map} / ${state.side}</div><h2 style="margin-top:15px">${state.search?'没有找到匹配的战术':'从你们的第一套战术开始'}</h2><p>把五人的任务、道具与行动顺序记录在这里。</p><button class="primary edit-only" data-action="create">＋ 新建战术</button></section>`}<footer class="footer"><span>本机保存 · 清除浏览器数据会移除战术，请定期导出备份</span><button class="quiet" style="font-size:12px;padding:0" data-action="sources">底图来源与版本</button></footer></div></main></div>`;
 if(cloudMode){
  document.querySelector('.team-btn small').textContent='团队空间 · 云端';
  document.querySelector('.sidebar-bottom .muted').textContent='';
  document.querySelector('.version').textContent='团队云端 v0.6.1 · 非实时协作';
  document.querySelector('.local-label').textContent='团队云端';
  document.querySelector('.footer > span').textContent='共同编辑 · 同一战术一次由一人编辑 · 未保存时请勿离开';
  document.querySelector('.heading-actions').insertAdjacentHTML('afterbegin','<button data-action="refresh">刷新云端</button><button data-action="import">导入本机备份</button>');
 }
 if(t?.summary){document.querySelector('.editor-head').insertAdjacentHTML('afterend',`<div class="tactic-summary">${esc(t.summary)}</div>`);}
 document.querySelectorAll('[data-task]').forEach(e=>e.maxLength=20000);
 const note=document.querySelector('#step-note');if(note)note.maxLength=10000;
 updateStorageUI();
 bindBoards();
}
function placementRoles(t){
 return `<div class="placement-roles edit-only" role="group" aria-label="选择标注角色"><span>选择角色</span><div class="placement-role-buttons">${t.roles.map((name,i)=>`<button type="button" data-role="${i}" data-placement-role aria-label="地图角色 ${i+1} 号" aria-pressed="${state.role===i}" title="${i+1}号 · ${esc(name)}" style="--role-color:${colors[i]}">${i+1}号</button>`).join('')}</div><strong class="placement-current"><span class="role-number" style="color:${colors[state.role]}">${state.role+1}</span>${esc(t.roles[state.role])}</strong></div>`;
}
function storageMessage(){
 if(cloudMode)return storage.issue?.message||'';
 const kind=storage.issue?.kind;
 if(kind==='corrupt')return storage.issue.recoveryError?'恢复未完成：无法保留原始数据或写入备份。原始记录没有被替换，请先下载原始数据。':'本地记录无法读取。已进入保护模式；当前展示只读示例，不会覆盖原始记录。';
 if(kind==='conflict')return '本地记录已被其他页面修改或移除。已暂停写入，保留当前内容；请先导出，再重新读取。';
 if(kind==='quota')return '浏览器存储空间不足，最近一次保存未成功。旧记录仍在，当前修改可导出；未保存前请勿刷新。';
 if(kind==='unavailable')return storage.protected?'无法访问浏览器存储。当前仅展示只读示例，请允许此站点保存数据后重新读取。':'浏览器暂时无法保存。当前修改仍在此页，请导出备份或重试，未保存前请勿刷新。';
 if(kind==='invalid')return '当前内容超出支持范围或结构异常，未写入本机。请撤销最近修改并重试，或导出当前内容。';
 if(storage.bytes>=LARGE_DATA_BYTES)return `战术数据约 ${(storage.bytes/1024/1024).toFixed(1)} MiB（估算）。建议导出备份；浏览器可用额度各不相同。`;
 return '';
}
function updateStorageUI(){
 if(cloudMode){
  const status=document.querySelector('#save-status');if(status){status.textContent=storage.issue?'尚未保存 · 请处理':storage.mutating?'正在删除或恢复战术…':storage.saving?'正在保存到云端…':storage.dirty?'有未保存修改':'已保存到团队云端';status.classList.toggle('storage-error',Boolean(storage.issue||storage.dirty));}
  document.querySelector('.app')?.classList.toggle('readonly',state.lock||storage.mutating);
  if(storage.mutating){const lockNotice=document.querySelector('.editor > .notice');if(lockNotice)lockNotice.textContent='正在删除或恢复战术，完成前暂时只读。';}
  document.querySelectorAll('[data-task],[data-role-name],#step-name,#step-note').forEach(e=>e.readOnly=!editable());
  let notice=document.querySelector('#storage-notice');
  if(!storage.issue){notice?.remove();return;}
  if(!notice){notice=document.createElement('section');notice.id='storage-notice';notice.className='storage-notice';notice.setAttribute('role','status');document.querySelector('.content')?.prepend(notice);}
  notice.innerHTML=`<p>${esc(storage.issue.message)} 未保存前请勿刷新或离开。</p><div><button data-action="export">导出当前草稿</button><button data-action="retry-save">重试保存</button><button data-action="reload-data">重新读取云端</button></div>`;return;
 }
 storageError=Boolean(storage.issue);
 const status=document.querySelector('#save-status');
 if(status){status.textContent=storage.protected?'数据保护模式':storageError||storage.dirty?'尚未保存 · 请处理':storage.baseline===null?'示例尚未保存':'已保存到本机';status.classList.toggle('storage-error',storageError||storage.dirty);}
 const app=document.querySelector('.app');app?.classList.toggle('readonly',state.lock||storage.protected);
 const hintElement=document.querySelector('#tool-hint');if(hintElement)hintElement.textContent=hint();
 if(storage.protected){document.querySelectorAll('[data-task],[data-role-name],#step-name,#step-note').forEach(e=>e.readOnly=true);}
 let notice=document.querySelector('#storage-notice');
 const message=storageMessage();
 if(!message){notice?.remove();return;}
 if(!notice){notice=document.createElement('section');notice.id='storage-notice';notice.className='storage-notice';notice.setAttribute('role','status');document.querySelector('.content')?.prepend(notice);}
 notice.innerHTML=`<p>${esc(message)}</p><div><button data-action="export">导出当前内容</button>${storage.issue?.kind==='corrupt'?'<button data-action="export-original">下载原始数据</button><button data-action="import">从备份恢复</button>':''}${storage.protected?'<button data-action="reload-data">重新读取本机记录</button>':storageError?'<button data-action="retry-save">重试保存</button>':''}</div>`;
}
function editor(t){const s=step();return `<section class="editor"><div class="editor-head"><div class="editor-title"><h3>${esc(t.title)}</h3><small>${esc(t.target)} · ${esc(t.economy)} · ${t.status}</small></div><div class="heading-actions">${state.training?'<button data-action="exit-training">退出讲解　Esc</button>':`<button data-action="history">◷ 历史</button><button class="edit-only" data-action="metadata">编辑信息</button><button class="danger edit-only" data-action="delete-tactic">删除战术</button><button class="primary" data-action="training" ${t.status!=='可用'?'disabled title="请先将战术状态设为可用"':''}>▷ 讲解模式</button>`}</div></div>${state.lock?`<div class="notice">${cloudMode?'当前只读：正在申请编辑权、队友正在编辑，或连接暂不可用。':'此战术正在另一个标签页编辑，当前只读。'}<button data-action="retry-lock">重新尝试编辑</button></div>`:''}<div class="editor-grid"><div class="board-area"><div class="board-toolbar edit-only" aria-label="地图工具">${tools.map(([key,symbol,label])=>`<button data-tool="${key}" title="${label}" class="${state.tool===key?'active':''}">${symbol} ${label}</button>`).join('')}<span class="toolbar-divider"></span><button data-action="undo" title="撤销 Ctrl / ⌘ Z" ${state.undo.length?'':'disabled'}>↶</button><button data-action="redo" title="重做" ${state.redo.length?'':'disabled'}>↷</button><button data-action="delete-mark" ${state.selected?'':'disabled'} title="删除选中标注">⌫</button></div>${placementRoles(t)}<div class="board-wrap"><div class="boards ${floors(t.map).length>1?'multi':''}">${floors(t.map).map(f=>board(t,s,f)).join('')}</div><div class="map-hint"><span id="tool-hint">${hint()}</span><button class="quiet" style="font-size:12px;padding:0" data-action="labels">${state.labels?'隐藏':'显示'}点位</button></div><div class="role-legend map-hint">${t.roles.map((r,i)=>`<span><i class="role-dot" style="background:${colors[i]}"></i>${i+1} ${esc(r)}</span>`).join('')}</div></div></div><aside class="tasks-panel"><div class="panel-heading"><h3>角色任务</h3><span class="muted" style="font-size:12px">步骤 ${state.step+1} / ${t.steps.length}</span></div>${t.roles.map((r,i)=>`<div class="role-card"><div class="role-header"><button class="role-select ${state.role===i?'active':''}" data-role="${i}" aria-label="选择 ${i+1} 号角色" aria-pressed="${state.role===i}" title="选择 ${i+1} 号角色"><span class="role-number" style="color:${colors[i]}">${i+1}</span></button><input aria-label="${i+1}号角色名称" data-role-name="${i}" value="${esc(r)}" maxlength="16" ${!editable()?'readonly':''}></div><textarea data-task="${i}" aria-label="${i+1}号任务" placeholder="记录 ${i+1} 号在这一步的任务…" ${!editable()?'readonly':''}>${esc(s.tasks[i])}</textarea></div>`).join('')}</aside></div><div class="step-bar"><span class="step-caption">战术步骤</span><div class="step-list">${t.steps.map((s,i)=>`<button class="step ${state.step===i?'active':''}" data-step="${i}"><b>${String(i+1).padStart(2,'0')}</b>${esc(s.name)}</button>`).join('')}</div>${state.training?`<button data-action="prev" ${state.step===0?'disabled':''}>上一步</button><button data-action="next" ${state.step===t.steps.length-1?'disabled':''}>下一步</button>`:'<button class="quiet edit-only" data-action="add-step">＋ 添加步骤</button>'}</div><div class="step-details edit-only"><input aria-label="步骤名称" id="step-name" value="${esc(s.name)}" maxlength="50"><textarea aria-label="步骤说明" id="step-note" placeholder="执行口令、注意事项…">${esc(s.note)}</textarea><button data-action="step-up" title="步骤前移" ${state.step===0?'disabled':''}>↑</button><button data-action="step-down" title="步骤后移" ${state.step===t.steps.length-1?'disabled':''}>↓</button><button data-action="delete-step" title="删除步骤" ${t.steps.length===1?'disabled':''}>删除</button></div>${state.training?`<div class="notice" style="border:0;border-radius:0">${esc(s.note||'使用左右方向键切换步骤。')}</div>`:''}</section>`;}
function hint(){if(storage.protected||state.lock)return '当前只读 · 可以查阅、讲解与导出';if(state.training)return '← → 切换步骤 · Esc 退出';if(phone())return '地图标注与五人任务';if(state.tool==='route')return state.routeStart?'点击终点完成路线 · Esc 取消':'依次点击起点与终点绘制路线';if(state.tool==='select')return '拖动标注调整位置 · Delete 删除 · ⌘ / Ctrl Z 撤销';if(state.tool==='player')return `已选 ${state.role+1} 号 · 点击地图放置；点击上方其他编号切换`;return '点击地图添加标注 · 颜色对应当前角色';}
function board(t,s,f){const file=t.map.toLowerCase()+(f==='lower'?'_lower':'');return `<div class="floor">${floors(t.map).length>1?`<div class="floor-label">${f==='upper'?'上层':'下层'}</div>`:''}<svg class="map-svg" data-floor="${f}" viewBox="0 0 1000 1000" role="img" aria-label="${t.map} ${f==='upper'?'上层':'下层'}战术地图"><defs>${colors.map((c,i)=>`<marker id="arrow-${f}-${i}" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L6,3 z" fill="${c}"/></marker>`).join('')}</defs><image href="maps/${file}.png" width="1000" height="1000"/><g>${state.labels?(callouts[t.map]?.[f]||[]).map(([x,y,n])=>`<text class="callout" x="${x}" y="${y}" text-anchor="middle">${n}</text>`).join(''):''}</g><g class="marks">${s.marks.filter(m=>m.floor===f).map(markSvg).join('')}</g></svg></div>`;}
function markSvg(m){const c=colors[m.role];let body;if(m.kind==='route')body=`<path d="M${m.x} ${m.y} L${m.x2} ${m.y2}" stroke="${c}" stroke-width="6" stroke-dasharray="12 7" marker-end="url(#arrow-${m.floor}-${m.role})" fill="none"/><path d="M${m.x} ${m.y} L${m.x2} ${m.y2}" stroke="transparent" stroke-width="28"/>`;else if(m.kind==='player')body=`<circle cx="${m.x}" cy="${m.y}" r="22" fill="${c}" stroke="#101515" stroke-width="5"/><text x="${m.x}" y="${m.y+8}" text-anchor="middle" font-size="25" font-weight="800" fill="#162018">${m.role+1}</text>`;else if(m.kind==='text')body=`<text x="${m.x}" y="${m.y}" fill="${c}" stroke="#111" stroke-width="6" paint-order="stroke" font-size="27" font-weight="600">${esc(m.text)}</text>`;else{const symbols={smoke:'S',flash:'✦',molotov:'M',he:'H'};body=`${m.kind==='smoke'?`<circle cx="${m.x}" cy="${m.y}" r="38" fill="${c}26" stroke="${c}" stroke-width="2" stroke-dasharray="5 5"/>`:''}<rect x="${m.x-17}" y="${m.y-17}" width="34" height="34" rx="8" fill="#17211ce6" stroke="${c}" stroke-width="3"/><text x="${m.x}" y="${m.y+7}" text-anchor="middle" font-size="23" font-weight="700" fill="${c}">${symbols[m.kind]}</text>`;}return `<g class="mark" data-mark="${esc(m.id)}">${body}${state.selected===m.id&&!state.training?`<circle cx="${m.x}" cy="${m.y}" r="32" fill="none" stroke="white" stroke-width="2" stroke-dasharray="4 4"/>`:''}</g>`;}
function repaint(){document.querySelectorAll('.map-svg').forEach(svg=>{svg.querySelector('.marks').innerHTML=step().marks.filter(m=>m.floor===svg.dataset.floor).map(markSvg).join('');});const h=document.querySelector('#tool-hint');if(h)h.textContent=hint();const d=document.querySelector('[data-action="delete-mark"]');if(d)d.disabled=!state.selected;const u=document.querySelector('[data-action="undo"]');if(u)u.disabled=!state.undo.length;}
function bindBoards(){document.querySelectorAll('.map-svg').forEach(svg=>{const point=e=>{const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());return {x:Math.max(10,Math.min(990,p.x)),y:Math.max(10,Math.min(990,p.y))};};svg.addEventListener('pointerdown',e=>{if(!editable()||e.button!==0)return;const p=point(e),floor=svg.dataset.floor;const id=e.target.closest('[data-mark]')?.dataset.mark;
 if(state.tool==='select'){state.selected=id||null;if(id&&checkpoint()){const mark=step().marks.find(m=>m.id===id);gesture={id,start:p,initial:copy(mark),svg};svg.setPointerCapture(e.pointerId);}repaint();return;}
 if(state.tool==='route'){if(!state.routeStart){state.routeStart={...p,floor};repaint();return;}if(state.routeStart.floor!==floor){toast('请在同一楼层完成路线；跨层行动使用下一步骤表达。');return;}if(!checkpoint())return;step().marks.push({id:uid(),kind:'route',role:state.role,...state.routeStart,x2:p.x,y2:p.y});state.routeStart=null;changed();repaint();return;}
 if(state.tool==='text'){openDialog('添加地图文字',`<form id="text-form" class="form-grid"><label>文字内容<input name="text" required maxlength="40" autofocus></label><div class="dialog-actions"><button type="submit" class="primary">添加标注</button></div></form>`);document.querySelector('#text-form').onsubmit=e=>{e.preventDefault();const text=new FormData(e.target).get('text').trim();if(!text||!checkpoint())return;step().marks.push({id:uid(),kind:'text',role:state.role,floor,...p,text});closeDialog();changed();repaint();};return;}
 if(!checkpoint())return;if(state.tool==='player')step().marks=step().marks.filter(m=>!(m.kind==='player'&&m.role===state.role));step().marks.push({id:uid(),kind:state.tool,role:state.role,floor,...p});changed();repaint();});
 svg.addEventListener('pointermove',e=>{if(!gesture||gesture.svg!==svg)return;const p=point(e);const m=step().marks.find(m=>m.id===gesture.id);const dx=p.x-gesture.start.x,dy=p.y-gesture.start.y;m.x=gesture.initial.x+dx;m.y=gesture.initial.y+dy;if(m.kind==='route'){m.x2=gesture.initial.x2+dx;m.y2=gesture.initial.y2+dy;}repaint();});svg.addEventListener('pointerup',()=>{if(gesture){gesture=null;changed();}});svg.addEventListener('pointercancel',()=>{if(gesture){const i=step().marks.findIndex(m=>m.id===gesture.id);step().marks[i]=gesture.initial;gesture=null;repaint();}});});}
function openDialog(title,body){const d=document.querySelector('#dialog');d.innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button class="quiet" data-action="close" aria-label="关闭">✕</button></div>${body}`;d.showModal();}
function closeDialog(){document.querySelector('#dialog').close();}
function metadata(create=false){const t=create?newTactic(state.map,state.side,'',state.team):current();openDialog(create?'新建战术':'战术信息',`<form id="tactic-form" class="form-grid"><label>战术名称<input name="title" value="${esc(t.title)}" required maxlength="70" placeholder="例如：A 点三烟同步爆弹" autofocus></label><div class="form-row"><label>进攻 / 防守目标<select name="target">${['A 点','B 点','中路','全图'].map(v=>`<option ${t.target===v?'selected':''}>${v}</option>`).join('')}</select></label><label>经济类型<select name="economy">${['Full buy','Force buy','Eco','Pistol'].map(v=>`<option ${t.economy===v?'selected':''}>${v}</option>`).join('')}</select></label></div><label>标签（用逗号分隔）<input name="tags" value="${esc(t.tags)}" maxlength="120"></label><label>简短说明<textarea name="summary" rows="3" maxlength="1000">${esc(t.summary)}</textarea></label><label>战术状态<select name="status">${['草稿','可用','归档'].map(v=>`<option ${t.status===v?'selected':''}>${v}</option>`).join('')}</select></label><div class="dialog-actions"><button type="button" data-action="close">取消</button><button class="primary" type="submit">${create?'创建战术':'保存修改'}</button></div></form>`);document.querySelector('#tactic-form').onsubmit=async e=>{e.preventDefault();if(!editable())return;const values=Object.fromEntries(new FormData(e.target));if(!values.title.trim())return;if(!create&&!checkpoint())return;Object.assign(t,values,{title:values.title.trim(),updated:Date.now()});if(cloudMode&&create){const button=e.target.querySelector('button[type="submit"]');button.disabled=true;try{await storage.create(t);closeDialog();state.status='全部状态';state.search='';choose(t.id);toast('战术已创建并保存到团队云端。');}catch(error){toast(error.message);button.disabled=false;}return;}closeDialog();if(create){db.tactics.push(t);state.status='全部状态';state.search='';choose(t.id);}changed();render();toast((create?'战术已创建':'战术信息已更新')+(storage.dirty?'（尚未保存，请处理页面提示）':''));};}
async function history(){flush();if(cloudMode)await storage.drain();const t=current();openDialog('修改历史',`<p class="notice">${cloudMode?'历史保存在团队云端；最多 30 版，超过 2 MiB 时移除最旧版本。未保存草稿不会出现在历史中。':'记录保存在当前浏览器，最多保留最近 30 个版本。恢复前会保留当前版本。'}</p><div class="history-list">${t.history.length?t.history.map(h=>`<div class="history-row"><div>${esc(h.label)}<small>${new Date(h.at).toLocaleString('zh-CN')} · ${esc(h.by)}</small></div><button data-restore="${esc(h.id)}" ${!editable()?'disabled':''}>恢复</button></div>`).join(''):'暂无历史。编辑后会自动记录。'}</div>`);}
function restore(id){if(!editable())return;const t=current(),h=t.history.find(h=>h.id===id);if(!h)return;closeDialog();openDialog('恢复这个版本？','<p>当前内容也会保留在修改历史中，可以再次恢复。</p><div class="dialog-actions"><button data-action="close">取消</button><button class="primary" id="confirm-restore">恢复版本</button></div>');document.querySelector('#confirm-restore').onclick=()=>{if(!checkpoint())return;const history=cloudMode?t.history:[snapshot(t,'恢复前备份'),...t.history].slice(0,30);Object.assign(t,copy(h.data),{history,updated:Date.now()});state.step=0;closeDialog();changed();render();toast('已恢复所选版本');};}
function showTeam(){if(cloudMode){bridge.leave();return;}openDialog('团队空间 · 本地演示',`<p class="notice">这里展示未来的团队结构。当前没有真实账号、邀请链接或云端同步；所有成员均为演示数据。</p><div class="form-grid"><label>切换演示团队<select id="team-switch">${db.teams.map(t=>`<option value="${t.id}" ${t.id===state.team?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label></div><div>${team().members.map(m=>`<div class="member-row"><span>${esc(m)}</span><span class="muted">${m.includes('队长')?'邀请及成员管理':'共同编辑战术'}</span></div>`).join('')}</div><p class="muted">正式版：队长邀请成员，所有成员可编辑战术；同一战术编辑时暂时锁定。</p>`);document.querySelector('#team-switch').onchange=e=>{flush();state.team=e.target.value;closeDialog();state.id=null;render();acquireLock();};}
function download(raw,name,type='application/json'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([raw],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function exportData(){flush();download(JSON.stringify(db,null,2),`CS2战术备份-${new Date().toISOString().slice(0,10)}.json`);toast('已发起下载，请确认文件已保存；下载不代表已保存到浏览器。');}
const actions={create:()=>metadata(true),metadata:()=>metadata(false),history,team:showTeam,export:exportData,close:closeDialog,'retry-lock':acquireLock,labels:()=>{state.labels=!state.labels;render();},'add-step':()=>{if(!checkpoint())return;const s=stepFromPositions(step());current().steps.splice(state.step+1,0,s);state.step++;state.selected=null;state.routeStart=null;changed();render();toast('新步骤仅保留站位，请填写本阶段任务。');},'delete-step':()=>{if(!editable()||current().steps.length===1)return;openDialog('删除当前步骤？','<p>删除后可以通过撤销或历史恢复。</p><div class="dialog-actions"><button data-action="close">取消</button><button class="danger" id="confirm-delete-step">删除步骤</button></div>');document.querySelector('#confirm-delete-step').onclick=()=>{if(!checkpoint())return;current().steps.splice(state.step,1);state.step=Math.max(0,state.step-1);closeDialog();changed();render();};},'step-up':()=>moveStep(-1),'step-down':()=>moveStep(1),'delete-mark':()=>{if(!state.selected||!checkpoint())return;step().marks=step().marks.filter(m=>m.id!==state.selected);state.selected=null;changed();render();},undo:()=>undo(false),redo:()=>undo(true),training:async()=>{if(current()?.status!=='可用')return;flush();state.training=true;state.step=0;render();try{await document.documentElement.requestFullscreen();}catch{}},'exit-training':()=>{state.training=false;render();if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});},prev:()=>switchStep(state.step-1),next:()=>switchStep(state.step+1),help:()=>openDialog('使用指南',`<div class="form-grid"><p>① 选择地图与 T / CT 阵营，创建或打开战术。</p><p>② 点击“站位”，在地图上方选择 1—5 号，再点击地图放置；路线和道具也使用当前所选角色的颜色。选择工具可以拖动标注。</p><p>③ 添加步骤仅保留当前的五人站位，任务、说明、路线、道具和文字标注都会清空。</p><p>④ 将状态改为“可用”，即可进入讲解模式，用方向键逐步展示。</p><p>⑤ “删除战术”会把整套战术移入回收站；在页面上方的“回收站”可以恢复，任务、标注和历史均保留。回收站也包含在导出的备份内。</p><p>快捷键：⌘ / Ctrl Z 撤销，Shift Z 重做，Delete 删除标注，Esc 取消路线或退出讲解。</p><p class="notice">手机以查阅为主。所有数据只保存在此浏览器，建议定期导出备份。示例战术只用于交互验证。</p><button data-action="import">导入备份</button></div>`),sources:()=>openDialog('地图素材',`<p>雷达底图来自公开游戏素材提取仓库 <a href="https://github.com/MurkyYT/cs2-map-icons" target="_blank" rel="noreferrer">MurkyYT/cs2-map-icons</a>，游戏资源版权归原权利人所有。</p><p>底图保存在本地，更新记录见 <a href="maps/sources.json" target="_blank">素材清单</a>。本原型不承诺与当前游戏补丁完全一致。</p><p>Dust2 / Mirage / Inferno / Ancient / Nuke / Anubis / Cache / Overpass / Train / Vertigo 第一批共 109 处中文点位已按队伍反馈确认；新增点位仍需确认后再补充。</p><p id="cache-source">Cache 使用历史底图，不保证与当前游戏版本一致。</p>`)};

// A rejected delete/restore candidate never becomes the displayed library.
async function commitCloudRecycle(build,id){await storage.commit(build,id);db=storage.db;state.undo=[];state.redo=[];state.selected=null;state.routeStart=null;}
function commitRecycleChange(build){
 flush();
 if(storage.protected||storage.dirty)throw Error('请先处理保存异常并保存当前修改，再删除或恢复战术。');
 const candidate=build();
 const ok=storage.save(candidate);updateStorageUI();
 if(!ok)throw Error('操作未生效：无法保存，原战术和回收站均未改变。处理保存提示后可再次确认。');
 db=candidate;state.undo=[];state.redo=[];state.selected=null;state.routeStart=null;
}
function deleteTactic(){
 if(!editable()||!current())return;
 const t=current(),id=t.id,teamId=state.team;
 openDialog('删除整套战术？',`<p>将“<strong>${esc(t.title)}</strong>”移入回收站，包含 ${t.steps.length} 个步骤、所有任务、标注和历史。</p><p class="notice">可在页面上方“回收站”恢复，不会自动清空。${cloudMode?'回收站保存在团队云端。':'回收站只保存在本浏览器，请定期导出备份。'}</p><p id="recycle-error" role="alert"></p><div class="dialog-actions"><button data-action="close" autofocus>取消</button><button class="danger" id="confirm-delete-tactic">移入回收站</button></div>`);
 document.querySelector('#confirm-delete-tactic').onclick=async()=>{
  if(!editable()||current()?.id!==id||state.team!==teamId)return;
  try{
   if(cloudMode)await commitCloudRecycle(book=>moveTacticToTrash(book,id,teamId),id);else commitRecycleChange(()=>moveTacticToTrash(db,id,teamId));
   closeDialog();state.id=null;state.step=0;render();acquireLock();toast('战术已移入回收站，可随时恢复。');
  }catch(error){document.querySelector('#recycle-error').textContent=error.message;}
 };
}
function showRecycle(){
 const entries=db.trash.filter(entry=>entry.tactic.team===state.team);
 openDialog('回收站 · '+team().name,`<p class="notice">仅显示当前团队的已删除战术，覆盖全部地图与阵营。恢复会保留原步骤、标注、状态和历史；不会自动清空。回收站也包含在备份中。</p><p id="recycle-error" role="alert"></p><div class="trash-list">${entries.length?entries.map(({tactic:t,deletedAt})=>`<div class="trash-row"><div class="trash-info"><strong>${esc(t.title)}</strong><small>${t.map} · ${t.side} · ${t.steps.length} 个步骤 · ${esc(t.status)}</small><small>删除于 ${new Date(deletedAt).toLocaleString('zh-CN')}</small></div><button data-recycle-restore="${esc(t.id)}" ${!editable()?'disabled':''}>恢复战术</button></div>`).join(''):'<p class="muted">回收站为空。</p>'}</div>`);
 document.querySelectorAll('[data-recycle-restore]').forEach(button=>button.onclick=async()=>{
  if(!editable())return;
  try{
   const id=button.dataset.recycleRestore,teamId=state.team;
   if(cloudMode)await commitCloudRecycle(book=>restoreTrashedTactic(book,id,teamId),id);else commitRecycleChange(()=>restoreTrashedTactic(db,id,teamId));
   const restored=db.tactics.find(t=>t.id===id&&t.team===teamId);
   state.map=restored.map;state.side=restored.side;state.search='';state.status='全部状态';
   closeDialog();choose(id);toast('战术已恢复，可继续编辑。');
  }catch(error){document.querySelector('#recycle-error').textContent=error.message;}
 });
}
actions['delete-tactic']=deleteTactic;
actions.recycle=showRecycle;
function moveStep(delta){const t=current(),next=state.step+delta;if(next<0||next>=t.steps.length||!checkpoint())return;[t.steps[state.step],t.steps[next]]=[t.steps[next],t.steps[state.step]];state.step=next;changed();render();}
function switchStep(i){if(!current()||i<0||i>=current().steps.length)return;state.step=i;state.selected=null;state.routeStart=null;render();}
function undo(redo){if(!editable())return;const from=redo?state.redo:state.undo,to=redo?state.undo:state.redo;if(!from.length)return;const t=current();to.push(copy(t));const old=from.pop();old.history=t.history;db.tactics[db.tactics.indexOf(t)]=old;state.step=Math.min(state.step,old.steps.length-1);state.selected=null;changed();render();}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;if(b.dataset.action){const mutation=['create','metadata','add-step','delete-step','step-up','step-down','delete-mark','delete-tactic','undo','redo'];if(mutation.includes(b.dataset.action)&&!editable())return;actions[b.dataset.action]?.();}else if(b.dataset.map){flush();state.map=b.dataset.map;state.search='';state.status='全部状态';state.id=null;render();acquireLock();}else if(b.dataset.side){flush();state.side=b.dataset.side;state.id=null;render();acquireLock();}else if(b.dataset.tactic)choose(b.dataset.tactic);else if(b.dataset.tool){state.tool=b.dataset.tool;state.routeStart=null;render();}else if(b.dataset.role){state.role=Number(b.dataset.role);if(b.dataset.placementRole!==undefined&&state.tool==='select')state.tool='player';render();}else if(b.dataset.step)switchStep(Number(b.dataset.step));else if(b.dataset.restore)restore(b.dataset.restore);});
document.addEventListener('input',e=>{const el=e.target;if(el.id==='search'){state.search=el.value;const pos=el.selectionStart;flush();render();const s=document.querySelector('#search');s.focus();s.setSelectionRange(pos,pos);acquireLock();return;}if(!editable())return;if(el.matches('[data-task], [data-role-name], #step-name, #step-note')){if(!el.dataset.editing){checkpoint();el.dataset.editing='true';}if(el.dataset.task!==undefined)step().tasks[Number(el.dataset.task)]=el.value;if(el.dataset.roleName!==undefined)current().roles[Number(el.dataset.roleName)]=el.value;if(el.id==='step-name')step().name=el.value;if(el.id==='step-note')step().note=el.value;changed();}});
document.addEventListener('focusout',e=>{if(e.target.dataset?.editing){delete e.target.dataset.editing;if(e.target.id==='step-name'){const b=document.querySelector(`button[data-step="${state.step}"]`);if(b)b.innerHTML=`<b>${String(state.step+1).padStart(2,'0')}</b>${esc(step().name||'未命名步骤')}`;}}});
document.addEventListener('change',e=>{if(e.target.id==='status-filter'){flush();state.status=e.target.value;render();acquireLock();}});
document.addEventListener('keydown',e=>{if(document.querySelector('#dialog').open)return;if(['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return;if(e.key==='Escape'){state.routeStart=null;if(state.training)actions['exit-training']();else repaint();}if(state.training&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){e.preventDefault();switchStep(state.step+(e.key==='ArrowRight'?1:-1));}if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);}if(e.key==='Delete'||e.key==='Backspace'){if(state.selected){e.preventDefault();actions['delete-mark']();}}});
window.addEventListener('beforeunload',e=>{flush();if(storage.dirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('pagehide',e=>{releaseLock?.();if(cloudMode){if(e.persisted){for(const id of storage.leases.keys())storage.release(id);storage.onlock(true);}else storage.dispose();}});
window.addEventListener('pageshow',e=>{if(e.persisted){if(cloudMode)storage.acquire(state.id,true);else acquireLock();}});
window.addEventListener('storage',e=>{if(cloudMode||e.key!==STORAGE_KEY&&e.key!==null)return;flush();const result=storage.acceptExternal(e.key===null?null:e.newValue);if(result.changed){db=result.data;if(!db.teams.some(t=>t.id===state.team))state.team=db.teams[0].id;state.undo=[];state.redo=[];if(document.querySelector('#dialog').open){closeDialog();toast('本机记录已更新，请重新打开编辑窗口。');}render();acquireLock();}else updateStorageUI();});
// Keep presentation usable when embedded browsers decline or leave native fullscreen.
actions['export-original']=()=>{if(typeof storage.baseline==='string'){download(storage.baseline,`CS2原始记录-${Date.now()}.txt`,'text/plain');toast('已发起原始记录下载；文件保持原样，可能不是有效备份。');}};
actions['retry-save']=()=>{flush();if(persist())toast('当前内容已保存到本机。');};
actions['reload-data']=()=>{openDialog('重新读取本机记录？','<p>会重新载入浏览器中已保存的内容。若本页还有未保存修改，请先导出；重新载入不会合并这些修改。</p><div class="dialog-actions"><button data-action="export">导出当前内容</button><button data-action="close">取消</button><button id="confirm-reload">重新载入</button></div>');document.querySelector('#confirm-reload').onclick=()=>location.reload();};
actions.import=()=>{
 if(storage.protected&&storage.issue?.kind!=='corrupt'){toast('请先导出当前内容并重新读取本机记录，再导入。');return;}
 closeDialog();
 const recovery=storage.issue?.kind==='corrupt';
 openDialog(recovery?'从备份恢复':'导入备份',`<p class="notice">${recovery?'恢复前会在本机另存原始记录；不能成功保留原始记录时将停止恢复。建议也先下载原始数据。':'导入的团队和战术会作为副本添加，不覆盖现有内容；只有保存成功才生效。'}</p><label>选择备份文件<input type="file" id="backup-file" accept=".json,application/json"></label><p id="import-error" role="alert"></p>`);
 document.querySelector('#backup-file').onchange=async e=>{
  const file=e.target.files[0],dialog=document.querySelector('#dialog'),input=e.target;
  if(!file)return;input.disabled=true;
  try{
   if(file.size>MAX_BACKUP_BYTES)throw Error('备份超过 20 MB，请选择较小的文件。');
   const incoming=parseBackup(await file.text());
   if(!input.isConnected||!dialog.open)return;
   openDialog(recovery?'确认恢复备份':'确认导入备份',`<p>已检查 ${incoming.teams.length} 个团队、${incoming.tactics.length} 套战术、${incoming.trash.length} 套回收站战术。</p><p>${recovery?'备份将替换无法读取的当前记录。原始记录会先独立保存在本机。':'将新建带“（导入）”后缀的团队，现有团队和战术保持不变。'}</p><p id="import-error" role="alert"></p><div class="dialog-actions"><button data-action="close">取消</button><button class="primary" id="confirm-import">${recovery?'恢复并保存':'导入并保存'}</button></div>`);
   document.querySelector('#confirm-import').onclick=()=>{
    try{
     flush();
     const candidate=recovery?incoming:prepareImport(db,incoming);
     const ok=recovery?storage.restore(candidate):storage.save(candidate);
     updateStorageUI();
     if(!ok){document.querySelector('#import-error').textContent='未导入：写入失败，现有记录未被此导入替换。请检查页面的保存提示后重试。';return;}
     db=candidate;state.undo=[];state.redo=[];
     if(recovery){state.team=db.teams[0].id;state.id=null;state.step=0;}
     closeDialog();render();acquireLock();toast(recovery?'备份已恢复并保存，原始记录已另外保留。':`已导入并保存 ${incoming.tactics.length} 套战术，请在团队空间切换查看。`);
    }catch(error){document.querySelector('#import-error').textContent=error.message||'导入失败，现有内容未修改。';}
   };
  }catch(error){if(input.isConnected&&dialog.open){document.querySelector('#import-error').textContent=error.message||'无法读取备份文件';input.disabled=false;input.value='';}}
 };
};
const media=matchMedia('(max-width:850px) and (pointer:coarse)');media.addEventListener('change',()=>render());
function registerAgentTools(){const context=document.modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();const tools=[{name:'read_tactic_book',description:'读取当前浏览器战术列表及当前战术，返回当前团队的战术数据。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute:()=>({tactics:db.tactics.filter(t=>t.team===state.team).map(({id,title,map,side,status})=>({id,title,map,side,status})),current:current()?copy(current()):null})},{name:'open_tactic_step',description:'打开当前团队已有战术的指定步骤，仅改变视图，不编辑战术。step 为从 1 开始的步骤编号。',inputSchema:{type:'object',properties:{tacticId:{type:'string'},step:{type:'integer',minimum:1}},required:['tacticId','step'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute:input=>{const t=db.tactics.find(t=>t.id===input?.tacticId);if(!t||t.team!==state.team||!Number.isInteger(input.step)||input.step<1||input.step>t.steps.length)throw Error('战术或步骤不存在');flush();state.training=false;state.team=t.team;state.map=t.map;state.side=t.side;state.status='全部状态';state.search='';choose(t.id);switchStep(input.step-1);return {id:t.id,title:t.title,step:input.step,name:step().name};}}];for(const tool of tools)try{Promise.resolve(context.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{});}catch{}window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});}
if(cloudMode){
 storage.onchange=updateStorageUI;
 storage.onlock=locked=>{const changed=state.lock!==locked;state.lock=locked;if(changed)render();else updateStorageUI();};
 storage.onrows=book=>{db=book;render();};
 actions['retry-save']=async()=>{if(await storage.retry())toast('当前草稿已保存到团队云端。');};
 actions['reload-data']=()=>{
  openDialog('重新读取云端？','<p>如果还有未保存草稿，请先导出。确认后会放弃本页草稿，读取团队当前版本。</p><div class="dialog-actions"><button data-action="export">导出当前草稿</button><button data-action="close">取消</button><button id="confirm-cloud-reload">放弃草稿并重新读取</button></div>');
  document.querySelector('#confirm-cloud-reload').onclick=async()=>{if(storage.saving){toast('正在等待保存结果，请稍后再试。');return;}storage.pending.clear();storage.dirty=false;storage.issue=null;closeDialog();try{await storage.refresh();toast('云端战术已刷新。');}catch(error){toast(error.message);}};
 };
 actions.refresh=async()=>{try{await storage.refresh();toast('团队战术库已刷新。');}catch(error){toast(error.message);}};
 actions.import=cloudImport;
 actions.export=exportCloud;
 actions.help=()=>openDialog('团队协作指南','<p>先选择地图和 T / CT 阵营。站位、五人任务、步骤、讲解模式与原编辑器相同。</p><p>保存由团队云端确认。同一战术一次由一人编辑；队友正在编辑时可只读查阅，释放后点击“重新尝试编辑”。离开后编辑权最多约 90 秒自动过期。</p><p>点击“刷新云端”读取队友新增的战术；这不是实时协作，不会自动替换你正在输入的内容。</p><p>网络中断时草稿只保留在当前页面，请重试保存或导出。删除进入团队回收站，可以恢复。</p><p>导入本机备份会先让你选择来源团队，再把副本上传到当前真实团队，不覆盖现有记录。</p>');
 window.__cs2Editor={dirty:()=>storage.dirty||storage.saving,dispose:()=>storage.dispose()};
}
async function exportCloud(){
 flush();const candidate=copy(db),items=[...candidate.tactics,...candidate.trash.map(e=>e.tactic)];let index=0,complete=true;
 toast('正在准备备份（包含团队战术、回收站和历史）…');
 const worker=async()=>{while(index<items.length){const tactic=items[index++];try{const row=await bridge.get(tactic.id);if(storage.baseline.get(tactic.id)?.version===row.version)tactic.history=copy(row.tactic.history);else complete=false;}catch{complete=false;}}};
 await Promise.all(Array.from({length:Math.min(4,items.length)},worker));if(storage.disposed)return;
 download(JSON.stringify(candidate,null,2),`CS2团队备份-${new Date().toISOString().slice(0,10)}.json`);
 toast(complete?'已发起团队备份下载，包含当前草稿；请确认文件已保存。':'已导出当前页面内容；部分云端历史读取失败或版本变化，历史可能不完整。');
}
function cloudImport(){
 if(storage.dirty||storage.saving){toast('请先处理未保存修改，再导入。');return;}
 openDialog('导入本机备份',`<p class="notice">先在“本机战术与备份”页面导出 JSON。这里仅上传你选择的一个来源团队到“${esc(team().name)}”，生成副本，不会上传其他团队或覆盖旧记录。回收站与历史也会导入。</p><label>选择备份文件<input type="file" id="cloud-backup-file" accept=".json,application/json"></label><p id="import-error" role="alert"></p>`);
 document.querySelector('#cloud-backup-file').onchange=async e=>{
  const input=e.target,file=input.files[0];if(!file)return;input.disabled=true;
  try{
   if(file.size>MAX_BACKUP_BYTES)throw Error('备份超过 20 MB，请选择较小文件。');
   const incoming=parseBackup(await file.text());if(!input.isConnected)return;
   openDialog('确认上传到团队云端',`<p>目标团队：<strong>${esc(team().name)}</strong>。备份包含 ${incoming.tactics.length} 套战术及 ${incoming.trash.length} 套回收站战术。</p><label>仅导入这个来源团队<select id="cloud-source-team">${incoming.teams.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}（${incoming.tactics.filter(x=>x.team===t.id).length} 套战术，${incoming.trash.filter(x=>x.tactic.team===t.id).length} 套已删除）</option>`).join('')}</select></label><p class="notice">选择内容会与当前团队成员共享。最多 200 套（含回收站）；每套正文不超过 256 KiB，历史最多 30 版且合计不超过 2 MiB。批量逐套保存；中断时已经成功的副本不会回滚。</p><p id="import-error" role="alert"></p><div class="dialog-actions"><button data-action="close">取消</button><button class="primary" id="confirm-cloud-import">确认上传副本</button></div>`);
   document.querySelector('#confirm-cloud-import').onclick=async()=>{
    const button=document.querySelector('#confirm-cloud-import'),selected=document.querySelector('#cloud-source-team').value;
    button.disabled=true;document.querySelectorAll('#dialog button[data-action="close"]').forEach(b=>b.disabled=true);
    try{const count=await storage.importCopies(incoming,selected,(n,total)=>{document.querySelector('#import-error').textContent=`已确认上传 ${n}/${total} 套…`;});closeDialog();db=storage.db;state.id=null;render();acquireLock();toast(`已上传 ${count} 套副本到团队云端。`);}
    catch(error){db=storage.db;document.querySelector('#import-error').textContent=error.message;document.querySelectorAll('#dialog button[data-action="close"]').forEach(b=>b.disabled=false);}
   };
  }catch(error){if(input.isConnected){document.querySelector('#import-error').textContent=error.message;input.disabled=false;input.value='';}}
 };
}
render();acquireLock();registerAgentTools();
