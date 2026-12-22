import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, pipe } from "effect";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandSource } from "./command-kinds.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.package-scripts.rule */
const RULE: RuleName = "package-script";

/** @hime5 msch.package-scripts.lifecycle */
const LIFECYCLE: readonly string[] = [
  "preinstall",
  "install",
  "postinstall",
  "preprepare",
  "prepare",
  "postprepare",
  "prepublish",
  "prepublishOnly",
  "prepack",
  "postpack",
  "publish",
  "postpublish",
  "preversion",
  "version",
  "postversion",
  "dependencies",
  "pnpm:devPreinstall",
];

const problemOf = ({ file, position, name }: CommandSource): Problem => ({
  file,
  ...position,
  rule: RULE,
  message: `The script ${name} is not a lifecycle script. package.json scripts hold only the scripts the package manager runs by itself, such as prepare and prepack. Write ${name} as a task in run.tasks of this package's vite.config.ts, where its shape is type-checked.`,
});

export const packageScriptProblems = (sources: readonly CommandSource[]): readonly Problem[] =>
  pipe(
    sources,
    Arr.filter(({ kind, name }) => kind === COMMAND_KIND.script && !Arr.contains(LIFECYCLE, name)),
    Arr.map(problemOf),
  );
