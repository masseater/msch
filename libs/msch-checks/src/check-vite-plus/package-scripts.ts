import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandSource } from "./command-kinds.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.package-scripts.rule */
const RULE: RuleName = "package-script";

/** @hime5 msch.package-scripts.prepare-rule */
const PREPARE_RULE: RuleName = "missing-prepare";

/** @hime5 msch.package-scripts.prepare */
const PREPARE = "prepare";

/** @hime5 msch.package-scripts.prepare-flag */
const PREPARE_FLAG = "--prepare";

/** @hime5 msch.package-scripts.prepare-message */
const PREPARE_MESSAGE =
  "No prepare script here runs `msch --prepare`, which patches Oxlint and tsrs with the Effect rules msch turns on and installs the skills and tools of vite.config.ts. Without it vp check stops at an unknown plugin. Add it to the script, as in `vp config && msch --prepare`.";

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

const runsPrepare = ({ name, text }: CommandSource): boolean =>
  name === PREPARE &&
  pipe(
    launchesIn(text),
    Arr.some(({ program, args }) => program === TOOL_NAME && Arr.contains(args, PREPARE_FLAG)),
  );

export const prepareProblems = Effect.fn(function* prepareProblems(
  root: string,
  sources: readonly CommandSource[],
) {
  const files = yield* RepositoryFiles;
  const manifest = files.join(root, PACKAGE_JSON_FILE);
  const isPrepared = pipe(
    sources,
    Arr.some((source) => source.file === manifest && runsPrepare(source)),
  );
  if (isPrepared) {
    return [];
  }
  return [problemInFile(PREPARE_RULE)(manifest, PREPARE_MESSAGE)];
});
