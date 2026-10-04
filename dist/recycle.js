import { migrateBackup, validateBackup } from './model.js';

// Build candidates, not in-place mutations. The UI installs a candidate only
// after its complete active-library + recycle-bin record is saved successfully.
export function moveTacticToTrash(book, tacticId, teamId, deletedAt = Date.now()) {
  const candidate = migrateBackup(book);
  const index = candidate.tactics.findIndex(t => t.id === tacticId && t.team === teamId);
  if (index < 0) throw new Error('战术不存在或不属于当前团队，未删除。');
  const [tactic] = candidate.tactics.splice(index, 1);
  candidate.trash.unshift({ tactic, deletedAt });
  return validateBackup(candidate);
}

export function restoreTrashedTactic(book, tacticId, teamId) {
  const candidate = migrateBackup(book);
  const index = candidate.trash.findIndex(entry => entry.tactic.id === tacticId && entry.tactic.team === teamId);
  if (index < 0) throw new Error('回收站中没有这套战术，未恢复。');
  const [{ tactic }] = candidate.trash.splice(index, 1);
  candidate.tactics.push(tactic);
  return validateBackup(candidate);
}
