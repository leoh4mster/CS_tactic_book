// Review-page copy of the nine anchors confirmed by the user on 2026-10-04.
// Official editor labels live in callouts.js; subsequent page edits are only
// unconfirmed feedback and must never automatically update those labels.
export const dust2Candidates = [
  { number: 1, name: 'A 点', x: 795, y: 170 },
  { number: 2, name: 'B 点', x: 205, y: 130 },
  { number: 3, name: 'A 大', x: 865, y: 410 },
  { number: 4, name: 'A 门', x: 695, y: 600 },
  { number: 5, name: 'A 小', x: 615, y: 325 },
  { number: 6, name: '中门', x: 450, y: 365 },
  { number: 7, name: 'B 洞', x: 180, y: 525 },
  { number: 8, name: '匪家', x: 380, y: 900 },
  { number: 9, name: '警家', x: 590, y: 205 },
];

// Only these twelve NAMES were confirmed by the user. Positions remain
// candidates until the numbered map has been reviewed; not editor callouts.
export const infernoCandidates = [
  { number: 1, name: 'A 点', x: 810, y: 680 },
  { number: 2, name: 'B 点', x: 485, y: 220 },
  { number: 3, name: '匪家', x: 100, y: 680 },
  { number: 4, name: '警家', x: 895, y: 350 },
  { number: 5, name: '香蕉道', x: 465, y: 435 },
  { number: 6, name: '中路', x: 585, y: 655 },
  { number: 7, name: '侧道', x: 345, y: 820 },
  { number: 8, name: 'A 二楼', x: 715, y: 835 },
  { number: 9, name: '锅炉房', x: 620, y: 755 },
  { number: 10, name: '连接', x: 775, y: 505 },
  { number: 11, name: '书房', x: 945, y: 510 },
  { number: 12, name: '大坑', x: 890, y: 835 },
];

export const reviewMaps = {
  Dust2: { points: dust2Candidates, image: 'maps/dust2.png', positionsConfirmed: true },
  Inferno: { points: infernoCandidates, image: 'maps/inferno.png', positionsConfirmed: false },
};

// A query chooses only bundled data, never an image URL or user-provided HTML.
export function reviewMapName(search = '') {
  const requested = new URLSearchParams(search).get('map');
  return Object.keys(reviewMaps).find(name => name.toLowerCase() === requested?.toLowerCase()) ?? 'Dust2';
}

export function reviewText(points, mapName = 'Dust2') {
  if (!Object.hasOwn(reviewMaps, mapName)) throw new Error('Unsupported review map');
  const review = reviewMaps[mapName];
  const matchesBaseline = points.length === review.points.length && points.every(point =>
    review.points.some(base => base.number === point.number && base.name === point.name && base.x === point.x && base.y === point.y)
  );
  const label = review.positionsConfirmed
    ? (matchesBaseline ? '与已确认基准一致' : '本页临时调整，尚未确认')
    : (matchesBaseline ? '名称已确认，候选位置尚未确认' : '本页临时调整，位置尚未确认');
  return `${mapName} 第1批位置反馈（${label}）\n` + points.map(point =>
    `${point.number}. ${point.name}：x=${point.x}, y=${point.y}`
  ).join('\n');
}
