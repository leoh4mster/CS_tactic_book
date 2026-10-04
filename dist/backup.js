import { copy, uid, validateBackup, migrateBackup } from './model.js';

export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export function parseBackup(raw) {
  if (new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    throw new Error('备份超过 20 MB，请选择较小的文件。');
  }
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error('文件不是有效的 JSON 备份，现有数据未修改。'); }
  return migrateBackup(data);
}

// Stage the entire import separately. The caller commits it to UI state only
// after persistence succeeds. Both source and destination remain untouched.
export function prepareImport(current, incoming) {
  const candidate = migrateBackup(current);
  incoming = migrateBackup(incoming);
  const teamMap = new Map();
  for (const team of incoming.teams) {
    const id = uid();
    teamMap.set(team.id, id);
    candidate.teams.push({ ...copy(team), id, name: team.name.slice(0, 96) + '（导入）' });
  }
  for (const tactic of incoming.tactics) {
    candidate.tactics.push({
      ...copy(tactic), id: uid(), team: teamMap.get(tactic.team), history: [], updated: Date.now(),
    });
  }
  for (const entry of incoming.trash) {
    // Trash remains deleted after importing. Remap history identities as well.
    const tactic = copy(entry.tactic), id = uid(), team = teamMap.get(tactic.team);
    for (const h of tactic.history) { h.data.id = id; h.data.team = team; }
    candidate.trash.push({ ...copy(entry), tactic: { ...tactic, id, team } });
  }
  return validateBackup(candidate);
}
