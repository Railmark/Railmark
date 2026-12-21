import { appLocale } from '.'

export function localizedDateFormat(options: Intl.DateTimeFormatOptions) {
  const formats = {
    'en-US': new Intl.DateTimeFormat('en-US', options),
    'zh-CN': new Intl.DateTimeFormat('zh-CN', options),
  }
  return (date: Date) => formats[appLocale].format(date)
}

export function joinLabels(labels: string[]) {
  return labels.join(appLocale === 'zh-CN' ? '、' : ', ')
}
