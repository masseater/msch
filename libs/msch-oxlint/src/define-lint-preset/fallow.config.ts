import { SCRIPT_EXTENSIONS, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import {
  checkerInputs,
  generated,
  modTypes,
  SELF_NAME,
  vendored,
  WORKSPACE_GROUP,
  WORKSPACE_GROUPS,
} from "@r_masseater/msch-vocabulary";
import { mergeValue, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { hasExtension } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import {
  Array as Arr,
  Boolean as Bool,
  Equal,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/** @hime5 msch.fallow.preset-config */
export type FallowConfig = Readonly<Record<string, unknown>>;

/** @hime5 msch.fallow-config.sinks */
const SINKS: readonly string[] = [
  "angular-trusted-html",
  "cleartext-transport",
  "code-injection",
  "command-injection",
  "dangerous-html",
  "deprecated-cipher",
  "dom-document-write",
  "dynamic-module-load",
  "dynamic-regex",
  "electron-unsafe-webpreferences",
  "hardcoded-secret",
  "header-injection",
  "insecure-cookie",
  "insecure-randomness",
  "insecure-temp-file",
  "jquery-html",
  "jwt-alg-none",
  "jwt-verify-missing-algorithms",
  "llm-call-injection",
  "mass-assignment",
  "mysql-multiple-statements",
  "nextjs-open-redirect",
  "nosql-injection",
  "open-redirect",
  "path-traversal",
  "permissive-cors",
  "postmessage-wildcard-origin",
  "prototype-pollution",
  "redos-regex",
  "resource-amplification",
  "route-send-file",
  "secret-pii-log",
  "secret-to-network",
  "sql-injection",
  "ssrf",
  "ssti",
  "template-escape-bypass",
  "tls-validation-disabled",
  "unsafe-buffer-alloc",
  "unsafe-deserialization",
  "weak-crypto",
  "webview-injection",
  "world-writable-permission",
  "xpath-injection",
  "xxe",
  "zip-slip",
];

/** @hime5 msch.fallow-config.duplication-threshold */
const DUPLICATION_THRESHOLD = 1;

/** @hime5 msch.fallow-config.plugin-files */
const PLUGIN_FILES = ["plugins/*/hooks/generated/**", "**/skills/*/assets/**"];

/** @hime5 msch.fallow-config.markup-extensions */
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

/** @hime5 msch.fallow-config.preset */
const PRESET = {
  production: true,
  dynamicallyLoaded: ["**/*.d.*.ts"],
  usedClassMembers: [{ implements: "TestSequencer", members: ["shard", "sort"] }],
  typeAware: { enabled: true, require: "complete", apiEntryPoints: [VITE_CONFIG_FILE] },
  ignoreExportsUsedInFile: true,
  keepExportTags: ["public"],
  failOnParseError: true,
  audit: { gate: "all" },
  security: { candidates: [...SINKS, "server-leaks"] },
  flags: {
    sdkPatterns: [
      { function: "getBooleanValue", nameArg: 0, provider: "OpenFeature" },
      { function: "getStringValue", nameArg: 0, provider: "OpenFeature" },
      { function: "getNumberValue", nameArg: 0, provider: "OpenFeature" },
      { function: "getObjectValue", nameArg: 0, provider: "OpenFeature" },
      { function: "getBooleanDetails", nameArg: 0, provider: "OpenFeature" },
      { function: "getStringDetails", nameArg: 0, provider: "OpenFeature" },
      { function: "getNumberDetails", nameArg: 0, provider: "OpenFeature" },
      { function: "getObjectDetails", nameArg: 0, provider: "OpenFeature" },
      { function: "getBoolean", nameArg: 0, provider: "OpenFeature (Effect service)" },
    ],
  },
  framework: [
    {
      name: "vite-plus",
      enablers: ["vite-plus"],
      entryPoints: [VITE_CONFIG_FILE],
      toolingDependencies: ["publint"],
    },
    {
      name: "alchemy",
      enablers: ["alchemy"],
      entryPoints: ["alchemy.*.ts", "*.worker.ts"],
      toolingDependencies: ["alchemy"],
    },
    {
      name: "shared-actions",
      detection: { type: "fileExists", pattern: ".github/shared-actions/*/action.yml" },
      entryPointRole: "runtime",
      entryPoints: [".github/shared-actions/*/*.ts"],
    },
    { name: "better-auth-cli", enablers: ["auth"], entryPoints: ["auth.config.ts"] },
    { name: "drizzle-configs", enablers: ["drizzle-kit"], entryPoints: ["drizzle.*.config.ts"] },
    {
      name: "remotion-entry",
      enablers: ["@remotion/cli"],
      entryPointRole: "runtime",
      entryPoints: ["src/index.{ts,tsx}"],
    },
    {
      name: "msch",
      enablers: [SELF_NAME],
      toolingDependencies: [
        "@commitlint/config-conventional",
        "@textlint-ja/textlint-rule-preset-ai-writing",
        "fallow",
        "textlint-rule-preset-ja-technical-writing",
      ],
    },
    {
      name: "plover",
      enablers: ["@r_masseater/plover"],
      entryPointRole: "runtime",
      entryPoints: ["src/**/*.server.ts"],
      alwaysUsed: ["src/generated/plover.ts", "src/styles.css"],
    },
    {
      name: "agent-effect-plugins",
      enablers: ["@r_masseater/agent-effect-plugins"],
      entryPoints: ["plugin.ts"],
    },
    {
      name: "agent-effect-plugins-tests",
      enablers: ["@r_masseater/agent-effect-plugins"],
      entryPointRole: "test",
      entryPoints: ["**/*.test.ts"],
    },
    {
      name: "oxlint-plugin-decision",
      enablers: [SELF_NAME],
      entryPoints: ["decision-rules.ts"],
    },
    {
      name: "skills",
      enablers: ["skills"],
      configPatterns: ["skills-lock.json"],
      toolingDependencies: ["skills"],
    },
    {
      name: "tanstack-intent",
      enablers: ["@tanstack/intent"],
      configPatterns: [".intent/hooks/*.mjs"],
      toolingDependencies: ["@tanstack/intent"],
    },
  ],
  rules: {
    "unused-file": "error",
    "unused-export": "error",
    "unused-type": "error",
    "private-type-leak": "off",
    "deprecated-export-in-use": "error",
    "unused-dependency": "error",
    "unused-dev-dependency": "error",
    "unused-optional-dependency": "error",
    "unused-enum-member": "error",
    "unused-class-member": "error",
    "unused-store-member": "error",
    "unprovided-inject": "error",
    "unrendered-component": "error",
    "unused-component-prop": "error",
    "unused-component-emit": "error",
    "unused-component-input": "error",
    "unused-component-output": "error",
    "unused-svelte-event": "error",
    "unused-server-action": "error",
    "unused-load-data-key": "error",
    "prop-drilling": "error",
    "thin-wrapper": "error",
    "duplicate-prop-shape": "error",
    "css-token-drift": "error",
    "css-duplicate-block": "error",
    "css-selector-complexity": "error",
    "css-dead-surface": "error",
    "css-broken-reference": "error",
    "high-cyclomatic-complexity": "error",
    "high-cognitive-complexity": "error",
    "high-crap-score": "error",
    "long-file": "error",
    "unresolved-import": "error",
    "unlisted-dependency": "error",
    "duplicate-export": "error",
    "type-only-dependency": "error",
    "test-only-dependency": "error",
    "dev-dependency-in-production": "error",
    "circular-dependency": "error",
    "re-export-cycle": "error",
    "boundary-violation": "error",
    "feature-flag": "error",
    "stale-suppression": "error",
    "missing-suppression-reason": "error",
    "unused-catalog-entry": "error",
    "empty-catalog-group": "error",
    "unresolved-catalog-reference": "error",
    "unused-dependency-override": "error",
    "misconfigured-dependency-override": "error",
    "server-leaks": "error",
    ...Rec.fromIterableWith(SINKS, (sink) => [sink, "error"]),
    "policy-violation": "error",
    "invalid-client-export": "error",
    "mixed-client-server-barrel": "error",
    "misplaced-directive": "error",
    "route-collision": "error",
    "dynamic-segment-name-conflict": "error",
  },
};

/** @hime5 msch.fallow-config.tests-zone */
const TESTS = { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] };

type WorkspaceGroup = (typeof WORKSPACE_GROUPS)[number];

/** @hime5 msch.fallow-config.allowed-imports */
const ALLOWED: Readonly<Record<WorkspaceGroup, readonly WorkspaceGroup[]>> = {
  apps: [WORKSPACE_GROUP.libs, WORKSPACE_GROUP.infra],
  libs: [],
  tools: [WORKSPACE_GROUP.libs],
  infra: [WORKSPACE_GROUP.libs],
  plugins: [WORKSPACE_GROUP.libs],
};

/** @hime5 msch.fallow-config.separate-groups */
const SEPARATE: readonly string[] = ["apps", "tools", "infra", "plugins"];

/** @hime5 msch.fallow-config.zone */
type Zone = Readonly<{
  name: string;
  patterns: readonly string[];
  autoDiscover?: readonly string[];
}>;

/** @hime5 msch.fallow-config.import-rule */
type ImportRule = Readonly<{ from: WorkspaceGroup; allow: readonly WorkspaceGroup[] }>;

/** @hime5 msch.fallow-config.boundaries */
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

/** @hime5 msch.fallow-config.override */
type Override = Readonly<{
  files: readonly string[];
  rules: Readonly<{ "unused-enum-member": "off" }>;
}>;

/** @hime5 msch.fallow-config.exclusions */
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

const exclusionsIn = (files: readonly string[]): Exclusions => {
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

export const fallowOf = (files: readonly string[], owns: readonly FallowConfig[]): FallowConfig =>
  Arr.reduce<FallowConfig, FallowConfig>([exclusionsIn(files), ...owns], PRESET, (merged, own) =>
    Rec.union(merged, own, mergeValue),
  );

/** @hime5 msch.fallow-config.rules */
const RULES = "rules";

/** @hime5 msch.fallow-config.writable */
const WRITABLE: readonly string[] = [RULES, "bannedDependencies", "rulePacks"];

/** @hime5 msch.fallow-config.reached-by */
const REACHED_BY =
  "Make what loads the file name it, and msch and fallow find it: a static import, new URL(path, import.meta.url), import.meta.resolve, package.json bin and exports, the config of the tool that reads it, or the main of the Alchemy resource that deploys it. Delete what nothing names.";

/** @hime5 msch.fallow-config.used-by */
const USED_BY =
  "Import the package, resolve it with import.meta.resolve, or run its command from a task or a script of the package that declares it, and msch counts it as used. Remove the dependency when none of them fits.";

/** @hime5 msch.fallow-config.decided */
const DECIDED = "msch decides it for every repository, so delete it here; change it in msch.";

/** @hime5 msch.fallow-config.fixes */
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

/** @hime5 msch.fallow-config.refusal */
export interface FallowRefusal {
  readonly path: string;
  readonly fix: string;
}

const ruleRefusals = (rules: unknown): readonly FallowRefusal[] =>
  pipe(
    Rec.toEntries(sectionOf(rules)),
    Arr.flatMap(([name, severity]) => {
      const path = `${RULES}["${name}"]`;
      if (severity !== "error") {
        return [{ path, fix: "Fix what the rule reports, or fix the rule in msch." }];
      }
      if (Equal.equals(Rec.get<string, unknown>(PRESET.rules, name), Option.some("error"))) {
        return [{ path, fix: "msch already sets it to error, so delete it." }];
      }
      return [];
    }),
  );

/** @internal */
export const refusalsOf = (own: FallowConfig): readonly FallowRefusal[] => [
  ...pipe(
    Rec.keys(own),
    Arr.filter((key) => !Arr.contains(WRITABLE, key)),
    Arr.map((path) => ({
      path,
      fix: pipe(
        Rec.get(FIXES, path),
        Option.getOrElse(() => DECIDED),
      ),
    })),
  ),
  ...ruleRefusals(own[RULES]),
];
