<script lang="ts">
  import { Button, Toast } from "@dockpost/components";
  import { type Calendar, type CalendarEvent, type Command, type DateData, type EmailData, emailNote, type Dockpost, type EventDetails, type Scope } from "@dockpost/sdk";
  import { onMount } from "svelte";

  import Confirm from "./Confirm.svelte";
  import EventForm from "./EventForm.svelte";
  import { nameOf, tells } from "./guests";
  import { errorMessage, locale, t } from "./i18n.svelte";
  import { addDays, addMonths, allDayOn, bounds, calendarKey, type Draft, draftAt, draftFor, eventsOn, layoutDay, mentionedTime, monthDays, parseDate, shifted, startOfDay, startOfWeek } from "./time";

  let { dockpost }: { dockpost: Dockpost } = $props();

  /** Pixels per hour in the time grid. */
  const HOUR = 48;
  const PALETTE = ["#3555e0", "#1f9d6b", "#d9822b", "#b04fc4", "#d64545", "#2b8fb3"];

  /** How long a deleted event can be brought back; only then does the server hear of it. */
  const UNDO_MS = 6000;

  let calendars: Calendar[] = $state([]);
  let events: CalendarEvent[] = $state([]);
  let loaded = $state(false);
  /** Shown over what the device knows until the server has confirmed it. */
  interface Change {
    /** The events it takes the place of. */
    replaces: (event: CalendarEvent) => boolean;
    event?: CalendarEvent;
  }
  let changes: Change[] = $state.raw([]);
  let added = 0;
  /** Sends the last deletion, which Undo can still stop. */
  let removal: { send: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let hidden: string[] = $state([]);
  let mode = $state<"day" | "week" | "month">("week");
  let anchor = $state(startOfDay(new Date()));
  let now = $state(new Date());
  let error: string | null = $state(null);
  interface Editing {
    event: CalendarEvent | null;
    draft: Draft;
    scope?: Scope;
    /** Why the server refused it as it is. */
    error?: string;
  }
  let editing: Editing | null = $state(null);
  /** Refused while another form was open. */
  let refused: Editing[] = [];
  /** A question whose answer others may hear of. */
  let asking: { title: string; text: string; yes: string; run: () => void } | null = $state(null);
  let toast: { text: string; undo?: () => unknown } | null = $state(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let scroller: HTMLElement | undefined = $state();
  let grid: HTMLElement | undefined = $state();
  /** The event under the pressed pointer, and how far it has been dragged. */
  let drag: { event: CalendarEvent; x: number; y: number; scrolled: number; active: boolean; days: number; minutes: number } | null = $state(null);
  /** Where the pointer was pressed, and whether it dragged since: neither may end in a click elsewhere. */
  let pressed: EventTarget | null = null;
  let dragged = false;

  /** The height of the month, which says how many events a day has room for. */
  let monthHeight = $state(0);
  const room = $derived(Math.max(1, Math.floor((monthHeight / 6 - 30) / 21)));

  const days = $derived.by(() => {
    if (mode === "month") return monthDays(anchor);
    const first = mode === "week" ? startOfWeek(anchor) : anchor;
    return Array.from({ length: mode === "week" ? 7 : 1 }, (_, i) => addDays(first, i));
  });
  const first = $derived(days[0]!);
  const keyOf = (c: { account: string; id?: string; calendar?: string }) => calendarKey(c.account, c.id ?? c.calendar ?? "");
  const colors = $derived(new Map(calendars.map((c, i) => [keyOf(c), c.color ?? PALETTE[i % PALETTE.length]!])));
  const isDragged = (event: CalendarEvent) => Boolean(drag?.active && drag.event.id === event.id && drag.event.account === event.account);
  // A dragged event shows where it would go.
  const known = $derived(changes.reduce((list, c) => [...list.filter((e) => !c.replaces(e)), ...(c.event ? [c.event] : [])], events));
  const isAdding = (event: CalendarEvent) => event.id.startsWith("adding-");
  const shown = $derived(
    known
      .filter((e) => !hidden.includes(calendarKey(e.account, e.calendar)))
      .map((e) => (drag && isDragged(e) ? shifted(drag.event, drag.days, drag.minutes) : e)),
  );
  const colorOf = (event: CalendarEvent) => colors.get(calendarKey(event.account, event.calendar)) ?? PALETTE[0]!;

  async function load() {
    try {
      calendars = await dockpost.calendar.calendars();
      const to = addDays(first, days.length);
      events = await dockpost.calendar.events({ from: first.toISOString(), to: to.toISOString() });
      loaded = true;
      error = null;
    } catch (e) {
      error = errorMessage(e);
    }
  }

  // Also when the month makes way for the week.
  $effect(() => scroller?.scrollTo({ top: 7 * HOUR }));

  $effect(() => {
    void first;
    void mode;
    void load();
  });

  async function toggle(calendar: Calendar) {
    const key = keyOf(calendar);
    hidden = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    await dockpost.storage.set("hidden", hidden).catch((e) => (error = errorMessage(e)));
  }

  const defaultCalendar = () => {
    const writable = calendars.filter((c) => !c.readOnly);
    const pick = writable.find((c) => c.isDefault) ?? writable[0];
    return pick ? keyOf(pick) : null;
  };

  function create(slot?: Date) {
    const calendar = defaultCalendar();
    if (!calendar) {
      error = t("noCalendars");
      return;
    }
    const start = slot ?? new Date(Math.ceil(Date.now() / 1_800_000) * 1_800_000);
    editing = { event: null, draft: draftFor(null, start, calendar) };
  }

  function open(click: MouseEvent, event: CalendarEvent) {
    // The click that ends a drag; one from the keyboard has no count.
    if (dragged && click.detail) return;
    edit(known.find(same(event)) ?? event);
  }

  function press(pointer: PointerEvent, event: CalendarEvent) {
    const calendar = calendars.find((c) => c.account === event.account && c.id === event.calendar);
    if (pointer.button !== 0 || !calendar || calendar.readOnly || event.isOrganizer === false || isAdding(event)) return;
    drag = { event, x: pointer.clientX, y: pointer.clientY, scrolled: scroller?.scrollTop ?? 0, active: false, days: 0, minutes: 0 };
  }

  function dragTo(pointer: PointerEvent) {
    if (!drag || !grid) return;
    const x = pointer.clientX - drag.x;
    const y = pointer.clientY - drag.y + (scroller?.scrollTop ?? 0) - drag.scrolled;
    if (!drag.active) {
      if (Math.hypot(x, y) < 5) return;
      drag.active = dragged = true;
      // The grid, not the event: that one is drawn anew in the day it is over.
      grid.setPointerCapture(pointer.pointerId);
    }
    const { width = 1, height = 1 } = grid.querySelector(".column, .date")?.getBoundingClientRect() ?? {};
    drag.days = days.length > 1 ? Math.round(x / width) : 0;
    if (mode === "month") drag.days += 7 * Math.round(y / height);
    drag.minutes = mode === "month" || drag.event.allDay ? 0 : Math.round(((y / HOUR) * 60) / 15) * 15;
  }

  function drop() {
    const done = drag;
    drag = null;
    if (!done?.active || (!done.days && !done.minutes)) return;
    const to = shifted(done.event, done.days, done.minutes);
    if (!tells(done.event)) return void move(done.event, to);
    const title = t("confirm.move", { title: done.event.title || t("untitled") });
    asking = { title, text: t("confirm.moveGuests"), yes: t("form.send"), run: () => void move(done.event, to) };
  }

  const same = (event: CalendarEvent) => (e: CalendarEvent) => e.id === event.id && e.account === event.account;

  /** Shows a change at once and sends it; it goes away again if the server refuses. */
  async function commit(change: Change, send: () => Promise<unknown>) {
    changes = [...changes, change];
    try {
      await send();
      await load();
    } finally {
      changes = changes.filter((c) => c !== change);
    }
  }

  /** Changes when an event is: one occurrence of a series only, as Undo brings it back. */
  async function move(from: CalendarEvent, to: CalendarEvent, undoing = false) {
    const { account, id, series, calendar, title, location, description, allDay, start, end, busy } = to;
    const event = { calendar, title, location, description, allDay, start, end, timeZone: to.timeZone ?? timeZone, busy };
    try {
      await commit({ replaces: same(to), event: to }, async () => {
        await dockpost.calendar.update({ account, id, event, scope: series ? "occurrence" : "series" });
        // Undo would write to the guests once more.
        if (tells(from)) notify(t("toast.sent"));
        else if (!undoing) notify(t("toast.moved"), () => move(to, from, true));
      });
    } catch (e) {
      error = errorMessage(e);
    }
  }

  /** Goes to where the event is, unless it shows already. */
  function reveal(event: CalendarEvent) {
    const { start } = bounds(event);
    if (start < first || start >= addDays(first, days.length)) anchor = startOfDay(start);
  }

  /** Takes what the form holds; if the server refuses, the form opens again as it was. */
  async function save(form: Editing, { account, event: details }: { account: string; event: EventDetails }, sent: boolean) {
    const { event: before, scope = "series" } = form;
    editing = refused.shift() ?? null;
    // Of a series only this one shows the change until the server has worked out the others.
    const event: CalendarEvent = {
      series: null,
      busy: true,
      ...before,
      id: before?.id ?? `adding-${++added}`,
      account,
      calendar: details.calendar,
      title: details.title,
      location: details.location ?? "",
      description: details.description ?? "",
      allDay: details.allDay ?? false,
      start: details.start,
      end: details.end,
      timeZone: details.timeZone ?? null,
      reminders: details.reminders ?? before?.reminders,
      guests: details.guests?.map((guest) => ({ ...guest, response: "none" })) ?? before?.guests,
    };
    reveal(event);
    try {
      await commit({ replaces: before ? same(before) : () => false, event }, () =>
        before
          ? dockpost.calendar.update({ account, id: before.id, event: { ...details, busy: before.busy }, scope: before.series ? scope : "series" })
          : dockpost.calendar.create({ account, event: details }),
      );
      notify(t(sent ? "toast.sent" : "toast.saved"));
    } catch (e) {
      const again = { ...form, error: errorMessage(e) };
      if (editing) refused.push(again);
      else editing = again;
    }
  }

  function agreed() {
    const run = asking?.run;
    asking = null;
    run?.();
  }

  /** Asks first if others may hear of it. */
  function askRemove(event: CalendarEvent, scope: Scope) {
    const foreign = event.isOrganizer === false;
    if (!foreign && !tells(event)) return remove(event, scope);
    const text = foreign ? t("confirm.removeForeign", { name: nameOf(event.organizer) }) : t("confirm.removeGuests");
    asking = { title: t("confirm.remove", { title: event.title || t("untitled") }), text, yes: t("form.remove"), run: () => remove(event, scope) };
  }

  /** Takes an event away at once. The server is told when Undo is no longer offered, as it could not bring back a series. */
  // ponytail: Dockpost quitting within these seconds keeps the event; an outbox in the core if that matters.
  function remove(event: CalendarEvent, scope: Scope) {
    editing = refused.shift() ?? null;
    const whole = event.series !== null && scope === "series";
    const change: Change = { replaces: (e) => (whole ? e.account === event.account && e.series === event.series : same(event)(e)) };
    const send = () => {
      clearTimeout(removal?.timer);
      removal = null;
      commit(change, () => dockpost.calendar.remove({ account: event.account, id: event.id, scope: event.series ? scope : "series" })).catch(
        (e) => (error = errorMessage(e)),
      );
    };
    removal?.send();
    changes = [...changes, change];
    notify(t("toast.removed"), () => {
      clearTimeout(removal?.timer);
      removal = null;
      changes = changes.filter((c) => c !== change);
    });
    removal = { send, timer: setTimeout(send, UNDO_MS) };
  }

  function edit(event: CalendarEvent) {
    editing = { event, draft: draftFor(event, new Date(), keyOf(event)) };
  }

  /** A click on free space in a day column opens a new event at that half hour. */
  function pick(click: MouseEvent, day: Date) {
    // Pressed on an event and released here: not a click on free space.
    if (click.target !== click.currentTarget || pressed !== click.currentTarget) return;
    const minutes = Math.floor(click.offsetY / (HOUR / 2)) * 30;
    create(new Date(day.getTime() + minutes * 60_000));
  }

  /** The same in the month, for the morning. */
  function pickDate(click: MouseEvent, day: Date) {
    if (click.target !== click.currentTarget || pressed !== click.currentTarget) return;
    const morning = new Date(day);
    morning.setHours(9);
    create(morning);
  }

  function showDay(day: Date) {
    anchor = day;
    mode = "day";
  }

  function notify(text: string, undo?: () => unknown) {
    // Without its Undo on offer, a deletion need not wait any longer.
    removal?.send();
    toast = { text, undo };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), UNDO_MS);
  }

  function undo() {
    const action = toast?.undo;
    toast = null;
    void action?.();
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const step = (by: number) => (anchor = mode === "month" ? addMonths(anchor, by) : addDays(anchor, by * days.length));

  const actions: Record<string, { key: string; run: () => unknown }> = {
    today: { key: "T", run: () => (anchor = startOfDay(new Date())) },
    previous: { key: "K", run: () => step(-1) },
    next: { key: "J", run: () => step(1) },
    new: { key: "N", run: () => create() },
    day: { key: "D", run: () => (mode = "day") },
    week: { key: "W", run: () => (mode = "week") },
    month: { key: "M", run: () => (mode = "month") },
    undo: { key: "Z", run: undo },
  };
  const keys: Record<string, string> = { ArrowLeft: "previous", ArrowRight: "next" };
  for (const [id, action] of Object.entries(actions)) keys[action.key.toLowerCase()] = id;

  function onkeydown(event: KeyboardEvent) {
    if (event.altKey || editing || asking) return;
    const undoing = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z";
    if ((event.ctrlKey || event.metaKey) && !undoing) return;
    if (event.key === "Escape") drag = null;
    if (event.target instanceof HTMLInputElement) return;
    const id = undoing ? "undo" : keys[event.key];
    if (!id) return;
    event.preventDefault();
    void actions[id]?.run();
  }

  onMount(() => {
    dockpost.storage
      .get<string[]>("hidden")
      .then((stored) => (hidden = stored ?? []))
      .catch(() => {});
    const registerCommands = () => {
      const commands: Command[] = Object.entries(actions).map(([id, a]) => ({ id, title: t(`command.${id}`), shortcut: a.key }));
      dockpost.shell.commands(commands).catch((e) => (error = errorMessage(e)));
    };
    registerCommands();
    const offLanguage = dockpost.on("language", registerCommands);
    const offSync = dockpost.on("calendar.synced", () => void load());
    const offCommand = dockpost.on("command", ({ id }) => void actions[id]?.run());
    // Another view's email becomes a new event when it says or else at the next half hour, saved only once confirmed.
    const offAction = dockpost.on("action", async ({ id, data }) => {
      if (id === "show-day") return showDay(parseDate((data as DateData).date));
      if (id !== "create-event") return;
      if (!calendars.length) await load();
      create();
      const email = data as EmailData;
      if (!editing) return;
      const when = mentionedTime(`${email.subject}\n${email.preview}`, locale(), new Date(email.receivedAt));
      const draft = { ...editing.draft, title: email.subject, description: emailNote(email) };
      editing.draft = when ? draftAt(draft, when) : draft;
      if (when) anchor = parseDate(when.date);
    });
    // A search result: its week (or day), with the event open.
    const offShow = dockpost.on("show", (data) => {
      if (data.kind !== "event") return;
      const { event } = data;
      anchor = startOfDay(new Date(event.allDay ? `${event.start}T00:00` : event.start));
      edit(event);
    });
    const clock = setInterval(() => (now = new Date()), 60_000);
    return () => {
      offShow();
      offLanguage();
      offSync();
      offCommand();
      offAction();
      clearInterval(clock);
    };
  });

  const isToday = (day: Date) => day.getTime() === startOfDay(now).getTime();
  const nowTop = $derived(((now.getTime() - startOfDay(now).getTime()) / 3_600_000) * HOUR);
  const title = $derived(
    (mode === "month" ? anchor : first).toLocaleDateString(locale(), mode === "day" ? { dateStyle: "full" } : { month: "long", year: "numeric" }),
  );
  const hourLabel = (hour: number) =>
    new Date(2000, 0, 1, hour).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
  const timeLabel = (event: CalendarEvent) =>
    bounds(event).start.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
</script>

<svelte:window
  {onkeydown}
  onpointerdowncapture={(e) => {
    pressed = e.target;
    dragged = false;
  }}
  onpointermove={dragTo}
  onpointerup={drop}
  onpointercancel={() => (drag = null)}
/>

<div class="app">
  <aside aria-label={t("calendars")}>
    <div class="new"><Button variant="primary" onclick={() => create()} title="{t('newEvent')} (N)">{t("newEvent")}</Button></div>
    <h2>{t("calendars")}</h2>
    {#if !loaded && !error}
      <div class="skeleton" aria-hidden="true"><span></span><span></span></div>
    {:else if loaded && calendars.length === 0}<p class="muted">{t("noCalendars")}</p>{/if}
    <ul>
      {#each calendars as calendar (keyOf(calendar))}
        <li>
          <label title={calendar.readOnly ? t("readOnly") : undefined}>
            <input
              type="checkbox"
              checked={!hidden.includes(keyOf(calendar))}
              onchange={() => toggle(calendar)}
              aria-label={t("calendar.toggle", { name: calendar.name })}
              style:accent-color={colors.get(keyOf(calendar))}
            />
            <span class="name">{calendar.name}</span>
          </label>
        </li>
      {/each}
    </ul>
  </aside>

  <section class="main">
    <header>
      <Button onclick={actions.today!.run} title="{t('today')} (T)">{t("today")}</Button>
      <Button variant="quiet" onclick={() => step(-1)} title="{t('previous')} (K)" aria-label={t("previous")}>‹</Button>
      <Button variant="quiet" onclick={() => step(1)} title="{t('next')} (J)" aria-label={t("next")}>›</Button>
      <h1>{title}</h1>
      <span class="modes" role="group">
        <Button variant={mode === "day" ? "primary" : "default"} onclick={() => (mode = "day")} title="{t('view.day')} (D)">{t("view.day")}</Button>
        <Button variant={mode === "week" ? "primary" : "default"} onclick={() => (mode = "week")} title="{t('view.week')} (W)">{t("view.week")}</Button>
        <Button variant={mode === "month" ? "primary" : "default"} onclick={() => (mode = "month")} title="{t('view.month')} (M)">{t("view.month")}</Button>
      </span>
    </header>
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    {#if mode === "month"}
      <div class="grid" class:dragging={drag?.active} bind:this={grid} aria-label={t("grid")}>
        <div class="week heads">
          {#each days.slice(0, 7) as day (day.getTime())}
            <span class="head">{day.toLocaleDateString(locale(), { weekday: "short" })}</span>
          {/each}
        </div>
        <div class="week dates" bind:clientHeight={monthHeight}>
          {#each days as day (day.getTime())}
            {@const all = eventsOn(shown, day)}
            {@const some = all.length > room ? all.slice(0, room - 1) : all}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="date" class:other={day.getMonth() !== anchor.getMonth()} onclick={(click) => pickDate(click, day)}>
              <button class="number" class:today={isToday(day)} aria-label={day.toLocaleDateString(locale(), { dateStyle: "full" })} onclick={() => showDay(day)}>{day.getDate()}</button>
              {#each some as event (event.account + event.id)}
                <button class="chip" class:timed={!event.allDay} class:free={!event.busy} style:--color={colorOf(event)} class:dragged={isDragged(event)} class:adding={isAdding(event)} disabled={isAdding(event)} onpointerdown={(e) => press(e, event)} onclick={(e) => open(e, event)}>
                  {#if !event.allDay && bounds(event).start >= day}<span>{timeLabel(event)}</span>{/if}
                  {event.title || t("untitled")}
                </button>
              {/each}
              {#if some.length < all.length}<button class="more" onclick={() => showDay(day)}>{t("month.more", { count: String(all.length - some.length) })}</button>{/if}
            </div>
          {/each}
        </div>
      </div>
    {:else}
    <div class="grid" class:dragging={drag?.active} bind:this={grid} style:--days={days.length} style:--hour="{HOUR}px" aria-label={t("grid")}>
      <div class="row heads">
        <span class="gutter"></span>
        {#each days as day (day.getTime())}
          <span class="head" class:today={isToday(day)}>
            {day.toLocaleDateString(locale(), { weekday: "short" })}
            <strong>{day.getDate()}</strong>
          </span>
        {/each}
      </div>
      <div class="row allday">
        <span class="gutter">{t("allDay")}</span>
        {#each days as day (day.getTime())}
          <span class="cell">
            {#each allDayOn(shown, day) as event (event.id)}
              <button class="chip" style:--color={colorOf(event)} class:dragged={isDragged(event)} class:adding={isAdding(event)} disabled={isAdding(event)} onpointerdown={(e) => press(e, event)} onclick={(e) => open(e, event)}>{event.title || t("untitled")}</button>
            {/each}
          </span>
        {/each}
      </div>
      <div class="scroll" bind:this={scroller}>
        <div class="row hours">
          <span class="gutter">
            {#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
              <span class="hour" style:top="{hour * HOUR}px">{hourLabel(hour)}</span>
            {/each}
          </span>
          {#each days as day (day.getTime())}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="column" onclick={(click) => pick(click, day)}>
              {#each layoutDay(shown, day) as placed (placed.event.id)}
                <button
                  class="event"
                  class:free={!placed.event.busy}
                  style:--color={colorOf(placed.event)}
                  style:top="{(placed.top / 60) * HOUR}px"
                  style:height="{(placed.height / 60) * HOUR - 2}px"
                  style:left="calc({placed.column} / {placed.columns} * 100%)"
                  style:width="calc(100% / {placed.columns} - 4px)"
                  class:dragged={isDragged(placed.event)}
                  class:adding={isAdding(placed.event)}
                  disabled={isAdding(placed.event)}
                  onpointerdown={(e) => press(e, placed.event)}
                  onclick={(e) => open(e, placed.event)}
                >
                  <strong>{placed.event.title || t("untitled")}</strong>
                  <span>{timeLabel(placed.event)}{placed.event.location ? ` · ${placed.event.location}` : ""}</span>
                </button>
              {/each}
              {#if isToday(day)}<span class="now" style:top="{nowTop}px" aria-label={t("now")}></span>{/if}
            </div>
          {/each}
        </div>
      </div>
    </div>
    {/if}
  </section>
</div>

{#if editing}
  {#key editing}
    <EventForm {calendars} {...editing} contacts={() => dockpost.contacts.contacts()} onsave={save} onremove={askRemove} onclose={() => (editing = refused.shift() ?? null)} />
  {/key}
{/if}
{#if asking}
  {@const { title, text, yes } = asking}
  <Confirm {title} {text} {yes} onyes={agreed} onclose={() => (asking = null)} />
{/if}
{#if toast}
  <Toast>
    {toast.text}
    {#snippet action()}
      {#if toast?.undo}<Button onclick={undo}>{t("toast.undo")}</Button>{/if}
    {/snippet}
  </Toast>
{/if}

<style>
  .app {
    height: 100vh;
    display: flex;
  }
  aside {
    width: 240px;
    box-sizing: border-box;
    flex: none;
    padding: 12px 10px;
    border-right: 1px solid var(--line);
    background: var(--surface);
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .new {
    display: grid;
    margin: 0 4px 14px;
  }
  h2 {
    margin: 0 8px 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--line);
  }
  h1 {
    flex: 1;
    margin: 0 0 0 8px;
    font-size: 17px;
    font-weight: 600;
  }
  .modes {
    display: flex;
    gap: 4px;
    margin-right: 8px;
  }
  .grid {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: grid;
    grid-template-columns: 56px repeat(var(--days), minmax(0, 1fr));
  }
  .gutter {
    color: var(--muted);
    font-size: 11px;
    text-align: right;
    padding-right: 8px;
  }
  .heads {
    border-bottom: 1px solid var(--line);
  }
  .head {
    padding: 6px 8px;
    color: var(--muted);
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  .head strong {
    color: var(--ink);
    font-size: 16px;
  }
  .head.today strong {
    color: var(--accent);
  }
  .allday {
    border-bottom: 1px solid var(--line);
    min-height: 28px;
  }
  .allday .gutter {
    padding-top: 6px;
  }
  .cell {
    border-left: 1px solid var(--line);
    padding: 3px;
    display: grid;
    gap: 2px;
    align-content: start;
  }
  .chip,
  .event {
    border: 0;
    border-left: 3px solid var(--color);
    border-radius: 6px;
    background: color-mix(in srgb, var(--color) 16%, var(--paper));
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .chip {
    padding: 2px 6px;
  }
  .scroll {
    flex: 1;
    overflow: auto;
  }
  .hours {
    height: calc(24 * var(--hour));
    position: relative;
  }
  .hours .gutter {
    position: relative;
  }
  .hour {
    position: absolute;
    right: 8px;
    translate: 0 -50%;
  }
  .column {
    position: relative;
    border-left: 1px solid var(--line);
    background: repeating-linear-gradient(
      to bottom,
      transparent 0,
      transparent calc(var(--hour) - 1px),
      var(--line) calc(var(--hour) - 1px),
      var(--line) var(--hour)
    );
  }
  .event {
    position: absolute;
    margin: 1px 2px;
    padding: 3px 6px;
    display: flex;
    flex-direction: column;
    gap: 1px;
    white-space: normal;
  }
  .grid {
    user-select: none;
    -webkit-user-select: none;
  }
  .dragging,
  .dragging button {
    cursor: grabbing;
  }
  .dragged {
    z-index: 1;
    box-shadow: var(--shadow);
  }
  .event:focus-visible,
  .chip:focus-visible {
    outline: 2px solid var(--accent);
  }
  .event.free {
    background: var(--paper);
    border-left-style: dashed;
  }
  .event span {
    color: var(--muted);
  }
  .now {
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: #d64545;
    pointer-events: none;
  }
  .now::before {
    content: "";
    position: absolute;
    left: -5px;
    top: -4px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #d64545;
  }
  .adding {
    opacity: 0.6;
    cursor: default;
  }
  .week {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
  .dates {
    flex: 1;
    min-height: 0;
    grid-template-rows: repeat(6, minmax(0, 1fr));
  }
  .date {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 3px;
    overflow: hidden;
    border-right: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  .date {
    background: var(--surface);
  }
  .date.other {
    background: var(--paper);
  }
  .number,
  .more {
    align-self: start;
    border: 0;
    border-radius: 6px;
    padding: 1px 6px;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  .number:hover,
  .more:hover {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  .other .number,
  .more {
    color: var(--muted);
  }
  .number.today {
    background: var(--accent);
    color: var(--paper);
  }
  .date .chip {
    flex: none;
    height: 19px;
    padding: 0 6px;
  }
  .chip.timed {
    background: none;
  }
  .chip.timed:hover {
    background: color-mix(in srgb, var(--color) 16%, var(--paper));
  }
  .chip.free {
    border-left-style: dashed;
  }
  .chip span {
    color: var(--muted);
  }
  .skeleton {
    display: grid;
    gap: 12px;
  }
  .skeleton span {
    height: 10px;
    border-radius: 5px;
    background: var(--line);
  }
  .skeleton span:last-child {
    width: 60%;
  }
  .muted {
    color: var(--muted);
  }
  .error {
    margin: 8px 16px 0;
    color: var(--danger, #c0392b);
  }
  /* The calendars above the days, where there is no room beside them. */
  @media (max-width: 760px) {
    .app {
      flex-direction: column;
    }
    aside {
      width: auto;
      max-height: 25vh;
      padding: 8px 16px;
      border-right: 0;
      border-bottom: 1px solid var(--line);
    }
    .new {
      justify-content: start;
      margin: 0 0 8px;
    }
    aside h2 {
      display: none;
    }
    aside ul {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
    }
    .main {
      min-height: 0;
    }
    .modes {
      margin-right: 0;
    }
    .head {
      flex-wrap: wrap;
      gap: 0 6px;
      padding: 4px;
    }
  }
</style>
