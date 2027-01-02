import { matcher, selects } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, pipe } from "effect";
import { constantFrom, record, uniqueArray } from "fast-check";

import { stackBans } from "./bans.ts";

/** @hime5 msch.test.dependency-bans.runs */
const RUNS = 100;

/** @hime5 msch.test.dependency-bans.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 msch.test.dependency-bans.asked-peers */
const ASKED = ["@opentelemetry/api", "react", "@tailwindcss/vite", "effect"] as const;

/** @hime5 msch.test.dependency-bans.drawn */
const DRAWN: readonly string[] = ["react", "@tailwindcss/vite"];

/** @hime5 msch.test.dependency-bans.packages */
const PACKAGES = [...ASKED, "@opentelemetry/sdk-node", "wrangler", "vue"] as const;

/** @hime5 msch.test.dependency-bans.allowed-everywhere */
const FREE: readonly string[] = ["effect"];

const isBannedIn =
  (peers: Parameters<typeof stackBans>[0], beside: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      Rec.values(stackBans(peers)),
      Arr.some(({ packages, unlessBeside = [] }) => {
        const isCompanion = matcher(unlessBeside);
        return selects(packages)(name) && !pipe(beside, Arr.some(isCompanion));
      }),
    );

/** @hime5 msch.test.dependency-bans.asked-peer-sets */
const askedPeers = uniqueArray(constantFrom(...ASKED));

oracleProperty({
  id: "msch.dependency-bans.lifted-only-beside-what-asks",
  owns: ["src/check-dependencies/bans.ts#stackBans"],
  law: {
    statement:
      "A package of the stack's bans stays banned in every workspace except beside a package of our own that asks for it as a peer, and, for React and Tailwind CSS, beside Remotion.",
    authority: "libs/msch/AGENTS.md",
    limits: "Evaluated on one package of our own with up to four peers, and one companion.",
  },
  histories: {
    arbitrary: record({
      name: constantFrom(...PACKAGES),
      asked: askedPeers,
      beside: constantFrom("@r_masseater/own", "@remotion/cli", "remotion", "@r_masseater/other"),
    }),
    runs: RUNS,
    fixedSeeds: [FIXED_SEED],
  },
  model: ({ name, asked, beside }) => {
    if (Arr.contains(FREE, name)) {
      return false;
    }
    if (beside === "@r_masseater/own") {
      return !Arr.contains<string>(asked, name);
    }
    return beside === "@r_masseater/other" || !Arr.contains(DRAWN, name);
  },
  driver: ({ name, asked, beside }, observe) => {
    observe("banned", isBannedIn({ "@r_masseater/own": asked }, [beside])(name));
  },
  check: (_plan, observations, expected) =>
    differs(
      "banned",
      "bans of the stack",
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
});
