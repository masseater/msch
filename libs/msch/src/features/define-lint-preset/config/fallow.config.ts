import {
  Array as Arr,
  Boolean as Bool,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/**
 * Settings object in the shape of a fallow configuration file, kept open so presets and repository
 * additions can carry any key fallow reads.
 */
export type FallowConfig = Readonly<Record<string, unknown>>;

/**
 * Baseline fallow settings every repository starts from: entry points, type-aware analysis, the
 * security categories it audits and the framework rules it raises as errors.
 * @hime5 msch.fallow-config.preset
 */
const PRESET: FallowConfig = {
  entry: ["*/*/bin/*.ts"],
  dynamicallyLoaded: ["**/*.d.*.ts"],
  typeAware: { enabled: true, require: "complete" },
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
  duplicates: { threshold: 1 },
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
      toolingDependencies: ["oxlint-tsgolint"],
    },
    {
      name: "alchemy",
      enablers: ["alchemy"],
      entryPoints: ["alchemy.*.ts"],
      toolingDependencies: ["alchemy"],
    },
    {
      name: "vite-plus-adopt",
      enablers: ["@r_masseater/msch"],
      toolingDependencies: [
        "@commitlint/config-conventional",
        "@textlint-ja/textlint-rule-preset-ai-writing",
        "fallow",
        "textlint-rule-preset-ja-technical-writing",
      ],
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
    "private-type-leaks": "error",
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

/** Tells a plain object apart from an array, so merging recurses only into nested settings maps. */
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isReadonlyObject(value) && !Arr.isArray(value);

/**
 * Combines a preset setting with a repository's own: lists are concatenated, nested maps merge key
 * by key and anything else takes the repository's value.
 */
const mergeValue = (base: unknown, own: unknown): unknown => {
  if (Arr.isArray(base) && Arr.isArray(own)) {
    return [...base, ...own];
  }
  if (isRecord(base) && isRecord(own)) {
    return Rec.union(base, own, mergeValue);
  }
  return own;
};

/**
 * Boundary zone covering test files, listed first so tests may import across every other zone.
 * @hime5 msch.fallow-config.tests-zone
 */
const TESTS = { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] };

/**
 * Which top-level workspace groups each group may import from, such as apps reaching libs and infra
 * but libs reaching nothing.
 * @hime5 msch.fallow-config.allowed-imports
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  apps: ["libs", "infra"],
  libs: [],
  tools: ["libs"],
  infra: ["libs"],
  plugins: [],
};

/**
 * Workspace groups whose members are told apart as their own zones, so one app or tool cannot
 * import another.
 * @hime5 msch.fallow-config.separate-groups
 */
const SEPARATE: readonly string[] = ["apps", "tools", "infra", "plugins"];

/**
 * Builds the fallow zone for a workspace group, discovering one zone per member for the groups kept
 * separate.
 */
const zoneOf = (group: string): Readonly<Record<string, unknown>> => ({
  name: group,
  patterns: [`${group}/**`],
  ...Bool.match(Arr.contains(SEPARATE, group), {
    onTrue: () => ({ autoDiscover: [group] }),
    onFalse: () => ({}),
  }),
});

/** Top-level directory of a workspace path, such as libs for libs/msch. */
const groupOf = (directory: string): string => Arr.headNonEmpty(Str.split(directory, "/"));

/**
 * Derives fallow's import boundary zones and rules from the workspace directories a repository
 * actually has, leaving out groups it lacks.
 */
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

/**
 * Final fallow configuration: the preset with each repository-supplied addition merged on top in
 * order.
 */
export const fallowOf = (owns: readonly FallowConfig[]): FallowConfig =>
  Arr.reduce(owns, PRESET, (merged, own) => Rec.union(merged, own, mergeValue));
