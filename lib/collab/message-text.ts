import { t } from '../i18n'
import { isConsultationCancellation } from './consultation'
import type { CollabMessage } from './types'

// Keep the original execution reason in the ledger while presenting the same
// localized status in conversation previews, history and search.
export function messageText(message: CollabMessage) {
  return isConsultationCancellation(message) ? t('已取消咨询') : message.text
}
