import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'

const url = process.argv[2], pending = new Map()
const input = createInterface({ input: process.stdin })
let id = 0
input.on('line', line => {
  const result = JSON.parse(line)
  const callback = pending.get(result.id)
  pending.delete(result.id)
  if (result.error) callback.reject(Error(result.error))
  else callback.resolve(result.value)
})
function call(method, ...args) {
  return new Promise((resolve, reject) => {
    pending.set(++id, { method, resolve, reject })
    process.stdout.write(JSON.stringify({ id, method, args }) + '\n')
  })
}
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined, chromiumSandbox: true })
try {
  const ctx = await browser.newContext({ locale:'zh-CN', viewport:{width:1440,height:930}, serviceWorkers:'block' })
  await ctx.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
  await ctx.exposeFunction('desktopCall', call)
  await ctx.addInitScript(() => {
    window.mygo = { call: window.desktopCall, locale:'zh-CN', platform:'darwin', on:() => () => {} }
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(8500)
  const btn = name => p.getByRole('button',{name,exact:true})
  const fill = (key,value) => p.locator('#capability-binding [name="'+key+'"]').fill(value)
  async function bind(id, name, provider, fields) {
    await btn('添加目标').click()
    await fill('id',id)
    await fill('label',name)
    await p.locator('#binding-provider').click()
    await p.getByRole('option',{name:provider}).click()
    for (const [key,value] of Object.entries(fields)) await fill(key,value)
    await btn('保存').click()
    const row=p.getByRole('listitem').filter({hasText:name+' · '})
    await row.getByRole('button',{name:'验证目标'}).click()
    await btn('开始验证').click()
    await p.getByText(name+' · 已验证',{exact:true}).waitFor()
  }
  try {
    await p.goto(url+'/#/settings/capabilities')
    await btn('添加目标').waitFor({timeout:20000})
    await bind('orders-db','订单测试数据源',/SQLite/,{endpoint:process.argv[3],table:'orders',keyColumn:'id',valueColumn:'state'})
    await bind('orders-web','测试站点',/Ego Lite.*网页读取/,{endpoint:url+'/orders/{orderId}',selector:'#status'})
    await p.getByRole('combobox',{name:'订单网页'}).selectOption('orders-web')
    await p.getByRole('combobox',{name:'只读订单库'}).selectOption('orders-db')
    await p.getByRole('textbox',{name:'订单号'}).fill('O-42')
    await btn('允许本次只读核对').click()
    await p.getByText('支付状态一致',{exact:true}).waitFor({timeout:20000})
    assert(!await p.getByText('paid',{exact:true}).count())
    await p.getByText('web.read · orders-web',{exact:true}).or(p.getByText('网页读取 · orders-web',{exact:true})).first().waitFor()
    if (process.env.RAILMARK_SNAPSHOT) await p.screenshot({path:process.env.RAILMARK_SNAPSHOT,fullPage:true})
    console.error('Desktop settings → private bridge → verified Ego + SQLite → local matching verdict passed')
  } catch (e) {
    console.error((await p.locator('body').innerText()).slice(-750))
    throw e
  }
} finally {
  await browser.close()
  input.close()
}
