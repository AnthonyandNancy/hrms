import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) return vueFiles(path)
    return entry.isFile() && entry.name.endsWith('.vue') ? [path] : []
  })
}

describe('FormDialog form actions', () => {
  it('keeps a single footer when a dialog contains a BusinessForm', () => {
    const sourceRoot = resolve(process.cwd(), 'src')
    const duplicateActionDialogs = vueFiles(sourceRoot).flatMap((path) => {
      const source = readFileSync(path, 'utf8')
      const blocks = source.matchAll(/<FormDialog\b[\s\S]*?<\/FormDialog>/g)
      return [...blocks]
        .filter(([block]) => block.includes('<BusinessForm') && block.includes('<template #actions>'))
        .map(() => path.slice(sourceRoot.length + 1))
    })

    expect(duplicateActionDialogs).toEqual([])
  })
})
