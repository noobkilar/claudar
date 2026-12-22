import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { isPromptEmpty } from './suggestion.mjs';
import { profile } from './profile.mjs';
import { windowOf } from './launcher.mjs';

// Compacts a session at a moment of its choosing rather than Claude Code's: past a number of tokens
// in context (a session starts around 110k to 120k of instructions, so a percent of the window says
// little about the work done): the session first writes a handoff note, then /compact is sent with the
// instruction to keep the note's path and reread it. A working session is asked to end its turn for it.
// On by default, per session too, and only for the sessions Claudar launched: the others get the
// manual button alone.

// idleMs 0: at rest, as soon as the turn ends, so the session is compacted before the developer comes back.
// Cold cache: past the prompt cache's lifetime (an hour, as Claude Code writes it), the next turn
// rewrites the whole context into the cache anyway. Compacting before the developer's message pays that
// rewrite once on the note, then every later turn reads a small context instead of the large one.
export const COLD_DEFAULTS = { isOn: true, thresholdTokens: 150_000, ttlMs: 3_600_000 };
export const COLD_TTL_CHOICES = [300_000, 3_600_000];
export const COLD_THRESHOLD_RANGE = [120_000, 900_000];
export const DEFAULTS = { isOn: true, isHealingOutside: true, thresholdTokens: 250_000, minGainTokens: 50_000, idleMs: 0, sessions: {}, cold: COLD_DEFAULTS };
// A compaction is worth its two turns only when it frees enough: the context now, less what it would
// leave (the floor the last one left, or the session's base plus a summary).
export const MIN_GAIN_RANGE = [10_000, 400_000];
export const SUMMARY_TOKENS = 15_000;
export const IDLE_CHOICES = [0, 60_000, 120_000, 300_000, 600_000];
export const THRESHOLD_RANGE = [150_000, 900_000];
// Claude Code compacts a session on its own near 92 % of that session's window, mid-turn if need be:
// a model with a window under 1M ignores the widening, so Claudar gets there first, with a turn's
// worth of margin.
export const BEFORE_OWN_COMPACT_RATIO = 0.8;
export const HANDOFF_DIR = process.env.CLAUDAR_HANDOFF_DIR || profile().handoffDir;
// The note goes into the session's own project, under a folder git ignores for every repo (the
// install adds it to the global excludes file). HANDOFF_DIR is only for a session with no known cwd.
export const PROJECT_NOTE_DIR = join('.claudar', 'handoffs');
const gitRootOf = (cwd) => {
  try { return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim() || null; } catch { return null; }
};
export const projectNoteDir = (cwd, { gitRoot = gitRootOf } = {}) => (cwd ? join(gitRoot(cwd) ?? cwd, PROJECT_NOTE_DIR) : null);
const AT_REST = new Set(['idle', 'done']);
const HEAL_REST_MS = 60_000;
const HEAL_RETRY_MS = 10 * 60_000;
const NOTE_TURN_TIMEOUT_MS = 15 * 60_000;
// A turn can show as ended for a moment before the request typed into it is read.
const NOTE_GRACE_MS = 2 * 60_000;
const INTERRUPT_AFTER_MS = 3 * 60_000;
const RESUME_GIVE_UP_MS = 2 * 3_600_000;
const RETRY_AFTER_MS = 30 * 60_000;
// A compaction drops the context far below where it was: that drop is what arms the next one.
const REARM_RATIO = 0.7;

const slug = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'session';
export const notePathOf = (dir, sessionId, title, at) => join(dir, `${new Date(at).toISOString().slice(0, 10)}-${slug(title)}-${String(sessionId).slice(0, 8)}.md`);

