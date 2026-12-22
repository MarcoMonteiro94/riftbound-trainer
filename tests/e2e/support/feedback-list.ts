/**
 * Finds a feedback item in the /feedback list even when concurrent tests
 * insert newer rows (e.g. feedback-1263 seeds 21 rows) and push it to another
 * page (#1325). The page comes from the same order as `listFeedback`
 * (created_at desc, id desc) and the viewer scope (admin sees all; a regular
 * player sees only their own rows); the loop retries if rows move meanwhile.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import type postgres from "postgres";

const PAGE_SIZE = 20;

export type FeedbackListStatus = "open" | "resolved" | "closed";

export type FeedbackListScope =
  { readonly kind: "all" } | { readonly kind: "user"; readonly userId: string };

export interface FeedbackItemLookup {
  readonly title: string;
  readonly scope: FeedbackListScope;
  readonly status?: FeedbackListStatus;
}

export async function expectFeedbackItemInList(
  page: Page,
  sql: postgres.Sql,
  lookup: FeedbackItemLookup,
): Promise<Locator> {
  const deadline = Date.now() + 20_000;
  const isAll = lookup.scope.kind === "all";
  const userId = lookup.scope.kind === "user" ? lookup.scope.userId : null;
  const noStatus = lookup.status === undefined;
  const status = lookup.status ?? "";
  let lastHref = "";
  while (Date.now() < deadline) {
    const rows = await sql<{ id: string | null; before: number }[]>`
      with target as (
        select id, created_at from feedback where title = ${lookup.title} limit 1
      )
      select
        (select id from target) as id,
        (select count(*)::int from feedback f, target t
          where (${isAll} or f.user_id = ${userId}::uuid)
            and (${noStatus} or f.status = ${status})
            and (
              f.created_at > t.created_at
              or (f.created_at = t.created_at and f.id > t.id)
            )
        ) as before`;
    const target = rows[0];
    if (target === undefined || target.id === null) {
      throw new Error(`feedback row not found for "${lookup.title}"`);
    }
    const pageNumber = Math.floor(Number(target.before) / PAGE_SIZE) + 1;
    const query = new URLSearchParams();
    if (lookup.status !== undefined) query.set("status", lookup.status);
    if (pageNumber > 1) query.set("page", String(pageNumber));
    const search = query.toString();
    const href = search === "" ? "/feedback" : `/feedback?${search}`;
    lastHref = href;
    const targetUrl = new URL(href, page.url()).href;
    if (page.url() !== targetUrl) await page.goto(href);
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    const item = page.getByTestId("feedback-item").filter({ hasText: lookup.title });
    if (
      (await item.count()) > 0 &&
      (await item
        .first()
        .isVisible()
        .catch(() => false))
    ) {
      return item;
    }
    await page.waitForTimeout(50);
  }
  throw new Error(`feedback item "${lookup.title}" not found (last tried ${lastHref})`);
}
