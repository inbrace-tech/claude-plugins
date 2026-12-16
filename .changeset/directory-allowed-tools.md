---
"inbrace-model-upgrade": patch
---

The plugin meets the plugin directory's policy for community plugins: the skills pre-approve only Read, Grep and Glob, so a skill no longer pre-approves the next stage of the audit and Claude Code may ask before starting it; and the `batch-auditor` and `finding-verifier` agents no longer set `omitClaudeMd`, which the directory refuses, so they load the audited project's CLAUDE.md files at startup.
