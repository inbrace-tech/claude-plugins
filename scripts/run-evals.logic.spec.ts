// Tests for run-evals' pure rules, with strings and no file system (`pnpm test`).

import { classifyDestination, exitCodeFor, parseArgs, shouldCopy } from "./run-evals.logic.ts";

describe("run-evals rules", () => {
  describe("parseArgs", () => {
    it("takes the plugin first and passes every other argument on, in order", () => {
      expect(parseArgs(["p", "--scaffold", "--tag", "sonnet-5-5", "--allow-tools", "Bash", "Write"])).toEqual({
        plugin: "p",
        evalArgs: ["--scaffold", "--tag", "sonnet-5-5", "--allow-tools", "Bash", "Write"],
      });
    });

    it("drops a leading -- that pnpm passes through", () => {
      expect(parseArgs(["--", "p", "--runs", "1"])).toEqual({ plugin: "p", evalArgs: ["--runs", "1"] });
    });

    it("keeps a -- that comes after the plugin", () => {
      expect(parseArgs(["p", "--", "x"])).toEqual({ plugin: "p", evalArgs: ["--", "x"] });
    });

    it("refuses a missing plugin or an option in its place", () => {
      expect(parseArgs([])).toHaveProperty("error", expect.stringMatching(/name the plugin first/));
      expect(parseArgs(["--scaffold"])).toHaveProperty("error", expect.stringMatching(/name the plugin first/));
    });

    it("refuses a name that is not one plugin folder", () => {
      for (const name of ["../p", "a/b", "..", "P"]) expect(parseArgs([name])).toHaveProperty("error", expect.stringMatching(/is not a plugin name/));
    });

    it("refuses --eval-dir in either form, since the script places the suite", () => {
      expect(parseArgs(["p", "--eval-dir", "x"])).toHaveProperty("error", expect.stringMatching(/^--eval-dir is set by this script: the suite is evals\/p\//));
      expect(parseArgs(["p", "--eval-dir=x"])).toHaveProperty("error", expect.stringMatching(/^--eval-dir is set by this script/));
    });
  });

  describe("classifyDestination", () => {
    it("tells nothing, a marked leftover and someone else's files apart", () => {
      expect(classifyDestination(false, false)).toBe("absent");
      expect(classifyDestination(true, true)).toBe("leftover");
      expect(classifyDestination(true, false)).toBe("occupied");
    });
  });

  describe("shouldCopy", () => {
    it("copies the suite and leaves earlier results out", () => {
      expect(shouldCopy("")).toBe(true);
      expect(shouldCopy("sonnet-5-5/full-audit/prompt.md")).toBe(true);
      expect(shouldCopy("scaffold-fixture.sh")).toBe(true);
      expect(shouldCopy("results")).toBe(false);
      expect(shouldCopy("results/2026-12-04/report.html")).toBe(false);
      expect(shouldCopy("sonnet-5-5/results")).toBe(true);
    });
  });

  describe("exitCodeFor", () => {
    it("passes the run's code on, and reports a signal as a shell does", () => {
      expect(exitCodeFor(0, null)).toBe(0);
      expect(exitCodeFor(2, null)).toBe(2);
      expect(exitCodeFor(null, 2)).toBe(130);
      expect(exitCodeFor(null, null)).toBe(1);
    });
  });
});
