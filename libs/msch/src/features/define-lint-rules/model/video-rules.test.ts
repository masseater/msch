import { Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** Looks up a rule of the msch lint plugin, failing loudly when it is missing. */
const ruleOf = (name: string): NonNullable<(typeof mschLintPlugin.rules)[string]> =>
  pipe(
    Record.get(mschLintPlugin.rules, name),
    Option.getOrThrowWith(() => new Error(`rule ${name} is missing`)),
  );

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

/**
 * Rule tester that parses cases as TypeScript for the video script rules.
 * @hime5 msch.test.video-rules.tester
 */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/**
 * Glossary, banned words and emphasis limit for the narration checks.
 * @hime5 msch.test.video-rules.say-options
 */
const SAY_OPTIONS = [
  { terms: { 部品: "パッケージ" }, banned: { 有料版: "「バージョン」と書く" }, maxEmphasis: 1 },
];

tester.run("video-say", ruleOf("video-say"), {
  valid: [
    { code: 'const c = { say: ["最近は**Rust**製"] };\n', options: SAY_OPTIONS },
    { code: 'const c = { say: ["{部品|ぶひん}"] };\n', options: SAY_OPTIONS },
    { code: 'const c = { say: ["npm install -g pnpm"] };\n', options: SAY_OPTIONS },
    { code: 'const c = { title: "部品 です" };\n', options: SAY_OPTIONS },
  ],
  invalid: [
    {
      code: 'const c = { say: ["最近は **Rust** 製の部品"] };\n',
      options: SAY_OPTIONS,
      errors: [{ messageId: "fix" }],
      output: 'const c = { say: ["最近は**Rust**製のパッケージ"] };\n',
    },
    {
      code: 'const c = { say: ["{有料版|ゆうりょうばん}"] };\n',
      options: SAY_OPTIONS,
      errors: [{ messageId: "banned" }],
    },
    {
      code: 'const c = { say: ["**速い**し**安全**"] };\n',
      options: SAY_OPTIONS,
      errors: [{ messageId: "emphasis" }],
    },
  ],
});

tester.run("video-readings", ruleOf("video-readings"), {
  valid: [
    'const s = { readings: { Rust: "ラスト" }, cuts: [{ id: "a", say: ["Rust製と{C|しー}"] }] };\n',
    'const cuts = [{ id: "a", say: ["Rustだ"] }];\nconst s = { readings: { Rust: "ラスト" }, cuts };\n',
  ],
  invalid: [
    {
      code: 'const s = { readings: { Rust: "ラスト" }, cuts: [{ id: "a", say: ["RustとGo"] }] };\n',
      errors: [{ messageId: "unread", data: { word: "Go" } }],
    },
  ],
});

/**
 * Per-series values, voices and intro settings that a video script must follow.
 * @hime5 msch.test.video-rules.series-options
 */
const SERIES_OPTIONS = [
  {
    banned: { loudThrough: "BGMの大きさは途中で変えない" },
    series: {
      relearn: {
        values: { bgm: "SERIES.relearn.bgm", speeds: "SERIES.relearn.speeds" },
        voices: ["VOICE.tsumugi"],
        opener: "VOICE.tsumugi",
        intro: "plain",
      },
      tools: {
        values: { bgm: "SERIES.tools.bgm" },
        intro: "beats",
        introValues: { at: "SERIES.tools.intro.at" },
      },
      yarakashi: {
        opener: "VOICE.zundamon",
        closer: "VOICE.zundamon",
        afterIntro: { startsAt: "SERIES.yarakashi.explainAt" },
      },
    },
  },
];

tester.run("video-series", ruleOf("video-series"), {
  valid: [
    {
      code: 'const s = { series: "relearn", voice: VOICE.tsumugi, speeds: SERIES.relearn.speeds, bgm: SERIES.relearn.bgm, cuts: [{ id: "intro", say: ["Rustを学び直す"] }] };\n',
      options: SERIES_OPTIONS,
    },
    {
      code: 'const s = { series: "tools", bgm: { ...SERIES.tools.bgm, start: 0.1 }, cuts: [{ id: "intro", say: ["30秒で|解説"], at: SERIES.tools.intro.at }] };\n',
      options: SERIES_OPTIONS,
    },
    {
      code: 'const cuts = [{ id: "make", voice: VOICE.zundamon, say: ["作る"] }];\nexport const s = { series: "yarakashi", voice: VOICE.tsumugi, cuts };\n',
      options: SERIES_OPTIONS,
    },
  ],
  invalid: [
    {
      code: 'const s = { series: "tools", bgm: SERIES.tools.bgm, cuts: [{ id: "intro", say: ["30秒で|解説"], at: INTRO.at }] };\n',
      options: SERIES_OPTIONS,
      errors: [
        {
          messageId: "value",
          data: { series: "tools", key: "at", expected: "SERIES.tools.intro.at" },
        },
      ],
      output:
        'const s = { series: "tools", bgm: SERIES.tools.bgm, cuts: [{ id: "intro", say: ["30秒で|解説"], at: SERIES.tools.intro.at }] };\n',
    },
    {
      code: 'const s = { series: "yarakashi", voice: VOICE.zundamon, cuts: [{ id: "intro", say: ["あ"] }, { id: "code", say: ["い"] }, { id: "end", say: ["う"], startsAt: 3 }] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "value" }],
      output:
        'const s = { series: "yarakashi", voice: VOICE.zundamon, cuts: [{ id: "intro", say: ["あ"] }, { startsAt: SERIES.yarakashi.explainAt, id: "code", say: ["い"] }, { id: "end", say: ["う"], startsAt: 3 }] };\n',
    },
    {
      code: 'const s = { series: "relearn", voice: VOICE.tsumugi, speeds: SPEEDS, bgm: SERIES.tools.bgm, cuts: [{ id: "intro", say: ["Rustを|学び直す"], at: [0, 1] }] };\n',
      options: SERIES_OPTIONS,
      errors: [
        { messageId: "value" },
        { messageId: "value" },
        { messageId: "plainParts" },
        { messageId: "plainBeats" },
      ],
      output:
        'const s = { series: "relearn", voice: VOICE.tsumugi, speeds: SERIES.relearn.speeds, bgm: SERIES.relearn.bgm, cuts: [{ id: "intro", say: ["Rustを学び直す"] }] };\n',
    },
    {
      code: 'const s = { series: "relearn", voice: VOICE.tsumugi, speeds: SERIES.relearn.speeds, bgm: SERIES.relearn.bgm, cuts: [{ id: "intro", say: ["学び直す"] }, { id: "b", voice: VOICE.zundamon, say: ["なのだ"] }] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "voice" }],
    },
    {
      code: 'const s = { series: "tools", bgm: { ...SERIES.tools.bgm, loudThrough: "a" }, cuts: [{ id: "intro", say: ["解説"] }] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "banned" }, { messageId: "value" }, { messageId: "beats" }],
      output:
        'const s = { series: "tools", bgm: { ...SERIES.tools.bgm }, cuts: [{ at: SERIES.tools.intro.at, id: "intro", say: ["解説"] }] };\n',
    },
    {
      code: 'const s = { series: "yarakashi", voice: VOICE.tsumugi, cuts: [{ id: "a", say: ["あ"] }] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "opener" }, { messageId: "closer" }],
    },
    {
      code: 'const s = { series: "other", cuts: [] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "unknown" }],
    },
    {
      code: 'const s = { series: "tools", cuts: [{ id: "intro", say: ["30秒で|解説"], at: SERIES.tools.intro.at }] };\n',
      options: SERIES_OPTIONS,
      errors: [{ messageId: "value" }],
      output:
        'const s = { series: "tools", bgm: SERIES.tools.bgm,\n  cuts: [{ id: "intro", say: ["30秒で|解説"], at: SERIES.tools.intro.at }] };\n',
    },
  ],
});
