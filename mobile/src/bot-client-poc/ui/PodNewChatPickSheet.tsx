// Every bot to start a new chat with, reached from the 新規作成 sheet's すべて見る: a name search of
// its own (the talk list's search stays as it was), the pins in their order, then the others by
// their latest activity. ‹ goes back to 新規作成; a tap on a row starts the chat, as a face does.
import { listJa } from '../locales/pod-list-ja'
import { useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodBot } from '../core/pod-chat-model'
import { podNewChatPicks } from '../core/pod-new-menu'
import { PodBotGlyph } from './PodBotGlyph'
import { CloseIcon, SearchIcon, StarIcon } from './PodIcons'
import { podNewFaceLabel } from './PodNewChatFaces'
import type { PodNewBots } from './PodNewSheet'
import { podFocus, type PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { POD_NEW_CHAT_OFFLINE } from '../core/pod-thread-start-failure'

export function PodNewChatPickSheet(props: {
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onBack: () => void
  data: PodNewBots
  now: number
}) {
  const theme = usePodTheme()
  const { data } = props
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null)
  const clearSearch = () => {
    setQuery('')
    if (Platform.OS === 'web') {
      podFocus(searchInput.current)
    }
  }
  const picks = podNewChatPicks(data.bots, data.pinnedIds, query)
  const busy = data.creatingBotId !== null
  const row = (bot: PodBot, pinned: boolean) => {
    const creating = data.creatingBotId === bot.id
    return (
      <PodSheetRow
        key={bot.id}
        testID={`pod-new-pick-${bot.id}`}
        icon={() => (
          <PodBotGlyph glyph={data.glyphOf(bot)} size={30} ringColor={theme.surfaceSoft} />
        )}
        label={bot.name}
        accessibilityLabel={podNewFaceLabel(bot, pinned)}
        trailing={pinned || creating ? null : podRelativeTime(bot.lastActiveAt, props.now)}
        control={
          creating ? (
            <ActivityIndicator color={theme.ink} />
          ) : pinned ? (
            <View style={[styles.star, { backgroundColor: theme.star }]}>
              <StarIcon color={theme.onStar} size={10} />
            </View>
          ) : undefined
        }
        busy={creating}
        disabled={!data.connected || busy}
        onPress={() => data.onStart(bot.id)}
      />
    )
  }
  const nothing = picks.pinned.length === 0 && picks.recent.length === 0
  return (
    <PodSheet
      title={listJa.chatWith}
      testID="pod-sheet-new-pick"
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      onClose={props.onClose}
      onBack={props.onBack}
      fixedHeight
      toolbar={
        <View style={styles.toolbar}>
          <View
            style={[
              styles.search,
              { backgroundColor: theme.surfaceSoft },
              focused && [styles.searchFocused, { outlineColor: theme.ink }]
            ]}
          >
            <SearchIcon size={15} color={theme.ink3} />
            <TextInput
              ref={searchInput}
              testID="pod-new-pick-search"
              accessibilityLabel={listJa.searchBot}
              placeholder={listJa.searchBot}
              placeholderTextColor={theme.ink3}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setFocused(Platform.OS === 'web')}
              onBlur={() => setFocused(false)}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.input, { color: theme.ink }]}
            />
            {query ? (
              <Pressable
                testID="pod-new-pick-clear"
                accessibilityRole="button"
                accessibilityLabel={listJa.clearSearch}
                onPress={clearSearch}
                style={styles.clear}
              >
                <CloseIcon size={13} color={theme.ink2} />
              </Pressable>
            ) : null}
          </View>
          {data.connected ? null : (
            <Text style={[styles.offline, { color: theme.ink3 }]}>{POD_NEW_CHAT_OFFLINE}</Text>
          )}
        </View>
      }
    >
      {picks.pinned.length > 0 ? (
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink3 }]}>
          {listJa.pinned}
        </Text>
      ) : null}
      {picks.pinned.map((bot) => row(bot, true))}
      {picks.recent.length > 0 ? (
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink3 }]}>
          {listJa.recent}
        </Text>
      ) : null}
      {picks.recent.map((bot) => row(bot, false))}
      {nothing ? (
        <View style={styles.empty} testID="pod-new-pick-empty">
          <Text style={[styles.emptyText, { color: theme.ink3 }]}>
            {query ? listJa.noResults : listJa.noBots}
          </Text>
          {query ? (
            <Pressable
              testID="pod-new-pick-empty-clear"
              accessibilityRole="button"
              onPress={clearSearch}
              style={({ pressed }) => [
                styles.emptyButton,
                { borderColor: theme.borderStrong },
                pressed && { backgroundColor: theme.surfaceHover }
              ]}
            >
              <Text style={[styles.emptyButtonText, { color: theme.ink }]}>
                {listJa.clearSearch}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </PodSheet>
  )
}

const styles = StyleSheet.create({
  toolbar: { gap: 6, paddingBottom: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 10,
    borderRadius: 12,
    minHeight: POD_MIN_TAP_TARGET
  },
  searchFocused: { outlineStyle: 'solid', outlineWidth: 2 },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    paddingVertical: 5,
    // The field's own fill is its outline; the web preview's focus ring would double it.
    outlineStyle: 'solid',
    outlineWidth: 0
  },
  clear: {
    width: POD_MIN_TAP_TARGET,
    height: POD_MIN_TAP_TARGET,
    alignItems: 'center',
    justifyContent: 'center'
  },
  offline: { fontSize: 12.5, paddingHorizontal: 6 },
  heading: {
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 2
  },
  star: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 24 },
  emptyText: { fontSize: 14, textAlign: 'center' },
  emptyButton: {
    minHeight: POD_MIN_TAP_TARGET,
    paddingHorizontal: 18,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyButtonText: { fontSize: 14, fontWeight: '500' }
})
