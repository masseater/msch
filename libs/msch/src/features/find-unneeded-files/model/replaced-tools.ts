import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { listedFiles, presentFiles } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";

/**
 * Rule name findings about leftover files of replaced tools are reported under.
 * @hime5 msch.replaced-tools.rule
 */
const RULE: RuleName = "replaced-tool";

/**
 * Line and column findings are placed on, since they concern the whole file.
 * @hime5 msch.replaced-tools.first
 */
const FIRST = 1;

/**
 * Where task runner configuration moved to, given in findings about Turborepo and Nx.
 * @hime5 msch.replaced-tools.tasks
 */
const TASKS = "Vite+ tasks in run.tasks of vite.config.ts, run with `vp run`";

/**
 * Where git hook configuration moved to, given in findings about husky and lefthook.
 * @hime5 msch.replaced-tools.hooks
 */
const HOOKS = "the hooks in .vite-hooks/ that `vp config` installs";

/**
 * Where infrastructure definitions moved to, given in findings about wrangler, Pulumi and
 * Terraform.
 * @hime5 msch.replaced-tools.alchemy
 */
const ALCHEMY = "the Alchemy stack in alchemy.run.ts";

/**
 * A tool the repositories no longer use: how its files are recognized, its name, and what took its
 * place.
 */
interface ReplacedTool {
  readonly pattern: RegExp;
  readonly tool: string;
  readonly replacement: string;
}

/**
 * Tools replaced by the standard toolchain, each with the files that betray it and its successor.
 * @hime5 msch.replaced-tools.replaced
 */
const REPLACED: readonly ReplacedTool[] = [
  { pattern: /(?:^|\/)turbo\.jsonc?$/u, tool: "Turborepo", replacement: TASKS },
  { pattern: /(?:^|\/)nx\.json$/u, tool: "Nx", replacement: TASKS },
  { pattern: /(?:^|\/)\.husky\//u, tool: "husky", replacement: HOOKS },
  {
    pattern: /(?:^|\/)(?:\.?lefthook(?:-local)?\.(?:ya?ml|toml|json)|\.lefthook\/)/u,
    tool: "lefthook",
    replacement: HOOKS,
  },
  {
    pattern: /(?:^|\/)\.?knip\.(?:jsonc?|[cm]?[jt]s)$/u,
    tool: "knip",
    replacement: "fallow",
  },
  { pattern: /(?:^|\/)\.jscpd\.json$/u, tool: "jscpd", replacement: "fallow" },
  {
    pattern: /(?:^|\/)(?:\.eslintrc(?:\.\w+)?|\.eslintignore|eslint\.config\.[cm]?[jt]s)$/u,
    tool: "ESLint",
    replacement: "`lint` in vite.config.ts, run with `vp check`",
  },
  {
    pattern: /(?:^|\/)(?:\.prettierrc(?:\.\w+)?|\.prettierignore|prettier\.config\.[cm]?[jt]s)$/u,
    tool: "Prettier",
    replacement: "`fmt` in vite.config.ts, run with `vp check`",
  },
  {
    pattern: /(?:^|\/)jest\.config\.(?:json|[cm]?[jt]s)$/u,
    tool: "Jest",
    replacement: "`test` in vite.config.ts, run with `vp test`",
  },
  { pattern: /(?:^|\/)wrangler\.(?:toml|jsonc?)$/u, tool: "wrangler", replacement: ALCHEMY },
  { pattern: /(?:^|\/)Pulumi(?:\.[\w-]+)?\.ya?ml$/u, tool: "Pulumi", replacement: ALCHEMY },
  { pattern: /\.tf(?:vars)?$/u, tool: "Terraform", replacement: ALCHEMY },
  {
    pattern: /(?:^|\/)skills-lock\.json$/u,
    tool: "the skills CLI",
    replacement: "the `skills` section of vite.config.ts, installed by `msch --prepare`",
  },
  {
    pattern: /(?:^|\/)\.claude\/rules\//u,
    tool: ".claude/rules",
    replacement: "the root AGENTS.md and agent skills",
  },
];

/** Reports a file that belongs to a replaced tool, naming its successor. */
const problemFor = ({ name, file }: Listed): Option.Option<Problem> =>
  pipe(
    REPLACED,
    Arr.findFirst(({ pattern }) => pattern.test(name)),
    Option.map(({ tool, replacement }) => ({
      file,
      line: FIRST,
      column: FIRST,
      rule: RULE,
      message: `belongs to ${tool}, which this repository replaced with ${replacement}. Move what is still needed there and delete this file.`,
    })),
  );

/**
 * Finds files in a repository left over from tools that the standard toolchain replaced.
 * @internal
 */
export const checkReplacedTools = Effect.fn("checkReplacedTools")(function* checkReplacedTools(
  root: string,
) {
  const listed = yield* listedFiles(root);
  const present = yield* presentFiles(
    pipe(
      listed,
      Arr.filter((entry) => Option.isSome(problemFor(entry))),
    ),
  );
  return pipe(
    present,
    Arr.flatMap((entry) => Option.toArray(problemFor(entry))),
  );
});
