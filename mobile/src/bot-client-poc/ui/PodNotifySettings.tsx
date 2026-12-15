import { notifyJa } from '../locales/pod-notify-ja'
import { PodGroup, PodGroupHeading, PodGroupNote, PodGroupRow, PodSwitch } from './PodSettingsGroup'
import { DesktopIcon, CheckIcon, GaugeIcon } from './PodIcons'
import { ChatIcon, PulseIcon } from './PodMenuIcons'
import type { PodNotifyControls } from './use-pod-alerts'
import type { PodDemoAlert } from '../core/pod-notify-model'

const rows = [
  { key: 'enabled', Icon: PulseIcon },
  { key: 'replies', Icon: CheckIcon },
  { key: 'questions', Icon: ChatIcon },
  { key: 'awayOnly', Icon: DesktopIcon }
] as const

const actions: PodDemoAlert[] = ['reply', 'item', 'dismiss', 'current', 'catchup']

export function PodNotifySettings({
  controls,
  onClose
}: {
  controls: PodNotifyControls
  onClose: () => void
}) {
  const { settings, permission, demo } = controls
  return (
    <>
      <PodGroupHeading>{notifyJa.section}</PodGroupHeading>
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
              disabled={controls.disabled}
              onPress={() => controls.toggle(key)}
              control={<PodSwitch on={settings[key]} />}
              testID={`pod-notify-${key}`}
            />
          ) : null
        )}
        {permission === 'denied' ? (
          <PodGroupRow
            icon={(color) => <GaugeIcon color={color} size={18} />}
            label={notifyJa.openSettings}
            chevron
            onPress={controls.openSettings}
          />
        ) : null}
        {controls.retry ? (
          <PodGroupRow
            icon={(color) => <GaugeIcon color={color} size={18} />}
            label={notifyJa.retry}
            onPress={controls.retry}
          />
        ) : null}
      </PodGroup>
      <PodGroupNote>{permission === 'denied' ? notifyJa.denied : notifyJa.delivery}</PodGroupNote>
      {demo && settings.enabled ? (
        <>
          <PodGroupHeading>{notifyJa.demo.section}</PodGroupHeading>
          <PodGroup>
            {actions.map((key) => (
              <PodGroupRow
                key={key}
                first={key === 'reply'}
                label={notifyJa.demo[key]}
                icon={(color) => <ChatIcon color={color} size={18} />}
                onPress={() => {
                  onClose()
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
