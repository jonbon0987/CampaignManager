/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Renders the PDF books from a campaign's Backup (.zip), or the campaign.json
// inside one, the way the app does (without pictures or the assistant), and
// when a book fails, narrows the failure down to a part and then a record:
//
//   npx tsx --tsconfig tsconfig.app.json scripts/pdfFromBackup.tsx <backup.zip | campaign.json> [out-dir]
//
// Writes campaign-book.pdf and adventure-module.pdf when they render, and
// culprit-<table>.json for each record a failing book can't do without.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { renderToBuffer } from '@react-pdf/renderer';
import type { CampaignExport } from '../src/lib/campaignMarkdown';
import { EMPTY_PLAN } from '../src/lib/moduleBookPlan';
import { registerFonts, fontFileName } from '../src/lib/pdf/fonts';
import { paletteFromCss } from '../src/lib/pdf/theme';
import { makeCtx } from '../src/lib/pdf/context';
import { renderTwoPass } from '../src/lib/pdf/render';
import { CampaignBook, sectionsWithContent } from '../src/lib/pdf/campaignBook';
import { ALL_SECTION_KEYS, type SectionKey } from '../src/lib/pdf/sectionInfo';
import { ModuleBook, bookTitle } from '../src/lib/pdf/moduleBook';
import { moduleScope, modulesInChapterOrder } from '../src/lib/pdf/moduleScope';

const [input, out = 'pdf-from-backup'] = process.argv.slice(2);
if (!input) {
  console.error('Usage: scripts/pdfFromBackup.tsx <backup.zip | campaign.json> [out-dir]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

function load(path: string): CampaignExport {
  if (!path.endsWith('.zip')) return JSON.parse(readFileSync(path, 'utf8'));
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  const name = Object.keys(files).find(f => f.endsWith('campaign.json'));
  if (!name) throw new Error('No campaign.json in that zip.');
  return JSON.parse(strFromU8(files[name]));
}

const original = load(input);
const fonts = registerFonts((subset, weight, style) => join('node_modules/@fontsource/eb-garamond/files', fontFileName(subset, weight, style)));
const palette = paletteFromCss(readFileSync('src/index.css', 'utf8'));
const clone = (d: CampaignExport): CampaignExport => structuredClone(d);

/** Renders a book; the error's message, or null when it renders. */
type Attempt = (data: CampaignExport) => Promise<{ error: string | null; pdf?: Buffer }>;

const bookOf = (sections: SectionKey[]): Attempt => async data => {
  try {
    const keys = sectionsWithContent(data, sections).map(s => s.key);
    if (keys.length === 0) return { error: null };
    const { out: pdf } = await renderTwoPass(pages => {
      const ctx = makeCtx({ data, palette, fonts, pages, title: data.campaign.title || data.campaign.name || 'Campaign' });
      return { ctx, doc: <CampaignBook ctx={ctx} sections={keys} /> };
    }, renderToBuffer);
    return { error: null, pdf };
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
};

const moduleOf = (ids: string[]): Attempt => async data => {
  try {
    const scope = moduleScope(data, ids);
    if (scope.modules.length === 0) return { error: null };
    const title = bookTitle(makeCtx({ data, palette, fonts, title: '' }), scope, EMPTY_PLAN);
    const { out: pdf } = await renderTwoPass(pages => {
      const ctx = makeCtx({ data, palette, fonts, pages, title });
      return { ctx, doc: <ModuleBook ctx={ctx} scope={scope} plan={EMPTY_PLAN} /> };
    }, renderToBuffer);
    return { error: null, pdf };
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
};

type Rows = { label: string; get: (d: CampaignExport) => unknown[]; set: (d: CampaignExport, rows: unknown[]) => void };
const tableRows = (data: CampaignExport): Rows[] => [
  ...Object.keys(data.tables).map(k => ({
    label: k,
    get: (d: CampaignExport) => ((d.tables as unknown as Record<string, unknown[]>)[k] ?? []),
    set: (d: CampaignExport, rows: unknown[]) => { (d.tables as unknown as Record<string, unknown[]>)[k] = rows; },
  })),
  ...(['npcs', 'locations', 'lore_entries'] as const).map(k => ({
    label: `canon.${k}`,
    get: (d: CampaignExport) => d.canon[k] as unknown[],
    set: (d: CampaignExport, rows: unknown[]) => { (d.canon[k] as unknown[]) = rows; },
  })),
];

/** The records of one table a failing book needs to fail: halves the table while it still fails. */
async function narrow(attempt: Attempt, data: CampaignExport, t: Rows): Promise<unknown[] | null> {
  const without = clone(data);
  t.set(without, []);
  if ((await attempt(without)).error) return null; // fails without this table: not the cause
  let rows = t.get(data);
  while (rows.length > 1) {
    const half = rows.slice(0, Math.ceil(rows.length / 2));
    const rest = rows.slice(half.length);
    const tryRows = async (r: unknown[]) => { const d = clone(data); t.set(d, r); return !!(await attempt(d)).error; };
    if (await tryRows(half)) rows = half;
    else if (await tryRows(rest)) rows = rest;
    else break; // it takes records from both halves together
  }
  return rows;
}

async function investigate(name: string, attempt: Attempt, data: CampaignExport) {
  const first = await attempt(data);
  if (!first.error) {
    if (first.pdf) writeFileSync(join(out, `${name}.pdf`), first.pdf);
    console.log(`${name}: rendered (${first.pdf ? `${Math.round(first.pdf.length / 1024)} KB` : 'nothing to show'})`);
    return;
  }
  console.log(`${name}: FAILED: ${first.error}`);
  for (const t of tableRows(data)) {
    if (t.get(data).length === 0) continue;
    const rows = await narrow(attempt, data, t);
    if (!rows) continue;
    console.log(`  needs ${rows.length} record(s) of ${t.label} to fail`);
    writeFileSync(join(out, `culprit-${name}-${t.label}.json`), JSON.stringify(rows, null, 2));
  }
}

console.log(`Campaign: ${original.campaign.title || original.campaign.name}`);
await investigate('campaign-book', bookOf(ALL_SECTION_KEYS), original);
for (const key of ALL_SECTION_KEYS) {
  const r = await bookOf([key])(original);
  if (r.error) console.log(`  part "${key}" alone fails: ${r.error}`);
}
const modules = modulesInChapterOrder(original.tables.modules).map(m => m.id);
await investigate('adventure-module', moduleOf(modules), original);
for (const id of modules) {
  const r = await moduleOf([id])(original);
  if (r.error) console.log(`  module ${id} alone fails: ${r.error}`);
}
