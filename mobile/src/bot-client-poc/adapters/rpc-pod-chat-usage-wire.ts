// The host's accounts snapshot as PodChat reads it for usage. Each part (the Claude and Codex
// rosters, each provider's reading, the runtime targets) is checked on its own, so one value a
// newer host words differently fails only its provider while the others still show. Only numbers,
// times, states and the ids that tell whose login a reading belongs to are declared: z.object drops
// every other key (emails, organisations, plans, the host's English messages) as it reads.
// rpc-pod-chat-usage-projection then checks whose login each reading is and keeps nothing but the
// screens' own words.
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

const RosterAccountSchema = z.object({
  id: AccountId,
  managedAuthRuntime: z.enum(['host', 'wsl']).optional(),
  managedHomeRuntime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullable().optional()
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
    .optional()
})

const InactiveSchema = z.array(z.unknown()).transform((entries) =>
  entries.flatMap((entry) => {
    const parsed = z
      .object({ accountId: AccountId, rateLimits: ReadingSchema.nullable().catch(null) })
      .safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
)

const AntigravityRosterSchema = z.array(
  z.object({ accountId: AccountId, active: z.boolean(), selected: z.boolean().optional() })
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