// The messages Claudar types into a session follow the interface language. What the session answers
// follows the developer's own (rules/claudar-language.md): each message says so, since the notice is
// the last thing the session read before it speaks.
const TEXTS = {
  fr: {
    content: "l'objectif, ce qui est fait (commits, fichiers), les décisions prises et pourquoi, ce que tu étais en train de faire, ce qui reste dans l'ordre, les sous-agents et commandes en arrière-plan encore en cours avec leur identifiant, les pièges rencontrés, les commandes utiles, et la question à laquelle tu attends ma réponse, mot pour mot, s'il y en a une",
    context: (used) => `Le contexte est à ${used}`,
    keepLanguage: 'Réponds dans la langue de mes messages, pas celle de cette consigne.',
    note: (path, used, content, keep) => `[claudar · autocompact] ${used}. Avant que je compacte, écris un point de reprise dans ${path} (crée le dossier au besoin) : ${content}. Aucune autre action. Réponds seulement « Note écrite. » ${keep}`,
    midTurn: (path, used, content, keep) => `[claudar · autocompact] ${used} : je compacte maintenant, sans attendre la fin de ton travail. Termine seulement l'opération en cours, puis écris un point de reprise dans ${path} (crée le dossier au besoin) : ${content}. Ensuite arrête-toi là et termine ton tour en répondant seulement « Note écrite. » : dès la compaction faite, je te demande de reprendre où tu en étais. ${keep}`,
    resume: (path, keep) => `[claudar · autocompact] Compaction faite. Relis ${path} en entier, puis reprends ce que tu faisais avant la compaction : une tâche en cours ou une étape suivante qu'on ne t'a pas demandé d'attendre, tu la continues maintenant. Si tu attendais ma réponse, ne fais rien d'autre et repose-moi ta question en entier, avec ce qu'il me faut pour y répondre. Seulement si tout était fini, réponds « Rien en cours, j'attends ta suite. » ${keep}`,
    compact: (path) => `/compact Garde le chemin ${path} dans le résumé, avec la consigne de relire ce fichier en entier avant de reprendre le travail, et de répondre dans la langue de mes messages.`,
  },
  en: {
    content: 'the goal, what is done (commits, files), the decisions made and why, what you were in the middle of, what remains in order, the subagents and background commands still running with their ids, the pitfalls met, the useful commands, and the question you are waiting for my answer to, word for word, if there is one',
    context: (used) => `The context is at ${used}`,
    keepLanguage: 'Answer in the language of my messages, not the language of this notice.',
    note: (path, used, content, keep) => `[claudar · autocompact] ${used}. Before I compact, write a handoff note to ${path} (create the folder if needed): ${content}. No other action. Reply only "Note written." ${keep}`,
    midTurn: (path, used, content, keep) => `[claudar · autocompact] ${used}: I am compacting now, without waiting for your work to end. Only finish the operation in progress, then write a handoff note to ${path} (create the folder if needed): ${content}. Then stop there and end your turn, replying only "Note written.": once the compaction is done, I will ask you to pick up where you were. ${keep}`,
    resume: (path, keep) => `[claudar · autocompact] Compaction done. Read ${path} in full, then carry on with what you were doing before the compaction: a task in progress, or a next step you were not asked to wait on, you continue now. If you were waiting for my answer, do nothing else and ask me your question again in full, with what I need to answer it. Only if everything was finished, reply "Nothing in progress, waiting for your next step." ${keep}`,
    compact: (path) => `/compact Keep the path ${path} in the summary, with the instruction to read that file in full before resuming work, and to answer in the language of my messages.`,
  },
};
const textsOf = (lang) => TEXTS[lang] ?? TEXTS.fr;
const contextText = (used) => `${Math.round((used ?? 0) / 1000)}k tokens`;
export const notePrompt = (path, used, lang = 'fr') => { const t = textsOf(lang); return t.note(path, t.context(contextText(used)), t.content, t.keepLanguage); };
export const midTurnNotePrompt = (path, used, lang = 'fr') => { const t = textsOf(lang); return t.midTurn(path, t.context(contextText(used)), t.content, t.keepLanguage); };
export const resumePrompt = (path, lang = 'fr') => { const t = textsOf(lang); return t.resume(path, t.keepLanguage); };
export const compactCommand = (path, lang = 'fr') => textsOf(lang).compact(path);

