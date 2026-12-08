import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { WORKSPACE_SECTIONS, cargoDeviations, workspaceDeviations } from "./deviation-entries.ts";
import type { Deviations } from "./deviation-entries.ts";

/** @hime5 msch.scattered-deviations.rule Rule reported for an upstream deviation written outside the root files that hold them. */
const RULE: RuleName = "upstream-deviation-place";

/** @hime5 msch.scattered-deviations.nested-workspace Path ending of a pnpm workspace file below the root, where deviations are not read. */
const NESTED_WORKSPACE = "/pnpm-workspace.yaml";

/** @hime5 msch.scattered-deviations.nested-cargo Path ending of a Cargo manifest below the root, where patches are not read. */
const NESTED_CARGO = "/Cargo.toml";

/** @hime5 msch.scattered-deviations.cargo-config Matches a Cargo config file, which can also patch crates outside the root manifest. */
const CARGO_CONFIG = /(?:^|\/)\.cargo\/config(?:\.toml)?$/u;

/** @hime5 msch.scattered-deviations.manager-fields Top-level package.json fields that npm and Yarn read to force dependency versions. */
const MANAGER_FIELDS = ["overrides", "resolutions"] as const;

/** @hime5 msch.scattered-deviations.start Offset to report at when the deviating key cannot be found in the text. */
const START = 0;

/** @hime5 msch.scattered-deviations.place Explanation of where upstream deviations belong, appended to every problem of the rule. */
const PLACE =
  "Upstream deviations live only in the root pnpm-workspace.yaml (overrides, patchedDependencies, packageExtensions) and the root Cargo.toml ([patch]), each with an exit condition.";

interface Field {
  readonly name: string;
  readonly key: string;
}

const isManifest = (name: string): boolean =>
  name === PACKAGE_JSON_FILE || Str.endsWith(`/${PACKAGE_JSON_FILE}`)(name);

const keyIndex = (source: string, key: string): number =>
  Option.getOrElse(Str.indexOf(`"${key}"`)(source), () => START);

const fieldsIn = (source: string): readonly Field[] =>
  pipe(
    decodePackageJson(source),
    Option.match({
      onNone: (): readonly Field[] => [],
      onSome: (manifest) => {
        const pnpm = Option.getOrElse(Option.fromUndefinedOr(manifest.pnpm), () => ({}));
        const pnpmFields = pipe(
          WORKSPACE_SECTIONS,
          Arr.filter((key) => Rec.has(pnpm, key)),
          Arr.map((key) => ({ name: `pnpm.${key}`, key })),
        );
        const managerFields = pipe(
          MANAGER_FIELDS,
          Arr.filter((key) => Option.isSome(Option.fromUndefinedOr(manifest[key]))),
          Arr.map((key) => ({ name: key, key })),
        );
        return [...pnpmFields, ...managerFields];
      },
    }),
  );

const manifestProblems = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    fieldsIn(source),
    Arr.map(({ name, key }) =>
      problemAtIndex(RULE)(entry.file, source)(
        keyIndex(source, key),
        `${name} in package.json is not allowed. ${PLACE} Move it there.`,
      ),
    ),
  );

const firstEntryProblem = (
  entry: Listed,
  source: string,
  deviations: Deviations,
): readonly Problem[] =>
  pipe(
    Arr.head(deviations.entries),
    Option.map(({ index }) =>
      problemAtIndex(RULE)(entry.file, source)(
        index,
        `This file is not read for upstream deviations. ${PLACE}`,
      ),
    ),
    Option.toArray,
  );

const problemsIn = (entry: Listed, source: string): readonly Problem[] => {
  if (isManifest(entry.name)) {
    return manifestProblems(entry, source);
  }
  if (Str.endsWith(NESTED_WORKSPACE)(entry.name)) {
    return firstEntryProblem(entry, source, workspaceDeviations(source));
  }
  return firstEntryProblem(entry, source, cargoDeviations(source));
};

const isScanned = ({ name }: Listed): boolean =>
  isManifest(name) ||
  Str.endsWith(NESTED_WORKSPACE)(name) ||
  Str.endsWith(NESTED_CARGO)(name) ||
  CARGO_CONFIG.test(name);

/** @internal */
export const checkScatteredDeviations = Effect.fn("checkScatteredDeviations")(
  function* checkScatteredDeviations(root: string) {
    const listed = yield* listedFiles(root);
    return yield* scanText(pipe(listed, Arr.filter(isScanned)), problemsIn);
  },
);
