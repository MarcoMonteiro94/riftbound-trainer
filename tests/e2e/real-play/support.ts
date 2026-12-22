import { test as base, type Locator, type Page } from "@playwright/test";
import { observe } from "../../../scripts/play/driver";

/**
 * Cenários de jogo real (#778): jogam pela UI de /practice a partir da mão, sem estado injetado.
 * Vídeo e trace só ficam em falha (#882): as provas anexam seus próprios screenshots por `Proof.shot`
 * e `Proof.check`, então um run verde fica leve em vez de subir ~3.6 GB. Anotam os valores lidos da
 * tela e, se falharem, anexam o que a mesa mostrava e a seed (o log é o do `data-seq` + seed).
 */
export const test = base.extend<{ proof: Proof }>({
  proof: async ({ page }, provide, testInfo) => {
    const proof = new Proof(page);
    await provide(proof);
    if (testInfo.status !== testInfo.expectedStatus) {
      // A finished match can hide the header and hand; never let the failure attachment hang.
      const now = await Promise.race([
        observe(page).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
      ]);
      await testInfo.attach("match-state.json", {
        body: JSON.stringify({ seed: proof.seed, observed: proof.notes, now }, null, 2),
        contentType: "application/json",
      });
    }
  },
});

export const realPlayUse = {
  // A reprodução determinística guarda as provas por screenshot/estado; gravar
  // vídeo e trace em todo teste passa por `retain-on-failure` e pesa no CI (#1226).
  video: "off" as const,
  trace: "off" as const,
  screenshot: "only-on-failure" as const,
  // 2x: o recorte do elemento verificado sai ampliado e legível (carta, Might, Facedown zone).
  deviceScaleFactor: 2,
};

export class Proof {
  seed: number | null = null;
  readonly notes: string[] = [];
  constructor(private readonly page: Page) {}

  /** Registra o valor lido da tela ("Might 2 → 3") no relatório e no JSON de falha. */
  note(text: string): void {
    this.notes.push(text);
    test.info().annotations.push({ type: "observed", description: text });
  }

  /**
   * Prova de um valor: recorte ampliado do elemento verificado (com margem) + esperado × observado.
   * Vai para o relatório HTML (anexo PNG + tabela em Markdown + anotações).
   */
  async check(
    name: string,
    element: Locator,
    values: { readonly expected: string; readonly observed: string; readonly pad?: number },
  ): Promise<void> {
    await element.scrollIntoViewIfNeeded();
    const box = await element.boundingBox();
    if (box !== null) {
      const pad = values.pad ?? 40;
      const x = Math.max(0, box.x - pad);
      const y = Math.max(0, box.y - pad);
      // CDP: reprojeta o recorte em escala 3 (nítido, não é pixel esticado).
      const cdp = await this.page.context().newCDPSession(this.page);
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        clip: {
          x,
          y,
          width: box.width + (box.x - x) + pad,
          height: box.height + (box.y - y) + pad,
          scale: 3,
        },
      });
      await cdp.detach();
      const body = Buffer.from(shot.data, "base64");
      await test.info().attach(`${name} (zoom)`, { body, contentType: "image/png" });
    }
    const match = values.expected === values.observed ? "match" : "MISMATCH";
    this.note(`${name}: expected ${values.expected} | observed ${values.observed} (${match})`);
    test.info().annotations.push({ type: "expected", description: `${name}: ${values.expected}` });
    await test.info().attach(`${name}.md`, {
      body: `| ${name} | value |\n|---|---|\n| expected | ${values.expected} |\n| observed | ${values.observed} |\n`,
      contentType: "text/markdown",
    });
  }

  async shot(name: string): Promise<void> {
    const body = await this.page.screenshot();
    await test.info().attach(name, { body, contentType: "image/png" });
  }
}

/**
 * Falha esperada até uma issue entrar. No job red-first (`E2E_RED_FIRST=1`, roda contra o `main`
 * sem o fix) é desligada: lá o teste precisa falhar de verdade.
 */
export function expectFailure(reason: string): void {
  if (process.env.E2E_RED_FIRST === "1") return;
  test.fail(true, reason);
}
