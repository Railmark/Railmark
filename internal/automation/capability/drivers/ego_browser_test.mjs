// Explicit offline contract test for the embedded script. Never uses a user's
// browser profile or starts Ego. Run from the repo root with Node + Playwright.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright'

const script = await readFile(new URL('ego.mjs',import.meta.url),'utf8')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const run = new AsyncFunction('job','createTaskSpace','useTaskSpace','console',script)
const incoming = []
const server = createServer((req,res) => {
  incoming.push(req.url)
  if(req.url === '/redirect') return res.writeHead(302,{ Location:'/outside' }).end()
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'})
  if(req.url === '/signin') return res.end('<input type=password id=status>')
  res.end('<title>Test</title><input id=status value="pending"><img src="/outside"><script>fetch("/outside")</script>')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try {
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({ headless:true, chromiumSandbox:true, channel:process.platform==='darwin'?'chrome':undefined })
  const context=await browser.newContext({ serviceWorkers:'block', acceptDownloads:false })
  let task, page
  const create = async () => {
    page=await context.newPage()
    const cdp=await context.newCDPSession(page)
    return task={
      page:()=>({ cdp:(method,params)=>cdp.send(method,params),goto:(...args)=>page.goto(...args),evaluate:(fn,x)=>page.evaluate(fn,x) }),
      newPage:async()=>task.page('p2'),
      tabs:async()=>[{ label:'p1' },{ label:'p2',url:page.url() }],
      finish:()=>page.close(),
    }
  }
  const call=async x=>{
    let report
    await run({ URL:base+'/orders/O-42',Selector:'#status',Keep:true,...x },create,async()=>task,{
      log:s=>{report=JSON.parse(s.slice('RAILMARK_VIEW '.length))},
    })
    return report
  }
  const read=await call({})
  assert.equal(read.Field?.status,'pending',JSON.stringify(read))
  const filled=await call({Action:'fill',Loader:read.Loader,Previous:read.Field,Value:'paid'})
  assert.equal(filled.Field?.status,'paid',JSON.stringify(filled))
  await page.evaluate(()=>{ const el=document.querySelector('#status'); el.replaceWith(el.cloneNode()) })
  const old=await call({Action:'fill',Loader:filled.Loader,Previous:filled.Field,Value:'stale'})
  assert.equal(old.Code,'STALE_REF')
  assert.equal((await call({URL:base+'/signin'})).Code,'LOGIN_REQUIRED')
  assert.ok((await call({URL:base+'/redirect'})).Code)
  assert.deepEqual(incoming,['/orders/O-42','/signin','/redirect'])
  console.log('PASS: exact document, no subresource/redirect, field read, fill, stale node and login refusal')
} finally {
  await browser?.close()
  server.close()
}
