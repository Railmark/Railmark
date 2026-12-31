import { t } from '@/lib/i18n'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'

interface TextProps {
  name: string
  label: string
  defaultValue?: string
  placeholder?: string
  description?: string
  maxLength?: number
  optional?: boolean
  integer?: boolean
}

export function TextField({ label, name, description, optional, integer, ...rest }: TextProps) {
  const id = 'binding-' + name
  return <Field id={id} label={label} description={description} required={!optional}>
    <Input id={id} name={name} aria-describedby={description ? id + '-description' : undefined}
      type="text" required={!optional} autoComplete="off"
      inputMode={integer ? 'numeric' : undefined} pattern={integer ? '[1-9][0-9]*' : undefined}
      maxLength={128} className="w-full min-w-0" spellCheck={false} {...rest} />
  </Field>
}

function DatabaseFields({ provider }: { provider: string }) {
  return <>
    {provider === 'sqlite'
      ? <TextField name="endpoint" label={t('SQLite 文件绝对路径')} maxLength={2048}
          placeholder="/data/orders.sqlite" description={t('仅选择已授权的业务库，不要选择 Railmark 自身的数据文件。')} />
      : <>
        <TextField name="endpoint" label={t('本机地址和端口')} placeholder={provider === 'mysql' ? 'localhost:3306' : 'localhost:5432'} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField name="database" label={t('数据库名称')} />
          <TextField name="user" label={t('只读账号')} />
        </div>
        <p className="text-xs text-muted">{t('验证目标时需填写连接密码。')}</p>
      </>}
    <TextField name="table" label={t('数据表')} placeholder="orders"
      description={provider === 'postgres' ? t('只支持 public 下的表名。') : t('请填写真实表名和列名，仅使用英文字母、数字及下划线，不能以数字开头。')} />
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <TextField name="keyColumn" label={t('查询条件列')} placeholder="id" />
      <TextField name="valueColumn" label={t('结果列')} placeholder="status" />
      <TextField name="template" label={t('查询标识')} defaultValue="order-status" />
      <TextField name="parameter" label={t('参数名')} defaultValue="orderId" />
    </div>
  </>
}

export function BindingFields({ provider, capability }: { provider: string; capability: string }) {
  if (capability === 'db.read') return <DatabaseFields provider={provider} />
  return <>
    {provider === 'ego' || provider === 'playwright' ? <>
      <TextField name="endpoint" label={t('网页地址')} maxLength={2048}
        placeholder={provider === 'ego' ? 'https://example.test/orders/{orderId}' : 'http://127.0.0.1:3419/orders/{orderId}'}
        description={provider === 'ego'
          ? t('Ego 仅读取指定 HTTPS 静态页面，不带登录状态。交互仅作用于隔离预览。路径可含 {orderId}，请勿填写参数或凭据。')
          : t('Playwright 仅访问本机测试页面，地址以 http://127.0.0.1 和端口开头。')} />
      <TextField name="view" label={t('视图标识')} defaultValue="order-status" />
      <TextField name="selector" label={t('目标控件选择器')} placeholder="#order-status"
        description={t('指定页面上的唯一控件，例如 #status 或 [data-testid="status"]。')} />
    </> : <>
      <TextField name="endpoint" label={t('应用标识')} placeholder="com.example.OrderTest" maxLength={2048}
        description={t('macOS 使用应用包标识，Windows 使用程序的绝对路径。请先打开目标窗口。')} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField name="pid" integer label={t('进程 ID')} />
        <TextField name="windowId" integer label={t('窗口 ID')} />
        <TextField name="region" label={t('区域标识')} placeholder="status-cell" />
        <TextField name="control" label={t('控件完整标签')} placeholder={t('订单状态')} />
      </div>
    </>}
    {capability.endsWith('.interact') && <TextField name="draft" label={t('预设测试值（可选）')} optional
      description={t('仅允许引用 draft 填写此值。留空则不提供填写内容，请勿填写敏感数据。')} />}
  </>
}

export function bindingData(form: FormData, provider: string) {
  const read = (name: string) => String(form.get(name) ?? '').trim()
  const draft = read('draft')
  const values = draft ? { draft } : undefined
  const endpoint = read('endpoint')
  if (provider === 'ego' || provider === 'playwright') {
    return { endpoint, config: JSON.stringify({ view: read('view'), selector: read('selector'), values }) }
  }
  if (provider === 'cua-driver') {
    return { endpoint, config: JSON.stringify({
      pid: Number(read('pid')), windowId: Number(read('windowId')), region: read('region'), label: read('control'), values,
    }) }
  }
  const account = provider === 'sqlite' ? {} : { database: read('database'), user: read('user') }
  const config = JSON.stringify({
    ...account, template: read('template'), parameter: read('parameter'),
    table: read('table'), keyColumn: read('keyColumn'), valueColumn: read('valueColumn'),
  })
  return { endpoint, config }
}
