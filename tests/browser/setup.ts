import { beforeEach } from 'vitest'
import '../../app/globals.css'
import '../../styles/workspace.scss'

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.style.overflow = 'auto'
  document.body.style.overflow = 'auto'
})
