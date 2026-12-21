import { AppRegistry, DeviceEventEmitter, NativeModules, Platform } from 'react-native'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

type Service = {
  start(run: string): Promise<'started' | 'deferred' | 'rejected'>
  stop(run: string): void
  setStatus(run: string, state: string): void
}
type Ended = (reason: 'stopped' | 'deferred') => void

const service: Service | undefined =
  POD_CHAT_ENTRY_ENABLED && Platform.OS === 'android' ? NativeModules.SaboKeepAlive : undefined
let sequence = 0
let active: { run: string; task: Promise<void>; started?: () => void } | undefined

if (service) {
  AppRegistry.registerHeadlessTask('SaboKeepAlive', () => async ({ run }) => {
    if (active && active.run === run) {
      active.started?.()
      await active.task
    }
  })
}

function start(native: Service, ended: Ended, started?: () => void) {
  const run = String(++sequence)
  let finish: () => void
  const task = new Promise<void>((resolve) => {
    finish = resolve
  })
  active = { run, task, started }
  const end = (reason: 'stopped' | 'deferred' | 'cancelled') => {
    if (active?.run !== run) {
      return
    }
    active = undefined
    listener.remove()
    finish()
    if (reason !== 'cancelled') {
      ended(reason)
    } else {
      native.stop(run)
    }
  }
  const listener = DeviceEventEmitter.addListener('SaboKeepAliveStopped', (id) => {
    if (id === run) {
      end('stopped')
    }
  })
  void native
    .start(run)
    .then((result) => {
      if (result !== 'started') {
        end(result === 'deferred' ? 'deferred' : 'stopped')
      }
    })
    .catch(() => end('stopped'))
  return {
    stop: () => end('cancelled'),
    setStatus: (value: string) => {
      if (active?.run === run) {
        native.setStatus(run, value)
      }
    }
  }
}

export const startPodKeepAlive = service
  ? (ended: Ended, started?: () => void) => start(service, ended, started)
  : undefined
