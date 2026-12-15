// Two small sheets about which bots are in which group: picking a bot's group (from its quick
// menu, the chat's … menu or its profile; a new group can be made right there, and the bot goes
// into it), and picking the bots of a group (from an empty group's own screen, or right after the
// section was made from ＋), ended by 完了.
import { sectionsJa } from '../locales/pod-sections-ja'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { podGroupOf, type PodBotGroups } from '../core/pod-bot-groups'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { PodGroupCreate } from './PodGroupCreate'
import { CheckIcon, CloseIcon, PencilIcon } from './PodIcons'
import { GroupsIcon } from './PodOrganizeIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

type SheetFrame = {
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  storageNotice?: ReactNode
}

export function PodGroupPickSheet(
  props: SheetFrame & {
    bot: PodBot
    groups: PodBotGroups
    onAssign: (groupId: string | null) => void
    /** Makes the group and puts the bot in it. */
    onCreate: (name: string) => boolean
    onManage: () => void
  }
) {
  const theme = usePodTheme()
  const current = podGroupOf(props.groups, props.bot.id)
  const mark = <CheckIcon color={theme.ink} size={17} />
  return (
    <PodSheet
      title={sectionsJa.botSection(props.bot.name)}
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-group-pick"
      footer={
        props.groups.groups.length > 0 ? (
          <PodSheetRow
            testID="pod-group-pick-manage"
            icon={(color) => <PencilIcon color={color} size={15} />}
            label={sectionsJa.organize}
            onPress={props.onManage}
          />
        ) : undefined
      }
    >
      {props.storageNotice}
      <PodSheetRow
        testID="pod-group-pick-none"
        icon={(color) => <CloseIcon color={color} size={14} />}
        label={sectionsJa.none}
        current={current === null}
        control={current === null ? mark : undefined}
        onPress={() => props.onAssign(null)}
      />
      {props.groups.groups.map((group) => (
        <PodSheetRow
          key={group.id}
          testID={`pod-group-pick-${group.id}`}
          icon={(color) => <GroupsIcon color={color} size={18} />}
          label={group.name}
          current={current?.id === group.id}
          control={current?.id === group.id ? mark : undefined}
          onPress={() => props.onAssign(group.id)}
        />
      ))}
      <Text style={[styles.heading, { color: theme.ink3 }]}>{sectionsJa.createAndAdd}</Text>
      <PodGroupCreate
        testID="pod-group-pick-create"
        groups={props.groups}
        onCreate={props.onCreate}
      />
    </PodSheet>
  )
}

export function PodGroupAddSheet(
  props: SheetFrame & {
    group: { id: string; name: string }
    groups: PodBotGroups
    bots: readonly PodBot[]
    /** Pinned bots stay on the stage above the sections, wherever they belong. */
    pinnedIds: readonly string[]
    glyphOf: (bot: PodBot) => PodGlyph
    onAssign: (botId: string, groupId: string | null) => void
    onDone: () => void
    saving: boolean
  }
) {
  const theme = usePodTheme()
  const inside = props.bots.filter(
    (bot) => podGroupOf(props.groups, bot.id)?.id === props.group.id
  ).length
  const doneLabel = inside > 0 ? `完了（${inside}件）` : '完了'
  // Pinned bots stay on the stage whatever their section, so the ones a section shows come first.
  const listed = [
    ...props.bots.filter((bot) => !props.pinnedIds.includes(bot.id)),
    ...props.bots.filter((bot) => props.pinnedIds.includes(bot.id))
  ]
  return (
    <PodSheet
      title={sectionsJa.addBot}
      subtitle={props.group.name}
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-group-add"
      footer={
        <Pressable
          testID="pod-group-add-done"
          accessibilityRole="button"
          accessibilityLabel={doneLabel}
          disabled={props.saving}
          accessibilityState={{ disabled: props.saving }}
          onPress={props.onDone}
          style={({ pressed }) => [
            styles.done,
            { backgroundColor: theme.pillButton },
            (pressed || props.saving) && styles.donePressed
          ]}
        >
          <Text style={[styles.doneText, { color: theme.pillButtonText }]}>{doneLabel}</Text>
        </Pressable>
      }
    >
      {props.storageNotice}
      {props.bots.length > 0 ? (
        <Text style={[styles.lead, { color: theme.ink3 }]}>{sectionsJa.hint}</Text>
      ) : null}
      {props.bots.length === 0 ? (
        <Text style={[styles.notice, { color: theme.ink3 }]}>{sectionsJa.noBots}</Text>
      ) : null}
      {listed.map((bot) => {
        const current = podGroupOf(props.groups, bot.id)
        const inside = current?.id === props.group.id
        const pinned = props.pinnedIds.includes(bot.id)
        const detail = [
          current && !inside ? `いまは「${current.name}」` : null,
          pinned ? 'ピン留め中（上段に表示）' : null
        ]
          .filter((part) => part !== null)
          .join(' · ')
        return (
          <PodSheetRow
            key={bot.id}
            testID={`pod-group-add-${bot.id}`}
            icon={() => (
              <PodBotGlyph glyph={props.glyphOf(bot)} size={30} ringColor={theme.surfaceSoft} />
            )}
            label={bot.name}
            detail={detail || null}
            multiline
            current={inside}
            checked={inside}
            control={
              <View
                style={[
                  styles.check,
                  { borderColor: inside ? theme.ink : theme.ink3 },
                  inside && { backgroundColor: theme.ink }
                ]}
              >
                {inside ? <CheckIcon color={theme.bg} size={13} width={3} /> : null}
              </View>
            }
            onPress={() => props.onAssign(bot.id, inside ? null : props.group.id)}
          />
        )
      })}
    </PodSheet>
  )
}

const styles = StyleSheet.create({
  heading: { fontSize: 13, paddingHorizontal: 10, paddingTop: 14 },
  lead: { fontSize: 13, lineHeight: 19, paddingHorizontal: 10, paddingBottom: 4 },
  done: {
    minHeight: POD_MIN_TAP_TARGET,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    marginHorizontal: 4,
    marginTop: 4,
    paddingHorizontal: 20,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  donePressed: { opacity: 0.8 },
  doneText: { fontSize: 15.5, fontWeight: '600', textAlign: 'center' },
  notice: { fontSize: 13, textAlign: 'center', paddingVertical: 24 },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  }
})
