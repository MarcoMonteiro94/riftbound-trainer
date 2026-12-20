#!/usr/bin/env node
// Builds the original "ours" cosmetics asset pack (issue #1015):
// 7 playmats (dark + light variants) and 7 card backs, all geometric SVG.
// Run: node factory/proposals/cosmetics/tools/build-assets.mjs
// Nothing here ships in the app; production copies the chosen set into assets.

import { mkdir, writeFile } from "node:fs/promises";
import { format as prettierFormat } from "prettier";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const proposal = resolve(here, "..");
const assetsDir = join(proposal, "assets");
const playmatsDir = join(assetsDir, "playmats");
const cardbacksDir = join(assetsDir, "cardbacks");

const PLAYMAT_W = 1178;
const PLAYMAT_H = 890;
const BACK_W = 500;
const BACK_H = 700;

const DOMAINS = [
  {
    id: "archive-gold",
    name: "Archive Gold",
    title: "Gold archive lines over a deep petrol field. The default playmat.",
    accentDark: "#d6a446",
    accentLight: "#875a13",
    motif: "archive",
  },
  {
    id: "fury",
    name: "Fury Ember",
    title: "Ember-red chevrons over a deep petrol field.",
    accentDark: "#e05a41",
    accentLight: "#a83826",
    motif: "chevrons",
  },
  {
    id: "calm",
    name: "Calm Tide",
    title: "Teal rings and slow arcs over a deep petrol field.",
    accentDark: "#45bfae",
    accentLight: "#1f7f72",
    motif: "tide",
  },
  {
    id: "mind",
    name: "Mind Lattice",
    title: "Blue hex nodes and fine grid lines over a deep petrol field.",
    accentDark: "#58a6e0",
    accentLight: "#2c6d9e",
    motif: "lattice",
  },
  {
    id: "body",
    name: "Body Grove",
    title: "Green branching veins over a deep petrol field.",
    accentDark: "#72b25c",
    accentLight: "#3f7530",
    motif: "grove",
  },
  {
    id: "chaos",
    name: "Chaos Prism",
    title: "Violet facets and offset shards over a deep petrol field.",
    accentDark: "#a970d8",
    accentLight: "#6c3f96",
    motif: "prism",
  },
  {
    id: "order",
    name: "Order Ledger",
    title: "Gold ruling, compass arcs and ledger marks over a deep petrol field.",
    accentDark: "#e3c25a",
    accentLight: "#8a6a12",
    motif: "ledger",
  },
];

const BACK_PALETTES = {
  "archive-gold": { bg: "#0f171c", deep: "#0b1216", accent: "#d6a446", accent2: "#8f6d2d" },
  fury: { bg: "#1a1413", deep: "#0f0b0a", accent: "#e05a41", accent2: "#8a3226" },
  calm: { bg: "#0e1a1b", deep: "#081012", accent: "#45bfae", accent2: "#256f68" },
  mind: { bg: "#101823", deep: "#090e16", accent: "#58a6e0", accent2: "#2c5f85" },
  body: { bg: "#121b12", deep: "#0a100a", accent: "#72b25c", accent2: "#3f6b33" },
  chaos: { bg: "#17121f", deep: "#0d0a14", accent: "#a970d8", accent2: "#5f3a82" },
  order: { bg: "#1a1710", deep: "#100e09", accent: "#e3c25a", accent2: "#8a6a12" },
};

const round = (value) => Math.round(value * 10) / 10;

