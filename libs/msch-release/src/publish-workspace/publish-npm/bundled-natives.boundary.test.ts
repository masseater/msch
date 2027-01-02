import { arch, platform } from "node:os";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

import { filesIn } from "#/publish-workspace/pack-package/index.ts";

import { publishToNpm } from "./npm.ts";

/** @hime5 msch.test.bundled-natives.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.bundled-natives.package */
const PACKAGE = "libs/kit";

/** @hime5 msch.test.bundled-natives.published */
const PUBLISHED = "published.tgz";

/** @hime5 msch.test.bundled-natives.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.bundled-natives.host-addon */
const HOST_ADDON = `kit.${platform()}-${arch()}-gnu.node`;

/** @hime5 msch.test.bundled-natives.foreign-addon */
const FOREIGN_ADDON = "kit.aix-ppc64-gnu.node";

/** @hime5 msch.test.bundled-natives.release-exports */
const RELEASE_EXPORTS = { "./native/*": "./native/release/*" };

/** @hime5 msch.test.bundled-natives.loader */
const LOADER = `
const { readFileSync } = require("node:fs");

require("node:module")._extensions[".node"] = (module, file) => {
  if (readFileSync(file, "utf8") !== "release\\n") {
    throw new Error(file + " is no release build");
  }
};
`;

/** @hime5 msch.test.bundled-natives.install */
const INSTALL = `
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));
const directory = "node_modules/@acme/kit";
const tarball = dependencies["@acme/kit"].slice("file:".length);
const start = ["#!/bin/sh", 'exec "' + process.execPath + '" --require "' + process.argv[2] + '" "$@"', ""];
mkdirSync(directory, { recursive: true });
execFileSync("tar", ["-xzf", tarball, "-C", directory, "--strip-components=1"]);
mkdirSync("node_modules/node/bin", { recursive: true });
writeFileSync("node_modules/node/package.json", '{"name":"node","version":"26.0.0"}');
writeFileSync("node_modules/node/bin/node", start.join("\\n"), { mode: 0o755 });
`;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.bundled-natives.shipped */
interface Shipped {
  readonly exports: Readonly<Record<string, string>>;
  readonly released: readonly string[];
}

const workspaceWith = Effect.fn(function* workspaceWith({ exports, released }: Shipped) {
  const manifest = yield* encodeJson({
    name: "@acme/kit",
    version: "1.2.3",
    license: "MIT",
    type: "module",
    files: ["dist", "native/release"],
    exports,
    engines: { node: ">=26" },
    native: { binary: "kit", targets: ["aix-ppc64-gnu", `${platform()}-${arch()}-gnu`] },
  });
  const releases = pipe(
    released,
    Arr.map((file): readonly [string, string] => [
      `${PACKAGE}/native/release/${file}`,
      "release\n",
    ]),
  );
  return {
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "install.mjs": INSTALL,
    "loader.cjs": LOADER,
    [`${PACKAGE}/package.json`]: manifest,
    [`${PACKAGE}/.gitignore`]: "*.node\nnpm/\n",
    [`${PACKAGE}/dist/index.mjs`]: "export const kit = 1;\n",
    [`${PACKAGE}/native/${HOST_ADDON}`]: "dev\n",
    ...Rec.fromEntries(releases),
  };
});

const isStandard = Predicate.isTagged("StandardCommand");

const replacedIn =
  (root: string) =>
  (command: ChildProcess.Command): ChildProcess.Command => {
    if (!isStandard(command)) {
      return command;
    }
    const { args, options } = command;
    const [first = "", second = ""] = pipe(args, Arr.filter(Predicate.isString));
    if (command.command === "npm") {
      return ChildProcess.make("cp", [second, `${root}/${PUBLISHED}`], options);
    }
    const replacements: Readonly<Record<string, readonly string[]>> = {
      run: ["--version"],
      install: [`${root}/install.mjs`, `${root}/loader.cjs`],
    };
    return pipe(
      Rec.get(replacements, first),
      Option.filter(() => command.command === "vp"),
      Option.match({
        onNone: () => command,
        onSome: (words) => ChildProcess.make(process.execPath, words, options),
      }),
    );
  };

const registryOf = (fileSystem: FileSystem.FileSystem, root: string): HttpClient.HttpClient =>
  HttpClient.make((request) =>
    fileSystem.exists(`${root}/${PUBLISHED}`).pipe(
      Effect.orDie,
      Effect.map((published) => {
        if (published) {
          return Response.json({ dist: {} });
        }
        return new Response("", { status: NOT_FOUND });
      }),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  );

const nativesIn = (files: readonly string[]): readonly string[] =>
  pipe(files, Arr.filter(Str.endsWith(".node")), Arr.sortBy(Order.String));

const publishing = Effect.fn(function* publishing(shipped: Shipped) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const files = yield* workspaceWith(shipped);
  const root = yield* directoryWith(files);
  const directory = path.join(root, PACKAGE);
  const failure = yield* publishToNpm(directory).pipe(
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make((command) => spawner.spawn(replacedIn(root)(command))),
    ),
    Effect.provideService(HttpClient.HttpClient, registryOf(fileSystem, root)),
    Effect.flip,
    Effect.map(({ message }) => message),
    Effect.option,
  );
  const published = yield* filesIn(path.join(root, PUBLISHED)).pipe(
    Effect.map(nativesIn),
    Effect.orElseSucceed((): readonly string[] => []),
  );
  const written = yield* fileSystem.exists(path.join(directory, "npm"));
  return { failure, published, written };
});

/** @hime5 msch.test.bundled-natives.ships-every-target */
const shipsEveryTarget = Effect.gen(function* shipsEveryTarget() {
  const outcome = yield* publishing({
    exports: RELEASE_EXPORTS,
    released: [HOST_ADDON, FOREIGN_ADDON],
  });

  expect(outcome).toStrictEqual({
    failure: Option.none(),
    published: nativesIn([`native/release/${HOST_ADDON}`, `native/release/${FOREIGN_ADDON}`]),
    written: false,
  });
});

/** @hime5 msch.test.bundled-natives.names-the-missing-target */
const namesTheMissingTarget = Effect.gen(function* namesTheMissingTarget() {
  const { failure, published } = yield* publishing({
    exports: RELEASE_EXPORTS,
    released: [HOST_ADDON],
  });

  const isNamed = pipe(
    failure,
    Option.exists(Str.includes(`would go to npm without native/release/${FOREIGN_ADDON}.`)),
  );

  expect({ isNamed, published }).toStrictEqual({ isNamed: true, published: [] });
});

/** @hime5 msch.test.bundled-natives.refuses-what-does-not-load */
const refusesWhatDoesNotLoad = Effect.gen(function* refusesWhatDoesNotLoad() {
  const { failure, published } = yield* publishing({
    exports: { "./native/*": "./native/*" },
    released: [HOST_ADDON, FOREIGN_ADDON],
  });

  const isRefused = pipe(
    failure,
    Option.exists(Str.includes(`cannot load the native add-on @acme/kit/native/${HOST_ADDON}`)),
  );

  expect({ isRefused, published }).toStrictEqual({ isRefused: true, published: [] });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "a package that ships its native add-ons itself",
  (it) => {
    it.effect(
      "goes to npm as one package with the release build of every target",
      () => shipsEveryTarget,
      TIMEOUT,
    );

    it.effect(
      "stays off npm while a target has no release build, which the failure names",
      () => namesTheMissingTarget,
      TIMEOUT,
    );

    it.effect(
      "stays off npm when an installed copy cannot load the add-on",
      () => refusesWhatDoesNotLoad,
      TIMEOUT,
    );
  },
);
