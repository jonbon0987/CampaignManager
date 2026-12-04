// @vitest-environment node
// Lays out both books from the sample campaign with the PDF reader's own
// fonts, and checks what landed where.

import { describe, it, expect } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { sampleCampaign } from '../../test/sampleCampaign';
import { BUILT_IN_FONTS } from './fonts';
import { paletteFrom } from './theme';
import { makeCtx } from './context';
import { renderTwoPass } from './render';
import { CampaignBook, sectionsWithContent } from './campaignBook';
import { ALL_SECTION_KEYS } from './sectionInfo';
import { ModuleBook, bookTitle, partyLine } from './moduleBook';
import { moduleScope } from './moduleScope';
import { EMPTY_PLAN } from '../moduleBookPlan';

const palette = paletteFrom(() => null);
const pageCount = (buf: Buffer) => (buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;

describe('the campaign book', () => {
  it('prints every part that has records, and the contents page knows where each starts', async () => {
    const data = sampleCampaign();
    const { out, pages } = await renderTwoPass(p => {
      const ctx = makeCtx({ data, palette, fonts: BUILT_IN_FONTS, pages: p, title: 'Thornwall' });
      return { ctx, doc: <CampaignBook ctx={ctx} sections={ALL_SECTION_KEYS} /> };
    }, renderToBuffer);
    expect(out.subarray(0, 5).toString()).toBe('%PDF-');
    const parts = sectionsWithContent(data).map(s => s.key);
    expect(parts).toHaveLength(12);
    // Cover, contents, then the parts in order, each on a later page than the last.
    const starts = parts.map(k => pages.get(`part-${k}`)!);
    expect(starts[0]).toBe(3);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThan(starts[i - 1]);
    expect(pageCount(out)).toBeGreaterThanOrEqual(starts.at(-1)!);
    expect(pages.get('npc-n1')).toBeGreaterThanOrEqual(pages.get('part-cast')!);
  }, 30_000);

  it('leaves out parts that weren’t chosen or are empty, and the DM’s notes when asked', async () => {
    const data = sampleCampaign();
    data.tables.factions = [];
    const { pages } = await renderTwoPass(p => {
      const ctx = makeCtx({ data, palette, fonts: BUILT_IN_FONTS, pages: p, title: 'T', options: { dmNotes: false } });
      return { ctx, doc: <CampaignBook ctx={ctx} sections={['cast', 'factions', 'lore']} /> };
    }, renderToBuffer);
    expect([...pages.keys()].filter(k => k.startsWith('part-'))).toEqual(['part-cast', 'part-lore']);
    // The secret lore entry is left out without DM notes; the canon one stays.
    expect(pages.has('lore-lo1')).toBe(false);
    expect(pages.has('lore-lo9')).toBe(true);
  }, 30_000);

  it('lays out a part that runs to many pages, and knows the page of each record in it', async () => {
    // react-pdf re-lays the running foot's page number out on every page of a
    // part; with a line height it compounded until about page 12 and failed
    // with "unsupported number". And an anchor is told each page it passes
    // through before the one it lands on, so the last one has to count.
    const data = sampleCampaign();
    const npc = data.tables.npcs[0];
    data.tables.npcs = Array.from({ length: 60 }, (_, i) => ({ ...npc, id: `many-${i}`, name: `Person ${i}`, description: 'A long description. '.repeat(40) }));
    const { out, pages } = await renderTwoPass(p => {
      const ctx = makeCtx({ data, palette, fonts: BUILT_IN_FONTS, pages: p, title: 'T' });
      return { ctx, doc: <CampaignBook ctx={ctx} sections={['cast']} /> };
    }, renderToBuffer);
    expect(pageCount(out)).toBeGreaterThan(20);
    expect(pages.get('npc-many-59')).toBeGreaterThan(20);
  }, 60_000);
});

describe('the adventure module', () => {
  it('is drawn from the records alone when there’s no plan', async () => {
    const data = sampleCampaign();
    const scope = moduleScope(data, ['mod1']);
    const { out, pages } = await renderTwoPass(p => {
      const ctx = makeCtx({ data, palette, fonts: BUILT_IN_FONTS, pages: p, title: 'T' });
      return { ctx, doc: <ModuleBook ctx={ctx} scope={scope} plan={EMPTY_PLAN} /> };
    }, renderToBuffer);
    expect(pageCount(out)).toBeGreaterThan(4);
    expect(pages.get('intro')).toBe(3);
    expect(pages.get('chapter-mod1')).toBeGreaterThan(3);
    expect(pages.has('scene-sc3')).toBe(true);
    expect(pages.has('appendix-npcs')).toBe(true);
    expect(pages.has('appendix-statblocks')).toBe(true);
  }, 30_000);

  it('takes its title from the plan, else the one module', () => {
    const data = sampleCampaign();
    const ctx = makeCtx({ data, palette, fonts: BUILT_IN_FONTS, title: '' });
    const scope = moduleScope(data, ['mod1']);
    expect(bookTitle(ctx, scope, EMPTY_PLAN)).toBe('Into the Thorne Vault');
    expect(bookTitle(ctx, scope, { ...EMPTY_PLAN, title: 'The Vault' })).toBe('The Vault');
    expect(partyLine(ctx)).toBe('For 2 characters of level 5');
  });
});
