import { matcher } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { exempt } from "#/shared/config/index.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { expectationsIn, resolvedConfig } from "./check-expectations.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

/** @hime5 msch.disabled-rules.rule Name under which msch reports rules turned off and checks configured outside the root config. */
const RULE: RuleName = "disabled-rule";

/** @hime5 msch.disabled-rules.config-file Root config file where every check setting must live and whose weakenings are inspected. */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.disabled-rules.start Offset used when a problem has no better position than the start of the file. */
const START = 0;

/** @hime5 msch.disabled-rules.side-config Pattern of lint, format and dead-code config or ignore files that would configure a check where msch cannot inspect it. */
const SIDE_CONFIG =
  /(?:^|\/)(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.config\.[cm]?[jt]s|\.oxlintignore|\.eslintrc(?:\.\w+)?|eslint\.config\.[cm]?[jt]s|\.eslintignore|\.textlintrc(?:\.\w+)?|\.textlintignore|\.markdownlint(?:-cli2)?(?:\.\w+)?|\.markdownlintignore|\.prettierignore|\.oxfmtrc(?:\.jsonc?)?|knip\.jsonc?)$/u;

/** @hime5 msch.disabled-rules.side-config-message Explanation shown on a side config file, telling the author to delete it and keep the setting in the root config. */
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
