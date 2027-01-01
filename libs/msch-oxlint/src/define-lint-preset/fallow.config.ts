import {
  checkerInputs,
  generated,
  modTypes,
  SELF_NAME,
  vendored,
  WORKSPACE_GROUPS,
} from "@r_masseater/msch-vocabulary";
import {
  addsNothing,
  isPlainRecord,
  listOf,
  mergeValue,
  sectionOf,
} from "@r_masseater/msch-workspace/merge-value";
import {
  Array as Arr,
  Boolean as Bool,
  Equal,
  Option,
  Record as Rec,
  String as Str,
  Struct,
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

/** @hime5 msch.fallow-config.plugin-files */
const PLUGIN_FILES = ["plugins/*/hooks/generated/**", "**/skills/*/assets/**"];

/** @hime5 msch.fallow-config.preset */
const PRESET = {
  production: true,
  entry: ["bin/*.ts", "*/*/bin/*.ts"],
  dynamicallyLoaded: ["**/*.d.*.ts"],
  ignoreDependencies: ["@effect/language-service", "claude-code"],
  ignorePatterns: [...vendored, ...checkerInputs, ...modTypes, ...PLUGIN_FILES],
  ignoreExports: pipe(
    generated,
    Arr.map((file) => ({ file, exports: ["*"] })),
  ),
  overrides: [{ files: generated, rules: { "unused-enum-member": "off" } }],
  health: { ignore: generated },
  typeAware: { enabled: true, require: "complete", apiEntryPoints: ["vite.config.ts"] },
  ignoreExportsUsedInFile: true,
  keepExportTags: ["public"],
  failOnParseError: true,
  audit: { gate: "all" },
  security: { candidates: [...SINKS, "server-leaks"] },
  duplication: { threshold: 1, ignore: [...generated, "**/vite.config.ts"] },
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
      entryPoints: ["vite.config.ts"],
      toolingDependencies: ["publint"],
    },
    {
      name: "alchemy",
      enablers: ["alchemy"],
      entryPoints: ["alchemy.*.ts"],
      toolingDependencies: ["alchemy"],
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
  apps: ["libs", "infra"],
  libs: [],
  tools: ["libs"],
  infra: ["libs"],
  plugins: ["libs"],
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

export const fallowOf = (owns: readonly FallowConfig[]): FallowConfig =>
  Arr.reduce<FallowConfig, FallowConfig>(owns, PRESET, (merged, own) =>
    Rec.union(merged, own, mergeValue),
  );

/** @hime5 msch.fallow-config.repeat */
export interface FallowRepeat {
  readonly path: string;
  readonly value: unknown;
}

/** @hime5 msch.fallow-config.framework-lists */
const FRAMEWORK_LISTS: readonly string[] = [
  "enablers",
  "entryPoints",
  "alwaysUsed",
  "toolingDependencies",
];

/** @hime5 msch.fallow-config.separately-compared */
const SEPARATELY_COMPARED = ["framework", "boundaries", "overrides"] as const;

const fieldOf = (config: unknown, key: string): unknown =>
  pipe(
    Option.liftPredicate(config, isPlainRecord),
    Option.flatMap((found) => Option.fromNullishOr(found[key])),
    Option.getOrUndefined,
  );

const containsEqual = (values: readonly unknown[], value: unknown): boolean =>
  pipe(
    values,
    Arr.some((found) => Equal.equals(found, value)),
  );

const repeatsIn =
  (path: readonly string[]) =>
  (base: unknown, own: unknown): readonly FallowRepeat[] => {
    if (Arr.isArray(own)) {
      return pipe(
        own,
        Arr.filter((value) => containsEqual(listOf(base), value)),
        Arr.map((value) => ({ path: Arr.join(path, "."), value })),
      );
    }
    if (isPlainRecord(own)) {
      return pipe(
        Rec.toEntries(own),
        Arr.flatMap(([key, value]) => repeatsIn([...path, key])(fieldOf(base, key), value)),
      );
    }
    return pipe(
      Option.toArray(Option.fromUndefinedOr(base)),
      Arr.filter((value) => Equal.equals(value, own)),
      Arr.map((value) => ({ path: Arr.join(path, "."), value })),
    );
  };

const frameworkListOf = (base: FallowConfig, key: string): readonly unknown[] =>
  pipe(
    listOf(base["framework"]),
    Arr.flatMap((framework) => listOf(fieldOf(framework, key))),
  );

const repeatedIn =
  (base: FallowConfig, same: Option.Option<unknown>, key: string) =>
  (value: unknown): boolean =>
    Option.match(same, {
      onNone: () => key === "entryPoints" && containsEqual(frameworkListOf(base, key), value),
      onSome: (found) => containsEqual(listOf(fieldOf(found, key)), value),
    });

const frameworkRepeatsOf =
  (base: FallowConfig) =>
  (framework: unknown): readonly FallowRepeat[] => {
    const name = fieldOf(framework, "name");
    const same = pipe(
      listOf(base["framework"]),
      Arr.findFirst((found) => Equal.equals(fieldOf(found, "name"), name)),
    );
    return pipe(
      FRAMEWORK_LISTS,
      Arr.flatMap((key) =>
        pipe(
          listOf(fieldOf(framework, key)),
          Arr.filter(repeatedIn(base, same, key)),
          Arr.map((value) => ({ path: `framework.${String(name)}.${key}`, value })),
        ),
      ),
    );
  };

const frameworkRepeats = (base: FallowConfig, own: FallowConfig): readonly FallowRepeat[] =>
  pipe(listOf(own["framework"]), Arr.flatMap(frameworkRepeatsOf(base)));

const zoneNamesOf = (config: unknown): readonly unknown[] =>
  pipe(
    fieldOf(config, "boundaries"),
    (boundaries) => listOf(fieldOf(boundaries, "zones")),
    Arr.map((zone) => fieldOf(zone, "name")),
  );

const zoneRepeats = (base: FallowConfig, own: FallowConfig): readonly FallowRepeat[] =>
  pipe(
    zoneNamesOf(own),
    Arr.filter((name) => containsEqual(zoneNamesOf(base), name)),
    Arr.map((value) => ({ path: "boundaries.zones", value })),
  );

const toolingRepeats = (base: FallowConfig, own: FallowConfig): readonly FallowRepeat[] =>
  pipe(
    listOf(own["ignoreDependencies"]),
    Arr.filter((name) => containsEqual(frameworkListOf(base, "toolingDependencies"), name)),
    Arr.map((value) => ({ path: "ignoreDependencies", value })),
  );

const covers =
  (own: unknown) =>
  (base: unknown): boolean =>
    addsNothing(base, own);

const overrideRepeats = (base: FallowConfig, own: FallowConfig): readonly FallowRepeat[] =>
  pipe(
    listOf(own["overrides"]),
    Arr.filter((value) => pipe(listOf(base["overrides"]), Arr.some(covers(value)))),
    Arr.map((value) => ({ path: "overrides", value })),
  );

const ownRepeats =
  (base: FallowConfig) =>
  (own: FallowConfig): readonly FallowRepeat[] => {
    const ownBoundaries = sectionOf(fieldOf(own, "boundaries"));
    return Arr.flatten([
      repeatsIn([])(Struct.omit(base, SEPARATELY_COMPARED), Struct.omit(own, SEPARATELY_COMPARED)),
      repeatsIn(["boundaries"])(fieldOf(base, "boundaries"), Struct.omit(ownBoundaries, ["zones"])),
      frameworkRepeats(base, own),
      zoneRepeats(base, own),
      toolingRepeats(base, own),
      overrideRepeats(base, own),
    ]);
  };

/** @internal */
export const repeatsOf = (
  derived: readonly FallowConfig[],
  owns: readonly FallowConfig[],
): readonly FallowRepeat[] => {
  const base = fallowOf(derived);
  return pipe(owns, Arr.flatMap(ownRepeats(base)));
};
