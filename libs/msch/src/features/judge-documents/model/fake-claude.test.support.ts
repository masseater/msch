import { NodeFileSystem } from "@effect/platform-node-shared";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Order,
  Schema,
  String as Str,
  pipe,
} from "effect";

const MODE_INDEX = 2;
const NEXT = 1;
const FAILED = 3;
const QUOTE = "Always run the check.";
const MARKDOWN = ".md";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const optionAfter = (args: readonly string[], flag: string): string =>
  pipe(
    Arr.findFirstIndex(args, (arg) => arg === flag),
    Option.flatMap((index) => Arr.get(args, index + NEXT)),
    Option.getOrElse(() => ""),
  );

const answerOf = (mode: string, report: string): object => {
  if (mode === "violation") {
    return { verdict: "violation", quote: QUOTE, reason: report };
  }
  if (mode === "invented") {
    return { verdict: "violation", quote: "Text that no file holds.", reason: report };
  }
  if (mode === "unknown") {
    return { verdict: "unknown", quote: "", reason: "Not enough to decide." };
  }
  return { verdict: "pass", quote: "", reason: report };
};

const reportOf = Effect.fn("reportOf")(function* reportOf(args: readonly string[]) {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* fs.readDirectory(process.cwd(), { recursive: true });
  const names = pipe(
    files,
    Arr.filter(Str.endsWith(MARKDOWN)),
    (found) => Arr.sort(found, Order.String),
    Arr.join(","),
  );
  return `files=${names} restricted=${String(args.includes("--restricted"))} tools=${optionAfter(args, "--tools")} model=${optionAfter(args, "--model")}`;
});

const program = Effect.gen(function* run() {
  const mode = pipe(
    Arr.get(process.argv, MODE_INDEX),
    Option.getOrElse(() => ""),
  );
  if (mode === "crash") {
    yield* Console.error("claude: boom");
    process.exitCode = FAILED;
    return;
  }
  const report = yield* reportOf(process.argv);
  const text = yield* encodeJson({
    is_error: mode === "error",
    structured_output: answerOf(mode, report),
  });
  yield* Console.log(text);
});

Effect.runFork(program.pipe(Effect.provide(NodeFileSystem.layer)));
