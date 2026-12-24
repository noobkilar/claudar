// What the addons put in the session footer, before Claudar's own chips.
const TONES = ['neutral', 'ok', 'warn', 'danger', 'info', 'accent'];
const chipOf = (c) => ({ text: String(c?.text ?? ''), title: String(c?.title ?? ''), tone: TONES.includes(c?.tone) ? c.tone : 'warn' });
const listOf = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

// `hasLine` holds as soon as an addon that is on can speak for the layer, even with nothing to say.
export function footerOf(addons, isOn) {
  const speaking = (addons ?? []).filter((a) => a.sessionLine && isOn(a.key));
  const lines = speaking.map((a) => a.sessionLine()).filter(Boolean);
  return {
    hasLine: speaking.length > 0,
    chips: lines.flatMap((l) => listOf(l.chips).map(chipOf)).filter((c) => c.text),
    actions: lines.flatMap((l) => listOf(l.actions)),
    below: lines.map((l) => l.below).filter(Boolean),
    holdsRelaunch: lines.some((l) => l.holdsRelaunch === true),
  };
}

export const isNoticeCovered = (addons, isOn, text) => (addons ?? []).some((a) => a.coversNotice && isOn(a.key) && a.coversNotice(text) === true);
