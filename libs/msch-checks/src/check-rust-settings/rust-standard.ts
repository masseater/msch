import { Predicate } from "effect";

/** @hime5 msch.rust-standard.warn */
const WARN = "warn";

/** @hime5 msch.rust-standard.allow */
const ALLOW = "allow";

/** @hime5 msch.rust-standard.group */
const GROUP = { level: WARN, priority: -1 } as const;

/** @hime5 msch.rust-standard.setting */
export type RustSetting = string | number | boolean | Readonly<{ level: string; priority: number }>;

/** @hime5 msch.rust-standard.table */
export interface RustTable {
  readonly path: readonly string[];
  readonly entries: Readonly<Record<string, RustSetting>>;
}

/** @hime5 msch.rust-standard.tables */
export const RUST_TABLES: readonly RustTable[] = [
  {
    path: ["workspace", "lints", "rust"],
    entries: {
      unsafe_code: "deny",
      ambiguous_negative_literals: WARN,
      elided_lifetimes_in_paths: WARN,
      explicit_outlives_requirements: WARN,
      macro_use_extern_crate: WARN,
      non_ascii_idents: WARN,
      redundant_imports: WARN,
      redundant_lifetimes: WARN,
      single_use_lifetimes: WARN,
      trivial_casts: WARN,
      trivial_numeric_casts: WARN,
      unit_bindings: WARN,
      unused_import_braces: WARN,
      unused_lifetimes: WARN,
      unused_qualifications: WARN,
    },
  },
  {
    path: ["workspace", "lints", "clippy"],
    entries: {
      pedantic: GROUP,
      nursery: GROUP,
      allow_attributes: WARN,
      clone_on_ref_ptr: WARN,
      dbg_macro: WARN,
      get_unwrap: WARN,
      if_then_some_else_none: WARN,
      needless_raw_strings: WARN,
      rc_buffer: WARN,
      todo: WARN,
      unimplemented: WARN,
      unused_result_ok: WARN,
      cast_possible_truncation: ALLOW,
      cast_possible_wrap: ALLOW,
      cast_precision_loss: ALLOW,
      cast_sign_loss: ALLOW,
      future_not_send: ALLOW,
      imprecise_flops: ALLOW,
      many_single_char_names: ALLOW,
      missing_errors_doc: ALLOW,
      missing_panics_doc: ALLOW,
      needless_range_loop: ALLOW,
      option_if_let_else: ALLOW,
      significant_drop_tightening: ALLOW,
      similar_names: ALLOW,
      suboptimal_flops: ALLOW,
    },
  },
  { path: ["profile", "dev"], entries: { debug: 0, incremental: false } },
  {
    path: ["profile", "release"],
    entries: { "codegen-units": 1, lto: "fat", strip: "symbols" },
  },
];

export const settingText = (value: RustSetting): string => {
  if (typeof value === "object") {
    return `{ level = "${value.level}", priority = ${String(value.priority)} }`;
  }
  if (Predicate.isString(value)) {
    return `"${value}"`;
  }
  return String(value);
};
