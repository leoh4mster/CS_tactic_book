// UI source with a DOM double, not real-browser visual verification.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { dust2Candidates, infernoCandidates, ancientCandidates, anubisCandidates, cacheCandidates, overpassCandidates, trainCandidates, vertigoCandidates, reviewMaps, reviewMapName, reviewPointLabel, reviewText } from '../dist/callout-candidates.js';
import { callouts } from '../dist/callouts.js';

async function harness(clipboard, search = '') {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', value: '', handlers: {}, attributes: {},
      setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
      addEventListener(event, handler) { this.handlers[event] = handler; }, querySelectorAll: () => [],
      getScreenCTM: () => ({ inverse: () => ({}) }), focus() { this.focused = true; }, select() { this.selected = true; },
    });
    return nodes.get(selector);
  };
  const source = (await readFile(new URL('../dist/callout-review.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  const document = { querySelector: node, querySelectorAll: () => [], title: '' };
  const context = vm.createContext({ reviewMaps, reviewMapName, reviewPointLabel, reviewText, location: { search }, document,
    navigator: { clipboard }, DOMPoint: class { constructor(x,y){this.x=x;this.y=y;} matrixTransform(){return this;} },
  });
  vm.runInContext(source, context);
  return { node, document, clickMap(x,y,marker=null) { node('#review-map').handlers.click({clientX:x,clientY:y,target:{closest:()=>marker}}); } };
}

test('Dust2 review baseline is bounded and matches the user-confirmed tactical labels',()=>{
  assert.equal(dust2Candidates.length,9);assert.equal(new Set(dust2Candidates.map(point=>point.number)).size,9);
  assert.deepEqual(dust2Candidates.map(point=>point.name),['A 点','B 点','A 大','A 门','A 小','中门','B 洞','匪家','警家']);
  for(const point of dust2Candidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.deepEqual(callouts.Dust2.upper,dust2Candidates.map(point=>[point.x,point.y,point.name]));
});

test('review selection, map movement, input validation and reset update only transient feedback',async()=>{
  const h=await harness({writeText:async()=>{}}),initial=reviewText(dust2Candidates);
  assert.equal(h.node('#review-feedback').value,initial);
  h.clickMap(500,500,{dataset:{point:'4'}});assert.equal(h.node('#point-x').value,695);
  h.clickMap(725.4,613.8);assert.equal(h.node('#point-x').value,725);assert.equal(h.node('#point-y').value,614);
  assert.match(h.node('#review-feedback').value,/4\. A 门：x=725, y=614/);
  assert.match(h.node('#review-feedback').value,/尚未确认/);assert.equal(callouts.Dust2.upper[3][0],695);
  h.clickMap(-1,500);assert.equal(h.node('#point-x').value,725);
  h.node('#point-x').value='';h.node('#point-x').handlers.change();assert.equal(h.node('#point-x').value,725);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#point-x').value,695);assert.equal(h.node('#review-feedback').value,initial);
  assert.equal(dust2Candidates[3].x,695);
  assert.match(h.node('#review-feedback').value,/与已确认基准一致/);
});

test('review copy reflects current positions and manual fallback selects the feedback',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}});h.clickMap(810,180);
  await h.node('#copy-feedback').handlers.click();assert.match(copied,/1\. A 点：x=810, y=180/);
  assert.match(copied,/尚未确认/);
  const fallback=await harness({writeText:async()=>{throw Error('clipboard unavailable');}});
  await fallback.node('#copy-feedback').handlers.click();assert.equal(fallback.node('#review-feedback').focused,true);
  assert.equal(fallback.node('#review-feedback').selected,true);assert.match(fallback.node('#review-status').textContent,/手动复制/);
});

