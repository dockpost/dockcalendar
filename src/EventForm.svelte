<script lang="ts">
  import { Button } from "@dockpost/components";
  import type { Calendar, CalendarEvent, Contact, EventDetails, Scope } from "@dockpost/sdk";
  import { onMount } from "svelte";

  import { nameOf, sameGuests, tells, withTyped } from "./guests";
  import Guests from "./Guests.svelte";
  import { locale, t } from "./i18n.svelte";
  import { calendarKey, detailsOf, type Draft, draftFor, endAfter, formatBefore, formatTime, usualReminders } from "./time";
  import When from "./When.svelte";

  let {
    calendars,
    event,
    draft: initial,
    scope: applied = "occurrence",
    error: reason,
    contacts,
    onsave,
    onremove,
    onclose,
  }: {
    calendars: Calendar[];
    /** The event being edited; null for a new one. */
    event: CalendarEvent | null;
    draft: Draft;
    /** What it applied to and why the server refused it, if it did. */
    scope?: Scope;
    error?: string;
    /** Whom to suggest as guests. */
    contacts: () => Promise<Contact[]>;
    onsave: (form: { event: CalendarEvent | null; draft: Draft; scope: Scope }, details: { account: string; event: EventDetails }, sent: boolean) => void;
    onremove: (event: CalendarEvent, scope: Scope) => void;
    onclose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let draft: Draft = $state({ ...initial });
  /** The start the end was last fitted to. */
  // svelte-ignore state_referenced_locally
  let was = { date: initial.date, start: initial.start };
  // svelte-ignore state_referenced_locally
  let scope: Scope = $state(applied);
  // svelte-ignore state_referenced_locally
  let error: string | null = $state(reason ?? null);
  let titleInput: HTMLInputElement | undefined = $state();

  /** How long before a timed and an all-day event a reminder can come, which starts at midnight. */
  const TIMED = [[], [0], [5], [10], [15], [30], [60], [120], [1440]];
  const ALL_DAY = [[], [360], [900], [10_080]];
  // What an event has beyond these is offered too, so that saving does not lose it.
  // svelte-ignore state_referenced_locally
  const kept = initial.reminders;
  const choices = $derived.by(() => {
    const usual = draft.allDay ? ALL_DAY : TIMED;
    return usual.some((c) => String(c) === String(kept)) || (!event && draft.allDay) ? usual : [...usual, kept];
  });
  const calendar = $derived(calendars.find((c) => calendarKey(c.account, c.id) === draft.calendar));
  const reminds = $derived(calendar?.reminders === true);

  const writable = $derived(calendars.filter((c) => !c.readOnly));
  const locked = $derived(event !== null && calendar?.readOnly !== false);
  /** A meeting of someone else: only the reminder is the user's. */
  const foreign = $derived(event?.isOrganizer === false);
  const readOnly = $derived(locked || foreign);
  let guestText = $state("");
  /** One occurrence has the guests of its series. */
  const guestsFixed = $derived(Boolean(event?.series) && scope === "occurrence");
  /** Whether saving writes to the guests: not for the reminder alone. */
  const sends = $derived.by(() => {
    if (foreign || !calendar?.guests || !(draft.guests.length || tells(event))) return false;
    if (!event) return true;
    const changed = (d: Draft) => JSON.stringify({ ...d, reminders: null, guests: null });
    return !sameGuests(draft.guests, event.guests ?? []) || changed(draft) !== changed(draftFor(event, new Date(), draft.calendar));
  });
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  function reminderText(minutes: number): string {
    if (draft.allDay && minutes > 0 && minutes < 1440) {
      const left = 1440 - minutes;
      const time = [left / 60, left % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");
      return t("reminder.dayBefore", { time: formatTime(time, locale()) });
    }
    return minutes ? t("reminder.before", { time: formatBefore(minutes, locale()) }) : t("reminder.atStart");
  }

  /** Keeps the event as long as it was while its start changes. */
  function startMoved() {
    const end = endAfter(was, draft);
    if (!end) return;
    Object.assign(draft, end);
    was = { date: draft.date, start: draft.start };
  }

  function save(submit: SubmitEvent) {
    submit.preventDefault();
    if (event && foreign) {
      // All else as it was, down to the time zone.
      const { account, calendar, title, location, description, allDay, start, end, busy } = event;
      const details = { calendar, title, location, description, allDay, start, end, busy, timeZone: event.timeZone ?? timeZone, reminders: $state.snapshot(draft.reminders) };
      return onsave({ event, draft: $state.snapshot(draft), scope }, { account, event: details }, false);
    }
    if (calendar?.guests && !guestsFixed) {
      const { guests, rest } = withTyped(draft.guests, guestText);
      if (rest) return void (error = t("form.badGuest", { text: rest }));
      draft.guests = guests;
    }
    const result = detailsOf(draft, timeZone, event?.reminders);
    if ("invalid" in result) error = t(result.invalid);
    else {
      if (!reminds) delete result.event.reminders;
      if (event?.series && scope === "occurrence") delete result.event.recurrence;
      if (calendar?.guests && !guestsFixed && !sameGuests(draft.guests, event?.guests ?? [])) result.event.guests = $state.snapshot(draft.guests);
      onsave({ event, draft: $state.snapshot(draft), scope }, result, sends);
    }
  }

  onMount(() => titleInput?.focus());
</script>

<!-- Modal: the focus stays in here, and what is typed cannot reach the page behind. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it, as a cancel) -->
<dialog
  class="backdrop"
  aria-label={t(event ? "form.edit" : "form.new")}
  {@attach (dialog: HTMLDialogElement) => dialog.showModal()}
  oncancel={(e) => (e.preventDefault(), onclose())}
  onclick={(e) => e.target === e.currentTarget && onclose()}
>
  <form aria-label={t(event ? "form.edit" : "form.new")} onsubmit={save}>
    <input class="title" bind:this={titleInput} bind:value={draft.title} placeholder={t("form.title")} aria-label={t("form.title")} disabled={readOnly} />

    <label>
      <span>{t("form.calendar")}</span>
      <select bind:value={draft.calendar} disabled={readOnly || event !== null}>
        {#each event ? calendars : writable as calendar (calendarKey(calendar.account, calendar.id))}
          <option value={calendarKey(calendar.account, calendar.id)}>{calendar.name}</option>
        {/each}
      </select>
    </label>

    <label class="check">
      <input type="checkbox" bind:checked={draft.allDay} onchange={() => event || (draft.reminders = usualReminders(draft.allDay))} disabled={readOnly} />
      <span>{t("form.allDay")}</span>
    </label>

    <div class="field" role="group" aria-label={t("form.starts")}>
      <span>{t("form.starts")}</span>
      <span class="when">
        <When kind="date" bind:value={draft.date} label={t("form.date")} onpick={startMoved} disabled={readOnly} />
        {#if !draft.allDay}<When kind="time" bind:value={draft.start} label={t("form.time")} onpick={startMoved} disabled={readOnly} />{/if}
      </span>
    </div>
    <div class="field" role="group" aria-label={t("form.ends")}>
      <span>{t("form.ends")}</span>
      <span class="when">
        <When kind="date" bind:value={draft.endDate} label={t("form.date")} disabled={readOnly} />
        {#if !draft.allDay}<When kind="time" bind:value={draft.end} label={t("form.time")} disabled={readOnly} />{/if}
      </span>
    </div>

    {#if reminds}
      <label>
        <span>{t("form.reminder")}</span>
        <select value={String(draft.reminders)} onchange={(e) => (draft.reminders = choices.find((c) => String(c) === e.currentTarget.value) ?? [])} disabled={locked}>
          {#each choices as choice (String(choice))}
            <option value={String(choice)}>{choice.length ? choice.map(reminderText).join(", ") : t("reminder.none")}</option>
          {/each}
        </select>
      </label>
    {/if}

    <!-- One occurrence repeats as its series does. -->
    {#if !event?.series || scope === "series"}
      <label>
        <span>{t("form.repeat")}</span>
        <select bind:value={draft.repeat} disabled={readOnly}>
          {#each ["", "daily", "weekly", "monthly", "yearly"] as repeat (repeat)}
            <option value={repeat}>{t(`repeat.${repeat || (event?.series ? "same" : "none")}`)}</option>
          {/each}
        </select>
      </label>
    {/if}

    <label>
      <span>{t("form.location")}</span>
      <input bind:value={draft.location} disabled={readOnly} />
    </label>
    <label>
      <span>{t("form.description")}</span>
      <textarea rows="3" bind:value={draft.description} disabled={readOnly}></textarea>
    </label>

    {#if calendar?.guests || event?.guests?.length}
      <div class="field top">
        <span>{t("form.guests")}</span>
        <Guests bind:guests={draft.guests} bind:text={guestText} answers={event?.guests ?? []} {contacts} disabled={readOnly || guestsFixed || !calendar?.guests} />
      </div>
      {#if guestsFixed && !readOnly && calendar?.guests}<p class="muted">{t("form.guestsSeries")}</p>{/if}
    {/if}

    {#if event?.series && !locked}
      <fieldset>
        <legend>{t("form.scope")}</legend>
        <label class="check"><input type="radio" bind:group={scope} value="occurrence" /> <span>{t("scope.occurrence")}</span></label>
        <label class="check"><input type="radio" bind:group={scope} value="series" /> <span>{t("scope.series")}</span></label>
      </fieldset>
    {/if}

    {#if locked}<p class="muted">{t("form.readOnly")}</p>
    {:else if foreign}<p class="muted">{t("form.foreign", { name: nameOf(event?.organizer) })}</p>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <footer>
      {#if event && !locked}<Button type="button" variant="quiet" onclick={() => onremove(event, scope)}>{t("form.remove")}</Button>{/if}
      <span class="spacer"></span>
      <Button type="button" onclick={() => onclose()}>{t("form.cancel")}</Button>
      {#if !locked && (!foreign || reminds)}<Button type="submit" variant="primary">{t(sends ? "form.send" : "form.save")}</Button>{/if}
    </footer>
  </form>
</dialog>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    color: var(--ink);
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--ink) 25%, transparent);
    z-index: 10;
  }
  .backdrop::backdrop {
    background: none;
  }
  form {
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    overflow: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 20px;
    border-radius: var(--radius);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  label,
  .field {
    display: grid;
    grid-template-columns: 90px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
  }
  label > span:first-child,
  .field > span:first-child {
    color: var(--muted);
  }
  .top {
    align-items: start;
  }
  .top > span:first-child {
    padding-top: 4px;
  }
  .check {
    display: flex;
    gap: 8px;
  }
  .check > span:first-child,
  .check span {
    color: var(--ink);
  }
  .when {
    display: flex;
    gap: 6px;
  }
  input,
  select,
  textarea {
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 5px 8px;
    min-width: 0;
  }
  input[type="checkbox"],
  input[type="radio"] {
    accent-color: var(--accent);
  }
  .title {
    font-size: 17px;
    font-weight: 600;
    border: 0;
    background: transparent;
    padding: 2px 0;
  }
  .title:focus {
    outline: none;
    border-bottom: 2px solid var(--accent);
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 6px;
  }
  legend {
    color: var(--muted);
    padding: 0 0 6px;
  }
  footer {
    display: flex;
    gap: 8px;
  }
  .spacer {
    flex: 1;
  }
  .muted {
    color: var(--muted);
    margin: 0;
  }
  .error {
    color: var(--danger, #c0392b);
    margin: 0;
  }
</style>
