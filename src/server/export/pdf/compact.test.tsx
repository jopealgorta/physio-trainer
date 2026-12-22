// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Link, renderToBuffer } from "@react-pdf/renderer";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { youtubeWatchUrl } from "@/lib/youtube";
import {
  build,
  elementsOf,
  item,
  pageCount,
  type PlacedText,
  placedTexts,
  routine,
  source,
  textOf,
} from "@/test/export-pdf";

import type { ExportSource, SourceRoutine } from "../model";
import { type CompactDensity, ExportPdfCompact } from "./compact";
import { registerFonts } from "./fonts";
import { renderExportPdf } from "./render";

// Unit tests run without the int config's server-only alias; the real package throws here.
vi.mock("server-only", () => ({}));

const noLogo = { clinicName: "Kine Sur", logoUrl: null, accentColor: null, contact: null };

const singles = (count: number, over: Parameters<typeof item>[1] = {}) =>
  Array.from({ length: count }, (_, i) => ({
    kind: "single" as const,
    item: item(i + 1, { notes: null, ...over }),
  }));
const exercises = (count: number, over: Parameters<typeof item>[1] = {}) =>
  source({ branding: noLogo, routines: [routine("R", singles(count, over))] });

async function tree(src: ExportSource, density: CompactDensity = "normal") {
  const { doc, t } = await build(src);
  return ExportPdfCompact({ doc, t, logo: null, density });
}
const texts = async (src: ExportSource) => textOf(await tree(src));

/** Pages of the compact PDF as exported, failing on content react-pdf could not fit or break. */
async function compactPages(src: ExportSource) {
  const { doc, t } = await build(src);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const buffer = await renderExportPdf(doc, t, { layout: "compact" });
    expect(warn.mock.calls.filter((args) => String(args[0]).includes("can't wrap"))).toEqual([]);
    return pageCount(buffer);
  } finally {
    warn.mockRestore();
  }
}
/** Pages at one spacing, without the fitting. */
async function pagesAt(density: CompactDensity, src: ExportSource) {
  registerFonts();
  return pageCount(await renderToBuffer(await tree(src, density)));
}

const plan = (over: Partial<ExportSource["plans"][number]> = {}): ExportSource =>
  source({
    kind: "plan",
    title: "Week one",
    branding: noLogo,
    plans: [
      {
        id: "p",
        name: "Week one",
        notes: null,
        phase: null,
        days: [],
        entries: [
          { weekday: 1, label: null, routineId: "S" },
          { weekday: 2, label: "Morning", routineId: "M" },
          { weekday: 3, label: null, routineId: "S" },
          { weekday: 5, label: null, routineId: "S" },
        ],
        ...over,
      },
    ],
    planRoutines: [
      routine("S", singles(2), { name: "Strength" }),
      routine("M", singles(1), { name: "Mobility" }),
    ],
  });

