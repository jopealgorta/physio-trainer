import {
  Document,
  Image,
  Link,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";

import { type Weekday, weekdayName } from "@/lib/plans";
import { qrCode } from "@/lib/qr";

import type { ExportPlan, ExportRoutine, ExportWeekDay } from "../model";
import { frequencyLine } from "../translate";
import { PDF_FONT } from "./fonts";
import {
  accentOf,
  contactParts,
  type Context,
  FOREGROUND,
  formatDay,
  type ItemRowData,
  LIGHT_RULE,
  MUTED,
  phaseLine,
  PlayIcon,
  rowKey,
  rows,
  RULE,
  RunningHeader,
  SECONDARY,
} from "./shared";

/** `tight` squeezes the type and spacing to fit one page (see `renderExportPdf`). */
export type CompactDensity = "normal" | "tight";

const MARGIN = 32;
const GUTTER = 22;
/** The play icon's own column, kept free without a video: beside a wrapped name it would overlap. */
const PLAY_COLUMN = 11;
/** The superset bar sits in the page margin, so members line up with single exercises. */
const GROUP_BAR = 2;
const GROUP_INSET = 6;
/**
 * Room a title, its notes or a section heading need below them, so they never sit at the bottom of
 * a page without the exercise they introduce. react-pdf only looks at siblings that come earlier
 * and later, so all of these and the exercises are direct children of the page.
 */
const HEADING_PRESENCE = 120;
/** With more lines of notes than this an exercise may break across pages instead of moving whole. */
const LONG_NOTES = 20;

/** What changes between the two densities. Nothing prints smaller than 8 pt. */
const SIZES = {
  normal: {
    top: 32,
    title: 15,
    routine: 11.5,
    text: 9.5,
    small: 8.5,
    itemPadding: 4,
    gap: 14,
    rule: 8,
  },
  tight: { top: 22, title: 13, routine: 10, text: 8.5, small: 8, itemPadding: 2, gap: 8, rule: 5 },
} as const satisfies Record<CompactDensity, Record<string, number>>;

function createStyles(size: (typeof SIZES)[CompactDensity]) {
  return StyleSheet.create({
    // No lineHeight here: it breaks the fixed footer (see the full layout's page style). A style
    // with a lineHeight needs its own fontSize too: react-pdf multiplies it by 18 pt otherwise,
    // not by the inherited size.
    page: {
      fontFamily: PDF_FONT,
      fontSize: size.text,
      color: FOREGROUND,
      paddingTop: size.top,
      paddingHorizontal: MARGIN,
      paddingBottom: 74,
    },
    // Without a QR code the footer is only the page number.
    pageWithoutShare: { paddingBottom: 42 },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    // `flex: 1`, not only `flexShrink`, wherever a text stands beside another: react-pdf does not
    // wrap it otherwise, and prints one over the other.
    brand: { flexDirection: "row", alignItems: "center", flex: 1, marginRight: 16 },
    logo: { height: 22, maxWidth: 80, objectFit: "contain", marginRight: 8 },
    clinic: { fontSize: 8, color: SECONDARY, flex: 1 },
    clinicName: { fontWeight: 700, color: FOREGROUND },
    contactLink: { color: SECONDARY, textDecoration: "none" },
    audience: { fontSize: 8, color: SECONDARY, flexShrink: 0 },
    titleRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
      marginTop: size.rule,
    },
    title: { fontSize: size.title, fontWeight: 700, lineHeight: 1.2, flex: 1 },
    routineTitle: { fontSize: size.routine, fontWeight: 700, lineHeight: 1.2, flex: 1 },
    // Kept to half the row, so long dates wrap too.
    meta: {
      fontSize: size.small,
      color: SECONDARY,
      lineHeight: 1.2,
      textAlign: "right",
      maxWidth: "50%",
      flexShrink: 0,
      marginLeft: 12,
    },
    rule: { borderBottomWidth: 1, marginTop: size.rule / 2, marginBottom: size.rule },
    nothing: { fontSize: 11, color: SECONDARY },
    notes: { fontSize: size.small, color: SECONDARY, lineHeight: 1.3, marginTop: 2 },
    week: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
    weekGroup: { fontSize: size.small, lineHeight: 1.3, marginRight: 16 },
    weekDays: { fontWeight: 700 },
    dayNote: { color: SECONDARY },
    sectionHeading: { fontSize: size.text, fontWeight: 700, lineHeight: 1.2, marginTop: size.rule },
    item: {
      paddingVertical: size.itemPadding,
      borderBottomWidth: 0.5,
      borderBottomColor: LIGHT_RULE,
    },
    line: { flexDirection: "row", alignItems: "flex-start" },
    headingLine: { flexDirection: "row", alignItems: "flex-end" },
    spaced: { marginTop: size.gap },
    number: {
      width: GUTTER,
      fontSize: size.text,
      fontWeight: 700,
      color: MUTED,
      lineHeight: 1.25,
      flexShrink: 0,
    },
    // Name and dose share the line: the name takes what is left, a long dose wraps.
    name: { flex: 1, paddingLeft: PLAY_COLUMN, textDecoration: "none" },
    nameText: {
      fontSize: size.text,
      fontWeight: 700,
      color: FOREGROUND,
      lineHeight: 1.25,
      flexShrink: 1,
    },
    play: { position: "absolute", left: 0, top: size.text * 0.3, width: 5.5, height: 6.5 },
    dose: {
      fontSize: size.text,
      maxWidth: "58%",
      marginLeft: 12,
      textAlign: "right",
      lineHeight: 1.25,
      flexShrink: 0,
    },
    itemNotes: {
      fontSize: size.small,
      color: SECONDARY,
      lineHeight: 1.25,
      marginLeft: GUTTER + PLAY_COLUMN,
    },
    notesLabel: { fontWeight: 700 },
    group: {
      borderLeftWidth: GROUP_BAR,
      paddingLeft: GROUP_INSET,
      marginLeft: -(GROUP_BAR + GROUP_INSET),
    },
    groupFirst: { marginTop: size.itemPadding },
    caption: { fontSize: 8, fontWeight: 700, lineHeight: 1.2 },
    footer: {
      position: "absolute",
      left: MARGIN,
      right: MARGIN,
      bottom: 18,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
      borderTopWidth: 0.5,
      borderTopColor: RULE,
      paddingTop: 6,
    },
    share: { flexDirection: "row", alignItems: "center", flexShrink: 1, marginRight: 16 },
    qr: { width: 40, height: 40, marginRight: 8 },
    scan: { fontSize: 8, fontWeight: 700 },
    url: { fontSize: 8, color: SECONDARY, marginTop: 2, textDecoration: "none" },
    // A render-prop Text is measured before it has content: give it room up front.
    pageNumber: { fontSize: 8, color: SECONDARY, width: 120, textAlign: "right", flexShrink: 0 },
  });
}

