const { execSync } = require('node:child_process');
const path = require('node:path');

// Every hook is a fresh process, so each run resolves the project from scratch,
// and on Windows each git process costs 100-300 ms. Resolving a project used to
// start 17 of them in a row because the same repository was asked the same
// question many times. Ask git each distinct question once per process. The
// answers still come from git itself, so worktrees, submodules, config
// includes, URL rewrites and ownership checks behave exactly as git decides.

function runGit(args, cwd) {
  return execSync(`git ${args}`, {
    cwd,
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  }).trim();
}

const gitRootCache = new Map();

function resolveGitRoot(cwd, isolateWorktrees) {
  try {
    if (isolateWorktrees) {
      return runGit('rev-parse --show-toplevel', cwd) || null;
    }

    // One process answers both questions in the common case. If it fails,
    // for example inside the .git folder itself, ask them one at a time as
    // before so every result stays the one git gives for that question.
    let gitCommonDir;
    let toplevel;
    try {
      [gitCommonDir, toplevel] = runGit(
        'rev-parse --git-common-dir --show-toplevel',
        cwd,
      ).split(/\r?\n/);
    } catch {
      gitCommonDir = runGit('rev-parse --git-common-dir', cwd);
    }
    const getToplevel = () =>
      toplevel === undefined ? runGit('rev-parse --show-toplevel', cwd) : toplevel;

    if (gitCommonDir === '.git') {
      return getToplevel() || null;
    }

    const resolved = path.resolve(cwd, gitCommonDir);
    if (
      path.basename(resolved) === '.git' &&
      !resolved.includes(`${path.sep}.git${path.sep}`)
    ) {
      return path.dirname(resolved);
    }

    return getToplevel() || null;
  } catch {
    return null;
  }
}

function getGitRoot(cwd) {
  const isolateWorktrees = process.env.SUPERMEMORY_ISOLATE_WORKTREES === 'true';
  const key = `${isolateWorktrees}\n${path.resolve(cwd)}`;
  if (!gitRootCache.has(key)) {
    gitRootCache.set(key, resolveGitRoot(cwd, isolateWorktrees));
  }
  return gitRootCache.get(key);
}

const originUrlCache = new Map();

// The output of `git remote get-url origin` run in `cwd`, or null when git
// reports an error (no origin, not a repository).
function getGitOriginUrl(cwd) {
  const key = path.resolve(cwd);
  if (!originUrlCache.has(key)) {
    let url = null;
    try {
      url = runGit('remote get-url origin', cwd);
    } catch {}
    originUrlCache.set(key, url);
  }
  return originUrlCache.get(key);
}

module.exports = { getGitRoot, getGitOriginUrl };
