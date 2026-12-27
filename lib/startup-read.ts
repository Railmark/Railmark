import { t } from './i18n'

// Bound only initial reads. Never release a write queue on a timer for a mutation.
export async function startupRead<T>(read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(t('读取工作区超时，请重试。'))
        reject(error)
        controller.abort(error)
      }, 15_000)
    })
    return await Promise.race([read(controller.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}
