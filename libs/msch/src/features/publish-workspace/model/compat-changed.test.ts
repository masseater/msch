import { expect, it } from "vite-plus/test";

import { selectedWorkspaces } from "./compat-changed.ts";

/**
 * Workspace directories the selection is made from.
 * @hime5 msch.test.compat-changed.workspaces
 */
const WORKSPACES = ["libs/fu4", "libs/msch", "tools/x"];

it("checks every workspace when msch changed passes no paths, because every unit changed", () => {
  expect(selectedWorkspaces(WORKSPACES, [])).toStrictEqual(WORKSPACES);
});

it("checks only the workspaces among the changed paths", () => {
  expect(selectedWorkspaces(WORKSPACES, ["libs/msch", "tools/x"])).toStrictEqual([
    "libs/msch",
    "tools/x",
  ]);
});

it("ignores root files that are not workspaces", () => {
  expect(selectedWorkspaces(WORKSPACES, ["package.json", ".github/workflows"])).toStrictEqual([]);
});
