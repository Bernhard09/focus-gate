import {
  COOLDOWN_DURATION_OPTIONS,
  DEFAULT_SETTINGS,
  DOMAIN_MODES,
  clampCooldownSeconds,
  evaluateUrlAccess,
  getAllowedCooldownDurations,
  isSafeHttpUrl,
} from "./lib/domains.js";

const params = new URLSearchParams(window.location.search);
const rawUrl = params.get("url") || "";
const targetUrl = isSafeHttpUrl(rawUrl) ? rawUrl : null;
const initialDomain = params.get("domain") || "";
const initialMode = params.get("mode") || DOMAIN_MODES.BLOCK;

const els = {
  modeDot: document.getElementById("mode-dot"),
  modeBadge: document.getElementById("mode-badge"),
  pageTitle: document.getElementById("page-title"),
  domainPill: document.getElementById("domain-pill"),
  targetUrl: document.getElementById("target-url"),
  pageDesc: document.getElementById("page-desc"),
  quotaMeter: document.getElementById("quota-meter"),
  quotaText: document.getElementById("quota-text"),
  quotaFill: document.getElementById("quota-fill"),
  breakdownNote: document.getElementById("breakdown-note"),
  blockActions: document.getElementById("block-actions"),
  blockCloseBtn: document.getElementById("block-close-btn"),
  blockBackBtn: document.getElementById("block-back-btn"),
  cooldownIdleActions: document.getElementById("cooldown-idle-actions"),
  cooldownCloseBtn: document.getElementById("cooldown-close-btn"),
  startCooldownBtn: document.getElementById("start-cooldown-btn"),
  cooldownCountingPanel: document.getElementById("cooldown-counting-panel"),
  cooldownBigNumber: document.getElementById("cooldown-big-number"),
  cooldownProgress: document.getElementById("cooldown-progress"),
  cooldownRemaining: document.getElementById("cooldown-remaining"),
  pausedNote: document.getElementById("paused-note"),
  cancelCountingBtn: document.getElementById("cancel-counting-btn"),
  durationPanel: document.getElementById("duration-panel"),
  standardPresetBtns: Array.from(
    document.querySelectorAll(".preset-btn:not(#remainder-preset-btn)")
  ),
  remainderPresetBtn: document.getElementById("remainder-preset-btn"),
  durationError: document.getElementById("duration-error"),
  confirmOpenBtn: document.getElementById("confirm-open-btn"),
  cancelDurationBtn: document.getElementById("cancel-duration-btn"),
};

let activeDomain = initialDomain;
let activeAction = initialMode === "daily_limit" ? "daily_limit" : initialMode;
let cooldownSeconds = DEFAULT_SETTINGS.cooldownSeconds;
let cooldownBreakdown = null;
let dailyLimitMinutes = 0;
let usedMinutesToday = 0;
let remainingDailyMinutes = null;
// "idle" | "counting" | "choose_duration"
let cooldownStage = "idle";
let selectedMinutes = COOLDOWN_DURATION_OPTIONS[0];

let elapsedActiveMs = 0;
let lastTickAt = 0;
let countdownTimerId = null;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    domains: Array.isArray(stored.domains)
      ? stored.domains
      : [...DEFAULT_SETTINGS.domains],
    domainModes: isPlainObject(stored.domainModes)
      ? { ...stored.domainModes }
      : { ...DEFAULT_SETTINGS.domainModes },
    cooldownSeconds: clampCooldownSeconds(stored.cooldownSeconds),
    dailyLimits: isPlainObject(stored.dailyLimits)
      ? { ...stored.dailyLimits }
      : { ...DEFAULT_SETTINGS.dailyLimits },
    domainUsage: isPlainObject(stored.domainUsage)
      ? { ...stored.domainUsage }
      : {},
    activePasses: isPlainObject(stored.activePasses)
      ? { ...stored.activePasses }
      : {},
    exceptions: Array.isArray(stored.exceptions)
      ? stored.exceptions
      : [...DEFAULT_SETTINGS.exceptions],
  };
}

