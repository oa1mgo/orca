import { describe, expect, it } from 'vitest'
import {
  humanizeBranchSlug,
  sanitizeBranchSlug,
  stripConfiguredBranchPrefix
} from './branch-name-from-work'

describe('sanitizeBranchSlug', () => {
  it('preserves slash-separated type prefixes and segment characters', () => {
    expect(sanitizeBranchSlug('fix/123-login-redirect')).toBe('fix/123-login-redirect')
    expect(sanitizeBranchSlug('feat/oauth-token-refresh')).toBe('feat/oauth-token-refresh')
    expect(sanitizeBranchSlug('feat/STA-4648-oauth-refresh')).toBe('feat/STA-4648-oauth-refresh')
    expect(sanitizeBranchSlug('feature/tti_fix_1440')).toBe('feature/tti_fix_1440')
  })

  it('ignores trailing explanation lines after the generated branch line', () => {
    expect(sanitizeBranchSlug('fix/123-login-redirect\nUpdated src/auth/login.ts')).toBe(
      'fix/123-login-redirect'
    )
  })

  it('applies the word cap only to the final segment while preserving prefix segments', () => {
    expect(sanitizeBranchSlug('feat/a-b-c-d')).toBe('feat/a-b-c-d')
    expect(sanitizeBranchSlug('feat/a-b-c-d-e-f')).toBe('feat/a-b-c-d')
    expect(sanitizeBranchSlug('team/fix/123-login-redirect-after-timeout')).toBe(
      'team/fix/123-login-redirect-after'
    )
    expect(sanitizeBranchSlug('add-oauth-token-refresh-for-mobile')).toBe('add-oauth-token-refresh')
    expect(sanitizeBranchSlug('fix/a-b-c.lock-extra')).toBe('fix/a-b-c-lock')
    expect(sanitizeBranchSlug('fix/a-b-c-d.-extra')).toBe('fix/a-b-c-d')
    expect(sanitizeBranchSlug('feat/a_b_c_d')).toBe('feat/a_b_c_d')
    expect(sanitizeBranchSlug('feat/a_b_c_d_e')).toBe('feat/a_b_c_d')
    expect(sanitizeBranchSlug('feat/a.b.c.d.e')).toBe('feat/a.b.c.d')
    expect(sanitizeBranchSlug('feat/v1.2_oauth-token-refresh')).toBe('feat/v1.2_oauth-token')
    expect(sanitizeBranchSlug('a.b.c.d.e/x_y_z_w_v')).toBe('a.b.c.d.e/x_y_z_w')
  })

  it('sanitizes unsafe git ref sequences per segment', () => {
    expect(sanitizeBranchSlug('/fix///123-login/')).toBe('fix/123-login')
    expect(sanitizeBranchSlug('fix/---/123-login')).toBe('fix/123-login')
    expect(sanitizeBranchSlug('fix/a..b')).toBe('fix/a.b')
    expect(sanitizeBranchSlug('fix.lock/branch.lock')).toBe('fix-lock/branch-lock')
    expect(sanitizeBranchSlug('fix/item.lock.lock')).toBe('fix/item.lock-lock')
    expect(sanitizeBranchSlug('.lock')).toBe('lock')
    expect(sanitizeBranchSlug('fix/a~b^c:d?e*f[g\\h')).toBe('fix/a-b-c-d')
    expect(sanitizeBranchSlug('fix/user@{1}-login')).toBe('fix/user-1-login')
    expect(sanitizeBranchSlug('fix/123\u0000login\u001fredirect\u007f')).toBe(
      'fix/123-login-redirect'
    )
    expect(sanitizeBranchSlug('feat/Rene\u0301e-fix')).toBe('feat/Ren\u00e9e-fix')
  })

  it('rejects empty, punctuation-only, or HEAD outputs', () => {
    expect(sanitizeBranchSlug('../..')).toBe('')
    expect(sanitizeBranchSlug('///')).toBe('')
    expect(sanitizeBranchSlug('~^:?*[\\')).toBe('')
    expect(sanitizeBranchSlug('HEAD')).toBe('')
  })

  it('escapes Windows device names only when targeting win32, including after word capping', () => {
    expect(sanitizeBranchSlug('aux/nul.txt', 4, 'win32')).toBe('_aux/_nul.txt')
    expect(sanitizeBranchSlug('aux/nul.txt', 4, 'linux')).toBe('aux/nul.txt')
    expect(sanitizeBranchSlug('fix/con-extra', 1, 'win32')).toBe('fix/_con')
    expect(sanitizeBranchSlug('fix/con_extra', 1, 'win32')).toBe('fix/_con')
    expect(sanitizeBranchSlug('fix/con.extra', 1, 'win32')).toBe('fix/_con')
  })
})

describe('stripConfiguredBranchPrefix', () => {
  it('keeps distinct multi-segment slugs intact and strips matching configured prefixes', () => {
    expect(stripConfiguredBranchPrefix('fix/123-login-redirect', null)).toBe(
      'fix/123-login-redirect'
    )
    expect(stripConfiguredBranchPrefix('fix/123-login-redirect', '')).toBe('fix/123-login-redirect')
    expect(stripConfiguredBranchPrefix('fix/123-login-redirect', 'tmchow')).toBe(
      'fix/123-login-redirect'
    )
    expect(stripConfiguredBranchPrefix('tmchow/fix/123-login-redirect', 'tmchow')).toBe(
      'fix/123-login-redirect'
    )
    expect(stripConfiguredBranchPrefix('fix/123-login-redirect', 'fix')).toBe('123-login-redirect')
    expect(stripConfiguredBranchPrefix('org/team/fix/123-login-redirect', 'org/team')).toBe(
      'fix/123-login-redirect'
    )
    expect(stripConfiguredBranchPrefix('john.doe/fix/123-login', 'John.Doe')).toBe('fix/123-login')
    expect(stripConfiguredBranchPrefix('org-team/fix/login', 'org/team')).toBe('fix/login')
    expect(stripConfiguredBranchPrefix('ORG-TEAM/fix/login', 'org/team')).toBe('fix/login')
    expect(stripConfiguredBranchPrefix('org-team-extra/fix/login', 'org/team')).toBe(
      'org-team-extra/fix/login'
    )
    expect(stripConfiguredBranchPrefix('john-doe/fix/login', 'John.Doe')).toBe('fix/login')
  })

  it('returns empty for prefix-only output and preserves legacy single-segment hyphen stripping', () => {
    expect(stripConfiguredBranchPrefix('tmchow', 'tmchow')).toBe('')
    expect(stripConfiguredBranchPrefix('org/team', 'org/team')).toBe('')
    expect(stripConfiguredBranchPrefix('org-team', 'org/team')).toBe('')
    expect(stripConfiguredBranchPrefix('tmchow-worktree-spinner', 'tmchow')).toBe(
      'worktree-spinner'
    )
    expect(stripConfiguredBranchPrefix('tmchow-fix/123-login', 'tmchow')).toBe(
      'tmchow-fix/123-login'
    )
    expect(stripConfiguredBranchPrefix('tmchow-con', 'tmchow', 'win32')).toBe('_con')
  })
})

describe('humanizeBranchSlug', () => {
  it('humanizes the leaf segment of slash-separated slugs', () => {
    expect(humanizeBranchSlug('feat/oauth-token-refresh')).toBe('Oauth token refresh')
    expect(humanizeBranchSlug('feat/oauth_token_refresh')).toBe('Oauth token refresh')
    expect(humanizeBranchSlug('fix/123-login-redirect')).toBe('123 login redirect')
  })
})
