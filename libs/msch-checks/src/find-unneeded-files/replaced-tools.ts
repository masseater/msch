import { JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { JSONC_EXTENSION, TOML_EXTENSION, YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { listedFiles, presentFiles } from "@r_masseater/msch-workspace/scanned-files";
import { baseName, segments } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.replaced-tools.rule */
const RULE: RuleName = "replaced-tool";

/** @hime5 msch.replaced-tools.file-start */
const FILE_START = 1;

/** @hime5 msch.replaced-tools.tasks */
const TASKS = "Vite+ tasks in run.tasks of vite.config.ts, run with `vp run`";

/** @hime5 msch.replaced-tools.hooks */
const HOOKS = "the hooks in .vite-hooks/ that `vp config` installs";

/** @hime5 msch.replaced-tools.alchemy */
const ALCHEMY = "the Alchemy stack in alchemy.run.ts";

/** @hime5 msch.replaced-tools.replaced-tool */
interface ReplacedTool {
  readonly matches: (name: string) => boolean;
  readonly tool: string;
  readonly replacement: string;
}

/** @hime5 msch.replaced-tools.start */
const START = 0;

/** @hime5 msch.replaced-tools.step */
const STEP = 1;

/** @hime5 msch.replaced-tools.script-extensions */
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.mjs,
  SCRIPT_EXTENSION.cjs,
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

/** @hime5 msch.replaced-tools.json-or-script */
const JSON_OR_SCRIPT: ReadonlySet<string> = new Set([
  JSON_EXTENSION,
  JSONC_EXTENSION,
  ...SCRIPT_EXTENSIONS,
]);

/** @hime5 msch.replaced-tools.lefthook-extensions */
const LEFTHOOK_EXTENSIONS: ReadonlySet<string> = new Set([
  ...YAML_EXTENSIONS,
  TOML_EXTENSION,
  JSON_EXTENSION,
]);

/** @hime5 msch.replaced-tools.wrangler-files */
const WRANGLER_FILES = new Set(["wrangler.toml", "wrangler.json", "wrangler.jsonc"]);

/** @hime5 msch.replaced-tools.turbo-files */
const TURBO_FILES = new Set(["turbo.json", "turbo.jsonc"]);

/** @hime5 msch.replaced-tools.terraform-extensions */
const TERRAFORM_EXTENSIONS = new Set([".tf", ".tfvars"]);

const dirSegmentsOf = (name: string): readonly string[] => Arr.dropRight(segments(name), STEP);

const hasDirSegment = (name: string, target: string): boolean =>
  Arr.contains(dirSegmentsOf(name), target);

const hasDirPair = (name: string, first: string, second: string): boolean => {
  const dirs = dirSegmentsOf(name);
  return pipe(
    Arr.zip(dirs, Arr.drop(dirs, STEP)),
    Arr.some(([left, right]) => left === first && right === second),
  );
};

const hasOwnExt = (extensions: Iterable<string>, ext: string): boolean => {
  for (const candidate of extensions) {
    if (candidate === ext) {
      return true;
    }
  }
  return false;
};

const stemWithExtension = (name: string, extensions: Iterable<string>): string => {
  const file = baseName(name);
  const ext = extname(file);
  if (!hasOwnExt(extensions, ext)) {
    return "";
  }
  return Str.slice(START, file.length - ext.length)(file);
};

const isConfigFile = (name: string, prefix: string, extensions: ReadonlySet<string>): boolean => {
  const stem = stemWithExtension(name, extensions);
  return Str.isNonEmpty(stem) && stem === prefix;
};

const isRcFile = (name: string, rcName: string): boolean => {
  const file = baseName(name);
  if (file === rcName) {
    return true;
  }
  const dotted = `${rcName}.`;
  if (!Str.startsWith(dotted)(file)) {
    return false;
  }
  const suffix = Str.slice(dotted.length)(file);
  return Str.isNonEmpty(suffix) && !Str.includes(".")(suffix);
};

const isLefthookFile = (name: string): boolean => {
  if (hasDirSegment(name, ".lefthook")) {
    return true;
  }
  const stem = stemWithExtension(name, LEFTHOOK_EXTENSIONS);
  return (
    stem === "lefthook" ||
    stem === ".lefthook" ||
    stem === "lefthook-local" ||
    stem === ".lefthook-local"
  );
};

const isPulumiFile = (name: string): boolean => {
  const stem = stemWithExtension(name, YAML_EXTENSIONS);
  if (stem === "Pulumi") {
    return true;
  }
  if (!Str.startsWith("Pulumi.")(stem)) {
    return false;
  }
  const stack = Str.slice("Pulumi.".length)(stem);
  return Str.isNonEmpty(stack) && !Str.includes(".")(stack);
};

/** @hime5 msch.replaced-tools.fallow-plugin-extensions */
const FALLOW_PLUGIN_EXTENSIONS: ReadonlySet<string> = new Set([
  JSON_EXTENSION,
  JSONC_EXTENSION,
  TOML_EXTENSION,
]);

const isFallowPlugin = (name: string): boolean => {
  const stem = stemWithExtension(name, FALLOW_PLUGIN_EXTENSIONS);
  return (
    Str.isNonEmpty(stem) &&
    (Str.startsWith("fallow-plugin-")(stem) || hasDirPair(name, ".fallow", "plugins"))
  );
};

/** @hime5 msch.replaced-tools.replaced */
const REPLACED: readonly ReplacedTool[] = [
  { matches: (name) => TURBO_FILES.has(baseName(name)), tool: "Turborepo", replacement: TASKS },
  { matches: (name) => baseName(name) === "nx.json", tool: "Nx", replacement: TASKS },
  { matches: (name) => hasDirSegment(name, ".husky"), tool: "husky", replacement: HOOKS },
  {
    matches: isLefthookFile,
    tool: "lefthook",
    replacement: HOOKS,
  },
  {
    matches: (name) =>
      isConfigFile(name, "knip", JSON_OR_SCRIPT) || isConfigFile(name, ".knip", JSON_OR_SCRIPT),
    tool: "knip",
    replacement: "fallow",
  },
  { matches: (name) => baseName(name) === ".jscpd.json", tool: "jscpd", replacement: "fallow" },
  {
    matches: (name) =>
      isRcFile(name, ".eslintrc") ||
      baseName(name) === ".eslintignore" ||
      isConfigFile(name, "eslint.config", SCRIPT_EXTENSIONS),
    tool: "ESLint",
    replacement: "`lint` in vite.config.ts, run with `vp check`",
  },
  {
    matches: (name) =>
      isRcFile(name, ".prettierrc") ||
      baseName(name) === ".prettierignore" ||
      isConfigFile(name, "prettier.config", SCRIPT_EXTENSIONS),
    tool: "Prettier",
    replacement: "`fmt` in vite.config.ts, run with `vp check`",
  },
  {
    matches: (name) =>
      isConfigFile(name, "jest.config", new Set([JSON_EXTENSION, ...SCRIPT_EXTENSIONS])),
    tool: "Jest",
    replacement: "`test` in vite.config.ts, run with `vp test`",
  },
  {
    matches: (name) => WRANGLER_FILES.has(baseName(name)),
    tool: "wrangler",
    replacement: ALCHEMY,
  },
  { matches: isPulumiFile, tool: "Pulumi", replacement: ALCHEMY },
  {
    matches: (name) => TERRAFORM_EXTENSIONS.has(extname(name)),
    tool: "Terraform",
    replacement: ALCHEMY,
  },
  {
    matches: (name) => baseName(name) === "skills-lock.json",
    tool: "the skills CLI",
    replacement: "the `skills` section of vite.config.ts, installed by `msch --prepare`",
  },
  {
    matches: (name) => hasDirPair(name, ".claude", "rules"),
    tool: ".claude/rules",
    replacement: "the root AGENTS.md and agent skills",
  },
  {
    matches: isFallowPlugin,
    tool: "the plugin files of fallow",
    replacement: "the code that loads each file and package by its name",
  },
];

const problemFor = ({ name, file }: Listed): Option.Option<Problem> =>
  pipe(
    REPLACED,
    Arr.findFirst(({ matches }) => matches(name)),
    Option.map(({ tool, replacement }) => ({
      file,
      line: FILE_START,
      column: FILE_START,
      rule: RULE,
      message: `belongs to ${tool}, which this repository replaced with ${replacement}. Move what is still needed there and delete this file.`,
    })),
  );

/** @internal */
export const checkReplacedTools = Effect.fn(function* checkReplacedTools(root: string) {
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
