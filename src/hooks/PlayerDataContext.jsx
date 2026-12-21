import React, { createContext } from 'react';

export const PlayerDataContext = createContext({
  player: {},
  setPlayerField: () => {},
  replacePlayer: () => {},
  profiles: { currentId: null, list: [] },
  profileActions: null,
});
