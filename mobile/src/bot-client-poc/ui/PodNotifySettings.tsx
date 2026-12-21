import { useState } from 'react'
import { notifyJa } from '../locales/pod-notify-ja'
import { PodGroup, PodGroupHeading, PodGroupNote, PodGroupRow, PodSwitch } from './PodSettingsGroup'
import { DesktopIcon, CheckIcon } from './PodIcons'
import { ChatIcon, PinIcon, PulseIcon, RefreshIcon, SettingsIcon } from './PodMenuIcons'
import type { PodNotifyControls } from './use-pod-alerts'
import type { PodDemoAlert } from '../core/pod-notify-model'

const rows = [
  { key: 'enabled', Icon: PulseIcon },
  { key: 'replies', Icon: CheckIcon },
  { key: 'questions', Icon: ChatIcon },
  { key: 'awayOnly', Icon: DesktopIcon },
  { key: 'keepAlive', Icon: PinIcon }
] as const

const actions: PodDemoAlert[] = [
  'delayed',
  'relay',
  'direct',
  'reply',
  'item',
  'dismiss',
  'current',
  'catchup'
]

export function PodNotifySettings({
  controls,
  onClose
}: {
  controls: PodNotifyControls
  onClose: () => void
}) {
  const { settings, permission, demo, keepAliveSupported, path, connected, diagnostics, test } =
    controls
  const [result, setResult] = useState<string>()
  const route =
    notifyJa.route[connected && (path === 'direct' || path === 'relay') ? path : 'offline']
  const summary = [route, notifyJa.subscription[diagnostics.state]]
  if (keepAliveSupported) {
    summary.push(diagnostics.running ? notifyJa.running : notifyJa.stopped)
  }
  const note = !keepAliveSupported
    ? notifyJa.unsupported
    : path === 'relay'
      ? notifyJa.relay
      : path === 'direct'
        ? notifyJa.direct
        : undefined
  return (
    <>
      <PodGroupHeading>{[notifyJa.section, summary.join('  ·  ')].join('　')}</PodGroupHeading>
      <PodGroup>
        {rows.map(({ key, Icon }) =>
          key === 'enabled' || settings.enabled ? (
            <PodGroupRow
              key={key}
              first={key === 'enabled'}
              icon={(color) => <Icon color={color} size={18} />}
              label={notifyJa[key]}
              accessibilityLabel={notifyJa[key]}
              accessibilityRole="switch"
              accessibilityState={{ checked: settings[key] }}
              disabled={controls.disabled || (key === 'keepAlive' && !keepAliveSupported)}
              onPress={() => controls.toggle(key)}
              control={<PodSwitch on={settings[key]} />}
              testID={`pod-notify-${key}`}
            />
          ) : null
        )}
        {test ? (
          <PodGroupRow
            icon={(color) => <PulseIcon color={color} size={18} />}
            label={notifyJa.test}
            testID="pod-notify-test"
            accessibilityRole="button"
            accessibilityLabel={notifyJa.test}
            disabled={controls.disabled}
            onPress={() => {
              setResult(undefined)
              void test().then(setResult)
            }}
          />
        ) : null}
        {permission === 'denied' ? (
          <PodGroupRow
            icon={(color) => <SettingsIcon color={color} size={18} />}
            label={notifyJa.openSettings}
            chevron
            onPress={controls.openSettings}
          />
        ) : null}
        {controls.retry ? (
          <PodGroupRow
            icon={(color) => <RefreshIcon color={color} size={18} />}
            label={controls.retry.label}
            onPress={controls.retry.run}
          />
        ) : null}
      </PodGroup>
      {diagnostics.error ? <PodGroupNote>{diagnostics.error}</PodGroupNote> : null}
      {test ? <PodGroupNote live>{result ?? notifyJa.local}</PodGroupNote> : null}
      {permission === 'denied' ? (
        <PodGroupNote>{settings.enabled ? notifyJa.revoked : notifyJa.denied}</PodGroupNote>
      ) : null}
      <PodGroupNote>{notifyJa.delivery}</PodGroupNote>
      {settings.enabled && note ? <PodGroupNote>{note}</PodGroupNote> : null}
      {demo && settings.enabled ? (
        <>
          <PodGroupHeading>{notifyJa.demo.section}</PodGroupHeading>
          <PodGroup>
            {actions.map((key) => (
              <PodGroupRow
                key={key}
                first={key === 'delayed'}
                label={notifyJa.demo[key]}
                icon={(color) => <ChatIcon color={color} size={18} />}
                onPress={() => {
                  if (key !== 'direct' && key !== 'relay') {
                    onClose()
                  }
                  demo(key)
                }}
              />
            ))}
          </PodGroup>
        </>
      ) : null}
    </>
  )
}
