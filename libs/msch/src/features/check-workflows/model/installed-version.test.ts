import { Option } from "effect";
import { expect, test } from "vite-plus/test";

import { staleProblem } from "./installed-version.ts";

test("the installed version matches the declared one", () => {
  expect(staleProblem({ installed: "0.22.0", declared: Option.some("0.22.0") })).toStrictEqual(
    Option.none(),
  );
});

test("a range prefix in the declaration is ignored", () => {
  expect(staleProblem({ installed: "0.22.0", declared: Option.some("^0.22.0") })).toStrictEqual(
    Option.none(),
  );
});

test("a repository that does not declare msch has nothing to compare", () => {
  expect(staleProblem({ installed: "0.22.0", declared: Option.none() })).toStrictEqual(
    Option.none(),
  );
});

test("an older install than the declaration says to run vp install", () => {
  const problem = staleProblem({ installed: "0.21.0", declared: Option.some("0.22.0") });

  expect(Option.getOrThrow(problem)).toContain("Run `vp install`");
});
