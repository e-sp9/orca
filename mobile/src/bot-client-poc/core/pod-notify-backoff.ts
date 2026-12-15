const delays = [1000, 2000, 5000, 15_000, 30_000]

export function podNotifyBackoff() {
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    cancel,
    reset() {
      cancel()
      attempt = 0
    },
    pending: () => timer !== undefined,
    schedule(run: () => void) {
      cancel()
      timer = setTimeout(() => {
        timer = undefined
        run()
      }, delays[attempt])
      attempt = Math.min(attempt + 1, delays.length - 1)
    }
  }
}
