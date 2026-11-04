"use client";

/**
 * 광고 분석 스크립트 — 네이버 프리미엄 로그(wcslog) + 스마트로그 (2026-11-04, 파워링크 대행사 요청)
 * - app/(site)/layout.tsx 에만 있어 관리자 화면에는 실리지 않는다.
 * - 정식 도메인에서만 실행 — 로컬·Vercel 미리보기 주소의 방문이 광고 통계에 섞이지 않게. ?notrack=1 로 끈 브라우저도 제외.
 *
 * 전환(상담 신청 완료) 처리
 * - 대행사 안내: 전환 스크립트는 메인 스크립트보다 먼저 실행되어야 한다.
 *   그래서 next/script 대신 여기서 순서대로 직접 넣는다. 상담 폼은 완료 화면으로 갈 때 페이지를 새로 불러온다
 *   (InquiryForm 의 markLeadPending + location.assign).
 * - 전환은 폼이 남긴 표시(sessionStorage)가 있을 때 한 번만 보낸다 — 완료 화면을 새로고침하거나 주소로 바로 들어와도 집계되지 않는다.
 * - 스마트로그는 화면 전환마다 hpt_trace_info 를 다시 읽으므로, 그대로 두면 다음 페이지도 전환으로 잡힌다 → 첫 전송 뒤 지운다.
 *   _memid(회원 아이디)는 회원 제도가 없어 비운다. 이름·연락처 같은 개인정보는 보내지 않는다.
 *
 * 화면 전환 조회수: 네이버는 경로가 바뀔 때마다 wcs_do() 를 직접 부르고, 스마트로그는 스스로 history 를 감지해 집계한다.
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { readStore, removeStore, writeStore } from "@/lib/safeStorage";
import { SITE } from "@/lib/site";

const NAVER_ACCOUNT = "s_511bb09d55a7";
const SMARTLOG_INFO = { _account: "UHPT-301594", _server: "a300" };
const SUCCESS_PATH = "/contact/success";
const LEAD_KEY = "unitech_lead_pending";
/** 스마트로그 첫 전송이 hpt_trace_info 를 읽을 시간을 준 뒤 지운다 */
const TRACE_CLEAR_MS = 5000;

type TrackingWindow = Window & {
  wcs?: { inflow: () => void; trans: (conv: { type: string }) => void };
  wcs_do?: () => void;
  wcs_add?: Record<string, string>;
  _nasa?: Record<string, unknown>;
  hpt_info?: typeof SMARTLOG_INFO;
  hpt_trace_info?: { _mode: string; _memid: string };
};

/** 상담 신청 성공 직후 호출 — 완료 화면에서 전환을 한 번 보내도록 표시 */
export function markLeadPending() {
  writeStore("session", LEAD_KEY, "1");
}

function loadScript(src: string, onLoad: () => void) {
  const el = document.createElement("script");
  el.src = src;
  el.async = true;
  el.charset = "utf-8";
  el.onload = onLoad;
  document.head.appendChild(el);
}

export default function MarketingScripts() {
  const pathname = usePathname();
  const started = useRef(false);
  const naverReady = useRef(false);
  const lastPath = useRef(pathname);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (window.location.hostname !== new URL(SITE.url).hostname) return;
    if (readStore("local", "unitech_notrack") === "1") return;

    const w = window as TrackingWindow;
    const isLead = window.location.pathname === SUCCESS_PATH && readStore("session", LEAD_KEY) === "1";
    if (isLead) removeStore("session", LEAD_KEY);

    // 네이버 프리미엄 로그
    w.wcs_add = { ...w.wcs_add, wa: NAVER_ACCOUNT };
    w._nasa = w._nasa ?? {};
    loadScript("https://wcs.naver.net/wcslog.js", () => {
      if (!w.wcs) return;
      w.wcs.inflow();
      w.wcs_do?.();
      naverReady.current = true;
      if (isLead) w.wcs.trans({ type: "lead" });
    });

    // 스마트로그 — 전환 값을 메인 스크립트보다 먼저 넣는다
    w.hpt_info = SMARTLOG_INFO;
    if (isLead) w.hpt_trace_info = { _mode: "q", _memid: "" };
    loadScript("https://cdn.smlog.co.kr/core/smart_renew.js", () => {
      if (isLead) window.setTimeout(() => delete w.hpt_trace_info, TRACE_CLEAR_MS);
    });
  }, []);

  // 화면 전환 시 네이버 조회수 (첫 화면은 위에서 이미 보냄)
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (naverReady.current) (window as TrackingWindow).wcs_do?.();
  }, [pathname]);

  return null;
}
