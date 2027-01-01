import { Array as Arr, Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** @hime5 msch.test.plain-function.name */
const NAME = "plain-function-is-pure";

/** @hime5 msch.test.plain-function.fixtures */
const FIXTURES = new URL("./fixtures/effect-types/", import.meta.url).pathname;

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

/** @hime5 msch.test.plain-function.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

/** @hime5 msch.test.plain-function.declarations */
const DECLARATIONS = `import { Context, Effect, Layer, ManagedRuntime, Option, Ref, Schema, Stream, pipe } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Plugin } from "vite-plus";
interface Reading { readonly celsius: number }
declare const readings: readonly Reading[];
declare const loaded: Promise<string>;
declare global {
  namespace JSX {
    interface Element { readonly props: object }
    interface ElementChildrenAttribute { readonly children: object }
    interface IntrinsicElements {
      readonly button: { readonly onClick?: EventListener; readonly children?: unknown };
      readonly h1: { readonly children?: unknown };
    }
  }
}
`;

const source = (code: string): string => `${DECLARATIONS}${code}\n`;

/** @hime5 msch.test.plain-function.valid */
const VALID: Readonly<Record<string, string>> = {
  "a calculation": "export const double = (count: number): number => count * 2;",
  "the port example": `class BadPort extends Schema.TaggedError<BadPort>()("BadPort", { text: Schema.String }) {}
export const portOf = Effect.fn(function* portOf(text: string) {
  const port = Number(text);
  if (Number.isNaN(port)) {
    return yield* new BadPort({ text });
  }
  return port;
});`,
  "the seen example": `export class Seen extends Context.Service<
  Seen,
  { readonly add: (id: string) => Effect.Effect<void> }
>()("app/Seen", {
  make: Effect.gen(function* () {
    const ids = yield* Ref.make<ReadonlySet<string>>(new Set());
    return { add: (id: string) => Ref.update(ids, (now) => new Set([...now, id])) };
  }),
}) {}`,
  "the option example": `export const firstHot = (given: readonly Reading[]): Option.Option<Reading> =>
  Option.fromUndefinedOr(given.find(({ celsius }) => celsius > 30));`,
  "the schema example":
    "export const isReading = Schema.is(Schema.Struct({ celsius: Schema.Finite }));",
  "the listener example":
    'export const onLoad: EventListener = () => {\n  document.title = "ready";\n};',
  "a type given with satisfies":
    'export const onLoad = (() => {\n  document.title = "ready";\n}) satisfies EventListener;',
  "a function that returns an Effect":
    'export const read = (name: string): Effect.Effect<string> => {\n  if (name === "") {\n    throw new Error("empty");\n  }\n  return Effect.succeed(name);\n};',
  "a function that returns a Stream":
    "const seen = new Set<string>();\nexport const all = (id: string) => { seen.add(id); return Stream.make(id); };",
  "a function that returns a Layer":
    "let count = 0;\nexport const live = () => { count += 1; return Layer.empty; };",
  "a memo in a WeakMap":
    "const sizes = new WeakMap<object, number>();\nexport const sizeOf = (value: object): number => sizes.getOrInsertComputed(value, () => 1);",
  "a write to a WeakMap":
    "const sizes = new WeakMap<object, number>();\nexport const sizeOf = (value: object): number => { sizes.set(value, 1); return 1; };",
  "a guard of a typed value":
    'export const isHot = (reading: Reading | string): reading is Reading => typeof reading !== "string";',
  "a component that returns null":
    'export const Title = ({ text }: { readonly text: string }) => { if (text === "") { return null; } return <h1>{text}</h1>; };',
  "a hook in a returned plugin": `export const plugin = (): Plugin => ({
  name: "stop",
  buildStart() { throw new Error("stop"); },
});`,
  "a hook in an arrow of a returned plugin": `export const plugin = (): Plugin => ({
  name: "stop",
  buildStart: () => { throw new Error("stop"); },
});`,
  "a handler in JSX":
    'export const Button = () => <button onClick={() => { window.location.href = "/"; }}>go</button>;',
  "a function given to Effect.try": `export const parser = () => ({
  parse: (text: string) => Effect.try({ try: () => { throw new Error(text); }, catch: () => "bad" }),
});`,
  "a function given to a step of an Effect": `const seen = new Set<string>();
export const service = () => ({
  add: (id: string) => pipe(Effect.succeed(id), Effect.map((found) => { seen.add(found); return found; })),
});`,
  "the generator of Effect.fn": `let count = 0;
export const service = () => ({
  add: Effect.fn(function* add() { count += 1; return yield* Effect.succeed(count); }),
});`,
  "a local named like a global":
    "export const titleOf = (document: { readonly title: string }): string => document.title;",
  "a global in a type":
    'export const same = (given: typeof globalThis.document | number): boolean => typeof given === "number";',
  "a write to a local": `export const count = (ids: readonly string[]): number => {
  const seen = new Set<string>();
  for (const id of ids) { seen.add(id); }
  return seen.size;
};`,
  "a read of the module": `const sizes = new Map([["a", 1]]);
export const has = (id: string): boolean => sizes.has(id);`,
  "a copy of a module array":
    "const order = [3, 1];\nexport const sorted = (): readonly number[] => order.toSorted((left, right) => left - right);",
  "a statement that starts the program": "void Effect.runPromise(Effect.void);",
  "a guard over unknown typed by a package":
    'import type { Predicate } from "effect";\nexport const isText: Predicate.Refinement<unknown, string> = (value): value is string => typeof value === "string";',
  "a function inside a class": 'export class Box { open(): void { throw new Error("shut"); } }',
};

/** @hime5 msch.test.plain-function.invalid */
const INVALID: Readonly<
  Record<string, { readonly code: string; readonly messageIds: readonly string[] }>
> = {
  "the port example": {
    code: `export const portOf = (text: string): number => {
  const port = Number(text);
  if (Number.isNaN(port)) {
    throw new Error(\`Not a port: \${text}\`);
  }
  return port;
};`,
    messageIds: ["throws"],
  },
  "the seen example": {
    code: "const seen = new Set<string>();\nexport const markSeen = (id: string): void => {\n  seen.add(id);\n};",
    messageIds: ["noValue", "moduleState"],
  },
  "the option example": {
    code: "export const firstHot = (given: readonly Reading[]): Reading | undefined =>\n  given.find(({ celsius }) => celsius > 30);",
    messageIds: ["nullable"],
  },
  "the guard example": {
    code: 'export const isReading = (value: unknown): value is Reading =>\n  typeof value === "object" && value !== null && "celsius" in value;',
    messageIds: ["unknownGuard"],
  },
  "a declaration that catches": {
    code: "export function size(text: string): number { try { return JSON.parse(text).size; } catch { return 0; } }",
    messageIds: ["throws"],
  },
  "a default declaration": {
    code: 'export default function size(): number { throw new Error("none"); }',
    messageIds: ["throws"],
  },
  "a returned Promise": {
    code: "export const read = () => loaded;",
    messageIds: ["promise"],
  },
  "an async function": {
    code: "const read = async (): Promise<number> => (await loaded).length;\nexport const reader = read;",
    messageIds: ["promise"],
  },
  "a null result": {
    code: "export const first = (given: readonly string[]): string | null => given.at(0) ?? null;",
    messageIds: ["nullable"],
  },
  "an optional Effect": {
    code: "export const maybe = (on: boolean) => { if (on) { return Effect.void; } return undefined; };",
    messageIds: ["nullable"],
  },
  "a read of the page": {
    code: "export const width = (): number => window.innerWidth;",
    messageIds: ["environment"],
  },
  "a read through the global object": {
    code: "export const title = (): string => globalThis.document.title;",
    messageIds: ["environment"],
  },
  "a write to the global object": {
    code: "export const mark = (): number => { Object.assign(globalThis, { marked: true }); return 1; };",
    messageIds: ["environment"],
  },
  "an assignment to a module let": {
    code: "let count = 0;\nexport const next = (): number => { count += 1; return count; };",
    messageIds: ["moduleState"],
  },
  "an update of a module let": {
    code: "let count = 0;\nexport const next = (): number => count++;",
    messageIds: ["moduleState"],
  },
  "a module let in a pattern": {
    code: "let count = 0;\nexport const next = (): number => { [count] = [1]; return 1; };",
    messageIds: ["moduleState"],
  },
  "a memo in a Map": {
    code: "const sizes = new Map<string, number>();\nexport const sizeOf = (id: string): number => sizes.getOrInsertComputed(id, () => 1);",
    messageIds: ["moduleState"],
  },
  "a push to an array in a module object": {
    code: "const state: { readonly ids: string[] } = { ids: [] };\nexport const add = (id: string): number => state.ids.push(id);",
    messageIds: ["moduleState"],
  },
  "a property of a module object": {
    code: "const state = { count: 0 };\nexport const next = (): number => { state.count = 1; delete (state as { count?: number }).count; return 1; };",
    messageIds: ["moduleState"],
  },
  "a run inside": {
    code: "export const now = (): number => Effect.runSync(Effect.succeed(1));",
    messageIds: ["runsEffect"],
  },
  "a run passed on": {
    code: "export const now = (): number => pipe(Effect.succeed(1), Effect.runSync);",
    messageIds: ["runsEffect"],
  },
  "a runtime made inside": {
    code: "export const runtime = () => ManagedRuntime.make(Layer.empty);",
    messageIds: ["runsEffect"],
  },
  "a callback of an array": {
    code: 'export const all = (given: readonly Reading[]): readonly number[] => given.map(({ celsius }) => { if (celsius < 0) { throw new Error("cold"); } return celsius; });',
    messageIds: ["throws"],
  },
  "a function of its own inside": {
    code: 'export const all = (): readonly number[] => { const stop = (): number => { throw new Error("stop"); }; return [stop()]; };',
    messageIds: ["throws"],
  },
  "a type of its own": {
    code: "type Mark = (id: string) => void;\nexport const mark: Mark = () => {};",
    messageIds: ["noValue"],
  },
  "a lower-case function that returns null": {
    code: 'export const title = (text: string) => { if (text === "") { return null; } return <h1>{text}</h1>; };',
    messageIds: ["nullable"],
  },
};

/** @hime5 msch.test.plain-function.valid-view */
const VALID_VIEW: typeof VALID = {
  "a component of Effect UI that returns null":
    'export const Title = (html: Html.Tags<never>, text: string) => { if (text === "") { return null; } return html.h1(text); };',
  "a component that returns any input of a view":
    'export const Title = (html: Html.Tags<never>): View.Input<never> => html.h1("text");',
};

/** @hime5 msch.test.plain-function.invalid-view */
const INVALID_VIEW: typeof INVALID = {
  "a lower-case function that returns a view or null": {
    code: 'export const title = (html: Html.Tags<never>, text: string) => { if (text === "") { return null; } return html.h1(text); };',
    messageIds: ["nullable"],
  },
  "a function named like a component that returns no view": {
    code: 'export const Title = (text: string): string | null => { if (text === "") { return null; } return text; };',
    messageIds: ["nullable"],
  },
};

const casesIn = (
  file: string,
  valid: typeof VALID,
  invalid: typeof INVALID,
): Parameters<typeof tester.run>[2] => ({
  valid: pipe(
    Record.toEntries(valid),
    Arr.map(([name, code]) => ({ name, code: source(code), filename: `${FIXTURES}${file}` })),
  ),
  invalid: pipe(
    Record.toEntries(invalid),
    Arr.map(([name, { code, messageIds }]) => ({
      name,
      code: source(code),
      filename: `${FIXTURES}${file}`,
      errors: pipe(
        messageIds,
        Arr.map((messageId) => ({ messageId })),
      ),
    })),
  ),
});

/** @hime5 msch.test.plain-function.rule */
const rule = pipe(
  Record.get(mschLintPlugin.rules, NAME),
  Option.getOrThrowWith(() => new Error(`rule ${NAME} is missing`)),
);

tester.run(NAME, rule, casesIn("file.tsx", VALID, INVALID));
tester.run(`${NAME} in Effect UI`, rule, casesIn("file.ts", VALID_VIEW, INVALID_VIEW));
