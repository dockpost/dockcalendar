<script lang="ts">
  import { Button } from "@dockpost/components";

  import { t } from "./i18n.svelte";

  /** Asks before something others hear of. */
  let { title, text, yes, onyes, onclose }: { title: string; text: string; yes: string; onyes: () => void; onclose: () => void } = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it, as a cancel) -->
<dialog
  aria-label={title}
  {@attach (dialog: HTMLDialogElement) => dialog.showModal()}
  oncancel={(e) => (e.preventDefault(), onclose())}
  onclick={(e) => e.target === e.currentTarget && onclose()}
>
  <div>
    <h2>{title}</h2>
    <p>{text}</p>
    <footer>
      <Button type="button" onclick={() => onclose()}>{t("form.cancel")}</Button>
      <Button type="button" variant="primary" onclick={() => onyes()}>{yes}</Button>
    </footer>
  </div>
</dialog>

<style>
  dialog {
    width: min(380px, calc(100vw - 32px));
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    color: var(--ink);
    background: var(--paper);
    box-shadow: var(--shadow);
    overflow-wrap: anywhere;
  }
  dialog::backdrop {
    background: color-mix(in srgb, var(--ink) 25%, transparent);
  }
  div {
    display: grid;
    gap: 10px;
    padding: 20px;
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  p {
    margin: 0;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 6px;
  }
</style>
