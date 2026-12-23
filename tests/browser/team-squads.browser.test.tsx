import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamSquadsPage } from '@/components/workspace/team/team-squads-panel'
import { useTeamStore } from '@/lib/cloud/team-store'

describe('TeamSquadsPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    window.localStorage.removeItem('railmark.teams.v1')
    window.localStorage.removeItem('railmark.list-pane.v1.squads')
    window.localStorage.removeItem('railmark.squad-layout.v1')
    useTeamStore.setState({ initialized: false, user: null })
    await useTeamStore.getState().bootstrap()
  })

  it('releases the directory width and keeps the local toggle focused', async () => {
    await render(<TeamSquadsPage onOpenWorkflow={vi.fn()} />)

    const collapse = page.getByRole('button', { name: '收起左侧列表' })
    const list = page.getByRole('navigation', { name: '小团队目录' })
    const detail = page.getByRole('article', { name: /核心交付小队/ })
    await expect.element(collapse).toBeVisible()
    const width = detail.element().getBoundingClientRect().width

    const trigger = collapse.element() as HTMLButtonElement
    trigger.focus()
    await userEvent.keyboard(' ')
    const expand = page.getByRole('button', { name: '展开左侧列表' })
    await expect.element(expand).toHaveFocus()
    await expect.element(list).not.toBeInTheDocument()
    await expect.poll(() => detail.element().getBoundingClientRect().width).toBeGreaterThan(width + 100)

    await userEvent.keyboard('{Enter}')
    await expect.element(collapse).toHaveFocus()
    await expect.element(list).toBeVisible()
  })

  it('creates an atomic squad with separated human and bot fields and adjusts via popover tabs', async () => {
    const onOpenWorkflow = vi.fn()
    await render(
      <div className="p-6">
        <TeamSquadsPage onOpenWorkflow={onOpenWorkflow} />
      </div>,
    )

    await expect.element(page.getByRole('navigation', { name: '小团队目录' }).getByText('核心交付小队')).toBeVisible()
    await expect.element(page.getByText('1 个小团队 · 1 位成员 · 3 个 Bot')).toBeVisible()

    await page.getByRole('button', { name: '新建小团队' }).click()
    const dialog = page.getByRole('dialog', { name: '新建小团队' })
    await dialog.getByLabelText(/小团队名称/).fill('支付前端小队')
    await dialog.getByLabelText('编号前缀').fill('PAY')

    await dialog.getByText('选择或搜索成员…').click()
    const humanList = page.getByRole('listbox')
    await humanList.getByText('我（本地管理员）').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(humanList).not.toBeInTheDocument()
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: '移除 我（本地管理员）' })).toBeVisible()

    await dialog.getByText('选择或搜索 Bot 机器…').click()
    const botList = page.getByRole('listbox')
    await expect.element(botList.getByText('编码 Bot')).toBeVisible()
    await botList.getByText('编码 Bot').click()

    await page.getByRole('searchbox', { name: '搜索可编入的 Bot 机器' }).fill('Claude')
    await expect.element(botList.getByText('测试验收 Bot')).toBeVisible()
    await expect.element(botList.getByText('需求分析 Bot')).not.toBeInTheDocument()
    await botList.getByText('测试验收 Bot').click()

    await page.getByRole('searchbox', { name: '搜索可编入的 Bot 机器' }).fill('')
    await userEvent.keyboard('{Escape}')
    await expect.element(botList).not.toBeInTheDocument()
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: '移除 我（本地管理员）' })).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: '移除 编码 Bot' })).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: '移除 测试验收 Bot' })).toBeVisible()

    await dialog.getByRole('button', { name: '移除 测试验收 Bot' }).click()
    await expect.element(dialog.getByText('已选 1 位成员 · 1 个 Bot')).toBeVisible()
    await dialog.getByRole('button', { name: '创建小团队' }).click()

    await expect.element(page.getByRole('heading', { name: /支付前端小队/ })).toBeVisible()
    await expect.element(page.getByText('2 个小团队 · 1 位成员 · 3 个 Bot')).toBeVisible()

    await page.getByRole('button', { name: '编入人 / Bot' }).click()
    await expect.element(page.getByText('编入 · 支付前端小队')).toBeVisible()
    await page.getByRole('tab', { name: /Bot 机器/ }).click()
    await page.getByRole('listbox', { name: '搜索可编入 支付前端小队 的 Bot 机器' }).getByText('测试验收 Bot').click()
    await userEvent.keyboard('{Escape}')

    await page.getByRole('button', { name: '删除 支付前端小队' }).click()
    const removeDialog = page.getByRole('alertdialog')
    await expect.element(removeDialog).toBeVisible()
    await expect.element(removeDialog.getByText('移除小团队「支付前端小队」？')).toBeVisible()
    await removeDialog.getByRole('button', { name: '确认移除' }).click()
    await expect.element(page.getByText('支付前端小队')).not.toBeInTheDocument()

    const createButton = page.getByRole('button', { name: '新建小团队' })
    await createButton.click()
    await expect.element(page.getByRole('dialog', { name: '新建小团队' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(createButton).toHaveFocus()
  })

  it('shows only joined squads without management actions for member role', async () => {
    const state = useTeamStore.getState()
    const activeTeam = state.teams.find(t => t.id === state.activeTeamId)!
    const memberActorId = 901
    useTeamStore.setState({
      user: { id: 'member-u1', email: 'lin@railmark.test', name: '林小满' },
      teams: [{ ...activeTeam, role: 'member' }],
      actors: [
        ...state.actors,
        { id: memberActorId, teamId: activeTeam.id, kind: 'human', userId: 'member-u1', displayName: '林小满', role: 'member', enabled: true },
      ],
      squads: [
        ...state.squads,
        { id: 902, teamId: activeTeam.id, name: '移动体验小队', issuePrefix: 'MOB', description: '仅林小满参与', defaultWorkflowId: state.workflows[0]?.id, actorIds: [memberActorId] },
      ],
    })

    await render(
      <div className="p-6">
        <TeamSquadsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await expect.element(page.getByText('已加入 1 个小团队')).toBeVisible()
    await expect.element(page.getByRole('heading', { name: /移动体验小队/ })).toBeVisible()
    await expect.element(page.getByText('核心交付小队')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '新建小团队' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '编入人 / Bot' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /编辑 / })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /删除 / })).not.toBeInTheDocument()
  })

  it('shows member empty state when member belongs to zero squads', async () => {
    const state = useTeamStore.getState()
    const activeTeam = state.teams.find(t => t.id === state.activeTeamId)!
    useTeamStore.setState({
      user: { id: 'member-u2', email: 'chen@railmark.test', name: '陈默' },
      teams: [{ ...activeTeam, role: 'member' }],
      actors: [
        ...state.actors,
        { id: 903, teamId: activeTeam.id, kind: 'human', userId: 'member-u2', displayName: '陈默', role: 'member', enabled: true },
      ],
    })

    await render(
      <div className="p-6">
        <TeamSquadsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await expect.element(page.getByText('暂未加入任何小团队')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '新建第一个小团队' })).not.toBeInTheDocument()
  })

  it('keeps the search and selected squad when switching layouts', async () => {
    const state = useTeamStore.getState()
    const current = state.squads[0]
    useTeamStore.setState({ squads: [...state.squads, {
      ...current, id: 499, name: '支付小队', issuePrefix: 'PAY', actorIds: [], defaultWorkflowId: undefined,
    }] })
    await render(<TeamSquadsPage onOpenWorkflow={vi.fn()} />)

    const search = page.getByRole('searchbox', { name: '搜索小团队' })
    await search.fill('PAY')
    await expect.element(page.getByRole('heading', { name: /支付小队/ })).toBeVisible()
    const layout = page.getByRole('button', { name: /小团队布局/ })
    await layout.click()
    await page.getByRole('option', { name: '分组折叠' }).click()
    await expect.element(search).toHaveValue('PAY')
    const group = page.getByRole('button', { name: /支付小队 PAY/ })
    await expect.element(group).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByText('暂未编入 Bot')).toBeVisible()
    await group.click()
    await expect.element(group).toHaveAttribute('aria-expanded', 'false')
    await expect.element(page.getByText('暂未编入 Bot')).not.toBeInTheDocument()
    await layout.click()
    await page.getByRole('option', { name: '团队目录' }).click()
    await page.getByRole('navigation', { name: '小团队目录' }).getByRole('button', { name: /支付小队 PAY/ }).click()
    await layout.click()
    await page.getByRole('option', { name: '分组折叠' }).click()
    await expect.element(group).toHaveAttribute('aria-expanded', 'true')
    await search.fill('no such squad')
    await expect.element(page.getByText('没有匹配的小团队')).toBeVisible()
    await page.getByRole('button', { name: '清空搜索', exact: true }).click()
    await expect.element(search).toHaveFocus()
    expect(localStorage.getItem('railmark.squad-layout.v1')).toBe('groups')
  })

  it('renders dual-mode workflow stage & side spine with 48px Bot cards and bidirectional highlight', async () => {
    window.localStorage.removeItem('railmark.squad-stage-mode.v1')
    await render(<TeamSquadsPage onOpenWorkflow={vi.fn()} />)

    const stage = page.getByRole('complementary')
    await expect.element(stage).toBeVisible()
    await expect.element(stage.getByText('编排画布')).toBeVisible()
    await expect.element(page.getByText(/节点 Bot 已就绪|缺 \d+ 台节点 Bot/)).toBeVisible()

    // Exact 48px Bot card height ruler
    const botBtn = page.getByRole('region', { name: 'Bot 机器' }).getByRole('button', { name: /需求分析 Bot/ })
    await expect.element(botBtn).toBeVisible()
    expect(Math.round(botBtn.element().getBoundingClientRect().height)).toBe(48)

    // Bidirectional highlight: clicking Bot card highlights bound workflow node(s)
    await botBtn.click()
    await expect.element(botBtn).toHaveAttribute('data-highlighted', 'true')

    // Switch between 顶置舞台 and 侧边联动
    const modeGroup = page.getByRole('group', { name: '切换编排视图' })
    const sideBtn = modeGroup.getByRole('button', { name: '侧边联动' })
    const topBtn = modeGroup.getByRole('button', { name: '顶置舞台' })
    await expect.element(topBtn).toHaveAttribute('aria-pressed', 'true')
    await sideBtn.click()
    await expect.element(sideBtn).toHaveAttribute('aria-pressed', 'true')
    await expect.element(page.getByRole('complementary').getByText('编排画布')).toBeVisible()
    expect(Math.round(botBtn.element().getBoundingClientRect().height)).toBe(48)

    const layoutBtn = page.getByRole('button', { name: /小团队布局/ }).element()
    const val = layoutBtn.querySelector('.select__value')?.getBoundingClientRect()
    const ind = layoutBtn.querySelector('.select__indicator')?.getBoundingClientRect()
    expect(val && ind).toBeTruthy()
    expect(val!.right).toBeLessThanOrEqual(ind!.left + 1)
  })
})
