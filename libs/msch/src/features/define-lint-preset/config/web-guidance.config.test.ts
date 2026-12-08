import { fileURLToPath } from "node:url";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { webGuidanceRules } from "./web-guidance.config.ts";

/**
 * Path of the oxlint executable the tests run the rules with.
 * @hime5 msch.test.web-guidance-config.oxlint
 */
const OXLINT = fileURLToPath(new URL("./bin/oxlint", import.meta.resolve("oxlint/package.json")));

/** Schema that encodes the oxlint settings object as JSON text. */
const Config = Schema.fromJsonString(Schema.Unknown);

/**
 * Lints one TSX source with the web guidance rules through oxlint and returns its jsx-a11y finding
 * lines.
 */
const findingsIn = Effect.fn("findingsIn")(function* findingsIn(source: string) {
  const config = yield* Schema.encodeEffect(Config)({
    plugins: ["jsx-a11y"],
    rules: webGuidanceRules,
  });
  const root = yield* directoryWith({ ".oxlintrc.json": config, "view.tsx": source });
  const handle = yield* ChildProcess.make(
    process.execPath,
    [OXLINT, "--format", "unix", "view.tsx"],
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
  return pipe(Str.split(output, "\n"), Arr.filter(Str.includes("jsx-a11y")));
}, Effect.scoped);

/**
 * Checks that a list element restating its role, which Safari drops from unstyled lists, is not
 * reported.
 * @hime5 msch.test.web-guidance-config.allows-list-role-on-lists
 */
const allowsListRoleOnLists = Effect.gen(function* allowsListRoleOnLists() {
  const unordered = yield* findingsIn('export const A = () => <ul role="list"><li>a</li></ul>;\n');
  const ordered = yield* findingsIn('export const A = () => <ol role="list"><li>a</li></ol>;\n');

  expect([...unordered, ...ordered]).toStrictEqual([]);
});

/**
 * Checks that a role repeating the element's implicit role on anything other than a list is still
 * reported.
 * @hime5 msch.test.web-guidance-config.flags-other-redundant-roles
 */
const flagsOtherRedundantRoles = Effect.gen(function* flagsOtherRedundantRoles() {
  const findings = yield* findingsIn('export const A = () => <button role="button">a</button>;\n');

  expect(findings).toStrictEqual([expect.stringContaining("no-redundant-roles")]);
});

/**
 * Checks that a labelled region wrapping a table may take keyboard focus so it can be scrolled.
 * @hime5 msch.test.web-guidance-config.allows-focusable-scroll-region
 */
const allowsFocusableScrollRegion = Effect.gen(function* allowsFocusableScrollRegion() {
  const findings = yield* findingsIn(
    'export const A = () => <section aria-label="runs" tabIndex={0}><table /></section>;\n',
  );

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that tabIndex on a non-interactive element such as an article is still reported.
 * @hime5 msch.test.web-guidance-config.flags-focus-on-static-content
 */
const flagsFocusOnStaticContent = Effect.gen(function* flagsFocusOnStaticContent() {
  const findings = yield* findingsIn("export const A = () => <article tabIndex={0}>a</article>;\n");

  expect(findings).toStrictEqual([expect.stringContaining("no-noninteractive-tabindex")]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("web guidance lint rules", (it) => {
  it.effect("let unstyled lists restate the list role Safari drops", () => allowsListRoleOnLists);

  it.effect("still report other redundant roles", () => flagsOtherRedundantRoles);

  it.effect("let a labelled table scroll region take focus", () => allowsFocusableScrollRegion);

  it.effect("still keep keyboard focus off static content", () => flagsFocusOnStaticContent);
});
