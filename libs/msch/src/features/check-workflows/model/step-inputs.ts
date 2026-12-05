import { Array as Arr, Boolean as Bool, Option, String as Str, pipe } from "effect";
import { isMap, isScalar } from "yaml";
import type { Pair, YAMLMap } from "yaml";

import { ACTIONS_USE, actionPath, pinned } from "./shared-actions.ts";
import { endOf, lineStart, scalarText, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

const NEXT = 1;
const TOKEN_INPUT = "github-token";
const LOCAL_TELEMETRY = /^(?:\$|\.)\/\.github\/actions\/telemetry-files$/u;
const TELEMETRY_FILES = "telemetry-files";
const USES_KEY_WIDTH = "uses: ".length;

interface Target {
  readonly pair: Pair;
  readonly owner: YAMLMap;
}

const pairNamed = (map: YAMLMap, name: string): Option.Option<Pair> =>
  Arr.findFirst(map.items, ({ key }) => scalarText(key) === name);

/** @internal */
export const keyStart = (source: string, pair: Pair): Option.Option<number> =>
  pipe(
    Option.liftPredicate(pair.key, isScalar),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([offset]) => lineStart({ source, offset })),
  );

const followingOf = ({ pair, owner }: Target): Option.Option<Pair> =>
  Arr.get(owner.items, owner.items.indexOf(pair) + NEXT);

const removalOf =
  (source: string) =>
  (target: Target): Option.Option<Edit> =>
    Option.map(keyStart(source, target.pair), (start) => ({
      start,
      end: pipe(
        followingOf(target),
        Option.flatMap((next) => keyStart(source, next)),
        Option.orElse(() => endOf(target.owner)),
        Option.getOrElse(() => source.length),
      ),
      text: "",
    }));

const tokenTarget = (step: YAMLMap): Option.Option<Target> =>
  Option.flatMap(pairNamed(step, "with"), (inputsPair) =>
    pipe(
      Option.liftPredicate(inputsPair.value, isMap),
      Option.flatMap((inputs) =>
        Option.map(pairNamed(inputs, TOKEN_INPUT), (token) =>
          Bool.match(inputs.items.length === NEXT, {
            onTrue: (): Target => ({ pair: inputsPair, owner: step }),
            onFalse: (): Target => ({ pair: token, owner: inputs }),
          }),
        ),
      ),
    ),
  );

/** @internal */
export const tokenEdit =
  (source: string) =>
  (step: unknown): Option.Option<Edit> =>
    pipe(
      Option.liftPredicate(step, isMap),
      Option.filter((map) => ACTIONS_USE.test(usesOf(map))),
      Option.flatMap(tokenTarget),
      Option.flatMap(removalOf(source)),
    );

const suffixInput = (source: string, start: number, step: YAMLMap): string =>
  Option.match(pairNamed(step, "with"), {
    onSome: () => "",
    onNone: () => {
      const width = start - lineStart({ source, offset: start }) - USES_KEY_WIDTH;
      const pad = pipe(" ", Str.repeat(width));
      return `\n${pad}with:\n${pad}  suffix: ""`;
    },
  });

/** @internal */
export const telemetryEdit =
  (source: string) =>
  (step: unknown): Option.Option<Edit> =>
    pipe(
      Option.liftPredicate(step, isMap),
      Option.filter((map) => LOCAL_TELEMETRY.test(usesOf(map))),
      Option.flatMap((map) =>
        pipe(
          pairNamed(map, "uses"),
          Option.flatMap(({ value }) => Option.liftPredicate(value, isScalar)),
          Option.flatMapNullishOr(({ range }) => range),
          Option.map(([start, end]) => ({
            start,
            end,
            text: `${pinned(actionPath(TELEMETRY_FILES))}${suffixInput(source, start, map)}`,
          })),
        ),
      ),
    );
