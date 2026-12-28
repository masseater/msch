import {
  SCRIPT_EXTENSIONS as ALL_SCRIPT_EXTENSIONS,
  VITE_CONFIG_FILE,
} from "@r_masseater/glossary";
import { exempt } from "@r_masseater/msch-vocabulary";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { baseName, hasExtension } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { expectations, resolvedConfig, weakeningsOf } from "#/config-weakenings/index.ts";

import { unusedProperNouns } from "./unused-proper-nouns.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.disabled-rules.rule */
const RULE: RuleName = "disabled-rule";

/** @hime5 msch.disabled-rules.start */
const START = 0;

/** @hime5 msch.disabled-rules.side-config-names */
const SIDE_CONFIG_NAMES = new Set([
  ".oxlintrc",
  ".oxlintrc.json",
  ".oxlintrc.jsonc",
  ".oxlintignore",
  ".eslintrc",
  ".eslintignore",
  ".textlintrc",
  ".textlintignore",
  ".markdownlint",
  ".markdownlint-cli2",
  ".markdownlintignore",
  ".prettierignore",
  ".oxfmtrc",
  ".oxfmtrc.json",
  ".oxfmtrc.jsonc",
  "knip.json",
  "knip.jsonc",
]);

const SCRIPT_EXTENSIONS = new Set(
  pipe(
    ALL_SCRIPT_EXTENSIONS,
    Arr.filter((extension) => !Str.endsWith("x")(extension)),
  ),
);

/** @hime5 msch.disabled-rules.side-config-prefixes */
const RC_PREFIXES = [".eslintrc.", ".textlintrc.", ".markdownlint.", ".markdownlint-cli2."];

/** @hime5 msch.disabled-rules.config-prefixes */
const CONFIG_PREFIXES = ["oxlint.config.", "eslint.config."];

const isSideConfig = (name: string): boolean => {
  const base = baseName(name);
  if (SIDE_CONFIG_NAMES.has(base)) {
    return true;
  }
  if (
    pipe(
      CONFIG_PREFIXES,
      Arr.some((prefix) => Str.startsWith(prefix)(base)),
    ) &&
    hasExtension(SCRIPT_EXTENSIONS)(base)
  ) {
    return true;
  }
  return pipe(
    RC_PREFIXES,
    Arr.some((prefix) => {
      if (!Str.startsWith(prefix)(base)) {
        return false;
      }
      const rest = Str.slice(prefix.length)(base);
      return Str.isNonEmpty(rest) && !Str.includes(".")(rest);
    }),
  );
};

/** @hime5 msch.disabled-rules.side-config-message */
const SIDE_CONFIG_MESSAGE =
  "This file configures a check outside vite.config.ts, where msch cannot see whether it turns rules off. Delete it; msch builds every check setting in vite.config.ts.";

const sideConfigs = Effect.fn(function* sideConfigs(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const isExempt = matcher(exempt);
  return pipe(
    listed,
    Arr.filter((name) => isSideConfig(name) && !isExempt(name)),
    Arr.map((name) => problemAtIndex(RULE)(files.join(root, name), "")(START, SIDE_CONFIG_MESSAGE)),
  );
});

const configWeakenings = Effect.fn(function* configWeakenings(root: string, source: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const config = yield* resolvedConfig(file);
  const at = problemAtIndex(RULE)(file, source);
  const unused = yield* unusedProperNouns({ root, file, source, config });
  return [
    ...pipe(
      weakeningsOf(expectations())(config),
      Arr.map(({ anchor, message }): Problem =>
        at(
          Option.getOrElse(Str.indexOf(anchor)(source), () => START),
          message,
        ),
      ),
    ),
    ...unused,
  ];
});

/** @internal */
export const checkDisabledRules = Effect.fn(function* checkDisabledRules(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, VITE_CONFIG_FILE));
  if (Option.isNone(text)) {
    return [];
  }
  const weakenings = yield* configWeakenings(root, text.value).pipe(
    Effect.catchTag("ViteConfigUnreadable", ({ file, reason }) =>
      Effect.succeed([
        problemAtIndex(RULE)(file, "")(START, `msch could not load this file: ${reason}`),
      ]),
    ),
  );
  return [...weakenings, ...(yield* sideConfigs(root))];
});
