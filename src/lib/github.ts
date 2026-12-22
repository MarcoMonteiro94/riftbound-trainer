/**
 * Criação de issue no GitHub a partir de um feedback (issue #1210), no mesmo
 * padrão do PrizeCard (`src/lib/github.ts`): `GITHUB_TOKEN` + `GITHUB_REPO`,
 * timeout curto, erros em inglês que o admin vê sem quebrar a página.
 *
 * `GITHUB_API_URL` é opcional (padrão `https://api.github.com`); os E2E usam
 * um servidor local de mock para provar a criação sem rede nem token real.
 */
import { z } from "zod";

export interface GithubIssueParams {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}

export type GithubIssueResult =
  | { readonly ok: true; readonly url: string; readonly number: number }
  | { readonly ok: false; readonly error: string };

export interface GithubIssueOptions {
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
}

const issueResponseSchema = z.object({
  html_url: z.string().url(),
  number: z.number().int().positive(),
});

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

/** The GitHub API base URL, without a trailing slash (`GITHUB_API_URL` override for tests). */
export function githubApiBase(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const raw = nonEmpty(env.GITHUB_API_URL) ?? "https://api.github.com";
  return raw.replace(/\/+$/, "");
}

export async function createGithubIssue(
  params: GithubIssueParams,
  options: GithubIssueOptions = {},
): Promise<GithubIssueResult> {
  const env = options.env ?? process.env;
  const token = nonEmpty(env.GITHUB_TOKEN);
  const repo = nonEmpty(env.GITHUB_REPO);
  if (token === undefined || repo === undefined) {
    return { ok: false, error: "GitHub integration is not configured." };
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 10_000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${githubApiBase(env)}/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: params.title,
        body: params.body,
        labels: params.labels,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const tail = errorText.trim().slice(0, 200);
      return {
        ok: false,
        error: `GitHub API error (${response.status})${tail === "" ? "" : `: ${tail}`}`,
      };
    }
    const json: unknown = await response.json();
    const parsed = issueResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, error: "Unexpected GitHub API response shape." };
    }
    return { ok: true, url: parsed.data.html_url, number: parsed.data.number };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, error: "GitHub request timed out." };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown GitHub error.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
