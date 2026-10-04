export const maps = ['Dust2','Mirage','Inferno','Ancient','Nuke','Anubis','Cache','Overpass','Train','Vertigo'];
export const colors = ['#efb65b','#72b5ff','#bd8dff','#7adaae','#f2839d'];
export const roles = ['突破','补枪','道具','策应','断后'];
export const CURRENT_SCHEMA = 2;
export const uid = () => crypto.randomUUID();
export const copy = value => structuredClone(value);
export const floors = map => ['Nuke','Vertigo','Train'].includes(map) ? ['upper','lower'] : ['upper'];
export function blankStep(name='开局准备') { return {id:uid(),name,note:'',tasks:roles.map(()=>''),marks:[]}; }
export function newTactic(map,side,title,team='demo') {return {id:uid(),team,map,side,title,target:'A 点',economy:'Full buy',tags:'',summary:'',status:'草稿',roles:[...roles],steps:[blankStep()],updated:Date.now(),history:[]};}
export function duplicateStep(step) {const next=copy(step);next.id=uid();next.name=step.name+' · 副本';next.marks.forEach(m=>m.id=uid());return next;}
export function stepFromPositions(previous) {
 const next=blankStep('新步骤');
 next.marks=previous.marks.filter(mark=>mark.kind==='player').map(mark=>({...copy(mark),id:uid()}));
 return next;
}
export function snapshot(tactic,label='自动保存') {const {history,...data}=copy(tactic);return {id:uid(),at:Date.now(),by:'我（本地）',label,data};}
export function seed() {
 const a=newTactic('Mirage','T','A 点三烟同步爆弹');a.status='可用';a.tags='默认战术,协同爆弹';a.summary='先取得 A1 与 A2 控制，等待道具就绪后同步展开。示例用于测试编辑器，请结合实战调整。';
 a.steps=['集合与控图','封烟与同步进点','下包与交叉架枪'].map(blankStep);
 a.steps[0].note='先确认五人就位，再由 3 号发出统一执行口令。';
 a.steps[0].tasks=['控制 A1，等待闪光后进点。','跟进 1 号，保持可补枪距离。','准备 CT 烟，报告道具就绪。','到 A2 等待同步出点。','守住侧翼，确认无人前压。'];
 const positions=[[760,760],[810,710],[825,610],[765,880],[860,520]];
 a.steps[0].marks=positions.map(([x,y],role)=>({id:uid(),kind:'player',role,x,y,floor:'upper'}));
 a.steps[1].tasks=['闪光爆开后推进，优先清近点。','跟进补枪，控制包点。','封住 CT，补闪掩护队友。','从 A2 同步出点。','保持侧翼控制，准备接应。'];
 a.steps[1].note='烟雾生效后统一出点。图中落点和路线仅为编辑示例，不是精确投掷教程。';
 a.steps[1].marks=copy(a.steps[0].marks);a.steps[1].marks.push(...[[0,760,760,620,760],[1,810,710,640,700],[3,765,880,620,840]].map(([role,x,y,x2,y2])=>({id:uid(),kind:'route',role,x,y,x2,y2,floor:'upper'})),...[ [480,830],[530,620],[590,590] ].map(([x,y])=>({id:uid(),kind:'smoke',role:2,x,y,floor:'upper'})));
 a.steps[2].marks=copy(a.steps[1].marks);a.steps[2].tasks=['架住 CT 回防。','保护下包队友。','保留一颗 Flash 用于拖延。','从 A2 与包点形成交叉。','观察侧翼回防，及时报点。'];
 const b=newTactic('Mirage','T','中路控制转 B');b.tags='转点,中路';b.target='B 点';
 const c=newTactic('Mirage','CT','默认 2–1–2 防守');c.status='可用';c.target='全图';c.steps[0].tasks=['A 点近点观察。','A 点协防，准备反清闪。','控制中路信息。','B 点首轮接触。','B 点支援与回防。'];
 const n=newTactic('Nuke','T','外场控图 · 转下层');n.status='可用';n.target='B 点';n.tags='外场,下层';n.steps=['外场集合','转移下层','包点交叉'].map(blankStep);n.steps[0].note='上下层并排显示；编号代表本套战术角色，而非固定选手。';n.steps[0].marks=roles.map((_,role)=>({id:uid(),kind:'player',role,x:180+role*80,y:520,floor:'upper'}));n.steps[1]=duplicateStep(n.steps[0]);n.steps[1].name='转移下层';n.steps[1].marks.slice(0,3).forEach(m=>{m.floor='lower';m.x+=150;});n.steps[2]=duplicateStep(n.steps[1]);n.steps[2].name='包点交叉';
 n.steps[0].tasks=['观察外场，等待道具到位。','跟随 1 号，保持补枪距离。','负责掩护道具，报告就绪。','控制侧翼信息。','观察后方，准备接应。'];
 n.steps[1].tasks=['转移下层并确认近点。','跟随清点，保持可补枪距离。','为转移提供 Flash 掩护。','上层留守，报告敌方动向。','留在上层控制回防路线。'];
 n.steps[2].tasks=['建立包点控制。','保护携带 C4 的队友。','保留道具阻止回防。','根据指令支援下层。','报告侧翼信息。'];
 return {schema:CURRENT_SCHEMA,teams:[{id:'demo',name:'五人小队',members:['我 · 队长','阿岚','Echo','北北','Kaze']},{id:'practice',name:'周末训练队',members:['我 · 队长','小羽','Moss','橘子','Zero']}],tactics:[a,b,c,n],trash:[]};
}
export function validateBackup(value){
 const fail=()=>{throw new Error('备份结构不正确，未修改现有数据。');};
 const text=(v,max=2000)=>typeof v==='string'&&v.length<=max;
 if(!value||![1,CURRENT_SCHEMA].includes(value.schema)||!Array.isArray(value.teams)||!value.teams.length||value.teams.length>100||!Array.isArray(value.tactics)||value.tactics.length>2000)fail();
 if(value.schema===1&&value.trash!==undefined)fail();
 if(value.schema===CURRENT_SCHEMA&&(!Array.isArray(value.trash)||value.trash.length>2000||value.trash.length+value.tactics.length>2000))fail();
 const teamIds=new Set();for(const t of value.teams){if(!text(t.id,100)||!text(t.name,100)||teamIds.has(t.id)||!Array.isArray(t.members)||t.members.length>100||!t.members.every(m=>text(m,100)))fail();teamIds.add(t.id);}
 const ids=new Set();const validateTactic=(t,history=false)=>{if(!t||!text(t.id,100)||!teamIds.has(t.team)||!maps.includes(t.map)||!['T','CT'].includes(t.side)||!['草稿','可用','归档'].includes(t.status)||!text(t.title,100)||!text(t.target,100)||!text(t.economy,100)||!text(t.tags,500)||!text(t.summary)||!Number.isFinite(t.updated)||!Array.isArray(t.roles)||t.roles.length!==5||!t.roles.every(r=>text(r,100))||!Array.isArray(t.steps)||!t.steps.length||t.steps.length>100)fail();
  const stepIds=new Set();for(const s of t.steps){if(!text(s.id,100)||stepIds.has(s.id)||!text(s.name,100)||!text(s.note,10000)||!Array.isArray(s.tasks)||s.tasks.length!==5||!s.tasks.every(v=>text(v,20000))||!Array.isArray(s.marks)||s.marks.length>2000)fail();stepIds.add(s.id);const markIds=new Set();for(const m of s.marks){if(!text(m.id,100)||markIds.has(m.id)||!['player','route','smoke','flash','molotov','he','text'].includes(m.kind)||!Number.isInteger(m.role)||m.role<0||m.role>4||!floors(t.map).includes(m.floor)||![m.x,m.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000)||(m.kind==='route'&&![m.x2,m.y2].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000))||(m.kind==='text'&&!text(m.text,200)))fail();markIds.add(m.id);}}
  if(!history){if(!Array.isArray(t.history)||t.history.length>30)fail();for(const h of t.history){if(!h||!text(h.id,100)||!text(h.by,100)||!text(h.label,100)||!Number.isFinite(h.at)||h.data?.id!==t.id||h.data?.team!==t.team)fail();validateTactic(h.data,true);}}
 };for(const t of value.tactics){if(!t||ids.has(t.id))fail();validateTactic(t);ids.add(t.id);}
 for(const entry of value.trash||[]){if(!entry||!Number.isFinite(entry.deletedAt)||entry.deletedAt<0||!entry.tactic||ids.has(entry.tactic.id))fail();validateTactic(entry.tactic);ids.add(entry.tactic.id);}
 return value;
}

// Migration is explicit and in memory only; never rewrite a record just to read it.
export function migrateBackup(value) {
 validateBackup(value);
 const migrated=copy(value);
 if(migrated.schema===1){migrated.schema=CURRENT_SCHEMA;migrated.trash=[];}
 return migrated;
}
