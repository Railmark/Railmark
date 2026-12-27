import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

// WebView2 can advertise the app target before a browser-level CDP client
// exposes any pages. Attach to that target, never to a new browser tab.
export async function waitFor(label, check, timeout = 15000) {
  const end = Date.now() + timeout
  let problem
  do {
    try {
      const result = await check()
      if (result) return result
    } catch (e) {
      problem = e
    }
    await delay(150)
  } while (Date.now() < end)
  throw new Error('Timed out waiting for ' + label, { cause: problem })
}

export async function connectApp(port) {
  const host = '127.0.0.1:' + port
  const socket = await waitFor('Railmark WebView2 target', async () => {
    const list = await fetch('http://' + host + '/json/list', { signal: AbortSignal.timeout(1000) })
    const target = (await list.json()).find(t => t.url.startsWith('http://mygo.localhost/') && t.webSocketDebuggerUrl)
    if (!target) return
    const path = new URL(target.webSocketDebuggerUrl).pathname
    if (!path.startsWith('/devtools/page/')) return
    const ws = new WebSocket('ws://' + host + path)
    await once(ws, 'open', { signal: AbortSignal.timeout(4000) })
    return ws
  }, 45000)

  let serial = 0
  const pending = new Map()
  socket.onmessage = event => {
    const { id, result, error } = JSON.parse(event.data)
    const handler = pending.get(id)
    if (handler) error ? handler.reject(new Error(error.message)) : handler.resolve(result)
  }
  socket.onclose = () => {
    for (const handler of pending.values()) handler.reject(new Error('WebView2 disconnected'))
  }
  const send = (method, params = {}) => {
    const id = ++serial
    const { promise, resolve, reject } = Promise.withResolvers()
    const timer = setTimeout(() => reject(new Error(method + ' timed out')), 5000)
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
    return promise.finally(() => {
      clearTimeout(timer)
      pending.delete(id)
    })
  }
  return { send, close: () => socket.close() }
}

export function appControls(send) {
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async function element(label, find) {
    return waitFor(label, async () => {
      const { root } = await send('DOM.getDocument', { depth: 0 })
      const node = await find(root.nodeId)
      if (!node) return
      await send('DOM.scrollIntoViewIfNeeded', node)
      const { object } = await send('DOM.resolveNode', node)
      try {
        // An opening or closing sheet may still cover a visible button.
        const { result } = await send('Runtime.callFunctionOn', {
          objectId: object.objectId, awaitPromise: true, returnByValue: true,
          functionDeclaration: `async function () {
            const first = this.getBoundingClientRect()
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
            const rect = this.getBoundingClientRect()
            if (this.matches(':disabled,[aria-disabled=true]') || !rect.width || !rect.height ||
                first.x !== rect.x || first.y !== rect.y || first.width !== rect.width || first.height !== rect.height) return
            const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
            if (this.contains(document.elementFromPoint(x, y))) return { x, y }
          }`,
        })
        if (result.value) return { node, point: result.value }
      } finally {
        await send('Runtime.releaseObject', { objectId: object.objectId })
      }
    })
  }

  // Wait for the exact accessible name and role, then dispatch real pointer input.
  function button(name, role = 'button') {
    return element(name, async nodeId => {
      const { nodes } = await send('Accessibility.queryAXTree', { nodeId, role, accessibleName: name })
      const match = nodes.find(n => !n.ignored && !n.properties?.some(p => p.name === 'disabled' && p.value.value))
      if (match?.backendDOMNodeId) return { backendNodeId: match.backendDOMNodeId }
    })
  }
  function field(selector) {
    return element(selector, async nodeId => {
      const input = await send('DOM.querySelector', { nodeId, selector })
      if (input.nodeId) return input
    })
  }
  async function press(target) {
    const point = { ...target.point, button: 'left', clickCount: 1 }
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point })
  }
  async function click(name, role = 'button') {
    await press(await button(name, role))
  }
  async function clickField(selector) {
    await press(await field(selector))
  }
  async function insertText(text) {
    await send('Input.insertText', { text })
  }
  async function fill(selector, text) {
    const { node } = await field(selector)
    await send('DOM.focus', node)
    await insertText(text)
  }
  return { evaluate, button, field, click, clickField, fill, insertText }
}
