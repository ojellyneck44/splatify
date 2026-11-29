// When the Mac should stay awake and take splats. Pure, so it can be tested.
// Plugged in: always awake (unless hot, then it stays awake but takes no new jobs).
// On battery: awake and working only while the battery is at least 50%, it isn't hot, and someone used it
// in the last 3 hours (a closed lid counts as not in use). Otherwise it sleeps and splats wait in line.
export const BATTERY_MIN = 50;
export const IDLE_MAX_S = 3 * 3600;

export function decide({ power, battery, hot, idleS }) {
  if (power === 'ac') return { awake: true, accepting: !hot, reason: hot ? 'cooling' : '' };
  const charged = battery >= BATTERY_MIN, recent = idleS < IDLE_MAX_S;
  const awake = charged && recent && !hot; // hot on battery: let it sleep and cool down
  return { awake, accepting: awake, reason: hot ? 'cooling' : !charged ? 'low-battery' : !recent ? 'resting' : '' };
}
