// The SRD library for picking a creature in a campaign: it runs from the
// campaign's stat sheet of that name, or a new copy is added to run it from.
// Scenes, parts and Play's fight use it; what's done with the sheet is theirs.

import { useCampaign } from '../../context/CampaignContext';
import { useCampaignSrdSheet } from '../../hooks/useCampaignSrdSheet';
import { useSrdEdition } from '../../hooks/useSrdEdition';
import { srdSheetNote } from '../../lib/srd';
import type { MonsterStatblock } from '../../lib/database.types';
import { SrdLibrary } from './SrdLibrary';

interface Props {
  open: boolean;
  onClose: () => void;
  addLabel: string;
  onPicked: (sheet: MonsterStatblock) => void | Promise<unknown>;
}

/** Reads the campaign only while open, so a closed one costs nothing where there's no campaign (tests). */
export function SrdCreaturePicker(props: Props) {
  return props.open ? <Picker {...props} /> : null;
}

function Picker({ open, onClose, addLabel, onPicked }: Props) {
  const { monsterStatblocks } = useCampaign();
  const sheetFromSrd = useCampaignSrdSheet();
  const edition = useSrdEdition();
  return (
    <SrdLibrary kind="monsters" open={open} onClose={onClose} edition={edition} addLabel={addLabel}
      note={name => srdSheetNote(monsterStatblocks, name)}
      onAdd={async (m, ed) => { await onPicked(await sheetFromSrd(m, ed)); }} />
  );
}
