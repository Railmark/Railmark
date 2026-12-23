import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { createServer } from 'vite'

const [space, number] = process.argv.slice(2), key = `req:${number}`
const reader = createInterface({ input: process.stdin }), responses = reader[Symbol.asyncIterator]()
let sequence = 0
async function bridge(...args) {
  const id = ++sequence
  process.stdout.write(JSON.stringify({ id, method: 'Automation.WorkflowRecord', args }) + '\n')
  const reply = JSON.parse((await responses.next()).value)
  assert.equal(reply.id,id)
  if (reply.error) throw Error(reply.error)
  return reply.value
}
const vite = await createServer({configFile:false,appType:'custom',logLevel:'silent',resolve:{tsconfigPaths:true},server:{middlewareMode:true,watch:null,ws:false},optimizeDeps:{noDiscovery:true}})
try {
  const { openJournal,createLocalWorkflowBackend } = await vite.ssrLoadModule('/lib/orchestration/journal.ts')
  const { enqueue } = await vite.ssrLoadModule('/lib/orchestration/queue.ts')
  const { advance,start } = await vite.ssrLoadModule('/lib/orchestration/run.ts')
  const storage = {getItem:()=>null,setItem:()=>assert.fail('unexpected cache write'),removeItem:()=>{}}
  const open = () => openJournal(storage,space+key,createLocalWorkflowBackend(space,key,bridge))
  let journal = await open()
  const snapshot=JSON.stringify({acceptance:'退款只执行一次',children:[]})
  const plan={teamId:1,requirementId:Number(number),workflow:'light',steps:['tester','review'].map(slot=>({id:slot,slot,label:slot,actorId:1}))}
  const env={snapshot,cloud:false,history:[],actors:[{id:1,teamId:1,kind:'human',enabled:true,role:'owner'}]}
  await journal.save(journal.current(),{policy:{},run:start(plan,snapshot)})
  for (const slot of ['tester','review']) {
    const {run}=journal.current(); assert.equal(run.plan.steps[run.cursor].slot,slot)
    await enqueue(key,journal,slot,()=>{},async ()=>({run:advance(run,env,{kind:'pass',text:'已人工复核',evidence:{AC1:'两次请求只退款一次'}}),pending:undefined}))
    journal=await open()
    assert.equal(journal.current().job,undefined); assert.equal(journal.current().run.log.at(-1).kind,'pass')
    await journal.save(journal.current(),{...journal.current(),policy:{parallel:false}})
  }
  assert.equal(journal.current().run.cursor,2)
} finally {await vite.close();reader.close();process.stdin.destroy()}
