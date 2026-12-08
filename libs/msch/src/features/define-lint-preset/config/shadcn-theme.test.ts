import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { lint } from "./preset.ts";

/**
 * Path to the installed oxlint executable that the fixture repository is linted with.
 * @hime5 msch.test.shadcn-theme.oxlint-bin
 */
const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));

/**
 * Shadcn rule that rejects colors outside the theme, the only one the fixture enables.
 * @hime5 msch.test.shadcn-theme.rule
 */
const RULE = "shadcn/no-raw-colors";

/**
 * Resolved path of the shadcn lint plugin loaded as a JS plugin in the fixture config.
 * @hime5 msch.test.shadcn-theme.shadcn-plugin
 */
const SHADCN = fileURLToPath(import.meta.resolve("@shadcn/lint"));

/** Encodes the fixture oxlint configuration as JSON text. */
const Config = Schema.fromJsonString(Schema.Unknown);

/**
 * Stylesheet of a design-system package that defines a muted foreground color token.
 * @hime5 msch.test.shadcn-theme.design-system
 */
const DESIGN_SYSTEM = `@theme inline {
  --color-muted-foreground: var(--muted-foreground);
}
`;

/**
 * App stylesheet importing Tailwind and the design-system theme and adding its own highlight color.
 * @hime5 msch.test.shadcn-theme.app-theme
 */
const APP_THEME = `@import "tailwindcss";
@import "@acme/ui/theme.css";

@theme inline {
  --color-highlight: oklch(0.55 0.19 262);
}
`;

/**
 * Lints a component using a given class in a fixture app and returns the raw-color findings oxlint
 * prints.
 */
const findingsIn = Effect.fn("findingsIn")(function* findingsIn(className: string) {
  const config = yield* Schema.encodeEffect(Config)({
    jsPlugins: [{ name: "shadcn", specifier: SHADCN }],
    rules: { [RULE]: "error" },
    settings: lint.settings,
  });
  const root = yield* directoryWith({
    ".oxlintrc.json": config,
    "package.json": '{ "name": "app", "private": true }',
    "src/styles.css": APP_THEME,
    "src/entry.tsx": `export const Entry = () => <p className="${className}" />;\n`,
    "node_modules/@acme/ui/package.json": '{ "name": "@acme/ui" }',
    "node_modules/@acme/ui/theme.css": DESIGN_SYSTEM,
    "node_modules/tailwindcss/package.json": '{ "name": "tailwindcss" }',
    "node_modules/tailwindcss/index.css": "@theme { --color-red-500: oklch(0.63 0.26 29); }\n",
  });
  const handle = yield* ChildProcess.make(
    process.execPath,
    [OXLINT, "--format", "unix", "src/entry.tsx"],
    {
      cwd: root,
      extendEnv: false,
      env: { LANG: "C" },
      stdin: "ignore",
    },
  );
  const [output] = yield* Effect.all(
    [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return pipe(Str.split(output, "\n"), Arr.filter(Str.includes("no-raw-colors")));
}, Effect.scoped);

/**
 * Checks that a color defined by an imported design-system stylesheet is accepted.
 * @hime5 msch.test.shadcn-theme.counts-design-system-tokens
 */
const countsDesignSystemTokens = Effect.gen(function* countsDesignSystemTokens() {
  const findings = yield* findingsIn("text-muted-foreground");

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that a Tailwind palette color is still reported even with package theme imports enabled.
 * @hime5 msch.test.shadcn-theme.still-rejects-palette
 */
const stillRejectsPalette = Effect.gen(function* stillRejectsPalette() {
  const findings = yield* findingsIn("text-red-500");

  expect(findings).toStrictEqual([expect.stringContaining("no-raw-colors")]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("lint preset shadcn theme", (it) => {
  it.effect(
    "counts the colors of a design system stylesheet that the app imports from a package",
    () => countsDesignSystemTokens,
  );

  it.effect("still rejects the Tailwind palette", () => stillRejectsPalette);
});
