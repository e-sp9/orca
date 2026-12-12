// The host's accounts snapshot as PodChat reads it for usage. Each part (the Claude and Codex
// rosters, each provider's reading, the runtime targets) is checked on its own, so one value a
// newer host words differently fails only its provider while the others still show. Declared are
// numbers, times, states, the ids that tell whose login a reading belongs to, and what the usage
// sheet names a login by (its given name, email, and the organisation or workspace telling two of
// one email apart); z.object drops every other key (organisation ids, home folders, plans, the
// host's English messages) as it reads. A name PodChat can't read is left out, never the login.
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
    account: z.object({ id: AccountId.nullable() }).optional().catch({ id: null }),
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

const RosterAccountSchema = z.object({
  id: AccountId,
  managedAuthRuntime: z.enum(['host', 'wsl']).optional(),
  managedHomeRuntime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullable().optional(),
  email: Label,
  displayName: Label,
  organizationName: z.string().nullable().optional().catch(undefined),
  workspaceLabel: z.string().nullable().optional().catch(undefined),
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
  // Claude's System default login, by its email.
  systemDefaultEmail: Label,
  // Codex's System default login: whether the host holds one, and its email.
  systemDefault: z
    .object({
      hasAuth: z.boolean().optional().catch(undefined),
      email: z.string().nullable().optional().catch(undefined)
    })
    .optional()
    .catch(undefined)
})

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

function part<S extends z.ZodType>(schema: S, check?: (value: z.output<S>) => boolean) {
  return z.unknown().transform((value): PodWirePart<z.output<S>> => {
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

/** The accounts snapshot reduced to what PodChat's usage sheet needs. */
export const PodUsageWireSchema = z.object({
  claude: part(RosterSchema),
  codex: part(RosterSchema),
  rateLimits: z.object({
    claude: reading('claude'),
    codex: reading('codex'),
    antigravity: reading('antigravity'),
    gemini: reading('gemini'),
    claudeTarget: part(TargetSchema),
    codexTarget: part(TargetSchema),
    antigravityTarget: part(TargetSchema),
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
