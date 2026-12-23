/**
 * #1359: o build de produção do Immer renomeia os campos internos do draft
 * (`modified_`, `copy_`, `base_`, `type_`). `readable` lia esses campos e
 * devolvia o estado original em produção, como se nada tivesse mudado.
 *
 * Aqui o módulo `immer` inteiro é trocado pelo build de produção (carregado
 * por caminho de arquivo porque o `exports` do pacote bloqueia o subcaminho):
 * `produce`, `current` e `isDraft` do teste são os mesmos de `readable` e do
 * engine, nunca misturando builds.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("immer", async () => {
  const { createRequire } = await import("node:module");
  const path = await import("node:path");
  const require = createRequire(path.join(process.cwd(), "package.json"));
  return require(path.join(process.cwd(), "node_modules/immer/dist/cjs/immer.cjs.production.js"));
});

import { current, isDraft, produce } from "immer";
import { readable } from "@/lib/sim/engine/readable";
import { registerIssue1359Suite } from "./issue-1359-suite";

describe("readable with Immer's production build (#1359)", () => {
  it("sees a field changed to null", () => {
    const base: { pendingDecision: { id: string } | null; n: number } = {
      pendingDecision: { id: "dc1" },
      n: 1,
    };
    produce(base, (draft) => {
      void draft.pendingDecision!.id;
      draft.pendingDecision = null;
      draft.n = 2;
      const seen = readable(draft);
      expect(seen.pendingDecision).toBeNull();
      expect(seen.n).toBe(2);
      expect(seen).toEqual(current(draft));
    });
  });

  it("returns the base state while the draft is untouched", () => {
    const base = { n: 1, child: { value: 1 } };
    produce(base, (draft) => {
      expect(readable(draft)).toBe(base);
    });
  });

  it("sees a modified child draft", () => {
    const base = { child: { value: 1, keep: true }, other: { x: 1 } };
    produce(base, (draft) => {
      draft.child.value = 2;
      const seen = readable(draft);
      expect(seen.child.value).toBe(2);
      expect(seen.other).toBe(base.other);
      expect(seen).toEqual(current(draft));
    });
  });

  it("resolves a child draft inside a plain object assigned to the draft", () => {
    const base: {
      child: { count: number };
      untouched: number;
      wrapper: { child: { count: number }; untouched: number } | null;
    } = { child: { count: 1 }, untouched: 5, wrapper: null };
    produce(base, (draft) => {
      draft.child.count = 2;
      draft.wrapper = { child: draft.child, untouched: draft.untouched };
      const seen = readable(draft);
      expect(seen.wrapper?.child.count).toBe(2);
      expect(isDraft(seen.wrapper?.child)).toBe(false);
      expect(seen.untouched).toBe(5);
      expect(seen).toEqual(current(draft));
    });
  });

  it("sees array writes and drafts nested in arrays", () => {
    const base = { items: [{ n: 1 }, { n: 2 }] };
    produce(base, (draft) => {
      draft.items[0]!.n = 3;
      draft.items.push({ n: 4 });
      const seen = readable(draft);
      expect(seen.items).toEqual([{ n: 3 }, { n: 2 }, { n: 4 }]);
      expect(seen).toEqual(current(draft));
    });

    const rootArray = [{ n: 1 }, { n: 2 }];
    produce(rootArray, (draft) => {
      draft[1]!.n = 5;
      const seen = readable(draft);
      expect(seen).toEqual([{ n: 1 }, { n: 5 }]);
      expect(seen).toEqual(current(draft));
    });
  });
});

registerIssue1359Suite("production");
