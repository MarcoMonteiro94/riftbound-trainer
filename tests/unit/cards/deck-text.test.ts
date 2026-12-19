import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  deckCounts,
  deckListSchema,
  formatDeckText,
  formatPiltoverArchiveText,
  getCardCatalog,
  parseDeckText,
  previewDeckImport,
  STARTER_DECKS,
  validateDeck,
  type CatalogCard,
  type DeckList,
} from "@/lib/sim/cards";
import { forbidNetwork } from "./no-network";

forbidNetwork();
const catalog = getCardCatalog();
const byName = new Map(catalog.map((card) => [card.name, card]));
const fixture = (path: string) =>
  readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8");

const annie: DeckList = STARTER_DECKS[0]!;
const garen: DeckList = STARTER_DECKS[1]!;
const viktor = deckListSchema.parse(JSON.parse(fixture("viktor-deck.json")));
const DECKS = { annie, garen, viktor };

const lists = (list: DeckList): DeckList => ({
  legend: list.legend,
  champion: list.champion,
  mainDeck: list.mainDeck,
  runes: list.runes,
  battlefields: list.battlefields,
});

/** O código `OGN-202-298` (riftbound_id) de uma carta, em maiúsculas. */
const codeOf = (name: string) =>
  byName
    .get(name)!
    .prints.find((print) => /^[a-z]+-\d+-\d+$/.test(print.riftbound_id))!
    .riftbound_id.toUpperCase();

type Row = { name: string; count: number };
const rows = (list: DeckList): { section: string; row: Row }[] => [
  { section: "Legend", row: { name: list.legend, count: 1 } },
  { section: "Champion", row: { name: list.champion, count: 1 } },
  ...list.mainDeck.map((row) => ({ section: "Main Deck", row })),
  ...list.runes.map((row) => ({ section: "Runes", row })),
  ...list.battlefields.map((name) => ({ section: "Battlefields", row: { name, count: 1 } })),
];

/** Quatro maneiras de escrever a mesma lista. */
const STYLES: Record<string, (list: DeckList) => string> = {
  "with sections": formatDeckText,
  "without sections": (list) => {
    // O Chosen Champion é uma cópia a mais na linha da carta, como nos exports sem seção.
    const merged = list.mainDeck.some((entry) => entry.name === list.champion)
      ? list.mainDeck.map((entry) =>
          entry.name === list.champion ? { ...entry, count: entry.count + 1 } : entry,
        )
      : [{ name: list.champion, count: 1 }, ...list.mainDeck];
    return rows({ ...list, mainDeck: merged })
      .filter(({ section }) => section !== "Champion")
      .map(({ row }) => `${row.count} ${row.name}`)
      .join("\n");
  },
  "3x and name x3": (list) => {
    let flip = false;
    return `Legend:\n${list.legend}\n\nChampion:\n1x ${list.champion}\n\nMain Deck:\n${list.mainDeck
      .map(({ name, count }) => ((flip = !flip) ? `${count}x ${name}` : `${name} x${count}`))
      .join("\n")}\n\nRunes:\n${list.runes
      .map(({ name, count }) => `${count}X ${name}`)
      .join("\n")}\n\nBattlefields:\n${list.battlefields.join("\n")}\n`;
  },
  codes: (list) => {
    const block = (title: string, items: { name: string; count: number }[]) =>
      `${title}:\n${items.map(({ name, count }) => `${count}x ${codeOf(name)}`).join("\n")}`;
    return [
      block("Legend", [{ name: list.legend, count: 1 }]),
      block("Champion", [{ name: list.champion, count: 1 }]),
      block("Main Deck", [...list.mainDeck]),
      block("Runes", [...list.runes]),
      block(
        "Battlefields",
        list.battlefields.map((name) => ({ name, count: 1 })),
      ),
    ].join("\n\n");
  },
};

