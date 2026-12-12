// The host's accounts snapshot as PodChat reads it for usage. Each part (the Claude and Codex
// rosters, each provider's reading, the runtime targets) is checked on its own, so one value a
// newer host words differently fails only its provider while the others still show. Declared are
// numbers, times, states, the ids that tell whose login a reading belongs to, what the usage sheet
// names a login by (its given name, email, and the organisation or workspace telling two of one
// email apart), and the ids that tell one sign-in from another behind the same saved account
// (organisation, provider and workspace ids): those are compared inside the adapter only and never
// reach a screen. z.object drops every other key (home folders, plans, the host's English messages)
// as it reads. A name PodChat can't read is left out, never the login. A target the host left out
// is an older host's own; one it sent as null or in a shape PodChat can't read names no target.
// rpc-pod-chat-usage-projection then checks whose login each reading is.
import * as z from 'zod'

const Timestamp = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const AccountId = z.string().min(1)

const WindowSchema = z.object({
  usedPercent: z.number().finite().min(0).max(100),
  windowMinutes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).catch(0),
  // A reset time PodChat can't read is shown as unknown, never as some other time.
  resetsAt: Timestamp.nullable().catch(null)
})

// `id` and `group` only sort a bucket into its row; neither is ever shown.
const BucketSchema = WindowSchema.extend({
  id: z.string().optional().catch(undefined),
  group: z.string().optional().catch(undefined)
})

const ReadingAccountSchema = z.object({
  accountId: AccountId.nullable(),
  runtime: z.enum(['host', 'wsl']),
  wslDistro: z.string().min(1).nullable()
})

const attributionKeys = ['readingAccount', 'attemptedAccount', 'authFailureAccount'] as const

const UsageMetadataSchema = z
  .object({
    failureKind: z.string().optional().catch(undefined),
    authProvenance: z.string().optional().catch(undefined),
    readingAccount: ReadingAccountSchema.optional().catch(undefined),
    attemptedAccount: ReadingAccountSchema.optional().catch(undefined),
    authFailureAccount: ReadingAccountSchema.extend({ accountId: AccountId })
      .optional()
      .catch(undefined),
    // Antigravity's owner: its id, and the email it names (compared with the roster's, never shown).
    account: z
      .object({
        id: AccountId.nullable(),
        email: z.string().nullable().optional().catch(undefined)
      })
      .optional()
      .catch({ id: null }),
    unverifiableOwner: z.boolean().optional().catch(true)
  })
  .transform((metadata) => ({
    ...metadata,
    // The subscription decoder also leaves malformed stamps present with an undefined value.
    invalidAttribution: attributionKeys.some(
      (key) => key in metadata && metadata[key] === undefined
    )
  }))

const ReadingSchema = z.object({
  provider: z.string().min(1),
  session: WindowSchema.nullable(),
  weekly: WindowSchema.nullable(),
  fableWeekly: WindowSchema.nullable().optional(),
  buckets: z.array(BucketSchema).optional(),
  rateLimitResetCredits: z
    .object({
      availableCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      nextExpiresAt: Timestamp.nullable().optional().catch(null)
    })
    .nullable()
    .optional()
    .catch(null),
  updatedAt: Timestamp.catch(0),
  status: z.enum(['idle', 'fetching', 'ok', 'error', 'unavailable']),
  usageMetadata: UsageMetadataSchema.optional().catch({ invalidAttribution: true })
})

export type PodUsageReading = z.output<typeof ReadingSchema>

const TargetSchema = z
  .object({ runtime: z.enum(['host', 'wsl']), wslDistro: z.string().min(1).nullable() })
  .refine((target) => target.runtime === 'wsl' || target.wslDistro === null)

/** A name or an email: a string, or nothing. */
const Label = z.string().optional().catch(undefined)

/** An id that tells one sign-in from another; compared inside the adapter, never shown. */
const Identity = z.string().nullable().optional().catch(undefined)

const RosterAccountSchema = z.object({
  id: AccountId,
  managedAuthRuntime: z.enum(['host', 'wsl']).optional(),
  managedHomeRuntime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullable().optional(),
  email: Label,
  displayName: Label,
  organizationName: z.string().nullable().optional().catch(undefined),
  workspaceLabel: z.string().nullable().optional().catch(undefined),
  organizationUuid: Identity,
  providerAccountId: Identity,
  workspaceAccountId: Identity,
  needsSignIn: z.boolean().optional().catch(undefined),
  runsOnSystemDefault: z.boolean().optional().catch(undefined)
})

