// UI source with a DOM double, not real-browser visual verification.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { dust2Candidates, reviewText } from '../dist/callout-candidates.js';
import { callouts } from '../dist/callouts.js';

async function harness(clipboard) {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', value: '', handlers: {},
      addEventListener(event, handler) { this.handlers[event] = handler; }, querySelectorAll: () => [],
      getScreenCTM: () => ({ inverse: () => ({}) }), focus() { this.focused = true; }, select() { this.selected = true; },
    });
    return nodes.get(selector);
  };
  const source = (await readFile(new URL('../dist/callout-review.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  const context = vm.createContext({ dust2Candidates, reviewText, document: { querySelector: node },
    navigator: { clipboard }, DOMPoint: class { constructor(x,y){this.x=x;this.y=y;} matrixTransform(){return this;} },
  });
  vm.runInContext(source, context);
  return { node, clickMap(x,y,marker=null) { node('#review-map').handlers.click({clientX:x,clientY:y,target:{closest:()=>marker}}); } };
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
