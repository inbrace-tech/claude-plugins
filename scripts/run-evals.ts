#!/usr/bin/env node
// Runs a plugin's eval suite, which lives at the repository's `evals/<plugin>/` so the plugin a user
// installs carries none of it. `claude plugin eval` only reads a suite below the plugin, so this copies
// `evals/<plugin>/` to `plugins/<plugin>/evals/` (gitignored), runs `claude plugin eval .` from the
// plugin folder with the arguments given, moves the run's results back to `evals/<plugin>/results/`
// (gitignored) and removes the copy, whether the run passed, failed or was interrupted. The rules live in
// run-evals.logic.ts. Run from the repository root:
//   pnpm run eval <plugin> [claude plugin eval options…]
// The suite and how to run it are described in docs/eval-suite.md.
// Exit codes: the run's own; 1 the suite is missing or the copy's place is taken; 2 bad arguments or not
// run from the repository root.

import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { join, relative } from "node:path";
import { COPY_MARKER, PLUGIN_EVAL_DIR, classifyDestination, exitCodeFor, parseArgs, shouldCopy } from "./run-evals.logic.ts";

const root = process.cwd();

if (!existsSync(join(root, "plugins")) || !existsSync(join(root, "evals"))) {
  console.error("run-evals: no plugins/ and evals/ directories here; run it from the repository root");
  process.exit(2);
}

const request = parseArgs(process.argv.slice(2));
if ("error" in request) {
  console.error(`run-evals: ${request.error}`);
  process.exit(2);
}

const { plugin, evalArgs } = request;
const pluginDir = join(root, "plugins", plugin);
const suite = join(root, "evals", plugin);
const copy = join(pluginDir, PLUGIN_EVAL_DIR);
const results = join(suite, "results");

if (!existsSync(join(pluginDir, ".claude-plugin", "plugin.json"))) {
  console.error(`run-evals: plugins/${plugin} is not a plugin`);
  process.exit(1);
}
if (!existsSync(suite)) {
  console.error(`run-evals: no eval suite at evals/${plugin}/`);
  process.exit(1);
}

const destination = classifyDestination(existsSync(copy), existsSync(join(copy, COPY_MARKER)));
if (destination === "occupied") {
  console.error(`run-evals: plugins/${plugin}/${PLUGIN_EVAL_DIR}/ exists and was not made by this script; move it away and run again`);
  process.exit(1);
}
if (destination === "leftover") {
  // A copy a killed run left behind: its results are kept, then it goes.
  console.error(`run-evals: removing the copy an earlier run left at plugins/${plugin}/${PLUGIN_EVAL_DIR}/`);
  cleanUp();
}

/** Moves any results the run wrote inside the copy back to the suite, then removes the copy. Safe to call twice. */
function cleanUp(): void {
  if (!existsSync(copy)) return;
  const written = join(copy, "results");
  if (existsSync(written)) {
    mkdirSync(results, { recursive: true });
    for (const entry of readdirSync(written)) {
      const target = join(results, entry);
      if (existsSync(target)) rmSync(target, { recursive: true, force: true });
      renameSync(join(written, entry), target);
      console.log(`run-evals: results in evals/${plugin}/results/${entry}/`);
    }
  }
  rmSync(copy, { recursive: true, force: true });
}

// Registered before the copy exists, so no path out of the process leaves it behind.
process.on("exit", cleanUp);

cpSync(suite, copy, { recursive: true, filter: (source) => shouldCopy(relative(suite, source)) });
writeFileSync(join(copy, COPY_MARKER), "Temporary copy of the repository's evals/ suite; run-evals removes it after the run.\n");

const child = spawn("claude", ["plugin", "eval", ".", ...evalArgs], { cwd: pluginDir, stdio: "inherit" });

// Ctrl-C reaches the whole foreground process group, so the run gets it directly; this process waits
// for the run to end and cleans up instead of dying first. A signal sent to this process alone is passed on.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (signal !== "SIGINT") child.kill(signal);
  });
}

child.on("error", (error) => {
  console.error(`run-evals: could not start claude: ${error.message}`);
  process.exit(1);
});

child.on("close", (code, signal) => {
  cleanUp();
  process.exit(exitCodeFor(code, signal === null ? null : (constants.signals[signal] ?? null)));
});
