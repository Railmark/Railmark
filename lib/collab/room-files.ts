import { ensureCurrent } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { metadata, previewAttachment, type Attachment, type Preview } from './attachment'
import type { RoomAction, RoomMessage } from './room-model'

function localFile(key: string, content?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('railmark.collab.files', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('attachments')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('attachments', content ? 'readwrite' : 'readonly')
      const store = tx.objectStore('attachments')
      const request = store.get(key)
      let conflict = false
      request.onsuccess = () => {
        if (content === undefined) return
        if (request.result === undefined) store.add(content, key)
        else if (request.result !== content) {
          conflict = true
          tx.abort()
        }
      }
      tx.oncomplete = () => { db.close(); resolve(request.result) }
      tx.onabort = () => { db.close(); reject(conflict ? Error('消息编号已使用') : tx.error) }
    }
  })
}

function fileKey(scope: string, session: string, id: string) {
  return JSON.stringify([scope, session, id])
}

export type PreparedFile = { id: string, file: File, preview: Preview }

export async function prepareFile(file: File, id: string = crypto.randomUUID()): Promise<PreparedFile> {
  return { id, file, preview: await previewAttachment(file) }
}

export async function uploadFile(scope: string, session: string, file: File, cloud: boolean, epoch: number,
  commit: (id: string, action: RoomAction) => Promise<void>) {
  await uploadPreparedFile(scope, session, await prepareFile(file), cloud, epoch, commit)
}

export async function uploadPreparedFile(scope: string, session: string, prepared: PreparedFile, cloud: boolean,
  epoch: number, commit: (id: string, action: RoomAction, signal?: AbortSignal) => Promise<void>, signal?: AbortSignal) {
  const { id, file, preview } = prepared
  const original = metadata(file)
  const name = preview.image ? original.name.replace(/\.[^.]+$/, '.png') : original.name
  const blob = preview.image ?? file
  const attachment = metadata(new File([blob], name))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let data = ''
  for (let i = 0; i < bytes.length; i += 16384) data += String.fromCharCode(...bytes.subarray(i, i + 16384))
  const content = btoa(data)
  ensureCurrent(epoch)
  signal?.throwIfAborted()
  if (!cloud) await localFile(fileKey(scope, session, id), content)
  signal?.throwIfAborted()
  await commit(session, { action: 'file', data: { id, attachment, content } }, signal)
}

export async function fileRpc(team: number, actor: number, session: string, action: 'send' | 'read',
  body: { id: string, attachment?: Attachment, content?: string }) {
  const { data, error } = await getSupabase().rpc('collab_file', {
    p_team: team, p_actor: actor, p_session: session, p_action: action, p_data: body,
  })
  if (error) {
    if (error.message === '[INVALID_FILE] 附件格式不支持或内容超出限制')
      throw Error('附件格式不支持或内容超出限制')
    if (error.message === '[FILE_NOT_FOUND] 附件不存在') throw Error('附件不存在')
    throw Error(error.message)
  }
  return data
}

export async function readFile(scope: string, session: string, message: RoomMessage, cloud: boolean, epoch: number,
  team: number, actor: number) {
  const { attachment, id } = message
  if (!attachment) throw Error('附件不存在')
  const content = cloud ? await fileRpc(team, actor, session, 'read', { id })
    : await localFile(fileKey(scope, session, id))
  ensureCurrent(epoch)
  if (typeof content !== 'string' || content.length > 3 * 1024 * 1024) throw Error('附件不存在')
  const bytes = Uint8Array.from(atob(content), value => value.charCodeAt(0))
  const file = new File([bytes], attachment.name)
  const actual = metadata(file)
  if (actual.size !== attachment.size || actual.format !== attachment.format) throw Error('附件不存在')
  return file
}
