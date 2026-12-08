import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A release tag builds from several version strings. If they drift, the
// installer, the About box and the crates disagree about what shipped.
const root = join(import.meta.dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const RELEASE = "0.3.3";

describe("release version", () => {
  it("is the same everywhere a build reads it", () => {
    const lock = read("Cargo.lock");
    const locked = (name) => {
      const m = lock.match(new RegExp(`name = "${name}"\r?\nversion = "([^"]+)"`));
      return m && m[1];
    };
    const workspace = read("Cargo.toml").match(
      /\[workspace\.package\][^[]*?^version = "([^"]+)"/m,
    );
    expect({
      packageJson: JSON.parse(read("package.json")).version,
      tauriConf: JSON.parse(read("src-tauri/tauri.conf.json")).version,
      workspace: workspace && workspace[1],
      lockApp: locked("markthecrab"),
      lockCore: locked("markdown-core"),
      lockWasm: locked("markthecrab-wasm"),
    }).toEqual({
      packageJson: RELEASE,
      tauriConf: RELEASE,
      workspace: RELEASE,
      lockApp: RELEASE,
      lockCore: RELEASE,
      lockWasm: RELEASE,
    });
  });

  it("is inherited by every crate, so none can drift", () => {
    for (const p of [
      "src-tauri/Cargo.toml",
      "crates/markdown-core/Cargo.toml",
      "crates/wasm-bindings/Cargo.toml",
    ]) {
      expect(read(p), p).toMatch(/^version\.workspace = true$/m);
    }
  });
});
