import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CloudLocalBindCard } from '../../components/workspace/project/cloud-local-bind-card'
import { beginBindingReview, changeBinding, readChoice, resolveCloudLocalBindings } from '../../lib/cloud/local-git-bridge'
import { startProfile } from '../../lib/cloud/desktop-profile'
import { useTeamStore } from '../../lib/cloud/team-store'
import { mapCloudProject } from '../../lib/cloud/workspace-mapper'
import { useWorkspace } from '../../lib/workspace-store'
import { Desk } from '../../lib/mygo'
import { GitOps } from '../../lib/mygo-git'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

const bind = (id: number) => page.getByRole('button', { name: '绑定 /work/copy' + id, exact: true })
const confirm = page.getByRole('button', { name: '确认使用此目录', exact: true })
const cancel = page.getByRole('button', { name: '取消', exact: true })

async function setup(id: number, canonicalRemote = 'git@gitlab.example:team/%E9%A1%B9%E7%9B%AE.git') {
  const rows = [1, 2, 3].map(directoryId => ({
    directory: { id: directoryId, projectId: 1, path: '/work/copy' + directoryId, remote: canonicalRemote },
    projectName: '工程', branch: 'main', identity: 'copy' + directoryId, issue: '',
  }))
  const user = { id: 'qa', name: 'QA', email: '' }
  useTeamStore.setState({
    activeTeamId: 2, user,
    teams: [2, 3].map(team => ({ id: team, name: '团队', role: 'owner', source: 'cloud', issuePrefix: 'T' })),
  })
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  vi.spyOn(Desk, 'startProfile').mockImplementation(async (_, profile) =>
    JSON.stringify({ profile, teams: [{ id: 1, spaceKey: 'personal-' + profile }] }),
  )
  await startProfile('open', 'qa')
  const list = vi.spyOn(GitOps, 'localRepositories').mockResolvedValue(rows)
  const configure = vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
  const load = async () => {
    const result = (await resolveCloudLocalBindings(2, [{ id, canonicalRemote }], true)).get(id)
    return mapCloudProject({ id, canonical_remote: canonicalRemote }, result?.match, result)
  }
  const register = (directoryId: number) =>
    expect(configure.mock.calls.at(-1)?.[3]).toEqual([
      { projectId: id, directoryId, identity: 'copy' + directoryId },
    ])
  const initial = await load()
  const first = beginBindingReview(initial, rows[0])
  await changeBinding(initial, rows[0], first)
  const project = await load()
  const reload = async () => { await load() }
  useWorkspace.setState({ reload })
  return { rows, user, list, project, load, register, first, reload }
}

it('G7 keeps the active copy until a newly selected copy is confirmed', async () => {
  const { project, register, rows, first, load } = await setup(71)
  await page.viewport(414, 896)
  const screen = await render(<CloudLocalBindCard project={project} />)
  await bind(2).click()
  await expect.element(confirm).toBeVisible()
  register(1)
  await page.screenshot({ path: '../../.vitest/foundation/switch-checkout.png' })
  await cancel.click()
  await expect.element(confirm).not.toBeInTheDocument()
  register(1)
  await bind(2).click()
  await bind(3).click()
  await expect.element(confirm).toBeVisible()
  expect(await confirm.all()).toHaveLength(1)
  register(1)
  await confirm.click()
  await expect.poll(() => readChoice(2, 71)).toMatchObject({ id: 3, identity: 'copy3' })
  const current = await load()
  await screen.rerender(<CloudLocalBindCard project={current} />)
  await expect.element(confirm).not.toBeInTheDocument()
  register(3)
  await expect(changeBinding(current, rows[1], first)).rejects.toThrow(/重新核对/)
  await bind(2).click()
  await confirm.click()
  await expect.poll(() => readChoice(2, 71)).toMatchObject({ id: 2, identity: 'copy2' })
  expect((await load()).gitBinding?.match?.directory.id).toBe(2)
  register(2)
})

it('G7 invalidates confirmations across refresh, unmount and checkout changes', async () => {
  const { project, register, rows, list } = await setup(72)
  const screen = await render(<CloudLocalBindCard project={project} />)
  await bind(2).click()
  await page.getByRole('button', { name: '重新检查' }).click()
  await expect.element(confirm).not.toBeInTheDocument()
  register(1)
  await bind(2).click()
  await screen.unmount()
  await render(<CloudLocalBindCard project={project} />)
  await expect.element(confirm).not.toBeInTheDocument()
  for (const copy of [
    { ...rows[1], identity: 'new-copy' },
    { ...rows[1], directory: { ...rows[1].directory, path: '/work/moved' } },
    { ...rows[1], directory: { ...rows[1].directory, remote: 'https://gitlab.example/team/new' } },
  ]) {
    await bind(2).click()
    list.mockResolvedValue([rows[0], copy, rows[2]])
    await confirm.click()
    await expect.element(page.getByText(/目录已发生变化/)).toBeVisible()
    register(1)
    list.mockResolvedValue(rows)
  }
})

it('G7 rejects a prior copy confirmation after changing team, account or profile', async () => {
  const { project, user, reload, load, register, rows } = await setup(73)
  await render(<CloudLocalBindCard project={project} />)
  const switches = [
    async () => {
      useTeamStore.setState({ activeTeamId: 3 })
      useTeamStore.setState({ activeTeamId: 2 })
    },
    async () => {
      useTeamStore.setState({ user: { ...user, id: 'other' } })
      useTeamStore.setState({ user })
    },
    async () => {
      await startProfile('open', 'other')
      await startProfile('open', 'qa')
    },
  ]
  for (const switchScope of switches) {
    await bind(2).click()
    await expect.element(confirm).toBeVisible()
    const prior = beginBindingReview(project, rows[1])
    await switchScope()
    useWorkspace.setState({ reload })
    await expect.element(confirm).not.toBeInTheDocument()
    await expect(changeBinding(project, rows[1], prior)).rejects.toThrow(/重新核对/)
    expect(readChoice(2, 73)).toMatchObject({ id: 1, identity: 'copy1' })
    await load()
    register(1)
  }
})

it('G7 ordinary matching copies still bind on the first click', async () => {
  const { project, load, register } = await setup(74, 'https://gitlab.example/team/plain')
  await render(<CloudLocalBindCard project={project} />)
  await bind(2).click()
  await expect.poll(() => readChoice(2, 74)).toMatchObject({ id: 2, identity: 'copy2' })
  await expect.element(confirm).not.toBeInTheDocument()
  await load()
  register(2)
})