function stopCountdownTimer() {
  if (countdownTimerId !== null) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

async function closeCurrentTab() {
  try {
    const response = await chrome.runtime.sendMessage({
      type: "CLOSE_CURRENT_TAB",
    });
    if (response?.ok) {
      return;
    }
  } catch {
    // Fallback to window.close below.
  }
  window.close();
}

function truncateUrl(url) {
  if (url.length <= 120) {
    return url;
  }
  return `${url.slice(0, 117)}...`;
}

function formatBreakdownText(breakdown) {
  if (!breakdown) {
    return "";
  }
  const parts = [`dasar ${breakdown.baseSeconds}d`];
  if (breakdown.recentPenaltySeconds > 0) {
    parts.push(
      `${breakdown.recentOpensCount}× buka (+${breakdown.recentPenaltySeconds}d)`
    );
  }
  if (breakdown.quickReopenPenaltySeconds > 0) {
    parts.push(`baru ditutup (+${breakdown.quickReopenPenaltySeconds}d)`);
  }
  if (parts.length === 1) {
    return "";
  }
  return `Cooldown ${breakdown.totalSeconds}d: ${parts.join(" + ")}`;
}

function syncDurationUi() {
  const allowed = getAllowedCooldownDurations(remainingDailyMinutes);
  const isSmallRemainder =
    remainingDailyMinutes !== null &&
    remainingDailyMinutes > 0 &&
    remainingDailyMinutes < COOLDOWN_DURATION_OPTIONS[0];

  if (!allowed.includes(selectedMinutes)) {
    selectedMinutes = allowed[0] ?? COOLDOWN_DURATION_OPTIONS[0];
  }

  for (const btn of els.standardPresetBtns) {
    const value = Number(btn.dataset.minutes);
    const isAllowed = allowed.includes(value);
    btn.classList.toggle("hidden", isSmallRemainder);
    btn.disabled = !isAllowed;
    btn.classList.toggle("is-selected", !isSmallRemainder && value === selectedMinutes);
  }

  if (isSmallRemainder) {
    els.remainderPresetBtn.dataset.minutes = String(remainingDailyMinutes);
    els.remainderPresetBtn.textContent = `Sisa ${remainingDailyMinutes} menit`;
    els.remainderPresetBtn.classList.remove("hidden");
    els.remainderPresetBtn.classList.add("is-selected");
    els.remainderPresetBtn.disabled = false;
  } else {
    els.remainderPresetBtn.classList.add("hidden");
  }

  els.confirmOpenBtn.disabled = allowed.length === 0;
  els.confirmOpenBtn.textContent =
    allowed.length > 0
      ? `Buka ${selectedMinutes} Menit`
      : "Kuota Harian Habis";
}

function renderCountingProgress() {
  const totalMs = cooldownSeconds * 1000;
  const pct = Math.min(100, (elapsedActiveMs / totalMs) * 100);
  const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedActiveMs) / 1000));

  els.cooldownBigNumber.textContent = String(remainingSec);
  els.cooldownProgress.style.width = `${pct}%`;
  els.cooldownRemaining.textContent =
    remainingSec > 0
      ? "Tarik napas dulu sebelum membuka."
      : "Siap memilih durasi.";
  els.pausedNote.classList.toggle("hidden", !document.hidden);
}

function renderQuotaAndBreakdown(showQuota, showBreakdown) {
  if (
    showQuota &&
    dailyLimitMinutes > 0 &&
    remainingDailyMinutes !== null
  ) {
    const pct = Math.min(100, (usedMinutesToday / dailyLimitMinutes) * 100);
    els.quotaText.textContent = `Kuota hari ini: ${usedMinutesToday} / ${dailyLimitMinutes} mnt (sisa ${remainingDailyMinutes} mnt)`;
    els.quotaFill.style.width = `${pct}%`;
    els.quotaMeter.classList.remove("hidden");
  } else {
    els.quotaMeter.classList.add("hidden");
  }

  const breakdownText = showBreakdown ? formatBreakdownText(cooldownBreakdown) : "";
  if (breakdownText) {
    els.breakdownNote.textContent = breakdownText;
    els.breakdownNote.classList.remove("hidden");
  } else {
    els.breakdownNote.textContent = "";
    els.breakdownNote.classList.add("hidden");
  }
}

function render() {
  const displayDomain = activeDomain || "(domain tidak diketahui)";
  els.domainPill.textContent = displayDomain;
  els.targetUrl.textContent = targetUrl
    ? truncateUrl(targetUrl)
    : "URL tujuan tidak valid.";

  els.blockActions.classList.add("hidden");
  els.cooldownIdleActions.classList.add("hidden");
  els.cooldownCountingPanel.classList.add("hidden");
  els.durationPanel.classList.add("hidden");

  if (!targetUrl) {
    els.modeDot.className = "dot is-danger";
    els.modeBadge.textContent = "Diblokir";
    els.pageTitle.textContent = "Situs Ini Diblokir";
    els.pageDesc.textContent = "URL tujuan tidak valid atau tidak dapat dibuka.";
    renderQuotaAndBreakdown(false, false);
    els.blockActions.classList.remove("hidden");
    return;
  }

  if (activeAction === "daily_limit") {
    els.modeDot.className = "dot is-danger";
    els.modeBadge.textContent = "Batas Harian";
    els.pageTitle.textContent = "Kuota Harian Habis";
    els.pageDesc.textContent = `Pemakaian ${displayDomain} hari ini sudah mencapai batas ${dailyLimitMinutes} menit. Akses terbuka kembali besok.`;
    renderQuotaAndBreakdown(false, false);
    els.blockActions.classList.remove("hidden");
    return;
  }

  if (activeAction !== DOMAIN_MODES.COOLDOWN) {
    els.modeDot.className = "dot is-danger";
    els.modeBadge.textContent = "Blokir Penuh";
    els.pageTitle.textContent = "Situs Ini Diblokir";
    els.pageDesc.textContent = `Akses ke ${displayDomain} diblokir dan riwayat kunjungannya dihapus otomatis.`;
    renderQuotaAndBreakdown(false, false);
    els.blockActions.classList.remove("hidden");
    return;
  }

  els.modeDot.className = "dot is-amber";
  els.modeBadge.textContent = "Mode Ketat";
  els.pageTitle.textContent = "Mode Ketat Aktif";

  if (cooldownStage === "idle") {
    els.pageDesc.textContent = `Tunggu cooldown ${cooldownSeconds} detik untuk membuka ${displayDomain} selama 5, 10, atau 15 menit.`;
    renderQuotaAndBreakdown(true, true);
    els.startCooldownBtn.textContent = `Buka Sementara (${cooldownSeconds}d)`;
    els.cooldownIdleActions.classList.remove("hidden");
    return;
  }

  if (cooldownStage === "counting") {
    els.pageDesc.textContent = `Menunggu jeda cooldown untuk ${displayDomain}.`;
    renderQuotaAndBreakdown(false, true);
    els.cooldownCountingPanel.classList.remove("hidden");
    renderCountingProgress();
    return;
  }

  // cooldownStage === "choose_duration"
  els.pageDesc.textContent = `Cooldown selesai. Pilih lama akses untuk ${displayDomain}.`;
  renderQuotaAndBreakdown(true, false);
  els.durationPanel.classList.remove("hidden");
  syncDurationUi();
}

