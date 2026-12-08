// The stat sheet an SRD creature is run from in this campaign: the campaign's
// own sheet of that name if it has one, else a new copy. Used wherever a
// creature is linked or fought (encounters, random tables, scenes, parts, Play).

import { useCallback } from 'react';
import { useCampaign } from '../context/CampaignContext';
import { sheetNamed, srdToStatblock, type SrdEdition, type SrdMonster } from '../lib/srd';
import type { MonsterStatblock } from '../lib/database.types';

export function useCampaignSrdSheet(): (m: SrdMonster, edition: SrdEdition) => Promise<MonsterStatblock> {
  const { monsterStatblocks, upsertMonsterStatblock } = useCampaign();
  return useCallback(async (m, edition) =>
    sheetNamed(monsterStatblocks, m.name)
    ?? upsertMonsterStatblock({ ...srdToStatblock(m, edition), sort_order: monsterStatblocks.length }),
  [monsterStatblocks, upsertMonsterStatblock]);
}
