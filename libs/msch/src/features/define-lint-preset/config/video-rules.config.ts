import type { VideoIntro } from "#/shared/config/index.ts";

export interface VideoSayOptions {
  readonly terms?: Readonly<Record<string, string>>;
  readonly banned?: Readonly<Record<string, string>>;
  readonly maxEmphasis?: number;
}

export interface VideoSeriesOptions {
  readonly values?: Readonly<Record<string, string>>;
  readonly voices?: readonly string[];
  readonly opener?: string;
  readonly closer?: string;
  readonly intro?: VideoIntro;
  readonly introValues?: Readonly<Record<string, string>>;
  readonly afterIntro?: Readonly<Record<string, string>>;
}

export interface VideoRulesOptions {
  readonly say: VideoSayOptions;
  readonly series: Readonly<Record<string, VideoSeriesOptions>>;
  readonly banned?: Readonly<Record<string, string>>;
}

export const videoRules = ({ say, series, banned = {} }: VideoRulesOptions) =>
  ({
    "msch-lint/video-say": ["error", say],
    "msch-lint/video-readings": "error",
    "msch-lint/video-series": ["error", { series, banned }],
  }) as const;
