import { useEffect, useRef, useState } from 'react'
import { AppState, Keyboard, Pressable, Text, TextInput, View } from 'react-native'
import { podHealthNote, type PodHealthStatus, type PodHealthSync } from '../core/pod-health-model'
import { healthJa as copy } from '../locales/pod-health-ja'
import { usePodHealth } from './pod-health-context'
import { PodGroup, PodGroupHeading, PodGroupNote, PodGroupRow, PodSwitch } from './PodSettingsGroup'
import { PulseIcon, RefreshIcon, RouteIcon, SettingsIcon } from './PodMenuIcons'
import { ArrowUpIcon, CloseIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

export function PodHealthConnectSection() {
  const bridge = usePodHealth()
  return bridge ? <HealthSettings bridge={bridge} /> : null
}

function UrlEditor({
  busy,
  onSave,
  onPaste
}: {
  busy: boolean
  onSave: (value: string) => void
  onPaste: () => void
}) {
  const theme = usePodTheme()
  const [value, setValue] = useState('')
  const save = () => {
    if (busy || !value) {
      return
    }
    setValue('')
    Keyboard.dismiss()
    onSave(value)
  }
  return (
    <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
      <TextInput
        testID="pod-health-url"
        accessibilityLabel={copy.field}
        value={value}
        onChangeText={setValue}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        importantForAutofill="no"
        secureTextEntry
        placeholder={copy.field}
        placeholderTextColor={theme.ink3}
        onSubmitEditing={save}
        returnKeyType="done"
        style={{
          backgroundColor: theme.surfaceSoft,
          color: theme.ink,
          borderRadius: 12,
          paddingHorizontal: 12,
          minHeight: POD_MIN_TAP_TARGET,
          fontSize: 16
        }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        {([copy.paste, copy.save] as const).map((label) => {
          const paste = label === copy.paste
          const disabled = busy || (!paste && !value)
          return (
            <Pressable
              key={label}
              disabled={disabled}
              accessibilityRole="button"
              onPress={
                paste
                  ? () => {
                      setValue('')
                      Keyboard.dismiss()
                      onPaste()
                    }
                  : save
              }
              style={{
                minHeight: POD_MIN_TAP_TARGET,
                justifyContent: 'center',
                paddingHorizontal: 14
              }}
            >
              <Text
                style={{
                  color: disabled ? theme.ink3 : theme.ink,
                  fontSize: 15,
                  fontWeight: '600'
                }}
              >
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function HealthSettings({ bridge }: { bridge: PodHealthSync }) {
  const [status, setStatus] = useState<PodHealthStatus | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const revision = useRef(0)
  useEffect(() => {
    let live = true
    function refresh() {
      const version = revision.current
      void bridge
        .getStatus()
        .then((next) => {
          if (live && version === revision.current) {
            setStatus(next)
          }
        })
        .catch(() => {
          if (live) {
            setError(copy.failed)
          }
        })
    }
    refresh()
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh()
      }
    })
    return () => {
      live = false
      listener.remove()
    }
  }, [bridge])

  async function run(action: () => Promise<PodHealthStatus>) {
    if (busy) {
      return
    }
    revision.current++
    setBusy(true)
    setError(null)
    try {
      const next = await action()
      setStatus(next)
      setEditing(false)
    } catch (failure) {
      const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : null
      setError(
        code === 'https_required'
          ? copy.secure
          : code === 'invalid_url'
            ? copy.invalid
            : copy.failed
      )
    } finally {
      revision.current++
      setBusy(false)
    }
  }
  if (!status) {
    return error ? <PodGroupNote>{error}</PodGroupNote> : null
  }
  const { enabled, webhook, availability, permissions } = status
  const active = enabled && availability === 'available'
  const denied = !permissions.weight && (enabled || status.lastResult === 'no_permission')
  const background = active && permissions.weight && !permissions.background
  const note = error ?? podHealthNote(status)
  const settings =
    availability === 'install' || denied || background || (active && !permissions.bodyFat)
  return (
    <>
      <PodGroupHeading>{copy.section}</PodGroupHeading>
      <PodGroup>
        <PodGroupRow
          first
          icon={(color) => <PulseIcon color={color} size={18} />}
          label={copy.enabled}
          accessibilityLabel={copy.enabled}
          accessibilityRole="switch"
          accessibilityState={{ checked: enabled }}
          disabled={busy || (!enabled && availability !== 'available')}
          onPress={() => void run(() => (enabled ? bridge.disable() : bridge.enable()))}
          control={<PodSwitch on={enabled} />}
          testID="pod-health-enabled"
        />
        {active ? (
          <>
            <PodGroupRow
              icon={(color) => <RouteIcon color={color} size={18} />}
              label={copy.destination}
              value={webhook ? `${webhook.host}/••••` : copy.missing}
              onPress={webhook ? () => setEditing(!editing) : undefined}
              disabled={busy}
              chevron={!!webhook}
            />
            {editing || !webhook ? (
              <UrlEditor
                busy={busy}
                onSave={(url) => void run(() => bridge.saveWebhookUrl(url))}
                onPaste={() => void run(() => bridge.pasteWebhookUrl())}
              />
            ) : null}
            {webhook ? (
              <PodGroupRow
                icon={(color) => <CloseIcon color={color} />}
                label={copy.clear}
                disabled={busy}
                onPress={() => void run(() => bridge.clearWebhookUrl())}
              />
            ) : null}
            {background && permissions.backgroundSupported ? (
              <PodGroupRow
                icon={(color) => <SettingsIcon color={color} size={18} />}
                label={copy.background}
                disabled={busy}
                onPress={() => void run(() => bridge.requestBackgroundAccess())}
              />
            ) : null}
          </>
        ) : null}
        {settings ? (
          <PodGroupRow
            icon={(color) => <SettingsIcon color={color} size={18} />}
            label={availability === 'install' ? copy.install : copy.settings}
            chevron
            disabled={busy}
            onPress={() => void run(() => bridge.openHealthConnectSettings())}
          />
        ) : null}
        {active && webhook && permissions.weight ? (
          <>
            <PodGroupRow
              icon={(color) => <RefreshIcon color={color} size={18} />}
              label={copy.sync}
              testID="pod-health-sync"
              disabled={busy}
              onPress={() => void run(() => bridge.syncNow())}
            />
            <PodGroupRow
              icon={(color) => <ArrowUpIcon color={color} />}
              label={copy.test}
              testID="pod-health-test"
              disabled={busy}
              onPress={() => void run(() => bridge.sendTest())}
            />
          </>
        ) : null}
      </PodGroup>
      {note ? <PodGroupNote>{note}</PodGroupNote> : null}
      {background ? <PodGroupNote>{copy.results.background_denied}</PodGroupNote> : null}
      {active && permissions.weight && !permissions.bodyFat ? (
        <PodGroupNote>{copy.weightOnly}</PodGroupNote>
      ) : null}
      {active && webhook && permissions.weight ? <PodGroupNote>{copy.latest}</PodGroupNote> : null}
    </>
  )
}
