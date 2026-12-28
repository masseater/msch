import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { someNodeIn } from "./node-search.ts";

/** @hime5 msch.browser-ui.hook-prefix */
const HOOK_PREFIX = "use";

/** @hime5 msch.browser-ui.jsx-prefix */
const JSX_PREFIX = "JSX";

/** @hime5 msch.browser-ui.browser-globals */
const BROWSER_GLOBALS: readonly string[] = ["document", "localStorage", "sessionStorage", "window"];

/** @hime5 msch.browser-ui.state-factories */
const STATE_FACTORIES: readonly string[] = [
  "atom",
  "configureStore",
  "createContext",
  "createSlice",
  "createStore",
];

const isHookName = (name: string): boolean =>
  Str.startsWith(HOOK_PREFIX)(name) &&
  pipe(
    Str.at(name, HOOK_PREFIX.length),
    Option.exists((next) => next !== Str.toLowerCase(next)),
  );

const isJsx = (node: ESTree.Node): boolean => Str.startsWith(JSX_PREFIX)(node.type);

const showsBrowser = (node: ESTree.Node): boolean =>
  isJsx(node) ||
  (node.type === "Identifier" &&
    (isHookName(node.name) || Arr.contains(BROWSER_GLOBALS, node.name)));

const makesState = (node: ESTree.Node): boolean =>
  node.type === "Identifier" && Arr.contains(STATE_FACTORIES, node.name);

export const showsBrowserIn = (root: object): boolean => someNodeIn(root, showsBrowser);

export const mayHoldUiStateIn = (root: object): boolean =>
  someNodeIn(root, (node) => showsBrowser(node) || makesState(node));
