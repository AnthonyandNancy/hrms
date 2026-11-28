import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(resolve(__dirname, '../../src/views/WorkspaceView.vue'), 'utf8')

describe('M01 workspace copy', () => {
  it('describes a management workbench, not an employee self-service portal', () => {
    expect(source).toContain('管理工作台')
    expect(source).toContain('不展示员工个人数据')
    expect(source).toContain('管理入口')
    expect(source).not.toContain('我的工作台')
    expect(source).not.toContain('我的申请')
    expect(source).not.toContain('我的待办')
  })

  it('explains the account/employee boundary without requiring an employment link', () => {
    expect(source).toContain('未关联员工业务档案')
    expect(source).toContain('不影响管理工作台')
  })

  it('never exposes API paths or raw enum tokens in the workspace template', () => {
    expect(source).not.toMatch(/GET \/v1|POST \/v1|PATCH \/v1|DELETE \/v1/)
    expect(source).not.toMatch(/\b(FULL_TIME|PART_TIME|ACTIVE|INACTIVE|PROBATION)\b/)
  })
})