const RosterSchema = z.object({
  // An account entry PodChat can't read is left out; were it the selected one, nothing shows.
  accounts: z.array(z.unknown()).transform((entries) =>
    entries.flatMap((entry) => {
      const parsed = RosterAccountSchema.safeParse(entry)
      return parsed.success ? [parsed.data] : []
    })
  ),
  activeAccountId: AccountId.nullable(),
  activeAccountIdsByRuntime: z
    .object({ host: AccountId.nullable(), wsl: z.record(z.string().min(1), AccountId.nullable()) })
    .optional(),
  // Claude's System default login, by its email (and its organisation, compared only).
  systemDefaultEmail: Label,
  systemDefaultOrganizationUuid: Identity,
  // Codex's System default login: whether the host holds one and of which kind, and its email.
  // A kind PodChat doesn't know (or one sent in another shape) is read as none: only a kind the
  // host's own contract names, or none at all from an older host, can stand for a login.
  systemDefault: z
    .object({
      hasAuth: z.boolean().optional().catch(undefined),
      authKind: z.enum(['oauth', 'api-key', 'none']).optional().catch('none'),
      email: z.string().nullable().optional().catch(undefined),
      providerAccountId: Identity,
      workspaceLabel: Identity
    })
    .optional()
    .catch(undefined)
})

/** A Claude or Codex roster as the host sends it in a snapshot and in a switch's answer. */
export const PodUsageRosterSchema = RosterSchema

const InactiveSchema = z.array(z.unknown()).transform((entries) =>
  entries.flatMap((entry) => {
    const parsed = z
      .object({
        accountId: AccountId,
        rateLimits: ReadingSchema.nullable().catch(null),
        isFetching: z.boolean().catch(false)
      })
      .safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
)

const AntigravityRosterSchema = z.array(
  z.object({
    accountId: AccountId,
    active: z.boolean(),
    selected: z.boolean().optional(),
    email: z.string().nullable().optional().catch(undefined),
    // A saved login's last reading; one PodChat can't read is shown as none.
    rateLimits: ReadingSchema.nullable().optional().catch(null)
  })
)

/** One part of the snapshot: missing, there but unreadable, or read. */
export type PodWirePart<T> = { kind: 'absent' } | { kind: 'invalid' } | { kind: 'ok'; value: T }

// `.optional()` keeps a key an older host leaves out from failing the whole snapshot.
function part<S extends z.ZodType>(schema: S, check?: (value: z.output<S>) => boolean) {
  return z
    .unknown()
    .optional()
    .transform((value): PodWirePart<z.output<S>> => {
      if (value === undefined || value === null) {
        return { kind: 'absent' }
      }
      const parsed = schema.safeParse(value)
      return parsed.success && (check?.(parsed.data) ?? true)
        ? { kind: 'ok', value: parsed.data }
        : { kind: 'invalid' }
    })
}

const reading = (provider: string) => part(ReadingSchema, (value) => value.provider === provider)

/** A runtime target: left out, an older host's own (its host); null or anything else, unreadable. */
const target = z
  .unknown()
  .optional()
  .transform((value): PodWirePart<z.output<typeof TargetSchema>> => {
    if (value === undefined) {
      return { kind: 'absent' }
    }
    const parsed = TargetSchema.safeParse(value)
    return parsed.success ? { kind: 'ok', value: parsed.data } : { kind: 'invalid' }
  })

/** The accounts snapshot reduced to what PodChat's usage sheet needs. */
export const PodUsageWireSchema = z.object({
  claude: part(RosterSchema),
  codex: part(RosterSchema),
  rateLimits: z.object({
    claude: reading('claude'),
    codex: reading('codex'),
    antigravity: reading('antigravity'),
    gemini: reading('gemini'),
    claudeTarget: target,
    codexTarget: target,
    antigravityTarget: target,
    inactiveClaudeAccounts: part(InactiveSchema),
    inactiveCodexAccounts: part(InactiveSchema),
    antigravityAccounts: part(AntigravityRosterSchema)
  })
})

export type PodUsageWire = z.output<typeof PodUsageWireSchema>
export type PodUsageWindowWire = z.output<typeof WindowSchema>
export type PodUsageBucketWire = z.output<typeof BucketSchema>
export type PodUsageRoster = z.output<typeof RosterSchema>
export type PodUsageTarget = z.output<typeof TargetSchema>
export type PodUsageInactive = z.output<typeof InactiveSchema>
export type PodUsageAntigravityRoster = z.output<typeof AntigravityRosterSchema>
