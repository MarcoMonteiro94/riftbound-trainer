"use client";

/**
 * #1291: on a touch screen, a short tap anywhere on a unit with an action of its
 * own (Move, Choose, Equip, Abilities) is that action, Equipment tags included.
 * The passive tags stop being pointer targets; the unit's slot hands a long press
 * on a tag to that Equipment's own preview (`useCardPreview`).
 */

import {
  createContext,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type LiHTMLAttributes,
  type MouseEvent,
  type PointerEvent,
} from "react";
import type { CardPreviewBind } from "@/components/cards/CardPreview";
import type { CardView } from "@/lib/sim/client";
import { AbilityContext } from "./ability-interaction";
import { MoveContext } from "./move-interaction";
import { usePick } from "./pick-interaction";
import { PlayContext } from "./play-interaction";

const COARSE = "(pointer: coarse)";

function subscribeCoarse(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(COARSE);
  query.addEventListener?.("change", onChange);
  return () => query.removeEventListener?.("change", onChange);
}

const isCoarse = () => typeof window.matchMedia === "function" && window.matchMedia(COARSE).matches;

export interface Point {
  readonly x: number;
  readonly y: number;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** The index of the tag under the point, or -1. */
export function tagAt(boxes: readonly Box[], point: Point): number {
  return boxes.findIndex(
    (b) => point.x >= b.left && point.x <= b.right && point.y >= b.top && point.y <= b.bottom,
  );
}

/** Whether the unit's own control does something on a tap right now. */
function useUnitTapAction(unit: CardView): boolean {
  const pick = usePick();
  const play = useContext(PlayContext);
  const move = useContext(MoveContext);
  const ability = useContext(AbilityContext);
  if (unit.hidden) return false;
  if (pick?.eligible.has(unit.id)) {
    // A full selection disables the choice of anything not yet chosen.
    return pick.selected.includes(unit.id) || pick.selected.length < pick.max;
  }
  return (
    (unit.type === "gear" && (play?.canEquip(unit.id) ?? false)) ||
    (move?.canMove(unit.id) ?? false) ||
    (ability?.optionsOf(unit.id).length ?? 0) > 0
  );
}

type Register = (element: HTMLElement, bind: CardPreviewBind) => () => void;

/** Set only while a tap on the unit's slot belongs to the unit. */
const UnitTapContext = createContext<Register | null>(null);

export function useUnitTapSlot(): Register | null {
  return useContext(UnitTapContext);
}

interface Press {
  readonly element: HTMLElement;
  readonly bind: CardPreviewBind;
}

/** The `<li>` of a unit that carries Equipment. */
export function EquippedSlot({
  unit,
  children,
  ...props
}: LiHTMLAttributes<HTMLLIElement> & { readonly unit: CardView }) {
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarse, () => false);
  const action = useUnitTapAction(unit);
  const [{ tags, register }] = useState(() => {
    const tags = new Map<HTMLElement, CardPreviewBind>();
    const register: Register = (element, bind) => {
      tags.set(element, bind);
      return () => tags.delete(element);
    };
    return { tags, register };
  });
  /** The tag the current press started on. */
  const press = useRef<Press | null>(null);

  // The Equipment preview is a portal: its events bubble here through React's tree only.
  const own = (e: MouseEvent<HTMLElement>) => e.currentTarget.contains(e.target as Node);
  const asTag = <E extends MouseEvent<HTMLElement>>(e: E, current: Press): E =>
    ({
      clientX: e.clientX,
      clientY: e.clientY,
      pointerType: (e as unknown as PointerEvent).pointerType,
      target: e.target,
      currentTarget: current.element,
      preventDefault: () => e.preventDefault(),
      stopPropagation: () => e.stopPropagation(),
    }) as unknown as E;

  const handlers: LiHTMLAttributes<HTMLLIElement> =
    coarse && action
      ? {
          onPointerDownCapture: (e) => {
            if (!own(e)) return;
            const entries = [...tags];
            const boxes = entries.map(([element]) =>
              (element.querySelector("[data-attached-to]") ?? element).getBoundingClientRect(),
            );
            const hit = entries[tagAt(boxes, { x: e.clientX, y: e.clientY })];
            press.current = hit ? { element: hit[0], bind: hit[1] } : null;
            if (!press.current) return;
            // Not a press on the unit card: its own preview must not arm too.
            e.stopPropagation();
            press.current.bind.onPointerDown(asTag(e, press.current));
          },
          onPointerMoveCapture: (e) => {
            if (press.current && own(e)) press.current.bind.onPointerMove(asTag(e, press.current));
          },
          onPointerUpCapture: (e) => {
            if (press.current && own(e)) press.current.bind.onPointerUp(asTag(e, press.current));
          },
          onPointerCancelCapture: () => press.current?.bind.onPointerCancel(),
          onContextMenuCapture: (e) => {
            if (press.current && own(e)) press.current.bind.onContextMenu(e);
          },
          // The click the browser fires after a long press must not act on the unit.
          onClickCapture: (e) => {
            if (!press.current || e.detail === 0 || !own(e)) return;
            press.current.bind.onClickCapture(e);
            press.current = null;
          },
        }
      : {};

  return (
    <UnitTapContext.Provider value={coarse && action ? register : null}>
      <li {...props} {...handlers}>
        {children}
      </li>
    </UnitTapContext.Provider>
  );
}
