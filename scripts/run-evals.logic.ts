// The pure rules behind run-evals.ts: arguments in, a plan or an error out, so every rule is tested with
// strings. A plugin's eval suite lives at the repository's `evals/<plugin>/`, outside the plugin folder,
// so the plugin a user installs carries none of it. `claude plugin eval` only reads a suite below the
// plugin (https://code.claude.com/docs/en/plugin-evals), so run-evals copies it there for one run.

/** The file run-evals writes into its temporary copy, so a copy left by a killed run is told apart from real files. */
export const COPY_MARKER = ".copied-by-run-evals";

/** The eval directory `claude plugin eval` reads when neither `--eval-dir` nor the manifest names one. */
export const PLUGIN_EVAL_DIR = "evals";

/** What one invocation asks for: the plugin, and the arguments passed on to `claude plugin eval`. */
export interface EvalRequest {
  plugin: string;
  evalArgs: string[];
}

export const USAGE = "usage: pnpm run eval <plugin> [claude plugin eval options…]";

/** A plugin name as it appears under `plugins/`: one path segment, no dot-dot, nothing that reads as an option. */
const PLUGIN_NAME = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Reads `<plugin> [options…]`. The suite's location is fixed by this script, so the options must not
 * move it: `--eval-dir` is refused rather than silently overridden.
 */
export function parseArgs(argv: readonly string[]): EvalRequest | { error: string } {
  // pnpm passes a lone `--` through when the caller writes `pnpm run eval -- …`; it means nothing here.
  const args = argv.filter((arg, index) => !(arg === "--" && index === 0));
  const [plugin, ...evalArgs] = args;
  if (plugin === undefined || plugin.startsWith("-")) return { error: `name the plugin first\n${USAGE}` };
  if (!PLUGIN_NAME.test(plugin) || plugin.includes("..")) return { error: `"${plugin}" is not a plugin name\n${USAGE}` };
  const evalDir = evalArgs.find((arg) => arg === "--eval-dir" || arg.startsWith("--eval-dir="));
  if (evalDir !== undefined) {
    return { error: `${evalDir.split("=")[0]} is set by this script: the suite is evals/${plugin}/, copied to plugins/${plugin}/${PLUGIN_EVAL_DIR}/ for the run` };
  }
  return { plugin, evalArgs };
}

/** What is at the copy's destination before a run: nothing, a copy a killed run left, or files this script did not put there. */
export type Destination = "absent" | "leftover" | "occupied";

export function classifyDestination(exists: boolean, hasMarker: boolean): Destination {
  if (!exists) return "absent";
  return hasMarker ? "leftover" : "occupied";
}

/**
 * The source entries the copy leaves out: earlier runs' results, which belong to the maintainer's clone,
 * not to the run.
 */
export function shouldCopy(relativePath: string): boolean {
  const first = relativePath.split(/[\\/]/)[0];
  return first !== "results";
}

/** The exit code to pass on: the child's own, or 128 plus the signal's number when a signal ended it, as a shell reports it. */
export function exitCodeFor(code: number | null, signalNumber: number | null): number {
  if (code !== null) return code;
  if (signalNumber !== null) return 128 + signalNumber;
  return 1;
}
