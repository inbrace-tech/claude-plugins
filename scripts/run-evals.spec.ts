// End-to-end tests: run run-evals in throwaway fixture trees with a stand-in `claude` on PATH, so no
// model is called and nothing reaches the network (`pnpm test`). The pure rules are tested with strings
// in run-evals.logic.spec.ts.

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { COPY_MARKER } from "./run-evals.logic.ts";

describe("run-evals, end to end", () => {
  const script = join(import.meta.dirname, "run-evals.ts");

  /**
   * A one-plugin tree with its suite at `evals/p/`, and a stand-in `claude` that records where it ran,
   * its arguments and the suite it saw, writes a result as `claude plugin eval` does, and exits with
   * the code in `FAKE_CLAUDE_EXIT`.
   */
  function fixture(onTestFinished: (fn: () => void) => void): { root: string; bin: string; log: string } {
    const root = mkdtempSync(join(tmpdir(), "run-evals-"));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, "plugins", "p", ".claude-plugin"), { recursive: true });
    writeFileSync(join(root, "plugins", "p", ".claude-plugin", "plugin.json"), '{\n  "name": "p"\n}\n');
    mkdirSync(join(root, "evals", "p", "case-a", "graders"), { recursive: true });
    writeFileSync(join(root, "evals", "p", "case-a", "prompt.md"), "Do the thing.\n");
    mkdirSync(join(root, "evals", "p", "results", "old"), { recursive: true });
    writeFileSync(join(root, "evals", "p", "results", "old", "aggregate-result.json"), "{}\n");

    const bin = join(root, "bin");
    const log = join(root, "claude.log");
    mkdirSync(bin);
    const fake = [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      `{ echo "cwd=$PWD"; echo "args=$*"; ls -A evals | sort | tr '\\n' ' '; echo; } > "${log}"`,
      "mkdir -p evals/results/run-1",
      "echo '{}' > evals/results/run-1/aggregate-result.json",
      'exit "${FAKE_CLAUDE_EXIT:-0}"',
    ].join("\n");
    writeFileSync(join(bin, "claude"), `${fake}\n`);
    chmodSync(join(bin, "claude"), 0o755);
    return { root, bin, log };
  }

  const run = (cwd: string, bin: string, args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, ...env },
    });

  it("runs claude plugin eval from the plugin on a copy of the suite, keeps the results and removes the copy", ({ onTestFinished }) => {
    const { root, bin, log } = fixture(onTestFinished);
    const result = run(root, bin, ["p", "--scaffold", "--tag", "sonnet-5-5"]);
    expect(result.stderr).not.toMatch(/run-evals: (?!removing)/);
    expect(result.status).toBe(0);

    const [cwd, args, seen] = readFileSync(log, "utf8").trim().split("\n");
    expect(cwd).toBe(`cwd=${join(root, "plugins", "p")}`);
    expect(args).toBe("args=plugin eval . --scaffold --tag sonnet-5-5");
    // The run saw the suite and the marker, and none of the earlier results.
    expect(seen?.trim()).toBe(`${COPY_MARKER} case-a`);

    expect(existsSync(join(root, "plugins", "p", "evals"))).toBe(false);
    expect(readdirSync(join(root, "evals", "p", "results")).sort()).toEqual(["old", "run-1"]);
  });

  it("passes a failing run's exit code on and still removes the copy", ({ onTestFinished }) => {
    const { root, bin } = fixture(onTestFinished);
    const result = run(root, bin, ["p"], { FAKE_CLAUDE_EXIT: "2" });
    expect(result.status).toBe(2);
    expect(existsSync(join(root, "plugins", "p", "evals"))).toBe(false);
    expect(existsSync(join(root, "evals", "p", "results", "run-1", "aggregate-result.json"))).toBe(true);
  });

  it("removes a copy a killed run left, keeping its results, then runs", ({ onTestFinished }) => {
    const { root, bin } = fixture(onTestFinished);
    const stale = join(root, "plugins", "p", "evals");
    mkdirSync(join(stale, "results", "killed"), { recursive: true });
    writeFileSync(join(stale, COPY_MARKER), "");
    writeFileSync(join(stale, "stale.md"), "");

    const result = run(root, bin, ["p"]);
    expect(result.stderr).not.toMatch(/run-evals: (?!removing)/);
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/removing the copy an earlier run left/);
    expect(existsSync(stale)).toBe(false);
    expect(readdirSync(join(root, "evals", "p", "results")).sort()).toEqual(["killed", "old", "run-1"]);
  });

  it("refuses, and deletes nothing, when plugins/<plugin>/evals/ holds files it did not put there", ({ onTestFinished }) => {
    const { root, bin, log } = fixture(onTestFinished);
    mkdirSync(join(root, "plugins", "p", "evals"));
    writeFileSync(join(root, "plugins", "p", "evals", "mine.md"), "keep me\n");

    const result = run(root, bin, ["p"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/was not made by this script/);
    expect(readFileSync(join(root, "plugins", "p", "evals", "mine.md"), "utf8")).toBe("keep me\n");
    expect(existsSync(log)).toBe(false);
  });

  it("exits 1 when the plugin has no suite", ({ onTestFinished }) => {
    const { root, bin } = fixture(onTestFinished);
    rmSync(join(root, "evals", "p"), { recursive: true });
    const result = run(root, bin, ["p"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/no eval suite at evals\/p\//);
  });

  it("exits 2 on --eval-dir, and outside the repository root", ({ onTestFinished }) => {
    const { root, bin } = fixture(onTestFinished);
    expect(run(root, bin, ["p", "--eval-dir", "x"]).status).toBe(2);
    expect(run(join(root, "plugins"), bin, ["p"]).status).toBe(2);
  });
});
