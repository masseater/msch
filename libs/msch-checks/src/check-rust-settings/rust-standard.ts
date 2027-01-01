import { Predicate } from "effect";

/** @hime5 msch.rust-standard.deny */
const DENY = "deny";

/** @hime5 msch.rust-standard.allow */
const ALLOW = "allow";

/** @hime5 msch.rust-standard.group */
const GROUP = { level: DENY, priority: -1 } as const;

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
      unsafe_code: DENY,
      ambiguous_negative_literals: DENY,
      elided_lifetimes_in_paths: DENY,
      explicit_outlives_requirements: DENY,
      macro_use_extern_crate: DENY,
      non_ascii_idents: DENY,
      redundant_imports: DENY,
      redundant_lifetimes: DENY,
      single_use_lifetimes: DENY,
      trivial_casts: DENY,
      trivial_numeric_casts: DENY,
      unit_bindings: DENY,
      unused_import_braces: DENY,
      unused_lifetimes: DENY,
      unused_qualifications: DENY,
    },
  },
  {
    path: ["workspace", "lints", "clippy"],
    entries: {
      pedantic: GROUP,
      nursery: GROUP,
      allow_attributes: DENY,
      clone_on_ref_ptr: DENY,
      dbg_macro: DENY,
      get_unwrap: DENY,
      if_then_some_else_none: DENY,
      needless_raw_strings: DENY,
      rc_buffer: DENY,
      todo: DENY,
      unimplemented: DENY,
      unused_result_ok: DENY,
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