const STYLES = { normal: createStyles(SIZES.normal), tight: createStyles(SIZES.tight) };

type CompactContext = Context & { styles: (typeof STYLES)[CompactDensity] };

function Header({ doc, t, styles, logo }: CompactContext & { logo: string | null }) {
  const contact = contactParts(doc, styles.contactLink);
  return (
    <View style={styles.header}>
      <View style={styles.brand}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt. */}
        {logo ? <Image src={logo} style={styles.logo} /> : null}
        <Text style={styles.clinic}>
          <Text style={styles.clinicName}>{doc.branding.clinicName}</Text>
          {contact.flatMap((part) => [" · ", part])}
        </Text>
      </View>
      <Text style={styles.audience}>
        {`${t("pdf.forCustomer", { name: doc.customer.firstName })} · ${formatDay(doc.locale, doc.generatedOn)}`}
      </Text>
    </View>
  );
}

/** "Phase 2 · 1 Sep – 31 Oct · 3 sessions a week": what is set, or null. */
function routineMeta(routine: ExportRoutine, { doc, t }: Pick<Context, "doc" | "t">) {
  const parts = [phaseLine(routine.phase, doc.locale, t), frequencyLine(routine, t)];
  return parts.filter(Boolean).join(" · ") || null;
}

type WeekGroup = Pick<ExportWeekDay, "entries" | "notes"> & { weekdays: number[] };

