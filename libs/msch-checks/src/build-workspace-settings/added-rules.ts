import { MSCH_ORACLES } from "@r_masseater/msch-vocabulary";
import { literalSettings, prefixed, settingsInvalid } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import type { DummyRuleMap, OxlintOverride } from "vite-plus/lint";

export { NO_TASKS as EMPTY_TASKS } from "@r_masseater/msch-vocabulary";

type WorkspaceSource = Parameters<typeof literalSettings>[0]["source"];

type EnabledSeverity = Extract<NonNullable<DummyRuleMap[string]>, "error" | "deny">;

const isEnabledSeverity = (value: string): value is EnabledSeverity =>
  value === "error" || value === "deny";

/** @hime5 msch.added-rules.enabled */
const Enabled = Schema.String.pipe(Schema.refine(isEnabledSeverity));

/** @hime5 msch.added-rules.enabled-with-options */
const EnabledWithOptions = Schema.mutable(
  Schema.TupleWithRest(Schema.Tuple([Enabled]), [Schema.Unknown]),
);

/** @hime5 msch.added-rules.added-rule */
const AddedRule = Schema.Union([Enabled, EnabledWithOptions]);

/** @hime5 msch-checks.workspace-settings.added-rules */
export const AddedRules = Schema.Record(Schema.String, AddedRule);

/** @hime5 msch.workspace-settings.lint-path */
const MSCH_LINT: readonly [string, string] = ["msch", "lint"];

/** @hime5 msch.workspace-settings.names */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.workspace-settings.workspace-override */
const WorkspaceOverride = Schema.Struct({
  files: Schema.Array(Schema.String),
  excludeFiles: Names,
  rules: Schema.Record(Schema.String, Schema.Unknown),
});

/** @hime5 msch.workspace-settings.workspace-lint-settings */
const WorkspaceLintSettings = Schema.Struct({
  overrides: WorkspaceOverride.pipe(Schema.Array, Schema.optional),
});

const decodeRules = Schema.decodeUnknownEffect(AddedRules);

const overrideOf = Effect.fn(function* overrideOf(
  source: WorkspaceSource,
  override: typeof WorkspaceOverride.Type,
) {
  const { file, directory } = source;
  const rules = yield* decodeRules(override.rules).pipe(
    Effect.mapError((error) => settingsInvalid(file)(error.message)),
  );
  const files = pipe(override.files, Arr.map(prefixed(directory)));
  return pipe(
    Option.fromUndefinedOr(override.excludeFiles),
    Option.match({
      onNone: (): OxlintOverride => ({ files, rules }),
      onSome: (excluded): OxlintOverride => ({
        files,
        excludeFiles: pipe(excluded, Arr.map(prefixed(directory))),
        rules,
      }),
    }),
  );
});

/** @internal */
export const lintOf = Effect.fn(function* lintOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: MSCH_LINT,
    decode: Schema.decodeUnknownEffect(WorkspaceLintSettings, { onExcessProperty: "error" }),
  });
  const lint = Option.getOrElse(settings, (): typeof WorkspaceLintSettings.Type => ({}));
  const overrides: readonly OxlintOverride[] = yield* Effect.forEach(
    lint.overrides ?? [],
    (override) => overrideOf(source, override),
    { concurrency: 1 },
  );
  return { overrides };
});

/** @internal */
export const oraclesOf = Effect.fn(function* oraclesOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: MSCH_ORACLES,
    decode: Schema.decodeUnknownEffect(Schema.Literal(true)),
  });
  return Option.isSome(settings);
});
