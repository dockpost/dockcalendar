<script lang="ts">
  import type { Address, Contact, Guest } from "@dockpost/sdk";

  import { nameOf, suggest, withTyped } from "./guests";
  import { t } from "./i18n.svelte";

  /** The guests of an event with their answers, and a field to add more that suggests contacts. */
  let {
    guests = $bindable(),
    text = $bindable(),
    answers,
    contacts,
    disabled = false,
  }: {
    guests: Address[];
    /** Typed, but no address yet. */
    text: string;
    answers: Guest[];
    contacts: () => Promise<Contact[]>;
    disabled?: boolean;
  } = $props();

  const id = $props.id();
  let input: HTMLInputElement | undefined = $state();
  let known: Contact[] = $state.raw([]);
  /** Where the list opens; closed while null. */
  let at: { left: number; width: number; top?: number; bottom?: number } | null = $state(null);
  let selected = $state(0);

  const people = $derived(at ? suggest(known, guests, text) : []);
  const answerOf = (guest: Address) => answers.find((a) => a.email.toLowerCase() === guest.email.toLowerCase())?.response ?? "none";

  function typed() {
    const { left, width, top, bottom } = input!.getBoundingClientRect();
    // Upwards where there is more room, as the form around it would cut it off.
    at = bottom + 190 > innerHeight && top > innerHeight - bottom ? { left, width, bottom: innerHeight - top + 4 } : { left, width, top: bottom + 4 };
    selected = 0;
    if (/[,;\n]\s*$/.test(text)) add();
  }

  function add(person?: Address) {
    const { guests: all, rest } = person ? { guests: [...guests, person], rest: "" } : withTyped(guests, text);
    guests = all;
    text = rest;
    at = null;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "Backspace" && !text && guests.length) return void (guests = guests.slice(0, -1));
    if (event.key === "ArrowDown" && people.length) selected = (selected + 1) % people.length;
    else if (event.key === "ArrowUp" && people.length) selected = (selected - 1 + people.length) % people.length;
    // Closes the list only, not the form around it.
    else if (event.key === "Escape" && people.length) at = null;
    // Enter in here never sends the invitations.
    else if (event.key === "Enter") add(people[selected]);
    else if (event.key === "Tab" && !event.shiftKey && people.length) add(people[selected]);
    else return;
    event.preventDefault();
  }
</script>

<svelte:window onresize={() => (at = null)} />

<div class="guests" role="group" aria-label={t("form.guests")}>
  {#if guests.length}
    <ul>
      {#each guests as guest (guest.email)}
        {@const answer = answerOf(guest)}
        <li title={guest.email}>
          <span class="name">{nameOf(guest)}</span>
          <span class="answer {answer}">{t(`guest.${answer}`)}</span>
          {#if !disabled}
            <button type="button" aria-label={t("guest.remove", { name: nameOf(guest) })} onclick={() => ((guests = guests.filter((g) => g !== guest)), input?.focus())}>×</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if !disabled}
    <input
      bind:this={input}
      bind:value={text}
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder={t("form.addGuest")}
      role="combobox"
      aria-label={t("form.addGuest")}
      aria-autocomplete="list"
      aria-expanded={people.length > 0}
      aria-controls="{id}-people"
      aria-activedescendant={people.length ? `${id}-person-${selected}` : undefined}
      onfocus={() => contacts().then((all) => (known = all), () => {})}
      oninput={typed}
      onblur={() => add()}
      {onkeydown}
    />
  {/if}
</div>

{#if at && people.length}
  <!-- Pressing a person must not blur the field before the click takes them. -->
  <ul
    class="popup"
    id="{id}-people"
    role="listbox"
    aria-label={t("form.guests")}
    style:left="{at.left}px"
    style:width="{at.width}px"
    style:top={at.top === undefined ? undefined : `${at.top}px`}
    style:bottom={at.bottom === undefined ? undefined : `${at.bottom}px`}
    onmousedown={(e) => e.preventDefault()}
  >
    {#each people as person, index (person.email)}
      <!-- The keyboard works through the field (aria-activedescendant). -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li id="{id}-person-{index}" role="option" aria-selected={index === selected} onclick={() => add(person)} onmousemove={() => (selected = index)}>
        {#if person.name}<strong>{person.name}</strong>{/if}
        <span>{person.email}</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .guests {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 130px;
    overflow: auto;
  }
  .guests li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
  }
  .name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .answer {
    color: var(--muted);
    font-size: 12px;
  }
  .accepted {
    color: #1f9d6b;
  }
  .declined {
    color: var(--danger, #c0392b);
  }
  button {
    font: inherit;
    color: var(--muted);
    background: none;
    border: 0;
    border-radius: 6px;
    padding: 2px 8px;
    cursor: pointer;
  }
  button:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  input {
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 5px 8px;
    min-width: 0;
  }
  .popup {
    position: fixed;
    z-index: 11;
    box-sizing: border-box;
    max-height: none;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .popup li {
    padding: 5px 8px;
    border-radius: 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    cursor: pointer;
  }
  .popup li[aria-selected="true"] {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  strong {
    margin-right: 6px;
    color: var(--ink);
    font-weight: 500;
  }
</style>
