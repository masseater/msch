import { segments, toPosix } from "@masseater.dev/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

const SOURCE = "/src/";
const COMPOSING_LAYER = "app";
const TEST_FILE = /\.test(?:\.support)?\.[cm]?[jt]sx?$/u;
const METHOD = "registerTool";

const MESSAGE =
  "Register an MCP tool in the features slice of the operation it performs. A tool is one operation, so app/ only composes the slices' register functions.";

const layerIn = (path: string): Option.Option<string> =>
  pipe(
    Str.lastIndexOf(SOURCE)(path),
    Option.map((index) => Arr.headNonEmpty(segments(Str.slice(index + SOURCE.length)(path)))),
  );

const layerOf = (filename: string): Option.Option<string> => layerIn(toPosix(filename));

const inComposingLayer = (filename: string): boolean =>
  !TEST_FILE.test(filename) && Option.contains(layerOf(filename), COMPOSING_LAYER);

export const mcpToolLayer: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    if (!inComposingLayer(context.filename)) {
      return {};
    }
    return {
      CallExpression: (node): void => {
        const { callee } = node;
        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          callee.property.name === METHOD
        ) {
          context.report({ node: callee.property, message: MESSAGE });
        }
      },
    };
  },
};
