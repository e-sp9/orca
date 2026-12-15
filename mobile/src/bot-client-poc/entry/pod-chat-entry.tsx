// The one switch between the official home and PodChat. Expo inlines EXPO_PUBLIC_* at build time,
// so an official build (flag unset) gets the home screen back unchanged, with no PodChat code run.
import type { ComponentType } from 'react'
import { Redirect } from 'expo-router'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

import { capturePodAlert } from './pod-notify-presenter'

if (POD_CHAT_ENTRY_ENABLED) {
  capturePodAlert()
}

export { POD_CHAT_ENTRY_ENABLED }

function PodChatEntryRedirect() {
  return <Redirect href="/podchat" />
}

export function withPodChatEntry<Props extends object>(
  Home: ComponentType<Props>
): ComponentType<Props> {
  return POD_CHAT_ENTRY_ENABLED ? PodChatEntryRedirect : Home
}
