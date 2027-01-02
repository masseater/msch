import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { constantFrom, record } from "fast-check";

import { withInstalledPins } from "./installed-pins.ts";

/** @hime5 msch.test.installed-pins.runs */
const RUNS = 100;

/** @hime5 msch.test.installed-pins.seed */
const SEED = 1;

/** @hime5 msch.test.installed-pins.name */
const NAME = "@own/outside";

/** @hime5 msch.test.installed-pins.installed */
const INSTALLED = "0.5.1";

const manifestWith = (section: string, specifier: string): string =>
  `{\n  "name": "@own/a",\n  "${section}": {\n    "${NAME}": "${specifier}",\n    "other": "0.5.0"\n  }\n}\n`;

oracleProperty({
  id: "msch.publish-workspace.installed-pins",
  owns: ["src/publish-workspace/propose-release/installed-pins.ts#withInstalledPins"],
  law: {
    statement:
      "withInstalledPins writes the installed version over a version or range of a runtime section that the installed version does not satisfy, and leaves a satisfied range, a catalog or workspace reference, a devDependency and every package outside the installed ones as written.",
    authority: "libs/msch/AGENTS.md",
    limits: "Evaluated with one installed package in one section.",
  },
  histories: {
    arbitrary: record({
      section: constantFrom("dependencies", "peerDependencies", "devDependencies"),
      specifier: constantFrom("0.5.0", "0.5.1", "^0.4.0", ">=0.5.0", "catalog:", "workspace:*"),
    }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: ({ section, specifier }) => {
    const isStale = specifier === "0.5.0" || specifier === "^0.4.0";
    if (isStale && section !== "devDependencies") {
      return { text: manifestWith(section, INSTALLED) };
    }
    return { text: manifestWith(section, specifier) };
  },
  driver: ({ section, specifier }, observe) => {
    observe("written", withInstalledPins(manifestWith(section, specifier), { [NAME]: INSTALLED }));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (checkpoint === "written") {
        return differs("written", "only unmet pins are rewritten", value, expected.text) ?? pass;
      }
    }
    return differs("written", "the text is observed", false, true) ?? pass;
  },
});