function playmatFrame(theme, accent) {
  const dark = theme === "dark";
  const bg = dark ? "#0f171c" : "#f5f1e8";
  const bg2 = dark ? "#0b1216" : "#ece6d8";
  const line = dark ? "#ffffff" : "#1d272c";
  const lineOpacity = dark ? 0.05 : 0.06;
  return `
  <defs>
    <linearGradient id="field" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg}"/>
      <stop offset="1" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.72">
      <stop offset="0" stop-color="${accent}" stop-opacity="${dark ? 0.16 : 0.1}"/>
      <stop offset="0.62" stop-color="${accent}" stop-opacity="${dark ? 0.05 : 0.03}"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="59" height="59" patternUnits="userSpaceOnUse">
      <path d="M59 0H0V59" fill="none" stroke="${line}" stroke-opacity="${lineOpacity}" stroke-width="1"/>
      <circle cx="0" cy="0" r="1.4" fill="${accent}" fill-opacity="${dark ? 0.18 : 0.2}"/>
    </pattern>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="1.1"/>
    </filter>
  </defs>
  <rect width="${PLAYMAT_W}" height="${PLAYMAT_H}" fill="url(#field)"/>
  <rect width="${PLAYMAT_W}" height="${PLAYMAT_H}" fill="url(#glow)"/>
  <rect width="${PLAYMAT_W}" height="${PLAYMAT_H}" fill="url(#grid)"/>
  <rect x="18" y="18" width="${PLAYMAT_W - 36}" height="${PLAYMAT_H - 36}" rx="26" fill="none" stroke="${accent}" stroke-opacity="${dark ? 0.34 : 0.42}" stroke-width="2"/>
  <rect x="30" y="30" width="${PLAYMAT_W - 60}" height="${PLAYMAT_H - 60}" rx="20" fill="none" stroke="${accent}" stroke-opacity="${dark ? 0.16 : 0.2}" stroke-width="1"/>
  <path d="M18 118V50a32 32 0 0 1 32-32h68M${PLAYMAT_W - 118} 18h68a32 32 0 0 1 32 32v68M${PLAYMAT_W} ${PLAYMAT_H - 118}v68a32 32 0 0 1-32 32h-68M118 ${PLAYMAT_H}H50a32 32 0 0 1-32-32v-68" fill="none" stroke="${accent}" stroke-opacity="${dark ? 0.62 : 0.72}" stroke-width="3" stroke-linecap="round"/>`;
}

