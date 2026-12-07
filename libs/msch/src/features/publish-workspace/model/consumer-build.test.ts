import { runInNewContext } from "node:vm";

import { Option, Schema, pipe } from "effect";
import { expect, it } from "vite-plus/test";

import {
  PNPMFILE_SOURCE,
  cloneArguments,
  newBuildOverrides,
  publishedOverrides,
} from "./consumer-build.ts";

const HEADER_START = 0;
const HEADER_END = 2;

it("clones without Git LFS objects, with the token as a header when there is one", () => {
  const plain = cloneArguments({
    fullName: "owner/app",
    directory: "/work/app",
    token: Option.none(),
  });

  expect(plain).toStrictEqual([
    "clone",
    "-c",
    "filter.lfs.smudge=git-lfs smudge --skip -- %f",
    "-c",
    "filter.lfs.process=git-lfs filter-process --skip",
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
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

interface Config {
  readonly overrides?: Readonly<Record<string, string>>;
}

interface Hooks {
  readonly updateConfig: (config: Config) => Config;
  readonly readPackage: (manifest: Manifest) => Manifest;
}

interface Sandbox {
  readonly module: { readonly exports: { readonly hooks?: Hooks } };
  readonly process: { readonly env: Readonly<Record<string, string>> };
}

const BUILD = {
  tarballs: { "@scope/tool": "/work/tool.tgz", "@scope/tool-linux": "/work/linux.tgz" },
  natives: { "@scope/tool": ["@scope/tool-linux"] },
};

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));

const hooks = (): Hooks => {
  const sandbox: Sandbox = {
    module: { exports: {} },
    process: {
      env: { MSCH_CONSUMER_OVERRIDES: Option.getOrThrow(encodeJson(newBuildOverrides(BUILD))) },
    },
  };
  runInNewContext(PNPMFILE_SOURCE, sandbox);
  return pipe(Option.fromNullishOr(sandbox.module.exports.hooks), Option.getOrThrow);
};

it("overrides every package of the build with its tarball, so peers and direct dependencies get the same copy", () => {
  const config = { overrides: { other: "2.0.0" } };

  expect(structuredClone(hooks().updateConfig(config))).toStrictEqual({
    overrides: {
      other: "2.0.0",
      "@scope/tool": "file:/work/tool.tgz",
      "@scope/tool-linux": "file:/work/linux.tgz",
    },
  });
});

it("gives a package the native tarballs the build holds for it as optional dependencies", () => {
  const manifest = { name: "@scope/tool", optionalDependencies: { kept: "1.0.0" } };

  expect(structuredClone(hooks().readPackage(manifest))).toStrictEqual({
    name: "@scope/tool",
    optionalDependencies: { kept: "1.0.0", "@scope/tool-linux": "file:/work/linux.tgz" },
  });
});

it("checks the versions on npm as the baseline, leaving their native packages to them", () => {
  expect(publishedOverrides(BUILD)).toStrictEqual({
    overrides: { "@scope/tool": "latest" },
    natives: {},
  });
});
