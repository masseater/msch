import { matcher } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { exempt } from "#/shared/config/index.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { expectationsIn, resolvedConfig } from "./check-expectations.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

/**
 * Name under which msch reports rules turned off and checks configured outside the root config.
 * @hime5 msch.disabled-rules.rule
 */
const RULE: RuleName = "disabled-rule";

/**
 * Root config file where every check setting must live and whose weakenings are inspected.
 * @hime5 msch.disabled-rules.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Offset used when a problem has no better position than the start of the file.
 * @hime5 msch.disabled-rules.start
 */
const START = 0;

/**
 * Pattern of lint, format and dead-code config or ignore files that would configure a check where
 * msch cannot inspect it.
 * @hime5 msch.disabled-rules.side-config
 */
const SIDE_CONFIG =
  /(?:^|\/)(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.config\.[cm]?[jt]s|\.oxlintignore|\.eslintrc(?:\.\w+)?|eslint\.config\.[cm]?[jt]s|\.eslintignore|\.textlintrc(?:\.\w+)?|\.textlintignore|\.markdownlint(?:-cli2)?(?:\.\w+)?|\.markdownlintignore|\.prettierignore|\.oxfmtrc(?:\.jsonc?)?|knip\.jsonc?)$/u;

/**
 * Explanation shown on a side config file, telling the author to delete it and keep the setting in
 * the root config.
 * @hime5 msch.disabled-rules.side-config-message
 */
const SIDE_CONFIG_MESSAGE =
  "This file configures a check outside vite.config.ts, where msch cannot see whether it turns rules off. Delete it; msch builds every check setting in vite.config.ts.";

/** Reports every tracked side config file that is not exempt. */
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

/**
 * Reports each place where the resolved root config weakens an expected check setting, plus unused
 * proper nouns it declares.
 */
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

/**
 * Reports rules or checks the root config turns off or weakens and config files kept beside it, or
 * that the config could not be loaded.
 * @internal
 */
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
