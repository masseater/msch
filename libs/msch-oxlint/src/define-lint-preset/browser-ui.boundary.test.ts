import { Array as Arr, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mayHoldUiStateIn, showsBrowserIn } from "./browser-ui.ts";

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

/** @hime5 msch.test.browser-ui.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

/** @hime5 msch.test.browser-ui.one-error */
const ONE_ERROR = 1;

const probeOf = (applies: typeof showsBrowserIn): Rule => ({
  meta: { type: "problem" },
  create: (context) => ({
    Program: (node): void => {
      if (applies(node)) {
        context.report({ node, message: "applies" });
      }
    },
  }),
});

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

/** @hime5 msch.test.browser-ui.server-code */
const SERVER_CODE: readonly string[] = [
  'export const load = Effect.fn(function* load() { return yield* fetchUser("a"); });\n',
  "const used = user.name;\n",
  "const use = (value: string): string => value;\n",
];

/** @hime5 msch.test.browser-ui.browser-code */
const BROWSER_CODE: readonly string[] = [
  "const List = () => <ul onClick={() => fetch(url)} />;\n",
  "const Users = () => { const [users, setUsers] = useState([]); return users; };\n",
  "const useUsers = create((set) => ({ users: [] }));\n",
  'document.addEventListener("click", () => fetch(url));\n',
];

/** @hime5 msch.test.browser-ui.state-factory */
const STATE_FACTORY = "export const theme = atom(0);\n";

tester.run("shows-browser", probeOf(showsBrowserIn), {
  valid: [...SERVER_CODE, STATE_FACTORY],
  invalid: pipe(
    BROWSER_CODE,
    Arr.map((code) => reported(code)),
  ),
});

tester.run("may-hold-ui-state", probeOf(mayHoldUiStateIn), {
  valid: [...SERVER_CODE],
  invalid: pipe(
    [...BROWSER_CODE, STATE_FACTORY],
    Arr.map((code) => reported(code)),
  ),
});
