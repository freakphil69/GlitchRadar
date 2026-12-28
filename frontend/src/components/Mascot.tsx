import { memo } from "react";
import { Image } from "react-native";

// Bundled, size-limited images only: no remote URLs, timers or animation runtime.
const SOURCES = {
  neutral: require("@/assets/images/mascot/neutral.webp"),
  proud: require("@/assets/images/mascot/proud.webp"),
  offer: require("@/assets/images/mascot/offer.webp"),
  crossed: require("@/assets/images/mascot/crossed.webp"),
  "otto-scout": require("@/assets/images/mascot/otto-scout.webp"),
  "otto-spotter": require("@/assets/images/mascot/otto-spotter.webp"),
  "otto-hunter": require("@/assets/images/mascot/otto-hunter.webp"),
  "otto-legend": require("@/assets/images/mascot/otto-legend.webp"),
  "badge-fund-koenig": require("@/assets/images/mascot/badge-fund-koenig.webp"),
  "badge-deal-schnapper": require("@/assets/images/mascot/badge-deal-schnapper.webp"),
  "badge-lokalheld": require("@/assets/images/mascot/badge-lokalheld.webp"),
  "badge-echtheits-waechter": require("@/assets/images/mascot/badge-echtheits-waechter.webp"),
  "moment-fund-eingereicht": require("@/assets/images/mascot/moment-fund-eingereicht.webp"),
  "moment-rang-aufstieg": require("@/assets/images/mascot/moment-rang-aufstieg.webp"),
  "moment-boost-aktiv": require("@/assets/images/mascot/moment-boost-aktiv.webp"),
  "moment-in-pruefung": require("@/assets/images/mascot/moment-in-pruefung.webp"),
  "moment-willkommen": require("@/assets/images/mascot/moment-willkommen.webp"),
  "moment-offline": require("@/assets/images/mascot/moment-offline.webp"),
  "moment-black-friday": require("@/assets/images/mascot/moment-black-friday.webp"),
  "moment-weihnachten": require("@/assets/images/mascot/moment-weihnachten.webp"),
  "moment-ostern": require("@/assets/images/mascot/moment-ostern.webp"),
  "moment-geburtstag": require("@/assets/images/mascot/moment-geburtstag.webp"),
  "moment-silvester": require("@/assets/images/mascot/moment-silvester.webp"),
  "moment-neujahr": require("@/assets/images/mascot/moment-neujahr.webp"),
} as const;

export type MascotPose = keyof typeof SOURCES;

export const Mascot = memo(function Mascot({
  pose = "neutral",
  width = 120,
  height = 140,
}: {
  pose?: MascotPose;
  width?: number;
  height?: number;
}) {
  return (
    <Image
      testID={`mascot-${pose}`}
      source={SOURCES[pose]}
      style={{ width, height, flexShrink: 0 }}
      resizeMode="contain"
      fadeDuration={0}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
});
