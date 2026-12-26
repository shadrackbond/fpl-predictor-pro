interface ContextPlayer { id?: number; fpl_id?: number; web_name: string }
const normalized = (text: string) => ` ${text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

// Select from official database rows; never ask another model to retrieve context.
export function selectAssistantPlayers<T extends ContextPlayer>(
  players: T[],
  question: string,
  history: Array<{ role: string; content: string }>,
  predictedFplIds: number[],
  ownedIds: number[] = [],
): T[] {
  const query = normalized(question);
  const recent = normalized(history.filter(m => m.role === 'user').slice(-2).map(m => m.content).join(' '));
  const topIds = new Set(predictedFplIds);
  const squad = new Set(ownedIds);
  return players.map((player, index) => {
    const name = normalized(player.web_name);
    const score = query.includes(name) ? 4 : squad.has(player.id!) ? 3 : recent.includes(name) ? 2 : topIds.has(player.fpl_id!) ? 1 : 0;
    return { player, index, score };
  }).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, 60).map(row => row.player);
}
