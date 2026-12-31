<script lang="ts">
  import { Button, Toast } from "@dockpost/components";
  import type { Account, Command, Dockpost, Mailbox, Newsletter, UnsubscribeWay } from "@dockpost/sdk";
  import { onMount } from "svelte";

  import { errorMessage, lang, t } from "./i18n.svelte";
  import { type Left, mailFrom, type Row, rowsOf } from "./newsletters";

  let { dockpost }: { dockpost: Dockpost } = $props();

  let accounts: Account[] = $state([]);
  let newsletters: Newsletter[] = $state([]);
  let left: Left = $state({});
  let complete = $state(false);
  let loaded = $state(false);
  let current: string | null = $state(null);
  let error: string | null = $state(null);
  /** The open question: how to leave a list, or what to do with a sender's mail. Null parts are still being asked for. */
  let leaving = $state<{ row: Row; way: UnsubscribeWay | null; none: boolean } | null>(null);
  let clearing = $state<{ row: Row; emails: string[] | null; inbox?: Mailbox; archive?: Mailbox; trash?: Mailbox } | null>(null);
  let problem: string | null = $state(null);
  let busy = $state(false);
  let toast: { text: string; label?: string; run?: () => unknown } | null = $state(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const rows = $derived(rowsOf(newsletters, left));
  const nameOf = (row: Row) => row.name || row.address;
  const day = (date: string) => new Date(date).toLocaleDateString(lang.current, { day: "numeric", month: "short", year: "numeric" });

  async function load() {
    try {
      const [found, all] = await Promise.all([dockpost.mail.newsletters(), dockpost.mail.accounts()]);
      ({ newsletters, complete } = found);
      accounts = all;
    } catch (e) {
      error = errorMessage(e);
      complete = true;
    }
    loaded = true;
  }

  function notify(text: string, label?: string, run?: () => unknown) {
    toast = { text, label, run };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), run ? 8000 : 4000);
  }

  async function askLeave(row: Row) {
    if (!row.mail) return;
    current = row.key;
    problem = null;
    leaving = { row, way: null, none: false };
    try {
      const way = await dockpost.mail.canUnsubscribe({ account: row.account, email: row.mail.email });
      if (leaving?.row.key === row.key) leaving = { row, way, none: !way };
    } catch (e) {
      problem = errorMessage(e);
    }
  }

  async function leave() {
    if (!leaving?.way || !leaving.row.mail) return;
    const { row, way } = $state.snapshot(leaving);
    const { account, address, name } = row;
    busy = true;
    problem = null;
    try {
      const message = await dockpost.mail.unsubscribe({ account, email: row.mail!.email });
      if (message) {
        const { id: draft } = await dockpost.mail.saveDraft({ account, message });
        await dockpost.mail.send({ account, draft });
      }
      left[row.key] = { at: new Date().toISOString(), name, account, address };
      leaving = null;
      notify(t(way!.how === "web" ? "toast.page" : "toast.unsubscribed"), t("clear"), () => askClear(row));
      await dockpost.storage.set("left", $state.snapshot(left));
    } catch (e) {
      if (leaving) problem = errorMessage(e);
      else error = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  async function askClear(row: Row) {
    const { key, account, address } = row;
    current = key;
    problem = null;
    clearing = { row, emails: null };
    try {
      const boxes = await dockpost.mail.mailboxes(account);
      const [inbox, archive, trash] = (["inbox", "archive", "trash"] as const).map((role) => boxes.find((b) => b.role === role));
      const emails = inbox ? await mailFrom(dockpost.mail.emails, { account, mailbox: inbox.id, address }) : [];
      if (clearing?.row.key === key) clearing = { row, emails, inbox, archive, trash };
    } catch (e) {
      problem = errorMessage(e);
    }
  }

  async function clear(role: "archive" | "trash") {
    if (!clearing?.emails?.length) return;
    const { row, emails, inbox, [role]: target } = $state.snapshot(clearing);
    if (!inbox || !target) return;
    clearing = null;
    const { account } = row;
    const moving = dockpost.mail.move({ account, emails: emails!, from: inbox.id, to: target.id });
    notify(t(`toast.${role}`, { count: emails!.length }), t("toast.undo"), async () => {
      try {
        // The server hears of the way back after the way there.
        await moving.catch(() => {});
        await dockpost.mail.move({ account, emails: emails!, from: target.id, to: inbox.id });
        await load();
      } catch (e) {
        error = errorMessage(e);
      }
    });
    try {
      await moving;
      await load();
    } catch (e) {
      toast = null;
      error = errorMessage(e);
    }
  }

  function step(by: 1 | -1) {
    const index = rows.findIndex((row) => row.key === current);
    const next = rows[index === -1 ? 0 : index + by];
    if (!next) return;
    current = next.key;
    document.getElementById(`n-${next.key}`)?.scrollIntoView({ block: "nearest" });
  }

  const selected = () => rows.find((row) => row.key === current && row.mail);
  const actions: Record<string, { key: string; run: () => unknown }> = {
    next: { key: "J", run: () => step(1) },
    previous: { key: "K", run: () => step(-1) },
    unsubscribe: { key: "U", run: () => ((row) => row && askLeave(row))(selected()) },
    clear: { key: "C", run: () => ((row) => row && askClear(row))(selected()) },
  };
  const keys: Record<string, string> = { ArrowDown: "next", ArrowUp: "previous" };
  for (const [id, action] of Object.entries(actions)) keys[action.key.toLowerCase()] = id;

  function onkeydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || leaving || clearing) return;
    const id = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!id) return;
    event.preventDefault();
    void actions[id]?.run();
  }

  onMount(() => {
    dockpost.storage
      .get<Left>("left")
      .then((stored) => (left = stored ?? {}))
      .catch((e) => (error = errorMessage(e)))
      .finally(() => void load());
    const register = () => {
      const commands: Command[] = Object.entries(actions).map(([id, a]) => ({ id, title: t(`command.${id}`), shortcut: a.key }));
      dockpost.shell.commands(commands).catch((e) => (error = errorMessage(e)));
    };
    register();
    const offs = [
      dockpost.on("language", register),
      dockpost.on("command", ({ id }) => void actions[id]?.run()),
      dockpost.on("mail.synced", ({ error: failed }) => {
        if (!failed) void load();
      }),
      dockpost.on("mail.newsletters", ({ error: failed }) => {
        if (!failed) return void load();
        // Asking again at once would only fail again; the next sync does.
        error = errorMessage(failed);
        complete = true;
      }),
    ];
    return () => offs.forEach((off) => off());
  });
