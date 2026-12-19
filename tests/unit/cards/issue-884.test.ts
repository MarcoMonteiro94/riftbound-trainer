/**
 * #884: a impressão principal escolhe a arte/fatos base, não promo/showcase;
 * cartas com OPP + OGS (Starter) mantêm o OGS e a ordem de `prints` põe a base primeiro.
 */
import { describe, expect, it } from "vitest";
import {
  buildRiftHuntCatalog,
  type RiftHuntBulkCard,
  type RiftHuntCard,
} from "../../../tools/rifthunt";

type BulkSeed = Partial<RiftHuntBulkCard> & {
  readonly printing_id: string;
  readonly oracle_id: string;
  readonly riftboundId: string;
  readonly name: string;
  readonly set: string;
};

function bulkCard(seed: BulkSeed): RiftHuntBulkCard {
  return {
    cleanName: seed.name,
    type: "Unit",
    supertype: "Champion",
    domains: ["Fury"],
    energy: 4,
    might: 5,
    power: 0,
    text: "Text.",
    tags: [],
    variant: null,
    alt: false,
    sig: false,
    over: false,
    rarity: "Rare",
    artist: "Artist",
    ...seed,
  };
}

function searchCard(seed: {
  readonly printing_id: string;
  readonly oracle_id: string;
  readonly name: string;
  readonly set: string;
  readonly riftbound_id: string;
  readonly image: string;
}): RiftHuntCard {
  return {
    printing_id: seed.printing_id,
    oracle_id: seed.oracle_id,
    name: seed.name,
    oracle_name: seed.name.replace(/\s*\([^)]*\)$/, ""),
    type: "Unit",
    domains: ["Fury"],
    energy: 4,
    power: 0,
    might: 5,
    rules_text: "Text.",
    set: seed.set,
    variant: null,
    riftbound_id: seed.riftbound_id,
    images: { large: `https://images.rifthunt.com/cards/large/front/${seed.image}` },
  };
}

function cardOf(cards: ReturnType<typeof buildRiftHuntCatalog>["cards"], name: string) {
  const found = cards.find((card) => card.name === name);
  if (found === undefined) throw new Error(`${name} not built`);
  return found;
}