describe("formatDeckText", () => {
  it("writes the five sections with `3 Name` lines", () => {
    const text = formatDeckText(annie);
    expect(text.split("\n\n").map((block) => block.split("\n")[0])).toEqual([
      "Legend:",
      "Champion:",
      "Main Deck:",
      "Runes:",
      "Battlefields:",
    ]);
    expect(text).toContain("Legend:\n1 Annie - Dark Child\n");
    expect(text).toContain("\n3 Incinerate\n");
    expect(text).toContain("Battlefields:\n1 Void Gate\n1 Windswept Hillock\n");
  });

  it("writes the sideboard only when it has cards", () => {
    expect(formatDeckText(annie)).not.toContain("Sideboard");
    const withSide = { ...annie, sideboard: [{ name: "Incinerate", count: 2 }] };
    expect(formatDeckText(withSide)).toContain("Sideboard:\n2 Incinerate\n");
  });
});

describe("round trip", () => {
  for (const [id, list] of Object.entries(DECKS)) {
    it(`parseDeckText(formatDeckText(list)) gives the same list: ${id}`, () => {
      const { list: parsed, warnings } = parseDeckText(formatDeckText(list), catalog);
      expect(parsed).toEqual(lists(list));
      expect(warnings).toEqual([]);
    });
  }

  it("keeps the sideboard", () => {
    const list = { ...lists(annie), sideboard: [{ name: "Gust", count: 2 }] };
    expect(parseDeckText(formatDeckText(list), catalog).list).toEqual(list);
  });

  it("keeps duplicate battlefields for validateDeck to report", () => {
    const list = { ...annie, battlefields: ["Void Gate", "Void Gate", "Void Gate"] };
    expect(parseDeckText(formatDeckText(list), catalog).list.battlefields).toEqual(
      list.battlefields,
    );
  });

  it("round-trips an empty list without throwing", () => {
    const empty: DeckList = { legend: "", champion: "", mainDeck: [], runes: [], battlefields: [] };
    const { list, warnings } = parseDeckText(formatDeckText(empty), catalog);
    expect(list).toEqual(empty);
    expect(warnings.map(({ message }) => message)).toEqual([
      "No Legend found: the list needs a Legend.",
      "No Chosen Champion found: the list needs a champion unit of the Legend.",
    ]);
  });

  it("the Viktor fixture is a legal deck", () => {
    expect(validateDeck(viktor, catalog)).toEqual([]);
  });
});

describe("the same list in four styles", () => {
  // Garen lists "Garen - Rugged" first, so a list without sections is ambiguous (below).
  for (const [id, list] of Object.entries({ annie, viktor })) {
    const results = Object.entries(STYLES).map(([style, write]) => ({
      style,
      parsed: parseDeckText(write(list), catalog),
    }));
    for (const { style, parsed } of results) {
      it(`${id}, ${style}: gives the DeckList`, () => {
        expect(parsed.list).toEqual(lists(list));
        expect(parsed.warnings.filter(({ line }) => line !== null)).toEqual([]);
      });
    }
  }

  it("a list with Champion: and Main Deck: sections reads Garen exactly", () => {
    for (const style of ["with sections", "3x and name x3", "codes"]) {
      expect(parseDeckText(STYLES[style]!(garen), catalog).list).toEqual(lists(garen));
    }
  });

  it("without sections it takes the first champion of the Legend and says so", () => {
    const { list, warnings } = parseDeckText(STYLES["without sections"]!(garen), catalog);
    expect(list.champion).toBe("Garen - Rugged");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ line: null });
    expect(warnings[0]!.message).toContain("Garen - Rugged");
  });
});

