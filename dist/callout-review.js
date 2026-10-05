import { reviewMaps, reviewMapName, reviewPointLabel, reviewText } from './callout-candidates.js';

// Deliberately page-local: no storage, auth bridge, network, or tactic writes.
const mapName = reviewMapName(location.search);
const review = reviewMaps[mapName];
const points = review.points.map(point => ({ ...point }));
const pendingNames = review.points.filter(point => point.nameConfirmed === false);
const svg = document.querySelector('#review-map');
const markers = document.querySelector('#review-markers');
const list = document.querySelector('#point-list');
const xInput = document.querySelector('#point-x'), yInput = document.querySelector('#point-y');
const feedback = document.querySelector('#review-feedback'), status = document.querySelector('#review-status');
const layers = review.layers;
const boardFloor = document.querySelector('#review-floor'), pointFloor = document.querySelector('#point-floor');
const floorLabel = floor => layers?.[floor]?.label ?? '';
document.querySelector('#review-floor-controls').hidden = !layers;
document.querySelector('#point-floor-field').hidden = !layers;
if (layers) {
  const options = Object.entries(layers).map(([floor, layer]) => `<option value="${floor}">${layer.label}</option>`).join('');
  boardFloor.innerHTML = options; pointFloor.innerHTML = options;
}
document.title = `${mapName} 点位核对 · CS2 战术本`;
document.querySelector('#review-map-name').textContent = mapName;
document.querySelector('#review-batch').textContent = `第 1 批 · ${points.length} 个点位`;
document.querySelector('#review-image').setAttribute('href', review.image);
document.querySelector('#map-title').textContent = `${mapName} ${review.positionsConfirmed ? '已确认基准' : '候选位置'}编号图`;
document.querySelector('#review-boundary').textContent = (review.positionsConfirmed
  ? '这些名称与基准位置已确认，并已加入正式战术地图。圆心是文字锚点，不代表整个区域边界；本页后续调整仍需重新确认。'
  : pendingNames.length
    ? `${points.length - pendingNames.length} 个名称已确认，${pendingNames.map(point => `${point.number}号“${point.name}”`).join('、')}的名称及全部圆心位置尚待核对，暂未加入正式战术地图。圆心是文字锚点，不代表整个区域边界。`
    : `这 ${points.length} 个名称已确认，圆心位置尚待核对，暂未加入正式战术地图。圆心是文字锚点，不代表整个区域边界；请逐项检查位置。`) + (review.notice ? ` ${review.notice}` : '');
document.querySelectorAll('[data-review-map]').forEach(link => {
  if (link.dataset.reviewMap === mapName) link.setAttribute('aria-current', 'page');
  else link.removeAttribute('aria-current');
});
let selected = pendingNames[0]?.number ?? 1;
const current = () => points.find(point => point.number === selected);
let visibleFloor = layers ? current().floor : undefined;
list.innerHTML = points.map(point => `<button type="button" data-point="${point.number}" aria-pressed="false" aria-label="选择 ${point.number} 号 ${reviewPointLabel(point)}${layers ? `，${floorLabel(point.floor)}` : ''}"><b>${point.number}</b>${point.name}${layers ? `<span class="point-floor-badge">${floorLabel(point.floor)}</span>` : ''}${point.nameConfirmed === false ? '<span class="pending-name">名称待确认</span>' : ''}</button>`).join('');