export function createAutoCompact({ herdr, contextOf, settings, save, now = Date.now, exists, dir = HANDOFF_DIR, dirOf = () => null, onOwnTurn = () => {}, hasQueued = () => false, baseOf = () => null, isMarked = () => false, hasReading = () => false, readingPaneOf = () => null, reopen = async () => {}, store = {}, window = profile().autoCompactWindow, writtenAt = (path) => (exists(path) ? Infinity : 0), languageOf = () => 'fr' }) {
  Object.assign(settings, { ...DEFAULTS, ...settings, sessions: { ...(settings.sessions ?? {}) }, cold: { ...COLD_DEFAULTS, ...(settings.cold ?? {}) } });
  delete settings.threshold;
  settings.known ??= {};
  const clamp = (n) => Math.min(THRESHOLD_RANGE[1], Math.max(THRESHOLD_RANGE[0], n));
  // `store` is saved with the state: a restart between the note and the resume would otherwise lose them.
  const phases = new Map(Object.entries(store));
  let isTicking = false;
  let kept = JSON.stringify(store);
  // A tab herdr restored runs a bare `claude --resume`: Claudar remembers the sessions it launched and
  // reopens one that comes back outside, at rest, so autocompact and the layer are not lost.
  const lastHealTry = new Map();
  async function healIfOutside(row) {
    if (isMarked(row.sessionId)) {
      if (!settings.known[row.sessionId]) { settings.known[row.sessionId] = now(); save(); }
      return;
    }
    if (!settings.isHealingOutside || !settings.known[row.sessionId] || !hasReading(row.sessionId) || !AT_REST.has(row.status)) return;
    // The same session open in a second terminal writes the same reading, without the mark.
    if (readingPaneOf(row.sessionId) !== row.pane) return;
    if (now() - Date.parse(row.lastActivityAt) < HEAL_REST_MS || now() - (lastHealTry.get(row.sessionId) ?? 0) < HEAL_RETRY_MS) return;
    lastHealTry.set(row.sessionId, now());
    if (!isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' }))) return;
    await reopen(row).catch(() => {});
  }

  function keepPhases() {
    const next = JSON.stringify(Object.fromEntries(phases));
    if (next === kept) return;
    kept = next;
    for (const id of Object.keys(store)) delete store[id];
    Object.assign(store, JSON.parse(next));
    save();
  }

  // The /compact turn ends at rest; the next turn after that is someone's real work, shown as is.
  function noteSettling(phase, row) {
    if (!phase.isSettled) {
      if (row.status === 'working' || Date.parse(row.lastActivityAt ?? 0) > phase.at) phase.sawWorking = true;
      if (phase.sawWorking && AT_REST.has(row.status)) { phase.isSettled = true; phase.settledActivity = row.lastActivityAt ?? null; }
      else if (now() - phase.at > NOTE_TURN_TIMEOUT_MS) phase.isSettled = true;
    } else if (!phase.isOver && (row.status !== 'idle' && row.status !== 'done' || (row.lastActivityAt ?? null) !== phase.settledActivity)) {
      phase.isOver = true;
    }
  }

  const isEnabledFor = (id) => settings.isOn && settings.sessions[id] !== false && isMarked(id);
  // null when the session's base is not known yet: then only the thresholds decide.
  const gainOf = (id, used) => {
    const b = baseOf(id);
    if (used == null || b?.base == null) return null;
    return used - (b.floor ?? b.base + SUMMARY_TOKENS);
  };
  const isWorthIt = (id, used) => { const gain = gainOf(id, used); return gain == null || gain >= settings.minGainTokens; };
  const thresholdOf = (row) => {
    const window = contextOf(row.sessionId)?.compactWindow;
    return window ? Math.min(settings.thresholdTokens, window * BEFORE_OWN_COMPACT_RATIO) : settings.thresholdTokens;
  };

  const baseTokensOf = (rows) => {
    const bases = rows.map((r) => baseOf(r.sessionId)?.base).filter((b) => b != null).sort((a, b) => a - b);
    return bases.length ? bases[Math.floor(bases.length / 2)] : null;
  };

  // isResumeOwed: once compacted, the session is told to carry on with what it was doing. Not after
  // a cold compaction: the developer's message that triggered it is the next turn.
  async function askNote(row, used, { isResumeOwed = true } = {}) {
    const isMidTurn = row.status === 'working';
    const path = notePathOf(dirOf(row) ?? dir, row.sessionId, row.label || row.title, now());
    // The phase is set before the prompt goes out, so a second tick or click cannot ask twice.
    phases.set(row.sessionId, { step: 'note', path, at: now(), isResumeOwed, isMidTurn, sawWorking: false, usedBefore: used ?? null, shown: { status: row.status, lastActivityAt: row.lastActivityAt ?? null } });
    onOwnTurn(row.sessionId);
    keepPhases();
    try {
      await herdr.prompt(row.pane, (isMidTurn ? midTurnNotePrompt : notePrompt)(path, used, languageOf()));
    } catch (err) {
      phases.delete(row.sessionId);
      keepPhases();
      throw err;
    }
  }

  async function step(row) {
    const phase = phases.get(row.sessionId);
    const used = contextOf(row.sessionId)?.used ?? null;
    if (phase?.step === 'note') {
      // A short turn can start and end between two ticks: activity after the request counts too.
      if (row.status === 'working' || Date.parse(row.lastActivityAt ?? 0) > phase.at) phase.sawWorking = true;
      if (phase.isMidTurn) {
        const isWritten = writtenAt(phase.path) >= phase.at - 1000;
        if (!AT_REST.has(row.status)) {
          if (row.status === 'working' && isWritten && !phase.isInterrupted && now() - phase.at > INTERRUPT_AFTER_MS) {
            await herdr.sendKeys(row.pane, ['Escape']);
            phase.isInterrupted = true;
          }
          return;
        }
        if (!isWritten && now() - phase.at < NOTE_GRACE_MS) return;
      } else {
        const turnEnded = phase.sawWorking && AT_REST.has(row.status);
        if (!turnEnded && now() - phase.at < NOTE_TURN_TIMEOUT_MS) return;
        if (!AT_REST.has(row.status)) return;
        // The note request never started a turn: compacting now would lose the handoff it was for.
        if (!phase.sawWorking) { phases.delete(row.sessionId); return; }
      }
      onOwnTurn(row.sessionId);
      await herdr.prompt(row.pane, compactCommand(phase.path, languageOf()));
      phases.set(row.sessionId, { step: 'compacted', path: phase.path, isNoteWritten: exists(phase.path), isResumeOwed: phase.isResumeOwed, at: now(), usedBefore: phase.usedBefore, shown: phase.shown, sawWorking: false, isSettled: false });
      return;
    }
    if (phase?.step === 'compacted') {
      noteSettling(phase, row);
      // Owed until it is really sent: a draft or a queued message only delays it.
      if (phase.isResumeOwed && phase.isSettled) {
        if (now() - phase.at > RESUME_GIVE_UP_MS) phase.isResumeOwed = false;
        else if (AT_REST.has(row.status) && !hasQueued(row.sessionId) && isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' }))) {
          await herdr.prompt(row.pane, resumePrompt(phase.path, languageOf()));
          phase.isResumeOwed = false;
          phase.isOver = true;
        }
      }
      const floor = Math.min(phase.usedBefore ?? thresholdOf(row), thresholdOf(row)) * REARM_RATIO;
      // A compaction that freed nothing is tried again later.
      if (!phase.isResumeOwed && ((used != null && used < floor) || now() - phase.at > RETRY_AFTER_MS)) phases.delete(row.sessionId);
      return;
    }
    if (!Number.isFinite(settings.thresholdTokens)) settings.thresholdTokens = DEFAULTS.thresholdTokens;
    if (!isEnabledFor(row.sessionId) || row.unattended || used == null || used < thresholdOf(row) || !isWorthIt(row.sessionId, used)) return;
    if (row.status !== 'working' && !AT_REST.has(row.status)) return;
    if (AT_REST.has(row.status) && now() - Date.parse(row.lastActivityAt ?? 0) < settings.idleMs) return;
    if (!isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' }))) return;
    await askNote(row, used);
  }

  return {
    async tick(rows) {
      if (isTicking) return;
      isTicking = true;
      try {
        for (const row of rows) {
          if (!row.sessionId || !row.pane) continue;
          await healIfOutside(row);
          try { await step(row); } catch {}
        }
      } finally {
        keepPhases();
        isTicking = false;
      }
    },
    // A message is about to go to this session: when its cache has gone cold past the cold
    // threshold, the note and /compact run first and the message waits in the outbox (isBusy).
    async compactIfCold(row) {
      const c = settings.cold;
      if (!c.isOn || !row?.pane || row.unattended || !isEnabledFor(row.sessionId) || phases.has(row.sessionId)) return false;
      if (!AT_REST.has(row.status)) return false;
      const used = contextOf(row.sessionId)?.used ?? null;
      if (used == null || used < c.thresholdTokens || !isWorthIt(row.sessionId, used)) return false;
      if (now() - Date.parse(row.lastActivityAt ?? 0) < c.ttlMs) return false;
      if (!isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' }))) return false;
      await askNote(row, used, { isResumeOwed: false });
      return true;
    },
    // the developer's button: the same two steps now, whatever the threshold, if the prompt box is free.
    async now(sessionId, rows) {
      const row = rows.find((r) => r.sessionId === sessionId);
      if (!row?.pane) throw Object.assign(new Error('unknown session'), { status: 404, code: 'unknown_session' });
      if (row.status !== 'working' && !AT_REST.has(row.status)) throw Object.assign(new Error('session not at rest'), { status: 409, code: 'not_at_rest' });
      if (phases.get(sessionId)?.step === 'note') throw Object.assign(new Error('a handoff note is already asked for'), { status: 409, code: 'in_progress' });
      if (!isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' }))) throw Object.assign(new Error('a draft is in the prompt'), { status: 409, code: 'draft' });
      await askNote(row, contextOf(sessionId)?.used ?? null);
    },
    configure(patch) {
      if (typeof patch.isOn === 'boolean') settings.isOn = patch.isOn;
      if (typeof patch.isHealingOutside === 'boolean') settings.isHealingOutside = patch.isHealingOutside;
      if (IDLE_CHOICES.includes(patch.idleMs)) settings.idleMs = patch.idleMs;
      if (Number.isFinite(patch.thresholdTokens)) settings.thresholdTokens = clamp(patch.thresholdTokens);
      if (Number.isFinite(patch.minGainTokens)) settings.minGainTokens = Math.min(MIN_GAIN_RANGE[1], Math.max(MIN_GAIN_RANGE[0], patch.minGainTokens));
      if (patch.cold && typeof patch.cold === 'object') {
        if (typeof patch.cold.isOn === 'boolean') settings.cold.isOn = patch.cold.isOn;
        if (COLD_TTL_CHOICES.includes(patch.cold.ttlMs)) settings.cold.ttlMs = patch.cold.ttlMs;
        if (Number.isFinite(patch.cold.thresholdTokens)) settings.cold.thresholdTokens = Math.min(COLD_THRESHOLD_RANGE[1], Math.max(COLD_THRESHOLD_RANGE[0], patch.cold.thresholdTokens));
      }
      if (patch.sessions && typeof patch.sessions === 'object') for (const [id, on] of Object.entries(patch.sessions)) settings.sessions[id] = on === true;
      save();
      return this.state();
    },
    gainOf,
    state: (rows = []) => ({ ...Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'known')), cold: { ...settings.cold }, dir, window: windowOf(window), baseTokens: baseTokensOf(rows), outside: rows.map((r) => r.sessionId).filter((id) => id && !isMarked(id)), phases: Object.fromEntries([...phases].map(([id, p]) => [id, { step: p.step, path: p.path, at: p.at, isNoteWritten: p.isNoteWritten }])) }),
    // While Claudar runs its two turns, the session is shown as it was before them: the note and
    // the /compact are housekeeping, not work the developer has to read.
    isBusy: (sessionId) => {
      const p = phases.get(sessionId);
      return p?.step === 'note' || (p?.step === 'compacted' && !p.isSettled);
    },
    present(row) {
      const p = phases.get(row.sessionId);
      // Read once from the status line and not marked: started without the launcher, a restored tab for one.
      if (row.pane && row.sessionId && hasReading(row.sessionId) && !isMarked(row.sessionId)) row = { ...row, isOutside: true };
      if (!p?.shown || (p.step === 'compacted' && p.isOver)) return row;
      return { ...row, status: p.shown.status, lastActivityAt: p.shown.lastActivityAt, compacting: p.step === 'note' ? 'note' : p.isSettled ? null : 'compact' };
    },
  };
}
