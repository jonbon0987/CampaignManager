// The SRD's magic items and equipment for an edition, together, fetched the
// first time something asks (giving an item by name) and kept after.

import { useEffect, useState } from 'react';
import { loadSrdItems, type SrdEdition, type SrdItem } from '../lib/srd';

export function useSrdItems(edition: SrdEdition, enabled: boolean): SrdItem[] | null {
  const [state, setState] = useState<{ edition: SrdEdition; list: SrdItem[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // Offline, names are only the campaign's own.
    Promise.all([loadSrdItems(edition, 'magic'), loadSrdItems(edition, 'equipment')])
      .then(([magic, gear]) => { if (live) setState({ edition, list: [...magic, ...gear] }); }, () => {});
    return () => { live = false; };
  }, [edition, enabled]);
  return state?.edition === edition ? state.list : null;
}
