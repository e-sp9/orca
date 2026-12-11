/** The sheets the talk list's ＋ opens (PodNewSheet draws them). */
export type PodNewSheetKind =
  /** 新規作成: a new chat with a bot picked here, or a section. */
  | { kind: 'new' }
  /** Every bot to start a new chat with, searchable by name. */
  | { kind: 'new-chat-pick' }

const KINDS: readonly string[] = ['new', 'new-chat-pick']

export function isPodNewSheet<T extends { kind: string }>(
  sheet: T | PodNewSheetKind
): sheet is PodNewSheetKind {
  return KINDS.includes(sheet.kind)
}

/** The ＋ button stays expanded while its sheet, or one it led to, is open. */
export function podNewFlowOpen(sheet: { kind: string; fresh?: boolean } | null): boolean {
  return (
    sheet !== null &&
    (KINDS.includes(sheet.kind) ||
      sheet.kind === 'group-create' ||
      (sheet.kind === 'group-add' && sheet.fresh === true))
  )
}
