import assert from 'node:assert/strict'

export async function verifyRoom({clientA, clientB, rpc, actorA, actorB, teamId, rid, bot, subscribeTable, waitFor}) {
  const id = crypto.randomUUID()
  const ledger = (client, actor, action, expected, snapshot, token = '') => rpc(client, 'collab_ledger', {
    p_team: teamId, p_actor: actor, p_action: action, p_id: id, p_expected: expected, p_snapshot: snapshot, p_token: token,
  })
  const room = (client, actor, action, data = {}) => rpc(client, 'collab_room', {
    p_team: teamId, p_actor: actor, p_session: id, p_action: action, p_data: data,
  })
  const snapshot = { id, revision: 0, requirementId: rid, name: 'QA', status: 'running', stageIndex: 0,
    stages: [{title: '主持', slot: 'clarifier', actorId: bot}], messages: [], docs: [], comments: [], assets: [] }
  await ledger(clientA,actorA,'save',0,snapshot)
  const lease = crypto.randomUUID()
  await ledger(clientA,actorA,'acquire',1,null,lease)
  await assert.rejects(ledger(clientB,actorB,'acquire',1,null,crypto.randomUUID()), /LEASE_HELD/)
  await ledger(clientA,actorA,'save',1,{...snapshot, revision: 1, status: 'blocked',
    gate: {id: 'question', kind: 'question', ownerActorId: actorA, reason: '范围'},
    messages: [{type:'question', id:'question', actorId:bot, stageIndex:0, text:'范围'}]},lease)
  await room(clientA,actorA,'invite',{actorId:actorB})
  const changes = []
  await subscribeTable(clientB,'room-b','collab_room_updates','team_id=eq.' + teamId, e=>changes.push(e))
  const msg = {id:crypto.randomUUID(),text:'@QA 同名 确认范围', mentions:[actorB]}
  await room(clientA,actorA,'send',msg)
  await waitFor(()=>changes.length>0,'room updates on B')
  const seen = await room(clientB,actorB,'list')
  assert.equal(seen.messages.at(-1).text,msg.text)
  await room(clientB,actorB,'send',{id:crypto.randomUUID(),text:'收到',mentions:[],replyTo:msg.id})
  const reply = (await room(clientA,actorA,'list')).messages.at(-1)
  assert.equal(reply.text,'收到')
  assert.equal(reply.replyActorId,actorA)
  console.log('Cloud room, lease exclusion, invite, realtime, mention and reply passed')
}
