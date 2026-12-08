import type { Rule } from "vite-plus/lint/plugins";

import { videoReadings } from "./video-readings.ts";
import { videoSay } from "./video-say.ts";
import { videoSeries } from "./video-series.ts";

/**
 * Lint rules for video scripts, covering readings, spoken lines and series, keyed by the name they
 * are configured under.
 * @hime5 msch.video-rules.registry
 */
export const VIDEO_RULES: Readonly<Record<string, Rule>> = {
  "video-readings": videoReadings,
  "video-say": videoSay,
  "video-series": videoSeries,
};
