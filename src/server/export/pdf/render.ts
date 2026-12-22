import { renderToBuffer } from "@react-pdf/renderer";

import { LOGO_MAX_BYTES } from "@/lib/branding";
import { fetchImageDataUri } from "@/server/images";

import type { ExportDocument, PdfLayout } from "../model";
import type { ExportTranslate } from "../translate";
import { type CompactDensity, ExportPdfCompact } from "./compact";
import { ExportPdf } from "./document";
import { registerFonts } from "./fonts";

export type PdfOptions = {
  /** `compact`: one line per exercise, on one page when it fits. */
  layout?: PdfLayout;
  fetchImpl?: typeof fetch;
};

/**
 * The branded A4 PDF. The clinic logo, its only image, is fetched up front and embedded as a data
 * URI; when that fails it is left out, so the PDF always renders.
 */
export async function renderExportPdf(
  doc: ExportDocument,
  t: ExportTranslate,
  { layout = "full", fetchImpl }: PdfOptions = {},
): Promise<Buffer> {
  registerFonts();
  const logo = doc.branding.logoUrl
    ? await fetchImageDataUri(doc.branding.logoUrl, { maxBytes: LOGO_MAX_BYTES, fetchImpl })
    : null;
  // Called directly (no hooks) so renderToBuffer gets the <Document> element it expects.
  if (layout === "full") return renderToBuffer(ExportPdf({ doc, t, logo }));

  const compact = async (density: CompactDensity) => {
    let pages = 1;
    const onTotalPages = (total: number) => (pages = total);
    const buffer = await renderToBuffer(ExportPdfCompact({ doc, t, logo, density, onTotalPages }));
    return { buffer, pages };
  };
  // The tight spacing is worth it only when it saves the second page.
  const normal = await compact("normal");
  if (normal.pages === 1) return normal.buffer;
  const tight = await compact("tight");
  return tight.pages === 1 ? tight.buffer : normal.buffer;
}
