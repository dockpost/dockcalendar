import type { Address, CalendarEvent, EventDetails, Recurrence } from "@dockpost/sdk";

/** Midnight, local time, on the day of `date`. */
export function startOfDay(date: Date): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Calendar days, so a day across a daylight-saving change still starts at midnight. */
export function addDays(date: Date, days: number): Date {
  const moved = new Date(date);
  moved.setDate(moved.getDate() + days);
  return moved;
}

/** The Monday the week of `date` starts on. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** The first day of the month `months` after that of `date`. */
export const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, 1);

/** The six weeks a month is drawn in, however many days it has. */
export function monthDays(date: Date): Date[] {
  const first = startOfWeek(addMonths(date, 0));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A local date as `2026-12-24`. */
export function isoDate(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A local time of day as `09:30`. */
export function isoTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local midnight on a date such as `2026-12-24`. */
export function parseDate(text: string): Date {
  const [year = 0, month = 1, day = 1] = text.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Where an event starts and ends in local time; all-day events at local midnight. */
export function bounds(event: CalendarEvent): { start: Date; end: Date } {
  if (event.allDay) return { start: parseDate(event.start), end: parseDate(event.end) };
  return { start: new Date(event.start), end: new Date(event.end) };
}

/** `event` some days and minutes later, just as long; an all-day one moves by days only. */
export function shifted(event: CalendarEvent, days: number, minutes: number): CalendarEvent {
  const { start, end } = bounds(event);
  if (event.allDay) return { ...event, start: isoDate(addDays(start, days)), end: isoDate(addDays(end, days)) };
  const moved = addDays(start, days);
  moved.setMinutes(moved.getMinutes() + minutes);
  return { ...event, start: moved.toISOString(), end: new Date(moved.getTime() + end.getTime() - start.getTime()).toISOString() };
}

/** The all-day events that cover `day`. */
export function allDayOn(events: CalendarEvent[], day: Date): CalendarEvent[] {
  return events.filter((event) => {
    if (!event.allDay) return false;
    const { start, end } = bounds(event);
    return start <= day && end > day;
  });
}

/** Everything on `day`: what lasts all day first, then by start. */
export function eventsOn(events: CalendarEvent[], day: Date): CalendarEvent[] {
  const end = addDays(day, 1);
  const timed = events
    .filter((event) => !event.allDay)
    .map((event) => ({ event, ...bounds(event) }))
    .filter((e) => e.start < end && (e.end > day || (e.end.getTime() === e.start.getTime() && e.start >= day)))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  return [...allDayOn(events, day), ...timed.map((e) => e.event)];
}

/** A timed event's part on one day: minutes from midnight, and its column among overlaps. */
export interface Placed {
  event: CalendarEvent;
  top: number;
  height: number;
  column: number;
  columns: number;
}

/** The shortest an event is drawn, so a zero-length one can still be clicked. */
const MIN_MINUTES = 20;

/** Lays out the timed events on `day`: overlapping ones side by side, each group as wide as the day. */
export function layoutDay(events: CalendarEvent[], day: Date): Placed[] {
  const from = startOfDay(day);
  const to = addDays(from, 1);
  const minutes = (date: Date) => (date.getTime() - from.getTime()) / 60_000;
  const pieces = events
    .filter((event) => !event.allDay)
    .map((event) => ({ event, ...bounds(event) }))
    .filter(({ start, end }) => start < to && (end > from || (end.getTime() === start.getTime() && start >= from)))
    .map(({ event, start, end }) => {
      const top = Math.max(0, minutes(start));
      const bottom = Math.min(minutes(to), Math.max(minutes(end), top + MIN_MINUTES));
      return { event, top, bottom };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  const placed: Placed[] = [];
  let group: Placed[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const piece of group) piece.columns = columnEnds.length;
    group = [];
    columnEnds = [];
  };
  for (const { event, top, bottom } of pieces) {
    if (top >= groupEnd) close();
    let column = columnEnds.findIndex((end) => end <= top);
    if (column === -1) column = columnEnds.push(bottom) - 1;
    else columnEnds[column] = bottom;
    const piece = { event, top, height: bottom - top, column, columns: 1 };
    group.push(piece);
    placed.push(piece);
    groupEnd = Math.max(groupEnd, bottom);
  }
  close();
  return placed;
}

/** A calendar's key across accounts, as one string for a form's select. */
export const calendarKey = (account: string, id: string) => JSON.stringify([account, id]);

export function parseCalendarKey(key: string): { account: string; id: string } {
  const [account = "", id = ""] = JSON.parse(key) as string[];
  return { account, id };
}

/** What the event form edits; dates and times are local. */
export interface Draft {
  calendar: string;
  title: string;
  allDay: boolean;
  date: string;
  start: string;
  /** For all-day events, the last day it covers. */
  endDate: string;
  end: string;
  location: string;
  description: string;
  repeat: "" | Recurrence["frequency"];
  /** Minutes before the start. */
  reminders: number[];
  guests: Address[];
}

/** What a new event reminds of. */
export const usualReminders = (allDay: boolean) => (allDay ? [] : [15]);

/** The form for an existing event, or for a new hour-long one at `slot`. */
export function draftFor(event: CalendarEvent | null, slot: Date, calendar: string): Draft {
  if (!event) {
    const end = new Date(slot.getTime() + 3_600_000);
    return {
      calendar,
      title: "",
      allDay: false,
      date: isoDate(slot),
      start: isoTime(slot),
      endDate: isoDate(end),
      end: isoTime(end),
      location: "",
      description: "",
      repeat: "",
      reminders: usualReminders(false),
      guests: [],
    };
  }
  const { start, end } = bounds(event);
  const last = event.allDay ? addDays(end, -1) : end;
  return {
    calendar: calendarKey(event.account, event.calendar),
    title: event.title,
    allDay: event.allDay,
    date: isoDate(start),
    start: isoTime(start),
    endDate: isoDate(last),
    end: isoTime(end),
    location: event.location,
    description: event.description,
    repeat: "",
    reminders: event.reminders ?? [],
    guests: (event.guests ?? []).map(({ name, email }) => ({ name, email })),
  };
}

/** The end that keeps the event as long as it was when its start moves from `was`; null while a time is incomplete. */
export function endAfter(was: Pick<Draft, "date" | "start">, draft: Draft): Pick<Draft, "endDate" | "end"> | null {
  const [before, start, end] = [`${was.date}T${was.start}`, `${draft.date}T${draft.start}`, `${draft.endDate}T${draft.end}`].map((time) => new Date(time));
  if (![before!, start!, end!].every((time) => !Number.isNaN(time.getTime()))) return null;
  if (draft.allDay) {
    const days = Math.round((parseDate(draft.date).getTime() - parseDate(was.date).getTime()) / 86_400_000);
    return { endDate: isoDate(addDays(parseDate(draft.endDate), days)), end: draft.end };
  }
  const moved = new Date(start!.getTime() + end!.getTime() - before!.getTime());
  return { endDate: isoDate(moved), end: isoTime(moved) };
}

/**
 * The form as the core takes it, or the key of what is wrong with it. Reminders that are the same
 * as `before` are left out, so that the server keeps what it has.
 */
export function detailsOf(draft: Draft, timeZone: string, before?: number[]): { account: string; event: EventDetails } | { invalid: string } {
  const { account, id } = parseCalendarKey(draft.calendar);
  let start: string;
  let end: string;
  if (draft.allDay) {
    if (draft.endDate < draft.date) return { invalid: "form.endBeforeStart" };
    start = draft.date;
    end = isoDate(addDays(parseDate(draft.endDate), 1));
  } else {
    const from = new Date(`${draft.date}T${draft.start}`);
    const to = new Date(`${draft.endDate}T${draft.end}`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return { invalid: "form.badTime" };
    if (to <= from) return { invalid: "form.endBeforeStart" };
    start = from.toISOString();
    end = to.toISOString();
  }
  const event: EventDetails = {
    calendar: id,
    title: draft.title.trim(),
    location: draft.location.trim(),
    description: draft.description.trim(),
    allDay: draft.allDay,
    start,
    end,
    timeZone,
  };
  if (before === undefined || String(before) !== String(draft.reminders)) event.reminders = [...draft.reminders];
  if (draft.repeat) event.recurrence = { frequency: draft.repeat };
  return { account, event };
}

/** A time of day such as `09:30` as the language writes it. */
export const formatTime = (time: string, language: string) =>
  new Date(`2000-01-01T${time}`).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });

/** A date such as `2026-12-24` as the language writes it in numbers, with its weekday. */
export const formatDay = (date: string, language: string) =>
  parseDate(date).toLocaleDateString(language, { weekday: "short", day: "numeric", month: "numeric", year: "numeric" });

/** What someone typed for a time of day, as `09:30`: "930", "9.30", "9", "9:30 pm"; null if it is none. */
export function readTime(text: string, language: string): string | null {
  const [, hours, minutes = "0"] = /^\D*(\d{1,2})(\d{2})\D*$/.exec(text) ?? /^\D*(\d{1,2})(?:\D+(\d{1,2}))?\D*$/.exec(text) ?? [];
  if (!hours) return null;
  const half = (hour: number) =>
    new Intl.DateTimeFormat(language, { hour: "numeric", hour12: true }).formatToParts(new Date(2000, 0, 1, hour)).find((p) => p.type === "dayPeriod")?.value ?? "";
  const plain = (s: string) => s.toLowerCase().replace(/[.\s]/g, "");
  const said = plain(text.replace(/\d+/g, " "));
  const is = (latin: RegExp, hour: number) => latin.test(said) || (half(hour) !== "" && said.includes(plain(half(hour))));
  let hour = Number(hours);
  if (hour <= 12 && is(/^:?pm?$/, 21)) hour = (hour % 12) + 12;
  else if (hour === 12 && is(/^:?am?$/, 9)) hour = 0;
  return hour < 24 && Number(minutes) < 60 ? `${pad(hour)}:${pad(Number(minutes))}` : null;
}

/**
 * What someone typed for a day, as `2026-12-24`, in the order the language writes numbers; null
 * if it is none. Without a month it is one of `near`'s; without a year the closest to `near`.
 */
export function readDay(text: string, language: string, near: Date): string | null {
  const numbers = text.match(/\d+/g) ?? [];
  const order = new Intl.DateTimeFormat(language, { day: "numeric", month: "numeric", year: "numeric" })
    .formatToParts(near)
    .flatMap((p) => (p.type === "day" || p.type === "month" || p.type === "year" ? [p.type] : []));
  const parts =
    numbers.length === 1 ? ["day"] : numbers.length === 2 ? order.filter((p) => p !== "year") : numbers[0]?.length === 4 ? ["year", "month", "day"] : order;
  if (numbers.length < 1 || numbers.length > 3) return null;
  const get = (part: string) => (parts.includes(part) ? Number(numbers[parts.indexOf(part)]) : null);
  const day = get("day")!;
  const month = get("month") ?? near.getMonth() + 1;
  let year = get("year");
  if (year !== null && year < 100) year += 2000;
  if (year === null) {
    const distance = (y: number) => Math.abs(new Date(y, month - 1, day).getTime() - near.getTime());
    const now = near.getFullYear();
    year = [now, now + 1, now - 1].reduce((a, b) => (distance(b) < distance(a) ? b : a));
  }
  const date = new Date(year, month - 1, day);
  return year >= 1000 && year < 10_000 && date.getMonth() === month - 1 && date.getDate() === day ? isoDate(date) : null;
}

/**
 * The first day from `near` on that a message names, and the time of day next to it: written in
 * numbers in the language's order, or with the month's name in this language or English.
 */
export function mentionedTime(text: string, language: string, near: Date): { date: string; time: string | null } | null {
  const months = new Map<string, number>();
  for (const tag of [language, "en"]) {
    for (let month = 0; month < 12; month++) {
      for (const style of ["long", "short"] as const) {
        // With a day, as some languages decline the month then.
        const parts = new Intl.DateTimeFormat(tag, { day: "numeric", month: style }).formatToParts(new Date(2000, month, 1));
        const name = parts.find((p) => p.type === "month")!.value.toLowerCase().replace(/\.$/, "");
        if (/^\p{L}{3,}$/u.test(name)) months.set(name, month);
      }
    }
  }
  const name = `(?<name>${[...months.keys()].sort((a, b) => b.length - a.length).join("|")})\\.?`;
  const year = "(?:,?\\s+(?:de\\s+)?(?<year>\\d{4}))?";
  const patterns = [
    "\\d{4}-\\d{2}-\\d{2}",
    // Without a year only as "24.12.": 1.5 and 3/4 are mostly something else.
    "\\d{1,2}([./])\\d{1,2}\\1(?:\\d{4}|\\d{2})|\\d{1,2}\\.\\d{1,2}\\.",
    `(?<day>\\d{1,2})(?:\\.|st|nd|rd|th|er)?\\s+(?:de\\s+|of\\s+)?${name}${year}`,
    `${name}\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)?${year}`,
    "(?:\\d{4}\\s?[年년]\\s?)?\\d{1,2}\\s?[月월]\\s?\\d{1,2}\\s?[日일]",
  ];
  const today = isoDate(near);
  const found = patterns.flatMap((pattern) =>
    [...text.matchAll(new RegExp(`(?<![\\p{L}\\d.,/-])(?:${pattern})(?![\\p{L}\\d])`, "giu"))].flatMap((match) => {
      const { day, name, year } = match.groups ?? {};
      const month = name && months.get(name.toLowerCase())! + 1;
      const written = month ? [...(year ? [year] : []), month, day] : (match[0].match(/\d+/g) ?? []);
      // With a name or in East Asia the month comes first, which "en-US" and a leading year both say.
      const order = month || /[月월]/.test(match[0]) ? "en-US" : language;
      const date = readDay(written.join("/"), order, near);
      return date && date >= today ? [{ at: match.index, end: match.index + match[0].length, date }] : [];
    }),
  );
  const first = found.sort((a, b) => a.at - b.at)[0];
  if (!first) return null;
  const time = /(?<![\p{L}\d.,:])(?:\d{1,2}:\d{2}(?:\s?[ap]\.?m\b)?|\d{1,2}\s?(?:[ap]\.?m\b|Uhr|h\b|時|시|点))/iu.exec(text.slice(first.end, first.end + 40));
  return { date: first.date, time: time && readTime(time[0], language) };
}

/** A new event's form for what a message names: at that time for an hour, or all day. */
export function draftAt(draft: Draft, { date, time }: { date: string; time: string | null }): Draft {
  if (!time) return { ...draft, allDay: true, date, endDate: date, reminders: usualReminders(true) };
  const end = new Date(new Date(`${date}T${time}`).getTime() + 3_600_000);
  return { ...draft, date, start: time, endDate: isoDate(end), end: isoTime(end) };
}

/** How long before an event a reminder comes, in the largest unit that fits. */
export function formatBefore(minutes: number, language: string): string {
  const units = [["week", 10_080], ["day", 1440], ["hour", 60], ["minute", 1]] as const;
  const [unit, size] = units.find(([, size]) => minutes >= size && minutes % size === 0) ?? units[3];
  // Written out, these languages would need another case after "before".
  const unitDisplay = /^(pl|ru)/.test(language) ? "short" : "long";
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay }).format(minutes / size);
}
