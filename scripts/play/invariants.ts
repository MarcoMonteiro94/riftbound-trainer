/**
 * Invariantes da mesa (#782), lidas no navegador a cada passo. `collectViolations` roda dentro de
 * `page.evaluate`: precisa ser autocontida (nada de imports nem closures); o texto cru vem como
 * `RegExp` serializado em `rawText`. Cada violação é `{ kind, detail }`.
 */
import type { Page } from "@playwright/test";
import { RAW_TEXT, type Violation } from "./property";

export async function checkInvariants(page: Page): Promise<Violation[]> {
  let found = await page.evaluate(collectViolations, { rawText: RAW_TEXT.source });
  // Transições de entrada (painel de decisão, overlays) deixam a tela num estado intermediário por
  // um instante: só vale a violação que persiste depois de ela assentar.
  const transient = new Set(["decision", "covered", "offscreen"]);
  for (
    let retry = 0;
    retry < 3 && found.length > 0 && found.every((v) => transient.has(v.kind));
    retry++
  ) {
    await page.waitForTimeout(300);
    found = await page.evaluate(collectViolations, { rawText: RAW_TEXT.source });
  }
  if (found.some((v) => v.underRaised)) {
    found = await dropShownWhenUnraised(page, found);
  }
  if (found.some((v) => v.toastCancel || v.chooseTarget !== undefined)) {
    found = await dropShownWhenMinimized(page, found);
  }
  return found.map(({ kind, detail }) => ({ kind, detail }));
}

/**
 * #1525: a carta tocada sobe no leque (hover/foco, #540) e deixa só um filete da vizinha. É falso
 * positivo se, tocando fora (sem foco nem hover), a vizinha deixa de estar coberta. Relê a
 * invariante em vez de tentar o clique: com a escolha completa a vizinha fica desabilitada.
 */
async function dropShownWhenUnraised(page: Page, found: Found[]): Promise<Found[]> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(300);
  const after = await page.evaluate(collectViolations, { rawText: RAW_TEXT.source });
  const subject = ({ detail }: Violation) => detail.split(" is covered by ")[0];
  const still = new Set(after.filter((v) => v.kind === "covered").map(subject));
  return found.filter((v) => !v.underRaised || still.has(subject(v)));
}

/**
 * #1451/#1482: controle coberto pelo Decision (Cancel do aviso de alvo; alvo de um `Choose ...`
 * ou `Play here` (#1525) no celular) só é falso positivo se, com o Decision minimizado, ele
 * recebe o clique. Qualquer passo que falhe deixa a violação de pé. Reabre o Decision no fim.
 */
async function dropShownWhenMinimized(page: Page, found: Found[]): Promise<Found[]> {
  try {
    await page
      .getByTestId("decision")
      .getByRole("button", { name: "Minimize" })
      .click({ timeout: 1_000 });
  } catch {
    return found;
  }
  const kept: Found[] = [];
  try {
    for (const violation of found) {
      const target = violation.toastCancel
        ? page.getByTestId("target-toast").getByRole("button", { name: "Cancel" })
        : violation.chooseTarget !== undefined
          ? page.getByRole("button", { name: violation.chooseTarget, exact: true })
          : null;
      // Cartas de mesmo nome são comuns: todas precisam receber o clique (nenhuma = violação).
      const count = target === null ? 0 : await target.count();
      let shown = count > 0;
      for (let index = 0; shown && index < count; index++) {
        // `trial` faz as checagens de clique (inclusive quem recebe o ponteiro) sem clicar.
        shown = await target!
          .nth(index)
          .click({ timeout: 1_000, trial: true })
          .then(
            () => true,
            () => false,
          );
      }
      if (!shown) kept.push(violation);
    }
  } finally {
    await page
      .getByRole("button", { name: /^Show decision/ })
      .first()
      .click({ timeout: 1_000 })
      .catch(() => {});
  }
  return kept;
}

