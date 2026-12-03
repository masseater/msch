import { runInNewContext } from "node:vm";

import { Option, pipe } from "effect";
import { expect, it } from "vite-plus/test";

import { PNPMFILE_SOURCE, cloneArguments } from "./consumer-build.ts";

const HEADER_START = 0;
const HEADER_END = 2;

it("clones with the token as a header when there is one, and without when there is not", () => {
  const plain = cloneArguments({
    fullName: "owner/app",
    directory: "/work/app",
    token: Option.none(),
  });

  expect(plain).toStrictEqual([
    "clone",
    "--depth",
    "1",
    "--quiet",
    "https://github.com/owner/app.git",
    "/work/app",
  ]);

  const authorized = cloneArguments({
    fullName: "owner/app",
    directory: "/work/app",
    token: Option.some("secret"),
  });

  expect(authorized.slice(HEADER_START, HEADER_END)).toStrictEqual([
    "-c",
    "http.https://github.com/.extraheader=Authorization: basic eC1hY2Nlc3MtdG9rZW46c2VjcmV0",
  ]);
});

interface Manifest {
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

interface Sandbox {
  readonly module: {
    readonly exports: {
      readonly hooks?: { readonly readPackage: (manifest: Manifest) => Manifest };
    };
  };
  readonly process: { readonly env: Readonly<Record<string, string>> };
}

const BUILD =
  '{"tarballs":{"@scope/tool":"/work/tool.tgz","@scope/tool-linux":"/work/linux.tgz"},"natives":{"@scope/tool":["@scope/tool-linux"]}}';

const readPackage = (manifest: Manifest): Manifest => {
  const sandbox: Sandbox = {
    module: { exports: {} },
    process: { env: { MSCH_CONSUMER_TARBALLS: BUILD } },
  };
  runInNewContext(PNPMFILE_SOURCE, sandbox);
  return pipe(Option.fromNullishOr(sandbox.module.exports.hooks), Option.getOrThrow).readPackage(
    manifest,
  );
};

it("points the dependencies a pnpmfile finds at the tarballs it is given", () => {
  const manifest = {
    name: "app",
    dependencies: { "@scope/tool": "1.0.0", other: "2.0.0" },
    devDependencies: { "@scope/tool": "catalog:" },
  };

  expect(structuredClone(readPackage(manifest))).toStrictEqual({
    name: "app",
    dependencies: { "@scope/tool": "file:/work/tool.tgz", other: "2.0.0" },
    devDependencies: { "@scope/tool": "file:/work/tool.tgz" },
  });
});

it("gives a package the native tarballs the build holds for it as optional dependencies", () => {
  const manifest = { name: "@scope/tool", optionalDependencies: { kept: "1.0.0" } };

  expect(structuredClone(readPackage(manifest))).toStrictEqual({
    name: "@scope/tool",
    optionalDependencies: { kept: "1.0.0", "@scope/tool-linux": "file:/work/linux.tgz" },
  });
});
