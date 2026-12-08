import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'

dayjs.extend(customParseFormat)
dayjs.extend(utc)
dayjs.extend(timezone)

const WALL_DATE_FORMAT = 'YYYY-MM-DD'
const WALL_TIME_FORMAT = 'HH:mm:ss'
const OFFSET_PATTERN = /^[+-](?:0\d|1[0-4]):[0-5]\d$/
const INSTANT_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/

type LocalParts = { date: string; time: string; offset: string }

/** Return whether the value is a timezone recognized by the IANA database. */
export function isValidIanaTimezone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0)
    return true
  } catch {
    return false
  }
}

function requireTimezone(zone: string): void {
  if (!isValidIanaTimezone(zone)) throw new TypeError('A valid IANA timezone is required')
}

function strictWallTime(date: string, time: string): { wall: string; epoch: number } {
  const normalizedTime = time.length === 5 ? `${time}:00` : time
  const parsedDate = dayjs(date, WALL_DATE_FORMAT, true)
  const parsedWall = dayjs(`${date} ${normalizedTime}`, `${WALL_DATE_FORMAT} ${WALL_TIME_FORMAT}`, true)

  if (!parsedDate.isValid() || !parsedWall.isValid()) {
    throw new TypeError('A real YYYY-MM-DD date and HH:mm[:ss] local time are required')
  }

  return {
    wall: `${date} ${normalizedTime}`,
    epoch: dayjs.utc(`${date}T${normalizedTime}Z`).valueOf(),
  }
}

function offsetMinutes(offset: string): number {
  if (offset === 'Z' || offset === '+00:00') return 0
  if (!OFFSET_PATTERN.test(offset)) throw new TypeError('A valid explicit UTC offset is required')

  const sign = offset[0] === '-' ? -1 : 1
  const hours = Number(offset.slice(1, 3))
  const minutes = Number(offset.slice(4, 6))
  if ((hours === 14 && minutes !== 0) || hours > 14) throw new TypeError('The UTC offset is out of range')
  return sign * (hours * 60 + minutes)
}

function localCandidates(wall: string, naiveEpoch: number, zone: string): Array<{ epoch: number; offset: string }> {
  const offsets = new Set<string>()

  // Collect the offsets surrounding the wall time. The wide window also
  // covers date-line changes; sampling every three hours observes both sides
  // of ordinary DST transitions without relying on the host timezone.
  for (let hours = -36; hours <= 36; hours += 3) {
    offsets.add(dayjs.utc(naiveEpoch + hours * 60 * 60 * 1000).tz(zone).format('Z'))
  }

  const candidates: Array<{ epoch: number; offset: string }> = []
  for (const offset of offsets) {
    const epoch = naiveEpoch - offsetMinutes(offset) * 60 * 1000
    const local = dayjs.utc(epoch).tz(zone)
    if (local.format(`${WALL_DATE_FORMAT} ${WALL_TIME_FORMAT}`) === wall && local.format('Z') === offset) {
      candidates.push({ epoch, offset })
    }
  }

  return candidates.sort((left, right) => left.epoch - right.epoch)
}

/** Convert a company-local wall time to a UTC instant without DST guessing. */
export function localDateTimeToUtc(
  date: string,
  time: string,
  ianaZone: string,
  explicitOffset?: string,
): string {
  requireTimezone(ianaZone)
  const wall = strictWallTime(date, time)
  const candidates = localCandidates(wall.wall, wall.epoch, ianaZone)

  if (candidates.length === 0) throw new TypeError('This local time does not exist in the company timezone')

  if (explicitOffset !== undefined) {
    const selected = candidates.find((candidate) => candidate.offset === explicitOffset)
    if (selected === undefined) throw new TypeError('The UTC offset does not match this local time and timezone')
    return new Date(selected.epoch).toISOString()
  }

  if (candidates.length > 1) throw new TypeError('This local time is ambiguous; an explicit UTC offset is required')
  return new Date(candidates[0]!.epoch).toISOString()
}

/** Convert an offset-qualified instant to company-local date, time and offset. */
export function utcInstantToLocalTime(iso: string, ianaZone: string): LocalParts {
  requireTimezone(ianaZone)
  const match = INSTANT_PATTERN.exec(iso)
  if (match === null) throw new TypeError('An ISO instant with an explicit UTC offset or Z is required')

  const [, date, hour, minute, seconds = '00', fraction = '', suppliedOffset] = match
  if (suppliedOffset === undefined) throw new TypeError('An ISO instant with an explicit UTC offset or Z is required')
  const parsedDate = dayjs(date, WALL_DATE_FORMAT, true)
  const parsedTime = dayjs(`${date} ${hour}:${minute}:${seconds}`, `${WALL_DATE_FORMAT} ${WALL_TIME_FORMAT}`, true)
  if (!parsedDate.isValid() || !parsedTime.isValid()) throw new TypeError('The ISO instant contains invalid calendar fields')

  const millis = Number(fraction.slice(0, 3).padEnd(3, '0'))
  const epoch = dayjs.utc(`${date}T${hour}:${minute}:${seconds}Z`).valueOf() + millis - offsetMinutes(suppliedOffset) * 60 * 1000
  if (!Number.isFinite(epoch)) throw new TypeError('The ISO instant is invalid')

  const local = dayjs.utc(epoch).tz(ianaZone)
  return {
    date: local.format(WALL_DATE_FORMAT),
    time: local.format('HH:mm'),
    offset: local.format('Z'),
  }
}
