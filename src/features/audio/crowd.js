// Crowd ambience, like HaxBall's: while a game is on, the crowd loop plays as a quiet murmur, gets
// louder as the ball gets near a goal and cheers for a goal. These functions turn the game state
// into the loop's level (0-1, times the crowd volume); soundEngine.js plays it.

export const CROWD_IDLE = 0.15; // ball far from the goals, or the game paused
export const CROWD_NEAR = 0.6; // ball on a goal line
export const CROWD_GOAL = 1; // right after a goal
// How far from a goal the crowd starts reacting, in stadium widths (stadium.width is half the
// field's width: 420 on the classic map, so ~210 map units there).
const REACH = 0.5;
const MIN_REACH = 100;
// Time constants (seconds) of the level getting louder and calming down.
export const CROWD_RISE = 0.4;
export const CROWD_FALL = 1.5;

export function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const along = lengthSq > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq)) : 0;
  return Math.hypot(p.x - (a.x + along * dx), p.y - (a.y + along * dy));
}

// The level the crowd heads to for a game state (null when no game is on: silence).
export function crowdTarget(gameState) {
  if (!gameState) return 0;
  // Set to 150 ticks (2.5 s) when a goal is scored, while the ball is still in the net.
  if (gameState.goalTickCounter > 0) return CROWD_GOAL;
  if (gameState.pauseGameTickCounter > 0) return CROWD_IDLE;
  const ball = gameState.physicsState?.discs?.[0]?.pos;
  const stadium = gameState.stadium;
  const goals = stadium?.goals;
  if (!ball || !goals?.length) return CROWD_IDLE;
  const reach = Math.max(MIN_REACH, (Number(stadium.width) || 420) * REACH);
  let near = 0;
  for (const goal of goals) {
    if (!goal?.p0 || !goal?.p1) continue;
    near = Math.max(near, 1 - distanceToSegment(ball, goal.p0, goal.p1) / reach);
  }
  // Squared: the murmur barely changes in midfield and swells close to the goal.
  return CROWD_IDLE + (CROWD_NEAR - CROWD_IDLE) * near * near;
}

// The level after `seconds` heading from `level` to `target`, smoothly (exponentially).
export function stepCrowd(level, target, seconds) {
  if (!(seconds > 0)) return level;
  const tau = target > level ? CROWD_RISE : CROWD_FALL;
  return target + (level - target) * Math.exp(-seconds / tau);
}
