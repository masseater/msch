import { Array as Arr, Option } from "effect";
import { expect, it } from "vite-plus/test";

import {
  consumersOf,
  mentionsAny,
  remoteOf,
  repositoriesOf,
  visibleConsumers,
} from "./consumer-repositories.ts";

/**
 * GitHub API output with one JSON repository per line, mixing live, archived and forked
 * repositories of two owners and a line that is not JSON.
 * @hime5 msch.test.consumer-repositories.listing-lines
 */
const LINES = Arr.join(
  [
    '{"full_name":"owner/app","archived":false,"fork":false}',
    '{"full_name":"owner/old","archived":true,"fork":false}',
    '{"full_name":"owner/copy","archived":false,"fork":true}',
    '{"full_name":"owner/toolchain","archived":false,"fork":false}',
    '{"full_name":"other/app","archived":false,"fork":false}',
    "not json",
  ],
  "\n",
);

it("lists the repositories that are neither archived nor forks and skips lines that are not repositories", () => {
  expect(repositoriesOf(LINES)).toStrictEqual([
    { fullName: "owner/app" },
    { fullName: "owner/toolchain" },
    { fullName: "other/app" },
  ]);
});

it("keeps the repositories of the same owner and drops the repository that publishes", () => {
  expect(consumersOf(repositoriesOf(LINES))("owner/toolchain")).toStrictEqual([
    { fullName: "owner/app" },
  ]);
});

it("sees no consumers when the token reaches no other repository of the owner", () => {
  expect(visibleConsumers(repositoriesOf(LINES))("owner/toolchain")).toStrictEqual(
    Option.some([{ fullName: "owner/app" }]),
  );
  expect(visibleConsumers(repositoriesOf(LINES))("other/app")).toStrictEqual(Option.none());
  expect(visibleConsumers(repositoriesOf(""))("owner/toolchain")).toStrictEqual(Option.none());
});

it("reads the repository out of a remote URL, with or without .git and behind a proxy", () => {
  expect(remoteOf("https://github.com/owner/toolchain.git")).toStrictEqual(
    Option.some("owner/toolchain"),
  );
  expect(remoteOf("http://local_proxy@127.0.0.1:41541/git/owner/toolchain")).toStrictEqual(
    Option.some("owner/toolchain"),
  );
});

it("finds a package name in the manifests, and nothing when none is named", () => {
  const manifests = '{"devDependencies":{"@scope/tool":"1.0.0"}}\ncatalog:\n  other: 1.0.0';

  expect(mentionsAny(["@scope/tool"])(manifests)).toBe(true);
  expect(mentionsAny(["@scope/missing"])(manifests)).toBe(false);
});
