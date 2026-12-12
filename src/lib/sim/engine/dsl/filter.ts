/**
 * Which game objects something refers to ("friendly units here", "an enemy
 * gear", "a unit with Might 3 or less"). Every field narrows; an empty filter
 * matches any object.
 */

import type { CardType } from "../types";
import type { BoundRef, NumberComparison } from "./amount";
import type { KeywordId } from "./keyword";

/**
 * Where the object is, relative to the source: `here` is the source's location
 * (its battlefield or its controller's base), `battlefield` any battlefield,
 * `base` a base.
 */
export type FilterLocation = "here" | "battlefield" | "base";

export interface ObjectFilter {
  readonly type?: CardType | readonly CardType[];
  /** Relative to the source's controller. */
  readonly controller?: "friendly" | "enemy";
  readonly location?: FilterLocation;
  /** Every tag listed ("Poro", "Equipment"). */
  readonly tags?: readonly string[];
  readonly keyword?: KeywordId;
  readonly might?: NumberComparison;
  readonly cost?: NumberComparison;
  readonly exhausted?: boolean;
  /** `true`: only the source itself; `false`: anything but the source ("other"). */
  readonly self?: boolean;
  /** One of the objects a previous step bound. */
  readonly in?: BoundRef;
  readonly not?: ObjectFilter;
  readonly anyOf?: readonly ObjectFilter[];
}
