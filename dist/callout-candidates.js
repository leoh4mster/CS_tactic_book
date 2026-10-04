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

export function reviewText(points) {
  const matchesBaseline = points.length === dust2Candidates.length && points.every(point =>
    dust2Candidates.some(base => base.number === point.number && base.name === point.name && base.x === point.x && base.y === point.y)
  );
  return `Dust2 第1批位置反馈（${matchesBaseline ? '与已确认基准一致' : '本页临时调整，尚未确认'}）\n` + points.map(point =>
    `${point.number}. ${point.name}：x=${point.x}, y=${point.y}`
  ).join('\n');
}
