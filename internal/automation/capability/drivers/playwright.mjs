// Private, headless browser owned by one approved run, binding and revision.
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
const { chromium } = createRequire(import.meta.url)(process.argv[1])
const browser = await chromium.launch({
  headless:true, chromiumSandbox:true,
  channel: process.platform === 'darwin' ? 'chrome' : process.platform === 'win32' ? 'msedge' : undefined,
})
let page, control, attempted, invalidated=false, target
const fail=code=>{ throw new Error(code) }
const forbidden=/pass(word|code)?|token|otp|secret|payment|delete|publish|upload|download|send|submit|execute|支付|确认|提交|删除|发送|上传|下载|密码|验证码|发布|执行/i
const bootstrap=async job=>{
  target=job.url
  const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',permissions:[]})
  const policy="sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'none'"
  let loaded=false, code='PROVIDER_ERROR'
  await context.routeWebSocket('**/*',socket=>socket.close())
  await context.route('**/*',async route=>{
    const req=route.request()
    if (loaded || req.method()!=='GET' || req.url()!==target || req.resourceType()!=='document' ||
        req.frame()!==page.mainFrame()) {
      invalidated=true
      return route.abort()
    }
    loaded=true
    try {
      // No Cookie, Referer, ambient credentials, automatic redirects or download.
      const res=await fetch(target,{redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(5000)})
      if ([401,403].includes(res.status)) code='LOGIN_REQUIRED'
      if (res.status>=300&&res.status<400) code='SCOPE_DENIED'
      if (!res.ok || !/^text\/html\b/i.test(res.headers.get('content-type')||'') ||
          /attachment/i.test(res.headers.get('content-disposition')||'')) return route.abort()
      let length=0
      const parts=[]
      for await(const chunk of res.body){
        length+=chunk.length
        if(length>524288) return route.abort()
        parts.push(chunk)
      }
      return route.fulfill({status:200,body:Buffer.concat(parts),headers:{
        'content-security-policy':policy,'content-type':'text/html; charset=utf-8','cache-control':'no-store',
        'x-dns-prefetch-control':'off','referrer-policy':'no-referrer',
      }})
    }catch{return route.abort()}
  })
  page=await context.newPage()
  page.setDefaultTimeout(2500)
  context.on('page',p=>{invalidated=true;void p.close().catch(()=>{})})
  page.on('frameattached',()=>invalidated=true)
  page.on('dialog',d=>{invalidated=true;void d.dismiss().catch(()=>{})})
  page.on('download',d=>{invalidated=true;void d.cancel().catch(()=>{})})
  await page.goto(target,{waitUntil:'domcontentloaded',timeout:6000}).catch(()=>fail(code))
  if (/^(登录|sign in|log in)/i.test(await page.title())) fail('LOGIN_REQUIRED')
  if (/^(404|403|500|not found)/i.test(await page.title())) fail('PROVIDER_ERROR')
}

const read=async job=>{
  if (invalidated||job.url!==target||page.url()!==target||page.frames().length!==1) fail('STALE_REF')
  if (await page.locator('input[type=password],input[autocomplete=one-time-code]').count()) fail('LOGIN_REQUIRED')
  const locator=page.locator(job.selector)
  const count=await locator.count()
  if (!count&&!control)return {}
  if (count!==1||!await locator.isVisible()||!await locator.isEnabled())fail('SCOPE_DENIED')
  if (!control) control=await locator.elementHandle()
  // The element handle must still refer to the selected node. A new control
  // reusing the same id is never a valid continuation of the old observation.
  const field=await locator.evaluate((el,expected)=>{
    if(el!==expected||!el.isConnected||el.closest('[hidden],[inert],[aria-hidden=true]')||
       el.querySelector('input,textarea,[contenteditable]'))return null
    const role=el.matches('button[type=button],input[type=button]')?'button':
      el.matches('input[type=checkbox],input[type=radio]')?'checkbox':
      el.matches('textarea,input[type=text],input[type=search],input:not([type])')?'textbox':'text'
    if(role==='text'&&el.matches('input,button,select'))return null
    return {role,status:role==='checkbox'?String(el.checked):String(el.matches('input,textarea')?el.value:el.innerText).trim(),
      protected:!!(el.form||el.closest('form,a,[contenteditable]')||el.readOnly),
      hint:[el.id,el.name,el.type,el.getAttribute('aria-label'),el.getAttribute('placeholder'),el.autocomplete].join(' ')}
  },control)
  if(!field)fail('STALE_REF')
  // A read-only payment-status label can contain "payment" in its DOM id.
  // Never apply that exception to fields, credentials, or an input action.
  const statusLabel=field.role==='text' && !job.action &&
    /^(paid|pending|cancelled|canceled|refunded|已支付|待支付|已退款|已取消)$/i.test(field.status) &&
    !/pass(word|code)?|token|otp|secret|密码|验证码/i.test(field.hint)
  if(field.status.length>1024 || (forbidden.test(field.hint)&&!statusLabel))fail('SCOPE_DENIED')
  return field
}
const perform=async job=>{
  if(job.probe)return {ready:true}
  if(!page&&!job.action)await bootstrap(job)
  const f=await read(job)
  const project=({status,role})=>({Field:{status,role}})
  if(!job.action)return project(f)
  if(f.role!==job.previous.role||f.status!==job.previous.status)fail('STALE_REF')
  if(f.protected||forbidden.test(f.status)||forbidden.test(f.hint))fail('SCOPE_DENIED')
  if(job.action==='click' && ['button','checkbox'].includes(f.role)){
    attempted=true
    await control.click()
  }else if(job.action==='fill'&&f.role==='textbox'){
    attempted=true
    await control.fill(job.value)
  }else if(job.action==='scroll'&&await control.evaluate(el=>el.scrollHeight>el.clientHeight)){
    attempted=true
    await control.evaluate((el,dy)=>el.scrollBy({top:dy,behavior:'instant'}),job.direction==='up'?-120:120)
  }else fail('SCOPE_DENIED')
  const after=await read(job)
  if(job.action==='fill'&&after.status!==job.value.trim())fail('EFFECT_UNKNOWN')
  return project(after)
}
try {
  for await(const line of createInterface({input:process.stdin})){
    attempted=false
    let reply
    try{reply=await perform(JSON.parse(line))}
    catch(e){
      const code=['STALE_REF','SCOPE_DENIED','LOGIN_REQUIRED'].includes(e.message)?e.message:'PROVIDER_ERROR'
      reply={code:attempted?'EFFECT_UNKNOWN':code}
    }
    process.stdout.write(JSON.stringify(reply)+'\n')
    if(reply.code)break
  }
} finally {await browser.close()}
