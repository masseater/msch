import { DECLARATION_EXTENSIONS } from "@r_masseater/glossary";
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
    DECLARATION_EXTENSIONS,
    Arr.findFirst((declaration) => Str.endsWith(builtExtensionOf(declaration))(built)),
    Option.map((declaration) => {
      const end = built.length - builtExtensionOf(declaration).length;
      return `${Str.slice(START, end)(built)}${declaration}`;
    }),
  );
