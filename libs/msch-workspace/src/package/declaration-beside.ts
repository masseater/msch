import { declarationSuffixes } from "@r_masseater/hime5/declaration-files";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.declaration-beside.start */
const START = 0;

/** @hime5 msch.declaration-beside.declaration-mark */
const DECLARATION_MARK = ".d";

const builtExtensionOf = (declaration: string): string =>
  pipe(declaration, Str.replace(DECLARATION_MARK, ""), Str.replace("ts", "js"));

/** @internal */
export const declarationBeside = (built: string): Option.Option<string> =>
  pipe(
    declarationSuffixes(),
    Arr.findFirst((declaration) => Str.endsWith(builtExtensionOf(declaration))(built)),
    Option.map((declaration) => {
      const end = built.length - builtExtensionOf(declaration).length;
      return `${Str.slice(START, end)(built)}${declaration}`;
    }),
  );
