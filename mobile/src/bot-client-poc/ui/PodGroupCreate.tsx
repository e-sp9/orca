// Making a group: a name typed into one field, or one tap on a suggested name (those not made yet).
// A name that is already taken, or a thirteenth group, says so under the field.
import { sectionsJa } from '../locales/pod-sections-ja'
import { useMemo, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import {
  podGroupInputName,
  podGroupNameProblem,
  podGroupNameProblemText,
  podGroupPresetsLeft,
  type PodBotGroups
} from '../core/pod-bot-groups'
import { PlusIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

export function PodGroupCreate(props: {
  groups: PodBotGroups
  onCreate: (name: string) => boolean
  testID: string
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const [name, setName] = useState('')
  const [focused, setFocused] = useState(false)
  const typed = name.trim().length > 0
  const problem = podGroupNameProblem(props.groups, name)
  const full = podGroupNameProblem(props.groups, '?') === 'full'
  const presets = podGroupPresetsLeft(props.groups)
  const create = () => {
    if (problem === null && props.onCreate(name)) {
      setName('')
    }
  }
  return (
    <View style={styles.create} testID={props.testID}>
      <View style={styles.line}>
        <View style={[styles.field, focused && styles.fieldFocused]}>
          <TextInput
            testID={`${props.testID}-input`}
            accessibilityLabel={sectionsJa.newName}
            value={name}
            onChangeText={(text) => setName(podGroupInputName(text))}
            onSubmitEditing={create}
            onFocus={() => setFocused(Platform.OS === 'web')}
            onBlur={() => setFocused(false)}
            placeholder={sectionsJa.name}
            placeholderTextColor={theme.ink3}
            returnKeyType="done"
            editable={!full}
            style={styles.input}
          />
        </View>
        <Pressable
          testID={`${props.testID}-add`}
          accessibilityRole="button"
          accessibilityLabel={sectionsJa.addSection}
          accessibilityState={{ disabled: problem !== null }}
          disabled={problem !== null}
          onPress={create}
          style={[styles.add, problem !== null && styles.addDisabled]}
        >
          <Text style={styles.addText}>{sectionsJa.add}</Text>
        </Pressable>
      </View>
      {full || (typed && problem !== null) ? (
        <Text testID={`${props.testID}-problem`} style={styles.problem}>
          {podGroupNameProblemText(full ? 'full' : (problem ?? 'empty'))}
        </Text>
      ) : null}
      {presets.length > 0 ? (
        <View style={styles.presets}>
          {presets.map((preset) => (
            <Pressable
              key={preset}
              testID={`${props.testID}-preset-${preset}`}
              accessibilityRole="button"
              accessibilityLabel={sectionsJa.createNamed(preset)}
              onPress={() => props.onCreate(preset)}
              style={({ pressed }) => [styles.preset, pressed && styles.presetPressed]}
            >
              <PlusIcon color={theme.ink2} size={12} />
              <Text style={styles.presetText}>{preset}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    create: { gap: 10, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    field: {
      flex: 1,
      minWidth: 0,
      minHeight: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      paddingHorizontal: 16,
      justifyContent: 'center',
      backgroundColor: theme.surfaceSoft
    },
    fieldFocused: { outlineColor: theme.ink, outlineStyle: 'solid', outlineWidth: 2 },
    input: {
      minHeight: POD_TOUCH,
      color: theme.ink,
      fontSize: 15.5,
      paddingVertical: 0,
      // The pill is the field's outline; the web preview's own focus ring would double it.
      outlineStyle: 'solid',
      outlineWidth: 0
    },
    add: {
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      borderRadius: POD_MIN_TAP_TARGET / 2,
      paddingHorizontal: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    addDisabled: { opacity: 0.35 },
    addText: { color: theme.pillButtonText, fontSize: 14.5, fontWeight: '600' },
    problem: { fontSize: 12.5, color: theme.statusAccent, paddingHorizontal: 6 },
    presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    preset: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      borderRadius: POD_MIN_TAP_TARGET / 2,
      paddingHorizontal: 13,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: theme.borderStrong
    },
    presetPressed: { backgroundColor: theme.surfaceHover },
    presetText: { fontSize: 13.5, color: theme.ink }
  })
}
