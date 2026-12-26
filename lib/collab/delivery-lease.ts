import type { LedgerRecord } from './ledger'

export const deliveryLeases = new Map<string, { check: (revision: number) => Promise<void>, token: string }>()

export async function checkDeliveryLease(session: LedgerRecord) {
  const lease = deliveryLeases.get(session.id)
  if (!lease) throw Error('协作执行租约不存在')
  await lease.check(session.revision)
  if (deliveryLeases.get(session.id) !== lease) throw Error('协作执行租约已变更')
  return lease.token
}
