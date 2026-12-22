import { createMrState } from './mrstate.mjs';
import { createGithubState } from './githubstate.mjs';

// A reference with no forge is a GitLab one.
export function createForgeState({ gitlab = createMrState(), github = createGithubState() } = {}) {
  const readerOf = (ref) => (ref?.forge === 'github' ? github : gitlab);
  return {
    of: (ref) => readerOf(ref).of(ref),
    ofBranch: (ref) => readerOf(ref).ofBranch(ref),
    review: (ref, options) => readerOf(ref).review(ref, options),
  };
}
