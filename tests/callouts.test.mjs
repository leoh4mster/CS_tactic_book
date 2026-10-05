import test from 'node:test';
import assert from 'node:assert/strict';
import { callouts } from '../dist/callouts.js';
import { maps, floors } from '../dist/model.js';

test('Dust2 includes exactly the nine user-confirmed names and anchors', () => {
  assert.deepEqual(callouts.Dust2.upper, [
    [795,170,'A 点'],[205,130,'B 点'],[865,410,'A 大'],
    [695,600,'A 门'],[615,325,'A 小'],[450,365,'中门'],
    [180,525,'B 洞'],[380,900,'匪家'],[590,205,'警家'],
  ]);
});

test('Inferno keeps eleven confirmed anchors and the user-corrected Pit location', () => {
  assert.deepEqual(callouts.Inferno.upper, [
    [810,680,'A 点'],[485,220,'B 点'],[100,680,'匪家'],
    [895,350,'警家'],[465,435,'香蕉道'],[585,655,'中路'],
    [345,820,'侧道'],[715,835,'A 二楼'],[620,755,'锅炉房'],
    [775,505,'连接'],[945,510,'书房'],[911,800,'大坑'],
  ]);
});

test('Mirage terminology corrections retain the original locations', () => {
  const lookup = (x, y) => callouts.Mirage.upper.find(point => point[0] === x && point[1] === y)?.[2];
  assert.equal(lookup(610, 622), '跳台');
  assert.equal(lookup(683, 650), '匪跳');
  assert.ok(!callouts.Mirage.upper.some(point => point[2] === '楼梯'));
  assert.equal(callouts.Mirage.upper.filter(point => point[2] === '跳台').length, 1);
});

test('Ancient includes exactly eleven confirmed anchors with user-renamed and moved VIP', () => {
  assert.deepEqual(callouts.Ancient.upper, [
    [300,260,'A 点'],[745,410,'B 点'],[480,865,'匪家'],
    [505,150,'警家'],[470,510,'中路'],[307,460,'甜甜圈'],
    [471,267,'VIP'],[180,470,'A 厅'],[330,160,'遗迹'],
    [615,530,'黑屋'],[810,575,'B 坡'],
  ]);
  assert.ok(!callouts.Ancient.upper.some(point => ['红房','神庙','B 洞'].includes(point[2])));
});

test('Anubis preserves twelve confirmed positions with the four exact user-corrected names', () => {
  assert.deepEqual(callouts.Anubis.upper, [
    [745,265,'A 点'],[330,495,'B 点'],[500,915,'匪家'],
    [415,220,'警家'],[465,410,'B连'],[505,348,'中门'],
    [515,545,'中路'],[700,520,'A水'],[810,395,'A 大'],
    [240,615,'B 外'],[610,380,'A 连接'],[415,585,'黑屋'],
  ]);
  assert.ok(!callouts.Anubis.upper.some(point => ['桥上','水下','B 连接','B 大'].includes(point[2])));
  assert.equal(callouts.Anubis.upper.filter(point => point[2] === '中路').length,1);
});

test('Cache includes the twelve user-confirmed names and final adjusted anchors', () => {
  assert.deepEqual(callouts.Cache.upper, [
    [320,270,'A 点'],[355,825,'B 点'],[900,600,'匪家'],
    [85,480,'警家'],[482,525,'中路'],[469,316,'A 厅'],
    [400,188,'蓝门'],[423,699,'B 厅'],[412,643,'管道'],
    [273,575,'VIP'],[300,700,'B 二楼'],[415,330,'叉车'],
  ]);
  assert.ok(!callouts.Cache.upper.some(point => ['A 门','Z字口'].includes(point[2])));
});

test('Overpass retains all fourteen final anchors from the approved user feedback', () => {
  assert.deepEqual(callouts.Overpass.upper, [
    [493,205,'A 点'],[703,322,'B 点'],[654,918,'匪家'],
    [439,141,'警家'],[215,518,'A 大'],[435,435,'厕所'],
    [431,708,'喷泉'],[415,811,'游乐园'],[501,526,'下水道'],
    [628,465,'工地'],[808,431,'长管'],[726,514,'短管'],
    [526,124,'银行'],[457,251,'卡车'],
  ]);
  assert.ok(!callouts.Overpass.upper.some(point => point[2] === '连接'));
});

test('Train final anchors retain approved floors, omit A1, and keep corrected ramps', () => {
  assert.deepEqual(callouts.Train, {
    upper: [
      [646,524,'A 点'],[544,808,'B 点'],[182,177,'匪家'],
      [909,816,'警家'],[813,271,'绿通'],[370,503,'B 二楼'],
      [394,915,'高坡'],[341,709,'低坡'],[651,645,'警中'],
    ],
    lower: [[380,399,'红楼梯']],
  });
  assert.ok(!Object.values(callouts.Train).flat().some(point=>point[2]==='A1'));
});

test('Vertigo retains all twelve approved anchors on their original floors', () => {
  assert.deepEqual(callouts.Vertigo, {
    upper: [
      [697,584,'A 点'],[220,240,'B 点'],[557,240,'警家'],
      [354,466,'中路'],[657,710,'A 坡'],[179,442,'B 楼梯'],
      [727,766,'沙袋'],[418,298,'B 电箱'],[536,688,'脚手架'],
      [543,480,'电梯'],
    ],
    lower: [[410,744,'匪家'],[469,607,'电梯房']],
  });
  assert.ok(!Object.values(callouts.Vertigo).flat().some(point=>point[2]==='梯子房'));
});

test('existing callouts remain on supported map floors with valid labels and coordinates', () => {
  let count = 0;
  for (const [map, levels] of Object.entries(callouts)) {
    assert.ok(maps.includes(map));
    for (const [floor, points] of Object.entries(levels)) {
      assert.ok(floors(map).includes(floor));
      const coordinates = new Set();
      for (const [x, y, name] of points) {
        assert.ok(Number.isFinite(x) && x >= 0 && x <= 1000);
        assert.ok(Number.isFinite(y) && y >= 0 && y <= 1000);
        assert.ok(typeof name === 'string' && name.length > 0);
        assert.ok(!coordinates.has(`${x},${y}`));
        coordinates.add(`${x},${y}`);
        count++;
      }
    }
  }
  assert.equal(count, 109);
});
