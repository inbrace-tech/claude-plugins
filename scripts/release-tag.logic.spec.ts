// Tests for release-tag's pure rules, with strings (`pnpm test`).

import {
  branchesToMove,
  branchRemedy,
  expectedTags,
  lsRemoteHeads,
  lsRemoteTags,
  planTags,
  releaseTag,
  signedTagEnv,
  stableBranch,
  tagPlugin,
  unsignedRemedy,
} from "./release-tag.logic.ts";

describe("release-tag rules", () => {
  describe("signedTagEnv", () => {
    it("adds tag.gpgSign=true as the first git config entry", () => {
      expect(signedTagEnv({ HOME: "/h" })).toEqual({ HOME: "/h", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "tag.gpgSign", GIT_CONFIG_VALUE_0: "true" });
    });

    it("appends after entries already in the environment", () => {
      const env = signedTagEnv({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "c" });
      expect(env).toMatchObject({ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_KEY_1: "tag.gpgSign", GIT_CONFIG_VALUE_1: "true" });
    });

    it("starts over from an unreadable count", () => {
      expect(signedTagEnv({ GIT_CONFIG_COUNT: "x" })).toMatchObject({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "tag.gpgSign" });
    });
  });

  it("releaseTag is Changesets' workspace form, scoped names included", () => {
    expect(releaseTag("inbrace-model-upgrade", "0.5.1")).toBe("inbrace-model-upgrade@0.5.1");
    expect(releaseTag("@scope/p", "1.0.0")).toBe("@scope/p@1.0.0");
  });

  it("expectedTags reads each package and reports one it cannot", () => {
    const packages = [
      { path: "plugins/p/package.json", text: '{"name":"p","version":"1.0.0"}' },
      { path: "plugins/q/package.json", text: '{"name":"q"}' },
      { path: "plugins/r/package.json", text: "{" },
      { path: "plugins/s/package.json", text: "null" },
    ];
    expect(expectedTags(packages)).toEqual({
      tags: ["p@1.0.0"],
      errors: ['plugins/q/package.json: needs a "name" and a "version"', "plugins/r/package.json: not valid JSON", 'plugins/s/package.json: needs a "name" and a "version"'],
    });
  });

  it("lsRemoteTags reads tag names and folds peeled lines", () => {
    const output = "aaa\trefs/tags/p@1.0.0\nbbb\trefs/tags/p@1.0.0^{}\nccc\trefs/tags/@s/q@2.0.0\nddd\trefs/heads/main\n";
    expect([...lsRemoteTags(output)]).toEqual(["p@1.0.0", "@s/q@2.0.0"]);
    expect(lsRemoteTags("").size).toBe(0);
  });

  describe("planTags", () => {
    it("pushes a tag that exists here but not on origin, as after a failed push", () => {
      expect(planTags(["p@1.0.0"], new Set(), new Set(["p@1.0.0"]))).toEqual({ published: [], push: ["p@1.0.0"], missing: [] });
    });

    it("checks a tag already on origin instead of passing it silently", () => {
      expect(planTags(["p@1.0.0"], new Set(["p@1.0.0"]), new Set(["p@1.0.0"]))).toEqual({ published: ["p@1.0.0"], push: [], missing: [] });
    });

    it("reports a tag that is nowhere", () => {
      expect(planTags(["p@1.0.0", "q@2.0.0"], new Set(["q@2.0.0"]), new Set())).toEqual({ published: ["q@2.0.0"], push: [], missing: ["p@1.0.0"] });
    });
  });

  it("unsignedRemedy says how to delete and re-cut the tag", () => {
    expect(unsignedRemedy("p@1.0.0")).toBe(
      "p@1.0.0 is on origin but not a signed tag: delete it (`git push origin :refs/tags/p@1.0.0` and `git tag --delete p@1.0.0`), then run `pnpm run release` again",
    );
  });

  describe("stable branches", () => {
    it("names the plugin of a tag, a scoped one included", () => {
      expect(tagPlugin("inbrace-model-upgrade@0.9.3")).toBe("inbrace-model-upgrade");
      expect(tagPlugin("@scope/p@1.0.0")).toBe("@scope/p");
    });

    it("puts each plugin's branch under stable/", () => {
      expect(stableBranch("inbrace-model-upgrade")).toBe("stable/inbrace-model-upgrade");
    });

    it("reads branches from ls-remote --heads and ignores other refs", () => {
      const heads = lsRemoteHeads("a1\trefs/heads/main\nb2\trefs/heads/stable/p\nc3\trefs/tags/p@1.0.0\n\n");
      expect([...heads]).toEqual([
        ["main", "a1"],
        ["stable/p", "b2"],
      ]);
    });

    it("moves a branch that is missing or elsewhere, and leaves one already at its commit", () => {
      const targets = [
        { branch: "stable/a", commit: "1" },
        { branch: "stable/b", commit: "2" },
        { branch: "stable/c", commit: "3" },
      ];
      const remote = new Map([
        ["stable/a", "1"],
        ["stable/b", "0"],
      ]);
      expect(branchesToMove(targets, remote)).toEqual([
        { branch: "stable/b", commit: "2" },
        { branch: "stable/c", commit: "3" },
      ]);
    });

    it("explains a refused move without suggesting a force push", () => {
      const remedy = branchRemedy(["stable/p"]);
      expect(remedy).toMatch(/origin refused to move stable\/p/);
      expect(remedy).not.toMatch(/--force/);
    });
  });
});
