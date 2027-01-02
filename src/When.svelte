<script lang="ts">
  import { locale, t } from "./i18n.svelte";
  import { addDays, addMonths, formatDay, formatTime, isoDate, monthDays, parseDate, readDay, readTime, startOfDay } from "./time";

  let {
    kind,
    value = $bindable(),
    label,
    disabled = false,
    onpick,
  }: {
    kind: "date" | "time";
    /** `2026-12-24` or `09:30`; empty while what is typed is neither. */
    value: string;
    label: string;
    disabled?: boolean;
    /** Called when the user has typed or chosen another value. */
    onpick?: () => void;
  } = $props();

  const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
  const id = $props.id();

  let input: HTMLInputElement | undefined = $state();
  let popup: HTMLElement | undefined = $state();
  let typing = $state(false);
  let typed = $state("");
  /** Where the list or month opens; closed while null. */
  let at: { left: number; top?: number; bottom?: number } | null = $state(null);
  /** The month on show. */
  let month = $state(new Date());

  const format = (v: string) => (kind === "date" ? formatDay(v, locale()) : formatTime(v, locale()));
  const text = $derived(typing || !value ? typed : format(value));
  /** The time in the list that is chosen or comes next. */
  const near = $derived(TIMES.filter((time) => time <= value).at(-1) ?? TIMES[0]!);

  function open() {
    if (disabled || !input) return;
    const box = input.getBoundingClientRect();
    // Upwards where there is more room.
    at = box.bottom + 260 > innerHeight && box.top > innerHeight - box.bottom ? { left: box.left, bottom: innerHeight - box.top + 4 } : { left: box.left, top: box.bottom + 4 };
    month = value && kind === "date" ? parseDate(value) : new Date();
  }

  function set(next: string) {
    value = next;
    if (next && kind === "date") month = parseDate(next);
    onpick?.();
  }

  function type() {
    typing = true;
    typed = input!.value;
    // Out of the way of the next field.
    at = null;
    set((kind === "date" ? readDay(typed, locale(), month) : readTime(typed, locale())) ?? "");
  }

  function choose(next: string) {
    typing = false;
    set(next);
    at = null;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && at) {
      // Closes the list only, not the form around it.
      event.preventDefault();
      at = null;
    } else if (event.key === "Enter" && at) {
      event.preventDefault();
      at = null;
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const by = event.key === "ArrowDown" ? 1 : -1;
      if (!at) return open();
      typing = false;
      if (kind === "date") set(isoDate(addDays(value ? parseDate(value) : startOfDay(new Date()), by)));
      // Between two times of the list, up goes to the one before.
      else set(TIMES[Math.min(47, Math.max(0, TIMES.indexOf(near) + (by < 0 && value !== near ? 0 : by)))]!);
    }
  }

  $effect(() => {
    if (at && kind === "time") popup?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "start" });
  });
</script>

<!-- What scrolls or resizes around the field leaves the list behind. -->
<svelte:window onresize={() => (at = null)} />

<input
  bind:this={input}
  value={text}
  type="text"
  autocomplete="off"
  spellcheck="false"
  class={kind}
  role="combobox"
  aria-label={label}
  aria-expanded={at !== null}
  aria-controls="{id}-popup"
  aria-haspopup={kind === "date" ? "grid" : "listbox"}
  aria-invalid={!value}
  {disabled}
  oninput={type}
  onfocus={(e) => e.currentTarget.select()}
  onmousedown={(e) => {
    // Typing replaces what is there: the first click selects it all and places no cursor.
    if (document.activeElement === e.currentTarget) return;
    e.preventDefault();
    e.currentTarget.focus();
  }}
  onclick={() => at ?? open()}
  onblur={() => {
    at = null;
    if (value) typing = false;
  }}
  {onkeydown}
/>

{#if at}
  <!-- The field keeps the focus while the pointer is in here. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="popup"
    id="{id}-popup"
    bind:this={popup}
    style:left="{at.left}px"
    style:top={at.top === undefined ? undefined : `${at.top}px`}
    style:bottom={at.bottom === undefined ? undefined : `${at.bottom}px`}
    onmousedown={(e) => e.preventDefault()}
  >
    {#if kind === "time"}
      <div class="times" role="listbox" aria-label={label}>
        {#each TIMES as time (time)}
          <button type="button" tabindex="-1" role="option" aria-selected={time === near} class:chosen={time === value} onclick={() => choose(time)}>{formatTime(time, locale())}</button>
        {/each}
      </div>
    {:else}
      <div class="month">
        <button type="button" tabindex="-1" aria-label={t("previous")} onclick={() => (month = addMonths(month, -1))}>‹</button>
        <strong>{month.toLocaleDateString(locale(), { month: "long", year: "numeric" })}</strong>
        <button type="button" tabindex="-1" aria-label={t("next")} onclick={() => (month = addMonths(month, 1))}>›</button>
      </div>
      <div class="days">
        {#each monthDays(month).slice(0, 7) as day (day.getTime())}
          <span>{day.toLocaleDateString(locale(), { weekday: "narrow" })}</span>
        {/each}
        {#each monthDays(month) as day (day.getTime())}
          {@const iso = isoDate(day)}
          <button
            type="button"
            tabindex="-1"
            class:other={day.getMonth() !== month.getMonth()}
            class:today={iso === isoDate(new Date())}
            class:chosen={iso === value}
            aria-pressed={iso === value}
            aria-label={day.toLocaleDateString(locale(), { dateStyle: "full" })}
            onclick={() => choose(iso)}>{day.getDate()}</button
          >
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  input {
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 5px 8px;
    min-width: 0;
    flex: 1 1 60%;
  }
  input.time {
    flex: 1 1 40%;
  }
  input[aria-invalid="true"] {
    border-color: var(--danger, #c0392b);
  }
  .popup {
    position: fixed;
    z-index: 11;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .times {
    display: grid;
    max-height: 220px;
    overflow: auto;
  }
  button {
    font: inherit;
    color: var(--ink);
    background: none;
    border: 0;
    border-radius: 6px;
    padding: 4px 10px;
    cursor: pointer;
  }
  .times button {
    padding-right: 28px;
    text-align: left;
  }
  button:hover,
  button[aria-selected="true"] {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  .month {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 4px;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, 30px);
    text-align: center;
  }
  .days span {
    color: var(--muted);
    font-size: 11px;
  }
  .days button {
    padding: 4px 0;
  }
  .other {
    color: var(--muted);
  }
  .today {
    color: var(--accent);
    font-weight: 600;
  }
  button.chosen,
  button.chosen:hover {
    background: var(--accent);
    color: var(--paper);
  }
</style>
