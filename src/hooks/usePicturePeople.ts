import { useMemo } from 'react';
import { useEntityRefs } from '../context/EntityRefContext';
import type { PicturePerson } from '../lib/pictureGeneration';

/** PCs and NPCs in the current campaign or world, with their portraits, as people a picture can show. */
export function usePicturePeople(): PicturePerson[] {
  const { entities } = useEntityRefs();
  return useMemo(() => entities
    .filter(e => e.kind === 'pc' || e.kind === 'npc')
    .map(e => ({ id: e.id, kind: e.kind as 'pc' | 'npc', name: e.label, note: e.sub || undefined, portrait: e.portrait ?? null })), [entities]);
}
