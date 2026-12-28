import { memo } from "react";
import { Mascot } from "@/src/components/Mascot";

// Zuordnung von Rang, Abzeichen und App-Moment zu Ottos Posen.
// Bis die neuen Rang-Bilder als WebP in assets/images/mascot/ liegen, zeigt jeder
// Eintrag eine der vier freigegebenen Posen. Neue Bilder hier eintragen:
//   1. Datei (transparent, max. 480 px) nach frontend/assets/images/mascot/ legen
//   2. in Mascot.tsx unter SOURCES per require ergaenzen
//   3. hier die Pose des Eintrags auf den neuen Namen aendern

export type OttoPose = "neutral" | "proud" | "offer" | "crossed";

export const RANKS = [
  { id: "scout", label: "Scout", min: 0, pose: "neutral" },
  { id: "spotter", label: "Spotter", min: 100, pose: "crossed" },
  { id: "hunter", label: "Hunter", min: 300, pose: "offer" },
  { id: "legend", label: "Legend", min: 1000, pose: "proud" },
] as const;

export const BADGES = {
  fund_koenig: { label: "Fund-König", pose: "offer" },
  deal_schnapper: { label: "Deal-Schnapper", pose: "proud" },
  lokalheld: { label: "Lokalheld", pose: "crossed" },
  echtheits_waechter: { label: "Echtheits-Wächter", pose: "neutral" },
} as const;

export const MOMENTS = {
  eingereicht: { label: "Fund eingereicht", pose: "offer" },
  aufstieg: { label: "Rang-Aufstieg", pose: "proud" },
  boost: { label: "Boost aktiv", pose: "proud" },
  in_pruefung: { label: "In Prüfung", pose: "crossed" },
  willkommen: { label: "Willkommen", pose: "neutral" },
  offline: { label: "Offline", pose: "neutral" },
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
