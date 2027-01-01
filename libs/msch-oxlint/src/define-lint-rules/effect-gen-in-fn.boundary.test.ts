import { Array as Arr, Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** @hime5 msch.test.effect-gen-in-fn.name */
const NAME = "effect-gen-in-fn";

/** @hime5 msch.test.effect-gen-in-fn.one-error */
const ONE_ERROR = 1;

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.effect-gen-in-fn.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.effect-gen-in-fn.valid */
const VALID: Readonly<Record<string, string>> = {
  "a traced function":
    "export const sizeOf = Effect.fn(function* sizeOf(file: string) { return yield* read(file); });",
  "a function without a span":
    "export const sizeOf = Effect.fnUntraced(function* sizeOf(file: string) { return yield* read(file); });",
  "a call of one Effect":
    "export const sizeOf = (file: string) => Effect.map(read(file), (text) => text.length);",
  "a pipe": "export const sizeOf = (file: string) => pipe(read(file), Effect.map(lengthOf));",
  "a pipe around a generator":
    "export const sizeOf = (file: string) => pipe(Effect.gen(function* () { return yield* read(file); }), Effect.orDie);",
  "a generator that the function runs":
    "export const size = (file: string) => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.runPromise);",
  "a value": "export const size = Effect.gen(function* () { return yield* read(FILE); });",
  "a callback without a name":
    "export const sizes = Effect.forEach(files, (file) => Effect.gen(function* () { return yield* read(file); }));",
  "another Effect in the last place":
    "export const sizeOf = (file: string) => { const size = Effect.gen(function* () { return yield* read(file); }); return Effect.orDie(size); };",
};

/** @hime5 msch.test.effect-gen-in-fn.fixed */
const FIXED: Readonly<Record<string, readonly [string, string]>> = {
  "an annotated arrow": [
    `export const sizeOf = (
  file: string,
): Effect.Effect<number, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return (yield* fs.readFileString(file)).length;
  });`,
    `export const sizeOf = Effect.fn(function* sizeOf(file: string): Effect.fn.Return<number, PlatformError.PlatformError, FileSystem.FileSystem> {
    const fs = yield* FileSystem.FileSystem;
    return (yield* fs.readFileString(file)).length;
  });`,
  ],
  "a block that ends with the generator": [
    "const sizeOf = (file: string) => { const path = at(file); return Effect.gen(function* () { return yield* read(path); }); };",
    "const sizeOf = Effect.fn(function* sizeOf(file: string) { const path = at(file);  return yield* read(path); });",
  ],
  "a block that returns early": [
    'const sizeOf = (file: string) => { if (file === "") { return Effect.succeed(0); } return Effect.gen(function* () { return yield* read(file); }); };',
    'const sizeOf = Effect.fn(function* sizeOf(file: string) { if (file === "") { return yield* Effect.succeed(0); }  return yield* read(file); });',
  ],
  "a declaration": [
    "export function sizeOf<A>(file: A) { return Effect.gen(function* () { return yield* read(file); }); }\nconst size = sizeOf(1);",
    "export const sizeOf = Effect.fn(function* sizeOf<A>(file: A) {  return yield* read(file); });\nconst size = sizeOf(1);",
  ],
  "a declaration used earlier inside a function": [
    "const size = () => sizeOf(1);\nfunction sizeOf(file: number) { return Effect.gen(function* () { return yield* read(file); }); }",
    "const size = () => sizeOf(1);\nconst sizeOf = Effect.fn(function* sizeOf(file: number) {  return yield* read(file); });",
  ],
  "steps and a span": [
    'const sizeOf = (file: string): Effect.Effect<number> => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.orDie, Effect.withSpan("size")).pipe(Effect.scoped);',
    "const sizeOf = Effect.fn(function* sizeOf(file: string) { return yield* read(file); }, Effect.orDie, Effect.scoped);",
  ],
  "a step that takes options": [
    "const sizeOf = (file: string) => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.ignore);",
    "const sizeOf = Effect.fn(function* sizeOf(file: string) { return yield* read(file); }, (effect) => Effect.ignore(effect));",
  ],
  "only a span": [
    'const sizeOf = (file: string): Effect.Effect<number> => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.withSpan("size"));',
    "const sizeOf = Effect.fn(function* sizeOf(file: string): Effect.fn.Return<number> { return yield* read(file); });",
  ],
  "a step that names a field like a parameter": [
    "const sizeOf = (file: string) => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.mapError((error) => Failed.make({ file: error.file })));",
    "const sizeOf = Effect.fn(function* sizeOf(file: string) { return yield* read(file); }, Effect.mapError((error) => Failed.make({ file: error.file })));",
  ],
  "a property": [
    "const files = { sizeOf: (file: string) => Effect.gen(function* () { return yield* read(file); }) };",
    "const files = { sizeOf: Effect.fn(function* sizeOf(file: string) { return yield* read(file); }) };",
  ],
  "a returned function": [
    "const sizeOf = (root: string) => (file: string) => Effect.gen(function* () { return yield* read(root, file); });",
    "const sizeOf = (root: string) => Effect.fn(function* sizeOf(file: string) { return yield* read(root, file); });",
  ],
  "a returned function whose generator has a name of its own": [
    "const sizeOf = (root: string) => (file: string) => Effect.gen(function* sizeIn() { return yield* read(root, file); });",
    "const sizeOf = (root: string) => Effect.fn(function* sizeIn(file: string) { return yield* read(root, file); });",
  ],
  "a generator with a name": [
    "const sizeOf = () => Effect.gen(function* size() { return yield* read(FILE); });",
    "const sizeOf = Effect.fn(function* sizeOf() { return yield* read(FILE); });",
  ],
  "a function that calls itself, whose generator has a name of its own": [
    "const sizeOf = (file: string): Effect.Effect<number> => Effect.gen(function* sizeIn() { return yield* sizeOf(file); });",
    "const sizeOf = Effect.fn(function* sizeIn(file: string): Effect.fn.Return<number> { return yield* sizeOf(file); });",
  ],
};

/** @hime5 msch.test.effect-gen-in-fn.left */
const LEFT: Readonly<Record<string, string>> = {
  "a declaration called earlier in the module":
    "const size = sizeOf(1);\nfunction sizeOf(file: number) { return Effect.gen(function* () { return yield* read(file); }); }",
  "an overloaded declaration":
    "function sizeOf(file: string): Sized;\nfunction sizeOf(file: number): Sized;\nfunction sizeOf(file: string | number) { return Effect.gen(function* () { return yield* read(file); }); }",
  "an overloaded type":
    "const sizeOf: { (file: string): Sized; (file: number): Sized } = (file) => Effect.gen(function* () { return yield* read(file); });",
  "a step that uses a parameter":
    "const sizeOf = (file: string) => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.mapError(() => Failed.make({ file })));",
  "a step that uses a local":
    "const sizeOf = (file: string) => { const path = at(file); return Effect.gen(function* () { return yield* read(path); }).pipe(Effect.annotateSpans(path)); };",
  "a span with attributes":
    'const sizeOf = () => Effect.gen(function* () { return yield* read(FILE); }).pipe(Effect.withSpan("size", { attributes: { kind: "file" } }));',
  "a function that calls itself":
    "const sizeOf = (file: string): Effect.Effect<number> => Effect.gen(function* () { return yield* sizeOf(file); });",
  "a local named like a parameter":
    "const sizeOf = (file: string) => Effect.gen(function* () { const file = yield* read(FILE); return file; });",
  "another annotation":
    "const sizeOf = (file: string): Sized => Effect.gen(function* () { return yield* read(file); });",
  "an annotation that alone uses an import":
    'import type { Scope } from "effect";\nconst sizeOf = (file: string): Effect.Effect<number, never, Scope.Scope> => Effect.gen(function* () { return yield* read(file); }).pipe(Effect.orDie);',
  "a default export":
    "export default function sizeOf(file: string) { return Effect.gen(function* () { return yield* read(file); }); }",
  "a method":
    "class Files { sizeOf(file: string) { return Effect.gen(function* () { return yield* read(file); }); } }",
  "a getter":
    "const files = { get size() { return Effect.gen(function* () { return yield* read(FILE); }); } };",
  "a reserved name":
    "const files = { delete: (file: string) => Effect.gen(function* () { return yield* remove(file); }) };",
  "a bound generator":
    "const sizeOf = () => Effect.gen({ self: FILES }, function* () { return yield* this.read(); });",
};

tester.run(
  NAME,
  pipe(
    Record.get(mschLintPlugin.rules, NAME),
    Option.getOrThrowWith(() => new Error(`rule ${NAME} is missing`)),
  ),
  {
    valid: pipe(
      Record.toEntries(VALID),
      Arr.map(([name, code]) => ({ name, code })),
    ),
    invalid: [
      ...pipe(
        Record.toEntries(FIXED),
        Arr.map(([name, [code, output]]) => ({ name, code, output, errors: ONE_ERROR })),
      ),
      ...pipe(
        Record.toEntries(LEFT),
        Arr.map(([name, code]) => ({ name, code, errors: ONE_ERROR })),
      ),
    ],
  },
);