describe("tolerant input", () => {
  const parse = (text: string) => parseDeckText(text, catalog);

  it("reads the Piltover Archive style fixture (no sections, counts first)", () => {
    const { list, warnings } = parse(fixture("deck-text/piltover-archive-annie.txt"));
    expect(list).toEqual(lists(annie));
    // Annie has two champion units in the list: the inference says which one it took.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toContain("Annie - Fiery");
  });

  it("ignores case, extra spaces, tabs, CRLF, blank lines and # comments", () => {
    const text =
      "# my deck\r\n\r\n  LEGEND:  \r\n  1   annie - dark child  # the legend\r\n\r\nchampion:\r\n1\tANNIE - FIERY\r\n" +
      "main deck:\r\n  3x   incinerate\r\n   gust X2\r\n";
    const { list, warnings } = parse(text);
    expect(list).toMatchObject({
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      mainDeck: [
        { name: "Incinerate", count: 3 },
        { name: "Gust", count: 2 },
      ],
    });
    expect(warnings).toEqual([]);
  });

  it("reads set codes, with or without the printing number, alone or beside a name", () => {
    const incinerate = codeOf("Incinerate");
    const short = incinerate.split("-").slice(0, 2).join("-");
    for (const line of [
      `3 ${incinerate}`,
      `3x ${short}`,
      `${short.toLowerCase()} x3`,
      `3 Incinerate (${short})`,
      `3 ${short} Incinerate`,
      `3 Incinerate [${incinerate}]`,
    ]) {
      const { list, warnings } = parse(`Main Deck:\n${line}`);
      expect(list.mainDeck, line).toEqual([{ name: "Incinerate", count: 3 }]);
      expect(
        warnings.filter(({ line: at }) => at !== null),
        line,
      ).toEqual([]);
    }
  });

  it("reads rune and token codes whose number has a letter prefix (#886)", () => {
    const runes = parse("Runes:\n6 rad-r01\n6 sfd-r05").list.runes;
    expect(runes).toEqual([
      { name: "Fury Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ]);
    const cases: [string, string][] = [
      ["rad-r01", "Fury Rune"],
      ["rad-r01a", "Fury Rune"],
      ["sfd-r05", "Chaos Rune"],
      ["sfd-r04b", "Body Rune"],
      ["unl-r05c", "Chaos Rune"],
      ["grft-r04c", "Body Rune"],
      ["rad-t01", "Bird // Bomb"],
    ];
    for (const [code, name] of cases) {
      const { list, warnings } = parse(`Runes:\n1 ${code}`);
      expect(list.runes, code).toEqual([{ name, count: 1 }]);
      expect(
        warnings.filter(({ line }) => line !== null),
        code,
      ).toEqual([]);
    }
    // Full codes and unambiguous prefixes still resolve.
    expect(parse("Runes:\n1 rad-r01b").list.runes).toEqual([{ name: "Fury Rune", count: 1 }]);
  });

  it("drops printing suffixes", () => {
    const { list, warnings } = parse(
      "Main Deck:\n3 Incinerate (Alternate Art)\n2 Gust (Overnumbered) (Signature)\n1x Flash [Foil]",
    );
    expect(list.mainDeck).toEqual([
      { name: "Incinerate", count: 3 },
      { name: "Gust", count: 2 },
      { name: "Flash", count: 1 },
    ]);
    expect(warnings.filter(({ line }) => line !== null)).toEqual([]);
  });

  it("treats a line without a count as one copy and sums repeated lines", () => {
    const { list } = parse("Main Deck:\nIncinerate\n2 Incinerate\nGust");
    expect(list.mainDeck).toEqual([
      { name: "Incinerate", count: 3 },
      { name: "Gust", count: 1 },
    ]);
  });

  it("normalizes dashes and curly apostrophes", () => {
    const { list, warnings } = parse(
      "Legend:\nAnnie – Dark Child\nBattlefields:\nAspirant’s Climb",
    );
    expect(list.legend).toBe("Annie - Dark Child");
    expect(list.battlefields).toEqual(["Aspirant's Climb"]);
    expect(warnings.filter(({ line }) => line !== null)).toEqual([]);
  });

  it("accepts an entry on the header line and counts in the header", () => {
    const { list } = parse("Legend: Annie - Dark Child\nRunes (12):\n6 Fury Rune\n6 Chaos Rune");
    expect(list.legend).toBe("Annie - Dark Child");
    expect(list.runes).toEqual([
      { name: "Fury Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ]);
  });

  it("infers sections from the card type when there are none", () => {
    const { list } = parse(
      "1 Annie - Dark Child\n1 Annie - Fiery\n3 Gust\n6 Fury Rune\n1 Void Gate\n",
    );
    expect(list).toEqual({
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      mainDeck: [{ name: "Gust", count: 3 }],
      runes: [{ name: "Fury Rune", count: 6 }],
      battlefields: ["Void Gate"],
    });
  });

  it("the Chosen Champion of a Champion: section is not taken from the Main Deck", () => {
    const { list } = parse(
      "Legend:\nAnnie - Dark Child\nChampion:\nAnnie - Fiery\nMain Deck:\n3 Gust",
    );
    expect(list.champion).toBe("Annie - Fiery");
    expect(list.mainDeck).toEqual([{ name: "Gust", count: 3 }]);
  });

  it("sends the extra copies of a Champion: line to the Main Deck, with a warning", () => {
    const { list, warnings } = parse("Legend:\nAnnie - Dark Child\nChampion:\n3 Annie - Fiery");
    expect(list.champion).toBe("Annie - Fiery");
    expect(list.mainDeck).toEqual([{ name: "Annie - Fiery", count: 2 }]);
    expect(warnings[0]).toMatchObject({ line: 4 });
  });

  it("keeps the first Legend and Chosen Champion and warns about the second", () => {
    const { list, warnings } = parse(
      "Legend:\nAnnie - Dark Child\nGaren - Might of Demacia\nChampion:\nAnnie - Fiery\nAnnie - Stubborn",
    );
    expect(list.legend).toBe("Annie - Dark Child");
    expect(list.champion).toBe("Annie - Fiery");
    expect(warnings.map(({ line }) => line)).toEqual([3, 6]);
  });

  it("does not repeat the section it is in for a card of another type", () => {
    // A rune under "Main Deck:" stays there: the legality is validateDeck's (#135).
    const { list } = parse("Main Deck:\n2 Fury Rune");
    expect(list.mainDeck).toEqual([{ name: "Fury Rune", count: 2 }]);
  });
});

describe("lines that are not recognized", () => {
  it("warns with the line number for an unknown name and reads the rest", () => {
    const text = [
      "Legend:",
      "1 Annie - Dark Child",
      "Champion:",
      "1 Annie - Fiery",
      "Main Deck:",
      "3 Incinerate",
      "2 Not A Real Card",
      "3 Gust",
      "Runes:",
      "6 Fury Rune",
    ].join("\n");
    const { list, warnings } = parseDeckText(text, catalog);
    expect(warnings).toEqual([
      {
        line: 7,
        text: "2 Not A Real Card",
        reason: "unknown",
        message: 'Line 7: "2 Not A Real Card" is not a card in the catalog.',
      },
    ]);
    expect(list.mainDeck).toEqual([
      { name: "Incinerate", count: 3 },
      { name: "Gust", count: 3 },
    ]);
    expect(list.runes).toEqual([{ name: "Fury Rune", count: 6 }]);
  });

  it("numbers lines counting blank lines and comments", () => {
    const { warnings } = parseDeckText("# a\n\n\nNope\n", catalog);
    expect(warnings[0]).toMatchObject({ line: 4, text: "Nope" });
  });

  it("warns about a zero count and an ambiguous code instead of guessing", () => {
    const ambiguous = [...catalog.flatMap((card) => card.prints)]
      .map(({ riftbound_id: id }) => id.split("-").slice(0, 2).join("-"))
      .find(
        (code, at, all) =>
          all.indexOf(code) !== at &&
          new Set(
            catalog.filter((c) => c.prints.some((p) => p.riftbound_id.startsWith(`${code}-`))),
          ).size > 1,
      );
    expect(ambiguous).toBeDefined();
    const { warnings } = parseDeckText(`Main Deck:\n0 Incinerate\n2 ${ambiguous!}`, catalog);
    expect(warnings.map(({ line }) => line).filter((line) => line !== null)).toEqual([2, 3]);
    expect(warnings[1]!.message).toContain("more than one card");
  });

  it("skips absurd counts instead of expanding them", () => {
    const { list, warnings } = parseDeckText(
      "Battlefields:\n999999999999 Void Gate\nRunes:\n100 Fury Rune",
      catalog,
    );
    expect(list.battlefields).toEqual([]);
    expect(list.runes).toEqual([]);
    expect(warnings.filter(({ line }) => line !== null).map(({ line }) => line)).toEqual([2, 4]);
  });

  it("never throws, whatever the text", () => {
    const junk = [
      "",
      "   \n\t\n",
      ":::",
      "Main Deck:",
      "Main Deck:\n:\n(((",
      "999999999999999999999 Gust",
      "-3 Gust",
      "\u0000\uFEFF\u202e",
      "x3",
      "3x",
      "# only a comment",
    ];
    for (const text of junk) expect(() => parseDeckText(text, catalog), text).not.toThrow();
  });

  it("an empty text gives an empty list with the missing-Legend warnings", () => {
    const { list, warnings } = parseDeckText("", catalog);
    expect(list).toEqual({ legend: "", champion: "", mainDeck: [], runes: [], battlefields: [] });
    expect(warnings).toHaveLength(2);
  });
});

describe("Piltover Archive format (#371)", () => {
  const parse = (text: string) => parseDeckText(text, catalog);

  it("reads the sections and lines of a Piltover Archive export", () => {
    const text = [
      "Legend:",
      "1 Annie, Dark Child",
      "",
      "Champion:",
      "1 Annie, Fiery",
      "",
      "MainDeck:",
      "3 Incinerate",
      "3 Gust",
      "",
      "Battlefields:",
      "1 Void Gate",
      "",
      "Runes:",
      "6 Fury Rune",
      "6 Chaos Rune",
    ].join("\n");
    const { list, warnings } = parse(text);
    expect(warnings).toEqual([]);
    expect(list).toEqual({
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      mainDeck: [
        { name: "Incinerate", count: 3 },
        { name: "Gust", count: 3 },
      ],
      battlefields: ["Void Gate"],
      runes: [
        { name: "Fury Rune", count: 6 },
        { name: "Chaos Rune", count: 6 },
      ],
    });
  });

  it("accepts case, extra spaces, blank lines and Main Deck:/Sideboard: aliases", () => {
    const text =
      "\n  legend :  \n  1  annie, dark child \n\nCHAMPION:\n1\tannie, fiery\n\n" +
      "Main Deck:\n  3   INCINERATE  \n\nSideboard:\n2 Gust\n" +
      "Battlefields:\n1 ASPIRANT’S CLIMB\nRunes:\n6 fury rune\n";
    const { list, warnings } = parse(text);
    expect(list).toMatchObject({
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      mainDeck: [{ name: "Incinerate", count: 3 }],
      sideboard: [{ name: "Gust", count: 2 }],
      battlefields: ["Aspirant's Climb"],
      runes: [{ name: "Fury Rune", count: 6 }],
    });
    expect(warnings).toEqual([]);
  });

  it("matches names with a comma, a dash, curly apostrophes or another case", () => {
    for (const legend of [
      "Annie, Dark Child",
      "annie, dark child",
      "Annie - Dark Child",
      "ANNIE – DARK CHILD",
      "Annie,  Dark Child",
    ]) {
      const { list, warnings } = parse(`Legend:\n1 ${legend}\n`);
      expect(list.legend, legend).toBe("Annie - Dark Child");
      expect(
        warnings.filter(({ line }) => line !== null),
        legend,
      ).toEqual([]);
    }
    const { list } = parse(
      "Legend:\n1 Annie, Dark Child\nChampion:\n1 Annie, Fiery\nBattlefields:\n1 Aspirant’s Climb",
    );
    expect(list.battlefields).toEqual(["Aspirant's Climb"]);
  });

  it("lists an unknown card with a close-name suggestion and keeps the rest", () => {
    const { list, warnings } = parse(
      "Legend:\n1 Annie, Dark Child\nChampion:\n1 Annie, Fiery\nMainDeck:\n3 Incinerat0r\n3 Gust",
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      line: 6,
      message: 'Line 6: "3 Incinerat0r" is not a card in the catalog. Did you mean "Incinerate"?',
    });
    expect(list.mainDeck).toEqual([{ name: "Gust", count: 3 }]);
  });

  it("writes the Piltover Archive sections in its order", () => {
    const text = formatPiltoverArchiveText(annie);
    expect(text.split("\n\n").map((block) => block.split("\n")[0])).toEqual([
      "Legend:",
      "Champion:",
      "MainDeck:",
      "Battlefields:",
      "Runes:",
    ]);
    expect(text).toContain(`Legend:\n1 ${annie.legend}\n`);
    expect(text).toContain(`Champion:\n1 ${annie.champion}\n`);
  });

  for (const [id, list] of Object.entries(DECKS)) {
    it(`parseDeckText(formatPiltoverArchiveText(list)) gives the same list: ${id}`, () => {
      const { list: parsed, warnings } = parseDeckText(formatPiltoverArchiveText(list), catalog);
      expect(parsed).toEqual(lists(list));
      expect(warnings).toEqual([]);
    });
  }

  it("keeps the sideboard on the Piltover round trip", () => {
    const list = { ...lists(annie), sideboard: [{ name: "Gust", count: 2 }] };
    const text = formatPiltoverArchiveText(list);
    expect(text).toContain("Sideboard:\n2 Gust\n");
    expect(parseDeckText(text, catalog).list).toEqual(list);
  });
});

describe("the parser output", () => {
  it("is a DeckList the schema accepts and the catalog knows", () => {
    for (const style of Object.values(STYLES)) {
      const { list } = parseDeckText(style(annie), catalog);
      expect(deckListSchema.safeParse(list).success).toBe(true);
      expect(validateDeck(list, catalog).map(({ code }) => code)).toEqual(
        validateDeck(annie, catalog).map(({ code }) => code),
      );
    }
  });

  it("reads the default catalog when none is passed, and a custom one when given", () => {
    expect(parseDeckText("Legend:\nAnnie - Dark Child").list.legend).toBe("Annie - Dark Child");
    const tiny: CatalogCard[] = catalog.filter((card) => card.name === "Gust");
    const { list, warnings } = parseDeckText("Main Deck:\n3 Gust\n3 Incinerate", tiny);
    expect(list.mainDeck).toEqual([{ name: "Gust", count: 3 }]);
    expect(warnings.some(({ line }) => line === 3)).toBe(true);
  });
});

describe("Rune Pool and other site headers (#716)", () => {
  const vex = parseDeckText(fixture("deck-text/vex-gloomist-rune-pool.txt"), catalog);

  it("reads a real Vex list with Rune Pool and Sideboard without warnings", () => {
    expect(vex.warnings).toEqual([]);
    expect(vex.list.legend).toBe("Vex - Gloomist");
    expect(vex.list.champion).toBe("Vex - Apathetic");
    expect(vex.list.runes).toEqual([
      { name: "Chaos Rune", count: 7 },
      { name: "Calm Rune", count: 5 },
    ]);
    expect(vex.list.battlefields).toHaveLength(3);
    expect(vex.list.sideboard?.reduce((n, e) => n + e.count, 0)).toBe(10);
  });

  it("counts the Chosen Champion once, with its extra copy in the Main Deck", () => {
    expect(vex.list.mainDeck.find((e) => e.name === "Vex - Apathetic")?.count).toBe(1);
    expect(deckCounts(vex.list).main).toBe(40);
    expect(
      previewDeckImport(fixture("deck-text/vex-gloomist-rune-pool.txt"), catalog).issues,
    ).toEqual([]);
  });

  it.each([
    ["Rune Pool:", "Rune Pool"],
    ["RUNE POOL:", "RUNE POOL"],
    ["RunePool:", "RunePool"],
    ["Rune_Pool:", "Rune_Pool"],
    ["Rune Pool (12):", "Rune Pool (12)"],
    ["Rune Pool", "Rune Pool"],
    ["Runes", "Runes"],
    ["Rune Deck:", "Rune Deck"],
  ])("accepts the header %s", (header) => {
    const { list, warnings } = parseDeckText(`${header}\n7 Chaos Rune\n5 Calm Rune\n`, catalog);
    expect(warnings.filter((w) => w.line !== null)).toEqual([]);
    expect(list.runes).toEqual([
      { name: "Chaos Rune", count: 7 },
      { name: "Calm Rune", count: 5 },
    ]);
  });

  it("accepts Side Board as the sideboard", () => {
    const { list, warnings } = parseDeckText("Side Board:\n2 Gust\n", catalog);
    expect(warnings.filter((w) => w.line !== null)).toEqual([]);
    expect(list.sideboard).toEqual([{ name: "Gust", count: 2 }]);
  });
});
