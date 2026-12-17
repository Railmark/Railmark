export function scheduleRefresh(refresh: () => void) {
  let quiet: ReturnType<typeof setTimeout> | undefined
  let limit: ReturnType<typeof setTimeout> | undefined
  function cancel() {
    clearTimeout(quiet)
    clearTimeout(limit)
    quiet = limit = undefined
  }
  function run() {
    cancel()
    refresh()
  }
  return {
    cancel,
    notify() {
      clearTimeout(quiet)
      quiet = setTimeout(run, 300)
      limit ??= setTimeout(run, 1500)
    },
  }
}
