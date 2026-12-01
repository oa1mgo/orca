import { escapeWindowsDeviceName } from '../../browser/downloads/browser-download-filename'

// Why: NFC reorders a mark run in quadratic time; real text stays within Unicode's 30-mark stream-safe limit.
const MAX_COMPOSED_MARK_RUN_LENGTH = 64

export type BranchSegmentSanitizationOptions = {
  gitPlatform?: NodeJS.Platform
  rewriteLockSuffix?: boolean
}

/** Normalize one path/ref segment cleanly across macOS NFC and Linux Git while stripping invalid ref chars. */
export function sanitizeBranchNameSegment(input: string): string {
  // Why: vowel signs, viramas and accents are combining marks that belong to their letter; NFC makes a
  // decomposed run match the bytes macOS Git (precomposeunicode) and Linux Git both store.
  return input
    .replace(/(\P{M})\p{M}+/gu, (run, base) =>
      run.length > MAX_COMPOSED_MARK_RUN_LENGTH ? `${base}-` : run.normalize('NFC')
    )
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}._-]+|(?=\p{M})\p{Default_Ignorable_Code_Point}/gu, '-')
    .replace(/(^|[._-])\p{M}+/gu, '$1')
    .replace(/-+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
}

/** Git rejects any ref component ending in `.lock`; rewrite it while preserving the rest of the segment. */
export function rewriteBranchLockSuffix(segment: string): string {
  return segment.replace(/-?\.lock$/, (_match, offset: number) => (offset === 0 ? 'lock' : '-lock'))
}

/** Sanitize `/` segments independently, optionally applying `.lock` rewriting and Windows device escaping. */
export function sanitizeBranchNameSegments(
  input: string,
  options: BranchSegmentSanitizationOptions = {}
): string[] {
  const segments: string[] = []
  for (const rawSegment of input.split('/')) {
    let segment = sanitizeBranchNameSegment(rawSegment)
    if (!segment) {
      continue
    }
    if (options.rewriteLockSuffix) {
      segment = rewriteBranchLockSuffix(segment)
    }
    if (options.gitPlatform) {
      segment = escapeWindowsDeviceName(segment, options.gitPlatform)
    }
    if (segment) {
      segments.push(segment)
    }
  }
  return segments
}
