// Makes a campaign's PDF in the browser: gathers its records, asks the
// assistant for the adventure module's connecting text (when wanted), fetches
// the pictures the book uses, lays the book out and hands back the file.
// Loaded on demand, with react-pdf, only when someone exports a PDF.

import type { ReactElement } from 'react';
import { pdf, type DocumentProps } from '@react-pdf/renderer';
import { supabase } from '../supabase';
import { ENTITY_IMAGES_BUCKET } from '../db';
import { authHeaders } from '../apiClient';
import { getAIProvider } from '../aiProvider';
import { localToday } from '../sessionLifecycle';
import { gatherCampaign } from '../campaignExport';
import { slug, type CampaignExport } from '../campaignMarkdown';
import { cleanPlan, EMPTY_PLAN, type ModuleBookPlan } from '../moduleBookPlan';
import { registerFonts } from './fonts';
import { appFontSource } from './fontFiles';
import { documentPalette } from './theme';
import { makeCtx, type PdfPicture } from './context';
import { renderTwoPass } from './render';
import { CampaignBook, sectionsWithContent } from './campaignBook';
import { ModuleBook, bookTitle } from './moduleBook';
import { appendixOf, buildDigest, knownIds, moduleScope, type ModuleScope } from './moduleScope';
import type { SectionKey } from './sectionInfo';

export type PdfStep = 'records' | 'writing' | 'pictures' | 'layout';
export type PdfProgress = { step: PdfStep; done?: number; total?: number };

interface Common { dmNotes: boolean; pictures: boolean }
export type PdfRequest =
  | ({ kind: 'book'; sections: SectionKey[] } & Common)
  | ({ kind: 'module'; moduleIds: string[]; useAssistant: boolean } & Common);

export interface PdfResult {
  blob: Blob;
  fileName: string;
  pages: number;
  missingPictures: number;
  /** Set when the assistant couldn't write the module's text and the book was made without it. */
  assistantError?: string;
}

// --------------- pictures ---------------

const MAX_SIDE = 1600;

/** A stored picture as a JPEG react-pdf can draw (it reads only JPEG and PNG), at most 1600 px on a side. */
async function toPdfPicture(blob: Blob): Promise<PdfPicture> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No canvas');
  // JPEG has no transparency: paper-white behind see-through handouts.
  g.fillStyle = 'white';
  g.fillRect(0, 0, width, height);
  g.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const src = canvas.toDataURL('image/jpeg', 0.86);
  return { src, width, height };
}

/** Fetches pictures by storage path, a few at a time. One that fails is left out. */
async function fetchPictures(paths: string[], onProgress: (p: PdfProgress) => void): Promise<Map<string, PdfPicture>> {
  const out = new Map<string, PdfPicture>();
  let done = 0;
  onProgress({ step: 'pictures', done, total: paths.length });
  for (let i = 0; i < paths.length; i += 4) {
    await Promise.all(paths.slice(i, i + 4).map(async path => {
      try {
        const { data, error } = await supabase.storage.from(ENTITY_IMAGES_BUCKET).download(path);
        if (!error && data) out.set(path, await toPdfPicture(data));
      } catch { /* left out; counted as missing */ }
      onProgress({ step: 'pictures', done: ++done, total: paths.length });
    }));
  }
  return out;
}

const present = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** The pictures the campaign book draws, for the parts it holds. */
function bookPicturePaths(data: CampaignExport, sections: SectionKey[]): string[] {
  const t = data.tables;
  const has = (k: SectionKey) => sections.includes(k);
  return present([
    ...(has('party') ? t.player_characters.map(p => p.portrait_path) : []),
    ...(has('cast') ? [...t.npcs, ...data.canon.npcs].map(n => n.portrait_path) : []),
    ...(has('places') ? [...t.locations, ...data.canon.locations].map(l => l.map_path) : []),
    ...(has('items') ? t.items.map(i => i.image_path) : []),
    ...(has('modules') ? t.handouts.map(h => h.image_path) : []),
  ]);
}

