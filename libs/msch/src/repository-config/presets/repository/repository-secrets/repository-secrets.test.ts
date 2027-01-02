import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { String as Str } from "effect";

import { SECRETS } from "./repository-secrets.ts";

/** @hime5 msch.test.repository-secrets.filtered */
const FILTERED = [
  String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor|patches/crates)/`,
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

oracleProperty({
  id: "msch.repository-secrets.filter",
  owns: [
    "src/repository-config/presets/repository/repository-secrets/repository-secrets.ts#SECRETS",
  ],
  law: {
    statement:
      "SECRETS leaves out only the public ids of Discord and minisign and the files under fixtures, upstream, hooks/vendor and patches/crates.",
    authority: "libs/msch/AGENTS.md and repository#2373",
    limits: "Checks the text of the filter that h56m reads.",
  },
  histories: { enumerated: FILTERED },
  model: () => true,
  driver: (part, observe) => {
    observe("filtered", Str.includes(part)(SECRETS.filter ?? ""));
  },
  check: (_part, observations, expected) =>
    differs(
      "filtered",
      "the filter holds the part",
      observedAt(observations, "filtered"),
      expected,
    ) ?? pass,
});
