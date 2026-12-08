import { segments, toPosix } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.mcp-tool-layer.source Directory marker after which a path's first segment names its architecture layer. */
const SOURCE = "/src/";

/** @hime5 msch.mcp-tool-layer.composing-layer Layer that only wires slices together and must not register MCP tools itself. */
const COMPOSING_LAYER = "app";

/** @hime5 msch.mcp-tool-layer.test-file Matches test and test support files, which may register tools in any layer. */
const TEST_FILE = /\.test(?:\.support)?\.[cm]?[jt]sx?$/u;

/** @hime5 msch.mcp-tool-layer.method MCP server method that registers a tool. */
const METHOD = "registerTool";

/** @hime5 msch.mcp-tool-layer.message Tells the author to register an MCP tool in the features slice of its operation and leave app/ to compose. */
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

/** @hime5 msch.mcp-tool-layer.rule Lint rule that reports MCP tool registration in the app layer, so each tool lives in its operation's slice. */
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
