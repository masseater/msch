import {
  Array as Arr,
  Boolean as Bool,
  Equal,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";

import { checkerInputs, generated, vendored } from "#/config/index.ts";
import { mergeValue } from "#/merge-value.ts";

/** @hime5 msch.fallow-config.fallow-config */
export type FallowConfig = Readonly<Record<string, unknown>>;

/** @hime5 msch.fallow-config.preset */
const PRESET: FallowConfig = {
  entry: ["bin/*.ts", "*/*/bin/*.ts"],
  dynamicallyLoaded: ["**/*.d.*.ts"],
  ignoreDependencies: ["@effect/language-service"],
  ignorePatterns: [...vendored, ...checkerInputs],
  ignoreExports: pipe(
    generated,
    Arr.map((file) => ({ file, exports: ["*"] })),
  ),
  overrides: [{ files: generated, rules: { "unused-enum-members": "off" } }],
  health: { ignore: generated },
  typeAware: { enabled: true, require: "complete", apiEntryPoints: ["vite.config.ts"] },
  ignoreExportsUsedInFile: true,
  failOnParseError: true,
  audit: { gate: "all" },
  security: {
    categories: {
      include: [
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
      ],
    },
  },
  duplicates: { threshold: 1, ignore: [...generated, "**/vite.config.ts"] },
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
      toolingDependencies: ["oxlint-tsgolint", "publint"],
    },
    {
      name: "alchemy",
      enablers: ["alchemy"],
      entryPoints: ["alchemy.*.ts"],
      toolingDependencies: ["alchemy"],
    },
    {
      name: "msch",
      enablers: ["@r_masseater/msch"],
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
      enablers: ["@r_masseater/msch"],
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
    "unused-files": "error",
    "unused-exports": "error",
    "unused-types": "error",
    "private-type-leaks": "off",
    "deprecated-exports-in-use": "error",
    "unused-dependencies": "error",
    "unused-dev-dependencies": "error",
    "unused-optional-dependencies": "error",
    "unused-enum-members": "error",
    "unused-class-members": "error",
    "unused-store-members": "error",
    "unprovided-injects": "error",
    "unrendered-components": "error",
    "unused-component-props": "error",
    "unused-component-emits": "error",
    "unused-component-inputs": "error",
    "unused-component-outputs": "error",
    "unused-svelte-events": "error",
    "unused-server-actions": "error",
    "unused-load-data-keys": "error",
    "prop-drilling": "error",
    "thin-wrapper": "error",
    "duplicate-prop-shape": "error",
    "css-token-drift": "error",
    "css-duplicate-block": "error",
    "css-selector-complexity": "error",
    "css-dead-surface": "error",
    "css-broken-reference": "error",
    "complexity-cyclomatic": "error",
    "complexity-cognitive": "error",
    "complexity-crap": "error",
    "unresolved-imports": "error",
    "unlisted-dependencies": "error",
    "duplicate-exports": "error",
    "type-only-dependencies": "error",
    "test-only-dependencies": "error",
    "dev-dependencies-in-production": "error",
    "circular-dependencies": "error",
    "re-export-cycle": "error",
    "boundary-violation": "error",
    "feature-flags": "error",
    "stale-suppressions": "error",
    "require-suppression-reason": "error",
    "unused-catalog-entries": "error",
    "empty-catalog-groups": "error",
    "unresolved-catalog-references": "error",
    "unused-dependency-overrides": "error",
    "misconfigured-dependency-overrides": "error",
    "security-client-server-leak": "error",
    "security-sink": "error",
    "policy-violation": "error",
    "invalid-client-export": "error",
    "mixed-client-server-barrel": "error",
    "misplaced-directive": "error",
    "route-collision": "error",
    "dynamic-segment-name-conflict": "error",
  },
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isReadonlyObject(value) && !Arr.isArray(value);

/** @hime5 msch.fallow-config.tests-zone */
const TESTS = { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] };

/** @hime5 msch.fallow-config.allowed-imports */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  apps: ["libs", "infra"],
  libs: [],
  tools: ["libs"],
  infra: ["libs"],
  plugins: [],
};

/** @hime5 msch.fallow-config.separate-groups */
const SEPARATE: readonly string[] = ["apps", "tools", "infra", "plugins"];

const zoneOf = (group: string): Readonly<Record<string, unknown>> => ({
  name: group,
  patterns: [`${group}/**`],
  ...Bool.match(Arr.contains(SEPARATE, group), {
    onTrue: () => ({ autoDiscover: [group] }),
    onFalse: () => ({}),
  }),
});

const groupOf = (directory: string): string => Arr.headNonEmpty(Str.split(directory, "/"));

export const boundariesOf = (directories: readonly string[]): FallowConfig => {
  const groups = pipe(
    directories,
    Arr.map(groupOf),
    Arr.filter((group) => Rec.has(ALLOWED, group)),
    Arr.dedupe,
  );
  const rule = (group: string): Readonly<Record<string, unknown>> => ({
    from: group,
    allow: pipe(
      ALLOWED[group] ?? [],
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
  Arr.reduce(owns, PRESET, (merged, own) => Rec.union(merged, own, mergeValue));

/** @hime5 msch.fallow-config.repeat */
export interface FallowRepeat {
  readonly path: string;
  readonly value: unknown;
}

/** @hime5 msch.fallow-config.framework-lists */
const FRAMEWORK_LISTS = ["enablers", "entryPoints", "alwaysUsed", "toolingDependencies"] as const;

const fieldOf = (config: unknown, key: string): unknown =>
  pipe(
    Option.liftPredicate(config, isRecord),
    Option.flatMap((found) => Option.fromNullishOr(found[key])),
    Option.getOrUndefined,
  );

const sectionOf = (value: unknown): FallowConfig =>
  pipe(
    Option.liftPredicate(value, isRecord),
    Option.getOrElse((): FallowConfig => ({})),
  );

const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(value, isList),
    Option.getOrElse((): readonly unknown[] => []),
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
    if (isRecord(own)) {
      return pipe(
        Rec.toEntries(own),
        Arr.flatMap(([key, value]) => repeatsIn([...path, key])(fieldOf(base, key), value)),
      );
    }
    return [];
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

const ownRepeats =
  (base: FallowConfig) =>
  (own: FallowConfig): readonly FallowRepeat[] => {
    const ownBoundaries = sectionOf(fieldOf(own, "boundaries"));
    return Arr.flatten([
      repeatsIn([])(
        Struct.omit(base, ["framework", "boundaries"]),
        Struct.omit(own, ["framework", "boundaries"]),
      ),
      repeatsIn(["boundaries"])(fieldOf(base, "boundaries"), Struct.omit(ownBoundaries, ["zones"])),
      frameworkRepeats(base, own),
      zoneRepeats(base, own),
      toolingRepeats(base, own),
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
