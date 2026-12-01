import {
  isNoUpstreamError,
  stripCredentialsFromMessage
} from '../../../../shared/git/remotes/git-remote-error'
import {
  resolveEffectiveGitUpstream,
  type GitCommandRunner
} from '../../../../shared/git/remotes/git-effective-upstream'
import { foldGitRefNameCase } from '../../refs/resolution/repo-branch-conflict'

export type GitExec = GitCommandRunner

export type BranchUpstreamProbe =
  | { outcome: 'has-upstream' }
  | { outcome: 'no-upstream' }
  | { outcome: 'probe-failed'; message: string }

/** Auto-renaming a branch with an effective upstream can strand its remote branch and open review. */
export async function probeBranchUpstream(exec: GitExec): Promise<BranchUpstreamProbe> {
  try {
    const upstream = await resolveEffectiveGitUpstream(exec)
    return { outcome: upstream !== null ? 'has-upstream' : 'no-upstream' }
  } catch (error) {
    if (isNoUpstreamError(error)) {
      return { outcome: 'no-upstream' }
    }
    // Probe failures prove neither presence nor absence; keep renaming retryable and scrub UI diagnostics.
    return {
      outcome: 'probe-failed',
      message: stripCredentialsFromMessage(error instanceof Error ? error.message : String(error))
    }
  }
}

async function localBranchExists(exec: GitExec, branch: string): Promise<boolean> {
  try {
    await exec(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    return true
  } catch {
    return false
  }
}

async function listLocalBranchRefs(exec: GitExec): Promise<string[] | null> {
  try {
    const { stdout } = await exec(['for-each-ref', '--format=%(refname)', 'refs/heads/'])
    return stdout.split(/\r?\n/).filter(Boolean)
  } catch {
    return null
  }
}

function classifyLocalBranchConflict(
  candidate: string,
  currentBranch: string,
  otherFoldedRefs: readonly string[]
): 'none' | 'exact-or-descendant' | 'parent' {
  if (candidate === currentBranch) {
    return 'none'
  }
  const foldedCandidate = foldGitRefNameCase(`refs/heads/${candidate}`)
  for (const foldedExisting of otherFoldedRefs) {
    if (foldedCandidate.startsWith(`${foldedExisting}/`)) {
      return 'parent'
    }
    if (foldedExisting === foldedCandidate || foldedExisting.startsWith(`${foldedCandidate}/`)) {
      return 'exact-or-descendant'
    }
  }
  return 'none'
}

/** Apply compute to suffixed leaves (-2, -3, …), excluding currentBranch from collisions and rejecting blocked parent hierarchies. */
export async function resolveUniqueBranchName(
  exec: GitExec,
  leaf: string,
  compute: (leaf: string) => string,
  currentBranch: string,
  maxAttempts = 100
): Promise<string | null> {
  const existingRefs = await listLocalBranchRefs(exec)
  if (existingRefs !== null) {
    const currentRef = `refs/heads/${currentBranch}`
    const otherFoldedRefs = existingRefs.filter((ref) => ref !== currentRef).map(foldGitRefNameCase)
    for (let suffix = 1; suffix <= maxAttempts; suffix += 1) {
      const candidate = compute(suffix === 1 ? leaf : `${leaf}-${suffix}`)
      const conflict = classifyLocalBranchConflict(candidate, currentBranch, otherFoldedRefs)
      if (conflict === 'none') {
        return candidate
      }
      if (conflict === 'parent') {
        return null
      }
    }
    return null
  }

  const isAvailable = async (candidate: string): Promise<boolean> =>
    candidate === currentBranch || !(await localBranchExists(exec, candidate))

  const first = compute(leaf)
  if (await isAvailable(first)) {
    return first
  }
  for (let suffix = 2; suffix <= maxAttempts; suffix += 1) {
    const candidate = compute(`${leaf}-${suffix}`)
    if (await isAvailable(candidate)) {
      return candidate
    }
  }
  return null
}

export async function renameCurrentBranch(exec: GitExec, newBranch: string): Promise<void> {
  await exec(['branch', '-m', newBranch])
}