/** The days with something on them, those with the same routines and note together. */
function weekGroups(plan: ExportPlan): WeekGroup[] {
  const groups = new Map<string, WeekGroup>();
  for (const { weekday, entries, notes } of plan.week) {
    if (entries.length === 0 && !notes) continue;
    const key = JSON.stringify([entries, notes]);
    const group = groups.get(key);
    if (group) group.weekdays.push(weekday);
    else groups.set(key, { weekdays: [weekday], entries, notes });
  }
  return [...groups.values()];
}

type SectionProps = {
  /** Its name is the document's title, so it is not repeated. */
  titled: boolean;
  /** The first on the page: no space above it. */
  first: boolean;
};

/** A plan's or routine's name with its dates and frequency, on one line. */
function SectionTitle({
  name,
  meta,
  first,
  styles,
}: Pick<CompactContext, "styles"> &
  Pick<SectionProps, "first"> & { name: string; meta: string | null }) {
  return (
    <View
      style={first ? styles.headingLine : [styles.headingLine, styles.spaced]}
      wrap={false}
      minPresenceAhead={HEADING_PRESENCE}
    >
      <Text style={styles.routineTitle}>{name}</Text>
      {meta ? <Text style={styles.meta}>{meta}</Text> : null}
    </View>
  );
}

function PlanSection({
  plan,
  titled,
  first,
  ...context
}: CompactContext & SectionProps & { plan: ExportPlan }) {
  const { doc, t, styles } = context;
  const phase = phaseLine(plan.phase, doc.locale, t);
  const groups = weekGroups(plan);
  const lines = groups.map(({ weekdays, entries, notes }) => (
    <Text key={weekdays.join()} style={styles.weekGroup}>
      <Text style={styles.weekDays}>
        {weekdays.map((weekday) => weekdayName(doc.locale, weekday as Weekday, "short")).join(", ")}
      </Text>
      {entries.length > 0
        ? `  ${entries
            .map((entry) =>
              entry.label ? `${entry.label} · ${entry.routineName}` : entry.routineName,
            )
            .join(", ")}`
        : null}
      {notes ? <Text style={styles.dayNote}>{`  ${notes}`}</Text> : null}
    </Text>
  ));
  return (
    <>
      {titled ? null : <SectionTitle name={plan.name} meta={phase} first={first} styles={styles} />}
      {plan.notes ? <Text style={styles.notes}>{plan.notes}</Text> : null}
      {/* Side by side when short; one below the other once a day has a note. */}
      {groups.some((group) => group.notes) ? lines : <View style={styles.week}>{lines}</View>}
    </>
  );
}

const isLong = (notes: string | null) => (notes?.split("\n").length ?? 0) > LONG_NOTES;

