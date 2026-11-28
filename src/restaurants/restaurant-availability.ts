export interface RestaurantSchedule {
  isActive?: boolean;
  workingDays?: string[];
  openHours?: string;
  closeHours?: string;
}

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

function parseMinutes(value?: string): number | undefined {
  const match = value?.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return undefined;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();

  if (minute > 59) return undefined;
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (meridiem === 'PM' ? 12 : 0);
  } else if (hour > 23) {
    return undefined;
  }

  return hour * 60 + minute;
}

function getLocalDayAndMinute(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const day = WEEKDAYS.indexOf(values.weekday.toLowerCase());

  return {
    day,
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

export function isRestaurantCurrentlyOpen(
  restaurant: RestaurantSchedule,
  now: Date,
  timeZone: string,
): boolean {
  if (restaurant.isActive !== true) return false;

  const open = parseMinutes(restaurant.openHours);
  const close = parseMinutes(restaurant.closeHours);
  const workingDays = new Set(
    (restaurant.workingDays || []).map((day) => day.trim().toLowerCase()),
  );
  if (open === undefined || close === undefined || workingDays.size === 0) {
    return false;
  }

  const { day, minute } = getLocalDayAndMinute(now, timeZone);
  if (day < 0) return false;

  const today = WEEKDAYS[day];
  if (open < close) {
    return workingDays.has(today) && minute >= open && minute < close;
  }

  if (open === close) return false;

  const previousDay = WEEKDAYS[(day + WEEKDAYS.length - 1) % WEEKDAYS.length];
  return (
    (workingDays.has(today) && minute >= open) ||
    (workingDays.has(previousDay) && minute < close)
  );
}
