/**
 * 방문 기록 — page_views 테이블 (weflow 유입 관리와 같은 구조)
 * - PageTracker(브라우저) → POST /api/track → createPageView / setPageViewDuration
 * - 관리자 > 유입 관리 → GET /api/admin/analytics → getRecentPageViews (원본을 받아 화면에서 집계)
 */
import { getSql, toIso } from "./db";
import { ensureSchema } from "./schema";

export interface PageView {
  id: string;
  sessionId: string;
  path: string;
  referrer: string;
  source: string;
  medium: string;
  campaign: string;
  device: string;
  durationMs: number | null;
  maxScroll: number | null;
  createdAt: string;
}

function toPageView(row: Record<string, unknown>): PageView {
  return {
    id: row.id as string,
    sessionId: row.session_id as string,
    path: row.path as string,
    referrer: (row.referrer as string) || "",
    source: (row.source as string) || "direct",
    medium: (row.medium as string) || "",
    campaign: (row.campaign as string) || "",
    device: (row.device as string) || "desktop",
    durationMs: (row.duration_ms as number) ?? null,
    maxScroll: (row.max_scroll as number) ?? null,
    createdAt: toIso(row.created_at),
  };
}

/** 최근 N일 방문 기록 (오래된 순) */
export async function getRecentPageViews(days = 30): Promise<PageView[]> {
  await ensureSchema();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = await getSql()`
    SELECT * FROM page_views WHERE created_at >= ${since} ORDER BY created_at ASC, id ASC`;
  return rows.map(toPageView);
}

export async function createPageView(input: {
  sessionId: string;
  path: string;
  referrer: string;
  source: string;
  medium: string;
  campaign: string;
  device: string;
}): Promise<{ id: string }> {
  await ensureSchema();
  const rows = await getSql()`
    INSERT INTO page_views (session_id, path, referrer, source, medium, campaign, device)
    VALUES (${input.sessionId}, ${input.path}, ${input.referrer}, ${input.source},
            ${input.medium}, ${input.campaign}, ${input.device})
    RETURNING id`;
  return { id: rows[0].id as string };
}

/** 페이지 이탈 시 체류시간 + 스크롤 최대 도달률 */
export async function setPageViewDuration(id: string, durationMs: number, maxScroll?: number): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  if (typeof maxScroll === "number") {
    await sql`UPDATE page_views SET duration_ms = ${durationMs}, max_scroll = ${maxScroll} WHERE id = ${id}`;
  } else {
    await sql`UPDATE page_views SET duration_ms = ${durationMs} WHERE id = ${id}`;
  }
}

// 방문 기록 보관 기간 — 최근 1년치만 둔다 (지우지 않으면 DB 용량이 계속 늘어난다)
const KEEP_DAYS = 365;
// 서버 인스턴스마다 마지막으로 지운 시각. 인스턴스가 새로 뜨면 한 번 더 돌 수 있지만, 지울 것이 없으면 바로 끝난다
let lastPrunedAt = 0;

/** 1년이 지난 방문 기록 지우기 — /api/track 이 응답을 보낸 뒤 부르고, 하루에 한 번만 실제로 실행된다 */
export async function pruneOldPageViews(): Promise<void> {
  const now = Date.now();
  if (now - lastPrunedAt < 24 * 60 * 60 * 1000) return;
  lastPrunedAt = now;
  const before = new Date(now - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  try {
    await getSql()`DELETE FROM page_views WHERE created_at < ${before}`;
  } catch (err) {
    console.warn("오래된 방문 기록을 지우지 못했습니다", err);
  }
}