function render() {
  const visiblePoints = layers ? points.filter(point => point.floor === visibleFloor) : points;
  if (layers) {
    document.querySelector('#review-image').setAttribute('href', layers[visibleFloor].image);
    document.querySelector('#map-title').textContent = `${mapName} ${floorLabel(visibleFloor)}${review.positionsConfirmed ? '已确认基准' : '候选位置'}编号图`;
    boardFloor.value = visibleFloor; pointFloor.value = current().floor;
    document.querySelector('#review-floor-status').textContent = `当前底图显示 ${visiblePoints.length} 个编号；选择其他底图的点位会自动切换。`;
  }
  list.querySelectorAll('button[data-point]').forEach(button => {
    const point = points.find(point => point.number === Number(button.dataset.point));
    button.setAttribute('aria-pressed', String(point.number === selected));
    if (layers) {
      button.querySelector('.point-floor-badge').textContent = floorLabel(point.floor);
      button.setAttribute('aria-label', `选择 ${point.number} 号 ${reviewPointLabel(point)}，${floorLabel(point.floor)}`);
    }
  });
  // Labels are fixed bundled proposals/baselines, not user HTML.
  markers.innerHTML = visiblePoints.map(point => `<g class="marker ${point.number === selected ? 'active' : ''} ${point.nameConfirmed === false ? 'name-pending' : ''}" data-point="${point.number}" transform="translate(${point.x} ${point.y})"><title>${point.number}. ${reviewPointLabel(point)}</title><circle r="23"/><text>${point.number}</text></g>`).join('');
  document.querySelector('#selected-point').textContent = `${selected}. ${reviewPointLabel(current())}`;
  document.querySelector('#review-point-description').textContent = current().description ?? '';
  xInput.value = current().x; yInput.value = current().y;
  feedback.value = reviewText(points, mapName);
}
function select(number) {
  if (!points.some(point => point.number === number)) return;
  selected = number;
  if (layers) visibleFloor = current().floor;
  render();
}
function move(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (layers && current().floor !== visibleFloor) {
    status.textContent = '这张底图还没有点位，请先选择点位并修改其所属底图。'; return;
  }
  current().x = Math.max(0, Math.min(1000, Math.round(x)));
  current().y = Math.max(0, Math.min(1000, Math.round(y)));
  status.textContent = `${selected}. ${reviewPointLabel(current())} 已调整；请复制反馈后发回聊天。`;
  render();
}
list.addEventListener('click', event => {
  const button = event.target.closest('button[data-point]');
  if (button) select(Number(button.dataset.point));
});
boardFloor.addEventListener('change', () => {
  if (!layers || !Object.hasOwn(layers, boardFloor.value)) { render(); return; }
  visibleFloor = boardFloor.value;
  const first = points.find(point => point.floor === visibleFloor);
  if (first) selected = first.number;
  status.textContent = `已切换到${floorLabel(visibleFloor)}底图，坐标调整仍只在本页。`;
  render();
});
pointFloor.addEventListener('change', () => {
  if (!layers || !Object.hasOwn(layers, pointFloor.value)) { render(); return; }
  current().floor = pointFloor.value; visibleFloor = current().floor;
  status.textContent = `${selected}. ${reviewPointLabel(current())} 已调整为${floorLabel(visibleFloor)}底图；请一并复制反馈。`;
  render();
});
svg.addEventListener('click', event => {
  const marker = event.target.closest('[data-point]');
  if (marker) { select(Number(marker.dataset.point)); return; }
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  // Ignore letterboxing/outside clicks, not clamp them onto a map edge.
  if (point.x < 0 || point.x > 1000 || point.y < 0 || point.y > 1000) return;
  move(point.x, point.y);
});
for (const input of [xInput, yInput]) input.addEventListener('change', () => {
  const x = xInput.value === '' ? NaN : Number(xInput.value), y = yInput.value === '' ? NaN : Number(yInput.value);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 1000 || y < 0 || y > 1000) {
    status.textContent = 'X 和 Y 需要填写 0—1000 的整数，位置未改变。'; render(); return;
  }
  move(x, y);
});
document.querySelector('#reset-point').addEventListener('click', () => {
  Object.assign(current(), review.points.find(point => point.number === selected));
  if (layers) visibleFloor = current().floor;
  status.textContent = `当前点位已还原为${review.positionsConfirmed ? '已确认基准' : '初始候选'}位置。`; render();
});
document.querySelector('#copy-feedback').addEventListener('click', async () => {
  const text = reviewText(points, mapName);
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = pendingNames.length
      ? `已复制。请发回聊天核对位置，并说明${pendingNames.map(point => `${point.number}号“${point.name}”`).join('、')}应该叫什么；复制不会自动确认。`
      : `已复制。请发回聊天，并说明${layers ? '位置与底图归属' : ''}是否全部正确，或哪些编号需要改动。`;
  }
  catch { feedback.focus(); feedback.select(); status.textContent = '未能自动复制，已选中反馈文字，请手动复制后发回聊天。'; }
});
render();
