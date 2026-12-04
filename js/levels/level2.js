// level2.js — "Cuckoo Hour". Layout, nodes and hazards come in later phases.
// Introduces the unsynchronised cuckoo weights.

import { LEVEL_TUNING } from '../config.js';

export default {
  id: 2,
  name: 'Cuckoo Hour',
  tag: 'Hard',
  get timeLimit() { return LEVEL_TUNING[2].TIME_LIMIT; },
  get elixirsRequired() { return LEVEL_TUNING[2].ELIXIRS_REQUIRED; },
};
