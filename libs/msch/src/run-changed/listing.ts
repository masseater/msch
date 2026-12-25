import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 msch.listing.entry-separator */
const ENTRY_SEPARATOR = "\0";

/** @hime5 msch.listing.name-separator */
const NAME_SEPARATOR = "\t";

/** @hime5 msch.listing.field-separator */
const FIELD_SEPARATOR = " ";

/** @hime5 msch.listing.tracked-args */
const TRACKED_ARGS = ["ls-files", "-z", "--stage"];

/** @hime5 msch.listing.untracked-args */
const UNTRACKED_ARGS = [
  "ls-files",
  "-z",
  "--others",
  "--exclude-standard",
  `--exclude=${NODE_MODULES_DIRECTORY}/`,
];

/** @hime5 msch.listing.executable-mode */
const EXECUTABLE = "100755";

/** @hime5 msch.listing.submodule-mode */
const SUBMODULE = "160000";

/** @hime5 msch.listing.unmarked */
const UNMARKED = "";

/** @hime5 msch.listing.listed */
export type Listed = readonly [file: string, mark: string];

const byFile = Order.mapInput(Order.String, ([file]: Listed) => file);

const linesOf = (text: string): readonly string[] =>
  pipe(Str.split(text, ENTRY_SEPARATOR), Arr.filter(Str.isNonEmpty));

const markOf = (fields: string): string => {
  const [mode, object = UNMARKED] = Str.split(fields, FIELD_SEPARATOR);
  if (mode === SUBMODULE) {
    return object;
  }
  if (mode === EXECUTABLE) {
    return mode;
  }
  return UNMARKED;
};

const trackedIn = (line: string): Listed => {
  const [fields, ...name] = Str.split(line, NAME_SEPARATOR);
  return [Arr.join(name, NAME_SEPARATOR), markOf(fields)];
};

const untrackedIn = (file: string): Listed => [file, UNMARKED];

export const listingOf = Effect.fn(function* listingOf(root: string) {
  const files = yield* RepositoryFiles;
  const texts = yield* Effect.all(
    [files.gitOutput(root, TRACKED_ARGS), files.gitOutput(root, UNTRACKED_ARGS)],
    { concurrency: "unbounded" },
  );
  return Option.map(Option.all(texts), ([tracked, untracked]) => {
    const marks = Rec.fromEntries([
      ...pipe(linesOf(tracked), Arr.map(trackedIn)),
      ...pipe(linesOf(untracked), Arr.map(untrackedIn)),
    ]);
    return Arr.sort(Rec.toEntries(marks), byFile) satisfies readonly Listed[];
  });
});
