import { useEffect, useRef, useState } from 'react'
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native'
import { podHealthNote, type PodHealthStatus } from '../core/pod-health-model'
import { healthJa as copy } from '../locales/pod-health-ja'
import { type HealthContextValue, usePodHealth } from './pod-health-context'
import { PodGroup, PodGroupHeading, PodGroupNote, PodGroupRow, PodSwitch } from './PodSettingsGroup'
import { HeartIcon, RefreshIcon, RouteIcon, SettingsIcon } from './PodMenuIcons'
import { ArrowUpIcon, CloseIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

export function PodHealthConnectSection() {
  const health = usePodHealth()
  return health ? <HealthSettings {...health} /> : null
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
              testID={paste ? 'pod-health-paste' : 'pod-health-save'}
              accessibilityState={{ disabled }}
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

function HealthSettings({ bridge, subscribe }: HealthContextValue) {
  const [status, setStatus] = useState<PodHealthStatus | null>(null)
  const [editing, setEditing] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const running = useRef(false)
  useEffect(() => {
    let initial = true
    const unsubscribe = subscribe?.((next) => {
      initial = false
      if (!running.current) {
        setStatus(next)
      }
    })
    void bridge
      .getStatus()
      .then((next) => {
        if (initial) {
          setStatus(next)
        }
      })
      .catch(() => {
        if (initial) {
          setError(copy.failed)
        }
      })
    return () => {
      initial = false
      unsubscribe?.()
    }
  }, [bridge, subscribe])

  async function run(action: () => Promise<PodHealthStatus>) {
    if (running.current) {
      return
    }
    running.current = true
    setConfirming(false)
    setBusy(true)
    setError(null)
    try {
      const next = await action()
      setStatus(next)
      setEditing(null)
    } catch (failure) {
      const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : null
      if (code === 'cancelled') {
        return
      }
      setError(
        code === 'https_required'
          ? copy.secure
          : code === 'invalid_url'
            ? copy.invalid
            : copy.failed
      )
    } finally {
      running.current = false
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
  const showEditor = !webhook || (editing ?? (active && status.blocked))
  const note = error ?? podHealthNote(status)
  const settings =
    availability === 'install' ||
    (availability === 'available' && (denied || (active && !permissions.bodyFat)))
  return (
    <>
      <PodGroupHeading>{copy.section}</PodGroupHeading>
      <PodGroup>
        <PodGroupRow
          first
          icon={(color) => <HeartIcon color={color} size={18} />}
          label={copy.enabled}
          accessibilityLabel={copy.enabled}
          accessibilityRole="switch"
          accessibilityState={{ checked: enabled }}
          disabled={busy || (!enabled && availability !== 'available')}
          onPress={() => void run(() => (enabled ? bridge.disable() : bridge.enable()))}
          control={<PodSwitch on={enabled} />}
          testID="pod-health-enabled"
        />
        {active || webhook ? (
          <>
            <PodGroupRow
              icon={(color) => <RouteIcon color={color} size={18} />}
              testID="pod-health-destination"
              accessibilityLabel={webhook ? copy.host(webhook.host) : copy.destination}
              label={copy.destination}
              value={webhook ? `${webhook.host}/••••` : copy.missing}
              onPress={
                webhook
                  ? () => {
                      setConfirming(false)
                      setEditing(!showEditor)
                    }
                  : undefined
              }
              disabled={busy}
              chevron={!!webhook}
            />
            {showEditor ? (
              <UrlEditor
                busy={busy}
                onSave={(url) => void run(() => bridge.saveWebhookUrl(url))}
                onPaste={() => void run(() => bridge.pasteWebhookUrl())}
              />
            ) : null}
            {webhook ? (
              <>
                {confirming ? (
                  <PodGroupRow
                    testID="pod-health-cancel"
                    icon={(color) => <CloseIcon color={color} />}
                    label={copy.cancel}
                    onPress={() => setConfirming(false)}
                  />
                ) : null}
                <PodGroupRow
                  testID={confirming ? 'pod-health-confirm' : 'pod-health-clear'}
                  icon={(color) => <CloseIcon color={color} />}
                  label={confirming ? copy.confirmClear : copy.clear}
                  disabled={busy}
                  onPress={() =>
                    confirming ? void run(() => bridge.clearWebhookUrl()) : setConfirming(true)
                  }
                />
              </>
            ) : null}
            {background && permissions.backgroundSupported ? (
              <PodGroupRow
                icon={(color) => <SettingsIcon color={color} size={18} />}
                testID="pod-health-background"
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
            testID="pod-health-settings"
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
      {background ? (
        <PodGroupNote>
          {permissions.backgroundSupported ? copy.results.background_denied : copy.foreground}
        </PodGroupNote>
      ) : null}
      {active && permissions.weight && !permissions.bodyFat ? (
        <PodGroupNote>{copy.weightOnly}</PodGroupNote>
      ) : null}
      {active && webhook && permissions.weight ? <PodGroupNote>{copy.latest}</PodGroupNote> : null}
    </>
  )
}
