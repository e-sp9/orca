import { AppRegistry, DeviceEventEmitter, NativeModules, Platform } from 'react-native'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

type Service = {
  start(run: string): Promise<'started' | 'deferred' | 'rejected'>
  stop(run: string): void
  setReconnecting(run: string, reconnecting: boolean): void
}
type Ended = (reason: 'stopped' | 'deferred') => void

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

function start(native: Service, ended: Ended) {
  const run = String(++sequence)
  let finish: () => void
  const task = new Promise<void>((resolve) => {
    finish = resolve
  })
  active = { run, task }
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
    setReconnecting: (value: boolean) => {
      if (active?.run === run) {
        native.setReconnecting(run, value)
      }
    }
  }
}

export const startPodKeepAlive = service ? (ended: Ended) => start(service, ended) : undefined