describe("ExportPdfCompact", () => {
  it("lists name, dose and notes, without the instructions", async () => {
    const src = source({
      routines: [
        routine("R", [{ kind: "single", item: item(4) }], { notes: "Warm up for five minutes." }),
      ],
    });
    const { doc } = await build(src);
    const block = doc.routines[0]!.sections[0]!.blocks[0]!;
    const summary = block.kind === "single" ? block.item.summary : "";
    expect(summary).not.toBe("");

    const found = await texts(src);
    expect(found).toContain("Exercise 4");
    expect(found).toContain(summary);
    expect(found).toContain("Stop if it hurts.");
    expect(found).toContain("Warm up for five minutes.");
    expect(found.join(" ")).not.toContain("Keep your back straight");
  });

  it("links the exercise to its video, with an icon instead of words", async () => {
    const node = await tree(
      source({
        routines: [
          routine("R", [
            {
              kind: "single",
              item: item(1, { media: [{ videoId: "abcdefghijk", isShort: false }] }),
            },
            { kind: "single", item: item(2, { media: [] }) },
          ]),
        ],
      }),
    );
    const videos = elementsOf(node, Link).filter((link) => String(link.src).includes("youtube"));
    expect(videos.map((link) => link.src)).toEqual([youtubeWatchUrl("abcdefghijk", false)]);
    expect(textOf(videos[0]!.children as ReactNode)).toEqual(["Exercise 1"]);
    expect(textOf(node)).not.toContain("Watch video");
  });

  it("numbers exercises, labels supersets with their rest and heads each section", async () => {
    const found = await texts(
      source({
        routines: [
          {
            ...routine("R", []),
            sections: [
              { key: "a", name: "Warm-up", blocks: [{ kind: "single", item: item(1) }] },
              {
                key: "b",
                name: "Main",
                blocks: [
                  { kind: "group", key: "g", restSeconds: 90, items: [item(2), item(3)] },
                  { kind: "single", item: item(5) },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(found.filter((s) => /^(\d+|[A-Z]\d)$/.test(s))).toEqual(["1", "A1", "A2", "2"]);
    expect(found).toContain("Superset · rest 90 s between rounds");
    expect(found).toEqual(expect.arrayContaining(["Warm-up", "Main"]));
  });

  it("sums the week up by routine, leaving rest days out", async () => {
    const found = await texts(plan());
    expect(found).toContain("Mon, Wed, Fri");
    expect(found).toContain("Tue");
    expect(found.join(" ")).toContain("Morning · Mobility");
    expect(found.join(" ")).not.toContain("Rest");
    expect(found.join(" ")).not.toMatch(/Thu|Sat|Sun/);
  });

  it("keeps the plan's notes and every day note", async () => {
    const found = await texts(
      plan({
        notes: "Walk daily.",
        days: [
          { weekday: 3, notes: "Go easy today." },
          { weekday: 7, notes: "Stretch instead." },
        ],
      }),
    );
    // Wednesday has its own note, so it no longer shares a line with Monday and Friday.
    expect(found).toEqual(expect.arrayContaining(["Mon, Fri", "Wed", "Sun"]));
    const all = found.join(" ");
    for (const note of ["Walk daily.", "Go easy today.", "Stretch instead."]) {
      expect(all).toContain(note);
    }
  });

  it("prints the frequency and dates of a routine that titles the document", async () => {
    const found = await texts(
      source({
        title: "Routine R",
        routines: [
          routine("R", singles(1), {
            phase: { label: "Phase 2", startsOn: null, endsOn: null },
          }),
        ],
      }),
    );
    expect(found.filter((s) => s === "Routine R")).toHaveLength(1);
    expect(found.join(" ")).toContain("Phase 2 · 3 sessions a week");
  });

  it("says so when there is nothing to export", async () => {
    const src = source({ kind: "customer", title: null, shareUrl: null, branding: noLogo });
    expect(await texts(src)).toContain("Nothing is scheduled right now.");
    expect(await compactPages(src)).toBe(1);
  });

  it.each(["normal", "tight"] as const)("never prints below 8 pt (%s)", async (density) => {
    const sizes: number[] = [];
    const visit = (node: ReactNode): void => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!isValidElement(node)) return;
      const { type, props } = node as {
        type: unknown;
        props: { children?: ReactNode; style?: unknown };
      };
      if (typeof type === "function") return visit((type as (p: unknown) => ReactNode)(props));
      for (const style of [props.style].flat(Infinity) as ({ fontSize?: number } | undefined)[]) {
        if (style?.fontSize !== undefined) sizes.push(style.fontSize);
      }
      visit(props.children);
    };
    visit(await tree(plan({ notes: "Walk daily." }), density));
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(8);
  });
});

describe("renderExportPdf with the compact layout", () => {
  it("fits 20 exercises on the page the full layout needs several for", async () => {
    const src = exercises(20);
    const { doc, t } = await build(src);
    expect(pageCount(await renderExportPdf(doc, t))).toBeGreaterThan(1);
    expect(await compactPages(src)).toBe(1);
  });

  it("gives a one-line exercise one line of height", async () => {
    // Lines set by accident at react-pdf's default 18 pt would only fit about 20.
    expect(await pagesAt("normal", exercises(30))).toBe(1);
    expect(await pagesAt("tight", exercises(42))).toBe(1);
  });

  it("tightens the spacing when that is what it takes to fit one page", async () => {
    const src = exercises(38);
    expect(await pagesAt("normal", src)).toBe(2);
    expect(await compactPages(src)).toBe(1);
  });

  it("uses the room of the QR code when there is none", async () => {
    const src = exercises(34);
    expect(await pagesAt("normal", src)).toBe(2);
    expect(await pagesAt("normal", { ...src, shareUrl: null })).toBe(1);
  });

  it("goes back to the normal spacing when even the tight one needs more pages", async () => {
    const src = exercises(90);
    const normal = await pagesAt("normal", src);
    expect(await pagesAt("tight", src)).toBeLessThan(normal);
    expect(await compactPages(src)).toBe(normal);
  });

  it("breaks long notes across pages without losing any", async () => {
    const lines = (count: number, size: number) =>
      Array.from({ length: count }, (_, i) => `Line ${i + 1}`)
        .join("\n")
        .slice(0, size);
    const src = plan({ notes: lines(250, 2000), days: [{ weekday: 1, notes: lines(80, 500) }] });
    src.planRoutines = src.planRoutines.map((r): SourceRoutine => ({
      ...r,
      notes: lines(250, 2000),
    }));
    expect(await compactPages(src)).toBeGreaterThan(1);
  });
});

describe("the compact layout on paper", () => {
  const LOGO = `data:image/jpeg;base64,${readFileSync(
    join(process.cwd(), "src/server/export/__fixtures__/logo.jpg"),
  ).toString("base64")}`;
  /** A4 less the side margin, with room for the unseen space that ends a wrapped line. */
  const RIGHT_EDGE = 595.28 - 32 + 3;

  async function place(src: ExportSource, logo: string | null = null) {
    registerFonts();
    const { doc, t } = await build(src);
    return placedTexts(ExportPdfCompact({ doc, t, logo, density: "normal" }));
  }
  /** Fails on text printed over other text (the footer included) or past the right margin. */
  function expectClean(texts: PlacedText[]) {
    const printed = texts.filter(({ text }) => text !== "");
    expect(printed.filter(({ right }) => right > RIGHT_EDGE)).toEqual([]);
    const over = printed.flatMap((a, index) =>
      printed
        .slice(index + 1)
        .filter(
          (b) =>
            a.page === b.page &&
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
        )
        .map((b) => [a.text, b.text]),
    );
    expect(over).toEqual([]);
  }

  // As long as a name may be (80), with everything that can stand beside it.
  const longName =
    "Rehabilitación de rodilla después de cirugía de ligamento cruzado anterior (LCA)";
  const phase = { label: "Fase 2", startsOn: "2026-09-01", endsOn: "2026-10-31" };

  it("wraps a long title beside its dates and frequency", async () => {
    expectClean(
      await place(
        source({
          locale: "es",
          title: longName,
          routines: [routine("R", singles(2), { name: longName, phase })],
        }),
      ),
    );
  });

  it("wraps a long plan or routine name below the title", async () => {
    const src = plan({ name: longName, phase });
    src.planRoutines = src.planRoutines.map((r) => ({ ...r, name: longName, phase }));
    expectClean(await place(src));
  });

  it.each([
    ["with a logo", LOGO],
    ["without a logo", null],
  ])("wraps a long clinic line beside the customer's name (%s)", async (_, logo) => {
    expectClean(
      await place(
        source({
          locale: "es",
          customer: { id: "c", firstName: "María de los Ángeles", locale: "es" },
          branding: {
            clinicName: "Centro de Kinesiología y Fisiatría del Sur",
            logoUrl: null,
            accentColor: null,
            contact: {
              email: "turnos@centrokinesiologiadelsur.com.ar",
              phone: "+54 9 11 2233 4455",
              whatsappUrl: null,
              website: "https://centrokinesiologiadelsur.com.ar/",
            },
          },
          routines: [routine("R", singles(2))],
        }),
        logo,
      ),
    );
  });

  it("wraps a long exercise name beside a long dose", async () => {
    const sets = [12, 10, 8, 6].map((reps) => ({
      reps,
      repsMax: null,
      durationSeconds: null,
      load: `${reps} kg en cada mano`,
      distanceMeters: null,
      intensity: "RPE 7",
    }));
    expectClean(await place(exercises(2, { name: longName, sets })));
  });

  /** The second routine starts at every height near the bottom of the first page. */
  const counts = [25, 26, 27, 28, 29, 30, 31, 32];
  const after = (count: number, second: SourceRoutine) =>
    source({
      kind: "customer",
      title: null,
      branding: noLogo,
      routines: [routine("R", singles(count), { name: "First" }), second],
    });
  /** Whether `heading` is followed, on its page, by the exercise `next`. */
  const leads = (texts: PlacedText[], heading: string, next: string) => {
    const at = texts.find(({ text }) => text === heading)!;
    return texts.some((t) => t.text === next && t.page === at.page && t.top > at.top);
  };
  const next = item(200, { name: "Next exercise", notes: "Go slowly and breathe. ".repeat(10) });

  it("never leaves a routine's title or notes alone at the bottom of a page", async () => {
    for (const count of counts) {
      const second = routine("S", [{ kind: "single", item: next }, ...singles(3)], {
        name: "Second",
        notes: "Warm up first.",
      });
      const texts = await place(after(count, second));
      expect([count, leads(texts, "Second", "Next exercise")]).toEqual([count, true]);
      expect([count, leads(texts, "Warm up first.", "Next exercise")]).toEqual([count, true]);
    }
  });

  it("never leaves a section heading alone at the bottom of a page", async () => {
    for (const count of counts) {
      const second: SourceRoutine = {
        ...routine("S", [], { name: "Second" }),
        sections: [
          { key: "a", name: "Warm-up", blocks: singles(1) },
          {
            key: "b",
            name: "Main",
            blocks: [{ kind: "group", key: "g", restSeconds: 60, items: [next, item(201)] }],
          },
        ],
      };
      const texts = await place(after(count, second));
      expect([count, leads(texts, "Main", "Next exercise")]).toEqual([count, true]);
    }
  });

  it("prints every line of an exercise note longer than a page", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => `L${i + 1}`);
    const src = source({
      branding: noLogo,
      routines: [
        routine("R", [
          ...singles(3),
          { kind: "single", item: item(50, { notes: lines.join("\n") }) },
          ...singles(2),
        ]),
      ],
    });
    const texts = await place(src);
    const printed = texts.flatMap(({ text }) => text.split(/\s+/));
    expect(printed.filter((word) => /^L\d+$/.test(word))).toEqual(lines);
    expectClean(texts);
    expect(await compactPages(src)).toBeGreaterThan(1);
  });
});
