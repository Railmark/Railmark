// Embedded into ego-browser nodejs. Input is one host-generated JSON literal.
// Load a single, bounded HTML response without credentials or redirects. Chromium
// follows same-request redirects even with setBlockedURLs, so it renders an
// inert preview and never navigates to a business URL.
let task, page, attempted = false, report = {}
const fail = code => { throw new Error(code) }
const preview = 'about:blank'
const prepare = async () => {
  const response = await fetch(job.URL, { redirect:'manual', credentials:'omit', signal:AbortSignal.timeout(7000) })
  if ([401,403].includes(response.status)) fail('LOGIN_REQUIRED')
  if (response.status >= 300 && response.status < 400) fail('SCOPE_DENIED')
  if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '') ||
      /attachment/i.test(response.headers.get('content-disposition') || '')) fail('PROVIDER_ERROR')
  let size = 0
  const parts = []
  for await (const part of response.body) {
    size += part.length
    if (size > 524288) fail('PROVIDER_ERROR')
    parts.push(part)
  }
  const html = new TextDecoder('utf-8', { fatal:true }).decode(Buffer.concat(parts))
  const { frameTree } = await page.cdp('Page.getFrameTree')
  if (frameTree.frame.url !== preview) fail('SCOPE_DENIED')
  const policy = "default-src 'none'; base-uri 'none'; style-src 'unsafe-inline'; form-action 'none'"
  await page.cdp('Page.setDocumentContent', { frameId:frameTree.frame.id, html:
    '<!doctype html><head><meta http-equiv="Content-Security-Policy" content="'+policy+'"></head><body></body>' })
  const error = await page.evaluate(html => {
    const doc = document.createElement('template')
    doc.innerHTML = html
    if (doc.content.querySelector('iframe,frame,object,embed,meta[http-equiv="refresh" i]')) return 'SCOPE_DENIED'
    const title = doc.content.querySelector('title')?.textContent.trim() || ''
    if (/^(登录|sign in|log in)/i.test(title)) return 'LOGIN_REQUIRED'
    if (/^(404|403|500|not found)/i.test(title)) return 'PROVIDER_ERROR'
    doc.content.querySelectorAll('script,base,link,meta,title,svg,math').forEach(el => el.remove())
    for (const el of doc.content.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) {
        if (/^(on|src|href|action|target|formaction|autofocus|autoplay|ping)/i.test(attr.name)) el.removeAttribute(attr.name)
      }
    }
    document.body.replaceChildren(doc.content)
  }, html)
  if (error) fail(error)
}
const identify = async () => {
  const tabs = await task.tabs()
  if (tabs.length !== 2 || !tabs.some(t => t.label==='p1') ||
      !tabs.some(t => t.label==='p2' && t.url===preview)) fail('SCOPE_DENIED')
  const { frameTree } = await page.cdp('Page.getFrameTree')
  const frame = frameTree.frame
  if (!frame.loaderId || frame.url !== preview || frameTree.childFrames?.length ||
      frame.unreachableUrl || frame.mimeType !== 'text/html') fail('SCOPE_DENIED')
  const { root } = await page.cdp('DOM.getDocument', { depth: 0 })
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: job.Selector })
  if (!nodeId) return frame.loaderId + '-empty'
  const { node } = await page.cdp('DOM.describeNode', { nodeId, depth: 0 })
  if (!node.backendNodeId) fail('SCOPE_DENIED')
  return frame.loaderId + '-' + node.backendNodeId
}
const read = () => page.evaluate(({ URL, Selector }) => {
  if (location.href !== URL || document.querySelector('iframe,frame,object,embed')) return { error: 'SCOPE_DENIED' }
  if (document.querySelector('input[type=password],input[autocomplete=one-time-code]') ||
      /^(登录|sign in|log in)/i.test(document.title)) return { error: 'LOGIN_REQUIRED' }
  if (/^(404|403|500|not found)/i.test(document.title)) return { error: 'PROVIDER_ERROR' }
  const list = document.querySelectorAll(Selector)
  if (!list.length) return {}
  const el = list[0]
  if (list.length !== 1 || !el.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true }) ||
      el.closest('[hidden],[inert],[aria-hidden=true]') || el.matches(':disabled,[aria-disabled=true]') ||
      el.querySelector('input,textarea,[contenteditable]')) return { error: 'SCOPE_DENIED' }
  if (el.matches('input') && !['text','search','checkbox','radio','button'].includes(el.type))
    return { error: 'SCOPE_DENIED' }
  const role = el.matches('input[type=checkbox],input[type=radio]') ? 'checkbox' :
    el.matches('button[type=button],input[type=button]') ? 'button' :
    el.matches('input,textarea') ? 'textbox' : 'text'
  const value = role === 'checkbox' ? String(el.checked) : (el.matches('input,textarea') ? el.value : el.innerText)
  const status = String(value).trim()
  return status.length > 1024 ? { error: 'SCOPE_DENIED' } : { status, role }
}, { URL: preview, Selector: job.Selector })