function ItemRow({ row, t, accent, styles }: CompactContext & { row: ItemRowData }) {
  const { item, number, caption, inGroup } = row;
  const name = <Text style={styles.nameText}>{item.name}</Text>;
  return (
    <View
      style={
        inGroup ? [styles.group, caption ? styles.groupFirst : {}, { borderLeftColor: accent }] : {}
      }
      wrap={isLong(item.notes)}
    >
      {caption ? <Text style={[styles.caption, { color: accent }]}>{caption}</Text> : null}
      <View style={styles.item}>
        <View style={styles.line} wrap={false}>
          <Text style={styles.number}>{number}</Text>
          {item.videoUrl ? (
            <Link src={item.videoUrl} style={styles.name}>
              <PlayIcon color={accent} style={styles.play} />
              {name}
            </Link>
          ) : (
            <View style={styles.name}>{name}</View>
          )}
          {item.summary ? <Text style={styles.dose}>{item.summary}</Text> : null}
        </View>
        {item.notes ? (
          <Text style={styles.itemNotes}>
            <Text style={styles.notesLabel}>{`${t("pdf.notes")}: `}</Text>
            {item.notes}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function RoutineSection({
  routine,
  titled,
  first,
  ...context
}: CompactContext & SectionProps & { routine: ExportRoutine }) {
  const { t, accent, styles } = context;
  const meta = routineMeta(routine, context);
  return (
    <>
      {titled ? null : (
        <SectionTitle name={routine.name} meta={meta} first={first} styles={styles} />
      )}
      {routine.notes ? (
        <Text style={styles.notes} minPresenceAhead={HEADING_PRESENCE}>
          {routine.notes}
        </Text>
      ) : null}
      {rows(routine, t).map((row, index) =>
        row.kind === "heading" ? (
          <Text
            key={rowKey(row, index)}
            style={[styles.sectionHeading, { color: accent }]}
            minPresenceAhead={HEADING_PRESENCE}
          >
            {row.name}
          </Text>
        ) : (
          <ItemRow key={rowKey(row, index)} row={row} {...context} />
        ),
      )}
    </>
  );
}

function Footer({
  doc,
  t,
  styles,
  onTotalPages,
}: CompactContext & Pick<ExportPdfCompactProps, "onTotalPages">) {
  const qr = doc.shareUrl ? qrCode(doc.shareUrl) : null;
  return (
    <View style={styles.footer} fixed>
      <View style={styles.share}>
        {doc.shareUrl && qr ? (
          <>
            <Svg style={styles.qr} viewBox={`0 0 ${qr.size} ${qr.size}`}>
              <Path d={qr.path} fill="#000" />
            </Svg>
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.scan}>{t("pdf.scan")}</Text>
              <Link src={doc.shareUrl} style={styles.url}>
                {doc.shareUrl.replace(/^https?:\/\//, "")}
              </Link>
            </View>
          </>
        ) : null}
      </View>
      <Text
        style={styles.pageNumber}
        fixed
        render={({ pageNumber, totalPages }) => {
          // Known once the pages are laid out; react-pdf draws the footer before that too.
          if (totalPages) onTotalPages?.(totalPages);
          return t("pdf.page", { page: pageNumber, total: totalPages });
        }}
      />
    </View>
  );
}

export type ExportPdfCompactProps = Pick<Context, "doc" | "t"> & {
  logo: string | null;
  density: CompactDensity;
  /** Told how many pages the document takes while it renders. */
  onTotalPages?: (total: number) => void;
};

/**
 * The compact A4 export (spec 14): one line per exercise with its dose and notes, no instructions
 * (the QR and video links lead to them), and the week summed up by routine.
 */
export function ExportPdfCompact({ doc, t, logo, density, onTotalPages }: ExportPdfCompactProps) {
  const styles = STYLES[density];
  const context: CompactContext = { doc, t, accent: accentOf(doc), styles };
  // The plan or routine that gives the document its title: not named again below it.
  const plan = doc.plans.length === 1 && doc.plans[0]!.name === doc.title ? doc.plans[0]! : null;
  const routine =
    doc.plans.length === 0 && doc.routines.length === 1 && doc.routines[0]!.name === doc.title
      ? doc.routines[0]!
      : null;
  const meta = plan
    ? phaseLine(plan.phase, doc.locale, t)
    : routine
      ? routineMeta(routine, context)
      : null;
  return (
    <Document
      title={doc.title ?? t("pdf.allTitle")}
      author={doc.branding.clinicName}
      language={doc.locale}
    >
      <Page size="A4" style={doc.shareUrl ? styles.page : [styles.page, styles.pageWithoutShare]}>
        {/* Fixed chrome goes first: react-pdf only repeats it on pages laid out after it. */}
        <RunningHeader doc={doc} t={t} margin={MARGIN} />
        <Footer {...context} onTotalPages={onTotalPages} />
        <Header {...context} logo={logo} />
        <View style={styles.titleRow}>
          <Text style={styles.title}>{doc.title ?? t("pdf.allTitle")}</Text>
          {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        </View>
        <View style={[styles.rule, { borderBottomColor: context.accent }]} />
        {doc.isEmpty ? (
          <Text style={styles.nothing}>{t("pdf.nothing")}</Text>
        ) : (
          <>
            {doc.plans.map((item, index) => (
              <PlanSection
                key={item.id}
                plan={item}
                titled={item === plan}
                first={index === 0}
                {...context}
              />
            ))}
            {doc.routines.map((item, index) => (
              <RoutineSection
                key={item.id}
                routine={item}
                titled={item === routine}
                first={index === 0 && doc.plans.length === 0}
                {...context}
              />
            ))}
          </>
        )}
      </Page>
    </Document>
  );
}
