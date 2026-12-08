// The edition an SRD lookup starts on: the campaign's rules, or in the world
// the edition most of its campaigns play by. The library can still switch.

import { useCampaignMaybe } from '../context/CampaignContext';
import { useWorldMaybe } from '../context/WorldContext';
import { srdEdition, worldEdition, type SrdEdition } from '../lib/srd';

export function useSrdEdition(): SrdEdition {
  const campaign = useCampaignMaybe();
  const world = useWorldMaybe();
  if (campaign) return srdEdition(campaign.selectedCampaign?.rules_edition);
  return worldEdition((world?.campaigns ?? []).filter(c => !c.archived).map(c => c.rulesEdition));
}
