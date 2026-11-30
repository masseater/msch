import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_SETTINGS, isPublicRegistry, scopeOfName, settingsOf } from "./owner-settings.ts";

describe("settingsOf", () => {
  it("keeps masseater's values when the root config sets nothing", () => {
    expect([settingsOf({}), settingsOf({ msch: {} })]).toStrictEqual([
      DEFAULT_SETTINGS,
      DEFAULT_SETTINGS,
    ]);
  });

  it("reads every key of the msch block", () => {
    const settings = settingsOf({
      msch: {
        packages: { scope: "@example-org", registry: "https://npm.example.test" },
        installs: { registry: "https://registry.npmjs.org" },
        agents: {
          marketplace: { name: "example-tools", repository: "example-org/tools", plugins: ["a"] },
          skills: "marketplace",
        },
        broker: { url: "https://broker.example.test", audience: "example-broker" },
      },
    });
    expect(settings).toStrictEqual({
      scope: "@example-org/",
      publishRegistry: "https://npm.example.test/",
      installRegistry: "https://registry.npmjs.org/",
      marketplace: { name: "example-tools", repository: "example-org/tools", plugins: ["a"] },
      skills: "marketplace",
      broker: Option.some({ url: "https://broker.example.test/", audience: "example-broker" }),
    });
  });

  it("turns the broker off with false", () => {
    expect(settingsOf({ msch: { broker: false } }).broker).toStrictEqual(Option.none());
  });
});

describe("registry helpers", () => {
  it("knows the public npm registry with or without the trailing slash", () => {
    expect([
      isPublicRegistry("https://registry.npmjs.org"),
      isPublicRegistry("https://registry.npmjs.org/"),
      isPublicRegistry("https://npm.example.test/"),
    ]).toStrictEqual([true, true, false]);
  });

  it("reads the scope of a package name", () => {
    expect([scopeOfName("@example-org/tool"), scopeOfName("tool")]).toStrictEqual([
      Option.some("@example-org/"),
      Option.none(),
    ]);
  });
});
