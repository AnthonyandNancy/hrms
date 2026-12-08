import { describe, expect, it } from 'vitest'
import { formatBusinessDate } from '@/utils/format'
import { localDateTimeToUtc, utcInstantToLocalTime } from '@/utils/timezone'

describe('company timezone instant conversion', () => {
  it.each([
    ['2026-12-10', '09:00', 'Asia/Shanghai', '2026-12-10T01:00:00.000Z', '+08:00'],
    ['2026-12-10', '00:30', 'Asia/Shanghai', '2026-12-09T16:30:00.000Z', '+08:00'],
    ['2026-12-10', '09:00', 'UTC', '2026-12-10T09:00:00.000Z', '+00:00'],
    ['2026-12-10', '09:00', 'America/New_York', '2026-12-10T14:00:00.000Z', '-05:00'],
  ])('round trips %s %s in %s without changing a business DATE', (date, time, zone, expected, offset) => {
    const instant = localDateTimeToUtc(date, time, zone)
    expect(instant).toBe(expected)
    expect(utcInstantToLocalTime(instant, zone)).toEqual({ date, time, offset })
    expect(formatBusinessDate(date)).toBe('2026年12月10日')
  })

  it('rejects a nonexistent spring-forward wall clock time', () => {
    expect(() => localDateTimeToUtc('2026-03-08', '02:30', 'America/New_York')).toThrow()
    expect(() => localDateTimeToUtc('2026-03-08', '02:30', 'America/New_York', '-05:00')).toThrow()
  })

  it('requires a matching explicit offset during fall-back and preserves each edit instant', () => {
    expect(() => localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York')).toThrow()
    for (const [instant, offset] of [
      ['2026-11-01T05:30:00.000Z', '-04:00'],
      ['2026-11-01T06:30:00.000Z', '-05:00'],
    ]) {
      const local = utcInstantToLocalTime(instant!, 'America/New_York')
      expect(local).toEqual({ date: '2026-11-01', time: '01:30', offset })
      expect(localDateTimeToUtc(local.date, local.time, 'America/New_York', local.offset)).toBe(instant)
    }
    expect(() => localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York', '-06:00')).toThrow()
  })

  it('rejects invalid calendar fields, IANA zones and mismatched offsets', () => {
    expect(() => localDateTimeToUtc('2026-02-30', '09:00', 'Asia/Shanghai')).toThrow()
    expect(() => localDateTimeToUtc('2026-12-10', '24:00', 'Asia/Shanghai')).toThrow()
    expect(() => localDateTimeToUtc('2026-12-10', '09:00', 'Mars/Olympus')).toThrow()
    expect(() => localDateTimeToUtc('2026-12-10', '09:00', 'Asia/Shanghai', '+09:00')).toThrow()
  })

  it('requires an explicit offset or Z on incoming instants and validates the display zone', () => {
    expect(() => utcInstantToLocalTime('2026-12-10T09:00:00', 'Asia/Shanghai')).toThrow()
    expect(() => utcInstantToLocalTime('2026-02-30T01:00:00Z', 'Asia/Shanghai')).toThrow()
    expect(() => utcInstantToLocalTime('2026-12-10T01:00:00Z', 'Mars/Olympus')).toThrow()
    expect(utcInstantToLocalTime('2026-12-10T09:00:00+08:00', 'Asia/Shanghai')).toEqual({
      date: '2026-12-10', time: '09:00', offset: '+08:00',
    })
  })
})
