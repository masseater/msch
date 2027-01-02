import { layer } from "@effect/vitest";
import { exempt } from "@r_masseater/msch-vocabulary";
import { matcher } from "@r_masseater/quinvaro/glob";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { definePreset } from "@r_masseater/vpa-presets";
import { Array as Arr, Effect, FileSystem, Option, Record as Rec, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";
import { expect } from "vite-plus/test";

import { composedConfig } from "./composed-config.ts";
import type { RepositoryFacts } from "./repository-presets/index.ts";

/** @hime5 msch.test.composed-config.workspace-settings */
type WorkspaceSettings = Option.Option.Value<RepositoryFacts["workspace"]>;

/** @hime5 msch.test.composed-config.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.composed-config.workspace */
const WORKSPACE: WorkspaceSettings = {
  lint: {
    oracles: ["libs/kit"],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: ["apps/web/src/app/worker.ts"],
    siteEntries: ["apps/docs/src/app/entry.server.ts"],
    launchedEntries: [],
    alchemyRuntimeClasses: ["apps/web/src/cache.worker.ts"],
    mods: ["plugins/a/hooks/**/*.{ts,tsx}"],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  packagedPlugins: [],
  crates: [],
  ignoredDirectories: [],
  testProjects: [{ root: "apps/web", test: { name: "apps/web" } }],
  tasks: { verify: [], test: [], native: [] },
  ploverPlugin: Option.none(),
  indexSkill: Option.none(),
  files: ["libs/kit/src/index.ts", "libs/kit/src/generated/table.ts"],
  fallow: [],
};

/** @hime5 msch.test.composed-config.facts */
const FACTS: RepositoryFacts = {
  workspace: Option.some(WORKSPACE),
  peers: Option.some({ "@r_masseater/kit": ["@opentelemetry/api"] }),
  usesCargo: true,
  run: Option.some({
    cache: { scripts: true, tasks: true },
    tasks: { verify: { command: [], dependsOn: [] } },
  }),
};

const builtWith = (
  given: UserConfig,
  keys: Option.Option<readonly string[]> = Option.none(),
): ReturnType<typeof composedConfig> => composedConfig({ ...FACTS, given, keys });

const settingAt = ({ lint = {} }: UserConfig, file: string, rule: string): unknown =>
  pipe(
    lint.overrides ?? [],
    Arr.filter(
      ({ files, excludeFiles = [] }) => matcher(files)(file) && !matcher(excludeFiles)(file),
    ),
    Arr.map(({ rules = {} }) => rules),
    Arr.prepend(lint.rules ?? {}),
    Arr.map((rules) => Rec.get<string, unknown>(rules, rule)),
    Arr.getSomes,
    Arr.last,
    Option.getOrElse(() => "unset"),
  );

/** @hime5 msch.test.composed-config.source */
const SOURCE = "libs/kit/src/port.ts";

/** @hime5 msch.test.composed-config.test */
const TEST = "libs/kit/src/port.test.ts";

/** @hime5 msch.test.composed-config.config */
const CONFIG = "libs/kit/vite.config.ts";

const maxLines = (max: number): unknown => [
  "error",
  { max, skipComments: true, skipBlankLines: true },
];

/** @hime5 msch.test.composed-config.source-lines */
const SOURCE_LINES = 500;

/** @hime5 msch.test.composed-config.test-lines */
const TEST_LINES = 1500;

/** @hime5 msch.test.composed-config.settings */
const SETTINGS: readonly (readonly [rule: string, file: string, setting: unknown])[] = [
  ["effecttsgo/missing-pipeable-signature", SOURCE, "off"],
  ["effecttsgo/catch-to-ignore", SOURCE, "off"],
  ["effecttsgo/catch-to-or-else-succeed", SOURCE, "off"],
  ["effecttsgo/effect-fn-opportunity", SOURCE, "off"],
  ["msch-lint/selective-error-recovery", SOURCE, "error"],
  ["msch-lint/selective-error-recovery", TEST, "error"],
  ["msch-lint/effect-gen-in-fn", TEST, "error"],
  ["msch-lint/no-type-erasure", SOURCE, "error"],
  ["msch-lint/no-type-erasure", TEST, "off"],
  ["msch-lint/no-boilerplate-regex", SOURCE, "error"],
  ["stack/no-silent-fallback", SOURCE, "error"],
  ["stack/no-silent-fallback", TEST, "unset"],
  ["stack/read-structure-not-pattern", SOURCE, "error"],
  ["stack/no-legacy-support", SOURCE, "error"],
  ["msch-lint/plain-function-is-pure", "apps/web/src/routes/index.tsx", "error"],
  ["msch-lint/plain-function-is-pure", TEST, "unset"],
  ["msch-lint/plain-function-is-pure", "libs/kit/src/port.test.fixture.ts", "unset"],
  ["msch-lint/plain-function-is-pure", ".github/shared-actions/setup/index.ts", "off"],
  ["eslint/max-lines", SOURCE, maxLines(SOURCE_LINES)],
  ["eslint/max-lines", TEST, maxLines(TEST_LINES)],
  ["eslint/max-lines", CONFIG, "off"],
  ["import/no-default-export", SOURCE, "error"],
  ["import/no-default-export", "libs/kit/src/index.ts", "off"],
  ["import/no-default-export", "apps/web/src/app/worker.ts", "off"],
  ["import/no-default-export", "apps/docs/src/app/entry.server.ts", "off"],
  ["import/no-default-export", "apps/web/src/cache.worker.ts", "off"],
  ["msch-lint/get-or-insert", SOURCE, "error"],
  ["msch-lint/get-or-insert", "plugins/a/hooks/start.ts", "off"],
  ["import/no-relative-parent-imports", "plugins/a/hooks/output/trim.ts", "off"],
  ["import/no-relative-parent-imports", "plugins/b/hooks/output/trim.ts", "unset"],
  ["import/no-relative-parent-imports", SOURCE, "unset"],
  ["msch-oracle/probe-form", SOURCE, "error"],
  ["msch-oracle/no-boundary-in-oracle-test", TEST, "error"],
  ["msch-oracle/require-boundary-witness", "libs/kit/src/port.boundary.test.ts", "error"],
  ["msch-oracle/no-boundary-in-oracle-test", "apps/web/src/port.test.ts", "unset"],
];

const setsRule = Effect.fn(function* setsRule([rule, file, setting]: (typeof SETTINGS)[number]) {
  const config = yield* builtWith({});

  expect(settingAt(config, file, rule)).toStrictEqual(setting);
});

const textOf = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const sectionsOf = (config: UserConfig): Readonly<Record<string, unknown>> => ({ ...config });

/** @hime5 msch.test.composed-config.composes-one-key */
const composesOneKey = Effect.gen(function* composesOneKey() {
  const everything = yield* builtWith({});
  const whole = sectionsOf(everything);
  const keys = Rec.keys(whole);
  const alone = yield* Effect.forEach(
    keys,
    (key) => builtWith({}, Option.some([key])).pipe(Effect.map((config) => [key, config] as const)),
    { concurrency: 1 },
  );

  for (const [key, config] of alone) {
    const expected = yield* textOf({ [key]: whole[key] });
    const text = yield* textOf(config);

    expect(Rec.keys(sectionsOf(config))).toStrictEqual([key]);
    expect(text).toBe(expected);
  }
});

/** @hime5 msch.test.composed-config.words */
const WORDS = definePreset({
  reason: "names that this repository writes",
  parts: { textlint: { filters: { allowlist: { allow: ["超かぐや姫!"] } } } },
});

/** @hime5 msch.test.composed-config.drafts */
const DRAFTS = definePreset({
  reason: "drafts are written in another style",
  parts: {
    textlint: {
      sources: [
        {
          files: ["drafts/**/*.md"],
          plugins: {},
          rules: {
            "preset-ja-technical-writing": {
              "no-mix-dearu-desumasu": { preferInBody: "ですます" },
            },
          },
        },
      ],
    },
  },
});

/** @hime5 msch.test.composed-config.keeps-own-text-rules */
const keepsOwnTextRules = Effect.gen(function* keepsOwnTextRules() {
  const { textlint = {} } = yield* builtWith({
    presets: { "local/words": WORDS, "local/drafts": DRAFTS },
  });
  const { filters, ignores, sources } = textlint;

  expect(ignores).toContain("drafts/**/*.md");
  expect(filters).toHaveProperty(["allowlist", "allow"]);
  expect(sources).toMatchObject([
    {
      filters: { "node-types": { nodeTypes: ["BlockQuote"] } },
      rules: {
        "preset-ja-technical-writing": {
          "sentence-length": { max: 120 },
          "no-mix-dearu-desumasu": { preferInBody: "ですます", preferInList: "である" },
        },
      },
    },
  ]);
});

/** @hime5 msch.test.composed-config.keeps-each-text-rule */
const keepsEachTextRule = Effect.gen(function* keepsEachTextRule() {
  const { textlint = {} } = yield* builtWith({});
  const rulesIn = pipe(
    textlint.presets ?? {},
    Rec.map(({ rules }) => Rec.values(rules)),
  );

  expect(rulesIn).toHaveProperty(["preset-ja-technical-writing"]);
  expect(pipe(rulesIn, Rec.map(Arr.dedupe))).toStrictEqual(rulesIn);
});

/** @hime5 msch.test.composed-config.keeps-own-values */
const keepsOwnValues = Effect.gen(function* keepsOwnValues() {
  const config = yield* builtWith({
    base: "/docs/",
    lint: { ignorePatterns: ["old/**"] },
    y8: { ignores: ["old/**"] },
    test: { projects: [{ test: { name: "actions", sequence: { groupOrder: 9 } } }] },
    gitHooks: { "pre-commit": ["vp exec own"] },
  });
  const { gitHooks = {}, y8 } = yield* builtWith({});

  expect(config).toMatchObject({
    base: "/docs/",
    lint: { ignorePatterns: [...exempt, "old/**"] },
    fmt: { ignorePatterns: exempt },
    y8: { ignores: ["old/**"], extends: [y8] },
    gitHooks: { "pre-commit": [...(gitHooks["pre-commit"] ?? []), "vp exec own"] },
    test: {
      projects: [
        { root: "apps/web", test: { name: "apps/web", sequence: { groupOrder: 0 } } },
        { test: { name: "actions", sequence: { groupOrder: 1 } } },
      ],
    },
  });
});

/** @hime5 msch.test.composed-config.lints-plover */
const lintsPloverSources = Effect.gen(function* lintsPloverSources() {
  const files = yield* FileSystem.FileSystem;
  const directory = yield* files.makeTempDirectoryScoped();
  const plugin = `${directory}/plugin.mjs`;
  yield* files.writeFileString(plugin, "export default { rules: { gate: {} } };\n");
  const { lint = {} } = yield* composedConfig({
    ...FACTS,
    workspace: Option.some({ ...WORKSPACE, ploverPlugin: Option.some(plugin) }),
    given: {},
    keys: Option.none(),
  });

  expect(lint.jsPlugins).toContainEqual({ name: "plover", specifier: plugin });
  expect(lint.rules).toMatchObject({ "plover/gate": "error" });
}).pipe(Effect.scoped);

layer(nodeServicesLayer)("composedConfig", (it) => {
  it.effect(
    "lints the sources with the rules of the plover that an app installed",
    () => lintsPloverSources,
    TIMEOUT,
  );

  it.effect.each(SETTINGS)("sets %s in %s", setsRule, TIMEOUT);

  it.effect(
    "composes a key alone as it composes it with the others",
    () => composesOneKey,
    TIMEOUT,
  );

  it.effect("keeps each rule of the textlint presets apart", () => keepsEachTextRule, TIMEOUT);

  it.effect("keeps what a repository adds", () => keepsOwnValues, TIMEOUT);

  it.effect(
    "keeps the rules that a repository adds for its texts",
    () => keepsOwnTextRules,
    TIMEOUT,
  );
});
