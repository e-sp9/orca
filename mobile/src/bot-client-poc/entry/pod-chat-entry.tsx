// The one switch between the official home and PodChat. Expo inlines EXPO_PUBLIC_* at build time,
// so an official build (flag unset) gets the home screen back unchanged, with no PodChat code run.
import type { ComponentType } from 'react'
import { Redirect } from 'expo-router'

export const POD_CHAT_ENTRY_ENABLED = process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'

function PodChatEntryRedirect() {
  return <Redirect href="/podchat" />
}

export function withPodChatEntry<Props extends object>(
  Home: ComponentType<Props>
): ComponentType<Props> {
  return POD_CHAT_ENTRY_ENABLED ? PodChatEntryRedirect : Home
}
