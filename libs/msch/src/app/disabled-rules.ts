import { matcher } from "@masseater.dev/path-kit";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { exempt } from "#/shared/config/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { expectationsIn, resolvedConfig } from "./check-expectations.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

const RULE: RuleName = "disabled-rule";
const CONFIG_FILE = "vite.config.ts";
const START = 0;
const SIDE_CONFIG =
  /(?:^|\/)(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.config\.[cm]?[jt]s|\.oxlintignore|\.eslintrc(?:\.\w+)?|eslint\.config\.[cm]?[jt]s|\.eslintignore|\.textlintrc(?:\.\w+)?|\.textlintignore|\.markdownlint(?:-cli2)?(?:\.\w+)?|\.markdownlintignore|\.prettierignore|\.oxfmtrc(?:\.jsonc?)?|knip\.jsonc?)$/u;
const SIDE_CONFIG_MESSAGE =
  "This file configures a check outside vite.config.ts, where msch cannot see whether it turns rules off. Delete it; msch builds every check setting in vite.config.ts.";

const sideConfigs = Effect.fn("sideConfigs")(function* sideConfigs(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const isExempt = matcher(exempt);
  return pipe(
    listed,
    Arr.filter((name) => SIDE_CONFIG.test(name) && !isExempt(name)),
    Arr.map((name) => problemAtIndex(RULE)(files.join(root, name), "")(START, SIDE_CONFIG_MESSAGE)),
  );
});

const configWeakenings = Effect.fn("configWeakenings")(function* configWeakenings(
  root: string,
  source: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const config = yield* resolvedConfig(file);
  const expected = yield* expectationsIn(root);
  const at = problemAtIndex(RULE)(file, source);
  const unused = yield* unusedProperNouns({ root, file, source, config });
  return [
    ...pipe(
      weakeningsOf(expected)(config),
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
export const checkDisabledRules = Effect.fn("checkDisabledRules")(function* checkDisabledRules(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, CONFIG_FILE));
  if (Option.isNone(text)) {
    return [];
  }
  const weakenings = yield* configWeakenings(root, text.value).pipe(
    Effect.catchTag("DisabledRulesConfigUnreadable", ({ file, reason }) =>
      Effect.succeed([
        problemAtIndex(RULE)(file, "")(START, `msch could not load this file: ${reason}`),
      ]),
    ),
  );
  return [...weakenings, ...(yield* sideConfigs(root))];
});
