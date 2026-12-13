/**
 * Fail when the frozen design lock claims a git tag that does not exist.
 *
 * `docs/design-lock.md` freezes a version and names the tag that carries it.
 * Nothing checked that pairing, so the header drifted: five versions in a row
 * asserted tags that were never created, and a reader could not tell a frozen
 * state from a claim. This compares the claim against git.
 *
 * The tag must also point at a commit where that version is the current one,
 * so a tag placed on the wrong commit is caught, not just a missing tag.
 *
 * Run with `pnpm design:check`. It needs history: a shallow clone cannot show
 * what a tag points at, so CI checks out with `fetch-depth: 0`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LOCK_PATH = "docs/design-lock.md";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export interface LockHeader {
  version: string;
  tag: string;
}

/** Read the frozen version and the tag it claims, from the header block. */
export function parseLockHeader(text: string): LockHeader {
  const version = /^- Version: `([^`]+)`$/m.exec(text)?.[1];
  const tag = /^- Git tag: `([^`]+)`$/m.exec(text)?.[1];
  if (!version) throw new Error("The lock has no `- Version:` header line.");
  if (!tag) throw new Error("The lock has no `- Git tag:` header line.");
  return { version, tag };
}

/** The version a lock file declares as current in its title. */
export function declaredVersion(text: string): string | undefined {
  return /^# Design Lock — (\S+)$/m.exec(text)?.[1];
}

/** `design-v1.122` and `v1.122` name the same freeze. */
export function bareVersion(value: string): string {
  return value.replace(/^design-/, "");
}

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" });
}

function isGitCheckout(): boolean {
  try {
    git(["rev-parse", "--git-dir"]);
    return true;
  } catch {
    return false;
  }
}

function main(): void {
  if (!isGitCheckout()) {
    console.log("design:check skipped — not a git checkout.");
    return;
  }

  const text = readFileSync(resolve(repoRoot, LOCK_PATH), "utf8");
  const { version, tag } = parseLockHeader(text);
  const problems: string[] = [];

  if (version !== tag) {
    problems.push(
      `The header names version ${version} but claims tag ${tag}. They must match.`,
    );
  }

  const tags = git(["tag", "--list", tag]).trim();
  if (!tags) {
    problems.push(
      `Tag ${tag} does not exist. Create it at the commit that introduced ${version}:\n` +
        `  git tag ${tag} <commit>\n` +
        `If ${version} is not frozen yet, remove the \`- Git tag:\` claim instead.`,
    );
  } else {
    let taggedVersion: string | undefined;
    try {
      taggedVersion = declaredVersion(
        git(["show", `${tag}:${LOCK_PATH}`]),
      );
    } catch {
      problems.push(
        `Tag ${tag} does not contain ${LOCK_PATH}; it points before the file existed.`,
      );
    }
    if (taggedVersion && bareVersion(taggedVersion) !== bareVersion(version)) {
      problems.push(
        `Tag ${tag} points at a state that declares ${taggedVersion}, not ${version}.`,
      );
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`error: ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`design:check ok — ${version} is frozen at tag ${tag}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
