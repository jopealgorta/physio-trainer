import { type Document, pdf } from "@react-pdf/renderer";
import {
  cloneElement,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

import type { Locale } from "@/i18n/config";
import type { ContentItem } from "@/server/routines/content";
import { buildExportDocument, type ExportSource, type SourceRoutine } from "@/server/export/model";
import { exportTranslators } from "@/server/export/translate";

/** Sample exports, and ways to look inside a react-pdf tree, for the PDF layout tests. */

export function item(index: number, over: Partial<ContentItem> = {}): ContentItem {
  return {
    id: `item-${index}`,
    exerciseId: `ex-${index}`,
    kind: "strength",
    name: `Exercise ${index}`,
    instructions: "Keep your back straight and breathe out on the way up.",
    holdSeconds: index % 3 === 0 ? 5 : null,
    restSeconds: 60,
    side: index % 2 === 0 ? "both" : null,
    notes: index % 4 === 0 ? "Stop if it hurts." : null,
    sets: [
      {
        reps: 12,
        repsMax: null,
        durationSeconds: null,
        load: null,
        distanceMeters: null,
        intensity: null,
      },
      {
        reps: 10,
        repsMax: null,
        durationSeconds: null,
        load: "5 kg",
        distanceMeters: null,
        intensity: null,
      },
    ],
    media: [{ videoId: `video${String(index).padStart(6, "0")}`, isShort: false }],
    ...over,
  };
}

export function routine(
  id: string,
  blocks: SourceRoutine["sections"][number]["blocks"],
  over: Partial<SourceRoutine> = {},
) {
  return {
    id,
    name: `Routine ${id}`,
    notes: null,
    sessionsPerWeek: 3,
    sessionsPerDay: null,
    sections: [{ key: `s-${id}`, name: "", blocks }],
    phase: null,
    ...over,
  } satisfies SourceRoutine;
}

export function source(over: Partial<ExportSource> = {}): ExportSource {
  return {
    kind: "routine",
    customer: { id: "c", firstName: "Ana", locale: "en" },
    title: "Knee rehab",
    plans: [],
    routines: [],
    planRoutines: [],
    locale: "en",
    generatedOn: "2026-10-02",
    branding: {
      clinicName: "Kine Sur",
      logoUrl: "https://storage.example/logo.jpg",
      accentColor: null,
      contact: {
        email: "hola@kinesur.com",
        phone: "+5491122334455",
        whatsappUrl: null,
        website: null,
      },
    },
    shareUrl: "https://physio.example/kinesur/knee-rehab-abc123",
    ...over,
  };
}

export async function build(src: ExportSource) {
  const { t, summary } = await exportTranslators(src.locale as Locale);
  return { doc: buildExportDocument(src, summary), t };
}

/** Every string the document tree renders, expanding function components (none use hooks). */
export function textOf(node: ReactNode): string[] {
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textOf);
  if (!isValidElement(node)) return [];
  const { type, props } = node as { type: unknown; props: { children?: ReactNode } };
  if (typeof type === "function") return textOf((type as (p: unknown) => ReactNode)(props));
  return textOf(props.children);
}

/** The merged style of the first element whose only child is `text`. */
export function styleOf(node: ReactNode, text: string): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = styleOf(child, text);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const { type, props } = node as {
    type: unknown;
    props: { children?: ReactNode; style?: unknown };
  };
  if (typeof type === "function") return styleOf((type as (p: unknown) => ReactNode)(props), text);
  if (props.children === text) {
    const styles = [props.style].flat(Infinity).filter(Boolean) as Record<string, unknown>[];
    return Object.assign({}, ...styles);
  }
  return styleOf(props.children, text);
}

/** The props of every element of `type` in the tree, expanding function components. */
export function elementsOf(node: ReactNode, type: unknown): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap((child) => elementsOf(child, type));
  if (!isValidElement(node)) return [];
  const element = node as { type: unknown; props: { children?: ReactNode } };
  if (typeof element.type === "function") {
    return elementsOf((element.type as (p: unknown) => ReactNode)(element.props), type);
  }
  const own = element.type === type ? [element.props as Record<string, unknown>] : [];
  return [...own, ...elementsOf(element.props.children, type)];
}

/** Every fixed text drawn from a render prop, as it reads on `pageNumber` of `totalPages`. */
export function fixedTexts(node: ReactNode, pageNumber: number, totalPages = 3): string[] {
  if (Array.isArray(node))
    return node.flatMap((child) => fixedTexts(child, pageNumber, totalPages));
  if (!isValidElement(node)) return [];
  const element = node as {
    type: unknown;
    props: {
      children?: ReactNode;
      render?: (p: { pageNumber: number; totalPages: number }) => unknown;
    };
  };
  if (typeof element.type === "function") {
    return fixedTexts(
      (element.type as (p: unknown) => ReactNode)(element.props),
      pageNumber,
      totalPages,
    );
  }
  const own = element.props.render
    ? [String(element.props.render({ pageNumber, totalPages }) ?? "")]
    : [];
  return [...own, ...fixedTexts(element.props.children, pageNumber, totalPages)];
}

export const pageCount = (buffer: Buffer) =>
  (buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

type LayoutNode = {
  type: string;
  box?: { left: number; top: number; width: number; height: number };
  lines?: { string: string; box: { x: number; width: number }; xAdvance?: number }[];
  children?: LayoutNode[];
};
/** A text as laid out: its page (from 1), its box on that page in points, and its lines. */
export type PlacedText = {
  page: number;
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

/** Every text of a document where react-pdf puts it, to check overlaps, page breaks and losses. */
export async function placedTexts(
  document: ReactElement<ComponentProps<typeof Document>>,
): Promise<PlacedText[]> {
  let layout: LayoutNode | undefined;
  const onRender = (result: unknown) => {
    layout = (result as { _INTERNAL__LAYOUT__DATA_: LayoutNode })._INTERNAL__LAYOUT__DATA_;
  };
  await pdf(cloneElement(document, { onRender })).toBlob();
  const found: PlacedText[] = [];
  const visit = (node: LayoutNode, page: number, x: number, y: number) => {
    const left = x + (node.box?.left ?? 0);
    const top = y + (node.box?.top ?? 0);
    if (node.type === "TEXT" && node.box) {
      const lines = node.lines ?? [];
      // The glyphs, not only the box: text that does not fit its box is drawn past it.
      const drawn = Math.max(0, ...lines.map((line) => line.xAdvance ?? line.box.width));
      found.push({
        page,
        text: lines.map((line) => line.string).join("\n"),
        left,
        right: left + Math.max(node.box.width, drawn),
        top,
        bottom: top + node.box.height,
      });
      return;
    }
    for (const child of node.children ?? []) visit(child, page, left, top);
  };
  layout?.children?.forEach((page, index) => {
    for (const child of page.children ?? []) visit(child, index + 1, 0, 0);
  });
  return found;
}
