import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { PUBLISH_FLAGS } from "./publish-flags.ts";

/** @hime5 msch.test.publish-flags.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.publish-flags.expected-flags */
const EXPECTED_FLAGS: readonly string[] = [
  "--provenance",
  "--access",
  "public",
  "--registry",
  "https://registry.npmjs.org/",
];

/** @hime5 msch.test.publish-flags.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.publish-workspace.publish-flags",
  owns: ["src/publish-workspace/publish-npm/publish-flags.ts#PUBLISH_FLAGS"],
  law: {
    statement:
      "PUBLISH_FLAGS publishes publicly with provenance attestation to the public npm registry.",
    authority: AUTHORITY,
    limits: "Single constant configuration vector checked exhaustively.",
  },
  histories: {
    enumerated: [{ target: "public-npm-registry" }],
  },
  model: () => ({ flags: [...EXPECTED_FLAGS] }),
  driver: (_plan, observe) => {
    observe("flags", [...PUBLISH_FLAGS]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "flags",
      law: "PUBLISH_FLAGS exact npm publish flags",
      expected: expected.flags,
    }),
});
