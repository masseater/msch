import { SCRIPT_EXTENSIONS, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import {
  checkerInputs,
  generated,
  modTypes,
  vendored,
  WORKSPACE_GROUP,
  WORKSPACE_GROUPS,
} from "@r_masseater/msch-vocabulary";
import { hasExtension } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import {
  Array as Arr,
  Boolean as Bool,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/** @hime5 msch.fallow.preset-config */
export type FallowConfig = Readonly<Record<string, unknown>>;

/** @hime5 msch.dead-code.duplication-threshold */
const DUPLICATION_THRESHOLD = 1;

/** @hime5 msch.dead-code.plugin-files */
const PLUGIN_FILES = ["plugins/*/hooks/generated/**", "**/skills/*/assets/**"];

/** @hime5 msch.dead-code.markup-extensions */
const MARKUP_EXTENSIONS: readonly string[] = [
  ".astro",
  ".css",
  ".gjs",
  ".gql",
  ".graphql",
  ".gts",
  ".html",
  ".less",
  ".mdx",
  ".sass",
  ".scss",
  ".svelte",
  ".vue",
];

const isParsed = hasExtension([...SCRIPT_EXTENSIONS, ...MARKUP_EXTENSIONS]);

const matchingAny =
  (files: readonly string[]) =>
  (glob: string): boolean =>
    pipe(files, Arr.some(matcher([glob])));

/** @hime5 msch.dead-code.tests-zone */
const TESTS = { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] };

type WorkspaceGroup = (typeof WORKSPACE_GROUPS)[number];

/** @hime5 msch.dead-code.allowed-imports */
const ALLOWED: Readonly<Record<WorkspaceGroup, readonly WorkspaceGroup[]>> = {
  apps: [WORKSPACE_GROUP.libs, WORKSPACE_GROUP.infra],
  libs: [],
  tools: [WORKSPACE_GROUP.libs],
  infra: [WORKSPACE_GROUP.libs],
  plugins: [WORKSPACE_GROUP.libs],
};

/** @hime5 msch.dead-code.separate-groups */
const SEPARATE: readonly string[] = ["apps", "tools", "infra", "plugins"];

/** @hime5 msch.dead-code.zone */
type Zone = Readonly<{
  name: string;
  patterns: readonly string[];
  autoDiscover?: readonly string[];
}>;

/** @hime5 msch.dead-code.import-rule */
type ImportRule = Readonly<{ from: WorkspaceGroup; allow: readonly WorkspaceGroup[] }>;

/** @hime5 msch.dead-code.boundaries */
type Boundaries = Readonly<{
  boundaries?: Readonly<{ zones: readonly Zone[]; rules: readonly ImportRule[] }>;
}>;

const zoneOf = (group: string): Zone => ({
  name: group,
  patterns: [`${group}/**`],
  ...Bool.match(Arr.contains(SEPARATE, group), {
    onTrue: () => ({ autoDiscover: [group] }),
    onFalse: () => ({}),
  }),
});

const isWorkspaceGroup = (group: string): group is WorkspaceGroup =>
  Arr.contains<string>(WORKSPACE_GROUPS, group);

const groupOf = (directory: string): string => Arr.headNonEmpty(Str.split(directory, "/"));

export const boundariesOf = (directories: readonly string[]): Boundaries => {
  const groups = pipe(directories, Arr.map(groupOf), Arr.filter(isWorkspaceGroup), Arr.dedupe);
  const rule = (group: WorkspaceGroup): ImportRule => ({
    from: group,
    allow: pipe(
      ALLOWED[group],
      Arr.filter((allowed) => Arr.contains(groups, allowed)),
    ),
  });
  if (!Arr.isReadonlyArrayNonEmpty(groups)) {
    return {};
  }
  return {
    boundaries: {
      zones: [TESTS, ...pipe(groups, Arr.map(zoneOf))],
      rules: pipe(groups, Arr.map(rule)),
    },
  };
};

/** @hime5 msch.dead-code.override */
type Override = Readonly<{
  files: readonly string[];
  rules: Readonly<{ "unused-enum-member": "off" }>;
}>;

/** @hime5 msch.dead-code.exclusions */
type Exclusions = Readonly<{
  ignoreDependencies: readonly string[];
  ignorePatterns: readonly string[];
  ignoreExports: readonly Readonly<{ file: string; exports: readonly string[] }>[];
  overrides: readonly Override[];
  health: Readonly<{ ignore: readonly string[] }>;
  duplication: Readonly<{ threshold: number; ignore: readonly string[] }>;
}>;

const claudeModuleOf = (files: readonly string[]): readonly string[] =>
  pipe(
    modTypes,
    Arr.filter(matchingAny(files)),
    Arr.map(() => "claude-code"),
    Arr.dedupe,
  );

const overridesOf = (files: readonly string[]): readonly Override[] =>
  Bool.match(Arr.isReadonlyArrayNonEmpty(files), {
    onTrue: () => [{ files, rules: { "unused-enum-member": "off" } }],
    onFalse: () => [],
  });

export const exclusionsIn = (files: readonly string[]): Exclusions => {
  const parsed = pipe(files, Arr.filter(isParsed));
  const ignorePatterns = pipe(
    [...vendored, ...checkerInputs, ...modTypes, ...PLUGIN_FILES],
    Arr.filter(matchingAny(parsed)),
  );
  const isIgnored = matcher(ignorePatterns);
  const analyzed = pipe(parsed, Arr.filter(Predicate.not(isIgnored)));
  const isAnalyzed = matchingAny(analyzed);
  const made = pipe(generated, Arr.filter(isAnalyzed));
  return {
    ignoreDependencies: ["@effect/language-service", ...claudeModuleOf(files)],
    ignorePatterns,
    ignoreExports: pipe(
      made,
      Arr.map((file) => ({ file, exports: ["*"] })),
    ),
    overrides: overridesOf(made),
    health: { ignore: made },
    duplication: {
      threshold: DUPLICATION_THRESHOLD,
      ignore: pipe([...generated, `**/${VITE_CONFIG_FILE}`], Arr.filter(isAnalyzed)),
    },
  };
};

/** @hime5 msch.dead-code.writable */
const WRITABLE: readonly string[] = ["rules", "bannedDependencies", "rulePacks"];

/** @hime5 msch.dead-code.reached-by */
const REACHED_BY =
  "Make what loads the file name it, and msch and fallow find it: a static import, new URL(path, import.meta.url), import.meta.resolve, package.json bin and exports, the config of the tool that reads it, or the main of the Alchemy resource that deploys it. Delete what nothing names.";

/** @hime5 msch.dead-code.used-by */
const USED_BY =
  "Import the package, resolve it with import.meta.resolve, run its command from a task or a script of the package that declares it, or start its file from a skill by its path in the node_modules of the plugin, and msch counts it as used. Remove the dependency when none of them fits.";

/** @hime5 msch.dead-code.decided */
const DECIDED = "msch decides it for every repository, so delete it here; change it in msch.";

/** @hime5 msch.dead-code.fixes */
const FIXES: Readonly<Record<string, string>> = {
  entry: REACHED_BY,
  supportEntry: REACHED_BY,
  dynamicallyLoaded: REACHED_BY,
  framework: REACHED_BY,
  ignoreExports: REACHED_BY,
  ignoreDependencies: USED_BY,
  ignorePatterns:
    "Delete the pattern and fix what fallow finds. Put copied code in an upstream/ directory and generated code in a generated/ directory, which msch leaves out.",
  usedClassMembers:
    "Call the members through the class or through a type derived from it, or delete them. When a library calls them in every repository, add the class to msch.",
  overrides: "Fix what the rule reports in those files instead of turning it off there.",
  duplication: "Move the repeated code into one function that both places call.",
  health: "Split the long or complex code that fallow reports.",
  boundaries: "Move the code that two workspaces share into libs/, which every group may import.",
};

/** @hime5 msch.dead-code.refusal */
export interface FallowRefusal {
  readonly path: string;
  readonly fix: string;
}

/** @internal */
export const refusalsOf = (own: FallowConfig): readonly FallowRefusal[] =>
  pipe(
    Rec.keys(own),
    Arr.filter((key) => !Arr.contains(WRITABLE, key)),
    Arr.map((path) => ({
      path,
      fix: pipe(
        Rec.get(FIXES, path),
        Option.getOrElse(() => DECIDED),
      ),
    })),
  );
