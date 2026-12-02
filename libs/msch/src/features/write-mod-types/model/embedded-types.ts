import { Buffer } from "node:buffer";
import { createZstdDecompress } from "node:zlib";

import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

const ZSTD_MAGIC = "KLUv/Q==";
const FRAME = Buffer.from(ZSTD_MAGIC, "base64");
const HEAD = "// Claude Code function hooks:";
const PROBE = 65_536;
const NOT_FOUND = -1;
const NEXT = 1;
const START = 0;

const decompressed = (bytes: Uint8Array, enough: number): Effect.Effect<string> =>
  Effect.callback<string>((resume) => {
    const stream = createZstdDecompress();
    const chunks: Buffer[] = [];
    let size = 0;
    const done = (): void => {
      resume(Effect.succeed(Buffer.concat(chunks).toString("utf8")));
    };
    stream.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= enough) {
        stream.destroy();
      }
    });
    stream.once("error", done);
    stream.once("close", done);
    stream.end(bytes);
  });

const frameStarts = (binary: Buffer): readonly number[] =>
  Arr.unfold(binary.indexOf(FRAME), (at) =>
    pipe(
      Option.liftPredicate(at, (offset) => offset !== NOT_FOUND),
      Option.map((offset) => [offset, binary.indexOf(FRAME, offset + NEXT)] as const),
    ),
  );

const frameAt =
  (binary: Buffer, starts: readonly number[]) =>
  (at: number): Buffer => {
    const end = pipe(
      starts,
      Arr.findFirst((start) => start > at),
      Option.getOrElse(() => binary.length),
    );
    return binary.subarray(at, end);
  };

const isTypes = (frame: Buffer): Effect.Effect<boolean> =>
  pipe(decompressed(frame.subarray(START, PROBE), HEAD.length), Effect.map(Str.startsWith(HEAD)));

export const embeddedTypes = Effect.fn("embeddedTypes")(function* embeddedTypes(bytes: Uint8Array) {
  const binary = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = frameStarts(binary);
  const frames = pipe(starts, Arr.map(frameAt(binary, starts)));
  const found = yield* Effect.filter(frames, isTypes, { concurrency: 1 });
  return yield* Option.match(Arr.head(found), {
    onNone: () => Effect.succeed(Option.none<string>()),
    onSome: (frame) => Effect.asSome(decompressed(frame, Number.POSITIVE_INFINITY)),
  });
});
