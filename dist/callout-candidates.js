// Review-only proposals. Never import these into the tactical editor until the
// user confirms the exact anchors. Names were confirmed on 2026-10-04.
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
  return 'Dust2 第1批位置反馈（候选位置，尚未确认）\n' + points.map(point =>
    `${point.number}. ${point.name}：x=${point.x}, y=${point.y}`
  ).join('\n');
}
