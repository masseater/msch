import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Rule that keeps Effect diagnostics from being reported twice.
 * @hime5 msch.effect-diagnostics.rule
 */
const RULE: RuleName = "effect-diagnostics-once";

/**
 * TypeScript plugin that reports Effect diagnostics during the type check.
 * @hime5 msch.effect-diagnostics.plugin
 */
const PLUGIN = "@effect/language-service";

/**
 * Selects every tsconfig file in the repository.
 * @hime5 msch.effect-diagnostics.config-pathspec
 */
const CONFIG_PATHSPEC = ":(glob)**/tsconfig*.json";

/**
 * Leaves out vendored and generated files, which the repository does not own.
 * @hime5 msch.effect-diagnostics.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/**
 * Offset of a finding placed at the start of a file.
 * @hime5 msch.effect-diagnostics.start
 */
const START = 0;

/** Shape of one TypeScript plugin entry. */
const Plugin = Schema.Struct({
  name: Schema.optional(Schema.String),
  diagnostics: Schema.optional(Schema.Unknown),
});

/** Shape of the TypeScript plugin list. */
const Plugins = Schema.Array(Plugin);

/** Shape of compiler options, read only for the plugins. */
const CompilerOptions = Schema.Struct({ plugins: Schema.optional(Plugins) });

/** Shape of a tsconfig file, read only for its plugins. */
const Config = Schema.Struct({ compilerOptions: Schema.optional(CompilerOptions) });

/** Reads the plugins of a tsconfig file. */
const decodeConfig = Schema.decodeUnknownOption(Schema.fromJsonString(Config));

/**
 * Explains that the lint rules already report the Effect diagnostics, so the plugin should not.
 * @hime5 msch.effect-diagnostics.message
 */
const MESSAGE = `The \`${PLUGIN}\` plugin reports the Effect diagnostics during the type check, and the \`effecttsgo\` lint rules that msch enables report the same ones again. Set \`"diagnostics": false\` on the plugin so that each finding is reported once, by the lint rules, with the severity msch sets.`;

/** Tells whether a plugin entry is the Effect plugin with its diagnostics left on. */
const reportsDiagnostics = (plugin: typeof Plugin.Type): boolean =>
  plugin.name === PLUGIN && plugin.diagnostics !== false;

/** Reports a tsconfig file whose Effect plugin still reports diagnostics. */
const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    decodeConfig(source),
    Option.flatMap(({ compilerOptions }) => Option.fromUndefinedOr(compilerOptions)),
    Option.flatMap(({ plugins }) => Option.fromUndefinedOr(plugins)),
    Option.filter(Arr.some(reportsDiagnostics)),
    Option.map((): Problem => ({
      file: entry.file,
      ...positionOf(source)(
        pipe(
          Str.indexOf(`"${PLUGIN}"`)(source),
          Option.getOrElse(() => START),
        ),
      ),
      rule: RULE,
      message: MESSAGE,
    })),
    Option.toArray,
  );

/**
 * Finds tsconfig files that would report Effect diagnostics a second time.
 * @internal
 */
export const checkEffectDiagnostics = Effect.fn("checkEffectDiagnostics")(
  function* checkEffectDiagnostics(root: string) {
    const files = yield* RepositoryFiles;
    const configs = yield* files.matchingFiles(root, [CONFIG_PATHSPEC, ...EXCLUDED]);
    return yield* scanText(
      pipe(
        configs,
        Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
      ),
      problemsIn,
    );
  },
);
