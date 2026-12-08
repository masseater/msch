import { segments, toPosix } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

/**
 * Directory marker after which a path's first segment names its architecture layer.
 * @hime5 msch.mcp-tool-layer.source
 */
const SOURCE = "/src/";

/**
 * Layer that only wires slices together and must not register MCP tools itself.
 * @hime5 msch.mcp-tool-layer.composing-layer
 */
const COMPOSING_LAYER = "app";

/**
 * Matches test and test support files, which may register tools in any layer.
 * @hime5 msch.mcp-tool-layer.test-file
 */
const TEST_FILE = /\.test(?:\.support)?\.[cm]?[jt]sx?$/u;

/**
 * MCP server method that registers a tool.
 * @hime5 msch.mcp-tool-layer.method
 */
const METHOD = "registerTool";

/**
 * Tells the author to register an MCP tool in the features slice of its operation and leave app/ to
 * compose.
 * @hime5 msch.mcp-tool-layer.message
 */
const MESSAGE =
  "Register an MCP tool in the features slice of the operation it performs. A tool is one operation, so app/ only composes the slices' register functions.";

/** Reads the layer directory a POSIX path sits in under its source directory. */
const layerIn = (path: string): Option.Option<string> =>
  pipe(
    Str.lastIndexOf(SOURCE)(path),
    Option.map((index) => Arr.headNonEmpty(segments(Str.slice(index + SOURCE.length)(path)))),
  );

/** Reads the layer a file belongs to, whatever its platform's path separators. */
const layerOf = (filename: string): Option.Option<string> => layerIn(toPosix(filename));

/** Tells whether a non-test file sits in the app layer. */
const inComposingLayer = (filename: string): boolean =>
  !TEST_FILE.test(filename) && Option.contains(layerOf(filename), COMPOSING_LAYER);

/**
 * Lint rule that reports MCP tool registration in the app layer, so each tool lives in its
 * operation's slice.
 * @hime5 msch.mcp-tool-layer.rule
 */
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
