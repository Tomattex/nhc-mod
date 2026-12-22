// What the statistics dialog shows: the columns of the players table grouped in categories, the
// rows comparing both teams, how each value is written and which one is the best of a column.
// The stats themselves come from replayStats.js (summarize).
import { t } from "../../i18n/index.js";
import { FRAMES_PER_SECOND } from "./replayTimeline.js";

const dash = "-";
const whole = (v) => String(Math.round(v ?? 0));
const decimals = (v) => (v ?? 0).toFixed(2);
const percent = (v) => (v == null ? dash : `${Math.round(v * 100)}%`);

// "3:07" for 3 minutes and 7 seconds.
export function formatMinutes(minutes) {
  const seconds = Math.max(0, Math.round((minutes ?? 0) * 60));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatRating(rating) {
  return rating == null ? dash : rating.toFixed(1);
}

// CSS class of a rating badge, from red (bad) to blue (great).
export function ratingClass(rating) {
  if (rating == null) return "rating none";
  if (rating >= 8) return "rating great";
  if (rating >= 7) return "rating good";
  if (rating >= 6) return "rating fair";
  if (rating >= 5) return "rating poor";
  return "rating bad";
}

// The columns of the players table: header (and a longer name for the player page when the header
// is short), explanation (tooltip), the number it is sorted and compared by, how it is written, and
// whether less is better (those are never highlighted).
export function statColumns() {
  return {
    rating: { label: t("Rating"), title: t("Rating from 1 to 10: 6.0 plus what the player did, weighted by how much it decides a game, and the result"), value: (p) => p.rating, format: (p) => formatRating(p.rating) },
    minutes: { name: t("Minutes played"), label: t("Min"), title: t("Minutes played"), value: (p) => p.minutes, format: (p) => formatMinutes(p.minutes), plain: true },
    goals: { label: t("Goals"), title: t("Goals"), value: (p) => p.goals, format: (p) => whole(p.goals) },
    assists: { label: t("Assists"), title: t("Passes after which the receiver scored"), value: (p) => p.assists, format: (p) => whole(p.assists) },
    shots: { label: t("Shots"), title: t("Shots: kicks or pushes headed to the opponent goal"), value: (p) => p.shots, format: (p) => whole(p.shots) },
    shotsOnTarget: { name: t("Shots on target"), label: t("On target"), title: t("Shots on target: goals and saved shots"), value: (p) => p.shotsOnTarget, format: (p) => whole(p.shotsOnTarget) },
    xG: { name: t("Expected goals (xG)"), label: "xG", title: t("Expected goals: how likely each shot was to go in, from where it was taken and how much of the goal opponents covered"), value: (p) => p.xG, format: (p) => decimals(p.xG) },
    xGOT: { name: t("Expected goals on target (xGOT)"), label: "xGOT", title: t("Expected goals on target: how likely each shot on target was to go in once its path was known (placement, keeper position)"), value: (p) => p.xGOT, format: (p) => decimals(p.xGOT) },
    conversion: { name: t("Goal conversion"), label: t("Conv."), title: t("Goal conversion: goals per shot"), value: (p) => p.conversion, format: (p) => percent(p.conversion) },
    ownGoals: { label: t("Own goals"), title: t("Own goals"), value: (p) => p.ownGoals, format: (p) => whole(p.ownGoals), lowerBetter: true },
    passes: { name: t("Passes (completed/total)"), label: t("Passes"), title: t("Completed passes / passes"), value: (p) => p.passesCompleted, format: (p) => `${whole(p.passesCompleted)}/${whole(p.passes)}` },
    passAccuracy: { name: t("Pass completion"), label: t("Pass %"), title: t("Pass completion: share of passes that reached a teammate"), value: (p) => p.passAccuracy, format: (p) => percent(p.passAccuracy) },
    keyPasses: { label: t("Key passes"), title: t("Passes after which the receiver shot"), value: (p) => p.keyPasses, format: (p) => whole(p.keyPasses) },
    bigChancesCreated: { name: t("Big chances created"), label: "BCC", title: t("Big chances created: key passes for a shot of 0.3 xG or more"), value: (p) => p.bigChancesCreated, format: (p) => whole(p.bigChancesCreated) },
    xA: { name: t("Expected assists (xA)"), label: "xA", title: t("Expected assists: the xG of the shots the player's passes set up"), value: (p) => p.xA, format: (p) => decimals(p.xA) },
    touches: { label: t("Touches"), title: t("Plays with the ball: receiving, carrying and passing or shooting count as one, each dribble adds one"), value: (p) => p.touches, format: (p) => whole(p.touches) },
    possession: { name: t("Share of the team's possession"), label: t("Poss."), title: t("Share of the team's possession the player had the ball"), value: (p) => p.possession, format: (p) => percent(p.possession) },
    recoveries: { label: t("Recoveries"), title: t("Balls won back from the opponent or picked up loose"), value: (p) => p.recoveries, format: (p) => whole(p.recoveries) },
    interceptions: { label: t("Interceptions"), title: t("Opponent passes cut"), value: (p) => p.interceptions, format: (p) => whole(p.interceptions) },
    clearances: { label: t("Clearances"), title: t("Kicks away from the own goal from the own third"), value: (p) => p.clearances, format: (p) => whole(p.clearances) },
    blocks: { label: t("Blocks"), title: t("Opponent shots stopped on their way by a player who is not the keeper"), value: (p) => p.blocks, format: (p) => whole(p.blocks) },
    tackles: { label: t("Tackles"), title: t("Duels in which the player took the ball from an opponent"), value: (p) => p.tackles, format: (p) => whole(p.tackles) },
    saves: { label: t("Saves"), title: t("Shots on target stopped by the player as keeper"), value: (p) => p.saves, format: (p) => whole(p.saves) },
    xGOTSaved: { label: t("xGOT saved"), title: t("The xGOT of the shots the player saved: goals the keeper prevented"), value: (p) => p.xGOTSaved, format: (p) => decimals(p.xGOTSaved) },
    duels: { name: t("Duels (won/total)"), label: t("Duels"), title: t("Duels won / duels: fights for the ball with an opponent"), value: (p) => p.duelsWon, format: (p) => `${whole(p.duelsWon)}/${whole(p.duels)}` },
    duelShare: { name: t("Duels won"), label: t("Duels %"), title: t("Share of duels won"), value: (p) => p.duelShare, format: (p) => percent(p.duelShare) },
    dribbles: { label: t("Dribbles"), title: t("Opponents beaten while carrying the ball"), value: (p) => p.dribbles, format: (p) => whole(p.dribbles) },
    dribbledPast: { label: t("Dribbled past"), title: t("Times an opponent got past the player with the ball"), value: (p) => p.dribbledPast, format: (p) => whole(p.dribbledPast), lowerBetter: true },
  };
}

export function statCategories() {
  return [
    { id: "general", label: t("General"), columns: ["rating", "minutes", "goals", "assists", "xG", "xA", "touches", "possession"] },
    { id: "attack", label: t("Attack"), columns: ["goals", "shots", "shotsOnTarget", "xG", "xGOT", "conversion", "ownGoals"] },
    { id: "passing", label: t("Passing"), columns: ["passes", "passAccuracy", "keyPasses", "bigChancesCreated", "xA", "assists"] },
    { id: "defense", label: t("Defense"), columns: ["recoveries", "interceptions", "clearances", "blocks", "tackles", "dribbledPast"] },
    { id: "goalkeeping", label: t("Goalkeeping"), columns: ["saves", "xGOTSaved", "clearances", "blocks"] },
    { id: "duels", label: t("Duels & dribbles"), columns: ["duels", "duelShare", "tackles", "dribbles", "dribbledPast"] },
  ];
}

// The rows comparing both teams on the summary: label, value of a team, how it is written.
export function teamRows() {
  return [
    { label: t("Possession"), value: (s) => s.possession, format: (s) => percent(s.possession) },
    { label: t("Shots"), value: (s) => s.shots, format: (s) => whole(s.shots) },
    { label: t("Shots on target"), value: (s) => s.shotsOnTarget, format: (s) => whole(s.shotsOnTarget) },
    { label: "xG", value: (s) => s.xG, format: (s) => decimals(s.xG) },
    { label: t("Big chances created"), value: (s) => s.bigChancesCreated, format: (s) => whole(s.bigChancesCreated) },
    { label: t("Passes"), value: (s) => s.passesCompleted, format: (s) => `${whole(s.passesCompleted)}/${whole(s.passes)}` },
    { label: t("Pass completion"), value: (s) => s.passAccuracy, format: (s) => percent(s.passAccuracy) },
    { label: t("Key passes"), value: (s) => s.keyPasses, format: (s) => whole(s.keyPasses) },
    { label: t("Duels won"), value: (s) => s.duelsWon, format: (s) => whole(s.duelsWon) },
    { label: t("Tackles"), value: (s) => s.tackles, format: (s) => whole(s.tackles) },
    { label: t("Interceptions"), value: (s) => s.interceptions, format: (s) => whole(s.interceptions) },
    { label: t("Recoveries"), value: (s) => s.recoveries, format: (s) => whole(s.recoveries) },
    { label: t("Clearances"), value: (s) => s.clearances, format: (s) => whole(s.clearances) },
    { label: t("Blocks"), value: (s) => s.blocks, format: (s) => whole(s.blocks) },
    { label: t("Saves"), value: (s) => s.saves, format: (s) => whole(s.saves) },
    { label: t("Dribbles"), value: (s) => s.dribbles, format: (s) => whole(s.dribbles) },
    { label: t("Own goals"), value: (s) => s.ownGoals, format: (s) => whole(s.ownGoals) },
  ];
}

// The best value of a column among the players: highlighted in the table. Null when there is
// nothing to highlight (less is better, or nobody did it).
export function bestValue(column, players) {
  if (column.lowerBetter || column.plain) return null;
  let best = null;
  for (const player of players) {
    const value = column.value(player);
    if (value != null && value > 0 && (best == null || value > best)) best = value;
  }
  return best;
}

// The players sorted by a column (missing values last); ties keep the rating order.
export function sortPlayers(players, column, descending = true) {
  const direction = descending ? -1 : 1;
  return players
    .map((player, index) => ({ player, index, value: column.value(player) }))
    .sort((a, b) => {
      if (a.value == null || b.value == null) return (a.value == null) - (b.value == null) || a.index - b.index;
      return direction * (a.value - b.value) || a.index - b.index;
    })
    .map(({ player }) => player);
}

// The share (0-1) the red value takes of the bar comparing both teams.
export function redShare(red, blue) {
  const a = Math.max(0, red ?? 0), b = Math.max(0, blue ?? 0);
  return a + b > 0 ? a / (a + b) : 0.5;
}

// "12:34" for a frame of the replay.
export function shotTime(frame, start = 0) {
  const seconds = Math.max(0, Math.floor((frame - start) / FRAMES_PER_SECOND));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function outcomeLabel(outcome) {
  switch (outcome) {
    case "goal": return t("Goal");
    case "saved": return t("Saved shot");
    case "blocked": return t("Blocked");
    case "post": return t("Woodwork");
    default: return t("Off target");
  }
}
