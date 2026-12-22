import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";

import { enabledPlugins } from "./installed-plugins.ts";

/** @hime5 msch.test.installed-plugins.cases */
const CASES = [
  { listed: [], expected: [] },
  {
    listed: [
      { id: "style@market", enabled: true, installPath: "/cache/style" },
      { id: "off@market", enabled: false, installPath: "/cache/off" },
      { id: "unplaced@market", enabled: true },
      { id: "bare", enabled: true, installPath: "/cache/bare" },
    ],
    expected: [
      { name: "style", directory: "/cache/style" },
      { name: "bare", directory: "/cache/bare" },
    ],
  },
];

oracleProperty({
  id: "msch.check-with-agents.enabled-plugins",
  owns: ["src/check-with-agents/installed-plugins.ts#enabledPlugins"],
  law: {
    statement:
      "enabledPlugins names each enabled plugin without its marketplace and gives its directory, leaving out disabled plugins and those without a directory.",
    authority: "The output of `claude plugin list --json`",
    limits: "Evaluated on enumerated plugin lists.",
  },
  histories: { enumerated: CASES },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe("plugins", enabledPlugins(plan.listed));
  },
  check: (_plan, observations, expected) =>
    differs(
      "plugins",
      "enabled plugins with a directory",
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
});
