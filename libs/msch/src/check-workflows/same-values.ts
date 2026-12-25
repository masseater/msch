import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { parse } from "vite-plus";
import { parse as parseYaml } from "yaml";

import { ownerOffsets } from "#/check-owner-names/index.ts";
import { repositoryOrigin } from "#/repository-origin.ts";
import { positionOf } from "#/text-position.ts";

import { configValuesIn, sameValue } from "./config-values.ts";
import type { ConfigValue } from "./config-values.ts";
import { callsIn, targetOf } from "./served-inputs.ts";
import type { Call } from "./served-inputs.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.same-values.input-rule */
const INPUT_RULE: RuleName = "same-input";

/** @hime5 msch.same-values.option-rule */
const OPTION_RULE: RuleName = "same-option";

/** @hime5 msch.same-values.own-prefix */
const OWN_PREFIX = "$/";

/** @hime5 msch.same-values.expression */
const EXPRESSION = "${{";

/** @hime5 msch.same-values.config-file */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.same-values.least-calls */
const LEAST = 2;

/** @hime5 msch.same-values.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.same-values.placed-call */
interface PlacedCall {
  readonly file: string;
  readonly source: string;
  readonly call: Call;
}

/** @hime5 msch.same-values.placed-value */
interface PlacedValue {
  readonly file: string;
  readonly source: string;
  readonly value: ConfigValue;
}

const isShared = (call: Call): boolean => call.pinned || Str.startsWith(OWN_PREFIX)(call.uses);

const scalarOf = (text: string): string => String(parseYaml(text));

const callsOf = Effect.fn(function* callsOf(checkout: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(checkout);
  const read = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((name) => Option.isSome(targetOf(name))),
    ),
    (name) => {
      const file = files.join(checkout, name);
      return files.readFile(file).pipe(Effect.map(Option.map((source) => ({ file, source }))));
    },
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    Arr.getSomes(read),
    Arr.flatMap(({ file, source }) =>
      pipe(
        callsIn(source),
        Arr.filter(isShared),
        Arr.map((call): PlacedCall => ({ file, source, call })),
      ),
    ),
  );
});

const inputProblems = (target: string, calls: readonly PlacedCall[]): readonly Problem[] => {
  const names = pipe(
    calls,
    Arr.flatMap(({ call }) => Rec.keys(call.inputs)),
    Arr.dedupe,
  );
  return pipe(
    names,
    Arr.flatMap((name) => {
      const given = pipe(
        calls,
        Arr.map(({ call }) => Rec.get(call.inputs, name)),
      );
      const values = Arr.getSomes(given);
      const same =
        calls.length >= LEAST &&
        values.length === calls.length &&
        !pipe(values, Arr.some(Str.includes(EXPRESSION))) &&
        sameValue(pipe(values, Arr.map(scalarOf)));
      return pipe(
        Arr.head(calls),
        Option.filter(() => same),
        Option.map(({ file, source, call }): Problem => ({
          file,
          ...positionOf(source)(call.at),
          rule: INPUT_RULE,
          message: `Every one of the ${calls.length} calls of ${target} passes ${name}: ${pipe(
            Arr.head(values),
            Option.getOrElse(() => ""),
          )}. Write the value where ${target} reads the input, then remove the input and pass it in no call.`,
        })),
        Option.toArray,
      );
    }),
  );
};

const configValuesOf = Effect.fn(function* configValuesOf(checkout: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(checkout, CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const parsed = yield* Effect.promise(() => parse(file, text.value, { lang: "ts" }));
  return pipe(
    configValuesIn(parsed.program),
    Arr.map((value): PlacedValue => ({ file, source: text.value, value })),
  );
});

const encodeJson = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const namesOwner =
  (owners: readonly string[]) =>
  ({ value }: PlacedValue): boolean => {
    const source = Option.getOrElse(encodeJson(value.value), () => "");
    return pipe(
      owners,
      Arr.some((owner) => Arr.isReadonlyArrayNonEmpty(ownerOffsets({ owner, scopes: [], source }))),
    );
  };

const ownersOf = Effect.fn(function* ownersOf(checkouts: readonly string[]) {
  const origins = yield* Effect.forEach(checkouts, repositoryOrigin, {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.getSomes(origins),
    Arr.map(({ owner }) => owner),
    Arr.dedupe,
  );
});

const optionProblems = (repositories: number, values: readonly PlacedValue[]): readonly Problem[] =>
  pipe(
    values,
    Arr.groupBy(({ value }) => value.path),
    Rec.toEntries,
    Arr.flatMap(([path, found]) =>
      pipe(
        Arr.head(found),
        Option.filter(
          () =>
            repositories >= LEAST &&
            found.length === repositories &&
            sameValue(
              pipe(
                found,
                Arr.map(({ value }) => value.value),
              ),
            ),
        ),
        Option.map(({ file, source, value }): Problem => ({
          file,
          ...positionOf(source)(value.start),
          rule: OPTION_RULE,
          message: `Every one of the ${repositories} repositories that call defineConfig sets ${path} to the same value. Make it msch's default and remove it from them.`,
        })),
        Option.toArray,
      ),
    ),
  );

/** @internal */
export const checkSameValues = Effect.fn(function* checkSameValues(checkouts: readonly string[]) {
  const calls = yield* Effect.forEach(checkouts, callsOf, { concurrency: READ_CONCURRENCY });
  const configs = yield* Effect.forEach(checkouts, configValuesOf, {
    concurrency: READ_CONCURRENCY,
  });
  const owners = yield* ownersOf(checkouts);
  const inputs = pipe(
    Arr.flatten(calls),
    Arr.groupBy(({ call }) => call.target),
    Rec.toEntries,
    Arr.flatMap(([target, found]) => inputProblems(target, found)),
  );
  const configured = pipe(configs, Arr.filter(Arr.isReadonlyArrayNonEmpty));
  const isMovable = Predicate.not(namesOwner(owners));
  const movable = pipe(Arr.flatten(configured), Arr.filter(isMovable));
  return [...inputs, ...optionProblems(configured.length, movable)];
});
