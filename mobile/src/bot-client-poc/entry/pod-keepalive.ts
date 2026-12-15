import { AppRegistry, DeviceEventEmitter, NativeModules, Platform } from 'react-native'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

type Service = { start(run: string): Promise<boolean>; stop(run: string): void }

const service: Service | undefined =
  POD_CHAT_ENTRY_ENABLED && Platform.OS === 'android' ? NativeModules.SaboKeepAlive : undefined
let sequence = 0
let active: { run: string; task: Promise<void> } | undefined

if (service) {
  AppRegistry.registerHeadlessTask('SaboKeepAlive', () => async ({ run }) => {
    if (active && active.run === run) {
      await active.task
    }
  })
}

function start(native: Service, stopped: () => void) {
  const run = String(++sequence)
  let finish: () => void
  const task = new Promise<void>((resolve) => {
    finish = resolve
  })
  active = { run, task }
  const end = (fromService: boolean) => {
    if (active?.run !== run) {
      return
    }
    active = undefined
    listener.remove()
    finish()
    if (fromService) {
      stopped()
    } else {
      native.stop(run)
    }
  }
  const listener = DeviceEventEmitter.addListener('SaboKeepAliveStopped', (id) => {
    if (id === run) {
      end(true)
    }
  })
  void native
    .start(run)
    .then((started) => {
      if (!started) {
        end(true)
      }
    })
    .catch(() => end(true))
  return () => end(false)
}

export const startPodKeepAlive = service
  ? (stopped: () => void) => start(service, stopped)
  : undefined
