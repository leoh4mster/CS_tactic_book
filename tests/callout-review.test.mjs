// UI source with a DOM double, not real-browser visual verification.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { dust2Candidates, infernoCandidates, ancientCandidates, reviewMaps, reviewMapName, reviewPointLabel, reviewText } from '../dist/callout-candidates.js';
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
  for(const search of ['', '?map=Anubis', '?map=__proto__', '?map=https://example.com/map.png', '?map=%3Cimg%3E']) assert.equal(reviewMapName(search),'Dust2');
  assert.throws(()=>reviewText([], '__proto__'),/Unsupported review map/);
});

test('Ancient review retains ten confirmed names, one pending name and no official callouts',()=>{
  assert.deepEqual(ancientCandidates.map(point=>point.name),['A 点','B 点','匪家','警家','中路','甜甜圈','红房','A 厅','遗迹','黑屋','B 坡']);
  assert.deepEqual(ancientCandidates.map(point=>point.number),Array.from({length:11},(_,index)=>index+1));
  assert.equal(ancientCandidates.filter(point=>point.nameConfirmed).length,10);
  assert.deepEqual(ancientCandidates.filter(point=>point.nameConfirmed===false).map(point=>point.number),[7]);
  for(const point of ancientCandidates){assert.ok(Number.isInteger(point.x)&&point.x>=0&&point.x<=1000);assert.ok(Number.isInteger(point.y)&&point.y>=0&&point.y<=1000);}
  assert.equal(new Set(ancientCandidates.map(point=>`${point.x},${point.y}`)).size,11);
  assert.equal(reviewMaps.Ancient.positionsConfirmed,false);assert.equal(callouts.Ancient,undefined);
});

test('Ancient feedback keeps the pending name and positions unconfirmed before and after adjustment',()=>{
  for(const points of [ancientCandidates,ancientCandidates.map(point=>({...point,x:point.x+1}))]){
    const text=reviewText(points,'Ancient');
    assert.match(text,/7号名称及全部候选位置尚未确认/);
    assert.match(text,/7\. 红房（名称待确认）：x=/);
    assert.doesNotMatch(text,/与已确认基准一致|名称已确认/);
  }
  assert.match(reviewText(ancientCandidates.map(point=>({...point,x:point.x+1})),'Ancient'),/本页临时调整/);
});

test('Ancient page selects pending room first and copy, movement and reset never approve it',async()=>{
  let copied;const h=await harness({writeText:async text=>{copied=text;}},'?map=Ancient');
  const initial=reviewText(ancientCandidates,'Ancient');
  assert.equal(h.document.title,'Ancient 点位核对 · CS2 战术本');
  assert.equal(h.node('#review-image').attributes.href,'maps/ancient.png');
  assert.match(h.node('#review-boundary').textContent,/10 个名称已确认/);
  assert.match(h.node('#review-boundary').textContent,/7号“红房”的名称及全部圆心位置尚待核对/);
  assert.match(h.node('#selected-point').textContent,/7\. 红房（名称待确认）/);
  assert.match(h.node('#review-point-description').textContent,/中路上方/);
  assert.match(h.node('#point-list').innerHTML,/名称待确认/);assert.match(h.node('#review-markers').innerHTML,/name-pending/);
  h.clickMap(540,360);await h.node('#copy-feedback').handlers.click();
  assert.match(copied,/7\. 红房（名称待确认）：x=540, y=360/);assert.match(copied,/全部候选位置尚未确认/);
  assert.match(h.node('#review-status').textContent,/应该叫什么/);
  h.node('#reset-point').handlers.click();assert.equal(h.node('#review-feedback').value,initial);
  assert.match(h.node('#selected-point').textContent,/名称待确认/);assert.match(h.node('#review-status').textContent,/初始候选/);
  h.clickMap(0,0,{dataset:{point:'1'}});assert.equal(h.node('#review-point-description').textContent,'');
  assert.equal(ancientCandidates[6].x,535);assert.equal(ancientCandidates[6].nameConfirmed,false);
  assert.equal(callouts.Ancient,undefined);assert.equal(dust2Candidates[0].x,795);assert.equal(infernoCandidates[11].x,911);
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
