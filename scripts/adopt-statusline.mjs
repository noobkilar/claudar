import { createStatusbarSettings } from '../server/statusbar-settings.mjs';
import { defaultStateDir } from '../server/state.mjs';

// Exit 0: set now. 2: Claudar's already. 1: another one, kept.
const settings = createStatusbarSettings({ stateDir: defaultStateDir() });
process.exit(settings.state().isActive ? 2 : settings.adoptIfNone() ? 0 : 1);
