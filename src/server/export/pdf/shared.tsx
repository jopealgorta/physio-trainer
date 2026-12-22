import { Link, Polygon, StyleSheet, Svg, Text } from "@react-pdf/renderer";
import type { ComponentProps } from "react";

import { CALENDAR_DATE_FORMAT, calendarDateToDate } from "@/lib/calendar-date";
import { normalizeHex, printAccent } from "@/lib/color";

import type { ExportBlock, ExportDocument, ExportItem, ExportPhase, ExportRoutine } from "../model";
import type { ExportTranslate } from "../translate";

/** What the full (`document.tsx`) and compact (`compact.tsx`) layouts have in common. */

/**
 * Greyscale-safe palette: the PDF is often printed in black and white. The clinic accent (made
 * readable as small text on paper) is used sparingly: the title rule, section headings, the
 * superset bar and video links.
 */
export const FOREGROUND = "#171717";
export const SECONDARY = "#525252";
export const MUTED = "#737373";
export const RULE = "#d4d4d4";
export const LIGHT_RULE = "#e5e5e5";
export const CALLOUT = "#f5f5f5";

export const formatDay = (locale: string, day: string) =>
  new Intl.DateTimeFormat(locale, CALENDAR_DATE_FORMAT).format(calendarDateToDate(day));

export function phaseLine(
  phase: ExportPhase | null,
  locale: string,
  t: ExportTranslate,
): string | null {
  if (!phase) return null;
  const parts: string[] = [];
  if (phase.label) parts.push(t("pdf.phase", { label: phase.label }));
  const { startsOn, endsOn } = phase;
  if (startsOn && endsOn) {
    parts.push(
      t("pdf.dateRange", { from: formatDay(locale, startsOn), to: formatDay(locale, endsOn) }),
    );
  } else if (startsOn) {
    parts.push(t("pdf.from", { date: formatDay(locale, startsOn) }));
  } else if (endsOn) {
    parts.push(t("pdf.until", { date: formatDay(locale, endsOn) }));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export type Context = {
  doc: ExportDocument;
  t: ExportTranslate;
  /** The clinic accent, readable as small text on white; neutral without one. */
  accent: string;
};

export function accentOf(doc: ExportDocument): string {
  const { accentColor } = doc.branding;
  return accentColor && normalizeHex(accentColor) ? printAccent(accentColor) : FOREGROUND;
}

/** The clinic's email, phone and website, the first and last as links; [] without a contact. */
export function contactParts(doc: ExportDocument, linkStyle: ComponentProps<typeof Link>["style"]) {
  const contact = doc.branding.contact;
  return contact
    ? [
        contact.email ? (
          <Link key="email" src={`mailto:${contact.email}`} style={linkStyle}>
            {contact.email}
          </Link>
        ) : null,
        contact.phone ? <Text key="phone">{contact.phone}</Text> : null,
        contact.website ? (
          <Link key="website" src={contact.website} style={linkStyle}>
            {contact.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </Link>
        ) : null,
      ].filter((part) => part !== null)
    : [];
}

/** A play triangle: Outfit has no ▶ glyph. */
export function PlayIcon({
  color,
  style,
}: {
  color: string;
  style: ComponentProps<typeof Svg>["style"];
}) {
  return (
    <Svg style={style} viewBox="0 0 11 13">
      <Polygon points="0,0 11,6.5 0,13" fill={color} />
    </Svg>
  );
}

const runningStyles = StyleSheet.create({
  runningTitle: {
    position: "absolute",
    top: 20,
    width: 340,
    fontSize: 8,
    color: MUTED,
    maxLines: 1,
    textOverflow: "ellipsis",
  },
  runningCustomer: {
    position: "absolute",
    top: 20,
    width: 150,
    fontSize: 8,
    color: MUTED,
    textAlign: "right",
    maxLines: 1,
    textOverflow: "ellipsis",
  },
});

/** The document title and customer, at the top of every page after the first. */
export function RunningHeader({
  doc,
  t,
  margin,
}: Pick<Context, "doc" | "t"> & {
  /** The page's side margin. */
  margin: number;
}) {
  const title = doc.title ?? t("pdf.allTitle");
  const customer = t("pdf.forCustomer", { name: doc.customer.firstName });
  return (
    <>
      {/* One line each, however long the title or name: page content starts right below. */}
      <Text
        style={[runningStyles.runningTitle, { left: margin }]}
        fixed
        render={({ pageNumber }) => (pageNumber > 1 ? title : "")}
      />
      <Text
        style={[runningStyles.runningCustomer, { right: margin }]}
        fixed
        render={({ pageNumber }) => (pageNumber > 1 ? customer : "")}
      />
    </>
  );
}

/**
 * One exercise, numbered 1, 2, 3… through the routine or labelled A1, A2 inside a superset;
 * superset members carry the group's left rule, the first one its caption too.
 */
export type ItemRowData = {
  kind: "item";
  item: ExportItem;
  number: string;
  caption: string | null;
  inGroup: boolean;
};
/** A section heading, shown only when the routine has two or more non-empty sections. */
export type HeadingRow = { kind: "heading"; name: string };
export type Row = ItemRowData | HeadingRow;

export function rows(routine: ExportRoutine, t: ExportTranslate): Row[] {
  let singles = 0;
  return routine.sections.flatMap((section): Row[] => {
    const heading: Row[] = routine.sectionHeadings ? [{ kind: "heading", name: section.name }] : [];
    const items = section.blocks.flatMap((block: ExportBlock): ItemRowData[] => {
      if (block.kind === "single") {
        singles += 1;
        const number = String(singles);
        return [{ kind: "item", item: block.item, number, caption: null, inGroup: false }];
      }
      const caption =
        block.restSeconds !== null
          ? t("pdf.supersetRest", { seconds: block.restSeconds })
          : t("pdf.superset");
      return block.items.map((item, index) => ({
        kind: "item",
        item,
        number: item.label ?? "",
        caption: index === 0 ? caption : null,
        inGroup: true,
      }));
    });
    return [...heading, ...items];
  });
}

export const rowKey = (row: Row, index: number) =>
  row.kind === "heading" ? `heading-${index}` : row.item.id;
