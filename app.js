/* 《马克思主义基本原理》2026-2027 离线可视化备考平台核心引擎 */
(function () {
  "use strict";

  const JS_ERRORS = [];
  window.addEventListener("error", (e) => {
    JS_ERRORS.push(e.message || String(e.error || e));
  });

  const SYLLABUS = window.MAYUAN_SYLLABUS || [];
  const EXAMS = window.MAYUAN_EXAMS || [];
  const EXTRA = window.MAYUAN_EXTRA || { predictedPapers: [], comparisonTables: [], caseCards: [], repeatGroups: [] };

  const SYL_MAP = {};
  SYLLABUS.forEach((s) => (SYL_MAP[s.id] = s));

  const CHAPTER_NAMES = {
    0: "导论",
    1: "第一章 世界的物质性及发展规律",
    2: "第二章 实践与认识及其发展规律",
    3: "第三章 人类社会及其发展规律",
    4: "第四章 资本主义的本质及规律",
    5: "第五章 资本主义的发展及其趋势",
    6: "第六章 社会主义的发展及其规律",
    7: "第七章 共产主义崇高理想及其最终实现",
  };
  const CHAPTER_SHORT = { 0: "导论", 1: "第1章", 2: "第2章", 3: "第3章", 4: "第4章", 5: "第5章", 6: "第6章", 7: "第7章" };

  // Flatten objective & subjective questions for easy filtering
  const ALL_OBJECTIVE = [];
  const ALL_SUBJECTIVE = [];
  EXAMS.forEach((ex) => {
    ex.single.forEach((q) => {
      ALL_OBJECTIVE.push({
        uid: `${ex.examId}-S${q.no}`,
        examId: ex.examId,
        examTitle: ex.title,
        qtype: "single",
        qtypeLabel: "单选",
        no: q.no,
        chapter: q.chapter,
        syllabusId: q.syllabusId,
        isRepeat: !!q.isRepeat,
        repeatNote: q.repeatNote || "",
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation,
      });
    });
    ex.multi.forEach((q) => {
      ALL_OBJECTIVE.push({
        uid: `${ex.examId}-M${q.no}`,
        examId: ex.examId,
        examTitle: ex.title,
        qtype: "multi",
        qtypeLabel: "多选",
        no: q.no,
        chapter: q.chapter,
        syllabusId: q.syllabusId,
        isRepeat: !!q.isRepeat,
        repeatNote: q.repeatNote || "",
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation,
      });
    });
    ["short", "material", "essay"].forEach((t) => {
      (ex[t] || []).forEach((q) => {
        ALL_SUBJECTIVE.push({
          uid: `${ex.examId}-${t[0].toUpperCase()}${q.no}`,
          examId: ex.examId,
          examTitle: ex.title,
          type: t,
          typeLabel: t === "short" ? "简答" : t === "material" ? "材料分析" : "论述",
          no: q.no,
          chapter: q.chapter,
          syllabusIds: q.syllabusIds || [],
          in2026EssayScope: !!q.in2026EssayScope,
          scopeNote: q.scopeNote || "",
          score: q.score || 10,
          material: q.material || "",
          question: q.question,
          scoringPoints: q.scoringPoints || [],
          modelAnswer: q.modelAnswer || "",
        });
      });
    });
  });

  // Persistent state
  const EXAM_TARGET = new Date("2027-01-12T14:30:00+08:00");
  const STORAGE_KEY = "mayuan_2026_study_state_v1";
  const DEFAULT_STATE = {
    theme: "light",
    masteredIds: {},       // syllabusId -> true
    flashRatings: {},      // syllabusId -> "good" | "fuzzy" | "forgot"
    answers: {},           // obj uid -> "A" / "ABC"
    wrongIds: {},          // obj uid -> true
    favIds: {},            // obj uid -> true
    essayDrafts: {},       // essay uid -> string
    essayChecks: {},       // essay uid -> { idx: true }
    mockHistory: [],       // [{date, singleScore, multiScore, total}]
    paperRuns: {},         // paperId -> { objAns, subjDrafts, subjChecks, submitted, bestScore, lastDate }
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      return Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), JSON.parse(raw));
    } catch (err) {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }
  let STATE = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE));
    } catch (err) { /* ignore quota errors */ }
  }

  // UI transient state
  let currentTab = "dashboard";
  let kgFilter = "all";
  let kgSearch = "";
  let kgExpanded = { 0: true, 1: true, 2: true, 3: true, 4: false, 5: false, 6: false, 7: false };

  let memMode = "read"; // read | cloze | flash
  let memChapter = "essay123"; // all | essay123 | S | 0..7
  let memRevealAll = false;
  let flashIndex = 0;
  let flashFlipped = false;
  let flashDeck = [];

  let quizMode = "year"; // year | chapter | repeat | mock | wrong | fav
  let quizYear = EXAMS[0] ? EXAMS[0].examId : "2025-2026A";
  let quizChapter = "all";
  let quizShowAllAns = false;
  let mockPaper = null; // { questions, userAns, submitted, remainSec, timerId }

  let essaySub = "predicted"; // predicted | past | templates
  let essayChFilter = "all";
  let essayOnly123 = true;

  let csSub = "tables"; // tables | cases | repeats
  let csCaseCh = "all";

  let activePaperId = null;     // null = hall view
  let activePaperMode = "exam"; // exam | review
  let paperTimerId = null;
  let paperRemainSec = 120 * 60;
  let paperTimerPaused = false;

  const MOCK_PAPERS = EXTRA.mockPapers || [];

  function getCountdownParts() {
    const diff = EXAM_TARGET.getTime() - Date.now();
    if (diff <= 0) return { over: true, d: 0, h: 0, m: 0, s: 0, phase: "考试已开始/已结束，祝华科学子取得满分佳绩！" };
    const totalSec = Math.floor(diff / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    let phase = "";
    if (d >= 8) phase = "第一阶段：稳扎稳打 — 精读 1–3 章模板，过完 4–7 章选择排雷表";
    else if (d >= 3) phase = "第二阶段：套卷冲刺 — 到「套卷中心」限时刷完 A/B 押题卷与近3年真题";
    else phase = "终极急救：考前排雷 — 死磕 S 级关键词、10 大万能案例与错题本！";
    return { over: false, d, h, m, s, phase, urgent: d < 3 };
  }

  function updateCountdownUI() {
    const cd = getCountdownParts();
    const navEl = document.getElementById("navCountdown");
    if (navEl) {
      if (cd.over) navEl.textContent = "已到1.12考试时间";
      else navEl.textContent = `距1.12开考 ${cd.d}天${String(cd.h).padStart(2, "0")}时${String(cd.m).padStart(2, "0")}分`;
      navEl.classList.toggle("urgent", !!cd.urgent);
    }
    const dEl = document.getElementById("cdD");
    if (dEl) {
      dEl.textContent = String(cd.d).padStart(2, "0");
      document.getElementById("cdH").textContent = String(cd.h).padStart(2, "0");
      document.getElementById("cdM").textContent = String(cd.m).padStart(2, "0");
      document.getElementById("cdS").textContent = String(cd.s).padStart(2, "0");
      const pEl = document.getElementById("cdPhase");
      if (pEl) pEl.textContent = cd.phase;
    }
  }

  // PDF download hrefs (compatible with both file:// local bundle and HTTP/HTTPS GitHub Pages)
  const IS_LOCAL_FILE = window.location.protocol === "file:";
  const PDF_FULL_HREF = IS_LOCAL_FILE
    ? "../马原2026-2027期末详尽备考宝典（完整版）.pdf"
    : "mayuan-full-2026-2027.pdf";
  const PDF_POCKET_HREF = IS_LOCAL_FILE
    ? "../马原2026-2027考前急救背诵口袋本.pdf"
    : "mayuan-pocket-2026-2027.pdf";
  const PDF_FULL_NAME = "马原2026-2027期末详尽备考宝典（完整版）.pdf";
  const PDF_POCKET_NAME = "马原2026-2027考前急救背诵口袋本.pdf";

  function pdfLinkBtn(kind, cls, label, pos) {
    const href = kind === "full" ? PDF_FULL_HREF : PDF_POCKET_HREF;
    const dl = kind === "full" ? PDF_FULL_NAME : PDF_POCKET_NAME;
    return `<a class="${cls}" href="${esc(href)}" download="${esc(dl)}" data-pdf-dl="${esc(kind)}" data-pdf-pos="${esc(pos || "other")}" target="_blank" rel="noopener">${esc(label)}</a>`;
  }

  // Offline-safe Umami Cloud analytics helpers (only active on huwinghe.github.io)
  const ANALYTICS_ENABLED = !IS_LOCAL_FILE && window.location.hostname === "huwinghe.github.io";
  const TRACK_QUEUE = [];
  let trackFlushTimer = null;
  let trackFlushTries = 0;

  function flushTrackQueue() {
    if (!ANALYTICS_ENABLED) {
      TRACK_QUEUE.length = 0;
      return;
    }
    try {
      if (window.umami && typeof window.umami.track === "function") {
        while (TRACK_QUEUE.length) {
          const item = TRACK_QUEUE.shift();
          try {
            window.umami.track(item.name, item.data);
          } catch (err) { /* ignore analytics errors */ }
        }
        if (trackFlushTimer) {
          clearInterval(trackFlushTimer);
          trackFlushTimer = null;
        }
        return;
      }
    } catch (err) { /* ignore */ }
    trackFlushTries += 1;
    if (trackFlushTries >= 20 && trackFlushTimer) {
      clearInterval(trackFlushTimer);
      trackFlushTimer = null;
    }
  }

  function trackEvent(name, data) {
    if (!ANALYTICS_ENABLED) return;
    try {
      if (window.umami && typeof window.umami.track === "function") {
        window.umami.track(name, data);
      } else {
        if (TRACK_QUEUE.length < 30) {
          TRACK_QUEUE.push({ name, data });
        }
        if (!trackFlushTimer) {
          trackFlushTries = 0;
          trackFlushTimer = setInterval(flushTrackQueue, 500);
        }
      }
    } catch (err) { /* ignore analytics errors */ }
  }

  function detectEntryChannel() {
    try {
      const params = new URLSearchParams(window.location.search);
      const utm = params.get("utm_source");
      if (utm) return `UTM:${utm.slice(0, 40)}`;
    } catch (err) { /* ignore */ }
    const ua = navigator.userAgent || "";
    if (/MicroMessenger/i.test(ua)) return "微信扫码/分享";
    if (/QQ\/|MQQBrowser/i.test(ua)) return "QQ分享/内置浏览器";
    if (/DingTalk/i.test(ua)) return "钉钉";
    if (/Weibo/i.test(ua)) return "微博";
    if (/BiliApp/i.test(ua)) return "B站";
    if (/XiaoHongShu|discover/i.test(ua)) return "小红书";
    if (/aweme|Douyin/i.test(ua)) return "抖音";
    try {
      if (document.referrer) {
        const refHost = new URL(document.referrer).hostname;
        if (refHost && refHost !== window.location.hostname) {
          return `外部链接:${refHost}`;
        }
      }
    } catch (err) { /* ignore */ }
    return "直接访问(浏览器)";
  }

  function detectDeviceInfo() {
    const ua = navigator.userAgent || "";
    let device = "电脑";
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
      device = "平板";
    } else if (/Mobi|Android|iPhone|iPod|HarmonyOS/i.test(ua)) {
      device = "手机";
    }
    let os = "其他";
    if (/HarmonyOS|OpenHarmony/i.test(ua)) os = "HarmonyOS";
    else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
    else if (/Android/i.test(ua)) os = "Android";
    else if (/Windows/i.test(ua)) os = "Windows";
    else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
    return { device, os };
  }

  // Utilities
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 2400);
  }

  function highlightKeywords(text, keywords, mode, sid) {
    let html = esc(text);
    if (!keywords || !keywords.length) return html;
    // Sort longer keywords first to avoid nested partial replacements
    const sorted = [...new Set(keywords)].sort((a, b) => b.length - a.length);
    sorted.forEach((kw, idx) => {
      const ekw = esc(kw);
      if (!ekw || !html.includes(ekw)) return;
      if (mode === "cloze") {
        const cls = memRevealAll ? "cloze-blank revealed" : "cloze-blank";
        html = html.split(ekw).join(`<span class="${cls}" data-cloze="${sid}-${idx}" title="点击显示/隐藏">${ekw}</span>`);
      } else {
        html = html.split(ekw).join(`<span class="kw-highlight">${ekw}</span>`);
      }
    });
    return html;
  }

  function makeRingSVG(pct, color, label) {
    const r = 28;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
    return `
      <div class="ring-box">
        <svg width="70" height="70" viewBox="0 0 70 70">
          <circle cx="35" cy="35" r="${r}" stroke="rgba(255,255,255,0.22)" stroke-width="6" fill="none"/>
          <circle cx="35" cy="35" r="${r}" stroke="${color}" stroke-width="6" fill="none"
            stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
            transform="rotate(-90 35 35)"/>
          <text x="35" y="40" text-anchor="middle" fill="#fff" font-size="14" font-weight="800">${Math.round(pct)}%</text>
        </svg>
        <div class="ring-label">${esc(label)}</div>
      </div>`;
  }

  function tierBadge(tier) {
    if (tier === "S") return `<span class="badge badge-s">S级押题</span>`;
    if (tier === "A") return `<span class="badge badge-a">A级高频</span>`;
    if (tier === "B") return `<span class="badge badge-b">B级辅助</span>`;
    return `<span class="badge badge-choice">仅选择</span>`;
  }

  function getProgressStats() {
    const ch123 = SYLLABUS.filter((s) => s.chapter >= 1 && s.chapter <= 3);
    const ch123Done = ch123.filter((s) => STATE.masteredIds[s.id]).length;
    const allDone = SYLLABUS.filter((s) => STATE.masteredIds[s.id]).length;
    const objDone = Object.keys(STATE.answers).length;
    const objCorrect = ALL_OBJECTIVE.filter((q) => STATE.answers[q.uid] === q.answer).length;
    const wrongCount = Object.keys(STATE.wrongIds).length;
    const favCount = Object.keys(STATE.favIds).length;
    return {
      ch123Total: ch123.length,
      ch123Done,
      ch123Pct: ch123.length ? (ch123Done / ch123.length) * 100 : 0,
      allTotal: SYLLABUS.length,
      allDone,
      allPct: SYLLABUS.length ? (allDone / SYLLABUS.length) * 100 : 0,
      objTotal: ALL_OBJECTIVE.length,
      objDone,
      objPct: ALL_OBJECTIVE.length ? (objDone / ALL_OBJECTIVE.length) * 100 : 0,
      objAcc: objDone ? (objCorrect / objDone) * 100 : 0,
      wrongCount,
      favCount,
    };
  }

  // Modal & Drawer
  function openModal(title, html) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = html;
    document.getElementById("modalBackdrop").hidden = false;
  }
  function closeModal() {
    document.getElementById("modalBackdrop").hidden = true;
  }
  function openDrawer(sid) {
    const s = SYL_MAP[sid];
    if (!s) return;
    const isDone = !!STATE.masteredIds[s.id];
    const subjHits = s.pastHits.filter((h) => h.type === "short" || h.type === "material" || h.type === "essay");
    const objHits = s.pastHits.filter((h) => h.type === "single" || h.type === "multi");
    document.getElementById("drawerTitle").innerHTML = `${esc(s.id)} ${esc(s.title)}`;
    let html = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
        ${tierBadge(s.predictTier)}
        <span class="badge badge-muted">${esc(CHAPTER_SHORT[s.chapter])}</span>
        <span class="badge badge-muted">大题命中 ${subjHits.length} 次</span>
        <span class="badge badge-muted">选择命中 ${objHits.length} 次</span>
        <button class="btn btn-sm ${isDone ? "btn-green" : "btn-primary"}" id="drawerToggleMaster">
          ${isDone ? "✓ 已掌握（点击取消）" : "标记为已掌握"}
        </button>
      </div>
      <div class="drawer-section">
        <h4>官方复习提纲原文（2025级学生版PPT）</h4>
        <div class="verbatim-box">${s.outlineVerbatim.map((p) => `<p>${highlightKeywords(p, s.clozeKeywords, "read", s.id)}</p>`).join("")}</div>
        <div class="hook-box">记忆口诀：${esc(s.memoryHook)}</div>
      </div>
      <div class="drawer-section">
        <h4>选择题题眼与避坑提醒</h4>
        <ul class="trap-list">${s.choiceTraps.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      </div>
    `;
    if (s.essayGuide) {
      html += `
        <div class="drawer-section">
          <h4>材料分析题“总-分-总”套用模板</h4>
          <div class="verbatim-box" style="font-size:13px">${esc(s.essayGuide.materialTemplate)}</div>
        </div>
        <div class="drawer-section">
          <h4>论述题万能“联系实际”案例</h4>
          <ul class="trap-list">${s.essayGuide.realWorldCases.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
        </div>`;
    }
    if (s.pastHits.length) {
      html += `
        <div class="drawer-section">
          <h4>历年真题命中索引（${s.pastHits.length} 题）</h4>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${s.pastHits.map((h) => {
              const lbl = h.type === "single" ? "单选" : h.type === "multi" ? "多选" : h.type === "short" ? "简答" : h.type === "material" ? "材料" : "论述";
              return `<span class="badge ${h.type === "material" ? "badge-a" : h.type === "essay" ? "badge-choice" : h.type === "short" ? "badge-b" : "badge-muted"}">${esc(h.examId)} ${lbl}${h.no}</span>`;
            }).join("")}
          </div>
        </div>`;
    }
    document.getElementById("drawerBody").innerHTML = html;
    document.getElementById("drawerBackdrop").hidden = false;
    document.getElementById("detailDrawer").classList.add("open");
    document.getElementById("detailDrawer").setAttribute("aria-hidden", "false");
    document.getElementById("drawerToggleMaster").onclick = () => {
      if (STATE.masteredIds[s.id]) delete STATE.masteredIds[s.id];
      else STATE.masteredIds[s.id] = true;
      saveState();
      openDrawer(s.id);
      renderCurrentTab();
      showToast(STATE.masteredIds[s.id] ? "已标记掌握！" : "已取消掌握标记");
    };
  }
  function closeDrawer() {
    document.getElementById("drawerBackdrop").hidden = true;
    document.getElementById("detailDrawer").classList.remove("open");
    document.getElementById("detailDrawer").setAttribute("aria-hidden", "true");
  }

  // ==================== VIEW 1: DASHBOARD ====================
  function renderDashboard() {
    const el = document.getElementById("view-dashboard");
    const st = getProgressStats();

    // Build 29 x 7 heatmap matrix for Ch 1-3
    const ch123 = SYLLABUS.filter((s) => s.chapter >= 1 && s.chapter <= 3);
    const examIds = EXAMS.map((e) => e.examId);
    let hmRows = "";
    ch123.forEach((s) => {
      const cells = examIds.map((eid) => {
        const hits = s.pastHits.filter((h) => h.examId === eid && (h.type === "short" || h.type === "material" || h.type === "essay"));
        if (!hits.length) return `<td><span class="hm-empty">—</span></td>`;
        return `<td>${hits.map((h) => {
          const cls = h.type === "material" ? "hm-m" : h.type === "essay" ? "hm-e" : "hm-s";
          const code = h.type === "material" ? `材${h.no}` : h.type === "essay" ? `论${h.no}` : `简${h.no}`;
          return `<button class="hm-chip ${cls}" data-hm-uid="${eid}-${h.type[0].toUpperCase()}${h.no}" title="点击查看当年原题与满分答案">${code}</button>`;
        }).join("")}</td>`;
      }).join("");
      const subjTotal = s.pastHits.filter((h) => h.type === "short" || h.type === "material" || h.type === "essay").length;
      hmRows += `<tr class="${s.predictTier === "S" ? "hm-row-s" : ""}">
        <td class="kp-cell" data-open-sid="${s.id}" title="${esc(s.id + ' ' + s.title)}">
          ${tierBadge(s.predictTier)} <strong style="margin-left:4px">${esc(s.id)}</strong> ${esc(s.title)}
        </td>
        ${cells}
        <td><strong>${subjTotal}</strong></td>
      </tr>`;
    });

    // Objective distribution bar chart SVG
    const chObjCounts = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => ({
      ch: c,
      name: CHAPTER_SHORT[c],
      cnt: ALL_OBJECTIVE.filter((q) => q.chapter === c).length,
    }));
    const maxCnt = Math.max(1, ...chObjCounts.map((d) => d.cnt));
    const barSvg = `
      <svg viewBox="0 0 560 245" width="100%" style="display:block;max-height:260px">
        ${chObjCounts.map((d, i) => {
          const y = 14 + i * 28;
          const w = (d.cnt / maxCnt) * 390;
          const fill = d.ch >= 1 && d.ch <= 3 ? "#A61B29" : "#1F3A5F";
          return `
            <text x="58" y="${y + 15}" text-anchor="end" fill="currentColor" font-size="12" font-weight="600">${d.name}</text>
            <rect x="68" y="${y}" width="390" height="20" rx="4" fill="var(--bg-soft)"/>
            <rect x="68" y="${y}" width="${w.toFixed(1)}" height="20" rx="4" fill="${fill}"/>
            <text x="${(68 + w + 8).toFixed(1)}" y="${y + 15}" fill="currentColor" font-size="12" font-weight="700">${d.cnt} 题${d.ch === 5 ? " (防冷门)" : ""}</text>
          `;
        }).join("")}
      </svg>`;

    // S-tier quick pills
    const sTierList = ch123.filter((s) => s.predictTier === "S");
    const repeatCount = ALL_OBJECTIVE.filter((q) => q.isRepeat).length;

    el.innerHTML = `
      <div class="page-hero">
        <svg class="hero-bg-art" viewBox="0 0 420 180" fill="none" aria-hidden="true">
          <path d="M0 180 L75 95 L135 140 L215 48 L295 128 L355 78 L420 180 Z" stroke="#FFE09B" stroke-width="2" fill="rgba(255,255,255,0.08)"/>
          <path d="M330 62 C310 38, 286 36, 280 54 C298 56, 314 62, 330 70 Z" fill="#F0C45C"/>
          <path d="M330 62 C350 38, 374 36, 380 54 C362 56, 346 62, 330 70 Z" fill="#FFE09B"/>
          <circle cx="380" cy="34" r="18" stroke="#FFE09B" stroke-width="1.2" stroke-dasharray="4 3"/>
        </svg>
        <div class="hero-left">
          <div class="hero-motto">华中科技大学 HUST · 明德厚学 · 求是创新</div>
          <h1>《马克思主义基本原理》期末备考驾驶舱</h1>
          <p>依据 2025级复习提纲（48考点）× 最新题型 × 7套历年真题（199题）+ 2套华科全真押题卷（60题）打造。聚焦第 1–3 章大题核心，喻家山下稳拿高分！</p>
          <div class="hero-tags">
            <span class="hero-tag">单选 15×2 = 30分（全章）</span>
            <span class="hero-tag">多选 10×2 = 20分（漏错0分）</span>
            <span class="hero-tag">材料 2×10 + 论述 3×10 = 50分（仅1–3章）</span>
            <button class="hero-tag" id="heroGoPapers" style="cursor:pointer;background:rgba(240,196,92,0.28);border-color:#F0C45C;font-weight:700">→ 进入套卷中心（真题+押题）</button>
            ${pdfLinkBtn("full", "hero-tag hero-dl", "⬇ 下载完整版PDF (90页)", "首页顶部")}
            ${pdfLinkBtn("pocket", "hero-tag hero-dl", "⬇ 下载口袋本PDF (9页)", "首页顶部")}
          </div>
        </div>
        <div class="hero-right">
          <div class="cd-panel">
            <div class="cd-head">2027年1月12日（周二）14:30 开考倒计时</div>
            <div class="cd-grid">
              <div class="cd-cell"><strong id="cdD">--</strong><span>天</span></div>
              <div class="cd-cell"><strong id="cdH">--</strong><span>时</span></div>
              <div class="cd-cell"><strong id="cdM">--</strong><span>分</span></div>
              <div class="cd-cell"><strong id="cdS">--</strong><span>秒</span></div>
            </div>
            <div class="cd-phase" id="cdPhase">正在计算备考冲刺阶段…</div>
          </div>
          <div class="hero-rings">
            ${makeRingSVG(st.ch123Pct, "#F2CE74", "1–3章掌握")}
            ${makeRingSVG(st.objPct, "#6EE7B7", "真题刷题")}
          </div>
        </div>
      </div>

      <div class="grid-4">
        <div class="stat-card accent-red">
          <div class="stat-label">核心大题范围（1–3章）</div>
          <div class="stat-value">${st.ch123Done} / ${st.ch123Total}</div>
          <div class="stat-note">已掌握考点 · 其中 S级押题 ${sTierList.length} 个</div>
        </div>
        <div class="stat-card accent-blue">
          <div class="stat-label">历年选择题库（全章）</div>
          <div class="stat-value">${st.objDone} / ${st.objTotal}</div>
          <div class="stat-note">正确率 ${st.objDone ? st.objAcc.toFixed(1) + "%" : "未开始"} · 复现题 ${repeatCount} 道</div>
        </div>
        <div class="stat-card accent-gold">
          <div class="stat-label">主观题与押题库</div>
          <div class="stat-value">49 + 10</div>
          <div class="stat-note">49道历年主观 + 2套10题押题</div>
        </div>
        <div class="stat-card accent-green">
          <div class="stat-label">错题本 / 收藏夹</div>
          <div class="stat-value">${st.wrongCount} / ${st.favCount}</div>
          <div class="stat-note">已模考 ${STATE.mockHistory.length} 次 · 点击去刷题巩固</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">2026-2027 S级轮空核心押题清单（第 1–3 章必背满分模板）</h2>
            <div class="card-sub">新题型近两年大题结构高度固定：材料1(第1章) + 材料2(第3章) + 论述1(第1章) + 论述2(第2章) + 论述3(第3章)，且具体考点零重复。</div>
          </div>
          <button class="btn btn-primary btn-sm" id="dashGoPred">直达押题演练 →</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${sTierList.map((s) => `<button class="btn btn-sm" data-open-sid="${s.id}" style="border-color:var(--gold);background:var(--gold-soft);color:var(--gold-ink)">★ ${esc(s.id)} ${esc(s.title)}</button>`).join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">第 1–3 章大题命题频次热力矩阵（29 考点 × 7 套历年真题）</h2>
            <div class="card-sub">点击任意色块查看当年原题与满分采分答案；点击左侧知识点名展开完整背诵抽屉。</div>
          </div>
          <div class="legend">
            <span class="legend-item"><span class="legend-dot hm-m"></span>材料分析</span>
            <span class="legend-item"><span class="legend-dot hm-e"></span>论述题</span>
            <span class="legend-item"><span class="legend-dot hm-s"></span>简答题(旧卷)</span>
            <span class="legend-item"><span class="legend-dot" style="background:rgba(184,134,11,0.22);border:1px solid var(--gold)"></span>S级轮空高亮</span>
          </div>
        </div>
        <div class="heatmap-wrap">
          <table class="heatmap-table" id="heatmapTable">
            <thead>
              <tr>
                <th style="text-align:left;min-width:240px">知识点（第 1–3 章，共 29 个）</th>
                ${examIds.map((id) => `<th>${esc(id)}</th>`).join("")}
                <th>累计</th>
              </tr>
            </thead>
            <tbody>${hmRows}</tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">各章历年选择题分布（共 150 题）</h2>
            <span class="card-sub">红=1–3章 · 蓝=导论及4–7章</span>
          </div>
          ${barSvg}
        </div>
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">高频原题复现雷达（考前白捡分）</h2>
            <button class="btn btn-sm" id="dashGoRepeat">专刷复现题 →</button>
          </div>
          <div>
            ${EXTRA.repeatGroups.slice(0, 5).map((r) => `
              <div class="repeat-item">
                <div>
                  <strong>${esc(r.topic)}</strong>
                  <div style="font-size:12px;color:var(--ink-3)">${esc(r.answerNote)}</div>
                </div>
                <span class="badge badge-repeat">${r.occurrences.length} 次</span>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;

    el.querySelectorAll("[data-open-sid]").forEach((node) => {
      node.addEventListener("click", () => openDrawer(node.getAttribute("data-open-sid")));
    });
    el.querySelectorAll("[data-hm-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.getAttribute("data-hm-uid");
        const q = ALL_SUBJECTIVE.find((x) => x.uid === uid);
        if (!q) return;
        openModal(`${q.examTitle} · ${q.typeLabel} ${q.no}`, `
          <div style="margin-bottom:8px">${q.in2026EssayScope ? '<span class="badge badge-a">1–3章 · 今年大题范围</span>' : '<span class="badge badge-choice">今年大题不考</span>'} <span class="badge badge-muted">建议分值 ${q.score} 分</span></div>
          ${q.material ? `<div class="essay-material">${esc(q.material)}</div>` : ""}
          <div class="essay-question">${esc(q.question)}</div>
          <h4 style="margin:12px 0 6px;font-size:13px;color:var(--primary)">采分点拆解</h4>
          <ul class="trap-list">${q.scoringPoints.map((p) => `<li><strong>(${p.score}分)</strong> ${esc(p.point)}</li>`).join("")}</ul>
          <h4 style="margin:12px 0 6px;font-size:13px;color:var(--green)">参考满分答案</h4>
          <div class="model-answer">${esc(q.modelAnswer)}</div>
        `);
      });
    });
    document.getElementById("dashGoPred").onclick = () => switchTab("essay");
    document.getElementById("dashGoRepeat").onclick = () => { quizMode = "repeat"; switchTab("quiz"); };
    const hgp = document.getElementById("heroGoPapers");
    if (hgp) hgp.onclick = () => { activePaperId = null; switchTab("papers"); };
    updateCountdownUI();
  }

  // ==================== VIEW 2: KNOWLEDGE GRAPH ====================
  function renderGraph() {
    const el = document.getElementById("view-graph");
    const kw = kgSearch.trim().toLowerCase();

    const filtered = SYLLABUS.filter((s) => {
      if (kgFilter === "essay123" && !(s.chapter >= 1 && s.chapter <= 3)) return false;
      if (kgFilter === "S" && s.predictTier !== "S") return false;
      if (kgFilter === "choice" && s.scope !== "choice_only") return false;
      if (kgFilter === "unmastered" && STATE.masteredIds[s.id]) return false;
      if (kw) {
        const hay = [s.id, s.title, s.memoryHook, ...s.outlineVerbatim, ...s.choiceTraps].join(" ").toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const grouped = {};
    filtered.forEach((s) => {
      if (!grouped[s.chapter]) grouped[s.chapter] = [];
      grouped[s.chapter].push(s);
    });

    const chaptersHtml = [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => grouped[c] && grouped[c].length).map((c) => {
      const items = grouped[c];
      const isEssayZone = c >= 1 && c <= 3;
      const doneCnt = items.filter((s) => STATE.masteredIds[s.id]).length;
      const expanded = kw ? true : !!kgExpanded[c];
      return `
        <div class="kg-chapter ${isEssayZone ? "zone-essay" : "zone-choice"}">
          <div class="kg-chapter-header" data-kg-toggle="${c}">
            <div class="kg-ch-title">
              <span>${expanded ? "▼" : "▶"} ${esc(CHAPTER_NAMES[c])}</span>
              ${isEssayZone ? '<span class="badge badge-a">大题+选择 双考区</span>' : '<span class="badge badge-choice">仅选择区</span>'}
            </div>
            <div style="font-size:12px;color:var(--ink-2)">掌握 ${doneCnt} / ${items.length}</div>
          </div>
          ${expanded ? `
            <div class="kg-nodes">
              ${items.map((s) => {
                const subj = s.pastHits.filter((h) => h.type !== "single" && h.type !== "multi").length;
                const obj = s.pastHits.filter((h) => h.type === "single" || h.type === "multi").length;
                const done = !!STATE.masteredIds[s.id];
                return `
                  <div class="kg-node tier-${s.predictTier} ${done ? "mastered" : ""}" data-open-sid="${s.id}">
                    <div class="kg-node-top">
                      <span class="kg-node-id">${esc(s.id)} ${done ? "✓ 已掌握" : ""}</span>
                      ${tierBadge(s.predictTier)}
                    </div>
                    <div class="kg-node-title">${esc(s.title)}</div>
                    <div class="kg-node-meta">
                      <span>大题 ${subj} · 选择 ${obj}</span>
                      <span>点击展开详情 →</span>
                    </div>
                  </div>`;
              }).join("")}
            </div>` : ""}
        </div>`;
    }).join("");

    el.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-sm ${kgFilter === "all" ? "active" : ""}" data-kgf="all">全部 (${SYLLABUS.length})</button>
          <button class="btn btn-sm ${kgFilter === "essay123" ? "active" : ""}" data-kgf="essay123">1–3章大题必背 (29)</button>
          <button class="btn btn-sm ${kgFilter === "S" ? "active" : ""}" data-kgf="S">仅S级押题</button>
          <button class="btn btn-sm ${kgFilter === "choice" ? "active" : ""}" data-kgf="choice">导论/4–7章仅选择 (19)</button>
          <button class="btn btn-sm ${kgFilter === "unmastered" ? "active" : ""}" data-kgf="unmastered">未掌握</button>
        </div>
        <div class="toolbar-group">
          <input type="text" class="search-input" id="kgSearchInput" placeholder="搜索考点 / 原话 / 口诀..." value="${esc(kgSearch)}" />
          <button class="btn btn-sm" id="kgExpandAll">全展开</button>
          <button class="btn btn-sm" id="kgCollapseAll">全折叠</button>
        </div>
      </div>
      <div class="kg-layout">${chaptersHtml || '<div class="card">没有匹配的知识点，请调整筛选条件。</div>'}</div>
    `;

    el.querySelectorAll("[data-kgf]").forEach((b) => {
      b.onclick = () => { kgFilter = b.getAttribute("data-kgf"); renderGraph(); };
    });
    el.querySelectorAll("[data-kg-toggle]").forEach((h) => {
      h.onclick = () => {
        const c = h.getAttribute("data-kg-toggle");
        kgExpanded[c] = !kgExpanded[c];
        renderGraph();
      };
    });
    el.querySelectorAll("[data-open-sid]").forEach((n) => {
      n.onclick = () => openDrawer(n.getAttribute("data-open-sid"));
    });
    const si = document.getElementById("kgSearchInput");
    si.oninput = (e) => { kgSearch = e.target.value; renderGraph(); document.getElementById("kgSearchInput").focus(); };
    document.getElementById("kgExpandAll").onclick = () => { [0,1,2,3,4,5,6,7].forEach((c) => kgExpanded[c] = true); renderGraph(); };
    document.getElementById("kgCollapseAll").onclick = () => { [0,1,2,3,4,5,6,7].forEach((c) => kgExpanded[c] = false); renderGraph(); };
  }

  // ==================== VIEW 3: MEMORIZE & FLASHCARDS ====================
  function getMemFiltered() {
    return SYLLABUS.filter((s) => {
      if (memChapter === "essay123") return s.chapter >= 1 && s.chapter <= 3;
      if (memChapter === "S") return s.predictTier === "S";
      if (memChapter === "choice") return s.scope === "choice_only";
      if (memChapter === "all") return true;
      return String(s.chapter) === memChapter;
    });
  }

  function renderMemorize() {
    const el = document.getElementById("view-memorize");
    const items = getMemFiltered();

    let bodyHtml = "";
    if (memMode === "flash") {
      if (!flashDeck.length || flashDeck._key !== memChapter) {
        flashDeck = items.map((s) => s.id);
        flashDeck._key = memChapter;
        flashIndex = 0;
        flashFlipped = false;
      }
      const curId = flashDeck[flashIndex % Math.max(1, flashDeck.length)];
      const cur = SYL_MAP[curId];
      if (!cur) {
        bodyHtml = `<div class="card">当前筛选没有闪卡。</div>`;
      } else {
        const rating = STATE.flashRatings[cur.id];
        bodyHtml = `
          <div class="flashcard-stage">
            <div style="font-size:13px;color:var(--ink-2);margin-bottom:8px">
              卡片 <strong>${flashIndex + 1} / ${flashDeck.length}</strong> · 点击卡片翻转查看背诵原文
              ${rating ? ` · 上次自评：<span class="badge ${rating === "good" ? "badge-green" : rating === "fuzzy" ? "badge-b" : "badge-a"}">${rating === "good" ? "已记住" : rating === "fuzzy" ? "较模糊" : "待重背"}</span>` : ""}
            </div>
            <div class="flashcard-box ${flashFlipped ? "back" : "front"}" id="flashCardBox">
              ${!flashFlipped ? `
                <div style="display:flex;gap:8px">${tierBadge(cur.predictTier)} <span class="badge badge-muted">${esc(CHAPTER_SHORT[cur.chapter])} · ${esc(cur.id)}</span></div>
                <div class="flashcard-prompt">${esc(cur.title)}</div>
                <div style="font-size:13px;color:var(--ink-3)">试着用自己的话背出核心要点与口诀，再点击翻转核对</div>
              ` : `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                  <strong>${esc(cur.id)} ${esc(cur.title)}</strong>
                  ${tierBadge(cur.predictTier)}
                </div>
                <div class="verbatim-box">${cur.outlineVerbatim.map((p) => `<p>${highlightKeywords(p, cur.clozeKeywords, "read", cur.id)}</p>`).join("")}</div>
                <div class="hook-box">口诀：${esc(cur.memoryHook)}</div>
              `}
            </div>
            <div class="flashcard-controls">
              <button class="btn" id="fcPrev">← 上一张</button>
              <button class="btn btn-primary" id="fcFlip">${flashFlipped ? "翻回正面" : "翻转看答案"}</button>
              <button class="btn" id="fcNext">下一张 →</button>
              <button class="btn" id="fcShuffle">随机打乱</button>
            </div>
            ${flashFlipped ? `
              <div class="flashcard-controls">
                <button class="btn btn-sm" style="border-color:var(--danger);color:var(--danger)" data-fcr="forgot">忘记了（稍后再看）</button>
                <button class="btn btn-sm" style="border-color:var(--amber);color:var(--amber)" data-fcr="fuzzy">有点模糊</button>
                <button class="btn btn-sm btn-green" data-fcr="good">稳稳记住（同步标记掌握）</button>
              </div>` : ""}
          </div>`;
      }
    } else {
      bodyHtml = items.map((s) => {
        const done = !!STATE.masteredIds[s.id];
        return `
          <div class="mem-card ${done ? "mastered" : ""}">
            <div class="mem-head">
              <div class="mem-title">${esc(s.id)} ${esc(s.title)} ${tierBadge(s.predictTier)} <span class="badge badge-muted">${esc(CHAPTER_SHORT[s.chapter])}</span></div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-sm" data-open-sid="${s.id}">详情/模板</button>
                <button class="btn btn-sm ${done ? "btn-green" : ""}" data-toggle-master="${s.id}">${done ? "✓ 已掌握" : "标记掌握"}</button>
              </div>
            </div>
            <div class="verbatim-box">${s.outlineVerbatim.map((p) => `<p>${highlightKeywords(p, s.clozeKeywords, memMode, s.id)}</p>`).join("")}</div>
            <div class="hook-box">口诀：${esc(s.memoryHook)}</div>
          </div>`;
      }).join("");
    }

    el.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-sm ${memMode === "read" ? "active" : ""}" data-mm="read">精读高亮模式</button>
          <button class="btn btn-sm ${memMode === "cloze" ? "active" : ""}" data-mm="cloze">挖空默写模式</button>
          <button class="btn btn-sm ${memMode === "flash" ? "active" : ""}" data-mm="flash">闪卡抽背模式</button>
          ${memMode === "cloze" ? `<button class="btn btn-sm btn-gold" id="btnToggleRevealAll">${memRevealAll ? "全部重新挖空" : "一键显露全部"}</button>` : ""}
        </div>
        <div class="toolbar-group">
          <select class="select-input" id="memChSelect">
            <option value="essay123" ${memChapter === "essay123" ? "selected" : ""}>第 1–3 章大题核心（29点）</option>
            <option value="S" ${memChapter === "S" ? "selected" : ""}>仅 S 级押题核心</option>
            <option value="all" ${memChapter === "all" ? "selected" : ""}>全部章节（48点）</option>
            <option value="choice" ${memChapter === "choice" ? "selected" : ""}>导论及 4–7 章仅选择（19点）</option>
            ${[0,1,2,3,4,5,6,7].map((c) => `<option value="${c}" ${memChapter === String(c) ? "selected" : ""}>${esc(CHAPTER_SHORT[c])}</option>`).join("")}
          </select>
        </div>
      </div>
      ${bodyHtml}
    `;

    el.querySelectorAll("[data-mm]").forEach((b) => {
      b.onclick = () => { memMode = b.getAttribute("data-mm"); renderMemorize(); };
    });
    document.getElementById("memChSelect").onchange = (e) => {
      memChapter = e.target.value;
      flashDeck = [];
      renderMemorize();
    };
    const rbtn = document.getElementById("btnToggleRevealAll");
    if (rbtn) rbtn.onclick = () => { memRevealAll = !memRevealAll; renderMemorize(); };

    el.querySelectorAll(".cloze-blank").forEach((sp) => {
      sp.onclick = () => sp.classList.toggle("revealed");
    });
    el.querySelectorAll("[data-open-sid]").forEach((b) => {
      b.onclick = () => openDrawer(b.getAttribute("data-open-sid"));
    });
    el.querySelectorAll("[data-toggle-master]").forEach((b) => {
      b.onclick = () => {
        const sid = b.getAttribute("data-toggle-master");
        if (STATE.masteredIds[sid]) delete STATE.masteredIds[sid];
        else STATE.masteredIds[sid] = true;
        saveState();
        renderMemorize();
      };
    });

    if (memMode === "flash" && flashDeck.length) {
      const box = document.getElementById("flashCardBox");
      if (box) box.onclick = () => { flashFlipped = !flashFlipped; renderMemorize(); };
      document.getElementById("fcFlip").onclick = () => { flashFlipped = !flashFlipped; renderMemorize(); };
      document.getElementById("fcPrev").onclick = () => { flashIndex = (flashIndex - 1 + flashDeck.length) % flashDeck.length; flashFlipped = false; renderMemorize(); };
      document.getElementById("fcNext").onclick = () => { flashIndex = (flashIndex + 1) % flashDeck.length; flashFlipped = false; renderMemorize(); };
      document.getElementById("fcShuffle").onclick = () => {
        for (let i = flashDeck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [flashDeck[i], flashDeck[j]] = [flashDeck[j], flashDeck[i]];
        }
        flashIndex = 0; flashFlipped = false; renderMemorize();
        showToast("已随机打乱闪卡顺序");
      };
      el.querySelectorAll("[data-fcr]").forEach((b) => {
        b.onclick = () => {
          const r = b.getAttribute("data-fcr");
          const curId = flashDeck[flashIndex];
          STATE.flashRatings[curId] = r;
          if (r === "good") STATE.masteredIds[curId] = true;
          saveState();
          flashIndex = (flashIndex + 1) % flashDeck.length;
          flashFlipped = false;
          renderMemorize();
        };
      });
    }
  }

  // ==================== VIEW 4: QUIZ & MOCK EXAM ====================
  function startMockExam() {
    if (mockPaper && mockPaper.timerId) clearInterval(mockPaper.timerId);
    const singles = ALL_OBJECTIVE.filter((q) => q.qtype === "single");
    const multis = ALL_OBJECTIVE.filter((q) => q.qtype === "multi");
    const shuffle = (arr) => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    const picked = [...shuffle(singles).slice(0, 15), ...shuffle(multis).slice(0, 10)];
    mockPaper = {
      questions: picked,
      userAns: {},
      submitted: false,
      remainSec: 30 * 60,
      timerId: null,
    };
    mockPaper.timerId = setInterval(() => {
      if (!mockPaper || mockPaper.submitted) {
        if (mockPaper) clearInterval(mockPaper.timerId);
        return;
      }
      mockPaper.remainSec--;
      const tEl = document.getElementById("mockTimer");
      if (tEl) {
        const m = String(Math.floor(Math.max(0, mockPaper.remainSec) / 60)).padStart(2, "0");
        const s = String(Math.max(0, mockPaper.remainSec) % 60).padStart(2, "0");
        tEl.textContent = `${m}:${s}`;
      }
      if (mockPaper.remainSec <= 0) submitMockExam();
    }, 1000);
    renderQuiz();
  }

  function submitMockExam() {
    if (!mockPaper || mockPaper.submitted) return;
    mockPaper.submitted = true;
    clearInterval(mockPaper.timerId);
    let singleScore = 0, multiScore = 0;
    mockPaper.questions.forEach((q) => {
      const ua = mockPaper.userAns[q.uid] || "";
      STATE.answers[q.uid] = ua;
      if (ua === q.answer) {
        if (q.qtype === "single") singleScore += 2;
        else multiScore += 2;
      } else if (ua) {
        STATE.wrongIds[q.uid] = true;
      }
    });
    STATE.mockHistory.unshift({
      date: new Date().toLocaleString("zh-CN"),
      singleScore,
      multiScore,
      total: singleScore + multiScore,
    });
    saveState();
    renderQuiz();
    showToast(`模考交卷完成！得分 ${singleScore + multiScore} / 50`);
  }

  function getQuizList() {
    if (quizMode === "year") return ALL_OBJECTIVE.filter((q) => q.examId === quizYear);
    if (quizMode === "chapter") return quizChapter === "all" ? ALL_OBJECTIVE : ALL_OBJECTIVE.filter((q) => String(q.chapter) === quizChapter);
    if (quizMode === "repeat") return ALL_OBJECTIVE.filter((q) => q.isRepeat);
    if (quizMode === "wrong") return ALL_OBJECTIVE.filter((q) => STATE.wrongIds[q.uid]);
    if (quizMode === "fav") return ALL_OBJECTIVE.filter((q) => STATE.favIds[q.uid]);
    return [];
  }

  function renderQuizCard(q, idx, isMock) {
    const ua = isMock ? (mockPaper.userAns[q.uid] || "") : (STATE.answers[q.uid] || "");
    const showRes = isMock ? mockPaper.submitted : (quizShowAllAns || (q.qtype === "single" && !!ua) || (q.qtype === "multi" && !!ua && !!renderQuizCard._checked[q.uid]));
    const isCorrect = ua === q.answer;
    const isFav = !!STATE.favIds[q.uid];

    const optsHtml = ["A", "B", "C", "D"].map((k) => {
      const selected = ua.includes(k);
      let cls = "quiz-opt";
      if (showRes) {
        if (q.answer.includes(k)) cls += " opt-correct";
        else if (selected && !q.answer.includes(k)) cls += " opt-wrong";
      } else if (selected) {
        cls += " selected";
      }
      return `<button type="button" class="${cls}" data-q-uid="${q.uid}" data-q-key="${k}" data-q-type="${q.qtype}" data-is-mock="${isMock ? 1 : 0}">
        <span class="quiz-opt-key">${k}</span>
        <span>${esc(q.options[k])}</span>
      </button>`;
    }).join("");

    return `
      <div class="quiz-card ${showRes ? (isCorrect ? "correct" : (ua ? "wrong" : "")) : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <span class="badge ${q.qtype === "single" ? "badge-choice" : "badge-a"}">${q.qtypeLabel}</span>
            <span class="badge badge-muted">${esc(q.examId)} #${q.no}</span>
            <span class="badge badge-muted">${esc(CHAPTER_SHORT[q.chapter])} · ${esc(q.syllabusId)}</span>
            ${q.isRepeat ? `<span class="badge badge-repeat">🔥 复现题</span>` : ""}
          </div>
          ${!isMock ? `<button class="btn btn-sm" data-fav="${q.uid}">${isFav ? "★ 已收藏" : "☆ 收藏"}</button>` : ""}
        </div>
        <div class="quiz-stem">${idx + 1}. ${esc(q.stem)}</div>
        <div class="quiz-options">${optsHtml}</div>
        ${(!isMock && q.qtype === "multi" && !showRes) ? `<div style="margin-top:10px"><button class="btn btn-primary btn-sm" data-check-multi="${q.uid}">确认多选答案（已选：${ua || "无"}）</button></div>` : ""}
        ${showRes ? `
          <div class="quiz-feedback ${isCorrect ? "fb-ok" : "fb-bad"}">
            <div><strong>${isCorrect ? "✓ 回答正确" : (ua ? "✗ 回答错误" : "答案参考")}</strong> · 正确答案：<strong>${q.answer}</strong> ${ua ? `· 你的答案：${ua}` : ""} ${q.repeatNote ? `<span style="color:#C2410C;font-weight:600">（${esc(q.repeatNote)}）</span>` : ""}</div>
            <div style="margin-top:4px">${esc(q.explanation)}</div>
          </div>` : ""}
      </div>`;
  }
  renderQuizCard._checked = {};

  function renderQuiz() {
    const el = document.getElementById("view-quiz");
    let controlsHtml = "";
    let bodyHtml = "";

    if (quizMode === "year") {
      controlsHtml = `<select class="select-input" id="quizYearSel">
        ${EXAMS.map((e) => `<option value="${e.examId}" ${quizYear === e.examId ? "selected" : ""}>${esc(e.title)}（${e.single.length + e.multi.length}题）</option>`).join("")}
      </select>`;
    } else if (quizMode === "chapter") {
      controlsHtml = `<select class="select-input" id="quizChSel">
        <option value="all" ${quizChapter === "all" ? "selected" : ""}>全部章节（150题）</option>
        ${[0,1,2,3,4,5,6,7].map((c) => `<option value="${c}" ${quizChapter === String(c) ? "selected" : ""}>${esc(CHAPTER_SHORT[c])}（${ALL_OBJECTIVE.filter((q) => q.chapter === c).length}题）</option>`).join("")}
      </select>`;
    }

    if (quizMode === "mock") {
      if (!mockPaper) {
        bodyHtml = `
          <div class="card" style="text-align:center;padding:36px 20px">
            <h2 style="font-family:var(--font-serif);margin-top:0">2026-2027 客观题全真模拟考</h2>
            <p style="color:var(--ink-2);max-width:560px;margin:0 auto 18px">按今年官方题型随机抽取 <strong>15道单选题（×2分=30分）+ 10道多选题（×2分=20分）</strong>，共 <strong>50分</strong>。<br/>严格执行“多选漏选、错选均不得分”规则，限时 30 分钟，交卷后自动生成分章节诊断并录入错题本。</p>
            <button class="btn btn-primary" id="btnStartMock" style="font-size:15px;padding:10px 26px">立即开考 →</button>
          </div>`;
      } else {
        const m = String(Math.floor(Math.max(0, mockPaper.remainSec) / 60)).padStart(2, "0");
        const s = String(Math.max(0, mockPaper.remainSec) % 60).padStart(2, "0");
        let summaryHtml = "";
        if (mockPaper.submitted) {
          let ss = 0, ms = 0;
          const byCh = {};
          mockPaper.questions.forEach((q) => {
            if (!byCh[q.chapter]) byCh[q.chapter] = { ok: 0, tot: 0 };
            byCh[q.chapter].tot++;
            if ((mockPaper.userAns[q.uid] || "") === q.answer) {
              byCh[q.chapter].ok++;
              if (q.qtype === "single") ss += 2; else ms += 2;
            }
          });
          summaryHtml = `
            <div class="mock-summary">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
                <div>
                  <h3 style="margin:0;font-family:var(--font-serif);color:var(--primary)">模考成绩：${ss + ms} / 50 分</h3>
                  <div style="font-size:13px;color:var(--ink-2)">单选 ${ss}/30 分 · 多选 ${ms}/20 分（漏错0分）</div>
                </div>
                <button class="btn btn-primary btn-sm" id="btnStartMock">再考一套</button>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
                ${Object.keys(byCh).sort().map((c) => `<span class="badge badge-muted">${CHAPTER_SHORT[c]}：${byCh[c].ok}/${byCh[c].tot}</span>`).join("")}
              </div>
            </div>`;
        }
        bodyHtml = `
          <div class="toolbar">
            <div class="toolbar-group">
              <strong>全真模考进行中</strong>
              <span class="quiz-timer" id="mockTimer">${m}:${s}</span>
            </div>
            <div class="toolbar-group">
              ${!mockPaper.submitted ? `<button class="btn btn-primary" id="btnSubmitMock">交卷评分</button>` : `<button class="btn" id="btnStartMock2">重新抽卷</button>`}
            </div>
          </div>
          ${summaryHtml}
          ${mockPaper.questions.map((q, i) => renderQuizCard(q, i, true)).join("")}
        `;
      }
    } else {
      const list = getQuizList();
      bodyHtml = list.length
        ? list.map((q, i) => renderQuizCard(q, i, false)).join("")
        : `<div class="card" style="text-align:center;color:var(--ink-3);padding:32px">${quizMode === "wrong" ? "太棒了！错题本目前是空的。" : quizMode === "fav" ? "还没有收藏题目，刷题时点击右上角☆收藏即可。" : "当前筛选无题目。"}</div>`;
    }

    el.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-sm ${quizMode === "year" ? "active" : ""}" data-qm="year">按年份刷题</button>
          <button class="btn btn-sm ${quizMode === "chapter" ? "active" : ""}" data-qm="chapter">按章节刷题</button>
          <button class="btn btn-sm ${quizMode === "repeat" ? "active" : ""}" data-qm="repeat">🔥 复现题专刷</button>
          <button class="btn btn-sm ${quizMode === "mock" ? "active" : ""}" data-qm="mock">全真模拟考 (50分)</button>
          <button class="btn btn-sm ${quizMode === "wrong" ? "active" : ""}" data-qm="wrong">错题本 (${Object.keys(STATE.wrongIds).length})</button>
          <button class="btn btn-sm ${quizMode === "fav" ? "active" : ""}" data-qm="fav">收藏夹 (${Object.keys(STATE.favIds).length})</button>
        </div>
        <div class="toolbar-group">
          ${controlsHtml}
          ${quizMode !== "mock" ? `<button class="btn btn-sm" id="btnToggleQuizAns">${quizShowAllAns ? "隐藏答案解析" : "背题模式(全显答案)"}</button>` : ""}
        </div>
      </div>
      ${bodyHtml}
    `;

    el.querySelectorAll("[data-qm]").forEach((b) => {
      b.onclick = () => { quizMode = b.getAttribute("data-qm"); renderQuiz(); };
    });
    const ys = document.getElementById("quizYearSel");
    if (ys) ys.onchange = (e) => { quizYear = e.target.value; renderQuiz(); };
    const cs = document.getElementById("quizChSel");
    if (cs) cs.onchange = (e) => { quizChapter = e.target.value; renderQuiz(); };
    const ta = document.getElementById("btnToggleQuizAns");
    if (ta) ta.onclick = () => { quizShowAllAns = !quizShowAllAns; renderQuiz(); };

    const sm = document.getElementById("btnStartMock");
    if (sm) sm.onclick = startMockExam;
    const sm2 = document.getElementById("btnStartMock2");
    if (sm2) sm2.onclick = startMockExam;
    const sub = document.getElementById("btnSubmitMock");
    if (sub) sub.onclick = submitMockExam;

    el.querySelectorAll("[data-q-uid]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute("data-q-uid");
        const k = btn.getAttribute("data-q-key");
        const type = btn.getAttribute("data-q-type");
        const isMock = btn.getAttribute("data-is-mock") === "1";
        if (isMock) {
          if (mockPaper.submitted) return;
          if (type === "single") mockPaper.userAns[uid] = k;
          else {
            const cur = new Set((mockPaper.userAns[uid] || "").split(""));
            if (cur.has(k)) cur.delete(k); else cur.add(k);
            mockPaper.userAns[uid] = [...cur].sort().join("");
          }
          renderQuiz();
        } else {
          if (type === "single") {
            STATE.answers[uid] = k;
            const q = ALL_OBJECTIVE.find((x) => x.uid === uid);
            if (q && k !== q.answer) STATE.wrongIds[uid] = true;
            else delete STATE.wrongIds[uid];
            saveState();
            renderQuiz();
          } else {
            const cur = new Set((STATE.answers[uid] || "").split(""));
            if (cur.has(k)) cur.delete(k); else cur.add(k);
            STATE.answers[uid] = [...cur].sort().join("");
            delete renderQuizCard._checked[uid];
            saveState();
            renderQuiz();
          }
        }
      };
    });
    el.querySelectorAll("[data-check-multi]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute("data-check-multi");
        renderQuizCard._checked[uid] = true;
        const q = ALL_OBJECTIVE.find((x) => x.uid === uid);
        const ua = STATE.answers[uid] || "";
        if (q && ua !== q.answer) STATE.wrongIds[uid] = true;
        else delete STATE.wrongIds[uid];
        saveState();
        renderQuiz();
      };
    });
    el.querySelectorAll("[data-fav]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute("data-fav");
        if (STATE.favIds[uid]) delete STATE.favIds[uid];
        else STATE.favIds[uid] = true;
        saveState();
        renderQuiz();
      };
    });
  }

  // ==================== VIEW 5: ESSAY & PREDICTED ====================
  function renderEssayCard(q, prefixLabel) {
    const checks = STATE.essayChecks[q.id || q.uid] || {};
    const uid = q.id || q.uid;
    const totalScore = q.scoringPoints.reduce((acc, p) => acc + (Number(p.score) || 0), 0);
    const gotScore = q.scoringPoints.reduce((acc, p, idx) => acc + (checks[idx] ? (Number(p.score) || 0) : 0), 0);
    const draft = STATE.essayDrafts[uid] || "";
    const revealed = !!renderEssayCard._openAns[uid];

    return `
      <div class="essay-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span class="badge ${q.type === "material" ? "badge-a" : "badge-choice"}">${esc(prefixLabel)}</span>
            ${q.in2026EssayScope === false ? '<span class="badge badge-muted">今年大题不考（仅供选择）</span>' : '<span class="badge badge-s">1–3章大题必攻</span>'}
            ${(q.syllabusIds || []).map((sid) => `<button class="badge badge-muted" style="cursor:pointer;border:1px solid var(--border)" data-open-sid="${sid}">${esc(sid)}</button>`).join("")}
          </div>
          <span style="font-size:12.5px;font-weight:700;color:var(--primary)">自评得分：${gotScore.toFixed(1).replace(/\.0$/, "")} / ${totalScore} 分</span>
        </div>
        ${q.scopeNote ? `<div style="margin-top:6px;font-size:12px;color:var(--amber)">${esc(q.scopeNote)}</div>` : ""}
        ${q.material ? `<div class="essay-material">${esc(q.material)}</div>` : ""}
        <div class="essay-question">${esc(q.question)}</div>
        ${q.analysisHint ? `<div style="font-size:12.5px;color:var(--secondary);background:var(--secondary-soft);padding:7px 11px;border-radius:6px;margin-bottom:8px"><strong>审题拆解：</strong>${esc(q.analysisHint)}</div>` : ""}
        <textarea class="essay-textarea" data-draft-uid="${uid}" placeholder="在这里先手写你的答题提纲/关键词，再展开采分点与满分范文自评……">${esc(draft)}</textarea>
        <div class="scoring-box">
          <div style="font-size:12.5px;font-weight:700;margin-bottom:4px;color:var(--ink)">逐条采分点勾选自评：</div>
          ${q.scoringPoints.map((p, idx) => `
            <label class="scoring-item">
              <input type="checkbox" data-chk-uid="${uid}" data-chk-idx="${idx}" ${checks[idx] ? "checked" : ""}/>
              <span><strong>(${p.score}分)</strong> ${esc(p.point)}</span>
            </label>`).join("")}
        </div>
        <div style="margin-top:10px">
          <button class="btn btn-sm ${revealed ? "" : "btn-green"}" data-toggle-ans="${uid}">${revealed ? "收起满分示范范文" : "展开满分示范范文"}</button>
        </div>
        ${revealed ? `<div class="model-answer">${esc(q.modelAnswer)}</div>` : ""}
      </div>`;
  }
  renderEssayCard._openAns = {};

  function renderEssay() {
    const el = document.getElementById("view-essay");
    let content = "";

    if (essaySub === "predicted") {
      content = EXTRA.predictedPapers.map((p) => `
        <div class="card" style="border-top:4px solid var(--gold)">
          <div class="card-header">
            <div>
              <h2 class="card-title">${esc(p.title)}</h2>
              <div class="card-sub">${esc(p.subtitle)}</div>
            </div>
            <span class="badge badge-s">2材料 + 3论述 = 50分</span>
          </div>
          ${p.questions.map((q) => renderEssayCard(q, q.tag)).join("")}
        </div>`).join("");
    } else if (essaySub === "past") {
      const list = ALL_SUBJECTIVE.filter((q) => {
        if (essayOnly123 && !q.in2026EssayScope) return false;
        if (essayChFilter !== "all" && String(q.chapter) !== essayChFilter) return false;
        return true;
      });
      content = `
        <div class="toolbar">
          <div class="toolbar-group">
            <label style="font-size:13px;display:flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" id="chkOnly123" ${essayOnly123 ? "checked" : ""} /> 仅显示今年 1–3 章大题范围
            </label>
          </div>
          <div class="toolbar-group">
            <select class="select-input" id="essayChSel">
              <option value="all" ${essayChFilter === "all" ? "selected" : ""}>全部章节</option>
              <option value="1" ${essayChFilter === "1" ? "selected" : ""}>第一章</option>
              <option value="2" ${essayChFilter === "2" ? "selected" : ""}>第二章</option>
              <option value="3" ${essayChFilter === "3" ? "selected" : ""}>第三章</option>
              <option value="4" ${essayChFilter === "4" ? "selected" : ""}>第四章(今年不考大题)</option>
              <option value="0" ${essayChFilter === "0" ? "selected" : ""}>导论/跨章</option>
            </select>
            <span class="badge badge-muted">共 ${list.length} 题</span>
          </div>
        </div>
        ${list.map((q) => renderEssayCard(q, `${q.examId} · ${q.typeLabel}${q.no}`)).join("")}`;
    } else {
      const ch123 = SYLLABUS.filter((s) => s.chapter >= 1 && s.chapter <= 3);
      content = ch123.map((s) => `
        <div class="essay-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="font-family:var(--font-serif);font-size:16px;font-weight:700">${esc(s.id)} ${esc(s.title)} ${tierBadge(s.predictTier)}</div>
            <span class="badge badge-muted">${esc(CHAPTER_SHORT[s.chapter])}</span>
          </div>
          <div class="essay-material" style="margin-top:10px"><strong>材料题“总-分-总”套用句式：</strong><br/>${esc(s.essayGuide.materialTemplate)}</div>
          <div style="font-size:13px"><strong>论述题联系实际案例：</strong>
            <ul class="trap-list">${s.essayGuide.realWorldCases.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
          </div>
        </div>`).join("");
    }

    el.innerHTML = `
      <div class="subtabs">
        <button class="btn btn-sm ${essaySub === "predicted" ? "active" : ""}" data-esub="predicted">2026-2027 押题模拟大题（2套10题）</button>
        <button class="btn btn-sm ${essaySub === "past" ? "active" : ""}" data-esub="past">历年主观真题精解库（49题）</button>
        <button class="btn btn-sm ${essaySub === "templates" ? "active" : ""}" data-esub="templates">1–3章29考点答题模板库</button>
      </div>
      ${content}
    `;

    el.querySelectorAll("[data-esub]").forEach((b) => {
      b.onclick = () => { essaySub = b.getAttribute("data-esub"); renderEssay(); };
    });
    const o123 = document.getElementById("chkOnly123");
    if (o123) o123.onchange = (e) => { essayOnly123 = e.target.checked; renderEssay(); };
    const ecs = document.getElementById("essayChSel");
    if (ecs) ecs.onchange = (e) => { essayChFilter = e.target.value; renderEssay(); };

    el.querySelectorAll("[data-draft-uid]").forEach((ta) => {
      ta.oninput = (e) => { STATE.essayDrafts[ta.getAttribute("data-draft-uid")] = e.target.value; saveState(); };
    });
    el.querySelectorAll("[data-chk-uid]").forEach((cb) => {
      cb.onchange = () => {
        const uid = cb.getAttribute("data-chk-uid");
        const idx = cb.getAttribute("data-chk-idx");
        if (!STATE.essayChecks[uid]) STATE.essayChecks[uid] = {};
        if (cb.checked) STATE.essayChecks[uid][idx] = true;
        else delete STATE.essayChecks[uid][idx];
        saveState();
        renderEssay();
      };
    });
    el.querySelectorAll("[data-toggle-ans]").forEach((b) => {
      b.onclick = () => {
        const uid = b.getAttribute("data-toggle-ans");
        renderEssayCard._openAns[uid] = !renderEssayCard._openAns[uid];
        renderEssay();
      };
    });
    el.querySelectorAll("[data-open-sid]").forEach((b) => {
      b.onclick = () => openDrawer(b.getAttribute("data-open-sid"));
    });
  }

  // ==================== VIEW 6: PAPERS CENTER (套卷中心) ====================
  function getAllPapersMeta() {
    const mocks = MOCK_PAPERS.map((p) => ({ kind: "mock", id: p.paperId, data: p }));
    const pasts = EXAMS.map((e) => ({ kind: "past", id: e.examId, data: e }));
    return [...mocks, ...pasts];
  }

  function ensurePaperRun(paperId) {
    if (!STATE.paperRuns[paperId]) {
      STATE.paperRuns[paperId] = { objAns: {}, subjDrafts: {}, subjChecks: {}, submitted: false, bestScore: null, lastDate: "" };
    }
    return STATE.paperRuns[paperId];
  }

  function startPaperTimer(minutes) {
    if (paperTimerId) clearInterval(paperTimerId);
    paperRemainSec = (minutes || 120) * 60;
    paperTimerPaused = false;
    paperTimerId = setInterval(() => {
      if (!activePaperId || activePaperMode !== "exam" || paperTimerPaused) return;
      const run = ensurePaperRun(activePaperId);
      if (run.submitted) return;
      paperRemainSec = Math.max(0, paperRemainSec - 1);
      const tEl = document.getElementById("paperTimerVal");
      if (tEl) {
        const m = String(Math.floor(paperRemainSec / 60)).padStart(2, "0");
        const s = String(paperRemainSec % 60).padStart(2, "0");
        tEl.textContent = `${m}:${s}`;
      }
    }, 1000);
  }

  function stopPaperTimer() {
    if (paperTimerId) { clearInterval(paperTimerId); paperTimerId = null; }
  }

  function calcPaperScore(p, run) {
    let singleGot = 0, singleTot = 0, multiGot = 0, multiTot = 0, subjGot = 0, subjTot = 0;
    (p.single || []).forEach((q) => {
      singleTot += 2;
      if ((run.objAns[`S${q.no}`] || "") === q.answer) singleGot += 2;
    });
    (p.multi || []).forEach((q) => {
      multiTot += 2;
      if ((run.objAns[`M${q.no}`] || "") === q.answer) multiGot += 2;
    });
    ["short", "material", "essay"].forEach((t) => {
      (p[t] || []).forEach((q) => {
        const pts = q.scoringPoints || [];
        const qt = pts.reduce((a, x) => a + (Number(x.score) || 0), 0);
        subjTot += qt;
        const chks = run.subjChecks[`${t[0].toUpperCase()}${q.no}`] || {};
        subjGot += pts.reduce((a, x, idx) => a + (chks[idx] ? (Number(x.score) || 0) : 0), 0);
      });
    });
    const objGot = singleGot + multiGot;
    const objTot = singleTot + multiTot;
    return { singleGot, singleTot, multiGot, multiTot, objGot, objTot, subjGot, subjTot, totalGot: objGot + subjGot, totalMax: objTot + subjTot };
  }

  function renderPapers() {
    const el = document.getElementById("view-papers");
    if (!activePaperId) {
      stopPaperTimer();
      const mockCards = MOCK_PAPERS.map((p) => {
        const run = STATE.paperRuns[p.paperId];
        return `
          <div class="paper-card mock">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
              <span class="badge badge-s">🔥 原创全真押题 · 100分</span>
              <span class="badge badge-choice">120分钟 · 30题</span>
            </div>
            <h3>${esc(p.shortTitle || p.title)}</h3>
            <div style="font-size:12.5px;color:var(--ink-2)">${esc(p.subtitle)}</div>
            <div class="paper-meta">
              <span>单选15(30分)</span><span>·</span><span>多选10(20分)</span><span>·</span><span>材料2(20分)</span><span>·</span><span>论述3(30分)</span>
            </div>
            ${run && run.bestScore != null ? `<div><span class="paper-best">最佳总分：${run.bestScore} 分（${esc(run.lastDate)}）</span></div>` : ""}
            <div class="paper-actions">
              <button class="btn btn-primary btn-sm" data-open-paper="${p.paperId}" data-pmode="exam">全真限时做卷</button>
              <button class="btn btn-sm" data-open-paper="${p.paperId}" data-pmode="review">阅览解析/打印</button>
            </div>
          </div>`;
      }).join("");

      const pastCards = EXAMS.map((ex) => {
        const run = STATE.paperRuns[ex.examId];
        const qCnt = ex.single.length + ex.multi.length + (ex.short || []).length + (ex.material || []).length + (ex.essay || []).length;
        const isNew = ex.format === "new";
        return `
          <div class="paper-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
              <span class="badge ${isNew ? "badge-a" : "badge-muted"}">${isNew ? "新题型 · 100分" : "旧题型（含简答）"}</span>
              <span class="badge badge-muted">共 ${qCnt} 题</span>
            </div>
            <h3>${esc(ex.title)}</h3>
            <div class="paper-meta">
              <span>单选${ex.single.length}</span><span>·</span><span>多选${ex.multi.length}</span>
              ${(ex.short || []).length ? `<span>·</span><span>简答${ex.short.length}</span>` : ""}
              <span>·</span><span>材料${(ex.material || []).length}</span><span>·</span><span>论述${(ex.essay || []).length}</span>
            </div>
            ${run && run.bestScore != null ? `<div><span class="paper-best">已做记录：${run.bestScore} 分</span></div>` : ""}
            <div class="paper-actions">
              <button class="btn btn-primary btn-sm" data-open-paper="${ex.examId}" data-pmode="exam">做这套真题</button>
              <button class="btn btn-sm" data-open-paper="${ex.examId}" data-pmode="review">整卷解析/打印</button>
            </div>
          </div>`;
      }).join("");

      el.innerHTML = `
        <div class="card" style="border-left:5px solid var(--hust-blue)">
          <div class="card-header" style="margin-bottom:4px">
            <div>
              <h2 class="card-title">华中科技大学《马原》套卷中心（2 套原创 100 分押题卷 + 7 套历年真题）</h2>
              <div class="card-sub">支持 120 分钟仿真计时、答题卡快速跳转、客观题严格自动判分（自动录入错题本）、主观题采分点自评算总分与一键打印整卷！</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <span class="badge badge-choice">考试：2027-01-12 14:30</span>
              ${pdfLinkBtn("full", "btn btn-sm btn-primary", "⬇ 完整版PDF (90页)", "套卷中心")}
              ${pdfLinkBtn("pocket", "btn btn-sm btn-gold", "⬇ 口袋本PDF (9页)", "套卷中心")}
            </div>
          </div>
        </div>
        <h3 style="font-family:var(--font-serif);color:var(--gold-ink);margin:6px 0 10px">🔥 原创 2026-2027 华科全真模拟押题套卷（全新50道选择 + 10道S级大题）</h3>
        <div class="paper-grid" style="margin-bottom:22px">${mockCards}</div>
        <h3 style="font-family:var(--font-serif);color:var(--hust-blue);margin:6px 0 10px">🏛️ 历年真题完整套卷（2020–2026，共 7 套）</h3>
        <div class="paper-grid">${pastCards}</div>
      `;

      el.querySelectorAll("[data-open-paper]").forEach((btn) => {
        btn.onclick = () => {
          activePaperId = btn.getAttribute("data-open-paper");
          activePaperMode = btn.getAttribute("data-pmode");
          trackEvent("paper_open", { paper: activePaperId });
          if (activePaperMode === "exam") {
            const run = ensurePaperRun(activePaperId);
            if (!run.submitted) startPaperTimer(120);
          } else stopPaperTimer();
          renderPapers();
          window.scrollTo({ top: 0, behavior: "smooth" });
        };
      });
      return;
    }

    // Runner view
    const found = getAllPapersMeta().find((x) => x.id === activePaperId);
    if (!found) { activePaperId = null; renderPapers(); return; }
    const p = found.data;
    const isMock = found.kind === "mock";
    const run = ensurePaperRun(activePaperId);
    const showAns = activePaperMode === "review" || run.submitted;
    const sc = calcPaperScore(p, run);
    const mStr = String(Math.floor(paperRemainSec / 60)).padStart(2, "0");
    const sStr = String(paperRemainSec % 60).padStart(2, "0");

    const gpaTip = sc.totalMax > 0
      ? (sc.totalGot / sc.totalMax >= 0.9 ? "喻家山满绩水准（A）！" : sc.totalGot / sc.totalMax >= 0.8 ? "稳健高分梯队（B+~A-）！" : sc.totalGot / sc.totalMax >= 0.7 ? "良好过关，再冲一把上 85+！" : "快对照解析和错题本查漏补缺！")
      : "";

    const renderObjSec = (type, label, qs) => {
      if (!qs || !qs.length) return "";
      const prefix = type === "single" ? "S" : "M";
      return `<div class="paper-sec-title">${label}（共 ${qs.length} 题${isMock || p.format === "new" ? `，每题 2 分，共 ${qs.length * 2} 分` : ""}）</div>` +
        qs.map((q) => {
          const key = `${prefix}${q.no}`;
          const ua = run.objAns[key] || "";
          const ok = ua === q.answer;
          return `
            <div class="quiz-card ${showAns ? (ok ? "correct" : (ua ? "wrong" : "")) : ""}" id="pq-${key}">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px">
                <span class="badge ${type === "single" ? "badge-choice" : "badge-a"}">${type === "single" ? "单选" : "多选"}</span>
                <span class="badge badge-muted">${CHAPTER_SHORT[q.chapter]} · ${q.syllabusId}</span>
                ${q.isOriginal ? '<span class="badge badge-s">原创押题</span>' : ""}
              </div>
              <div class="quiz-stem">${q.no}. ${esc(q.stem)}</div>
              <div class="quiz-options">
                ${["A", "B", "C", "D"].map((k) => {
                  const sel = ua.includes(k);
                  let cls = "quiz-opt";
                  if (showAns) {
                    if (q.answer.includes(k)) cls += " opt-correct";
                    else if (sel && !q.answer.includes(k)) cls += " opt-wrong";
                  } else if (sel) cls += " selected";
                  return `<button type="button" class="${cls}" data-p-opt="${key}" data-p-k="${k}" data-p-t="${type}">
                    <span class="quiz-opt-key">${k}</span><span>${esc(q.options[k])}</span>
                  </button>`;
                }).join("")}
              </div>
              ${showAns ? `<div class="quiz-feedback ${ok ? "fb-ok" : "fb-bad"}"><strong>${ua ? (ok ? "✓ 正确" : "✗ 错误") : "参考答案"}</strong> · 答案：<strong>${q.answer}</strong> ${ua ? `（你的选择：${ua}）` : ""}<br/>${esc(q.explanation)}</div>` : ""}
            </div>`;
        }).join("");
    };

    const renderSubjSec = (type, label, qs) => {
      if (!qs || !qs.length) return "";
      const prefix = type[0].toUpperCase();
      return `<div class="paper-sec-title">${label}（共 ${qs.length} 题）</div>` +
        qs.map((q) => {
          const key = `${prefix}${q.no}`;
          const draft = run.subjDrafts[key] || "";
          const chks = run.subjChecks[key] || {};
          const qMax = (q.scoringPoints || []).reduce((a, x) => a + (Number(x.score) || 0), 0);
          const qGot = (q.scoringPoints || []).reduce((a, x, idx) => a + (chks[idx] ? (Number(x.score) || 0) : 0), 0);
          return `
            <div class="essay-card" id="pq-${key}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  <span class="badge ${type === "material" ? "badge-a" : "badge-choice"}">${label} ${q.no}</span>
                  ${q.in2026EssayScope === false ? '<span class="badge badge-muted">今年大题不考</span>' : '<span class="badge badge-s">1–3章范围</span>'}
                  ${(q.syllabusIds || []).map((sid) => `<span class="badge badge-muted">${esc(sid)}</span>`).join("")}
                </div>
                <strong style="font-size:12.5px;color:var(--primary)">自评：${qGot.toFixed(1).replace(/\.0$/, "")} / ${qMax} 分</strong>
              </div>
              ${q.scopeNote ? `<div style="font-size:12px;color:var(--amber);margin-top:4px">${esc(q.scopeNote)}</div>` : ""}
              ${q.material ? `<div class="essay-material">${esc(q.material)}</div>` : ""}
              <div class="essay-question">${esc(q.question)}</div>
              ${q.analysisHint && showAns ? `<div style="font-size:12.5px;color:var(--hust-blue);background:var(--hust-blue-soft);padding:6px 10px;border-radius:6px;margin-bottom:8px"><strong>审题拆解：</strong>${esc(q.analysisHint)}</div>` : ""}
              <textarea class="essay-textarea no-print" data-p-draft="${key}" placeholder="在此处撰写答题提纲或作答内容……">${esc(draft)}</textarea>
              ${showAns ? `
                <div class="scoring-box">
                  <div style="font-size:12.5px;font-weight:700;margin-bottom:4px">勾选已答出的采分点（自动计入总分）：</div>
                  ${(q.scoringPoints || []).map((pt, idx) => `
                    <label class="scoring-item">
                      <input type="checkbox" data-p-chk="${key}" data-p-idx="${idx}" ${chks[idx] ? "checked" : ""}/>
                      <span><strong>(${pt.score}分)</strong> ${esc(pt.point)}</span>
                    </label>`).join("")}
                </div>
                <div class="model-answer"><strong>【参考满分答案】</strong>\n${esc(q.modelAnswer)}</div>` : ""}
            </div>`;
        }).join("");
    };

    const asSection = (title, prefix, qs, isObj) => {
      if (!qs || !qs.length) return "";
      return `<div class="as-group-title">${title}</div><div class="as-grid">${qs.map((q) => {
        const key = `${prefix}${q.no}`;
        let cls = "as-btn";
        if (isObj) {
          const ua = run.objAns[key] || "";
          if (showAns) cls += (ua === q.answer ? " ok" : (ua ? " bad" : ""));
          else if (ua) cls += " answered";
        } else {
          if ((run.subjDrafts[key] || "").trim()) cls += " answered";
        }
        return `<button class="${cls}" data-jump="pq-${key}">${q.no}</button>`;
      }).join("")}</div>`;
    };

    el.innerHTML = `
      <div class="toolbar no-print">
        <div class="toolbar-group">
          <button class="btn btn-sm" id="btnPaperBack">← 返回套卷大厅</button>
          <button class="btn btn-sm ${activePaperMode === "exam" ? "active" : ""}" id="btnPModeExam">作答模式</button>
          <button class="btn btn-sm ${activePaperMode === "review" ? "active" : ""}" id="btnPModeReview">全显解析模式</button>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-sm" id="btnPaperPrint">打印本套试卷</button>
          <button class="btn btn-sm" id="btnPaperReset">重置本卷作答</button>
        </div>
      </div>
      <div class="runner-layout">
        <div class="exam-paper-sheet">
          <div class="exam-paper-header">
            <div class="school">华 中 科 技 大 学  HUST</div>
            <h2>${esc(p.title)}</h2>
            <div class="sub">${esc(p.note || p.subtitle || "")}</div>
          </div>
          ${showAns ? `
            <div class="score-banner">
              <div>
                <strong>${sc.totalGot.toFixed(1).replace(/\.0$/, "")} / ${sc.totalMax} 分</strong>
                <div style="font-size:12.5px;opacity:0.9">客观题 ${sc.objGot}/${sc.objTot}（单选${sc.singleGot} + 多选${sc.multiGot}）｜ 主观题自评 ${sc.subjGot.toFixed(1).replace(/\.0$/, "")}/${sc.subjTot}</div>
              </div>
              <div style="font-size:13px;font-weight:700;background:rgba(255,255,255,0.2);padding:5px 12px;border-radius:999px">${esc(gpaTip)}</div>
            </div>` : ""}
          ${renderObjSec("single", "一、单项选择题", p.single)}
          ${renderObjSec("multi", "二、多项选择题（漏选、错选均不得分）", p.multi)}
          ${renderSubjSec("short", "简答题（旧题型）", p.short)}
          ${renderSubjSec("material", "三、材料分析题", p.material)}
          ${renderSubjSec("essay", "四、论述题（须联系实际举例说明）", p.essay)}
        </div>
        <aside class="answer-sheet">
          <div class="as-timer" id="paperTimerVal">${mStr}:${sStr}</div>
          <div style="display:flex;gap:5px;justify-content:center;margin-bottom:8px">
            <button class="btn btn-sm" id="btnTimerPause">${paperTimerPaused ? "继续" : "暂停"}</button>
            <button class="btn btn-sm btn-primary" id="btnPaperSubmit">${run.submitted ? "重新计分" : "交卷评分"}</button>
          </div>
          ${asSection("一、单选", "S", p.single, true)}
          ${asSection("二、多选", "M", p.multi, true)}
          ${asSection("简答", "S", p.short, false)}
          ${asSection("材料分析", "M", p.material, false)}
          ${asSection("论述", "E", p.essay, false)}
        </aside>
      </div>
    `;

    document.getElementById("btnPaperBack").onclick = () => { activePaperId = null; stopPaperTimer(); renderPapers(); };
    document.getElementById("btnPModeExam").onclick = () => { activePaperMode = "exam"; if (!run.submitted) startPaperTimer(120); renderPapers(); };
    document.getElementById("btnPModeReview").onclick = () => { activePaperMode = "review"; stopPaperTimer(); renderPapers(); };
    document.getElementById("btnPaperPrint").onclick = () => window.print();
    document.getElementById("btnPaperReset").onclick = () => {
      STATE.paperRuns[activePaperId] = { objAns: {}, subjDrafts: {}, subjChecks: {}, submitted: false, bestScore: run.bestScore, lastDate: run.lastDate };
      saveState();
      if (activePaperMode === "exam") startPaperTimer(120);
      renderPapers();
      showToast("已清空本卷作答");
    };
    document.getElementById("btnTimerPause").onclick = () => {
      paperTimerPaused = !paperTimerPaused;
      renderPapers();
    };
    document.getElementById("btnPaperSubmit").onclick = () => {
      run.submitted = true;
      stopPaperTimer();
      trackEvent("paper_submit", { paper: activePaperId });
      // Sync wrong past questions into global wrong book
      if (!isMock) {
        ["single", "multi"].forEach((t) => {
          const pref = t === "single" ? "S" : "M";
          (p[t] || []).forEach((q) => {
            const ua = run.objAns[`${pref}${q.no}`] || "";
            const gUid = `${activePaperId}-${pref}${q.no}`;
            if (ua) {
              STATE.answers[gUid] = ua;
              if (ua !== q.answer) STATE.wrongIds[gUid] = true;
              else delete STATE.wrongIds[gUid];
            }
          });
        });
      }
      const curSc = calcPaperScore(p, run);
      run.bestScore = Math.max(run.bestScore || 0, Number(curSc.totalGot.toFixed(1)));
      run.lastDate = new Date().toLocaleDateString("zh-CN");
      saveState();
      renderPapers();
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast(`交卷成功！客观题得分 ${curSc.objGot}/${curSc.objTot}，请勾选主观题采分点自评！`);
    };

    el.querySelectorAll("[data-p-opt]").forEach((btn) => {
      btn.onclick = () => {
        if (run.submitted && activePaperMode === "exam") return;
        const key = btn.getAttribute("data-p-opt");
        const k = btn.getAttribute("data-p-k");
        const t = btn.getAttribute("data-p-t");
        if (t === "single") run.objAns[key] = k;
        else {
          const s = new Set((run.objAns[key] || "").split(""));
          if (s.has(k)) s.delete(k); else s.add(k);
          run.objAns[key] = [...s].sort().join("");
        }
        saveState();
        renderPapers();
      };
    });
    el.querySelectorAll("[data-p-draft]").forEach((ta) => {
      ta.oninput = (e) => { run.subjDrafts[ta.getAttribute("data-p-draft")] = e.target.value; saveState(); };
    });
    el.querySelectorAll("[data-p-chk]").forEach((cb) => {
      cb.onchange = () => {
        const key = cb.getAttribute("data-p-chk");
        const idx = cb.getAttribute("data-p-idx");
        if (!run.subjChecks[key]) run.subjChecks[key] = {};
        if (cb.checked) run.subjChecks[key][idx] = true;
        else delete run.subjChecks[key][idx];
        const curSc = calcPaperScore(p, run);
        if (run.submitted) run.bestScore = Math.max(run.bestScore || 0, Number(curSc.totalGot.toFixed(1)));
        saveState();
        renderPapers();
      };
    });
    el.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.onclick = () => {
        const target = document.getElementById(btn.getAttribute("data-jump"));
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
      };
    });
  }

  // ==================== VIEW 7: CHEATSHEET ====================
  function renderCheatsheet() {
    const el = document.getElementById("view-cheatsheet");
    let content = "";

    if (csSub === "tables") {
      content = EXTRA.comparisonTables.map((t) => `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${esc(t.title)}</h3>
            <span class="badge badge-choice">${esc(t.chapters)}</span>
          </div>
          <div style="overflow-x:auto">
            <table class="cmp-table">
              <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
              <tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
            </table>
          </div>
          <div class="cmp-trap">${esc(t.trap)}</div>
        </div>`).join("");
    } else if (csSub === "cases") {
      const cases = EXTRA.caseCards.filter((c) => csCaseCh === "all" || c.applicableChapters.includes(Number(csCaseCh)));
      content = `
        <div class="toolbar">
          <div class="toolbar-group">
            <span style="font-size:13px;font-weight:600">按适用章节筛选：</span>
            <button class="btn btn-sm ${csCaseCh === "all" ? "active" : ""}" data-cch="all">全部 (10)</button>
            <button class="btn btn-sm ${csCaseCh === "1" ? "active" : ""}" data-cch="1">第一章</button>
            <button class="btn btn-sm ${csCaseCh === "2" ? "active" : ""}" data-cch="2">第二章</button>
            <button class="btn btn-sm ${csCaseCh === "3" ? "active" : ""}" data-cch="3">第三章</button>
          </div>
        </div>
        <div class="grid-2">
          ${cases.map((c) => `
            <div class="case-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
                <div class="case-title">${esc(c.title)}</div>
                <button class="btn btn-sm" data-copy-case="${c.id}">复制话术</button>
              </div>
              <div style="display:flex;gap:5px;flex-wrap:wrap">${c.applicableIds.map((id) => `<span class="badge badge-muted">${esc(id)}</span>`).join("")}</div>
              <div class="case-summary">${esc(c.summary)}</div>
              <div class="case-angle"><strong>答题切入角度：</strong>${esc(c.quoteAngle)}</div>
            </div>`).join("")}
        </div>`;
    } else {
      content = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">历年真题原题复现与孪生考点对照表</h2>
            <span class="card-sub">命题组高频反复考查，考前必背！</span>
          </div>
          <div style="overflow-x:auto">
            <table class="cmp-table">
              <thead><tr><th>高频主题</th><th>类型</th><th>历年出现题号</th><th>核心结论/避坑</th></tr></thead>
              <tbody>
                ${EXTRA.repeatGroups.map((r) => `
                  <tr>
                    <td><strong>${esc(r.topic)}</strong></td>
                    <td><span class="badge badge-repeat">${esc(r.type)}</span></td>
                    <td>${r.occurrences.map((o) => `<span class="badge badge-muted" style="margin:2px">${esc(o)}</span>`).join("")}</td>
                    <td>${esc(r.answerNote)}</td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    el.innerHTML = `
      <div class="subtabs">
        <button class="btn btn-sm ${csSub === "tables" ? "active" : ""}" data-cssub="tables">10 张高频易混排雷表</button>
        <button class="btn btn-sm ${csSub === "cases" ? "active" : ""}" data-cssub="cases">10 个万能论述案例卡</button>
        <button class="btn btn-sm ${csSub === "repeats" ? "active" : ""}" data-cssub="repeats">历年复现原题对照表</button>
      </div>
      ${content}
    `;

    el.querySelectorAll("[data-cssub]").forEach((b) => {
      b.onclick = () => { csSub = b.getAttribute("data-cssub"); renderCheatsheet(); };
    });
    el.querySelectorAll("[data-cch]").forEach((b) => {
      b.onclick = () => { csCaseCh = b.getAttribute("data-cch"); renderCheatsheet(); };
    });
    el.querySelectorAll("[data-copy-case]").forEach((b) => {
      b.onclick = () => {
        const c = EXTRA.caseCards.find((x) => x.id === b.getAttribute("data-copy-case"));
        if (!c) return;
        const txt = `${c.title}：${c.summary}\n切入角度：${c.quoteAngle}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(() => showToast("已复制到剪贴板！")).catch(() => showToast("请手动选中复制"));
        } else {
          const ta = document.createElement("textarea");
          ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); showToast("已复制到剪贴板！"); } catch (e) { showToast("请手动复制"); }
          document.body.removeChild(ta);
        }
      };
    });
  }

  // Tab switch & routing
  function renderCurrentTab() {
    if (currentTab === "dashboard") renderDashboard();
    else if (currentTab === "graph") renderGraph();
    else if (currentTab === "memorize") renderMemorize();
    else if (currentTab === "quiz") renderQuiz();
    else if (currentTab === "essay") renderEssay();
    else if (currentTab === "papers") renderPapers();
    else if (currentTab === "cheatsheet") renderCheatsheet();
  }

  function switchTab(tab, fromUser) {
    if (!["dashboard", "graph", "memorize", "quiz", "essay", "papers", "cheatsheet"].includes(tab)) tab = "dashboard";
    currentTab = tab;
    if (fromUser) trackEvent("tab_view", { tab });
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.getAttribute("data-tab") === tab));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${tab}`));
    renderCurrentTab();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Init
  function init() {
    if (STATE.theme === "dark") {
      document.body.classList.add("dark");
      document.getElementById("btnTheme").textContent = "日间";
    }

    document.getElementById("brandHome").onclick = () => switchTab("dashboard", true);
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.onclick = () => switchTab(b.getAttribute("data-tab"), true);
    });
    document.addEventListener("click", (e) => {
      const link = e.target && e.target.closest ? e.target.closest("a[data-pdf-dl]") : null;
      if (!link) return;
      const kind = link.getAttribute("data-pdf-dl");
      const pos = link.getAttribute("data-pdf-pos") || "other";
      trackEvent(
        kind === "full" ? "pdf_download_full" : "pdf_download_pocket",
        {
          file: kind === "full" ? "完整版PDF(90页)" : "口袋本PDF(9页)",
          position: pos,
        }
      );
    });
    document.getElementById("btnTheme").onclick = () => {
      document.body.classList.toggle("dark");
      const isDark = document.body.classList.contains("dark");
      STATE.theme = isDark ? "dark" : "light";
      document.getElementById("btnTheme").textContent = isDark ? "日间" : "夜间";
      saveState();
    };
    document.getElementById("btnExport").onclick = () => {
      const blob = new Blob([JSON.stringify(STATE, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `马原备考进度存档_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("进度存档已导出！");
    };
    document.getElementById("btnImport").onclick = () => document.getElementById("fileImport").click();
    document.getElementById("fileImport").onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          STATE = Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), parsed);
          saveState();
          renderCurrentTab();
          showToast("进度存档导入成功！");
        } catch (err) {
          showToast("存档文件格式错误");
        }
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    };

    document.getElementById("drawerClose").onclick = closeDrawer;
    document.getElementById("drawerBackdrop").onclick = closeDrawer;
    document.getElementById("modalClose").onclick = closeModal;
    document.getElementById("modalBackdrop").onclick = (e) => { if (e.target.id === "modalBackdrop") closeModal(); };
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeDrawer(); closeModal(); }
    });

    // URL query support for verification & sharing
    const params = new URLSearchParams(window.location.search);
    const reqPaper = params.get("paper");
    if (reqPaper) { activePaperId = reqPaper; activePaperMode = params.get("pmode") || "exam"; }
    const startTab = params.get("tab") || (window.location.hash ? window.location.hash.slice(1) : "dashboard");
    switchTab(startTab);
    updateCountdownUI();
    setInterval(updateCountdownUI, 1000);

    // Channel attribution (once per browser session on live domain)
    if (ANALYTICS_ENABLED) {
      try {
        if (!sessionStorage.getItem("mayuan_ch_tracked")) {
          const channel = detectEntryChannel();
          const info = detectDeviceInfo();
          trackEvent("visit_channel", { channel, device: info.device, os: info.os });
          sessionStorage.setItem("mayuan_ch_tracked", "1");
        }
      } catch (err) {
        const info = detectDeviceInfo();
        trackEvent("visit_channel", { channel: detectEntryChannel(), device: info.device, os: info.os });
      }
    }

    if (params.get("selftest") === "1") {
      const b = document.getElementById("selftestBanner");
      const hmRows = document.querySelectorAll("#heatmapTable tbody tr").length;
      const predCount = EXTRA.predictedPapers.reduce((a, p) => a + p.questions.length, 0);
      const mockMcq = MOCK_PAPERS.reduce((a, p) => a + p.single.length + p.multi.length, 0);
      const cdOk = document.getElementById("navCountdown").textContent.includes("开考") || document.getElementById("navCountdown").textContent.includes("考试");
      const ok = JS_ERRORS.length === 0 && SYLLABUS.length === 48 && ALL_OBJECTIVE.length === 150 && ALL_SUBJECTIVE.length === 49 && predCount === 10 && MOCK_PAPERS.length === 2 && mockMcq === 50 && cdOk;
      b.hidden = false;
      b.className = "selftest-banner" + (ok ? "" : " error");
      b.textContent = `SELFTEST ${ok ? "PASS" : "FAIL"} | errors=${JS_ERRORS.length} | syllabus=${SYLLABUS.length} | objective=${ALL_OBJECTIVE.length} | subjective=${ALL_SUBJECTIVE.length} | predicted=${predCount} | mockPapers=${MOCK_PAPERS.length} | mockMcq=${mockMcq} | countdownOk=${cdOk} | heatmapRows=${hmRows} | tables=${EXTRA.comparisonTables.length} | cases=${EXTRA.caseCards.length}`;
    }
  }

  init();
})();
