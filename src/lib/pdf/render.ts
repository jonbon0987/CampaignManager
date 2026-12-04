// Lays a book out twice: the first pass finds the page each part lands on,
// the second prints the contents page with those numbers. The contents page
// has the same lines both times, so nothing moves between the passes.

import type { ReactElement } from 'react';
import type { PdfCtx } from './context';

/** Turns a document into PDF bytes (pdf().toBlob() in the app, renderToBuffer in scripts). */
export type PdfRenderer<T> = (doc: ReactElement) => Promise<T>;

/**
 * Renders a book whose contents page needs page numbers. `make` builds the
 * document for a set of known page numbers and returns the context it drew
 * with, whose `found` map fills in as it's laid out.
 */
export async function renderTwoPass<T>(
  make: (pages: Map<string, number>) => { doc: ReactElement; ctx: PdfCtx },
  render: PdfRenderer<T>,
): Promise<{ out: T; pages: Map<string, number> }> {
  const first = make(new Map());
  await render(first.doc);
  const pages = new Map(first.ctx.found);
  const second = make(pages);
  const out = await render(second.doc);
  return { out, pages };
}