interface ViolationMeta {
  /** O caso do #1451, a confirmar minimizando o Decision. */
  readonly toastCancel?: boolean;
  /** #1482/#1525: alvo `Choose ...` ou `Play here` coberto pelo Decision, idem. */
  readonly chooseTarget?: string;
  /** #1525: alvo `Choose ...` ou `Move ...` sob a carta tocada do mesmo leque. */
  readonly underRaised?: boolean;
}

interface Found extends Violation, ViolationMeta {}

export function collectViolations(arg: { rawText: string }): Found[] {
  const out: Found[] = [];
  const add = (kind: string, detail: string, meta: ViolationMeta = {}) => {
    if (out.length < 12) out.push({ kind, detail, ...meta });
  };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const EPS = 1.5;
  const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
  if (!table) {
    add("table-missing", "match-table is not on the page");
    return out;
  }
  const seat = table.dataset.seat ?? "p1";

  // SVG dentro de um controle (ícone de botão) recebe o nome do controle mais próximo;
  // o contrário expunha `svg[?]` no lugar do botão que realmente cobria o alvo (#1308/#1292).
  const controlOf = (el: Element): Element => {
    if (el.namespaceURI !== "http://www.w3.org/2000/svg") return el;
    return (
      el.closest(
        "button, a[href], summary, [role='button'], [role='checkbox'], [role='menuitem']",
      ) ?? el
    );
  };
  const nameOf = (el: Element): string => {
    const target = controlOf(el);
    const label = target.getAttribute("aria-label")?.trim();
    const text = (target.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${target.tagName.toLowerCase()}[${label || text || "?"}]`;
  };
  const shown = (el: Element): boolean =>
    (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  /** #1460: o painel Decision só conta como cobertura da prévia se o Minimize receber o clique. */
  const decisionCanMinimize = (decision: Element): boolean => {
    const minimize =
      decision.querySelector<HTMLElement>('[data-testid="decision-minimize"]') ??
      [...decision.querySelectorAll<HTMLElement>("button")].find((b) =>
        /^Minimize(?:\s|$)/.test((b.getAttribute("aria-label") ?? b.textContent ?? "").trim()),
      ) ??
      null;
    if (minimize === null || !shown(minimize)) return false;
    if (minimize.matches(":disabled, [aria-disabled='true']") || minimize.closest("[inert]")) {
      return false;
    }
    const r = minimize.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === minimize || minimize.contains(hit));
  };

  /** O retângulo do elemento recortado pelos ancestrais que cortam (overflow) e pela janela. */
  const clipped = (el: Element) => {
    const r = el.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    let fixedAbove = getComputedStyle(el).position === "fixed";
    for (let p = el.parentElement; p && p !== document.body && !fixedAbove; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.position === "fixed") fixedAbove = true;
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const pr = p.getBoundingClientRect();
      if (cs.overflowX !== "visible") {
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
      if (cs.overflowY !== "visible") {
        top = Math.max(top, pr.top);
        bottom = Math.min(bottom, pr.bottom);
      }
    }
    return { left, top, right, bottom, own: r };
  };

  const setupOpen = [...document.querySelectorAll<HTMLElement>("button")].some(
    (b) => /^Close setup/i.test((b.textContent ?? "").trim()) && shown(b),
  );

  // 1. A tela não rola.
  const doc = document.documentElement;
  if (doc.scrollWidth > vw + EPS || doc.scrollHeight > vh + EPS) {
    add("scroll", `page ${doc.scrollWidth}x${doc.scrollHeight} > viewport ${vw}x${vh}`);
  }
  if (document.body.scrollWidth > vw + EPS || document.body.scrollHeight > vh + EPS) {
    add("scroll", `body ${document.body.scrollWidth}x${document.body.scrollHeight} > ${vw}x${vh}`);
  }

  // 2 + 3. Nada interativo fora da janela nem coberto por outro elemento.
  const targetMode = [...document.querySelectorAll<HTMLElement>("button")].some(
    (b) =>
      shown(b) &&
      /^(Play here|Move here|Hide here)(?::|\s|$)/.test(
        (b.getAttribute("aria-label") ?? "").trim(),
      ),
  );
  const interactive = document.querySelectorAll(
    'button, a[href], input, select, textarea, [role="button"], [role="checkbox"], [role="menuitem"]',
  );
  for (const el of interactive) {
    if (!shown(el)) continue;
    if (el.closest("[inert]") || el.closest('[aria-hidden="true"]')) continue;
    // #1341: cartas de dentro de uma pilha de cópias idênticas ficam sob a carta de
    // cima (a pilha é um item; só o topo precisa de faixa própria).
    const pileSlot = el.closest("li");
    if (pileSlot !== null && pileSlot.nextElementSibling?.hasAttribute("data-stacked") === true) {
      continue;
    }
    const c = clipped(el);
    const visibleW = c.right - c.left;
    const visibleH = c.bottom - c.top;
    if (c.own.width < 2 || c.own.height < 2 || visibleW < 2 || visibleH < 2) continue;
    if (c.left < -EPS || c.top < -EPS || c.right > vw + EPS || c.bottom > vh + EPS) {
      add(
        "offscreen",
        `${nameOf(el)} at ${Math.round(c.left)},${Math.round(c.top)}-${Math.round(c.right)},${Math.round(c.bottom)} outside ${vw}x${vh}`,
      );
      continue;
    }
    // Runas e leque da mão se sobrepõem de propósito (a ponta de cada uma fica à mostra): o
    // elemento só está coberto se quase nenhum ponto de uma grade 7x7 chega nele (< 15%).
    const N = 7;
    let hits = 0;
    let centerHit: Element | null = null;
    const outsideHits: Element[] = [];
    let missingHit = false;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = c.left + ((i + 0.5) / N) * visibleW;
        const y = c.top + ((j + 0.5) / N) * visibleH;
        const hit = document.elementFromPoint(x, y);
        if (i === 3 && j === 3) centerHit = hit;
        if (hit !== null && (el.contains(hit) || el.closest("label")?.contains(hit))) hits++;
        else if (hit === null) missingHit = true;
        else outsideHits.push(hit);
      }
    }
    const label = el.getAttribute("aria-label") ?? "";
    // Runas se empilham de propósito (#539/#683): basta uma faixa à mostra.
    // A mão em leque também se sobrepõe por desenho (#747): basta uma faixa à mostra.
    const isRune = /^(Exhaust|Recycle) .*Rune/.test(label) || /^Select .*playable/.test(label);
    if (isRune ? hits > 0 : hits / (N * N) >= 0.15) continue;
    const coverer = centerHit as HTMLElement | null;
    const decisionCover = coverer !== null && coverer.closest('[data-testid="decision"]') !== null;
    // Um diálogo realmente modal (aria-modal, resultado, preview, lista de pilha) cobre o que
    // fica fora dele por desenho: o controle precisa continuar alcançável dentro do diálogo.
    // O Decision fica de fora: a #1284 exige Undo e painel lateral acessíveis com ele aberto, e
    // os alvos da própria decisão ("Choose ...") têm de continuar clicáveis.
    const modalRoot =
      coverer !== null && !decisionCover
        ? coverer.closest(
            '[aria-modal="true"], [data-testid="game-result"], [aria-label*="large preview" i], [data-testid="pile-viewer"]',
          )
        : null;
    if (modalRoot !== null && !modalRoot.contains(el)) continue;
    // Com um destino aberto ("Play here", "Move here") ou uma decisão no ar, a mesa está em modo
    // modal: o overlay do destino/decisão cobre o que não é alvo dele (mover outra unidade,
    // prévia da battlefield, outra carta da mão) e isso é o desenho, não um bug.
    const covererLabel =
      coverer === null ? "" : (coverer.closest("button")?.getAttribute("aria-label") ?? "").trim();
    const targetOverlay =
      coverer !== null &&
      (/^(Play here|Move here|Hide here|Choose )/.test(covererLabel) ||
        (coverer.closest('[data-testid="play-action"]') !== null && targetMode));
    // Título "Turn N · Você" fixo do log cobre entradas roladas por baixo dele; checkbox cru fica
    // sob o próprio rótulo (ele é quem recebe o clique).
    if (
      coverer?.closest("h3, h4") &&
      el.closest('[aria-label*="log" i], [data-testid*="log"], aside')
    )
      continue;
    if (
      el instanceof HTMLInputElement &&
      coverer &&
      (coverer.contains(el) || el.closest("label")?.contains(coverer))
    )
      continue;
    // Gaveta de Setup aberta é modal e cobre o resto da tela por desenho.
    if (setupOpen) continue;
    // A desabilitada atrás de uma decisão/overlay não é um controle acionável.
    if (
      (el.matches("button:disabled") || el.getAttribute("aria-disabled") === "true") &&
      coverer?.closest(
        '[data-testid="decision"], [role="dialog"], [data-testid="game-result"], [data-testid="match-lifecycle"]',
      )
    ) {
      continue;
    }
    // Runas e a faixa de unidades se sobrepõem a prévia da battlefield e a mão por desenho
    // (#539/#683/#747): quem fica por cima é a runa/unidade, que é clicável.
    // A prévia grande de uma carta é modal e cobre o resto da tela.
    if (coverer?.closest('[aria-label*="large preview" i]')) continue;
    // A escolha de runas espalha a linha de runas sobre a Base (#640): a Base fica coberta de
    // propósito enquanto o jogador escolhe as runas na própria linha.
    if (coverer?.closest("[data-spread]")) continue;
    if (/^(Exhaust|Recycle) .*Rune/.test(covererLabel)) continue;
    // O leque de unidades do battlefield sobrepõe as cartas vizinhas de propósito (#540/#683):
    // um "View <unidade>" coberto só por outra carta/controle do mesmo leque mantém a faixa à
    // mostra. Se o hit for a própria ul (ex.: botão com pointer-events: none), continua violação.
    const unitsList = el.closest("ul[aria-label*='units' i]");
    if (
      unitsList !== null &&
      /^View /.test(label) &&
      !missingHit &&
      outsideHits.every(
        (hit) =>
          hit.closest('[data-card-id][data-card-type="unit"]') !== null ||
          (hit !== unitsList && unitsList.contains(hit) && hit.closest("button, a") !== null),
      )
    )
      continue;
    // #1291: no celular deitado uma unidade com 2+ Equipment mantém só uma faixa do
    // "View <unidade>" à mostra e o resto cai nas etiquetas da própria unidade
    // ([data-attachments] dela), que continuam com a própria prévia. Exige ao menos um ponto
    // no View e todos os demais dentro dessas etiquetas; 0 pontos ou outro rótulo (Move,
    // Choose, Equip, Abilities) continua violação.
    if (/^View /.test(label) && hits > 0 && !missingHit) {
      const unitId = el.querySelector("[data-card-id]")?.getAttribute("data-card-id");
      const slot = el.closest("li, [data-equipped]") ?? el.parentElement;
      const attachments =
        unitId && slot ? slot.querySelector(`[data-attachments="${CSS.escape(unitId)}"]`) : null;
      if (attachments !== null && outsideHits.every((hit) => attachments.contains(hit))) {
        continue;
      }
    }
    // #541: a prévia da battlefield fica atrás das unidades (dos dois lados) e do Facedown,
    // que são clicáveis; o botão de prévia continua válido na faixa que sobra.
    // #1444: com a barra de Play aberta (some ao cancelar), ela também pode ficar por cima.
    // #1460: com o Decision cobrindo o resto, aceita se o Minimize dele receber o clique.
    if (/^Preview /.test(label) && !missingHit) {
      const decisionCache = new Map<Element, boolean>();
      const coveredByDecision = (hit: Element): boolean => {
        const decision = hit.closest('[data-testid="decision"]');
        if (decision === null) return false;
        let ok = decisionCache.get(decision);
        if (ok === undefined) {
          ok = decisionCanMinimize(decision);
          decisionCache.set(decision, ok);
        }
        return ok;
      };
      if (
        outsideHits.every(
          (hit) =>
            hit.closest("ul[aria-label*='units' i]") !== null ||
            hit.closest('[aria-label^="Facedown Zone"]') !== null ||
            hit.closest('[data-testid="play-action"]') !== null ||
            coveredByDecision(hit),
        )
      )
        continue;
    }
    // #893: board cards without an own action are "View <carta>" buttons; como os
    // "Select/Preview", ficam cobertos de propósito pelo overlay modal de destino.
    // Para o Decision mantém-se só essa lista de rótulos de carta (+ as pilhas passivas, que
    // não são alvo nem controle do painel): Undo, painel lateral e "Choose ..." continuam
    // obrigatórios à vista (#1284).
    if (
      targetOverlay &&
      /^(Move |Preview |Select |View |Exhaust |Recycle |Abilities of |\d+ Equipment$)/.test(label)
    )
      continue;
    // #1342: a etiqueta "N Equipment" é o controle da própria unidade (como View/Move),
    // e o painel de decisão já lista os Equipment quando cobre a carta.
    if (
      decisionCover &&
      /^(Move |Preview |Select |View |Exhaust |Recycle |\d+ Equipment$)/.test(label)
    ) {
      continue;
    }
    if (decisionCover && /^[^:]+: (?:Trash|Main Deck|Banishment|Rune Deck), /.test(label)) continue;
    // #1309: a list the player opened (List) may cover the table while it stays
    // one tap away from closing (Hide list reachable); once closed the targets
    // must be clickable again.
    if (decisionCover && coverer != null) {
      const decisionEl = coverer.closest("[data-testid='decision']");
      const openList = decisionEl?.querySelector("[data-on-table] > ul:not([data-folded])");
      if (decisionEl instanceof HTMLElement && openList instanceof HTMLElement && shown(openList)) {
        const hide = [...decisionEl.querySelectorAll("button")].find(
          (button) => /^Hide list$/i.test((button.textContent ?? "").trim()) && shown(button),
        );
        if (hide !== undefined) {
          const hr = hide.getBoundingClientRect();
          const hideHit = document.elementFromPoint(hr.left + hr.width / 2, hr.top + hr.height / 2);
          if (hideHit !== null && (hideHit === hide || hide.contains(hideHit))) continue;
        }
      }
    }
    const slot = el.closest("ul[aria-label*='units' i] > li");
    const underRaised =
      /^(Choose|Move) /.test(label) &&
      slot !== null &&
      outsideHits.some((hit) => {
        const other = hit.closest("li");
        return (
          other !== null &&
          other !== slot &&
          other.parentElement === slot.parentElement &&
          other.matches(":hover, :focus-within")
        );
      });
    const coveredBy = centerHit ? nameOf(centerHit) : "nothing";
    // O contêiner da barra flutuante no detalhe permite reconhecer o #1308 sem aceitar
    // qualquer svg/botão do mesmo rótulo em outro lugar da mesa.
    const coveredByFull =
      centerHit?.closest('[data-testid="play-action"]') !== null && centerHit !== null
        ? `play-action > ${coveredBy}`
        : coveredBy;
    add(
      "covered",
      `${nameOf(el)} is covered by ${coveredByFull} (${hits}/${N * N} points reach it, at ${Math.round(c.left)},${Math.round(c.top)})`,
      {
        ...(decisionCover &&
        vw === 844 &&
        vh === 390 &&
        el.closest('[data-testid="target-toast"]') !== null &&
        label === "Cancel"
          ? { toastCancel: true }
          : {}),
        ...(decisionCover && Math.min(vw, vh) <= 390 && /^(Choose |Play here)/.test(label)
          ? { chooseTarget: label }
          : {}),
        ...(underRaised ? { underRaised } : {}),
      },
    );
  }

  // Cartas da mesa: nada fora da janela.
  for (const el of document.querySelectorAll("[data-card-id]")) {
    if (!shown(el)) continue;
    const c = clipped(el);
    if (c.right - c.left < 2 || c.bottom - c.top < 2) continue;
    if (c.left < -EPS || c.top < -EPS || c.right > vw + EPS || c.bottom > vh + EPS) {
      add("offscreen", `card ${nameOf(el)} outside ${vw}x${vh}`);
    }
  }

  // 4. O Might exibido é o do engine.
  const probe = (window as unknown as { __rbProbe?: { might(id: string): number | null } })
    .__rbProbe;
  if (probe) {
    for (const el of document.querySelectorAll<HTMLElement>(
      '[data-card-type="unit"][data-card-id]',
    )) {
      const id = el.dataset.cardId!;
      const engine = probe.might(id);
      if (engine === null) continue;
      const label = /(-?\d+) Might/.exec(el.getAttribute("aria-label") ?? "");
      if (label && Number(label[1]) !== engine) {
        add("might", `${nameOf(el)} label says ${label[1]} Might, engine says ${engine}`);
      }
      for (const badge of el.querySelectorAll<HTMLElement>(
        '[class*="might"], [data-caption-might]',
      )) {
        const text = (badge.textContent ?? "").trim();
        if (!/^-?\d+$/.test(text) || !shown(badge)) continue;
        if (Number(text) !== engine) {
          add("might", `${nameOf(el)} badge shows ${text}, engine says ${engine}`);
        }
      }
    }
  }

  // 5. As cartas do oponente nunca ficam de ponta-cabeça (virada de lado, a de exaurida, vale).
  for (const el of document.querySelectorAll<HTMLElement>("[data-owner]")) {
    if (el.dataset.owner === seat || !shown(el)) continue;
    let m = new DOMMatrix();
    for (let n: Element | null = el; n; n = n.parentElement) {
      const t = getComputedStyle(n).transform;
      if (t !== "none") m = new DOMMatrix(t).multiply(m);
    }
    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    if (Math.abs(angle) > 135)
      add("upside-down", `${nameOf(el)} is rotated ${Math.round(angle)}deg`);
  }

  // 6. A decisão aberta está à vista e tem algo clicável dentro da janela.
  // Enquanto é o bot/oponente quem decide, a mesa mostra só o aviso de espera (mesmo escondido
  // na gaveta do painel no celular): não há painel do jogador para exigir à vista.
  const waitingForOpponent = document.querySelector('[data-testid="decision-waiting"]') !== null;
  if (table.dataset.decision === "pending" && !waitingForOpponent) {
    const decision = document.querySelector<HTMLElement>('[data-testid="decision"]');
    const banner = [...document.querySelectorAll<HTMLElement>("body *")].some((e) => {
      const own = [...e.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent ?? "")
        .join("")
        .trim();
      const label = e.tagName === "BUTTON" ? (e.textContent ?? "").trim() : own;
      if (!/^(Choose |Show decision)/.test(label) || !shown(e)) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < vh;
    });
    // No celular a decisão minimiza em "Show decision" ou vira um banner "Choose ..." com os alvos no tabuleiro.
    if ((!decision || !shown(decision)) && banner) {
      // ok
    } else if (!decision || !shown(decision)) {
      add("decision", "a decision is pending but the decision panel is not visible");
    } else {
      const c = clipped(decision);
      if (c.right - c.left < 2 || c.bottom - c.top < 2) {
        add("decision", "the decision panel is clipped away");
      } else if (c.left < -EPS || c.top < -EPS || c.right > vw + EPS || c.bottom > vh + EPS) {
        add("decision", `the decision panel is outside the viewport (${vw}x${vh})`);
      }
    }
  }

  // 7. Nenhum texto cru (undefined, NaN, [object Object], :rb_x:) na tela nem nos rótulos.
  const raw = new RegExp(arg.rawText);
  const text = (document.body.innerText ?? "").split("\n");
  for (const line of text) {
    const hit = raw.exec(line);
    if (hit) add("raw-text", `"${line.trim().slice(0, 100)}" contains "${hit[0]}"`);
  }
  for (const el of document.querySelectorAll("[aria-label]")) {
    const label = el.getAttribute("aria-label") ?? "";
    const hit = raw.exec(label);
    if (hit) add("raw-text", `aria-label "${label.slice(0, 100)}" contains "${hit[0]}"`);
  }
  return out;
}
