import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ActorPicker } from '../../components/workspace/shared/actor-picker'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('ActorPicker (browser)', () => {
  beforeEach(() => {
    useTeamStore.setState({
      initialized: true,
      actors: [
        { id: 1, teamId: 1, kind: 'human', userId: 'u-1', displayName: '张三', enabled: true },
        { id: 2, teamId: 1, kind: 'human', displayName: '张三', enabled: true },
        { id: 3, teamId: 1, kind: 'bot', displayName: '编码 Bot', botEngine: 'codex', enabled: true },
        { id: 4, teamId: 1, kind: 'bot', displayName: '停用 Bot', botEngine: 'claude', enabled: false },
      ],
    })
  })

  it('handles duplicate display names safely, hides disabled bots, and clears selection', async () => {
    const onChange = vi.fn()
    await render(
      <div className="p-6">
        <ActorPicker value="张三" onChange={onChange} />
      </div>,
    )

    await page.getByRole('button', { name: '负责人：张三' }).click()
    await expect.element(page.getByRole('menuitemradio', { name: /编码 Bot/ })).toBeVisible()
    await expect.element(page.getByRole('menuitemradio', { name: /停用 Bot/ })).not.toBeInTheDocument()

    await page.getByRole('menuitemradio', { name: /编码 Bot/ }).click()
    expect(onChange).toHaveBeenCalledWith('编码 Bot', 3)

    await page.getByRole('button', { name: '负责人：张三' }).click()
    await page.getByRole('menuitemradio', { name: /取消指派/ }).click()
    expect(onChange).toHaveBeenCalledWith('', 0)
  })
})
