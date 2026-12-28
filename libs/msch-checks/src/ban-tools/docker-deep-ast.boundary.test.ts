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
