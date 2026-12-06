"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { MatchFormat } from "@/domain/match";
import { getMatchSport } from "@/domain/sport";

/**
 * SPORT-01: how a format is named on screen. Football formats keep their id
 * ("7v7"); handball formats are named from messages ("6-er"). With
 * `withSport`, handball adds the sport ("Håndball · 6-er") so a handball
 * match is never mistaken for a football one in lists.
 */
export function useFormatLabel() {
  const t = useTranslations("sport");

  return useCallback(
    (format: MatchFormat, options: { withSport?: boolean } = {}) => {
      if (getMatchSport({ format }) !== "handball") return format;
      const label = t(`formats.${format as "hb6"}`);
      return options.withSport ? t("matchLabel", { sport: t("handball"), format: label }) : label;
    },
    [t]
  );
}
