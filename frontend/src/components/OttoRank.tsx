import { memo } from "react";
import { Mascot, type MascotPose } from "@/src/components/Mascot";

// Zuordnung von Rang, Abzeichen und App-Moment zu Ottos Bildern.
// Neue Bilder: Datei nach frontend/assets/images/mascot/ legen, in Mascot.tsx
// unter SOURCES ergaenzen und hier die Pose des Eintrags aendern.

export type OttoPose = MascotPose;

export const RANKS = [
  { id: "scout", label: "Scout", min: 0, pose: "otto-scout" },
  { id: "spotter", label: "Spotter", min: 100, pose: "otto-spotter" },
  { id: "hunter", label: "Hunter", min: 300, pose: "otto-hunter" },
  { id: "legend", label: "Legend", min: 1000, pose: "otto-legend" },
] as const;

export const BADGES = {
  fund_koenig: { label: "Fund-König", pose: "badge-fund-koenig" },
  deal_schnapper: { label: "Deal-Schnapper", pose: "badge-deal-schnapper" },
  lokalheld: { label: "Lokalheld", pose: "badge-lokalheld" },
  echtheits_waechter: { label: "Echtheits-Wächter", pose: "badge-echtheits-waechter" },
} as const;

export const MOMENTS = {
  eingereicht: { label: "Fund eingereicht", pose: "moment-fund-eingereicht" },
  aufstieg: { label: "Rang-Aufstieg", pose: "moment-rang-aufstieg" },
  boost: { label: "Boost aktiv", pose: "moment-boost-aktiv" },
  in_pruefung: { label: "In Prüfung", pose: "moment-in-pruefung" },
  willkommen: { label: "Willkommen", pose: "moment-willkommen" },
  offline: { label: "Offline", pose: "moment-offline" },
  black_friday: { label: "Black Friday", pose: "moment-black-friday" },
  weihnachten: { label: "Weihnachten", pose: "moment-weihnachten" },
  ostern: { label: "Ostern", pose: "moment-ostern" },
  geburtstag: { label: "Geburtstag", pose: "moment-geburtstag" },
  silvester: { label: "Silvester", pose: "moment-silvester" },
  neujahr: { label: "Neujahr", pose: "moment-neujahr" },
} as const;

export type RankId = (typeof RANKS)[number]["id"];
export type BadgeId = keyof typeof BADGES;
export type MomentId = keyof typeof MOMENTS;

// Gleiche Schwellen wie backend/community.py (RANKS).
export function rankFromPoints(points: number) {
  let current: (typeof RANKS)[number] = RANKS[0];
  for (const r of RANKS) {
    if (points >= r.min) current = r;
  }
  return current;
}

function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function dayDiff(a: Date, b: Date) {
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((da - db) / 86400000);
}

// Saisonaler Otto: Silvester 31.12., Neujahr 1.-2.1., Weihnachten 24.-26.12.,
// Ostern Karfreitag bis Ostermontag, Black Friday Donnerstag bis Montag danach.
// Gibt null zurueck, wenn gerade keine Saison ist.
export function seasonMoment(now: Date = new Date()): MomentId | null {
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (m === 12 && d === 31) return "silvester";
  if (m === 1 && d <= 2) return "neujahr";
  if (m === 12 && d >= 24 && d <= 26) return "weihnachten";
  const easterDiff = dayDiff(now, easterSunday(now.getFullYear()));
  if (easterDiff >= -2 && easterDiff <= 1) return "ostern";
  if (m === 11) {
    const first = new Date(now.getFullYear(), 10, 1).getDay();
    const thursday = 1 + ((4 - first + 7) % 7) + 21;
    const bf = thursday + 1;
    if (d >= bf - 1 && d <= bf + 3) return "black_friday";
  }
  return null;
}

export const OttoRank = memo(function OttoRank({
  rank,
  badge,
  moment,
  width = 120,
  height = 140,
}: {
  rank?: RankId;
  badge?: BadgeId;
  moment?: MomentId;
  width?: number;
  height?: number;
}) {
  let pose: OttoPose = "neutral";
  if (rank) pose = RANKS.find((r) => r.id === rank)?.pose ?? "neutral";
  else if (badge) pose = BADGES[badge].pose;
  else if (moment) pose = MOMENTS[moment].pose;
  return <Mascot pose={pose} width={width} height={height} />;
});
