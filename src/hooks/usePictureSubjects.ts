import { useMemo } from 'react';
import { useEntityRefs } from '../context/EntityRefContext';
import { placeNote, type PictureSubject } from '../lib/pictureGeneration';

/** PCs, NPCs and places in the current campaign or world, with the pictures that show their look. */
export function usePictureSubjects(): PictureSubject[] {
  const { entities } = useEntityRefs();
  return useMemo(() => entities
    .filter(e => e.kind === 'pc' || e.kind === 'npc' || e.kind === 'location')
    .map(e => ({
      id: e.id,
      kind: e.kind as PictureSubject['kind'],
      name: e.label,
      // A place without a type is listed as "Place", which tells the model nothing.
      note: (e.kind === 'location' ? placeNote(e.sub === 'Place' ? null : e.sub) : e.sub) || undefined,
      image: e.picture ?? null,
    })), [entities]);
}
