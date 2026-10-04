// Team terminology, not an authoritative CS2 callout dictionary.
// Keep coordinates unchanged when a user corrects a name.
// Confirmation status and the complete review list: docs/callout-review.md.
export const callouts = {
  Dust2: {
    // Exact nine anchors confirmed by the user on 2026-10-04.
    upper: [
      [795, 170, 'A 点'], [205, 130, 'B 点'], [865, 410, 'A 大'],
      [695, 600, 'A 门'], [615, 325, 'A 小'], [450, 365, '中门'],
      [180, 525, 'B 洞'], [380, 900, '匪家'], [590, 205, '警家'],
    ],
  },
  Inferno: {
    // User confirmed all twelve anchors on 2026-10-05, correcting only Pit.
    upper: [
      [810, 680, 'A 点'], [485, 220, 'B 点'], [100, 680, '匪家'],
      [895, 350, '警家'], [465, 435, '香蕉道'], [585, 655, '中路'],
      [345, 820, '侧道'], [715, 835, 'A 二楼'], [620, 755, '锅炉房'],
      [775, 505, '连接'], [945, 510, '书房'], [911, 800, '大坑'],
    ],
  },
  Ancient: {
    // User confirmed eleven anchors on 2026-10-05, renaming and moving #7 to VIP.
    upper: [
      [300, 260, 'A 点'], [745, 410, 'B 点'], [480, 865, '匪家'],
      [505, 150, '警家'], [470, 510, '中路'], [307, 460, '甜甜圈'],
      [471, 267, 'VIP'], [180, 470, 'A 厅'], [330, 160, '遗迹'],
      [615, 530, '黑屋'], [810, 575, 'B 坡'],
    ],
  },
  Anubis: {
    // User confirmed all twelve positions on 2026-10-05; four names corrected.
    upper: [
      [745, 265, 'A 点'], [330, 495, 'B 点'], [500, 915, '匪家'],
      [415, 220, '警家'], [465, 410, 'B连'], [505, 348, '中门'],
      [515, 545, '中路'], [700, 520, 'A水'], [810, 395, 'A 大'],
      [240, 615, 'B 外'], [610, 380, 'A 连接'], [415, 585, '黑屋'],
    ],
  },
  Cache: {
    // User confirmed all twelve anchors on 2026-10-05 after six position adjustments.
    upper: [
      [320, 270, 'A 点'], [355, 825, 'B 点'], [900, 600, '匪家'],
      [85, 480, '警家'], [482, 525, '中路'], [469, 316, 'A 厅'],
      [400, 188, '蓝门'], [423, 699, 'B 厅'], [412, 643, '管道'],
      [273, 575, 'VIP'], [300, 700, 'B 二楼'], [415, 330, '叉车'],
    ],
  },
  Mirage: {
    upper: [
      [775, 674, 'A1'], [800, 817, 'A2'], [536, 763, 'A 点'],
      [231, 274, 'B 点'], [558, 436, '中路'], [393, 537, 'VIP'],
      [509, 568, '拱门'], [683, 650, '匪跳'], [610, 622, '跳台'],
      [429, 327, '小道'], [285, 698, '警家'], [878, 353, '匪家'],
    ],
  },
  Nuke: {
    upper: [[573, 511, 'A 点'], [729, 585, '外场'], [564, 356, '铁板']],
    lower: [[570, 553, 'B 点'], [565, 385, '斜坡']],
  },
};