test('Inferno review baseline matches all twelve user-confirmed names and positions',()=>{
  assert.deepEqual(infernoCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','香蕉道','中路','侧道','A 二楼','锅炉房','连接','书房','大坑']);
  assert.deepEqual(infernoCandidates.map(point=>point.number),Array.from({length:12},(_,index)=>index+1));
  for(const point of infernoCandidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.equal(new Set(infernoCandidates.map(point=>`${point.x},${point.y}`)).size,12);
  assert.equal(reviewMaps.Inferno.positionsConfirmed,true);
  assert.deepEqual(callouts.Inferno.upper,infernoCandidates.map(point=>[point.x,point.y,point.name]));
  assert.match(reviewText(infernoCandidates,'Inferno'),/与已确认基准一致/);
});

test('map queries select bundled data only and invalid values retain the Dust2 baseline',()=>{
  assert.equal(reviewMapName('?map=Inferno'),'Inferno');assert.equal(reviewMapName('?map=inferno'),'Inferno');
  assert.equal(reviewMapName('?map=Ancient'),'Ancient');assert.equal(reviewMapName('?map=ancient'),'Ancient');
  assert.equal(reviewMapName('?map=Anubis'),'Anubis');assert.equal(reviewMapName('?map=anubis'),'Anubis');
  assert.equal(reviewMapName('?map=Cache'),'Cache');assert.equal(reviewMapName('?map=cache'),'Cache');
  assert.equal(reviewMapName('?map=Overpass'),'Overpass');assert.equal(reviewMapName('?map=overpass'),'Overpass');
  assert.equal(reviewMapName('?map=Train'),'Train');assert.equal(reviewMapName('?map=train'),'Train');
  assert.equal(reviewMapName('?map=Vertigo'),'Vertigo');assert.equal(reviewMapName('?map=vertigo'),'Vertigo');
  for(const search of ['', '?map=de_vertigo', '?map=__proto__', '?map=https://example.com/map.png', '?map=%3Cimg%3E']) assert.equal(reviewMapName(search),'Dust2');
  assert.throws(()=>reviewText([], '__proto__'),/Unsupported review map/);
});

test('Ancient review baseline matches all eleven confirmed names and positions',()=>{
  assert.deepEqual(ancientCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','中路','甜甜圈','VIP','A 厅','遗迹','黑屋','B 坡']);
  assert.deepEqual(ancientCandidates.map(point=>point.number),Array.from({length:11},(_,index)=>index+1));
  assert.equal(ancientCandidates.filter(point=>point.nameConfirmed).length,11);
  assert.deepEqual(ancientCandidates.filter(point=>point.nameConfirmed===false),[]);
  for(const point of ancientCandidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.equal(new Set(ancientCandidates.map(point=>`${point.x},${point.y}`)).size,11);
  assert.equal(reviewMaps.Ancient.positionsConfirmed,true);
  assert.deepEqual(callouts.Ancient.upper,ancientCandidates.map(point=>[point.x,point.y,point.name]));
  assert.deepEqual(callouts.Ancient.upper[6],[471,267,'VIP']);
});

test('Ancient feedback distinguishes the confirmed baseline from unconfirmed page adjustments',()=>{
  const initial=reviewText(ancientCandidates,'Ancient');
  assert.match(initial,/与已确认基准一致/);assert.match(initial,/7\. VIP：x=471, y=267/);
  assert.doesNotMatch(initial,/红房|名称待确认|尚未确认/);
  const adjusted=reviewText(ancientCandidates.map(point=>({...point,x:point.x+1})),'Ancient');
  assert.match(adjusted,/本页临时调整，尚未确认/);assert.doesNotMatch(adjusted,/与已确认基准一致/);
});

test('Ancient page uses the confirmed VIP baseline with later movement isolated from the editor',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Ancient');
  const initial=reviewText(ancientCandidates,'Ancient');
  assert.equal(h.document.title,'Ancient 点位核对 · CS2 战术本');
  assert.equal(h.node('#review-image').attributes.href,'maps/ancient.png');
  assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.equal(h.node('#selected-point').textContent,'1. A 点');
  assert.equal(h.node('#review-point-description').textContent,'');
  assert.doesNotMatch(h.node('#point-list').innerHTML,/红房|名称待确认/);assert.doesNotMatch(h.node('#review-markers').innerHTML,/name-pending/);
  h.clickMap(0,0,{dataset:{point:'7'}});assert.equal(h.node('#selected-point').textContent,'7. VIP');
  assert.equal(h.node('#point-x').value,471);assert.equal(h.node('#point-y').value,267);
  h.clickMap(480,275);await h.node('#copy-feedback').handlers.click();
  assert.match(copied,/7\. VIP：x=480, y=275/);assert.match(copied,/本页临时调整，尚未确认/);
  assert.deepEqual(callouts.Ancient.upper[6],[471,267,'VIP']);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#review-feedback').value,initial);
  assert.equal(h.node('#selected-point').textContent,'7. VIP');assert.match(h.node('#review-status').textContent,/已确认基准/);
  h.clickMap(0,0,{dataset:{point:'1'}});assert.equal(h.node('#review-point-description').textContent,'');
  assert.equal(ancientCandidates[6].x,471);assert.equal(ancientCandidates[6].nameConfirmed,true);
  assert.equal(dust2Candidates[0].x,795);assert.equal(infernoCandidates[11].x,911);
});

test('Anubis review baseline matches twelve confirmed positions and corrected names',()=>{
  assert.deepEqual(anubisCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','B连','中门','中路','A水','A 大','B 外','A 连接','黑屋']);
  assert.deepEqual(anubisCandidates.map(point=>point.number),Array.from({length:12},(_,index)=>index+1));
  assert.ok(anubisCandidates.every(point=>point.nameConfirmed===true));
  for(const point of anubisCandidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.equal(new Set(anubisCandidates.map(point=>`${point.x},${point.y}`)).size,12);
  assert.equal(reviewMaps.Anubis.positionsConfirmed,true);
  assert.deepEqual(callouts.Anubis.upper,anubisCandidates.map(point=>[point.x,point.y,point.name]));
});

test('Anubis feedback distinguishes confirmed baseline from later unconfirmed adjustments',()=>{
  const initial=reviewText(anubisCandidates,'Anubis');
  assert.match(initial,/与已确认基准一致/);assert.match(initial,/5\. B连：x=465, y=410/);
  assert.match(initial,/7\. 中路：x=515, y=545/);assert.match(initial,/8\. A水：x=700, y=520/);
  assert.match(initial,/12\. 黑屋：x=415, y=585/);
  assert.doesNotMatch(initial,/尚未确认/);
  const adjusted=reviewText(anubisCandidates.map(point=>({...point,x:point.x+1})),'Anubis');
  assert.match(adjusted,/本页临时调整，尚未确认/);assert.doesNotMatch(adjusted,/与已确认基准一致/);
  for(const text of [initial,adjusted])assert.doesNotMatch(text,/桥上|水下|B 连接|B 大|名称待确认/);
});

test('Anubis page keeps corrected names and confirmed anchors isolated from page movement',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Anubis');
  const initial=reviewText(anubisCandidates,'Anubis');
  assert.equal(h.document.title,'Anubis 点位核对 · CS2 战术本');assert.equal(h.node('#review-image').attributes.href,'maps/anubis.png');
  assert.match(h.node('#review-batch').textContent,/12 个点位/);
  assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.doesNotMatch(h.node('#point-list').innerHTML,/桥上|水下|B 连接|B 大/);
  for(const [number,name,x,y] of [[5,'B连',465,410],[7,'中路',515,545],[8,'A水',700,520],[12,'黑屋',415,585]]){
    h.clickMap(0,0,{dataset:{point:String(number)}});assert.equal(h.node('#selected-point').textContent,`${number}. ${name}`);
    assert.equal(h.node('#point-x').value,x);assert.equal(h.node('#point-y').value,y);
    assert.equal(h.node('#review-point-description').textContent,'');
  }
  h.clickMap(0,0,{dataset:{point:'10'}});assert.equal(h.node('#selected-point').textContent,'10. B 外');
  h.clickMap(250,620);await h.node('#copy-feedback').handlers.click();assert.match(copied,/10\. B 外：x=250, y=620/);
  assert.match(copied,/本页临时调整，尚未确认/);assert.equal(anubisCandidates[9].x,240);
  assert.deepEqual(callouts.Anubis.upper[9],[240,615,'B 外']);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#review-feedback').value,initial);assert.match(h.node('#review-status').textContent,/已确认基准/);
  assert.deepEqual(callouts.Ancient.upper[6],[471,267,'VIP']);assert.equal(infernoCandidates[11].x,911);assert.equal(dust2Candidates[0].x,795);
});

test('Inferno review uses its own confirmed baseline, with later changes isolated from the editor',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Inferno');
  const initial=reviewText(infernoCandidates,'Inferno');
  assert.equal(h.document.title,'Inferno 点位核对 · CS2 战术本');
  assert.equal(h.node('#review-map-name').textContent,'Inferno');assert.match(h.node('#review-batch').textContent,/12 个点位/);
  assert.equal(h.node('#review-image').attributes.href,'maps/inferno.png');assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.equal(h.node('#review-feedback').value,initial);
  h.clickMap(500,500,{dataset:{point:'12'}});assert.equal(h.node('#point-x').value,911);assert.equal(h.node('#point-y').value,800);
  h.clickMap(920,800);assert.match(h.node('#review-feedback').value,/12\. 大坑：x=920, y=800/);
  await h.node('#copy-feedback').handlers.click();assert.match(copied,/Inferno.*本页临时调整，尚未确认/);assert.match(copied,/12\. 大坑：x=920, y=800/);
  assert.equal(infernoCandidates[11].x,911);assert.equal(dust2Candidates[0].x,795);assert.deepEqual(callouts.Inferno.upper[11],[911,800,'大坑']);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#review-feedback').value,initial);
  assert.match(h.node('#review-status').textContent,/已确认基准/);
});

test('Cache review baseline matches all twelve user-confirmed exact anchors',()=>{
  assert.deepEqual(cacheCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','中路','A 厅','蓝门','B 厅','管道','VIP','B 二楼','叉车']);
  assert.deepEqual(cacheCandidates.map(point=>point.number),Array.from({length:12},(_,index)=>index+1));
  assert.ok(cacheCandidates.every(point=>point.nameConfirmed===true));
  for(const point of cacheCandidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.equal(new Set(cacheCandidates.map(point=>`${point.x},${point.y}`)).size,12);
  assert.equal(reviewMaps.Cache.positionsConfirmed,true);
  assert.deepEqual(callouts.Cache.upper,cacheCandidates.map(point=>[point.x,point.y,point.name]));
});

test('Cache feedback distinguishes the confirmed baseline from later unconfirmed adjustments',()=>{
  const initial=reviewText(cacheCandidates,'Cache');
  assert.match(initial,/与已确认基准一致/);assert.match(initial,/7\. 蓝门：x=400, y=188/);assert.match(initial,/10\. VIP：x=273, y=575/);
  const adjusted=reviewText(cacheCandidates.map(point=>({...point,x:point.x+1})),'Cache');
  assert.match(adjusted,/本页临时调整，尚未确认/);assert.doesNotMatch(adjusted,/与已确认基准一致/);
  for(const text of [initial,adjusted])assert.doesNotMatch(text,/A 门|Z字口|名称待确认/);
});

test('Cache page keeps the confirmed historical-radar baseline isolated from page movement',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Cache');
  const initial=reviewText(cacheCandidates,'Cache');
  assert.equal(h.document.title,'Cache 点位核对 · CS2 战术本');assert.equal(h.node('#review-image').attributes.href,'maps/cache.png');
  assert.match(h.node('#review-batch').textContent,/12 个点位/);assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.match(h.node('#review-boundary').textContent,/历史底图/);
  h.clickMap(0,0,{dataset:{point:'7'}});assert.equal(h.node('#selected-point').textContent,'7. 蓝门');assert.equal(h.node('#review-point-description').textContent,'');
  assert.equal(h.node('#point-x').value,400);assert.equal(h.node('#point-y').value,188);
  h.clickMap(0,0,{dataset:{point:'10'}});h.clickMap(280,580);await h.node('#copy-feedback').handlers.click();
  assert.match(copied,/10\. VIP：x=280, y=580/);assert.match(copied,/本页临时调整，尚未确认/);
  assert.equal(cacheCandidates[9].x,273);assert.deepEqual(callouts.Cache.upper[9],[273,575,'VIP']);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#review-feedback').value,initial);assert.match(h.node('#review-status').textContent,/已确认基准/);
  assert.deepEqual(callouts.Anubis.upper[9],[240,615,'B 外']);assert.deepEqual(callouts.Ancient.upper[6],[471,267,'VIP']);
});

test('Overpass confirmed baseline keeps later page feedback isolated from editor anchors',async()=>{
  const officialBefore=structuredClone(callouts);
  const proposedBefore=structuredClone(overpassCandidates);
  const initial=reviewText(overpassCandidates,'Overpass');
  assert.equal(overpassCandidates.length,14);
  assert.ok(overpassCandidates.every(point=>point.nameConfirmed===true));
  assert.equal(overpassCandidates[8].name,'下水道');
  assert.equal(reviewMaps.Overpass.positionsConfirmed,true);
  assert.deepEqual(callouts.Overpass.upper,overpassCandidates.map(point=>[point.x,point.y,point.name]));
  assert.match(initial,/与已确认基准一致/);
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Overpass');
  assert.equal(h.node('#review-image').attributes.href,'maps/overpass.png');
  assert.match(h.node('#review-batch').textContent,/14 个点位/);
  assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  h.clickMap(0,0,{dataset:{point:'9'}});
  assert.equal(h.node('#selected-point').textContent,'9. 下水道');
  assert.equal(h.node('#review-point-description').textContent,'');
  h.clickMap(510,540);await h.node('#copy-feedback').handlers.click();
  assert.match(copied,/本页临时调整，尚未确认/);
  assert.match(copied,/9\. 下水道：x=510, y=540/);
  assert.doesNotMatch(copied,/与已确认基准一致|名称待确认/);
  assert.deepEqual(overpassCandidates,proposedBefore);
  assert.deepEqual(callouts,officialBefore);
  h.node('#reset-point').handlers.click();
  assert.equal(h.node('#review-feedback').value,initial);
  assert.match(h.node('#review-status').textContent,/已确认基准/);
});

test('Train confirmed baseline matches editor floors without renumbering after A1 removal',()=>{
  assert.deepEqual(trainCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','绿通','红楼梯','B 二楼','高坡','低坡','警中']);
  assert.ok(trainCandidates.every(point=>point.nameConfirmed===true));
  assert.deepEqual(trainCandidates.map(point=>point.number),[1,2,3,4,6,7,8,9,10,11]);
  assert.equal(reviewMaps.Train.positionsConfirmed,true);
  for(const point of trainCandidates){
    assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);
    assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);
    assert.ok(Object.hasOwn(reviewMaps.Train.layers,point.floor));
  }
  const initial=reviewText(trainCandidates,'Train');
  assert.match(initial,/与已确认基准一致/);assert.match(initial,/11\. 警中/);
  assert.match(initial,/底图=下层（lower）/);assert.doesNotMatch(initial,/名称待确认|尚未确认|5\. A1/);
  for(const floor of ['upper','lower']) assert.deepEqual(callouts.Train[floor],trainCandidates.filter(point=>point.floor===floor).map(point=>[point.x,point.y,point.name]));
  const changed=trainCandidates.map(point=>({...point,floor:'lower'}));
  assert.match(reviewText(changed,'Train'),/本页临时调整/);
});

test('Train floor selection, reassignment, reset and full feedback stay page-local',async()=>{
  const original=structuredClone(trainCandidates),official=structuredClone(callouts);
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Train');
  const select=number=>h.node('#point-list').handlers.click({target:{closest:()=>({dataset:{point:String(number)}})}});
  assert.equal(h.node('#review-floor-controls').hidden,false);
  assert.equal(h.node('#review-image').attributes.href,'maps/train.png');
  assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.match(h.node('#review-batch').textContent,/10 个点位/);
  assert.doesNotMatch(h.node('#point-list').innerHTML,/data-point="5"/);
  assert.doesNotMatch(h.node('#review-markers').innerHTML,/data-point="7"/);
  select(7);assert.equal(h.node('#review-image').attributes.href,'maps/train_lower.png');
  assert.match(h.node('#review-markers').innerHTML,/data-point="7"/);assert.doesNotMatch(h.node('#review-markers').innerHTML,/data-point="8"/);
  h.clickMap(410,420);
  h.node('#review-floor').value='upper';h.node('#review-floor').handlers.change();
  select(7);assert.equal(h.node('#point-x').value,410);assert.equal(h.node('#point-y').value,420);
  h.node('#point-floor').value='upper';h.node('#point-floor').handlers.change();
  assert.equal(h.node('#review-image').attributes.href,'maps/train.png');
  await h.node('#copy-feedback').handlers.click();
  assert.match(copied,/7\. 红楼梯：x=410, y=420，底图=上层（upper）/);
  assert.equal(copied.split('\n').length,11);assert.match(copied,/本页临时调整，尚未确认/);
  h.node('#point-floor').value='https://example.com';h.node('#point-floor').handlers.change();
  assert.equal(h.node('#point-floor').value,'upper');
  // No points remain on lower: a map click must not move a hidden upper point.
  h.node('#review-floor').value='lower';h.node('#review-floor').handlers.change();
  const before=h.node('#review-feedback').value;h.clickMap(1,1);assert.equal(h.node('#review-feedback').value,before);
  assert.match(h.node('#review-status').textContent,/先选择点位/);
  h.node('#reset-point').handlers.click();
  assert.equal(h.node('#review-image').attributes.href,'maps/train_lower.png');
  assert.equal(h.node('#review-feedback').value,reviewText(original,'Train'));
  assert.deepEqual(trainCandidates,original);assert.deepEqual(callouts,official);
  const other=await harness({writeText:async()=>{}},'?map=Overpass');
  assert.equal(other.node('#review-floor-controls').hidden,true);
  assert.equal(other.node('#point-floor-field').hidden,true);
});

test('Vertigo confirmed baseline matches the formal coordinates and floors',()=>{
  assert.deepEqual(vertigoCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','中路','A 坡','B 楼梯','沙袋','B 电箱','脚手架','电梯','电梯房']);
  assert.deepEqual(vertigoCandidates.map(point=>point.number),Array.from({length:12},(_,index)=>index+1));
  assert.ok(vertigoCandidates.every(point=>point.nameConfirmed===true));
  assert.equal(reviewMaps.Vertigo.positionsConfirmed,true);
  for(const floor of ['upper','lower']){
    assert.deepEqual(vertigoCandidates.filter(point=>point.floor===floor).map(point=>[point.x,point.y,point.name]),callouts.Vertigo[floor]);
  }
  assert.ok(vertigoCandidates.every(point=>point.description===undefined));
  for(const point of vertigoCandidates){
    assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);
    assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);
    assert.ok(Object.hasOwn(reviewMaps.Vertigo.layers,point.floor));
  }
  assert.equal(new Set(vertigoCandidates.map(point=>`${point.floor},${point.x},${point.y}`)).size,12);
  const initial=reviewText(vertigoCandidates,'Vertigo');
  assert.match(initial,/与已确认基准一致/);
  assert.match(initial,/11\. 电梯：/);assert.match(initial,/12\. 电梯房：/);
  assert.doesNotMatch(initial,/尚未确认|名称待确认|梯子房/);
  const movedFloor=structuredClone(vertigoCandidates);movedFloor[11].floor='upper';
  assert.match(reviewText(movedFloor,'Vertigo'),/本页临时调整，尚未确认/);
});

test('Vertigo floor review keeps Elevator and the renamed lower room independent',async()=>{
  const original=structuredClone(vertigoCandidates),official=structuredClone(callouts);
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Vertigo');
  const select=number=>h.node('#point-list').handlers.click({target:{closest:()=>({dataset:{point:String(number)}})}});
  assert.equal(h.document.title,'Vertigo 点位核对 · CS2 战术本');
  assert.equal(h.node('#review-image').attributes.href,'maps/vertigo.png');
  assert.match(h.node('#review-batch').textContent,/12 个点位/);
  assert.match(h.node('#review-boundary').textContent,/已加入正式战术地图/);
  assert.doesNotMatch(h.node('#review-markers').innerHTML,/data-point="3"|data-point="12"/);
  select(12);assert.equal(h.node('#selected-point').textContent,'12. 电梯房');
  assert.equal(h.node('#review-image').attributes.href,'maps/vertigo_lower.png');
  assert.match(h.node('#review-markers').innerHTML,/data-point="12"/);
  assert.doesNotMatch(h.node('#review-markers').innerHTML,/data-point="11"/);
  h.clickMap(480,610);
  select(11);assert.equal(h.node('#selected-point').textContent,'11. 电梯');
  assert.equal(h.node('#review-image').attributes.href,'maps/vertigo.png');
  select(12);assert.equal(h.node('#point-x').value,480);assert.equal(h.node('#point-y').value,610);
  h.node('#point-floor').value='upper';h.node('#point-floor').handlers.change();
  await h.node('#copy-feedback').handlers.click();
  assert.equal(copied.split('\n').length,13);
  assert.match(copied,/12\. 电梯房：x=480, y=610，底图=上层（upper）/);
  assert.match(copied,/本页临时调整，尚未确认/);
  assert.ok(copied.includes(`11. 电梯：x=${original[10].x}, y=${original[10].y}，底图=上层（upper）`));
  h.node('#reset-point').handlers.click();
  assert.equal(h.node('#review-image').attributes.href,'maps/vertigo_lower.png');
  assert.equal(h.node('#review-feedback').value,reviewText(original,'Vertigo'));
  assert.match(h.node('#review-status').textContent,/已确认基准/);
  assert.deepEqual(vertigoCandidates,original);assert.deepEqual(callouts,official);
});
