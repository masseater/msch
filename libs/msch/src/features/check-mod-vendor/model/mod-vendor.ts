import {
  Array as Arr,
  Effect,
  Number as Num,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { modDirectories, pluginsIn } from "#/entities/workspace/index.ts";
import type { Plugin } from "#/entities/workspace/index.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { vendorFiles } from "./vendor-build.ts";
import { importedNames, vendorPackageOf } from "./vendor-imports.ts";

const RULE: RuleName = "mod-vendor";
const VENDOR = "vendor";
const SOURCE_FILE = /\.[cm]?[jt]sx?$/u;
const RELATIVE = /^\.\.?\//u;
const FILE_LIMIT = 1_048_576;
const TOTAL_LIMIT = 8_388_608;
const CONCURRENCY = 4;
const EMPTY = "";

const problemFor = problemInFile(RULE);

type Files = Readonly<Record<string, string>>;
type Wanted = Readonly<Record<string, readonly string[]>>;

interface Mod {
  readonly vendor: string;
  readonly sources: readonly string[];
  readonly from: string;
  readonly root: string;
}

const isModSource =
  (directory: string) =>
  (file: string): boolean =>
    Str.startsWith(directory)(file) &&
    !Str.startsWith(`${directory}${VENDOR}/`)(file) &&
    SOURCE_FILE.test(file);

const sourcesOf = (
  plugin: Plugin,
  directory: string,
  join: (...segments: readonly string[]) => string,
): readonly string[] =>
  pipe(
    plugin.files,
    Arr.filter(isModSource(directory)),
    Arr.map((file) => join(plugin.directory, file)),
  );

const modsOf = Effect.fn("modsOf")(function* modsOf(root: string, plugin: Plugin) {
  const files = yield* RepositoryFiles;
  const directories = yield* modDirectories(plugin.directory);
  const modOf = (directory: string): Mod => ({
    vendor: files.join(plugin.directory, directory, VENDOR),
    sources: sourcesOf(plugin, directory, files.join),
    from: plugin.directory,
    root,
  });
  return pipe(directories, Arr.map(modOf));
});

const wantedIn = Effect.fn("wantedIn")(function* wantedIn(mod: Mod, file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(file);
  const declarations = source.pipe(
    Option.getOrElse(() => EMPTY),
    importedNames,
  );
  const directory = files.dirname(file);
  const packagesOf = (specifier: string): readonly string[] =>
    vendorPackageOf(mod.vendor, files.join(directory, specifier));
  return pipe(
    declarations,
    Arr.filter(({ specifier }) => RELATIVE.test(specifier)),
    Arr.flatMap(({ specifier, names }) =>
      pipe(
        packagesOf(specifier),
        Arr.map((name) => [name, names] as const),
      ),
    ),
  );
});

const wantedOf = Effect.fn("wantedOf")(function* wantedOf(mod: Mod) {
  const found = yield* Effect.forEach(mod.sources, (file) => wantedIn(mod, file), {
    concurrency: CONCURRENCY,
  });
  return pipe(
    Arr.flatten(found),
    Arr.groupBy(([name]) => name),
    Rec.map(Arr.flatMap(([, names]) => names)),
  ) satisfies Wanted;
});

const expectedOf = Effect.fn("expectedOf")(function* expectedOf(mod: Mod, wanted: Wanted) {
  const built = yield* Effect.forEach(
    Rec.toEntries(wanted),
    ([name, names]) => vendorFiles({ name, names, from: mod.from, root: mod.root }),
    { concurrency: 1 },
  );
  return pipe(built, Arr.flatMap(Rec.toEntries), Rec.fromEntries) satisfies Files;
});

const currentOf = Effect.fn("currentOf")(function* currentOf(mod: Mod) {
  const files = yield* RepositoryFiles;
  const entries = yield* files.walkDirectory(mod.vendor);
  const read = yield* Effect.forEach(
    entries,
    (name) =>
      files
        .readFile(files.join(mod.vendor, name))
        .pipe(Effect.map(Option.map((text) => [name, text] as const))),
    { concurrency: CONCURRENCY },
  );
  return Rec.fromEntries(Arr.getSomes(read));
});

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

const fileProblems = (mod: Mod, sizes: Readonly<Record<string, number>>): readonly Problem[] =>
  pipe(
    Rec.toEntries(sizes),
    Arr.filter(([, size]) => size > FILE_LIMIT),
    Arr.map(([name]) =>
      problemFor(
        mod.vendor,
        `${name} is over ${FILE_LIMIT} bytes, and Claude Code does not read a file of a mod that large. Import fewer names from the vendor entry.`,
      ),
    ),
  );

const totalProblems = (mod: Mod, sizes: Readonly<Record<string, number>>): readonly Problem[] =>
  pipe(
    Num.sumAll(Rec.values(sizes)),
    Option.liftPredicate((total) => total > TOTAL_LIMIT),
    Option.map((total) =>
      problemFor(
        mod.vendor,
        `The vendored files take ${total} bytes, over the ${TOTAL_LIMIT} bytes Claude Code reads for one mod.`,
      ),
    ),
    Option.toArray,
  );

const sizeProblems = (mod: Mod, expected: Files): readonly Problem[] => {
  const sizes = pipe(expected, Rec.map(byteLength));
  return [...fileProblems(mod, sizes), ...totalProblems(mod, sizes)];
};

const sameFiles = (current: Files, expected: Files): boolean =>
  Rec.size(current) === Rec.size(expected) &&
  pipe(
    Rec.toEntries(expected),
    Arr.every(([name, text]) => Option.contains(Rec.get(current, name), text)),
  );

const rewrite = Effect.fn("rewrite")(function* rewrite(mod: Mod, current: Files, expected: Files) {
  const files = yield* RepositoryFiles;
  const stale = pipe(
    Rec.keys(current),
    Arr.filter((name) => !Rec.has(expected, name)),
  );
  yield* Effect.forEach(stale, (name) => files.removeFile(files.join(mod.vendor, name)), {
    concurrency: CONCURRENCY,
    discard: true,
  });
  yield* Effect.forEach(
    Rec.toEntries(expected),
    ([name, text]) => files.writeFile(files.join(mod.vendor, name), text),
    { concurrency: CONCURRENCY, discard: true },
  );
});

const REWRITTEN =
  "A mod imports packages only as files of its own, so msch bundles the names the mod imports from vendor/<package>.js out of the installed package, unminified. msch rewrote the vendor directory; commit the result.";

const syncMod = Effect.fn("syncMod")(function* syncMod(mod: Mod) {
  const wanted = yield* wantedOf(mod);
  const expected = yield* expectedOf(mod, wanted);
  const current = yield* currentOf(mod);
  const sized = sizeProblems(mod, expected);
  if (sameFiles(current, expected)) {
    return sized;
  }
  yield* rewrite(mod, current, expected);
  return [problemFor(mod.vendor, REWRITTEN), ...sized];
});

const failedBundle =
  (mod: Mod) =>
  (detail: string): readonly Problem[] => [
    problemFor(mod.vendor, `The vendor directory could not be bundled. ${detail}`),
  ];

const checkMod = Effect.fn("checkMod")(function* checkMod(mod: Mod) {
  return yield* syncMod(mod).pipe(Effect.orElseSucceed(failedBundle(mod)));
});

/** @internal */
export const checkModVendor = Effect.fn("checkModVendor")(function* checkModVendor(root: string) {
  const plugins = yield* pluginsIn(root);
  const mods = yield* Effect.forEach(plugins, (plugin) => modsOf(root, plugin), {
    concurrency: CONCURRENCY,
  });
  const found = yield* Effect.forEach(Arr.flatten(mods), checkMod, { concurrency: CONCURRENCY });
  return Arr.flatten(found);
});
