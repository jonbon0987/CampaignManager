/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Renders both PDF books from the sample campaign (src/test/sampleCampaign.ts),
// for looking at the templates while working on them:
//
//   npx tsx scripts/pdfPreview.tsx [out-dir]
//
// Writes campaign-book.pdf and adventure-module.pdf (with a sample plan in
// place of the assistant's).

import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToBuffer } from '@react-pdf/renderer';
import { writeFileSync } from 'node:fs';
import { sampleCampaign } from '../src/test/sampleCampaign';
import { registerFonts, fontFileName } from '../src/lib/pdf/fonts';
import { paletteFromCss } from '../src/lib/pdf/theme';
import { makeCtx } from '../src/lib/pdf/context';
import { renderTwoPass } from '../src/lib/pdf/render';
import { CampaignBook, ALL_SECTION_KEYS } from '../src/lib/pdf/campaignBook';
import { ModuleBook } from '../src/lib/pdf/moduleBook';
import { moduleScope } from '../src/lib/pdf/moduleScope';
import { cleanPlan } from '../src/lib/moduleBookPlan';
import { knownIds } from '../src/lib/pdf/moduleScope';

const out = process.argv[2] ?? 'pdf-preview';
mkdirSync(out, { recursive: true });
const fonts = registerFonts((subset, weight, style) => join('node_modules/@fontsource/eb-garamond/files', fontFileName(subset, weight, style)));
const palette = paletteFromCss(readFileSync('src/index.css', 'utf8'));
const data = sampleCampaign();

const book = await renderTwoPass(pages => {
  const ctx = makeCtx({ data, palette, fonts, pages, title: 'The Thornwall Inheritance' });
  return { ctx, doc: <CampaignBook ctx={ctx} sections={ALL_SECTION_KEYS} /> };
}, renderToBuffer);
writeFileSync(join(out, 'campaign-book.pdf'), book.out);

const scope = moduleScope(data, ['mod1']);
const plan = cleanPlan({
  title: 'The Thornwall Vault', tagline: 'A dead baron’s vault, a thieves’ guild, and something in the water.',
  background: 'Baron Aldric Thorne kept the town’s debts in a **ledger** in his vault. His niece Sable wants it first.',
  overview: '**Chapter 1: Into the Thorne Vault.** The party opens the vault and races the Grey Hand to the ledger.',
  hooks: [{ title: 'The will', text: 'The baron’s will names the party executors.' }, { title: 'Brannoc’s old post', text: 'Brannoc guarded this vault once.' }],
  running: '- Keep the Grey Hand two rooms ahead.\n- Let Sable be charming until cornered.',
  chapters: [{ module_id: 'mod1', intro: 'The vault has been opened from the inside. The party arrives a day late.', outro: 'With the ledger in hand, the town’s debts are theirs to call in.',
    scenes: [
      { scene_id: 'sc1', lead_in: '', npc_ids: [], location_id: 'l3', encounter_ids: [] },
      { scene_id: 'sc2', lead_in: 'The bootprints lead down a stair into the archive.', npc_ids: [], location_id: 'l3', encounter_ids: ['e1'] },
      { scene_id: 'sc3', lead_in: 'Past the archive, the floor slopes into black water.', npc_ids: ['n1'], location_id: 'l3', encounter_ids: [] },
    ] }],
  conclusion: 'The vault is quiet again, but the singing under the river has only begun.',
}, knownIds(data, scope));
const mod = await renderTwoPass(pages => {
  const ctx = makeCtx({ data, palette, fonts, pages, title: plan.title });
  return { ctx, doc: <ModuleBook ctx={ctx} scope={scope} plan={plan} /> };
}, renderToBuffer);
writeFileSync(join(out, 'adventure-module.pdf'), mod.out);
console.log(`Wrote ${out}/campaign-book.pdf and ${out}/adventure-module.pdf`);
console.log('campaign book pages:', Object.fromEntries(book.pages));
