import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { run } from "@r_masseater/node-repo/process";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  Layer,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import { shippedBy } from "./files-field.ts";

/** @hime5 msch.test.files-field.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.files-field.packs-at-once */
const PACKS_AT_ONCE = 4;

/** @hime5 msch.test.files-field.assets */
const ASSETS: readonly string[] = [
  "fonts/body.woff2",
  "styles/deep/more.css",
  "styles/notes.txt",
  "styles/theme.css",
];

/** @hime5 msch.test.files-field.manifest */
interface Manifest {
  readonly files?: readonly string[];
}

/** @hime5 msch.test.files-field.spellings */
const SPELLINGS: readonly Manifest[] = [
  {},
  { files: [] },
  { files: ["dist"] },
  { files: ["styles"] },
  { files: ["styles/"] },
  { files: ["./styles"] },
  { files: ["/styles"] },
  { files: ["styles/*"] },
  { files: ["styles/**"] },
  { files: ["styles/*.css"] },
  { files: ["styles/**/*.css"] },
  { files: ["styles/theme.css"] },
  { files: ["style"] },
  { files: ["styles", "fonts", "!styles/deep"] },
];

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const packedIn = Effect.fn(function* packedIn(directory: string) {
  yield* run("vp", ["pm", "pack", "--out", "kit.tgz"], { cwd: directory });
  const listed = yield* run("tar", ["-tzf", "kit.tgz"], { cwd: directory });
  const entries = Str.split(listed, "\n");
  return (file: string): boolean => Arr.contains(entries, `package/${file}`);
});

const comparedFor = Effect.fn(function* comparedFor(manifest: Manifest) {
  const path = yield* Path.Path;
  const text = yield* encodeJson({ name: "@acme/kit", version: "1.0.0", ...manifest });
  const assets = pipe(
    ASSETS,
    Arr.map((file): readonly [string, string] => [path.join("libs/kit", file), "asset\n"]),
  );
  const root = yield* directoryWith({
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "libs/kit/package.json": text,
    ...Rec.fromEntries(assets),
  });
  const isPacked = yield* packedIn(path.join(root, "libs/kit"));
  const told = ["package.json", ...ASSETS];
  return {
    packed: { manifest, files: pipe(told, Arr.filter(isPacked)) },
    read: { manifest, files: pipe(told, Arr.filter(shippedBy(manifest.files))) },
  };
});

/** @hime5 msch.test.files-field.agrees-with-npm */
const agreesWithNpm = Effect.gen(function* agreesWithNpm() {
  const compared = yield* Effect.forEach(SPELLINGS, comparedFor, { concurrency: PACKS_AT_ONCE });
  const packed = pipe(
    compared,
    Arr.map((one) => one.packed),
  );
  const read = pipe(
    compared,
    Arr.map((one) => one.read),
  );

  expect(read).toStrictEqual(packed);
});

/** @hime5 msch.test.files-field.reads-patterns */
const readsPatterns = Effect.sync(() => {
  const isShipped = shippedBy(["dist", "native/release"]);

  expect({
    entries: isShipped("./dist/*.mjs"),
    release: isShipped("./native/release/*"),
    dev: isShipped("./native/*"),
  }).toStrictEqual({ entries: true, release: true, dev: false });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the files a package ships", (it) => {
  it.effect("are the ones npm packs, however files spells them", () => agreesWithNpm, TIMEOUT);

  it.effect("cover a pattern in exports when they hold its directory", () => readsPatterns);
});
