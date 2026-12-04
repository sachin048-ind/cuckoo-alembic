// level1.js — "The Quiet Attic". Layout, nodes and hazards come in later phases.

import { LEVEL_TUNING } from '../config.js';

export default {
  id: 1,
  name: 'The Quiet Attic',
  tag: 'Tutorial',
  get timeLimit() { return LEVEL_TUNING[1].TIME_LIMIT; },
  get elixirsRequired() { return LEVEL_TUNING[1].ELIXIRS_REQUIRED; },
};