try {
  task = job.Action ? await useTaskSpace(job.Space) : await createTaskSpace(job.Space)
  // Ego's p1 can be an extension-owned New Tab page. Leave it untouched and
  // use only the dedicated about:blank tab returned by newPage.
  page = job.Action ? task.page('p2') : await task.newPage()
  await page.cdp('Network.enable', {})
  await page.cdp('Network.setBlockedURLs', { urls:['*'] })
  if (!job.Action) await prepare()
  const loader = await identify()
  const before = await read()
  if (before.error) fail(before.error)
  if (job.Action) {
    if (job.Loader !== loader || before.role !== job.Previous.role || before.status !== job.Previous.status ||
        await identify() !== loader) fail('STALE_REF')
    attempted = true
    const acted = await page.evaluate(({ URL, Selector, Action, Previous, Value, Direction }) => {
      const els = document.querySelectorAll(Selector)
      const el = els[0]
      if (location.href !== URL || els.length !== 1 || !el.checkVisibility() ||
          el.closest('form,a,[inert],[hidden],[contenteditable]') ||
          el.matches(':disabled,[aria-disabled=true]') ||
          document.querySelector('input[type=password],input[autocomplete=one-time-code],iframe,frame')) return false
      if (Action === 'click' && el.matches('input[type=checkbox],input[type=radio]') &&
          Previous.role === 'checkbox' && !el.form) el.click()
      else if (Action === 'fill' && Previous.role === 'textbox' && el.matches('input,textarea') &&
               ['text','search','textarea'].includes(el.type) && !el.readOnly && !el.form &&
               !/pass|token|secret|otp|credential|password|密码|验证码/i.test(el.outerHTML.slice(0,512))) {
        el.value = Value
        el.dispatchEvent(new InputEvent('input', { bubbles:true, inputType:'insertText', data:Value }))
      } else if (Action === 'scroll' && el.scrollHeight > el.clientHeight) {
        el.scrollBy({ top:Direction === 'up' ? -120 : 120, behavior:'instant' })
      } else return false
      return true
    }, { ...job, URL:preview })
    if (!acted) { attempted=false; fail('SCOPE_DENIED') }
  }
  const field = job.Action ? await read() : before
  if (field.error || (job.Action && !field.role) || (job.Action === 'fill' && field.status !== job.Value.trim()) ||
      await identify() !== loader) fail('STALE_REF')
  report = { Loader:loader, Field:field }
} catch (error) {
  const code = ['SCOPE_DENIED','STALE_REF','LOGIN_REQUIRED'].includes(error.message) ? error.message : 'PROVIDER_ERROR'
  report = { Code:attempted ? 'EFFECT_UNKNOWN' : code }
} finally {
  if (task && (!job.Keep || report.Code || !report.Field?.role)) {
    try { await task.finish({ keep:[] }); report.Closed=true } catch {}
  }
}
console.log('RAILMARK_VIEW ' + JSON.stringify(report))
