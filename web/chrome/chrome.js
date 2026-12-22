// Claudar's page chrome: a segmented Sombre/Clair pill, and a floating ⚑ bubble opening a panel with
// three tabs — Signaler, Déjà connus, Signalements — with a count on the bubble.
//
// « Créer le ticket » appears only when the board passes `createTicket`: a page with no
// Atlassian grant would otherwise show a button that cannot work. Without it the panel keeps
// the one action, « Noter ».
//
// The page supplies what only it can know: the element its header keeps for the pill, where
// it is, how to save a report, how to list them, and optionally what is already known. The
// pre-paint theme line is not here and cannot be — it has to run before the stylesheet,
// inline in the head. It reads the same key.

const THEME_KEY = "claudar-theme";

/** The kinds a report can be, when the board names none of its own. */
const REPORT_KINDS = [
  ["page", "Défaut de cette page"],
  ["gabarit", "Amélioration du gabarit"],
];

function mountChrome(options) {
  const {
    key = THEME_KEY,
    // localStorage by default. A set of pages served on several ports is several origins, so
    // localStorage would stop the choice at whichever one set it; those pass a cookie adapter.
    storage = {
      read: () => {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      },
      write: (value) => {
        try {
          localStorage.setItem(key, value);
        } catch {
          // Refusing to remember the choice is not a reason to refuse it for this page.
        }
      },
    },
    themeHost,
    where,
    kinds = REPORT_KINDS,
    // The selects the board puts under the description: the banc d'essai asks who is
    // reporting and which case. What they are is board-specific, that there are some is not.
    // [{ id, label, options: () => [[value, label]] }]
    context = [],
    save,
    createTicket = null,
    list = () => [],
    remove = null,
    knownIssues = null,
    onChange = () => {},
  } = options;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /* ---------------------------------------------------------------- the theme */

  // The pill goes where the page keeps room for it, in its own header. A page that names no
  // host gets it appended to <body>, which is wrong-looking on purpose: a control nobody
  // placed should be noticed, not hidden in a corner.
  const pill = el("div", "themesel");
  pill.setAttribute("role", "group");
  pill.setAttribute("aria-label", "Thème");
  const dark = el("button", null, "Sombre");
  const light = el("button", null, "Clair");
  dark.type = light.type = "button";
  pill.append(dark, light);

  const applyTheme = (t) => {
    document.documentElement.setAttribute("data-theme", t);
    storage.write(t);
    dark.setAttribute("aria-pressed", String(t === "dark"));
    light.setAttribute("aria-pressed", String(t === "light"));
  };

  applyTheme(storage.read() === "light" ? "light" : "dark");
  dark.addEventListener("click", () => applyTheme("dark"));
  light.addEventListener("click", () => applyTheme("light"));

  /* ------------------------------------------------------------- the reporter */

  const bubble = el("button", "bubble");
  bubble.type = "button";
  bubble.setAttribute("aria-label", "Signaler un défaut");
  const ico = el("span", null, "⚑");
  ico.setAttribute("aria-hidden", "true");
  const count = el("span", "bubble-n");
  count.hidden = true;
  bubble.append(ico, count);

  const panel = el("div", "bubblepanel");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Signalement");

  const tabs = el("div", "bp-tabs");
  tabs.setAttribute("role", "tablist");
  const TABS = [
    ["report", "Signaler"],
    ...(knownIssues ? [["known", "Déjà connus"]] : []),
    ["list", "Signalements"],
  ];
  const tabButtons = {};
  const bodies = {};
  for (const [name, label] of TABS) {
    const b = el("button", null, label);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => showTab(name));
    tabButtons[name] = b;
    tabs.append(b);
    const body = el("div", "bp-body");
    bodies[name] = body;
  }
  const close = el("button", "bp-x", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Fermer");
  const top = el("div", "bp-top");
  top.append(tabs, close);
  panel.append(top, ...Object.values(bodies));

  // Signaler
  const lead = el("p", "bp-lead");
  lead.append(
    (() => {
      const b = el("b", null, knownIssues
        ? "Avant d'ouvrir quoi que ce soit, regarde l'onglet « Déjà connus »."
        : "Dis ce qui est faux, pas ce qu'il faudrait faire.");
      return b;
    })(),
    document.createTextNode(knownIssues
      ? " Un doublon coûte plus cher qu'un signalement de moins."
      : " Le geste, l'attendu, l'observé : c'est ce qu'un correctif demande."),
  );
  const kind = el("select");
  for (const [value, label] of kinds) {
    const o = el("option", null, label);
    o.value = value;
    kind.append(o);
  }
  const title = el("input");
  title.type = "text";
  title.placeholder = "Une ligne : ce qui ne va pas";
  title.autocomplete = "off";
  const text = el("textarea");
  text.rows = 4;
  text.placeholder = "Ce qui a été mesuré : le geste, l'attendu, l'observé…";
  const spot = el("p", "bp-lead");

  const selects = context.map((field) => {
    const select = el("select");
    select.setAttribute("aria-label", field.label);
    return { field, select };
  });
  const contextRow = el("div", "bp-row");
  for (const { select } of selects) contextRow.append(select);

  /** Refilled every time the panel opens: a board's people and items move under it. */
  const fillContext = () => {
    for (const { field, select } of selects) {
      const chosen = select.value;
      select.replaceChildren();
      const none = el("option", null, field.label);
      none.value = "";
      select.append(none);
      for (const [value, label] of field.options() ?? []) {
        const option = el("option", null, label);
        option.value = value;
        select.append(option);
      }
      if (chosen) select.value = chosen;
    }
  };

  const ticket = el("button", "bp-btn", "Créer le ticket");
  ticket.type = "button";
  const send = el("button", createTicket ? "bp-btn bp-ghost" : "bp-btn", createTicket ? "Noter sans ticket" : "Noter");
  send.type = "button";
  const actions = el("div", "bp-row");
  actions.style.marginTop = "8px";
  if (createTicket) actions.append(ticket, send);
  else actions.append(send);
  const state = el("p", "bp-state");
  state.setAttribute("role", "status");
  bodies.report.append(lead, kind, title, text, spot);
  if (selects.length) bodies.report.append(contextRow);
  bodies.report.append(actions, state);

  // Signalements
  const items = el("ul", "bp-list");
  bodies.list.append(items);

  const esc = (s) => String(s ?? "");

  function renderCount() {
    const n = list().length;
    count.hidden = n === 0;
    count.textContent = String(n);
  }

  function renderList() {
    items.replaceChildren();
    const rows = list();
    if (!rows.length) {
      const empty = el("li", "bp-lead", "Aucun signalement.");
      empty.style.border = "0";
      items.append(empty);
      return;
    }
    for (const r of rows) {
      const li = el("li");
      if (remove) {
        const rm = el("button", "rm", "×");
        rm.type = "button";
        rm.setAttribute("aria-label", `Retirer ${esc(r.title) || "ce signalement"}`);
        rm.addEventListener("click", async () => {
          rm.disabled = true;
          try {
            await remove(r.id);
          } catch (err) {
            state.textContent = String(err?.message ?? err);
            state.className = "bp-state bad";
            rm.disabled = false;
          }
        });
        li.append(rm);
      }
      li.append(el("b", null, esc(r.title) || "(sans titre)"));
      if (r.text) {
        li.append(el("br"), document.createTextNode(esc(r.text)));
      }
      const meta = [r.kind, r.where, r.at ? new Date(r.at).toLocaleDateString("fr-CA") : null]
        .filter(Boolean)
        .join(" · ");
      li.append(el("span", "meta", meta));
      items.append(li);
    }
  }

  function renderKnown() {
    const box = bodies.known;
    if (!box) return;
    box.replaceChildren();
    const rows = knownIssues() ?? [];
    const head = el("p", "bp-lead");
    head.append(
      el("b", null, "Ce qui est déjà su."),
      document.createTextNode(" Un défaut déjà listé ici ne se signale pas."),
    );
    box.append(head);
    if (!rows.length) {
      box.append(el("p", "bp-lead", "Rien de connu pour l'instant."));
      return;
    }
    for (const b of rows) {
      const row = el("div", "bugrow");
      const k = el("span", "bugkey");
      if (b.url && b.key) {
        const a = el("a", null, b.key);
        a.href = b.url;
        a.target = "_blank";
        a.rel = "noopener";
        k.append(a);
      } else {
        k.textContent = b.key || "—";
      }
      const what = el("span", null, esc(b.title));
      if (b.state) what.append(el("span", "bugstate", esc(b.state)));
      row.append(k, what);
      if (b.where) row.append(el("span", "bugwhere", esc(b.where)));
      box.append(row);
    }
  }

  function showTab(name) {
    for (const [n] of TABS) {
      tabButtons[n].setAttribute("aria-selected", String(n === name));
      bodies[n].hidden = n !== name;
    }
    if (name === "known") renderKnown();
    if (name === "list") renderList();
  }

  bubble.addEventListener("click", () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    if (!opening) return;
    title.value = "";
    text.value = "";
    state.textContent = "";
    state.className = "bp-state";
    send.disabled = false;
    spot.textContent = where();
    fillContext();
    showTab("report");
    title.focus();
  });
  close.addEventListener("click", () => (panel.hidden = true));

  /**
   * Both buttons write the report; the ticket one opens a Jira first and files its key with it.
   * In that order on purpose: a ticket created and then lost because the write failed is worse
   * than a report with no ticket, which anyone can see and act on.
   */
  async function file(withTicket) {
    const line = title.value.trim();
    if (!line) return title.focus();
    ticket.disabled = send.disabled = true;
    state.className = "bp-state";
    state.textContent = withTicket ? "Création du ticket…" : "Envoi…";
    const report = {
      title: line,
      text: text.value.trim(),
      kind: kind.value,
      where: where(),
      at: new Date().toISOString(),
      ...Object.fromEntries(selects.filter(({ select }) => select.value).map(({ field, select }) => [field.id, select.value])),
    };
    try {
      if (withTicket) report.ticket = await createTicket(report);
      state.textContent = "Enregistrement…";
      await save(report);
      title.value = "";
      text.value = "";
      state.textContent = report.ticket ? `Noté, ticket ${report.ticket}.` : "Noté.";
      refresh();
      onChange();
    } catch (err) {
      state.className = "bp-state bad";
      // A ticket that exists while the write failed has to be named, or it is created twice.
      state.textContent = report.ticket
        ? `${report.ticket} est créé, mais le signalement n'a pas pu être enregistré : ${err?.message ?? err}`
        : String(err?.message ?? err);
    } finally {
      ticket.disabled = send.disabled = false;
    }
  }

  ticket.addEventListener("click", () => file(true));
  send.addEventListener("click", () => file(false));

  /** Call after the board's own store changes, so the count and the list follow. */
  function refresh() {
    renderCount();
    if (!panel.hidden && !bodies.list.hidden) renderList();
  }

  showTab("report");
  renderCount();
  (themeHost ?? document.body).append(pill);
  document.body.append(bubble, panel);
  // `pill` comes back so a page that rebuilds its header can put it back: appending an
  // existing node moves it, so re-placing costs nothing and loses no listener.
  return { refresh, pill, setVariant: applyTheme };
}
