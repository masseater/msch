import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { linksIn } from "@r_masseater/y8";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";

import { filesIn, repacked, unpacked } from "./tarball.ts";

/** @hime5 msch.linked-files.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.linked-files.unpacked-to */
const UNPACKED_TO = "linked";

/** @hime5 msch.linked-files.file-protocol */
const FILE_PROTOCOL = "file:";

/** @hime5 msch.linked-files.above */
const ABOVE = "../";

/** @hime5 msch.linked-files.trees */
interface Trees {
  readonly workspace: string;
  readonly packed: string;
}

type Link = Effect.Success<ReturnType<typeof linksIn>>[number];

const isMarkdown = Str.endsWith(MARKDOWN_EXTENSION);

const textsOf = Effect.fn(function* textsOf(root: string, documents: readonly string[]) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.forEach(
    documents,
    (file) =>
      Effect.map(fileSystem.readFileString(path.join(root, file)), (text) => ({
        path: file,
        text,
      })),
    { concurrency: READ_CONCURRENCY },
  );
});

const fileUrlOf = (destination: string, from: URL): Option.Option<URL> =>
  pipe(
    Option.liftPredicate(destination, (text) => URL.canParse(text, from)),
    Option.map((text) => new URL(text, from)),
    Option.filter(({ protocol }) => protocol === FILE_PROTOCOL),
  );

const targetOf = Effect.fn(function* targetOf(root: string, { path: from, destination }: Link) {
  const path = yield* Path.Path;
  const base = yield* path.toFileUrl(path.join(root, from));
  const url = fileUrlOf(destination, base);
  if (Option.isNone(url)) {
    return Option.none<string>();
  }
  return yield* path.fromFileUrl(url.value).pipe(
    Effect.map((target) => path.relative(root, target)),
    Effect.option,
  );
});

const linkedFrom = Effect.fn(function* linkedFrom(root: string, documents: readonly string[]) {
  const texts = yield* textsOf(root, documents);
  const links = yield* linksIn(texts);
  const targets = yield* Effect.forEach(links, (link) => targetOf(root, link), {
    concurrency: "unbounded",
  });
  return pipe(
    Arr.getSomes(targets),
    Arr.filter((target) => Str.isNonEmpty(target) && !Str.startsWith(ABOVE)(target)),
    Arr.dedupe,
  );
});

const isFile = Effect.fn(function* isFile(file: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.stat(file).pipe(
    Effect.map(({ type }) => type === "File"),
    Effect.catchReasons("PlatformError", {
      BadResource: () => Effect.succeed(false),
      NotFound: () => Effect.succeed(false),
    }),
  );
});

const copyMissing = Effect.fn(function* copyMissing({ workspace, packed }: Trees, file: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = path.join(workspace, file);
  const target = path.join(packed, file);
  if ((yield* fileSystem.exists(target)) || !(yield* isFile(source))) {
    return Option.none<string>();
  }
  yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
  yield* fileSystem.copyFile(source, target);
  return Option.some(file);
});

type Linking = ReturnType<typeof linkedFrom>;

const addLinked = Effect.fn(function* addDocuments(
  trees: Trees,
  documents: readonly string[],
): Effect.fn.Return<readonly string[], Effect.Error<Linking>, Effect.Services<Linking>> {
  const linked = yield* linkedFrom(trees.packed, documents);
  const copied = yield* Effect.forEach(linked, (file) => copyMissing(trees, file), {
    concurrency: READ_CONCURRENCY,
  });
  const files = Arr.getSomes(copied);
  const following = pipe(files, Arr.filter(isMarkdown));
  if (Arr.isReadonlyArrayEmpty(following)) {
    return files;
  }
  const more = yield* addLinked(trees, following);
  return [...files, ...more];
});

/** @internal */
export const shipLinkedFiles = Effect.fn(function* shipLinkedFiles(
  workspace: string,
  tarball: string,
  temporary: string,
) {
  const path = yield* Path.Path;
  const unpackedTo = path.join(temporary, UNPACKED_TO);
  const packed = yield* unpacked(tarball, unpackedTo);
  const shipped = yield* filesIn(tarball);
  const added = yield* addLinked({ workspace, packed }, pipe(shipped, Arr.filter(isMarkdown)));
  if (Arr.isReadonlyArrayNonEmpty(added)) {
    yield* repacked(tarball, unpackedTo);
  }
});
