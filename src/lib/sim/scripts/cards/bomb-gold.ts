import type { CardScript } from "../schema";

import { BOMB } from "./bomb";

/** Bomb token gear (the Gold print): "[Deploy]. [Deathknell] Deal 2 to an enemy unit here and kill all other Bombs you control here." */
export const BOMB_GOLD: CardScript = { ...BOMB, name: "Bomb // Gold" };