/** The pictures the adventure module draws: handouts of its scenes, and portraits and maps in its appendices. */
function modulePicturePaths(data: CampaignExport, scope: ModuleScope, plan: ModuleBookPlan): string[] {
  const appendix = appendixOf(data, scope, plan);
  const sceneIds = new Set([...scope.scenes.values()].flat().map(s => s.id));
  return present([
    ...data.tables.handouts.filter(h => h.scene_id && sceneIds.has(h.scene_id)).map(h => h.image_path),
    ...[...data.tables.npcs, ...data.canon.npcs].filter(n => appendix.npcs.includes(n.id)).map(n => n.portrait_path),
    ...[...data.tables.locations, ...data.canon.locations].filter(l => appendix.places.includes(l.id)).map(l => l.map_path),
  ]);
}

// --------------- the assistant ---------------

/** Asks the assistant for the module's connecting text. */
async function writePlan(data: CampaignExport, scope: ModuleScope): Promise<ModuleBookPlan> {
  const res = await fetch('/api/module-book', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ digest: buildDigest(data, scope), provider: getAIProvider() }),
  });
  const body = await res.json().catch(() => ({})) as { plan?: unknown; error?: string };
  if (!res.ok) throw new Error(body.error || `The assistant didn’t answer (${res.status}).`);
  return cleanPlan(body.plan, knownIds(data, scope));
}

// --------------- the file ---------------

export function pdfFileName(data: Pick<CampaignExport, 'campaign' | 'exportedAt'>, kind: 'book' | 'module', title?: string): string {
  const name = slug(kind === 'module' && title ? title : data.campaign.title || data.campaign.name, 'campaign');
  return `${name}-${kind === 'book' ? 'campaign-book' : 'module'}-${localToday(new Date(data.exportedAt))}.pdf`;
}

/** Counts a PDF's pages from its bytes, for the done message. */
async function pageCount(blob: Blob): Promise<number> {
  const text = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
  return (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

/** Makes the PDF the DM asked for. */
export async function exportCampaignPdf(campaignId: string, req: PdfRequest, onProgress: (p: PdfProgress) => void = () => {}): Promise<PdfResult> {
  const data = await gatherCampaign(campaignId, () => onProgress({ step: 'records' }));
  const fonts = registerFonts(appFontSource);
  const palette = documentPalette();
  const render = (doc: ReactElement) => pdf(doc as ReactElement<DocumentProps>).toBlob();

  if (req.kind === 'book') {
    const sections = sectionsWithContent(data, req.sections).map(s => s.key);
    if (sections.length === 0) throw new Error('There’s nothing in those parts yet.');
    const paths = req.pictures ? bookPicturePaths(data, sections) : [];
    const pictures = await fetchPictures(paths, onProgress);
    onProgress({ step: 'layout' });
    const title = data.campaign.title?.trim() || data.campaign.name || 'Campaign';
    const { out } = await renderTwoPass(pages => {
      const ctx = makeCtx({ data, palette, fonts, pictures, pages, title, options: { dmNotes: req.dmNotes } });
      return { ctx, doc: <CampaignBook ctx={ctx} sections={sections} /> };
    }, render);
    return { blob: out, fileName: pdfFileName(data, 'book'), pages: await pageCount(out), missingPictures: paths.length - pictures.size };
  }

  const scope = moduleScope(data, req.moduleIds);
  if (scope.modules.length === 0) throw new Error('Choose at least one module.');
  let plan = EMPTY_PLAN;
  let assistantError: string | undefined;
  if (req.useAssistant) {
    onProgress({ step: 'writing' });
    try {
      plan = await writePlan(data, scope);
    } catch (e) {
      assistantError = e instanceof Error ? e.message : String(e);
    }
  }
  const paths = req.pictures ? modulePicturePaths(data, scope, plan) : [];
  const pictures = await fetchPictures(paths, onProgress);
  onProgress({ step: 'layout' });
  const probe = makeCtx({ data, palette, fonts, title: '' });
  const title = bookTitle(probe, scope, plan);
  const { out } = await renderTwoPass(pages => {
    const ctx = makeCtx({ data, palette, fonts, pictures, pages, title, options: { dmNotes: req.dmNotes } });
    return { ctx, doc: <ModuleBook ctx={ctx} scope={scope} plan={plan} /> };
  }, render);
  return {
    blob: out, fileName: pdfFileName(data, 'module', title), pages: await pageCount(out),
    missingPictures: paths.length - pictures.size, assistantError,
  };
}
