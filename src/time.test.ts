import type { CalendarEvent } from "@dockpost/sdk";
import { describe, expect, it } from "vitest";

import { allDayOn, calendarKey, detailsOf, draftAt, draftFor, endAfter, eventsOn, formatBefore, formatDay, layoutDay, mentionedTime, monthDays, readDay, readTime, shifted, startOfWeek } from "./time";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

function event(id: string, start: Date | string, end: Date | string): CalendarEvent {
  const allDay = typeof start === "string";
  return {
    account: "a1",
    id,
    calendar: "c1",
    series: null,
    title: id,
    location: "",
    description: "",
    allDay,
    start: typeof start === "string" ? start : start.toISOString(),
    end: typeof end === "string" ? end : end.toISOString(),
    timeZone: allDay ? null : "Europe/Berlin",
    busy: true,
  };
}

describe("the calendar's time logic", () => {
  it("moves an event without changing how long it is", () => {
    const late = shifted(event("late", at(14, 23), at(15, 1)), 1, -30);
    expect([late.start, late.end]).toEqual([at(15, 22, 30).toISOString(), at(16, 0, 30).toISOString()]);
    const trip = shifted(event("trip", "2026-12-30", "2027-01-02"), 2, 45);
    expect([trip.start, trip.end]).toEqual(["2027-01-01", "2027-01-04"]);
  });

  it("moves the form's end with its start, and waits while a time is incomplete", () => {
    const draft = draftFor(null, at(14, 23, 30), "c");
    expect(endAfter(draft, { ...draft, start: "09:00" })).toEqual({ endDate: "2026-12-14", end: "10:00" });
    expect(endAfter(draft, { ...draft, date: "2027-01-08" })).toEqual({ endDate: "2027-01-09", end: "00:30" });
    expect(endAfter(draft, { ...draft, date: "" })).toBeNull();
    const days = { ...draft, allDay: true, endDate: "2026-12-16" };
    expect(endAfter(days, { ...days, date: "2026-12-20" })?.endDate).toBe("2026-12-22");
  });

  it("starts weeks on Monday", () => {
    expect(startOfWeek(at(13, 15))).toEqual(at(7, 0)); // Sunday 13 December
    expect(startOfWeek(at(14, 0))).toEqual(at(14, 0));
  });

  it("puts overlapping events side by side and the rest full width", () => {
    const day = at(14, 0);
    const placed = layoutDay(
      [
        event("a", at(14, 9), at(14, 11)),
        event("b", at(14, 10), at(14, 12)),
        event("c", at(14, 11), at(14, 12)),
        event("d", at(14, 14), at(14, 15)),
        event("other day", at(15, 9), at(15, 10)),
      ],
      day,
    );

    const view = Object.fromEntries(placed.map((p) => [p.event.id, [p.top, p.height, p.column, p.columns]]));
    expect(view).toEqual({
      a: [540, 120, 0, 2],
      b: [600, 120, 1, 2],
      c: [660, 60, 0, 2],
      d: [840, 60, 0, 1],
    });
  });

  it("cuts an event across midnight at the day's edges", () => {
    const night = event("night", at(14, 22), at(15, 2));

    expect(layoutDay([night], at(14, 0)).map((p) => [p.top, p.height])).toEqual([[1320, 120]]);
    expect(layoutDay([night], at(15, 0)).map((p) => [p.top, p.height])).toEqual([[0, 120]]);
  });

  it("shows all-day events on every day they cover, end excluded", () => {
    const holiday = event("holiday", "2026-12-24", "2026-12-27");

    expect(allDayOn([holiday], at(26, 0))).toHaveLength(1);
    expect(allDayOn([holiday], at(27, 0))).toHaveLength(0);
  });

  it("turns the form into event details and back", () => {
    const key = calendarKey("a1", "c1");
    const draft = { ...draftFor(null, at(14, 9), key), title: " Dentist ", repeat: "weekly" as const };

    const result = detailsOf(draft, "Europe/Berlin");

    expect(result).toEqual({
      account: "a1",
      event: {
        calendar: "c1",
        title: "Dentist",
        location: "",
        description: "",
        allDay: false,
        start: at(14, 9).toISOString(),
        end: at(14, 10).toISOString(),
        timeZone: "Europe/Berlin",
        reminders: [15],
        recurrence: { frequency: "weekly" },
      },
    });
    const holiday = draftFor(event("h", "2026-12-24", "2026-12-27"), at(14, 9), key);
    expect([holiday.date, holiday.endDate]).toEqual(["2026-12-24", "2026-12-26"]);
    expect(detailsOf(holiday, "Europe/Berlin")).toMatchObject({ event: { start: "2026-12-24", end: "2026-12-27" } });
    expect(detailsOf({ ...draft, end: "08:00" }, "Europe/Berlin")).toEqual({ invalid: "form.endBeforeStart" });
  });
});

