import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mcpToolLayer } from "./mcp-tool-layer.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.mcp-tool-layer.tester Rule tester that parses cases as TypeScript. */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.mcp-tool-layer.register-call Source line registering an MCP tool directly on the server, allowed only in some layers. */
const REGISTER = 'server.registerTool("list_songs", {}, () => result);\n';

/** @hime5 msch.test.mcp-tool-layer.one-error Count of reports expected from each invalid placement. */
const ONE_ERROR = 1;

tester.run("mcp-tool-layer", mcpToolLayer, {
  valid: [
    { code: REGISTER, filename: "/repo/apps/a/src/features/list-songs/api/list-songs.server.ts" },
    { code: REGISTER, filename: "/repo/apps/a/src/shared/api/defined-tool.server.ts" },
    { code: REGISTER, filename: "/repo/apps/a/src/app/mcp/tools.search.test.ts" },
    { code: REGISTER, filename: "/repo/apps/a/bin/serve.ts" },
    { code: "registerTools(server);\n", filename: "/repo/apps/a/src/app/mcp/tools.ts" },
    { code: REGISTER, filename: "/repo/libs/tool-kit/src/register-tool/registered-tool.ts" },
  ],
  invalid: [
    {
      code: REGISTER,
      filename: "/repo/apps/a/src/app/mcp/read-tools.server.ts",
      errors: ONE_ERROR,
    },
    {
      code: REGISTER,
      filename: String.raw`C:\repo\apps\a\src\app\mcp\tools.ts`,
      errors: ONE_ERROR,
    },
  ],
});
