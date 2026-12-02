import { Buffer } from "node:buffer";
import { promisify } from "node:util";
import { zstdCompress } from "node:zlib";

import { Array as Arr, Effect, pipe } from "effect";

const PADDING_SIZE = 64;
const PADDING_BYTE = 7;
const PADDING = Buffer.alloc(PADDING_SIZE, PADDING_BYTE);

const compress = promisify(zstdCompress);

const compressed = (text: string): Effect.Effect<Buffer> =>
  Effect.promise(() => compress(Buffer.from(text)));

export const TYPES =
  "// Claude Code function hooks: the plugin API.\ndeclare module 'claude-code' {}\n";

export const binaryWith = (frames: readonly string[]): Effect.Effect<Buffer> =>
  Effect.map(Effect.forEach(frames, compressed, { concurrency: 1 }), (parts) => {
    const padded = pipe(
      parts,
      Arr.flatMap((part) => [part, PADDING]),
    );
    return Buffer.concat([PADDING, ...padded]);
  });