function startCooldown() {
  stopCountdownTimer();
  cooldownStage = "counting";
  elapsedActiveMs = 0;
  lastTickAt = Date.now();
  render();

  countdownTimerId = setInterval(() => {
    const now = Date.now();
    if (!document.hidden) {
      elapsedActiveMs += Math.max(0, now - lastTickAt);
    }
    lastTickAt = now;

    if (elapsedActiveMs >= cooldownSeconds * 1000) {
      stopCountdownTimer();
      cooldownStage = "choose_duration";
      render();
      return;
    }

    renderCountingProgress();
  }, 100);
}

async function syncWithSettings() {
  if (!targetUrl) {
    render();
    return;
  }

  const settings = await loadSettings();
  const evaluation = evaluateUrlAccess(targetUrl, settings);

  if (evaluation.action === "allow") {
    window.location.replace(targetUrl);
    return;
  }

  const nextAction = evaluation.action;
  if (nextAction !== activeAction && cooldownStage !== "idle") {
    stopCountdownTimer();
    cooldownStage = "idle";
  }

  activeDomain = evaluation.matchedDomain || activeDomain;
  activeAction = nextAction;
  cooldownSeconds =
    evaluation.cooldownSeconds || clampCooldownSeconds(settings.cooldownSeconds);
  cooldownBreakdown = evaluation.cooldownBreakdown || null;
  dailyLimitMinutes = evaluation.dailyLimitMinutes || 0;
  usedMinutesToday = evaluation.usedMinutesToday || 0;
  remainingDailyMinutes =
    evaluation.remainingDailyMinutes !== undefined
      ? evaluation.remainingDailyMinutes
      : null;

  render();
}

els.blockCloseBtn.addEventListener("click", closeCurrentTab);
els.blockBackBtn.addEventListener("click", () => {
  window.history.back();
});

els.cooldownCloseBtn.addEventListener("click", closeCurrentTab);
els.cancelCountingBtn.addEventListener("click", () => {
  stopCountdownTimer();
  closeCurrentTab();
});
els.cancelDurationBtn.addEventListener("click", closeCurrentTab);

els.startCooldownBtn.addEventListener("click", () => {
  startCooldown();
});

for (const btn of [...els.standardPresetBtns, els.remainderPresetBtn]) {
  btn.addEventListener("click", () => {
    if (btn.disabled) {
      return;
    }
    selectedMinutes = Number(btn.dataset.minutes);
    els.durationError.classList.add("hidden");
    syncDurationUi();
  });
}

els.confirmOpenBtn.addEventListener("click", async () => {
  if (!targetUrl || !activeDomain) {
    return;
  }

  const allowed = getAllowedCooldownDurations(remainingDailyMinutes);
  if (!allowed.includes(selectedMinutes)) {
    els.durationError.textContent = "Durasi yang dipilih melebihi sisa kuota harian.";
    els.durationError.classList.remove("hidden");
    return;
  }

  els.confirmOpenBtn.disabled = true;
  els.confirmOpenBtn.textContent = "Membuka...";
  els.durationError.classList.add("hidden");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "GRANT_PASS",
      domain: activeDomain,
      minutes: selectedMinutes,
    });
    if (!response?.ok) {
      throw new Error(response?.error || "Gagal membuka akses sementara.");
    }
    window.location.replace(targetUrl);
  } catch (err) {
    els.durationError.textContent =
      err?.message || "Gagal membuka akses sementara.";
    els.durationError.classList.remove("hidden");
    els.confirmOpenBtn.disabled = false;
    syncDurationUi();
  }
});

document.addEventListener("visibilitychange", () => {
  lastTickAt = Date.now();
  if (cooldownStage === "counting") {
    renderCountingProgress();
  }
});

chrome.storage.onChanged.addListener((_changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  syncWithSettings();
});

window.addEventListener("unload", stopCountdownTimer);

syncWithSettings();
