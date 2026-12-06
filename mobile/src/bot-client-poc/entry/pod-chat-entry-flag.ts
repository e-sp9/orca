// Build-time switches, inlined by Expo (EXPO_PUBLIC_*). Kept free of imports so official modules can
// read them without pulling in PodChat or the router.
export const POD_CHAT_ENTRY_ENABLED = process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'

/**
 * `?demo=1` (the in-memory host) only in a build that asks for it (EXPO_PUBLIC_ORCA_POD_CHAT_DEMO=1)
 * or a development build. A release built with EXPO_PUBLIC_ORCA_POD_CHAT=1 alone never runs it, so a
 * link can't swap a paired phone's chats for mock ones.
 */
export const POD_CHAT_DEMO_ENABLED =
  process.env.EXPO_PUBLIC_ORCA_POD_CHAT_DEMO === '1' ||
  (typeof __DEV__ !== 'undefined' && __DEV__ === true)
