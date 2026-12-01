import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removeTempDirs } from '../../../../shared/testing/remove-temp-dirs.test-support'
import {
  sanitizeBranchSlug,
  stripConfiguredBranchPrefix
} from '../../../../shared/source-control/ai/naming/branch-name-from-work'
import {
  computeBranchName,
  getConfiguredBranchPrefix
} from '../../../ipc/worktrees/creation/worktree-branch-name'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { resolveUniqueBranchName, type GitExec } from './branch-rename'

const roots: string[] = []

afterEach(async () => {
  await removeTempDirs(roots.splice(0))
})

async function createRepo(initialBranch = 'dolphin'): Promise<{ repoPath: string; exec: GitExec }> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-branch-rename-')))
  roots.push(root)
  const repoPath = join(root, 'repo')
  const run = (cwd: string, args: string[]) => gitExecFileAsync(args, { cwd })
  await run(root, ['init', '--quiet', 'repo'])
  await run(repoPath, ['symbolic-ref', 'HEAD', `refs/heads/${initialBranch}`])
  await run(repoPath, ['config', 'user.name', 'Branch Rename Test'])
  await run(repoPath, ['config', 'user.email', 'test@example.com'])
  await run(repoPath, ['config', 'core.hooksPath', join(root, 'no-hooks')])
  await run(repoPath, ['commit', '--quiet', '--allow-empty', '-m', 'init'])
  const exec: GitExec = (args) => gitExecFileAsync(args, { cwd: repoPath })
  return { repoPath, exec }
}

async function renameBranchFromAiOutput(
  exec: GitExec,
  rawAiOutput: string,
  currentBranch: string,
  settings: { branchPrefix: 'none' | 'custom'; branchPrefixCustom?: string }
): Promise<string | null> {
  const sanitized = sanitizeBranchSlug(rawAiOutput)
  const slug = stripConfiguredBranchPrefix(sanitized, getConfiguredBranchPrefix(settings, null))
  if (!slug) {
    return null
  }
  const nextBranch = await resolveUniqueBranchName(
    exec,
    slug,
    (leaf) => computeBranchName(leaf, settings, null),
    currentBranch
  )
  if (!nextBranch) {
    return null
  }
  await exec(['branch', '-m', currentBranch, nextBranch])
  return nextBranch
}

describe('branch auto-rename pipeline with real Git', () => {
  it('renames to a slash-separated branch when no global prefix is configured', async () => {
    const { exec } = await createRepo('dolphin')
    const renamed = await renameBranchFromAiOutput(exec, 'fix/123-login-redirect', 'dolphin', {
      branchPrefix: 'none'
    })
    expect(renamed).toBe('fix/123-login-redirect')
    expect((await exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/fix/123-login-redirect'
    )
  })

  it('applies a custom global branch prefix without double-prefixing echoed model output', async () => {
    const first = await createRepo('dolphin')
    const unprefixedOutput = await renameBranchFromAiOutput(
      first.exec,
      'fix/123-login-redirect',
      'dolphin',
      { branchPrefix: 'custom', branchPrefixCustom: 'team' }
    )
    expect(unprefixedOutput).toBe('team/fix/123-login-redirect')
    expect((await first.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/team/fix/123-login-redirect'
    )

    const second = await createRepo('orca')
    const echoedOutput = await renameBranchFromAiOutput(
      second.exec,
      'team/fix/123-login-redirect',
      'orca',
      { branchPrefix: 'custom', branchPrefixCustom: 'team' }
    )
    expect(echoedOutput).toBe('team/fix/123-login-redirect')
    expect((await second.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/team/fix/123-login-redirect'
    )
  })

  it('deduplicates flattened multi-segment prefixes without losing partial prefix matches', async () => {
    const flattenedRepo = await createRepo('dolphin')
    const flattenedRenamed = await renameBranchFromAiOutput(
      flattenedRepo.exec,
      'org-team/fix/login',
      'dolphin',
      { branchPrefix: 'custom', branchPrefixCustom: 'org/team' }
    )
    expect(flattenedRenamed).toBe('org/team/fix/login')
    expect((await flattenedRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/org/team/fix/login'
    )

    const partialMatchRepo = await createRepo('orca')
    const partialRenamed = await renameBranchFromAiOutput(
      partialMatchRepo.exec,
      'org-team-extra/fix/login',
      'orca',
      { branchPrefix: 'custom', branchPrefixCustom: 'org/team' }
    )
    expect(partialRenamed).toBe('org/team/org-team-extra/fix/login')
    expect((await partialMatchRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/org/team/org-team-extra/fix/login'
    )

    const prefixOnlyRepo = await createRepo('dolphin')
    const prefixOnly = await renameBranchFromAiOutput(prefixOnlyRepo.exec, 'org-team', 'dolphin', {
      branchPrefix: 'custom',
      branchPrefixCustom: 'org/team'
    })
    expect(prefixOnly).toBeNull()
    expect((await prefixOnlyRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/dolphin'
    )
  })

  it('suffixes exact and descendant slash-hierarchy collisions so git branch -m succeeds', async () => {
    const exactRepo = await createRepo('dolphin')
    await exactRepo.exec(['branch', 'fix/123-login-redirect'])
    const exactRenamed = await renameBranchFromAiOutput(
      exactRepo.exec,
      'fix/123-login-redirect',
      'dolphin',
      { branchPrefix: 'none' }
    )
    expect(exactRenamed).toBe('fix/123-login-redirect-2')
    expect((await exactRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/fix/123-login-redirect-2'
    )

    const descendantRepo = await createRepo('dolphin')
    await descendantRepo.exec(['branch', 'fix/123-login-redirect/sub'])
    const descendantRenamed = await renameBranchFromAiOutput(
      descendantRepo.exec,
      'fix/123-login-redirect',
      'dolphin',
      { branchPrefix: 'none' }
    )
    expect(descendantRenamed).toBe('fix/123-login-redirect-2')
    expect((await descendantRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/fix/123-login-redirect-2'
    )
  })

  it('returns null when an existing parent branch blocks the hierarchy and allows self-nesting', async () => {
    const blockedRepo = await createRepo('dolphin')
    await blockedRepo.exec(['branch', 'fix'])
    const blocked = await renameBranchFromAiOutput(
      blockedRepo.exec,
      'fix/123-login-redirect',
      'dolphin',
      { branchPrefix: 'none' }
    )
    expect(blocked).toBeNull()
    expect((await blockedRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/dolphin'
    )

    const selfNestRepo = await createRepo('dolphin')
    const selfNested = await renameBranchFromAiOutput(
      selfNestRepo.exec,
      'dolphin/fix-123',
      'dolphin',
      { branchPrefix: 'none' }
    )
    expect(selfNested).toBe('dolphin/fix-123')
    expect((await selfNestRepo.exec(['symbolic-ref', 'HEAD'])).stdout.trim()).toBe(
      'refs/heads/dolphin/fix-123'
    )
  })
})