describe("#884 main print selection", () => {
  const bulk = [
    // Annie: OGS (Starter) é a base; OPP é promo.
    bulkCard({
      printing_id: "ogs-017",
      oracle_id: "annie",
      riftboundId: "ogs-017-024",
      name: "Annie, Dark Child (Starter)",
      set: "OGS",
    }),
    bulkCard({
      printing_id: "opp-017",
      oracle_id: "annie",
      riftboundId: "opp-017-024",
      name: "Annie, Dark Child",
      set: "OPP",
      rarity: "Promo",
    }),
    // Edge of Night: OPP promo + SFD base.
    bulkCard({
      printing_id: "opp-139",
      oracle_id: "edge",
      riftboundId: "opp-139-221",
      name: "Edge of Night (Champion)",
      set: "OPP",
      supertype: null,
      type: "Gear",
      rarity: "Promo",
    }),
    bulkCard({
      printing_id: "sfd-139",
      oracle_id: "edge",
      riftboundId: "sfd-139-221",
      name: "Edge of Night",
      set: "SFD",
      supertype: null,
      type: "Gear",
    }),
    // Aphelios: RAD overnumbered/signature + SFD base.
    bulkCard({
      printing_id: "rad-179",
      oracle_id: "aphelios",
      riftboundId: "rad-179-167",
      name: "Aphelios, Exalted (Heartsteel Overnumbered)",
      set: "RAD",
      rarity: "Showcase",
      over: true,
    }),
    bulkCard({
      printing_id: "rad-179-sig",
      oracle_id: "aphelios",
      riftboundId: "rad-179*-167",
      name: "Aphelios, Exalted (Heartsteel Signature)",
      set: "RAD",
      rarity: "Showcase",
      sig: true,
    }),
    bulkCard({
      printing_id: "sfd-049",
      oracle_id: "aphelios",
      riftboundId: "sfd-049-221",
      name: "Aphelios, Exalted",
      set: "SFD",
    }),
    // Ahri: KDA showcase (flags falsas no source) + OGN base.
    bulkCard({
      printing_id: "kda-001",
      oracle_id: "ahri",
      riftboundId: "kda-001*-005",
      name: "Ahri, Nine-Tailed Fox",
      set: "KDA",
      supertype: null,
      type: "Legend",
      rarity: "Showcase",
    }),
    bulkCard({
      printing_id: "ogn-255",
      oracle_id: "ahri",
      riftboundId: "ogn-255-298",
      name: "Ahri, Nine-Tailed Fox",
      set: "OGN",
      supertype: null,
      type: "Legend",
    }),
  ];

  const search = [
    searchCard({
      printing_id: "ogs-017",
      oracle_id: "annie",
      name: "Annie, Dark Child (Starter)",
      set: "OGS",
      riftbound_id: "ogs-017-024",
      image: "ogs/017/annie-dark-child-starter.webp",
    }),
    searchCard({
      printing_id: "opp-017",
      oracle_id: "annie",
      name: "Annie, Dark Child",
      set: "OPP",
      riftbound_id: "opp-017-024",
      image: "opp/017/annie-dark-child.webp",
    }),
    searchCard({
      printing_id: "opp-139",
      oracle_id: "edge",
      name: "Edge of Night (Champion)",
      set: "OPP",
      riftbound_id: "opp-139-221",
      image: "opp/139/edge-of-night-champion.webp",
    }),
    searchCard({
      printing_id: "sfd-139",
      oracle_id: "edge",
      name: "Edge of Night",
      set: "SFD",
      riftbound_id: "sfd-139-221",
      image: "sfd/139/edge-of-night.webp",
    }),
    searchCard({
      printing_id: "rad-179",
      oracle_id: "aphelios",
      name: "Aphelios, Exalted (Heartsteel Overnumbered)",
      set: "RAD",
      riftbound_id: "rad-179-167",
      image: "rad/179/aphelios-exalted-heartsteel-overnumbered.webp",
    }),
    searchCard({
      printing_id: "rad-179-sig",
      oracle_id: "aphelios",
      name: "Aphelios, Exalted (Heartsteel Signature)",
      set: "RAD",
      riftbound_id: "rad-179*-167",
      image: "rad/179s/aphelios-exalted-heartsteel-signature.webp",
    }),
    searchCard({
      printing_id: "sfd-049",
      oracle_id: "aphelios",
      name: "Aphelios, Exalted",
      set: "SFD",
      riftbound_id: "sfd-049-221",
      image: "sfd/049/aphelios-exalted.webp",
    }),
    searchCard({
      printing_id: "kda-001",
      oracle_id: "ahri",
      name: "Ahri, Nine-Tailed Fox",
      set: "KDA",
      riftbound_id: "kda-001*-005",
      image: "kda/001s/ahri-nine-tailed-fox.webp",
    }),
    searchCard({
      printing_id: "ogn-255",
      oracle_id: "ahri",
      name: "Ahri, Nine-Tailed Fox",
      set: "OGN",
      riftbound_id: "ogn-255-298",
      image: "ogn/255/ahri-nine-tailed-fox.webp",
    }),
  ];

  const built = buildRiftHuntCatalog(bulk, search, {}).cards;

  it("keeps an OGS (Starter) print as the base over an OPP promo", () => {
    const annie = cardOf(built, "Annie - Dark Child");
    expect(annie.prints.map((print) => print.riftbound_id)).toEqual(["ogs-017-024", "opp-017-024"]);
    expect(annie.imageUrl).toContain("/ogs/017/annie-dark-child-starter.webp");
  });

  it("prefers the base set to a promo set for the image and the lead print", () => {
    for (const [name, id, image] of [
      ["Edge of Night", "sfd-139-221", "/sfd/139/edge-of-night.webp"],
      ["Ahri - Nine-Tailed Fox", "ogn-255-298", "/ogn/255/ahri-nine-tailed-fox.webp"],
    ] as const) {
      const card = cardOf(built, name);
      expect(card.prints[0]?.riftbound_id, name).toBe(id);
      expect(card.imageUrl, name).toContain(image);
    }
  });

  it("puts a plain base print before overnumbered/signature prints and keeps them listed", () => {
    const aphelios = cardOf(built, "Aphelios - Exalted");
    expect(aphelios.prints[0]?.riftbound_id).toBe("sfd-049-221");
    expect(aphelios.prints.map((print) => print.riftbound_id)).toHaveLength(3);
    expect(aphelios.prints.map((print) => print.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-179-167", "rad-179*-167"]),
    );
    expect(aphelios.imageUrl).toContain("/sfd/049/aphelios-exalted.webp");
  });
});
