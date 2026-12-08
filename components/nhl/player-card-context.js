'use client';

import { createContext, useCallback, useContext } from 'react';

// The player card's opener, in its own module so the card can draw components (the game
// log) that themselves open a card: const open = usePlayerCard(); open({ id, opp, venue, pos, line, date }).
export const PlayerCardContext = createContext(() => {});
// The slate date a panel shows (Matchups, Best bets, 1st goal): every open() from inside it
// carries the date, so the card can read that night's lineup slot from the position snapshot
// itself instead of trusting what the opener passed.
export const SlateDateContext = createContext('');
export const usePlayerCard = () => {
  const open = useContext(PlayerCardContext);
  const date = useContext(SlateDateContext);
  return useCallback((req) => open(date && !req.date ? { ...req, date } : req), [open, date]);
};

// The opposing goalie's card (saves in his last games, head to head): const openGoalie = useGoalieCard();
// openGoalie({ id, name, team, vs }) — `team` is his, `vs` the team whose rink it is.
export const GoalieCardContext = createContext(() => {});
export const useGoalieCard = () => {
  const open = useContext(GoalieCardContext);
  const date = useContext(SlateDateContext);
  return useCallback((req) => open(date && !req.date ? { ...req, date } : req), [open, date]);
};