describe("typed times and dates", () => {
  it("reads a time however it is typed", () => {
    const read = (text: string, language = "de") => readTime(text, language);
    for (const text of ["1015", "10:15", "10.15", "10 15", "10h15", "10:15 Uhr", "10:15 am"]) expect(read(text), text).toBe("10:15");
    expect(["9", "930", "0930", "9:5"].map((text) => read(text))).toEqual(["09:00", "09:30", "09:30", "09:05"]);
    expect(["9:30 pm", "930p", "9 p.m.", "12 am", "12:15 PM"].map((text) => read(text, "en-US"))).toEqual(["21:30", "21:30", "21:00", "00:00", "12:15"]);
    expect(read("午後3:20", "ja")).toBe("15:20");
    expect(["", "x", "25", "10:75", "10:15:20", "12345"].map((text) => read(text))).toEqual([null, null, null, null, null, null]);
  });

  it("reads a date in the language's order, with or without a year or month", () => {
    const near = new Date(2026, 11, 30);
    const read = (text: string, language = "de") => readDay(text, language, near);
    expect(["4.3.2027", "04.03.27", "2027-03-04", "4.1.", "31"].map((text) => read(text))).toEqual(["2027-03-04", "2027-03-04", "2027-03-04", "2027-01-04", "2026-12-31"]);
    expect(read("3/4/2027", "en-US")).toBe("2027-03-04");
    expect(read("3/4/2027", "en-GB")).toBe("2027-04-03");
    expect(["31.2.2027", "", "1.2.3.4", "4.13.", "4.3.22027"].map((text) => read(text))).toEqual([null, null, null, null, null]);
    // What the field shows reads back as the same day.
    for (const language of ["de", "en-US", "fr", "hi", "ja", "ko", "zh", "pl", "tr", "ru"]) expect(read(formatDay("2027-03-04", language), language), language).toBe("2027-03-04");
  });
});

describe("a message's date", () => {
  const near = new Date(2026, 11, 30, 15);
  const read = (text: string, language = "en-US") => {
    const found = mentionedTime(text, language, near);
    return found && [found.date, found.time];
  };

  it("is found with its time, in numbers or with the month's name", () => {
    expect(read("Dinner on January 5 at 7:30 pm?")).toEqual(["2027-01-05", "19:30"]);
    expect(read("See you on the 5th of March, 2027.")).toEqual(["2027-03-05", null]);
    expect(read("Invoice 1/15/2027, 10:00")).toEqual(["2027-01-15", "10:00"]);
    expect(read("Termin am 24.1. um 9 Uhr", "de")).toEqual(["2027-01-24", "09:00"]);
    expect(read("Am 3. März 2027, 14:15 Uhr", "de")).toEqual(["2027-03-03", "14:15"]);
    expect(read("Am 03.02.2027", "de")).toEqual(["2027-02-03", null]);
    expect(read("le 14 février à 20 h", "fr")).toEqual(["2027-02-14", "20:00"]);
    expect(read("12 stycznia 2027", "pl")).toEqual(["2027-01-12", null]);
    expect(read("1月8日 15:00", "ja")).toEqual(["2027-01-08", "15:00"]);
    expect(read("starts 2027-02-01")).toEqual(["2027-02-01", null]);
  });

  it("is one to come, and nothing that only looks like one", () => {
    expect(read("Sent on December 1, due January 9")).toEqual(["2027-01-09", null]);
    expect(["Version 1.5 is 3/4 done", "Call 030 12345", "May I ask?", "192.168.1.10", "12/01/2026"].map((text) => read(text))).toEqual([null, null, null, null, null]);
  });

  it("fills a new event's form", () => {
    const draft = draftFor(null, near, "");
    expect(draftAt(draft, { date: "2027-01-05", time: "23:30" })).toMatchObject({ allDay: false, date: "2027-01-05", start: "23:30", endDate: "2027-01-06", end: "00:30" });
    expect(draftAt(draft, { date: "2027-01-05", time: null })).toMatchObject({ allDay: true, date: "2027-01-05", endDate: "2027-01-05", reminders: [] });
  });
});

describe("the month", () => {
  it("draws six weeks and lists a day's events, all-day ones first", () => {
    const days = monthDays(at(15, 9));
    expect([days.length, days[0], days[41]]).toEqual([42, new Date(2026, 10, 30), new Date(2027, 0, 10)]);
    const events = [event("late", at(15, 20), at(16, 2)), event("early", at(15, 8), at(15, 9)), event("trip", "2026-12-15", "2026-12-17")];
    expect(eventsOn(events, at(15, 0)).map((e) => e.id)).toEqual(["trip", "early", "late"]);
    expect(eventsOn(events, at(16, 0)).map((e) => e.id)).toEqual(["trip", "late"]);
  });
});

describe("reminders", () => {
  it("are sent only when they changed", () => {
    const draft = draftFor({ ...event("e", at(15, 8), at(15, 9)), reminders: [15] }, at(15, 8), "");
    const sent = (reminders: number[]) => {
      const result = detailsOf({ ...draft, reminders }, "Europe/Berlin", [15]);
      return "event" in result ? result.event.reminders : null;
    };
    expect(sent([15])).toBeUndefined();
    expect(sent([])).toEqual([]);
  });

  it("are written in the largest unit", () => {
    expect([15, 90, 120, 1440, 10_080].map((m) => formatBefore(m, "en"))).toEqual(["15 minutes", "90 minutes", "2 hours", "1 day", "1 week"]);
  });
});
