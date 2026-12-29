import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDocker } from "./docker.ts";

/** @hime5 msch.test.docker-deep-ast.cli */
const CLI = "docker";

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkDocker(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.docker-deep-ast.compound-heredocs */
const flagsCompoundHeredocs = Effect.gen(function* flagsCompoundHeredocs() {
  const findings = yield* findingsFor({
    "producers.yaml": `svc:\n  run: |\n    if true; then cat <<EOF; fi | sh\n    ${CLI} ps\n    EOF\n    for x in a; do cat <<EOF; done | sh\n    ${CLI} images\n    EOF\n    while true; do cat <<EOF; done | sh\n    ${CLI} build .\n    EOF\n    until false; do cat <<EOF; done | sh\n    ${CLI} pull alpine\n    EOF\n    case a in a) cat <<EOF;; esac | sh\n    ${CLI} push alpine\n    EOF\n    select x in a; do cat <<EOF; done | sh\n    ${CLI} logs web\n    EOF\n`,
    "filters.yaml": `svc:\n  run: |\n    cat <<EOF | if true; then cat; fi | sh\n    ${CLI} ps\n    EOF\n    cat <<EOF | while read l; do cat; done | sh\n    ${CLI} images\n    EOF\n    cat <<EOF | for x in a; do cat; done | sh\n    ${CLI} build .\n    EOF\n    cat <<EOF | { cat | sh; }\n    ${CLI} pull alpine\n    EOF\n`,
    "negative.yaml": `svc:\n  run: |\n    cat <<EOF | f() { sh; }\n    ${CLI} ps\n    EOF\n    cat <<EOF | { echo hi | sh; }\n    ${CLI} images\n    EOF\n    cat <<EOF | cat <<OTHER | sh\n    ${CLI} build .\n    EOF\n    echo ok\n    OTHER\n    cat <<EOF | sh <<OTHER\n    ${CLI} pull alpine\n    EOF\n    echo ok\n    OTHER\n    { echo hi | sh; } <<EOF\n    ${CLI} push alpine\n    EOF\n`,
  });

  expect(findings).toStrictEqual([
    "filters.yaml:2 docker-command",
    "filters.yaml:2 docker-command",
    "filters.yaml:2 docker-command",
    "filters.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
    "producers.yaml:2 docker-command",
  ]);
});

/** @hime5 msch.test.docker-deep-ast.json-and-native-slices */
const flagsJsonAndNativeSlices = Effect.gen(function* flagsJsonAndNativeSlices() {
  const findings = yield* findingsFor({
    "scripts-arrays.json": `{"scripts":{"a":["echo ok",{"run":"${CLI} ps"}],"b":["echo ok","${CLI} images"],"c":["echo ok",{"command":"${CLI}","args":["build","."]}]}}\n`,
    "src/keyed_slices.go": `package p\nfunc f() { exec.Command("sh", []string{1: "${CLI} ps", 0: "-c"}...); exec.Command("sh", []string{"ignored", "-c", "${CLI} images"}[1:]...); exec.Command("sh", []string{"-c", "${CLI} build .", "ignored"}[:2]...); exec.Command("sh", []string{"-c", "echo ok", "${CLI} pull alpine"}[:2]...); }\n`,
    "src/slices_and_methods.rs": `fn f() { Command::new("sh").args(&["ignored", "-c", "${CLI} ps"][1..]); Command::new("sh").args(&["ignored", "-c", "${CLI} images"][1..=2]); Command::new("sh").arg("-c".to_string()).arg("${CLI} build .".to_owned()); Command::new("sh").args(["-c", "${CLI} pull alpine"].iter().copied()); Command::new("sh").args(["-c", "${CLI} push alpine"].clone()); Command::new("sh").args(["-c", "${CLI} logs web"].as_mut_slice()); Command::new("sh").args(&["-c", "echo ok", "${CLI} run alpine"][..2]); }\n`,
    "src/Slices.cs": `class C { void M() { Process.Start("sh".ToString(), new[] { "ignored", "-c", "${CLI} ps" }[1..].ToList()); } }\n`,
  });

  expect(findings).toStrictEqual([
    "scripts-arrays.json:1 docker-command",
    "scripts-arrays.json:1 docker-command",
    "scripts-arrays.json:1 docker-command",
    "src/Slices.cs:1 docker-command",
    "src/keyed_slices.go:2 docker-command",
    "src/keyed_slices.go:2 docker-command",
    "src/keyed_slices.go:2 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
    "src/slices_and_methods.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration seventeen deep AST forms", (it) => {
  it.effect(
    "handles compound shell producers/filters and skips function bodies and overridden stdin",
    () => flagsCompoundHeredocs,
  );

  it.effect(
    "handles JSON scripts arrays, Go keyed/sliced literals, Rust/C# range slices, and zero-arg methods",
    () => flagsJsonAndNativeSlices,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-eighteen-shell */
const handlesIterationEighteenShell = Effect.gen(function* handlesIterationEighteenShell() {
  const findings = yield* findingsFor({
    "positive.yaml": `svc:\n  run: |\n    sh 0<<EOF\n    ${CLI} ps\n    EOF\n    sh </dev/null <<EOF\n    ${CLI} images\n    EOF\n`,
    "negative.yaml": `svc:\n  run: |\n    cat <<EOF | sh -c "echo hi | sh"\n    ${CLI} ps\n    EOF\n    cat <<EOF | sh -c "sh <<OTHER"\n    ${CLI} images\n    EOF\n    cat <<EOF | sh -c "f() { sh; }"\n    ${CLI} build .\n    EOF\n    cat <<EOF | sh -c "echo hi | cat" | sh\n    ${CLI} pull alpine\n    EOF\n    sh 3<<EOF\n    ${CLI} push alpine\n    EOF\n    cat 3<<EOF | sh\n    ${CLI} logs web\n    EOF\n    cat <<EOF 0</dev/null | sh\n    ${CLI} run alpine\n    EOF\n    sh <<EOF 0</dev/null\n    ${CLI} exec web sh\n    EOF\n    coproc cat <<EOF | sh\n    ${CLI} stop web\n    EOF\n    cat <<EOF | coproc sh\n    ${CLI} rm web\n    EOF\n`,
  });

  expect(findings).toStrictEqual([
    "positive.yaml:2 docker-command",
    "positive.yaml:2 docker-command",
  ]);
});

/** @hime5 msch.test.docker-deep-ast.iteration-eighteen-data */
const flagsIterationEighteenDataForms = Effect.gen(function* flagsIterationEighteenDataForms() {
  const findings = yield* findingsFor({
    "nested-run.yaml": `steps:\n  - run:\n      - ["${CLI}", "ps"]\n  - run:\n      - ["echo ok", "${CLI} images"]\n`,
    "nested-run.toml": `[tasks.a]\nrun = [["${CLI}", "ps"]]\n[tasks.b]\nrun = ["echo ok", ["${CLI}", "images"]]\n[tasks.dev]\nrun = [["${CLI}", "build", "."]]\n`,
    "src/ranges.rs": `fn f() { Command::new("sh").args(&["-c", "${CLI} ps", "ignored"][..=1]); Command::new("sh").arg("-c").arg("${CLI} images".into::<String>()); Command::new("sh").args(["-c", "${CLI} build ."].iter().copied().collect::<Vec<_>>()); }\n`,
    "src/radices.go": `package p\nfunc f() { exec.Command("sh", []string{0x1: "${CLI} ps", 0x0: "-c"}...); exec.Command("sh", []string{"ignored", "-c", "${CLI} images"}[0x1:]...); exec.Command("sh", []string{"ignored", "-c", "${CLI} build ."}[0b1:]...); exec.Command("sh", []string{"ignored", "-c", "${CLI} pull alpine"}[0o1:]...); }\n`,
    "src/FromEnd.cs": `class C { void M() { Process.Start("sh", new[] { "ignored", "-c", "${CLI} ps" }[^2..].ToList<string>()); Process.Start("sh", new[] { "-c", "echo ok", "${CLI} images" }[..^1]); } }\n`,
  });

  expect(findings).toStrictEqual([
    "nested-run.toml:2 docker-command",
    "nested-run.toml:4 docker-command",
    "nested-run.toml:6 docker-command",
    "nested-run.yaml:3 docker-command",
    "nested-run.yaml:5 docker-command",
    "src/FromEnd.cs:1 docker-command",
    "src/radices.go:2 docker-command",
    "src/radices.go:2 docker-command",
    "src/radices.go:2 docker-command",
    "src/radices.go:2 docker-command",
    "src/ranges.rs:1 docker-command",
    "src/ranges.rs:1 docker-command",
    "src/ranges.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration eighteen deep AST forms", (it) => {
  it.effect(
    "filters non-stdin and overridden heredocs, parses nested shell scripts as ASTs, and isolates coproc",
    () => handlesIterationEighteenShell,
  );

  it.effect(
    "handles nested YAML/TOML run arrays, Rust ..=N/turbofish/collect, Go hex/oct/bin ints, and C# ^N/generics",
    () => flagsIterationEighteenDataForms,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-nineteen */
const flagsIterationNineteenSliceForms = Effect.gen(function* flagsIterationNineteenSliceForms() {
  const findings = yield* findingsFor({
    "src/paren_ranges.rs": `fn f() { Command::new("sh").args(&["ignored", "-c", "${CLI} ps"][(1..)]); Command::new("sh").args(&["-c", "${CLI} images", "ignored"][(..=1)]); }\n`,
    "src/ParenRanges.cs": `class C { void M() { Process.Start("sh", new[] { "ignored", "-c", "${CLI} ps" }[(1..3)]); } }\n`,
    "src/octal.go": `package p\nfunc f() { exec.Command("sh", []string{"a","b","c","d","e","f","g","h","-c","${CLI} ps"}[010:]...); exec.Command("sh", []string{"a","b","c","d","e","f","g","h","echo","ok","-c","${CLI} images"}[010:]...); exec.Command("sh", []string{010: "-c", 011: "${CLI} build ."}[0_10:]...); }\n`,
  });

  expect(findings).toStrictEqual([
    "src/ParenRanges.cs:1 docker-command",
    "src/octal.go:2 docker-command",
    "src/octal.go:2 docker-command",
    "src/paren_ranges.rs:1 docker-command",
    "src/paren_ranges.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration nineteen slice forms", (it) => {
  it.effect(
    "handles Rust and C# parenthesized ranges and Go legacy leading-0 octal bounds and keyed indices",
    () => flagsIterationNineteenSliceForms,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-twenty */
const flagsIterationTwentyForms = Effect.gen(function* flagsIterationTwentyForms() {
  const findings = yield* findingsFor({
    "src/callees.rs": `fn f() { Command::new::<&str>("sh").arg::<&str>("-c").arg("${CLI} ps"); Command::new("sh").args::<[&str; 2], _>(["-c", "${CLI} images"]); (Command::new)("sh").arg("-c").arg("${CLI} build ."); <std::process::Command>::new("sh").arg("-c").arg("${CLI} pull alpine"); }\n`,
    "src/callees.go": `package p\nfunc f() { (exec.Command)("sh", "-c", "${CLI} ps"); (exec).Command("sh", "-c", "${CLI} images"); }\n`,
    "src/Callees.cs": `class C { void M() { (Process.Start)("sh", new[] { "ignored", "-c", "${CLI} ps" }[(Index)^2..]); (Process).Start("sh", new[] { "ignored", "-c", "${CLI} images" }[1Ul..]); } }\n`,
    "src/sequence-tags.ts": `declare const $: any; declare const ChildProcess: any; (0, $)\`${CLI} ps\`; (0, ChildProcess.make)\`${CLI} images\`; (0, ChildProcess).make\`${CLI} build .\`;\n`,
  });

  expect(findings).toStrictEqual([
    "src/Callees.cs:1 docker-command",
    "src/Callees.cs:1 docker-command",
    "src/callees.go:2 docker-command",
    "src/callees.go:2 docker-command",
    "src/callees.rs:1 docker-command",
    "src/callees.rs:1 docker-command",
    "src/callees.rs:1 docker-command",
    "src/callees.rs:1 docker-command",
    "src/sequence-tags.ts:1 docker-command",
    "src/sequence-tags.ts:1 docker-command",
    "src/sequence-tags.ts:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration twenty callee, cast, and tag forms", (it) => {
  it.effect(
    "handles Rust turbofish/parenthesized/bracketed callees, Go/C# wrapped callees, C# Index casts/mixed suffixes, and TS SequenceExpression tags",
    () => flagsIterationTwentyForms,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-one */
const flagsIterationTwentyOneForms = Effect.gen(function* flagsIterationTwentyOneForms() {
  const findings = yield* findingsFor({
    "src/seq-spread.ts": `declare const ChildProcess: any; declare const exec: any; declare const spawn: any; ChildProcess[(0, "make")]\`${CLI} ps\`; exec((0, "${CLI} images")); spawn("sh", (0, [...["-c", (0, "${CLI} build .")]]));\n`,
    "src/QualifiedSpread.cs": `class C { void M() { new global:: /* c */ ProcessStartInfo("sh", "-c \\"${CLI} ps\\""); new System.Diagnostics. /* c */ ProcessStartInfo("sh", "-c \\"${CLI} images\\""); Process.Start("sh", [.. new[] { "-c", "${CLI} build ." }]); } }\n`,
    "src/deref.rs": `fn f() { Command::new("sh").arg(*&"-c").arg("${CLI} ps"); }\n`,
    "src/deref.go": `package p\nfunc f() { exec.Command("sh", *(&"-c"), "${CLI} ps"); }\n`,
  });

  expect(findings).toStrictEqual([
    "src/QualifiedSpread.cs:1 docker-command",
    "src/QualifiedSpread.cs:1 docker-command",
    "src/QualifiedSpread.cs:1 docker-command",
    "src/deref.go:2 docker-command",
    "src/deref.rs:1 docker-command",
    "src/seq-spread.ts:1 docker-command",
    "src/seq-spread.ts:1 docker-command",
    "src/seq-spread.ts:1 docker-command",
  ]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-one sequence, qualified, spread, and deref forms",
  (it) => {
    it.effect(
      "handles TS SequenceExpression/SpreadElement, C# qualified/alias names with comments and spread, and Rust/Go pointer deref",
      () => flagsIterationTwentyOneForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-two */
const flagsIterationTwentyTwoForms = Effect.gen(function* flagsIterationTwentyTwoForms() {
  const findings = yield* findingsFor({
    "src/Collections.cs": `class C { void M() { Process.Start("sh", new List<string> { "-c", "${CLI} ps" }); new ProcessStartInfo("sh", new List<string> { "-c", "${CLI} images" }); Process.Start("sh", [.. new List<string> { "-c", "${CLI} build ." }]); Process.Start("sh", new[] { "-c", "${CLI} pull alpine" } as string[]); Process.Start("sh", new[] { "-c", "${CLI} push alpine" }.AsReadOnly()); new ProcessStartInfo("sh", new() { "-c", "${CLI} run alpine" }); } }\n`,
    "src/blocks.rs": `fn f() { Command::new("sh").args({ ["-c", "${CLI} ps"] }); Command::new("sh").arg(unsafe { "-c" }).args(unsafe { ["${CLI} images"] }); Command::new("sh").arg(const { "-c" }).arg({ let _x = 1; "${CLI} build ." }); unsafe { Command::new("sh") }.arg("-c").arg("${CLI} pull alpine"); }\n`,
    "src/intconv.go": `package p\nfunc f() { exec.Command("sh", []string{int(1): "${CLI} ps", 0: "-c"}...) }\n`,
  });

  expect(findings).toStrictEqual([
    "src/Collections.cs:1 docker-command",
    "src/Collections.cs:1 docker-command",
    "src/Collections.cs:1 docker-command",
    "src/Collections.cs:1 docker-command",
    "src/Collections.cs:1 docker-command",
    "src/Collections.cs:1 docker-command",
    "src/blocks.rs:1 docker-command",
    "src/blocks.rs:1 docker-command",
    "src/blocks.rs:1 docker-command",
    "src/blocks.rs:1 docker-command",
    "src/intconv.go:2 docker-command",
  ]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-two collection init, as, block, intconv, and AsReadOnly",
  (it) => {
    it.effect(
      "handles C# List initializers/as/AsReadOnly, Rust block/unsafe_block, and Go int() keyed indices",
      () => flagsIterationTwentyTwoForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-three */
const flagsIterationTwentyThreeForms = Effect.gen(function* flagsIterationTwentyThreeForms() {
  const findings = yield* findingsFor({
    "src/nested_blocks.rs": `fn f() { Command::new("sh").arg({ { "-c" } }).arg("${CLI} ps"); Command::new("sh").arg({ unsafe { "-c" } /* c */ }).arg("${CLI} images"); Command::new("sh").args(&["x", "-c", "${CLI} build ."][unsafe { { 1 } }..]); { { Command::new("sh") } }.arg("-c").arg("${CLI} pull alpine"); ({ unsafe { Command::new("sh") } }).arg("-c").arg("${CLI} push alpine"); }\n`,
    "src/negative_blocks.rs": `fn f() { Command::new("sh").arg({ { "-c"; } }).arg("${CLI} ps"); { { Command::new("sh") }; }.arg("-c").arg("${CLI} images"); Command::new("sh").args(&["x", "-c", "${CLI} build ."][1.to_string()..]); }\n`,
    "src/negative_intconv.go": `package p\nfunc f() { exec.Command("sh", []string{string(1): "${CLI} ps", 0: "-c"}...); exec.Command("sh", []string{"x", "-c", "${CLI} images"}[string(1):]...); }\n`,
  });

  expect(findings).toStrictEqual([
    "src/nested_blocks.rs:1 docker-command",
    "src/nested_blocks.rs:1 docker-command",
    "src/nested_blocks.rs:1 docker-command",
    "src/nested_blocks.rs:1 docker-command",
    "src/nested_blocks.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-three nested Rust blocks and strict integer conversions",
  (it) => {
    it.effect(
      "tracks nested Rust block tails and builder chains while rejecting terminated blocks and string conversions in int bounds",
      () => flagsIterationTwentyThreeForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-four */
const flagsIterationTwentyFourForms = Effect.gen(function* flagsIterationTwentyFourForms() {
  const findings = yield* findingsFor({
    "src/vec_macros.rs": `fn f() { Command::new("sh").args(vec![("-c"), "${CLI} ps"]); Command::new("sh").args(vec![{ "-c" }, "${CLI} images"]); Command::new("sh").args(vec![{ { "-c" } }, { { "${CLI} build ." } }]); Command::new("sh").args(vec![unsafe { "-c" }, "${CLI} pull alpine"]); Command::new("sh").args(vec![{ "-c"; }, "${CLI} push alpine"]); Command::new("sh").args(std::vec!(("-c"), "${CLI} run alpine")); Command::new("sh").args(vec!["-c"; 0]); Command::new("sh").args(vec!["-c"; 0]).arg("${CLI} ps"); Command::new("sh").args(["-c"; 0]).arg("${CLI} ps"); Command::new("${CLI}").args(vec!["ps"; 0]); Command::new("${CLI}").args(["ps"; 0]); Command::new("sh").args(vec![..vec!["-c"; 0], "${CLI} ps"]); Command::new("${CLI}").args(vec!["ps"; 0x0]); }\n`,
  });

  expect(findings).toStrictEqual([
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
    "src/vec_macros.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration twenty-four Rust vec! macro AST re-parsing", (it) => {
  it.effect(
    "re-parses Rust vec! macro invocations as real ASTs while rejecting semicolon-terminated block elements",
    () => flagsIterationTwentyFourForms,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-six */
const flagsIterationTwentySixForms = Effect.gen(function* flagsIterationTwentySixForms() {
  const findings = yield* findingsFor({
    "src/non_go_calls.rs": `fn int(_: usize) -> usize { 0 } fn string(_: &str) -> &str { "echo" } fn f() { Command::new("sh").args(vec!["-c"; int(1)]).arg("${CLI} ps"); Command::new("sh").args(&["x", "-c", "${CLI} images"][int(1)..]); Command::new("sh").arg(string("-c")).arg("${CLI} build ."); }\n`,
    "apps/bare-cont/Containerfile": `FROM alpine\nRUN \\\n\\\n${CLI} ps\n`,
  });

  expect(findings).toStrictEqual(["apps/bare-cont/Containerfile:4 docker-command"]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-six Go-only conversions and bare continuations",
  (it) => {
    it.effect(
      "skips Go type conversions on Rust calls and keeps Containerfile offsets accurate across bare continuation lines",
      () => flagsIterationTwentySixForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-seven */
const flagsIterationTwentySevenForms = Effect.gen(function* flagsIterationTwentySevenForms() {
  const findings = yield* findingsFor({
    "cmd/octal.go": `package cmd\nimport "os/exec"\nfunc f() { _ = exec.Command("sh", "-\\143", "${CLI} ps"); _ = exec.Command("sh", string("-\\143"), "${CLI} images"); _ = exec.Command("sh", "-\\777", "${CLI} build ."); _ = exec.Command("sh", "\\000\\377", "${CLI} pull alpine"); }\n`,
    "src/non_go_octal.rs": `fn f() { Command::new("sh").args(["-\\143", "${CLI} ps"]); }\n`,
    "stdin_dup.yaml": `svc:\n  run: |\n    cat <<EOF | cat <&0 | sh\n    ${CLI} ps\n    EOF\n    cat <<EOF | sh 0<&0\n    ${CLI} images\n    EOF\n    cat <<EOF | cat <&3 | sh\n    ${CLI} build .\n    EOF\n    cat <<EOF | cat 0<&- | sh\n    ${CLI} pull alpine\n    EOF\n`,
    "apps/dup-stdin/Containerfile": `FROM alpine\nRUN cat <<EOF | cat <&0 | sh\n${CLI} build .\nEOF\n`,
  });

  expect(findings).toStrictEqual([
    "apps/dup-stdin/Containerfile:3 docker-command",
    "cmd/octal.go:3 docker-command",
    "cmd/octal.go:3 docker-command",
    "stdin_dup.yaml:2 docker-command",
    "stdin_dup.yaml:2 docker-command",
  ]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-seven Go octal escapes and stdin self-duplicates",
  (it) => {
    it.effect(
      "decodes valid 3-digit Go octal escapes only in Go and preserves heredoc stdin across <&0 and 0<&0",
      () => flagsIterationTwentySevenForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-eight */
const flagsIterationTwentyEightForms = Effect.gen(function* flagsIterationTwentyEightForms() {
  const findings = yield* findingsFor({
    "stdin_dup_forms.yaml": `svc:\n  run: |\n    cat <<EOF | sh 0>&0\n    ${CLI} ps\n    EOF\n    cat <<EOF | cat 0>&0 | sh\n    ${CLI} images\n    EOF\n    cat <<EOF | sh <&00\n    ${CLI} build .\n    EOF\n    cat <<EOF | cat 0<&0- | sh\n    ${CLI} pull alpine\n    EOF\n    cat <<EOF | sh 0>&0-\n    ${CLI} push alpine\n    EOF\n    cat <<EOF | sh 0>&1\n    ${CLI} logs web\n    EOF\n    cat <<EOF | sh 0<&03\n    ${CLI} stats\n    EOF\n`,
    "apps/dup-out-stdin/Containerfile": `FROM alpine\nRUN <<EOF 0>&0\n${CLI} build .\nEOF\n`,
  });

  expect(findings).toStrictEqual([
    "apps/dup-out-stdin/Containerfile:3 docker-command",
    "stdin_dup_forms.yaml:2 docker-command",
    "stdin_dup_forms.yaml:2 docker-command",
    "stdin_dup_forms.yaml:2 docker-command",
    "stdin_dup_forms.yaml:2 docker-command",
    "stdin_dup_forms.yaml:2 docker-command",
  ]);
});

layer(fixtureLayer)(
  "Docker iteration twenty-eight POSIX and bash stdin self-duplicate forms",
  (it) => {
    it.effect(
      "preserves heredoc stdin across 0>&0, <&00, 0<&0-, and 0>&0- while still treating 0>&1 and 0<&03 as overrides",
      () => flagsIterationTwentyEightForms,
    );
  },
);

/** @hime5 msch.test.docker-deep-ast.iteration-twenty-nine */
const flagsIterationTwentyNineForms = Effect.gen(function* flagsIterationTwentyNineForms() {
  const findings = yield* findingsFor({
    "src/continuations.rs": Arr.join("\n")([
      `fn f() {`,
      `  Command::new("d\\\nocker").arg("ps");`,
      `  Command::new("d\\\n  ocker").arg("ps");`,
      `  Command::new("d\\\r\n  ocker").arg("ps");`,
      `  Command::new("d\\\n  \\x6fcker").arg("ps");`,
      `  Command::new("s\\\nh").arg("-c").arg("${CLI} ps");`,
      `  Command::new("sh").arg("-c").arg("do\\\n  cker images");`,
      `  Command::new("sh").arg("-c").arg("do\\\r\ncker build .");`,
      `}`,
      ``,
    ]),
  });

  expect(findings).toStrictEqual([
    "src/continuations.rs:2 docker-command",
    "src/continuations.rs:4 docker-command",
    "src/continuations.rs:6 docker-command",
    "src/continuations.rs:8 docker-command",
    "src/continuations.rs:10 docker-command",
    "src/continuations.rs:12 docker-command",
    "src/continuations.rs:14 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration twenty-nine Rust string continuation escapes", (it) => {
  it.effect(
    "collapses backslash newline and following ASCII whitespace in Rust string literals",
    () => flagsIterationTwentyNineForms,
  );
});

/** @hime5 msch.test.docker-deep-ast.iteration-thirty */
const flagsIterationThirtyForms = Effect.gen(function* flagsIterationThirtyForms() {
  const findings = yield* findingsFor({
    "src/unicode_underscores.rs": Arr.join("\n")([
      `fn f() {`,
      `  Command::new("d\\u{6_f}cker").arg("ps");`,
      `  Command::new(c"d\\u{6_f}cker").arg("ps");`,
      `  Command::new("sh").arg("-c").arg("d\\u{6_f}cker ps");`,
      `  Command::new("d\\u{00_6f}cker").arg("ps");`,
      `  Command::new("d\\u{6f_}cker").arg("ps");`,
      `  Command::new("d\\u{6_f}c\\u{6_b}er").arg("ps");`,
      `  Command::new("d\\\n  \\u{6_f}cker").arg("ps");`,
      `  let _ = '\\u{6_f}'; let _ = '"'; Command::new("d\\u{6_f}cker").arg("ps");`,
      `  Command::new(r"d\\u{6_f}cker").arg("ps");`,
      `  Command::new("d\\u{_6f}cker").arg("ps");`,
      `  Command::new("d\\\\u{6_f}cker").arg("ps");`,
      `}`,
      ``,
    ]),
  });

  expect(findings).toStrictEqual([
    "src/unicode_underscores.rs:2 docker-command",
    "src/unicode_underscores.rs:3 docker-command",
    "src/unicode_underscores.rs:4 docker-command",
    "src/unicode_underscores.rs:5 docker-command",
    "src/unicode_underscores.rs:6 docker-command",
    "src/unicode_underscores.rs:7 docker-command",
    "src/unicode_underscores.rs:8 docker-command",
    "src/unicode_underscores.rs:10 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration thirty Rust underscored Unicode escapes", (it) => {
  it.effect(
    "normalizes valid underscored Rust Unicode escapes in strings and chars while leaving raw strings, leading underscores, and escaped backslashes untouched",
    () => flagsIterationThirtyForms,
  );
});