</script>

<svelte:window {onkeydown} />

<main>
  <h1>{t("title")}</h1>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if loaded && complete && !rows.length}<p class="muted">{t("empty")}</p>{/if}
  {#if !complete}<p class="muted" role="status">{t("looking")}</p>{/if}
  {#if !complete && !rows.length}
    <div aria-hidden="true">{#each { length: 5 } as _, i (i)}<div class="skeleton"><i style:width="{40 + ((i * 17) % 35)}%"></i></div>{/each}</div>
  {/if}
  <ul>
    {#each rows as row (row.key)}
      <li id="n-{row.key}" class:current={current === row.key}>
        <div class="text">
          <span class="name" title={row.address}>{nameOf(row)}</span>
          <span class="second">
            {#if row.name}{row.address}{/if}
            {#if accounts.length > 1}<span>{accounts.find((a) => a.id === row.account)?.name ?? ""}</span>{/if}
          </span>
          <span class="second">
            {#if row.mail}{t("count", { count: row.mail.count })} · {t("last", { date: day(row.mail.last) })}{/if}
          </span>
          {#if row.left}<span class="second" class:ignores={row.ignores}>{t(row.ignores ? "ignores" : "left", { date: day(row.left) })}</span>{/if}
        </div>
        {#if row.mail}
          <Button variant="quiet" title="{t('clear.hint')} (C)" onclick={() => askClear(row)}>{t("clear")}</Button>
          {#if !row.left || row.ignores}<Button title="{t('unsubscribe')} (U)" onclick={() => askLeave(row)}>{t("unsubscribe")}</Button>{/if}
        {/if}
      </li>
    {/each}
  </ul>
</main>

{#if leaving}
  {@const { way, none, row } = leaving}
  <dialog aria-labelledby="leave-title" {@attach (dialog: HTMLDialogElement) => dialog.showModal()} onclose={() => (leaving = null)}>
    <h2 id="leave-title">{t("unsubscribe.title", { sender: nameOf(row) })}</h2>
    {#if way}<p>{t(`unsubscribe.${way.how}`, { target: way.target })}</p>{:else if none}<p>{t("unsubscribe.none")}</p>{:else if !problem}<p class="muted" role="status">{t("asking")}</p>{/if}
    {#if problem}<p class="error" role="alert">{problem}</p>{/if}
    <div class="answers">
      <Button onclick={() => (leaving = null)}>{t("cancel")}</Button>
      <Button variant="primary" disabled={!way || busy} onclick={leave}>{t(way?.how === "web" ? "unsubscribe.web.confirm" : "unsubscribe")}</Button>
    </div>
  </dialog>
{/if}

{#if clearing}
  {@const { emails, archive, trash, row } = clearing}
  <dialog aria-labelledby="clear-title" {@attach (dialog: HTMLDialogElement) => dialog.showModal()} onclose={() => (clearing = null)}>
    <h2 id="clear-title">{t("clear.title", { sender: nameOf(row) })}</h2>
    {#if emails}<p>{emails.length ? t("clear.count", { count: emails.length }) : t("clear.none")}</p>{:else if !problem}<p class="muted" role="status">{t("asking")}</p>{/if}
    {#if problem}<p class="error" role="alert">{problem}</p>{/if}
    <div class="answers">
      <Button onclick={() => (clearing = null)}>{t("cancel")}</Button>
      {#if archive}<Button disabled={!emails?.length} onclick={() => clear("archive")}>{t("archive")}</Button>{/if}
      {#if trash}<Button variant="primary" disabled={!emails?.length} onclick={() => clear("trash")}>{t("delete")}</Button>{/if}
    </div>
  </dialog>
{/if}

{#if toast}
  <Toast>
    {toast.text}
    {#snippet action()}
      {#if toast?.run}
        <Button
          onclick={() => {
            const run = toast?.run;
            toast = null;
            void run?.();
          }}>{toast.label}</Button
        >
      {/if}
    {/snippet}
  </Toast>
{/if}

<style>
  main {
    height: 100vh;
    box-sizing: border-box;
    overflow: auto;
    padding: 18px max(20px, calc((100vw - 760px) / 2)) 60px;
  }
  h1 {
    margin: 0 0 12px;
    font-size: 19px;
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 8px;
    border-bottom: 1px solid var(--line);
  }
  li.current {
    border-radius: 8px;
    background: var(--hover);
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name,
  .second {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    font-weight: 600;
  }
  .second {
    font-size: 12px;
    color: var(--muted);
  }
  .second > span::before {
    content: "· ";
  }
  .second.ignores {
    color: #c0392b;
    white-space: normal;
  }
  .skeleton {
    padding: 22px 8px;
    border-bottom: 1px solid var(--line);
  }
  .skeleton i {
    display: block;
    height: 11px;
    border-radius: 6px;
    background: var(--hover);
    animation: pulse 1.2s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .skeleton i {
      animation: none;
    }
  }
  dialog {
    max-width: 420px;
    padding: 20px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper);
    color: var(--ink);
    box-shadow: var(--shadow);
    overflow-wrap: anywhere;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.25);
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  .answers {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .muted {
    color: var(--muted);
  }
  .error {
    color: #c0392b;
  }
</style>