function playmatMotif(motif, theme, accent) {
  const dark = theme === "dark";
  const a = dark ? 0.5 : 0.44;
  const b = dark ? 0.22 : 0.2;
  const parts = [];
  const cx = PLAYMAT_W / 2;
  const cy = PLAYMAT_H / 2;
  if (motif === "archive") {
    for (let i = 0; i < 4; i += 1) {
      const r = 128 + i * 84;
      parts.push(
        `<rect x="${cx - r}" y="${cy - r * 0.62}" width="${r * 2}" height="${r * 1.24}" rx="${r * 0.12}" fill="none" stroke="${accent}" stroke-opacity="${round(a - i * 0.08)}" stroke-width="${i === 0 ? 3 : 1.4}" transform="rotate(45 ${cx} ${cy})"/>`,
      );
    }
    parts.push(
      `<path d="M${cx} 92 1086 ${cy} ${cx} ${PLAYMAT_H - 92} 92 ${cy}Z" fill="none" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="2"/>`,
      `<circle cx="${cx}" cy="${cy}" r="38" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2"/>`,
      `<circle cx="${cx}" cy="${cy}" r="9" fill="${accent}" fill-opacity="${round(a)}"/>`,
    );
  } else if (motif === "chevrons") {
    for (let i = 0; i < 6; i += 1) {
      const y = 150 + i * 118;
      const x = 156;
      parts.push(
        `<path d="M${x} ${y}l${PLAYMAT_W - 312} 0" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="1.5"/>`,
        `<path d="M${x} ${y + 34} 430 ${y + 34} 520 ${y + 82} 610 ${y + 34} ${PLAYMAT_W - x} ${y + 34}" fill="none" stroke="${accent}" stroke-opacity="${round(a - i * 0.04)}" stroke-width="${i % 2 === 0 ? 3 : 2}" stroke-linejoin="round"/>`,
      );
    }
    parts.push(
      `<path d="M110 96 286 190 110 284M${PLAYMAT_W - 110} 96 ${PLAYMAT_W - 286} 190 ${PLAYMAT_W - 110} 284" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="3" stroke-linejoin="round"/>`,
    );
  } else if (motif === "tide") {
    for (let i = 0; i < 5; i += 1) {
      const r = 140 + i * 96;
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-opacity="${round(a - i * 0.07)}" stroke-width="${i === 0 ? 3 : 1.6}" stroke-dasharray="${i % 2 === 0 ? "0" : "18 14"}"/>`,
      );
    }
    for (let i = 0; i < 4; i += 1) {
      const y = 168 + i * 176;
      parts.push(
        `<path d="M84 ${y}c110 -46 210 -46 320 0s210 46 320 0 210 -46 302 0" fill="none" stroke="${accent}" stroke-opacity="${round(b + 0.04)}" stroke-width="2"/>`,
      );
    }
    parts.push(
      `<path d="M${cx - 190} ${cy}q190 -96 380 0M${cx - 190} ${cy}q190 96 380 0" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2.4"/>`,
    );
  } else if (motif === "lattice") {
    const size = 74;
    const h = round(size * Math.sqrt(3));
    for (let row = 0; row < 9; row += 1) {
      for (let col = 0; col < 15; col += 1) {
        const x = 80 + col * size * 1.5;
        const y = 140 + row * h + (col % 2 === 0 ? 0 : h / 2);
        if (y > PLAYMAT_H - 110) continue;
        const r = 9;
        const pts = Array.from({ length: 6 }, (_, k) => {
          const angle = (Math.PI / 3) * k;
          return `${round(x + r * Math.cos(angle))},${round(y + r * Math.sin(angle))}`;
        }).join(" ");
        parts.push(
          `<polygon points="${pts}" fill="none" stroke="${accent}" stroke-opacity="${round(row % 3 === 0 ? a * 0.55 : b)}" stroke-width="1.2"/>`,
        );
      }
    }
    parts.push(
      `<path d="M${cx - 250} ${cy}h500M${cx} ${cy - 190}v380" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="1.4"/>`,
      `<circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2.5"/>`,
    );
  } else if (motif === "grove") {
    for (let side = 0; side < 2; side += 1) {
      const dir = side === 0 ? 1 : -1;
      const baseX = side === 0 ? 0 : PLAYMAT_W;
      for (let i = 0; i < 5; i += 1) {
        const y0 = 190 + i * 128;
        const len = 260 + (i % 3) * 70;
        const rise = 48 + (i % 2) * 36;
        parts.push(
          `<path d="M${baseX} ${y0} C${baseX + dir * len * 0.4} ${y0 - rise} ${baseX + dir * len * 0.7} ${y0 + rise} ${baseX + dir * len} ${y0}" fill="none" stroke="${accent}" stroke-opacity="${round(a - i * 0.05)}" stroke-width="${i % 2 === 0 ? 2.6 : 1.8}"/>`,
          `<path d="M${baseX + dir * len * 0.62} ${y0 - rise * 0.15} c${dir * 26} ${-rise * 0.9} ${dir * 52} ${-rise * 0.9} ${dir * 78} ${-rise * 1.25}" fill="none" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="1.5"/>`,
        );
      }
    }
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="120" fill="none" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="1.6"/>`,
      `<path d="M${cx} ${cy - 66}c34 44 34 88 0 132-34-44-34-88 0-132Z" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2.4"/>`,
    );
  } else if (motif === "prism") {
    for (let i = 0; i < 9; i += 1) {
      const x = 130 + ((i * 131) % (PLAYMAT_W - 260));
      const y = 142 + ((i * 173) % (PLAYMAT_H - 264));
      const s = 96 + (i % 4) * 34;
      const rot = (i * 37) % 360;
      parts.push(
        `<polygon points="${x},${y - s} ${x + s * 0.9},${y + s * 0.7} ${x - s * 0.9},${y + s * 0.7}" fill="none" stroke="${accent}" stroke-opacity="${round(b + (i % 3) * 0.04)}" stroke-width="${i % 3 === 0 ? 2.4 : 1.4}" transform="rotate(${rot} ${x} ${y})"/>`,
      );
    }
    parts.push(
      `<polygon points="${cx},${cy - 170} ${cx + 170},${cy} ${cx},${cy + 170} ${cx - 170},${cy}" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2.8"/>`,
      `<polygon points="${cx},${cy - 92} ${cx + 92},${cy} ${cx},${cy + 92} ${cx - 92},${cy}" fill="${accent}" fill-opacity="${dark ? 0.08 : 0.07}" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="1.8"/>`,
    );
  } else {
    // order: ledger
    for (let i = 0; i < 6; i += 1) {
      const inset = 110 + i * 46;
      parts.push(
        `<rect x="${inset}" y="${round(inset * 0.74)}" width="${PLAYMAT_W - inset * 2}" height="${round(PLAYMAT_H - inset * 1.48)}" fill="none" stroke="${accent}" stroke-opacity="${round(a - i * 0.055)}" stroke-width="${i % 2 === 0 ? 2.4 : 1.2}"/>`,
      );
    }
    const marks = [];
    for (let i = 0; i < 10; i += 1) {
      const y = 132 + i * 70;
      marks.push(
        `<path d="M72 ${y}h40M${PLAYMAT_W - 112} ${y}h40" stroke="${accent}" stroke-opacity="${round(b + 0.04)}" stroke-width="1.6"/>`,
      );
    }
    parts.push(marks.join(""));
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const dx = Math.cos(angle) * 150;
      const dy = Math.sin(angle) * 150;
      parts.push(
        `<path d="M${cx} ${cy}L${round(cx + dx)} ${round(cy + dy)}" stroke="${accent}" stroke-opacity="${round(b)}" stroke-width="1.4"/>`,
      );
    }
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="158" fill="none" stroke="${accent}" stroke-opacity="${round(a * 0.7)}" stroke-width="1.8"/>`,
      `<circle cx="${cx}" cy="${cy}" r="22" fill="none" stroke="${accent}" stroke-opacity="${round(a)}" stroke-width="2.6"/>`,
      `<circle cx="${cx}" cy="${cy}" r="5" fill="${accent}" fill-opacity="${round(a)}"/>`,
    );
  }
  return parts.join("\n  ");
}

function buildPlaymat(domain, theme) {
  const accent = theme === "dark" ? domain.accentDark : domain.accentLight;
  const label = `${domain.name} playmat (${theme}) — original geometric artwork for Riftbound Trainer (#1015)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PLAYMAT_W} ${PLAYMAT_H}" width="${PLAYMAT_W}" height="${PLAYMAT_H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">
  <title>${label}</title>
  ${playmatFrame(theme, accent)}
  ${playmatMotif(domain.motif, theme, accent)}
</svg>
`;
}

function backMotif(domain) {
  const { accent, accent2 } = BACK_PALETTES[domain.id];
  const cx = BACK_W / 2;
  const cy = BACK_H / 2;
  const parts = [];
  if (domain.motif === "archive") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.78" stroke-width="3"/>`,
      `<rect x="64" y="64" width="${BACK_W - 128}" height="${BACK_H - 128}" rx="8" fill="none" stroke="${accent2}" stroke-opacity="0.7" stroke-width="1.4"/>`,
      `<path d="M${cx} 104 396 ${cy} ${cx} ${BACK_H - 104} 104 ${cy}Z" fill="none" stroke="${accent}" stroke-opacity="0.86" stroke-width="3"/>`,
      `<path d="M${cx} 170 330 ${cy} ${cx} ${BACK_H - 170} 170 ${cy}Z" fill="none" stroke="${accent2}" stroke-opacity="0.9" stroke-width="2"/>`,
      `<path d="M${cx} 226 282 ${cy} ${cx} ${BACK_H - 226} 218 ${cy}Z" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4"/>`,
      `<circle cx="${cx}" cy="${cy}" r="16" fill="none" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4"/>`,
      `<circle cx="${cx}" cy="${cy}" r="5" fill="${accent}" fill-opacity="0.96"/>`,
    );
  } else if (domain.motif === "chevrons") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.75" stroke-width="3"/>`,
      `<path d="M96 ${BACK_H - 104} 160 130 ${cx} ${BACK_H - 210} ${BACK_W - 160} 130 ${BACK_W - 96} ${BACK_H - 104}" fill="none" stroke="${accent}" stroke-opacity="0.42" stroke-width="2" stroke-linejoin="round"/>`,
    );
    for (let i = 0; i < 4; i += 1) {
      const left = 148 + i * 30;
      const top = 176 + i * 34;
      const bottom = BACK_H - top;
      const tip = cy + 64 + i * 26;
      parts.push(
        `<path d="M${left} ${top + 110} ${cx} ${top} ${BACK_W - left} ${top + 110}M${left} ${bottom - 110} ${cx} ${bottom} ${BACK_W - left} ${bottom - 110}" fill="none" stroke="${accent}" stroke-opacity="${round(0.86 - i * 0.14)}" stroke-width="${i === 0 ? 3.4 : 2}" stroke-linejoin="round"/>`,
        `<path d="M${left + 34} ${tip} ${cx} ${tip - 74} ${BACK_W - left - 34} ${tip}" fill="none" stroke="${accent2}" stroke-opacity="0.8" stroke-width="1.8" stroke-linejoin="round"/>`,
      );
    }
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="18" fill="none" stroke="${accent}" stroke-opacity="0.95" stroke-width="2.6"/>`,
    );
  } else if (domain.motif === "tide") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.75" stroke-width="3"/>`,
      `<clipPath id="inner"><rect x="66" y="66" width="${BACK_W - 132}" height="${BACK_H - 132}" rx="8"/></clipPath>`,
      `<g clip-path="url(#inner)">`,
    );
    for (let i = 0; i < 7; i += 1) {
      const r = 78 + i * 46;
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-opacity="${round(0.84 - i * 0.09)}" stroke-width="${i % 2 === 0 ? 2.8 : 1.6}" stroke-dasharray="${i % 3 === 1 ? "12 10" : "0"}"/>`,
      );
    }
    for (let i = 0; i < 5; i += 1) {
      const y = 140 + i * 98;
      parts.push(
        `<path d="M70 ${y}c50 -34 100 -34 150 0s100 34 150 0 100 -34 130 0" fill="none" stroke="${accent2}" stroke-opacity="0.78" stroke-width="2"/>`,
      );
    }
    parts.push(
      `</g>`,
      `<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${accent}" stroke-opacity="0.95" stroke-width="2.6"/>`,
      `<circle cx="${cx}" cy="${cy}" r="7" fill="${accent}" fill-opacity="0.95"/>`,
    );
  } else if (domain.motif === "lattice") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.75" stroke-width="3"/>`,
    );
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const x = 102 + col * 74 + (row % 2 === 0 ? 0 : 37);
        const y = 118 + row * 64;
        if (x > BACK_W - 88 || y > BACK_H - 100) continue;
        const pts = Array.from({ length: 6 }, (_, k) => {
          const angle = (Math.PI / 3) * k;
          return `${round(x + 11 * Math.cos(angle))},${round(y + 11 * Math.sin(angle))}`;
        }).join(" ");
        parts.push(
          `<polygon points="${pts}" fill="none" stroke="${col % 2 === 0 ? accent : accent2}" stroke-opacity="${round(0.5 + ((row + col) % 3) * 0.14)}" stroke-width="1.4"/>`,
        );
      }
    }
    parts.push(
      `<rect x="${cx - 92}" y="${cy - 128}" width="184" height="256" rx="14" fill="${BACK_PALETTES[domain.id].bg}" fill-opacity="0.86" stroke="${accent}" stroke-opacity="0.9" stroke-width="2.2"/>`,
      `<path d="M${cx} ${cy - 80} ${cx + 56} ${cy - 18} ${cx + 34} ${cy + 62} ${cx} ${cy + 88} ${cx - 34} ${cy + 62} ${cx - 56} ${cy - 18}Z" fill="none" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4"/>`,
      `<circle cx="${cx}" cy="${cy + 2}" r="14" fill="none" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4"/>`,
    );
  } else if (domain.motif === "grove") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.75" stroke-width="3"/>`,
    );
    for (let side = 0; side < 2; side += 1) {
      const dir = side === 0 ? 1 : -1;
      const x0 = side === 0 ? 84 : BACK_W - 84;
      for (let i = 0; i < 5; i += 1) {
        const y = 150 + i * 100;
        const reach = 128 + (i % 2) * 36;
        parts.push(
          `<path d="M${x0} ${y} C${x0 + dir * reach * 0.45} ${y - 34} ${x0 + dir * reach * 0.6} ${y + 34} ${x0 + dir * reach} ${y}" fill="none" stroke="${accent}" stroke-opacity="${round(0.8 - i * 0.07)}" stroke-width="${i % 2 === 0 ? 2.6 : 1.8}"/>`,
          `<path d="M${x0 + dir * reach * 0.62} ${y - 4} c${dir * 18} -30 ${dir * 36} -30 ${dir * 54} -42" fill="none" stroke="${accent2}" stroke-opacity="0.8" stroke-width="1.6"/>`,
        );
      }
    }
    parts.push(
      `<path d="M${cx} ${cy - 118}c48 60 48 124 0 184-48-60-48-124 0-184Z" fill="${BACK_PALETTES[domain.id].bg}" fill-opacity="0.84" stroke="${accent}" stroke-opacity="0.94" stroke-width="2.8"/>`,
      `<path d="M${cx} ${cy - 64}v160M${cx} ${cy - 8}c-30 -10 -44 -28 -48 -48M${cx} ${cy + 44}c30 -10 44 -28 48 -48" fill="none" stroke="${accent}" stroke-opacity="0.92" stroke-width="2"/>`,
    );
  } else if (domain.motif === "prism") {
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.75" stroke-width="3"/>`,
    );
    for (let i = 0; i < 10; i += 1) {
      const x = 92 + ((i * 97) % (BACK_W - 184));
      const y = 120 + ((i * 131) % (BACK_H - 240));
      const s = 48 + (i % 4) * 18;
      parts.push(
        `<polygon points="${x},${y - s} ${round(x + s * 0.88)},${round(y + s * 0.66)} ${round(x - s * 0.88)},${round(y + s * 0.66)}" fill="none" stroke="${i % 2 === 0 ? accent : accent2}" stroke-opacity="${round(0.42 + (i % 3) * 0.14)}" stroke-width="${i % 3 === 0 ? 2.2 : 1.5}" transform="rotate(${(i * 29) % 360} ${x} ${y})"/>`,
      );
    }
    parts.push(
      `<polygon points="${cx},${cy - 168} ${cx + 106},${cy} ${cx},${cy + 168} ${cx - 106},${cy}" fill="${BACK_PALETTES[domain.id].bg}" fill-opacity="0.86" stroke="${accent}" stroke-opacity="0.95" stroke-width="3"/>`,
      `<polygon points="${cx},${cy - 92} ${cx + 58},${cy} ${cx},${cy + 92} ${cx - 58},${cy}" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-opacity="0.95" stroke-width="2"/>`,
      `<circle cx="${cx}" cy="${cy}" r="13" fill="none" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4"/>`,
    );
  } else {
    // order
    parts.push(
      `<rect x="48" y="48" width="${BACK_W - 96}" height="${BACK_H - 96}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.78" stroke-width="3"/>`,
    );
    for (let i = 0; i < 6; i += 1) {
      const inset = 78 + i * 22;
      parts.push(
        `<rect x="${inset}" y="${round(inset * 1.32)}" width="${BACK_W - inset * 2}" height="${round(BACK_H - inset * 2.64)}" fill="none" stroke="${accent}" stroke-opacity="${round(0.72 - i * 0.1)}" stroke-width="${i % 2 === 0 ? 2.2 : 1.2}"/>`,
      );
    }
    for (let i = 0; i < 16; i += 1) {
      const y = 112 + i * 31;
      if (y > BACK_H - 104) break;
      parts.push(
        `<path d="M76 ${y}h20M${BACK_W - 96} ${y}h20" stroke="${accent2}" stroke-opacity="0.8" stroke-width="1.4"/>`,
      );
    }
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const dx = Math.cos(angle) * 96;
      const dy = Math.sin(angle) * 96;
      parts.push(
        `<path d="M${cx} ${cy}L${round(cx + dx)} ${round(cy + dy)}" stroke="${accent}" stroke-opacity="0.72" stroke-width="1.6"/>`,
      );
    }
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="104" fill="${BACK_PALETTES[domain.id].bg}" fill-opacity="0.84" stroke="${accent}" stroke-opacity="0.94" stroke-width="2.6"/>`,
      `<rect x="${cx - 34}" y="${cy - 34}" width="68" height="68" fill="none" stroke="${accent}" stroke-opacity="0.96" stroke-width="2.4" transform="rotate(45 ${cx} ${cy})"/>`,
      `<circle cx="${cx}" cy="${cy}" r="8" fill="${accent}" fill-opacity="0.96"/>`,
    );
  }
  return parts.join("\n  ");
}

function buildCardBack(domain) {
  const { bg, deep, accent } = BACK_PALETTES[domain.id];
  const label = `${domain.name} card back — original geometric artwork for Riftbound Trainer (#1015)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BACK_W} ${BACK_H}" width="${BACK_W}" height="${BACK_H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">
  <title>${label}</title>
  <defs>
    <linearGradient id="back" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg}"/>
      <stop offset="1" stop-color="${deep}"/>
    </linearGradient>
    <pattern id="weave" width="22" height="22" patternUnits="userSpaceOnUse">
      <path d="M22 0H0V22" fill="none" stroke="${accent}" stroke-opacity="0.07" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${BACK_W}" height="${BACK_H}" rx="18" fill="url(#back)"/>
  <rect width="${BACK_W}" height="${BACK_H}" rx="18" fill="url(#weave)"/>
  <rect x="18" y="18" width="${BACK_W - 36}" height="${BACK_H - 36}" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.36" stroke-width="1.4"/>
  ${backMotif(domain)}
</svg>
`;
}

await mkdir(playmatsDir, { recursive: true });
await mkdir(cardbacksDir, { recursive: true });

const manifest = {
  version: 1,
  issue: 1015,
  rights:
    "Original geometric artwork authored for Riftbound Trainer in factory/proposals/cosmetics/tools/build-assets.mjs. No third-party art, logos or marks. Paths are relative to this assets/ folder.",
  sizes: { playmat: [PLAYMAT_W, PLAYMAT_H], cardback: [BACK_W, BACK_H] },
  playmats: [],
  cardbacks: [],
};

for (const domain of DOMAINS) {
  manifest.playmats.push({
    id: `playmat-${domain.id}`,
    name: `${domain.name} Playmat`,
    shortName: domain.name,
    description: domain.title,
    domain: domain.id === "archive-gold" ? null : domain.id,
    default: domain.id === "archive-gold",
    themes: ["dark", "light"],
    files: {
      dark: `playmats/playmat-${domain.id}.svg`,
      light: `playmats/playmat-${domain.id}-light.svg`,
    },
  });
  manifest.cardbacks.push({
    id: `cardback-${domain.id}`,
    name: `${domain.name} Card Back`,
    shortName: domain.name,
    description: `${domain.name} geometric back; texture only, no card identity.`,
    domain: domain.id === "archive-gold" ? null : domain.id,
    default: domain.id === "archive-gold",
    themes: ["dark", "light"],
    file: `cardbacks/cardback-${domain.id}.svg`,
  });
  for (const theme of ["dark", "light"]) {
    const svg = buildPlaymat(domain, theme);
    const out = join(playmatsDir, `playmat-${domain.id}${theme === "light" ? "-light" : ""}.svg`);
    await writeFile(out, await prettierFormat(svg, { parser: "html" }), "utf8");
  }
  const back = buildCardBack(domain);
  await writeFile(
    join(cardbacksDir, `cardback-${domain.id}.svg`),
    await prettierFormat(back, { parser: "html" }),
    "utf8",
  );
}

await writeFile(
  join(assetsDir, "manifest.json"),
  await prettierFormat(JSON.stringify(manifest, null, 2), { parser: "json" }),
  "utf8",
);

console.log(
  `Built ${manifest.playmats.length} playmats (dark + light) and ${manifest.cardbacks.length} card backs into ${assetsDir}`,
);
