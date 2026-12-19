export const tabRule = "Keep this tab visible during the interview. Switching tabs or apps, minimizing the window or locking your screen can count. You’ll get three warnings. The fourth time ends the interview and flags it for recruiter review. Paused and disconnected time is excluded.";

export function departure(
  session: {hidden:boolean; generation?:number; recovering:boolean},
  hidden:boolean, connected:boolean, interviewerPresent:boolean,
) {
  if (session.hidden===hidden) return false;
  // Update even while offline so reconnecting in the background is not a new departure.
  session.hidden=hidden;
  return hidden && !!session.generation && !session.recovering && connected && interviewerPresent;
}
