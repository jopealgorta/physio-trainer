import {
  contentDisposition,
  EXPORT_CONTENT_TYPES,
  type ExportFormat,
  type PdfLayout,
} from "./model";

/**
 * `format` is required (pdf|xlsx), else null. `qr=0` leaves the QR code out of the PDF and
 * `layout=compact` asks for the compact one. The retired `tracking` parameter (paper tick boxes)
 * is ignored, so URLs saved before it went away keep working.
 */
export function parseExportQuery(
  url: URL,
): { format: ExportFormat; qr: boolean; layout: PdfLayout } | null {
  const format = url.searchParams.get("format");
  if (format !== "pdf" && format !== "xlsx") return null;
  return {
    format,
    qr: url.searchParams.get("qr") !== "0",
    layout: url.searchParams.get("layout") === "compact" ? "compact" : "full",
  };
}

export function fileResponse(
  body: Buffer,
  format: ExportFormat,
  name: string,
  generatedOn: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      ...extraHeaders,
      "Content-Type": EXPORT_CONTENT_TYPES[format],
      "Content-Disposition": contentDisposition(name, generatedOn, format),
      "Cache-Control": "private, no-store",
      "Content-Length": String(body.length),
    },
  });
}
