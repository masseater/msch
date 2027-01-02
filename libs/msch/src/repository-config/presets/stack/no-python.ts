import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.no-python */
export const noPython = definePreset({
  reason: "道具は TypeScript と Rust で書き、Python を使わない",
  parts: {
    bannedFiles: {
      files: [
        "**/*.{py,pyi,pyw,pyx,ipynb}",
        "**/{pyproject.toml,uv.lock,uv.toml,poetry.lock,Pipfile,Pipfile.lock}",
        "**/{setup.cfg,tox.ini,pytest.ini,.python-version}",
        "**/requirements*.txt",
      ],
    },
  },
});
