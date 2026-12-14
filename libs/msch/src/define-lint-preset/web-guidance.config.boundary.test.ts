import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { findPackageJson } from "@r_masseater/node-repo/kestrion/node";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { dirname, join } from "pathe";
import { expect } from "vite-plus/test";

import { webGuidanceRules } from "./web-guidance.config.ts";

/** @hime5 msch.test.web-guidance-config.oxlint */
const OXLINT = pipe(
  findPackageJson("oxlint", import.meta.url),
  Option.map((file) => join(dirname(file), "bin/oxlint")),
  Option.getOrThrow,
);

/** @hime5 msch.test.web-guidance-config.config */
const Config = Schema.fromJsonString(Schema.Unknown);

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

/** @hime5 msch.test.web-guidance-config.allows-list-role-on-lists */
const allowsListRoleOnLists = Effect.gen(function* allowsListRoleOnLists() {
  const unordered = yield* findingsIn('export const A = () => <ul role="list"><li>a</li></ul>;\n');
  const ordered = yield* findingsIn('export const A = () => <ol role="list"><li>a</li></ol>;\n');

  expect([...unordered, ...ordered]).toStrictEqual([]);
});

/** @hime5 msch.test.web-guidance-config.flags-other-redundant-roles */
const flagsOtherRedundantRoles = Effect.gen(function* flagsOtherRedundantRoles() {
  const findings = yield* findingsIn('export const A = () => <button role="button">a</button>;\n');

  expect(findings).toStrictEqual([expect.stringContaining("no-redundant-roles")]);
});

/** @hime5 msch.test.web-guidance-config.allows-focusable-scroll-region */
const allowsFocusableScrollRegion = Effect.gen(function* allowsFocusableScrollRegion() {
  const findings = yield* findingsIn(
    'export const A = () => <section aria-label="runs" tabIndex={0}><table /></section>;\n',
  );

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.web-guidance-config.flags-focus-on-static-content */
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
