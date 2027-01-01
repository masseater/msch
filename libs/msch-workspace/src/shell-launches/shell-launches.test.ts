import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";

import { launchesIn } from "./shell-launches.ts";

/** @hime5 msch.test.shell-launches.cases */
const CASES = [
  {
    text: "vp check && echo $(git rev-parse HEAD) | tee a; if test -f b; then rm b; fi",
    expected: [
      { program: "vp", args: ["check"], redirects: [] },
      { program: "echo", args: ["$(git rev-parse HEAD)"], redirects: [] },
      { program: "git", args: ["rev-parse", "HEAD"], redirects: [] },
      { program: "tee", args: ["a"], redirects: [] },
      { program: "test", args: ["-f", "b"], redirects: [] },
      { program: "rm", args: ["b"], redirects: [] },
    ],
  },
  {
    text: "CI=1 vp check; sudo -u root env A=1 /usr/bin/git push; timeout -k 5 10 vp test",
    expected: [
      { program: "vp", args: ["check"], redirects: [] },
      { program: "git", args: ["push"], redirects: [] },
      { program: "vp", args: ["test"], redirects: [] },
    ],
  },
  {
    text: "bash -euc 'npm ci && npm test'",
    expected: [
      { program: "bash", args: ["-euc", "npm ci && npm test"], redirects: [] },
      { program: "npm", args: ["ci"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
    ],
  },
  {
    text: 'echo "a b" > out.txt 2>&1',
    expected: [{ program: "echo", args: ["a b"], redirects: ["out.txt"] }],
  },
  {
    text: "cat <<'EOF'\nnpm ci\nEOF",
    expected: [{ program: "cat", args: [], redirects: [] }],
  },
  {
    text: "sh -ce 'npm test' && bash --norc -c 'npm run build'",
    expected: [
      { program: "sh", args: ["-ce", "npm test"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
      { program: "bash", args: ["--norc", "-c", "npm run build"], redirects: [] },
      { program: "npm", args: ["run", "build"], redirects: [] },
    ],
  },
  {
    text: 'env -u FOO -C /tmp FOO="a b" npm test',
    expected: [{ program: "npm", args: ["test"], redirects: [] }],
  },
  {
    text: "env -S \"sh -ce 'npm test'\"",
    expected: [
      { program: "env", args: ["-S", "sh -ce 'npm test'"], redirects: [] },
      { program: "sh", args: ["-ce", "npm test"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
    ],
  },
  {
    text: "env -iS \"sh -c 'npm test'\"",
    expected: [
      { program: "env", args: ["-iS", "sh -c 'npm test'"], redirects: [] },
      { program: "sh", args: ["-c", "npm test"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
    ],
  },
  {
    text: 'env -S "FOO=1" npm test',
    expected: [
      { program: "env", args: ["-S", "FOO=1", "npm", "test"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
    ],
  },
  {
    text: 'sh script.sh -c "npm test" && bash -- -c "npm test"',
    expected: [
      { program: "sh", args: ["script.sh", "-c", "npm test"], redirects: [] },
      { program: "bash", args: ["--", "-c", "npm test"], redirects: [] },
    ],
  },
  {
    text: 'eval "npm test"',
    expected: [
      { program: "eval", args: ["npm test"], redirects: [] },
      { program: "npm", args: ["test"], redirects: [] },
    ],
  },
  {
    text: "env -uSfoo banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "env -CSfoo banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "env -iu FOO banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "env -iC /tmp banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: 'env -S "FOO=1 # comment" banned',
    expected: [
      { program: "env", args: ["-S", "FOO=1 # comment", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'sh -o errexit -c "banned"',
    expected: [
      { program: "sh", args: ["-o", "errexit", "-c", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'bash -O extglob -c "banned"',
    expected: [
      { program: "bash", args: ["-O", "extglob", "-c", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: "env -S '-u FOO' banned",
    expected: [
      { program: "env", args: ["-S", "-u FOO", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'bash -euo pipefail -c "banned"',
    expected: [
      { program: "bash", args: ["-euo", "pipefail", "-c", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'bash -co pipefail "banned"',
    expected: [
      { program: "bash", args: ["-co", "pipefail", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'bash --rcfile /dev/null -c "banned"',
    expected: [
      { program: "bash", args: ["--rcfile", "/dev/null", "-c", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'ksh -c "banned"',
    expected: [
      { program: "ksh", args: ["-c", "banned"], redirects: [] },
      { program: "banned", args: [], redirects: [] },
    ],
  },
  {
    text: 'sudo -p "Password:" banned',
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "xargs -E EOF banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "sudo -Su root banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "sudo -SC 3 banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "sudo -ng wheel banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "sudo -uroot banned",
    expected: [{ program: "banned", args: [], redirects: [] }],
  },
  {
    text: "banned ps\r\n",
    expected: [{ program: "banned", args: ["ps"], redirects: [] }],
  },
  {
    text: "banned \\\r\n  ps\r\n",
    expected: [{ program: "banned", args: ["ps"], redirects: [] }],
  },
  {
    text: "eval -- banned ps",
    expected: [
      { program: "eval", args: ["--", "banned", "ps"], redirects: [] },
      { program: "banned", args: ["ps"], redirects: [] },
    ],
  },
  {
    text: "eval -- -- foo",
    expected: [
      { program: "eval", args: ["--", "--", "foo"], redirects: [] },
      { program: "--", args: ["foo"], redirects: [] },
    ],
  },
  {
    text: 'sh -oc pipefail "banned"',
    expected: [{ program: "sh", args: ["-oc", "pipefail", "banned"], redirects: [] }],
  },
  {
    text: 'bash -Oc globstar "banned"',
    expected: [{ program: "bash", args: ["-Oc", "globstar", "banned"], redirects: [] }],
  },
  {
    text: 'bash -oceu pipefail "banned"',
    expected: [{ program: "bash", args: ["-oceu", "pipefail", "banned"], redirects: [] }],
  },
];

oracleProperty({
  id: "msch.shell-launches.launches-in",
  owns: ["src/shell-launches/shell-launches.ts#launchesIn"],
  law: {
    statement:
      "launchesIn lists the program, arguments and written files of every command of a shell text in order, behind assignments and wrappers and inside substitutions and scripts given to a shell, and takes no here-document text for a command.",
    authority: "masseater/masseater.dev#2587",
    limits: "Evaluated on enumerated shell texts.",
  },
  histories: { enumerated: CASES },
  model: ({ expected }) => expected,
  driver: ({ text }, observe) => {
    observe(
      "launches",
      pipe(
        launchesIn(text),
        Arr.map(({ program, args, redirects }) => ({ program, args, redirects })),
      ),
    );
  },
  check: (_plan, observations, expected) =>
    pipe(
      observations,
      Arr.map(({ value }) => differs("launches", "lists every command", value, expected) ?? pass),
      Arr.findFirst((verdict) => verdict !== pass),
      Option.getOrElse(() => pass),
    ),
});
