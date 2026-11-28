import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8')

describe('V2.5 design tokens', () => {
  const tokens = read('src/shared/theme/tokens.css')
  const elementTheme = read('src/shared/theme/element-theme.css')
  const motion = read('src/shared/theme/motion.css')
  const main = read('src/styles/main.css')
  const bootstrap = read('src/main.ts')

  it('declares the approved primary, surface and spacing values exactly once', () => {
    expect(tokens).toContain('--v25-primary: #646cff')
    expect(tokens).toContain('--v25-primary-hover: #535bf2')
    expect(tokens).toContain('--v25-primary-soft: #eef0ff')
    expect(tokens).toContain('--v25-layout: #f6f7fb')
    expect(tokens).toContain('--v25-text: #202534')
    expect(tokens).toContain('--v25-border: #e5e7ef')
    expect(tokens).toContain('--v25-sidebar-width: 224px')
    expect(tokens).toContain('--v25-topbar-height: 56px')
    expect(tokens).toContain('--v25-content-padding: 24px')
    expect(tokens.split('--v25-primary: #646cff').length - 1).toBe(1)
  })

  it('maps Element Plus and motion to the token layer', () => {
    expect(elementTheme).toContain('--el-color-primary: var(--v25-primary)')
    expect(elementTheme).toContain('--el-border-radius-base: var(--v25-radius-control)')
    expect(elementTheme).toContain('--el-font-size-base: var(--v25-font-size-base)')
    expect(elementTheme.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/!important/)
    expect(motion.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/transition\s*:\s*all/i)
    expect(motion).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('loads the token and theme layers after Element Plus base CSS', () => {
    const elementCss = bootstrap.indexOf("element-plus/dist/index.css")
    const tokenCss = bootstrap.indexOf("shared/theme/tokens.css")
    const themeCss = bootstrap.indexOf("shared/theme/element-theme.css")
    const motionCss = bootstrap.indexOf("shared/theme/motion.css")
    const mainCss = bootstrap.indexOf("styles/main.css")

    expect(elementCss).toBeGreaterThanOrEqual(0)
    expect(tokenCss).toBeGreaterThan(elementCss)
    expect(themeCss).toBeGreaterThan(tokenCss)
    expect(motionCss).toBeGreaterThan(themeCss)
    expect(mainCss).toBeGreaterThan(motionCss)
  })

  it('removes the global drawer padding reset and old teal root tokens', () => {
    expect(main).not.toContain('--el-drawer-padding-primary: 0')
    expect(main).not.toMatch(/:root\s*\{[^}]*--color-brand:\s*#0f4c5c/)
    expect(main).not.toMatch(/#0f4c5c|#123f4a|#d4a445/i)
  })
})
