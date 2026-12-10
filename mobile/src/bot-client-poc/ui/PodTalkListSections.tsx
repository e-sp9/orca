// The compact list under the pinned stage: one row per bot (avatar, name, the last line said, the
// time, a dot when it waits on the person). Once the person has groups, the rows come in sections
// under a quiet heading (the group's name, how many bots, a chevron) that folds on a tap; a folded
// section keeps a small dot when a bot inside waits on the person or is working.
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import type { PodListSection } from '../core/pod-group-view'
import { PodBotGlyph } from './PodBotGlyph'
import { ChevronDownIcon } from './PodIcons'
import { ChevronRightIcon } from './PodMenuIcons'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

export function PodTalkListSections(props: {
  sections: readonly PodListSection[]
  wide: boolean
  canvas: string
  selectedBotId: string | null
  now: number
  glyphOf: (bot: PodBot) => PodGlyph
  onSelectBot: (botId: string) => void
  onToggleSection: (sectionId: string, collapsed: boolean) => void
  /** Long press, right click and the screen reader's actions (podBotPress). */
  pressOf: (bot: PodBot) => object
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  return (
    <>
      {props.sections.map((section) => (
        <View key={section.id}>
          {section.name === null ? null : (
            <Pressable
              testID={`pod-section-${section.id}`}
              accessibilityRole="button"
              accessibilityState={{ expanded: !section.collapsed }}
              accessibilityLabel={`${section.name}（${section.bots.length} 件）`}
              onPress={() => props.onToggleSection(section.id, !section.collapsed)}
              style={({ pressed }) => [styles.heading, pressed && styles.headingPressed]}
            >
              <Text numberOfLines={1} style={styles.headingName}>
                {section.name}
              </Text>
              <Text style={styles.headingCount}>{section.bots.length}</Text>
              <View style={styles.headingSpace} />
              {section.collapsed && section.mark ? (
                <View
                  testID={`pod-section-mark-${section.id}`}
                  style={[
                    styles.needsDot,
                    {
                      backgroundColor: section.mark === 'needs-you' ? theme.accent : theme.online
                    }
                  ]}
                />
              ) : null}
              {section.collapsed ? (
                <ChevronRightIcon color={theme.ink3} size={15} />
              ) : (
                <ChevronDownIcon color={theme.ink3} size={15} />
              )}
            </Pressable>
          )}
          {section.collapsed
            ? null
            : section.bots.map((bot) => {
                const selected = bot.id === props.selectedBotId
                return (
                  <Pressable
                    key={bot.id}
                    testID={`pod-bot-row-${bot.id}`}
                    accessibilityRole="button"
                    {...props.pressOf(bot)}
                    onPress={() => props.onSelectBot(bot.id)}
                    style={({ pressed }) => [
                      styles.row,
                      (selected || pressed) && styles.rowSelected
                    ]}
                  >
                    <PodBotGlyph
                      glyph={props.glyphOf(bot)}
                      size={props.wide ? 44 : 48}
                      working={bot.working === true}
                      ringColor={selected ? theme.surfaceHover : props.canvas}
                    />
                    <View style={styles.rowBody}>
                      <View style={styles.rowLine}>
                        <Text numberOfLines={1} style={styles.rowName}>
                          {bot.name}
                        </Text>
                        <Text numberOfLines={1} style={styles.rowTime}>
                          {podRelativeTime(bot.lastActiveAt, props.now)}
                        </Text>
                      </View>
                      <View style={styles.rowLine}>
                        <Text numberOfLines={1} style={styles.rowPreview}>
                          {bot.preview ?? (bot.paused ? '一時停止中' : ' ')}
                        </Text>
                        {bot.chatCount && bot.chatCount > 1 ? (
                          <Text style={styles.rowTime}>{bot.chatCount} チャット</Text>
                        ) : null}
                        {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
                      </View>
                    </View>
                  </Pressable>
                )
              })}
        </View>
      ))}
    </>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      minHeight: POD_MIN_TAP_TARGET,
      marginHorizontal: 6,
      marginTop: 4,
      paddingHorizontal: 14,
      borderRadius: 14
    },
    headingPressed: { backgroundColor: theme.surfaceHover },
    headingName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: theme.ink2 },
    headingCount: { fontSize: 12.5, color: theme.ink3, fontVariant: ['tabular-nums'] },
    headingSpace: { flex: 1 },
    // What waits on you: one small quiet dot, never a number.
    needsDot: {
      flexShrink: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.accent
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 72,
      marginHorizontal: 6,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 18
    },
    rowSelected: { backgroundColor: theme.surfaceHover },
    rowBody: { flex: 1, minWidth: 0, gap: 3 },
    rowLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10
    },
    rowName: { flex: 1, fontSize: 16, fontWeight: '500', color: theme.ink, letterSpacing: -0.1 },
    rowTime: { flexShrink: 0, fontSize: 12, color: theme.ink3, fontVariant: ['tabular-nums'] },
    rowPreview: { flex: 1, fontSize: 14, lineHeight: 20, color: theme.ink3 }
  })
}
