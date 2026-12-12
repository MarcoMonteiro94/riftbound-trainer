/**
 * The simplest opponent: a uniformly random legal intent, so a person can
 * already play a whole match alone. It never concedes while anything else is
 * legal. Strategy comes later (#128, #129).
 */

import { nextInt } from "@/lib/sim/engine";
import type { Bot } from "./bot";

export const randomBot: Bot = {
  name: "random",
  choose({ legal, rng }) {
    const options = legal.filter((intent) => intent.type !== "concede");
    const pool = options.length > 0 ? options : legal;
    if (pool.length === 0) throw new Error("randomBot: no legal intent to choose from");
    return pool[nextInt(rng, pool.length).value]!;
  },
};
