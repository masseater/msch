import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { WORKSPACE_SECTIONS } from "@r_masseater/msch-vocabulary";
import { listedFiles, scanText } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { baseName, parent } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { cargoDeviations, workspaceDeviations } from "./deviation-entries.ts";
import type { Deviations } from "./deviation-entries.ts";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.scattered-deviations.rule */
const RULE: RuleName = "upstream-deviation-place";

/** @hime5 msch.scattered-deviations.nested-workspace */
const NESTED_WORKSPACE = "/pnpm-workspace.yaml";

/** @hime5 msch.scattered-deviations.nested-cargo */
const NESTED_CARGO = "/Cargo.toml";

/** @hime5 msch.scattered-deviations.cargo-config */
const CARGO_CONFIG_NAMES = new Set(["config", "config.toml"]);

const isCargoConfig = (name: string): boolean =>
  baseName(parent(name)) === ".cargo" && CARGO_CONFIG_NAMES.has(baseName(name));

type Manifest = Option.Option.Value<ReturnType<typeof decodePackageJson>>;
type ManagerField = Extract<keyof Manifest, "overrides" | "resolutions">;

/** @hime5 msch.scattered-deviations.manager-fields */
const MANAGER_FIELDS: readonly ManagerField[] = ["overrides", "resolutions"];

/** @hime5 msch.scattered-deviations.start */
const START = 0;

/** @hime5 msch.scattered-deviations.place */
const PLACE =
  "Upstream deviations live only in the root pnpm-workspace.yaml (overrides, patchedDependencies, packageExtensions) and the root Cargo.toml ([patch]), each with an exit condition.";

/** @hime5 msch.scattered-deviations.field */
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
  if (Str.endsWith(NESTED_WORKSPACE)(entry.name)) {
    return firstEntryProblem(entry, source, workspaceDeviations(source));
  }
  if (isManifest(entry.name)) {
    return manifestProblems(entry, source);
  }
  return firstEntryProblem(entry, source, cargoDeviations(source));
};

const isScanned = ({ name }: Listed): boolean =>
  isManifest(name) ||
  Str.endsWith(NESTED_WORKSPACE)(name) ||
  Str.endsWith(NESTED_CARGO)(name) ||
  isCargoConfig(name);

/** @internal */
export const checkScatteredDeviations = Effect.fn(function* checkScatteredDeviations(root: string) {
  const listed = yield* listedFiles(root);
  return yield* scanText(pipe(listed, Arr.filter(isScanned)), problemsIn);
});
