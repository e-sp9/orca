// What `/podchat` shows, from the build's switches and the link that opened it. Pure, so the release
// rules are tested without the router.

export type PodChatRouteMode =
  /** Not a PodChat build: the route isn't there, so it goes home (the official home screen). */
  | 'home'
  /** The paired desktop (or the first-run pairing screen). */
  | 'paired'
  /** The in-memory demo host. */
  | 'demo'

export function podChatRouteMode(args: {
  /** EXPO_PUBLIC_ORCA_POD_CHAT=1 */
  entryEnabled: boolean
  /** EXPO_PUBLIC_ORCA_POD_CHAT_DEMO=1, or a development build. */
  demoEnabled: boolean
  /** The link's `demo` query value, if any. */
  demoParam: string | string[] | undefined
}): PodChatRouteMode {
  if (!args.entryEnabled) {
    return 'home'
  }
  return args.demoEnabled && args.demoParam === '1' ? 'demo' : 'paired'
}
