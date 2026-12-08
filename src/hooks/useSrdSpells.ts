// The SRD's spells for an edition, fetched the first time something asks
// (a stat sheet with spells, to open what each one does) and kept after.

import { useEffect, useState } from 'react';
import { loadSrdSpells, type SrdEdition, type SrdSpell } from '../lib/srd';

export function useSrdSpells(edition: SrdEdition, enabled = true): SrdSpell[] | null {
  const [state, setState] = useState<{ edition: SrdEdition; list: SrdSpell[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // Offline, the names just stay plain text.
    loadSrdSpells(edition).then(list => { if (live) setState({ edition, list }); }, () => {});
    return () => { live = false; };
  }, [edition, enabled]);
  return state?.edition === edition ? state.list : null;
}
