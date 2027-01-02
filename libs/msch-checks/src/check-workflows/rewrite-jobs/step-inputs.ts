import { Array as Arr, Boolean as Bool, Option, pipe } from "effect";
import { isMap, isScalar } from "yaml";
import type { Pair, YAMLMap } from "yaml";

import { actionPath, isActionsUse, pinned } from "#/check-workflows/shared-actions.ts";
import { lineStart, scalarText, usesOf } from "#/check-workflows/yaml-nodes.ts";
import type { Edit } from "#/check-workflows/yaml-nodes.ts";

import { endOf } from "./node-range.ts";

/** @hime5 msch.step-inputs.step */
const STEP = 1;

/** @hime5 msch.step-inputs.alone */
const ALONE = 1;

/** @hime5 msch.step-inputs.token-input */
const TOKEN_INPUT = "github-token";

/** @hime5 msch.step-inputs.local-telemetry */
const LOCAL_TELEMETRY_USES = new Set([
  "./.github/actions/telemetry-files",
  "$/.github/actions/telemetry-files",
]);

/** @hime5 msch.step-inputs.telemetry-files */
const TELEMETRY_FILES = "telemetry-files";

/** @hime5 msch.step-inputs.target */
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
  Arr.get(owner.items, owner.items.indexOf(pair) + STEP);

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
          Bool.match(inputs.items.length === ALONE, {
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
      Option.filter((map) => isActionsUse(usesOf(map))),
      Option.flatMap(tokenTarget),
      Option.flatMap(removalOf(source)),
    );

/** @internal */
export const telemetryEdit = (step: unknown): Option.Option<Edit> =>
  pipe(
    Option.liftPredicate(step, isMap),
    Option.filter((map) => LOCAL_TELEMETRY_USES.has(usesOf(map))),
    Option.flatMap((map) =>
      pipe(
        pairNamed(map, "uses"),
        Option.flatMap(({ value }) => Option.liftPredicate(value, isScalar)),
        Option.flatMapNullishOr(({ range }) => range),
        Option.map(([start, end]) => ({
          start,
          end,
          text: pinned(actionPath(TELEMETRY_FILES)),
        })),
      ),
    ),
  );
