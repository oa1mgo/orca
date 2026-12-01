import { escapeWindowsDeviceName } from '../../../../shared/browser/downloads/browser-download-filename'
import { wslDistroForCommand } from '../../../../shared/file-access/wsl-paths'
import {
  sanitizeBranchNameSegment,
  sanitizeBranchNameSegments
} from '../../../../shared/git/branches/branch-name-sanitization'
import {
  containsEmoji,
  replaceKnownEmojiWithShortcodes,
  setEmojiShortcodeDatasetLoader
} from '../../../../shared/text/emoji-shortcode-catalog'
import { requireEmojiShortcodeDataset } from './deferred-emoji-shortcode-dataset'

setEmojiShortcodeDatasetLoader(requireEmojiShortcodeDataset)

/** WSL-backed repos keep device names: only Git for Windows rejects them, distro Git does not. */
export function getWorktreeNameGitPlatform(
  repoPath: string,
  localWorktreeGitOptions: { wslDistro?: string }
): NodeJS.Platform {
  return wslDistroForCommand(repoPath, localWorktreeGitOptions.wslDistro)
    ? 'linux'
    : process.platform
}

export function sanitizeWorktreeBranchName(
  input: string,
  gitPlatform: NodeJS.Platform = process.platform
): string {
  // Why: Git for Windows cannot create a ref file whose path has a segment named like a Windows device.
  const sanitized = sanitizeBranchNameSegments(replaceKnownEmojiWithShortcodes(input), {
    gitPlatform
  }).join('/')
  return sanitized || sanitizeWorktreeName(input, gitPlatform)
}

export function sanitizeWorktreeName(
  input: string,
  gitPlatform: NodeJS.Platform = process.platform
): string {
  // Preserve Unicode letters/numbers: Git permits them and workspace names must support users' languages.
  const sanitized = sanitizeBranchNameSegment(replaceKnownEmojiWithShortcodes(input))

  if (!sanitized && containsEmoji(input)) {
    return 'workspace'
  }

  if (!sanitized || sanitized === '.' || sanitized === '..') {
    throw new Error('Invalid worktree name')
  }

  // Why: `git worktree add` fails with "Invalid argument" for a folder named like a Windows device.
  return escapeWindowsDeviceName(sanitized, gitPlatform)
}
