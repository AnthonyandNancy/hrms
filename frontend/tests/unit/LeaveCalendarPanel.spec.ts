import { mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LeaveCalendarPanel from '@/modules/time/leave/components/LeaveCalendarPanel.vue'
import type { LeaveRequestItem, LeaveTypeOption } from '@/modules/time/leave/api'

function leaveType(overrides: Partial<LeaveTypeOption> = {}): LeaveTypeOption {
  return {
    id: 11,
    code: 'SYNTHETIC_ANNUAL',
    name: '合成年假',
    unit: 'DAY',
    isStatutory: false,
    isAnnual: true,
    requiresAttachment: false,
    allowNegative: false,
    status: 'ACTIVE',
    policyVersion: 1,
    policyVersionId: 101,
    entitlementMinutes: 4800,
    version: 1,
    ...overrides,
  }
}

function leaveRequest(overrides: Partial<LeaveRequestItem> = {}): LeaveRequestItem {
  return {
    id: 33,
    caseId: 501,
    caseNo: 'SYNTHETIC-CASE-A',
    applicationStatus: 'APPROVED',
    effectStatus: 'APPLIED',
    employmentId: 2,
    employeeNo: 'SYNTHETIC-EMPLOYEE-A',
    departmentName: '合成部门',
    actorUserId: 10,
    orgUnitId: 21,
    leaveTypeId: 11,
    policyVersionId: 101,
    fromDate: '2026-12-10',
    toDate: '2026-12-11',
    minutes: 960,
    state: 'APPROVED',
    ...overrides,
  }
}

function dayCell(wrapper: VueWrapper, day: number) {
  const cell = wrapper.findAll('.leave-calendar__cell').find((candidate) => {
    const label = candidate.find('.leave-calendar__day')
    return label.exists() && label.text() === String(day)
  })
  if (cell === undefined) throw new Error('Calendar day ' + day + ' is missing')
  return cell
}

describe('LeaveCalendarPanel', () => {
  let wrapper: VueWrapper | undefined

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 12))
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.useRealTimers()
  })

  function render(requests: LeaveRequestItem[] = [], types: LeaveTypeOption[] = [leaveType()]) {
    wrapper = mount(LeaveCalendarPanel, {
      props: { requests, types },
      global: { plugins: [ElementPlus] },
    })
    return wrapper
  }

  it('updates day cells, details and pending counts after reload, revoke and employee selection', async () => {
    const calendar = render()
    expect(calendar.findAll('.leave-calendar__tag')).toHaveLength(0)
    expect(calendar.get('.leave-calendar__empty').text()).toContain('当前没有请假记录')
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 0 条')

    const approved = leaveRequest()
    const pending = leaveRequest({
      id: 34,
      caseId: 502,
      caseNo: 'SYNTHETIC-CASE-PENDING',
      applicationStatus: 'SUBMITTED',
      effectStatus: 'PENDING',
      fromDate: '2026-12-12',
      toDate: '2026-12-12',
      minutes: 480,
      state: 'SUBMITTED',
    })
    await calendar.setProps({ requests: [approved, pending] })
    expect(calendar.findAll('.leave-calendar__tag')).toHaveLength(2)
    expect(dayCell(calendar, 10).get('.leave-calendar__tag').text()).toBe('合成年假')
    expect(dayCell(calendar, 11).findAll('.leave-calendar__tag')).toHaveLength(1)
    expect(dayCell(calendar, 12).findAll('.leave-calendar__tag')).toHaveLength(0)
    expect(calendar.get('.leave-calendar__list').findAll('li')).toHaveLength(2)
    expect(calendar.get('.leave-calendar__list').text()).toContain(approved.caseNo)
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 1 条')

    await calendar.setProps({
      requests: [{ ...approved, applicationStatus: 'REVOKED', state: 'REVOKED' }, pending],
    })
    expect(calendar.findAll('.leave-calendar__tag')).toHaveLength(0)
    expect(calendar.get('.leave-calendar__list').text()).toContain('已销假')
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 1 条')

    await calendar.setProps({ requests: [] })
    expect(calendar.find('.leave-calendar__list').exists()).toBe(false)
    expect(calendar.get('.leave-calendar__empty').text()).toContain('当前没有请假记录')
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 0 条')

    const otherEmployee = leaveRequest({
      id: 35,
      caseId: 503,
      caseNo: 'SYNTHETIC-CASE-B',
      employmentId: 3,
      employeeNo: 'SYNTHETIC-EMPLOYEE-B',
      leaveTypeId: 12,
      policyVersionId: 102,
      fromDate: '2026-12-20',
      toDate: '2026-12-20',
      minutes: 480,
    })
    await calendar.setProps({
      requests: [otherEmployee],
      types: [leaveType(), leaveType({ id: 12, code: 'SYNTHETIC_SICK', name: '合成病假', policyVersionId: 102 })],
    })
    expect(calendar.findAll('.leave-calendar__tag')).toHaveLength(1)
    expect(dayCell(calendar, 20).get('.leave-calendar__tag').text()).toBe('合成病假')
    expect(dayCell(calendar, 10).findAll('.leave-calendar__tag')).toHaveLength(0)
    expect(calendar.get('.leave-calendar__list').text()).toContain(otherEmployee.caseNo)
    expect(calendar.get('.leave-calendar__list').text()).not.toContain(approved.caseNo)
    expect(calendar.get('.leave-calendar__list').text()).not.toContain(pending.caseNo)
    expect(calendar.get('.leave-calendar__list').findAll('li')).toHaveLength(1)
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 0 条')
  })

  it('includes both ends of multi-day leave and shows only effective statuses in day cells', () => {
    const calendar = render([
      leaveRequest({ toDate: '2026-12-12', minutes: 1440 }),
      leaveRequest({ id: 34, caseId: 502, applicationStatus: 'SUBMITTED', state: 'SUBMITTED', fromDate: '2026-12-11', toDate: '2026-12-11' }),
      leaveRequest({ id: 35, caseId: 503, applicationStatus: 'CONSUMED', state: 'CONSUMED', fromDate: '2026-12-15', toDate: '2026-12-15' }),
      leaveRequest({ id: 36, caseId: 504, applicationStatus: 'COMPLETED', state: 'COMPLETED', fromDate: '2026-12-16', toDate: '2026-12-16' }),
      leaveRequest({ id: 37, caseId: 505, applicationStatus: 'REJECTED', state: 'REJECTED', fromDate: '2026-12-18', toDate: '2026-12-18' }),
      leaveRequest({ id: 38, caseId: 506, applicationStatus: 'REVOKED', state: 'REVOKED', fromDate: '2026-12-20', toDate: '2026-12-20' }),
    ])

    expect(calendar.findAll('.leave-calendar__tag')).toHaveLength(5)
    for (const day of [10, 11, 12, 15, 16]) {
      expect(dayCell(calendar, day).findAll('.leave-calendar__tag')).toHaveLength(1)
    }
    for (const day of [9, 13, 18, 20]) {
      expect(dayCell(calendar, day).findAll('.leave-calendar__tag')).toHaveLength(0)
    }
    expect(calendar.get('.leave-calendar__list').findAll('li')).toHaveLength(6)
    expect(calendar.get('.leave-calendar__legend').text()).toContain('待审批 1 条')
  })

  it('updates the type name and unit without replacing the request', async () => {
    const calendar = render([leaveRequest()])
    await calendar.setProps({ types: [leaveType({ name: '更新合成假期', unit: 'HOUR' })] })

    expect(dayCell(calendar, 10).get('.leave-calendar__tag').text()).toBe('更新合成假期')
    expect(dayCell(calendar, 10).get('.leave-calendar__tag').attributes('title')).toBe('更新合成假期 2026-12-10 至 2026-12-11')
    expect(calendar.get('.leave-calendar__list').text()).toContain('更新合成假期')
    expect(calendar.get('.leave-calendar__list').text()).toContain('分钟 / 小时')
  })
})
