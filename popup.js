import {
  DEFAULT_SETTINGS,
  DOMAIN_MODES,
  EDIT_COOLDOWN_SECONDS,
  clampCooldownSeconds,
  clampDailyLimitMinutes,
  getDailyLimitMinutes,
  getDomainMode,
  getDomainUsageForDate,
  hasActivePass,
  normalizeDomain,
  normalizeDomainMode,
} from "./lib/domains.js";

const COOLDOWN_SECONDS = 10;

const MODE_LABELS = [
  { value: DOMAIN_MODES.BLOCK, label: "Blokir" },
  { value: DOMAIN_MODES.COOLDOWN, label: "Cooldown" },
  { value: DOMAIN_MODES.HISTORY, label: "History" },
];

const els = {
  statusDot: document.getElementById("status-dot"),
  statusBadge: document.getElementById("status-badge"),
  removedCount: document.getElementById("removed-count"),
  protectionDesc: document.getElementById("protection-desc"),
  cooldownPanel: document.getElementById("cooldown-panel"),
  cooldownHint: document.getElementById("cooldown-hint"),
  cooldownBar: document.getElementById("cooldown-bar"),
  cooldownTimer: document.getElementById("cooldown-timer"),
  cancelCooldownBtn: document.getElementById("cancel-cooldown-btn"),
  toggleProtectionBtn: document.getElementById("toggle-protection-btn"),
  editCooldownPanel: document.getElementById("edit-cooldown-panel"),
  editCooldownBar: document.getElementById("edit-cooldown-bar"),
  editCooldownTimer: document.getElementById("edit-cooldown-timer"),
  cancelEditCooldownBtn: document.getElementById("cancel-edit-cooldown-btn"),
  unlockEditBtn: document.getElementById("unlock-edit-btn"),
  lockEditBtn: document.getElementById("lock-edit-btn"),
  tabDomainsBtn: document.getElementById("tab-domains-btn"),
  tabOptionsBtn: document.getElementById("tab-options-btn"),
  panelDomains: document.getElementById("panel-domains"),
  panelOptions: document.getElementById("panel-options"),
  domainCount: document.getElementById("domain-count"),
  domainAddWrap: document.getElementById("domain-add-wrap"),
  domainForm: document.getElementById("domain-form"),
  domainInput: document.getElementById("domain-input"),
  domainModeSelect: document.getElementById("domain-mode-select"),
  domainLimitInput: document.getElementById("domain-limit-input"),
  domainAddBtn: document.getElementById("domain-add-btn"),
  domainError: document.getElementById("domain-error"),
  domainList: document.getElementById("domain-list"),
  domainLockedHint: document.getElementById("domain-locked-hint"),
  exceptionCount: document.getElementById("exception-count"),
  exceptionForm: document.getElementById("exception-form"),
  exceptionInput: document.getElementById("exception-input"),
  exceptionAddBtn: document.getElementById("exception-add-btn"),
  exceptionError: document.getElementById("exception-error"),
  exceptionList: document.getElementById("exception-list"),
  cleanNowBtn: document.getElementById("clean-now-btn"),
  cleanFeedback: document.getElementById("clean-feedback"),
  optCooldownSeconds: document.getElementById("opt-cooldown-seconds"),
  optStartup: document.getElementById("opt-startup"),
  optPeriodic: document.getElementById("opt-periodic"),
  lastCleaned: document.getElementById("last-cleaned"),
};

let currentSettings = {
  ...DEFAULT_SETTINGS,
  domains: [...DEFAULT_SETTINGS.domains],
  domainModes: { ...DEFAULT_SETTINGS.domainModes },
  dailyLimits: { ...DEFAULT_SETTINGS.dailyLimits },
  domainUsage: {},
  activePasses: {},
  exceptions: [...DEFAULT_SETTINGS.exceptions],
};

// "domains" | "options"
let activeTab = "domains";

// Protection disable cooldown: "idle" | "counting" | "ready"
let cooldownState = "idle";
let cooldownStartedAt = 0;
let cooldownIntervalId = null;

// Edit settings lock cooldown: "locked" | "counting" | "unlocked"
let editLockState = "locked";
let editCooldownStartedAt = 0;
let editCooldownIntervalId = null;

let editingLimitDomain = null;
let passTickIntervalId = null;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function canEditSettings() {
  return !currentSettings.enabled || editLockState === "unlocked";
}

function getModeLabel(mode) {
  const found = MODE_LABELS.find((item) => item.value === mode);
  return found ? found.label : "History";
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  currentSettings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    domains: Array.isArray(stored.domains)
      ? stored.domains
      : [...DEFAULT_SETTINGS.domains],
    domainModes: isPlainObject(stored.domainModes)
      ? { ...stored.domainModes }
      : { ...DEFAULT_SETTINGS.domainModes },
    defaultMode: normalizeDomainMode(
      stored.defaultMode,
      DEFAULT_SETTINGS.defaultMode
    ),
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

function saveSettings(patch) {
  return chrome.storage.local.set(patch);
}

function setActiveTab(tab) {
  activeTab = tab === "options" ? "options" : "domains";
  const isDomains = activeTab === "domains";

  els.tabDomainsBtn.setAttribute("aria-selected", String(isDomains));
  els.tabOptionsBtn.setAttribute("aria-selected", String(!isDomains));
  els.panelDomains.classList.toggle("hidden", !isDomains);
  els.panelOptions.classList.toggle("hidden", isDomains);
}

function clearCooldown() {
  if (cooldownIntervalId !== null) {
    clearInterval(cooldownIntervalId);
    cooldownIntervalId = null;
  }
  cooldownState = "idle";
  cooldownStartedAt = 0;
  renderGuardBar();
}

function startCooldown() {
  clearCooldown();
  cooldownState = "counting";
  cooldownStartedAt = Date.now();
  renderGuardBar();

  cooldownIntervalId = setInterval(() => {
    const elapsedMs = Date.now() - cooldownStartedAt;
    if (elapsedMs >= COOLDOWN_SECONDS * 1000) {
      clearInterval(cooldownIntervalId);
      cooldownIntervalId = null;
      cooldownState = "ready";
    }
    renderGuardBar();
  }, 80);
}

function stopEditCooldownTimer() {
  if (editCooldownIntervalId !== null) {
    clearInterval(editCooldownIntervalId);
    editCooldownIntervalId = null;
  }
}

function lockEditing() {
  stopEditCooldownTimer();
  editLockState = "locked";
  editCooldownStartedAt = 0;
  editingLimitDomain = null;
  renderAll();
}

function startEditCooldown() {
  stopEditCooldownTimer();
  editLockState = "counting";
  editCooldownStartedAt = Date.now();
  renderGuardBar();

  editCooldownIntervalId = setInterval(() => {
    const elapsedMs = Date.now() - editCooldownStartedAt;
    if (elapsedMs >= EDIT_COOLDOWN_SECONDS * 1000) {
      stopEditCooldownTimer();
      editLockState = "unlocked";
      renderAll();
      return;
    }
    renderGuardBar();
  }, 100);
}

function formatRemainingPass(expiresAt, now = Date.now()) {
  const totalSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `Terbuka ${minutes}:${seconds}`;
}

function stopPassTicker() {
  if (passTickIntervalId !== null) {
    clearInterval(passTickIntervalId);
    passTickIntervalId = null;
  }
}

function syncPassTicker() {
  const now = Date.now();
  const hasAnyActive = currentSettings.domains.some(
    (domain) =>
      getDomainMode(domain, currentSettings) === DOMAIN_MODES.COOLDOWN &&
      hasActivePass(domain, currentSettings.activePasses, now)
  );

  if (!hasAnyActive) {
    stopPassTicker();
    return;
  }

  if (passTickIntervalId !== null) {
    return;
  }

  passTickIntervalId = setInterval(() => {
    const tickNow = Date.now();
    const badges = els.domainList.querySelectorAll("[data-pass-domain]");
    let needsFullRerender = false;

    for (const badge of badges) {
      const domain = badge.dataset.passDomain;
      const expiresAt = Number(currentSettings.activePasses?.[domain]);
      if (!Number.isFinite(expiresAt) || expiresAt <= tickNow) {
        needsFullRerender = true;
        break;
      }
      badge.textContent = formatRemainingPass(expiresAt, tickNow);
    }

    if (needsFullRerender) {
      renderDomainList();
      syncPassTicker();
    }
  }, 1000);
}

function renderGuardBar() {
  const enabled = Boolean(currentSettings.enabled);

  if (!enabled) {
    els.statusDot.className = "dot is-paused";
    els.statusBadge.textContent = "Dijeda";
    els.protectionDesc.textContent = "Proteksi mati · Bebas edit pengaturan";
    els.cooldownPanel.classList.add("hidden");
    els.editCooldownPanel.classList.add("hidden");
    els.unlockEditBtn.classList.add("hidden");
    els.lockEditBtn.classList.add("hidden");
    els.toggleProtectionBtn.textContent = "Aktifkan";
    els.toggleProtectionBtn.className = "btn btn-success btn-xs";
    els.toggleProtectionBtn.disabled = false;
    return;
  }

  els.statusDot.className = "dot is-active";
  els.statusBadge.textContent = "Aktif";

  // Edit-lock buttons & drawer
  if (editLockState === "unlocked") {
    els.protectionDesc.textContent = "Proteksi aktif · Mode edit terbuka";
    els.unlockEditBtn.classList.add("hidden");
    els.lockEditBtn.classList.remove("hidden");
    els.editCooldownPanel.classList.add("hidden");
  } else if (editLockState === "counting") {
    const elapsedMs = Date.now() - editCooldownStartedAt;
    const totalMs = EDIT_COOLDOWN_SECONDS * 1000;
    const progressPct = Math.min(100, (elapsedMs / totalMs) * 100);
    const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));

    els.protectionDesc.textContent = "Membuka kunci pengaturan...";
    els.unlockEditBtn.classList.add("hidden");
    els.lockEditBtn.classList.add("hidden");
    els.editCooldownPanel.classList.remove("hidden");
    els.editCooldownBar.style.width = `${progressPct}%`;
    els.editCooldownTimer.textContent = `${remainingSec}d`;
  } else {
    els.protectionDesc.textContent = "Proteksi aktif · Pengaturan terkunci";
    els.unlockEditBtn.textContent = `Edit (${EDIT_COOLDOWN_SECONDS}d)`;
    els.unlockEditBtn.classList.remove("hidden");
    els.unlockEditBtn.disabled = cooldownState !== "idle";
    els.lockEditBtn.classList.add("hidden");
    els.editCooldownPanel.classList.add("hidden");
  }

  // Protection-pause button & drawer
  if (cooldownState === "idle") {
    els.cooldownPanel.classList.add("hidden");
    els.toggleProtectionBtn.textContent = "Jeda";
    els.toggleProtectionBtn.className = "btn btn-secondary btn-xs";
    els.toggleProtectionBtn.disabled = false;
    return;
  }

  els.cooldownPanel.classList.remove("hidden");

  if (cooldownState === "counting") {
    const elapsedMs = Date.now() - cooldownStartedAt;
    const totalMs = COOLDOWN_SECONDS * 1000;
    const progressPct = Math.min(100, (elapsedMs / totalMs) * 100);
    const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));

    els.cooldownHint.textContent = "Yakin ingin menjeda proteksi?";
    els.cooldownBar.style.width = `${progressPct}%`;
    els.cooldownTimer.textContent = `${remainingSec}d`;
    els.toggleProtectionBtn.textContent = `Tunggu ${remainingSec}d`;
    els.toggleProtectionBtn.className = "btn btn-danger btn-xs";
    els.toggleProtectionBtn.disabled = true;
    return;
  }

  els.cooldownHint.textContent = "Cooldown selesai. Konfirmasi jeda?";
  els.cooldownBar.style.width = "100%";
  els.cooldownTimer.textContent = "Siap";
  els.toggleProtectionBtn.textContent = "Konfirmasi";
  els.toggleProtectionBtn.className = "btn btn-danger btn-xs";
  els.toggleProtectionBtn.disabled = false;
}

function renderDomainList() {
  const domains = currentSettings.domains;
  const now = Date.now();
  const editable = canEditSettings();

  if (!editable || !domains.includes(editingLimitDomain)) {
    editingLimitDomain = null;
  }

  els.domainCount.textContent = String(domains.length);
  els.domainList.replaceChildren();

  if (domains.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "Belum ada domain yang diatur.";
    els.domainList.appendChild(empty);
    syncPassTicker();
    return;
  }

  for (const domain of domains) {
    const li = document.createElement("li");
    li.className = "domain-row";

    const topRow = document.createElement("div");
    topRow.className = "domain-top";

    const nameEl = document.createElement("span");
    nameEl.className = "domain-name";
    nameEl.textContent = domain;

    const controls = document.createElement("div");
    controls.className = "domain-controls";

    const mode = getDomainMode(domain, currentSettings);
    if (editable) {
      const modeSelect = document.createElement("select");
      modeSelect.className = "select select-compact";
      modeSelect.setAttribute("aria-label", `Mode untuk ${domain}`);
      for (const optionDef of MODE_LABELS) {
        const opt = document.createElement("option");
        opt.value = optionDef.value;
        opt.textContent = optionDef.label;
        modeSelect.appendChild(opt);
      }
      modeSelect.value = mode;
      modeSelect.addEventListener("change", () => {
        updateDomainMode(domain, modeSelect.value);
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "icon-btn";
      removeBtn.title = `Hapus ${domain}`;
      removeBtn.setAttribute("aria-label", `Hapus ${domain}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => removeDomain(domain));

      controls.append(modeSelect, removeBtn);
    } else {
      const modeText = document.createElement("span");
      modeText.className = "muted-label";
      modeText.textContent = getModeLabel(mode);
      controls.appendChild(modeText);
    }

    topRow.append(nameEl, controls);
    li.appendChild(topRow);

    const subRow = document.createElement("div");
    subRow.className = "domain-sub";

    const limitMinutes = getDailyLimitMinutes(domain, currentSettings);
    const usage = getDomainUsageForDate(domain, currentSettings.domainUsage, now);

    const quotaSummary = document.createElement("div");
    quotaSummary.className = "quota-summary";

    const quotaText = document.createElement("span");
    quotaText.className = "quota-text";
    if (limitMinutes > 0) {
      quotaText.textContent = `${usage.usedMinutesToday} / ${limitMinutes} mnt hari ini`;
      if (usage.usedMinutesToday >= limitMinutes) {
        quotaText.classList.add("is-exhausted");
      }

      const miniTrack = document.createElement("div");
      miniTrack.className = "quota-mini-track";
      miniTrack.setAttribute("aria-hidden", "true");

      const miniFill = document.createElement("div");
      miniFill.className = "quota-mini-fill";
      if (usage.usedMinutesToday >= limitMinutes) {
        miniFill.classList.add("is-exhausted");
      }
      const pct = Math.min(100, (usage.usedMinutesToday / limitMinutes) * 100);
      miniFill.style.width = `${pct}%`;

      miniTrack.appendChild(miniFill);
      quotaSummary.append(miniTrack, quotaText);
    } else if (usage.usedMinutesToday > 0) {
      quotaText.textContent = `Bebas · terpakai ${usage.usedMinutesToday} mnt`;
      quotaSummary.appendChild(quotaText);
    } else {
      quotaText.textContent = "Tanpa batas harian";
      quotaSummary.appendChild(quotaText);
    }

    subRow.appendChild(quotaSummary);

    if (
      mode === DOMAIN_MODES.COOLDOWN &&
      hasActivePass(domain, currentSettings.activePasses, now)
    ) {
      const expiresAt = Number(currentSettings.activePasses[domain]);
      const passInline = document.createElement("div");
      passInline.className = "pass-inline";

      const passBadge = document.createElement("span");
      passBadge.className = "pass-badge";
      passBadge.dataset.passDomain = domain;
      passBadge.textContent = formatRemainingPass(expiresAt, now);

      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "mini-btn is-amber";
      lockBtn.textContent = "Kunci";
      lockBtn.title = `Kunci kembali ${domain}`;
      lockBtn.addEventListener("click", () => revokeDomainPass(domain));

      passInline.append(passBadge, lockBtn);
      subRow.appendChild(passInline);
    } else if (editable) {
      const editLimitBtn = document.createElement("button");
      editLimitBtn.type = "button";
      editLimitBtn.className = "limit-trigger";
      editLimitBtn.textContent =
        editingLimitDomain === domain
          ? "Tutup"
          : limitMinutes > 0
            ? `Batas ${limitMinutes}m`
            : "Atur batas";
      editLimitBtn.addEventListener("click", () => {
        editingLimitDomain = editingLimitDomain === domain ? null : domain;
        renderDomainList();
      });
      subRow.appendChild(editLimitBtn);
    }

    li.appendChild(subRow);

    if (editable && editingLimitDomain === domain) {
      const editor = document.createElement("div");
      editor.className = "limit-editor";

      const inputWrap = document.createElement("div");
      inputWrap.className = "limit-inline";

      const limitInput = document.createElement("input");
      limitInput.type = "number";
      limitInput.className = "input input-num";
      limitInput.min = "0";
      limitInput.max = "1440";
      limitInput.placeholder = "0 = bebas";
      limitInput.value = limitMinutes > 0 ? String(limitMinutes) : "";
      limitInput.setAttribute("aria-label", `Batas harian menit untuk ${domain}`);

      const unit = document.createElement("span");
      unit.className = "unit-label";
      unit.textContent = "mnt";

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "mini-btn is-primary";
      saveBtn.textContent = "Simpan";
      saveBtn.addEventListener("click", () => {
        updateDomainDailyLimit(domain, limitInput.value);
      });

      inputWrap.append(limitInput, unit, saveBtn);

      const presets = document.createElement("div");
      presets.className = "limit-presets";
      for (const preset of [
        { label: "30m", value: 30 },
        { label: "60m", value: 60 },
        { label: "Bebas", value: 0 },
      ]) {
        const presetBtn = document.createElement("button");
        presetBtn.type = "button";
        presetBtn.className = "mini-btn";
        presetBtn.textContent = preset.label;
        presetBtn.addEventListener("click", () => {
          updateDomainDailyLimit(domain, preset.value);
        });
        presets.appendChild(presetBtn);
      }

      editor.append(inputWrap, presets);
      li.appendChild(editor);
    }

    els.domainList.appendChild(li);
  }

  syncPassTicker();
}

function renderExceptionList() {
  const items = currentSettings.exceptions;
  const editable = canEditSettings();
  els.exceptionCount.textContent = String(items.length);
  els.exceptionList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "Belum ada pengecualian subdomain.";
    els.exceptionList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const li = document.createElement("li");
    li.className = "exception-row";

    const label = document.createElement("span");
    label.className = "exception-name";
    label.textContent = item;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn";
    removeBtn.disabled = !editable;
    removeBtn.title = `Hapus ${item}`;
    removeBtn.setAttribute("aria-label", `Hapus ${item}`);
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeException(item));

    li.append(label, removeBtn);
    els.exceptionList.appendChild(li);
  }
}

function renderLastCleaned() {
  if (!currentSettings.lastCleanedAt) {
    els.lastCleaned.classList.add("hidden");
    return;
  }
  const formatted = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(currentSettings.lastCleanedAt));
  els.lastCleaned.textContent = `Terakhir: ${formatted}`;
  els.lastCleaned.classList.remove("hidden");
}

function syncCooldownSelectValue(seconds) {
  const target = String(seconds);
  const exists = Array.from(els.optCooldownSeconds.options).some(
    (opt) => opt.value === target
  );
  if (!exists) {
    const customOpt = document.createElement("option");
    customOpt.value = target;
    customOpt.textContent = `${target} detik`;
    els.optCooldownSeconds.appendChild(customOpt);
  }
  els.optCooldownSeconds.value = target;
}

function renderAll() {
  const editable = canEditSettings();

  els.removedCount.textContent = String(Number(currentSettings.removedCount) || 0);
  renderGuardBar();

  els.domainAddWrap.classList.toggle("hidden", !editable);
  els.domainLockedHint.classList.toggle("hidden", editable);

  els.domainInput.disabled = !editable;
  els.domainModeSelect.disabled = !editable;
  els.domainLimitInput.disabled = !editable;
  els.domainAddBtn.disabled = !editable;

  els.exceptionInput.disabled = !editable;
  els.exceptionAddBtn.disabled = !editable;
  els.optCooldownSeconds.disabled = !editable;

  els.domainModeSelect.value = normalizeDomainMode(
    currentSettings.defaultMode,
    DEFAULT_SETTINGS.defaultMode
  );
  renderDomainList();
  renderExceptionList();

  syncCooldownSelectValue(clampCooldownSeconds(currentSettings.cooldownSeconds));
  els.optStartup.checked = Boolean(currentSettings.autoCleanOnStartup);
  els.optPeriodic.checked = Boolean(currentSettings.periodicClean);
  renderLastCleaned();
}

function showInlineError(el, message) {
  if (!message) {
    el.textContent = "";
    el.classList.add("hidden");
    return;
  }
  el.textContent = message;
  el.classList.remove("hidden");
}

async function addDomain(rawValue) {
  if (!canEditSettings()) {
    return;
  }

  const domain = normalizeDomain(rawValue, { stripWww: true });
  if (!domain) {
    showInlineError(els.domainError, "Masukkan domain valid, misalnya youtube.com");
    return;
  }

  if (currentSettings.domains.includes(domain)) {
    showInlineError(els.domainError, `${domain} sudah ada di daftar.`);
    return;
  }

  const chosenMode = normalizeDomainMode(
    els.domainModeSelect.value,
    DEFAULT_SETTINGS.defaultMode
  );
  const limitMinutes = clampDailyLimitMinutes(els.domainLimitInput.value);

  showInlineError(els.domainError, "");
  const nextDomains = [...currentSettings.domains, domain];
  const nextDomainModes = {
    ...currentSettings.domainModes,
    [domain]: chosenMode,
  };
  const nextDailyLimits = { ...currentSettings.dailyLimits };
  if (limitMinutes > 0) {
    nextDailyLimits[domain] = limitMinutes;
  } else {
    delete nextDailyLimits[domain];
  }

  currentSettings.domains = nextDomains;
  currentSettings.domainModes = nextDomainModes;
  currentSettings.dailyLimits = nextDailyLimits;
  els.domainInput.value = "";
  els.domainLimitInput.value = "";
  renderAll();
  await saveSettings({
    domains: nextDomains,
    domainModes: nextDomainModes,
    dailyLimits: nextDailyLimits,
  });
}

async function updateDomainMode(domain, rawMode) {
  if (!canEditSettings()) {
    return;
  }

  const nextMode = normalizeDomainMode(rawMode, DOMAIN_MODES.HISTORY);
  const nextDomainModes = {
    ...currentSettings.domainModes,
    [domain]: nextMode,
  };
  const nextPasses = { ...currentSettings.activePasses };
  const hadPass = Object.prototype.hasOwnProperty.call(nextPasses, domain);
  if (nextMode !== DOMAIN_MODES.COOLDOWN && hadPass) {
    delete nextPasses[domain];
  }

  currentSettings.domainModes = nextDomainModes;
  currentSettings.activePasses = nextPasses;
  renderAll();
  await saveSettings({
    domainModes: nextDomainModes,
    activePasses: nextPasses,
  });
}

async function updateDomainDailyLimit(domain, rawLimit) {
  if (!canEditSettings()) {
    return;
  }

  const limitMinutes = clampDailyLimitMinutes(rawLimit);
  const nextDailyLimits = { ...currentSettings.dailyLimits };
  if (limitMinutes > 0) {
    nextDailyLimits[domain] = limitMinutes;
  } else {
    delete nextDailyLimits[domain];
  }

  editingLimitDomain = null;
  currentSettings.dailyLimits = nextDailyLimits;
  renderAll();
  await saveSettings({ dailyLimits: nextDailyLimits });
}

async function revokeDomainPass(domain) {
  const nextPasses = { ...currentSettings.activePasses };
  delete nextPasses[domain];
  currentSettings.activePasses = nextPasses;
  renderAll();
  await chrome.runtime.sendMessage({ type: "REVOKE_PASS", domain });
}

async function removeDomain(domain) {
  if (!canEditSettings()) {
    return;
  }

  const nextDomains = currentSettings.domains.filter((d) => d !== domain);
  const nextDomainModes = { ...currentSettings.domainModes };
  delete nextDomainModes[domain];
  const nextDailyLimits = { ...currentSettings.dailyLimits };
  delete nextDailyLimits[domain];
  const nextPasses = { ...currentSettings.activePasses };
  delete nextPasses[domain];

  if (editingLimitDomain === domain) {
    editingLimitDomain = null;
  }

  currentSettings.domains = nextDomains;
  currentSettings.domainModes = nextDomainModes;
  currentSettings.dailyLimits = nextDailyLimits;
  currentSettings.activePasses = nextPasses;
  renderAll();
  await saveSettings({
    domains: nextDomains,
    domainModes: nextDomainModes,
    dailyLimits: nextDailyLimits,
    activePasses: nextPasses,
  });
}

async function addException(rawValue) {
  if (!canEditSettings()) {
    return;
  }

  const host = normalizeDomain(rawValue, { stripWww: false });
  if (!host) {
    showInlineError(
      els.exceptionError,
      "Masukkan subdomain valid, misalnya music.youtube.com"
    );
    return;
  }

  if (currentSettings.exceptions.includes(host)) {
    showInlineError(els.exceptionError, `${host} sudah ada di pengecualian.`);
    return;
  }

  showInlineError(els.exceptionError, "");
  const nextExceptions = [...currentSettings.exceptions, host];
  currentSettings.exceptions = nextExceptions;
  els.exceptionInput.value = "";
  renderAll();
  await saveSettings({ exceptions: nextExceptions });
}

async function removeException(host) {
  if (!canEditSettings()) {
    return;
  }

  const nextExceptions = currentSettings.exceptions.filter((item) => item !== host);
  currentSettings.exceptions = nextExceptions;
  renderAll();
  await saveSettings({ exceptions: nextExceptions });
}

els.tabDomainsBtn.addEventListener("click", () => setActiveTab("domains"));
els.tabOptionsBtn.addEventListener("click", () => setActiveTab("options"));

els.toggleProtectionBtn.addEventListener("click", async () => {
  if (!currentSettings.enabled) {
    currentSettings.enabled = true;
    clearCooldown();
    editLockState = "locked";
    editingLimitDomain = null;
    stopEditCooldownTimer();
    await saveSettings({ enabled: true });
    renderAll();
    return;
  }

  if (cooldownState === "idle") {
    startCooldown();
    return;
  }

  if (cooldownState === "ready") {
    currentSettings.enabled = false;
    clearCooldown();
    stopEditCooldownTimer();
    await saveSettings({ enabled: false });
    renderAll();
  }
});

els.cancelCooldownBtn.addEventListener("click", () => {
  clearCooldown();
});

els.unlockEditBtn.addEventListener("click", () => {
  if (editLockState === "locked" && cooldownState === "idle") {
    startEditCooldown();
  }
});

els.cancelEditCooldownBtn.addEventListener("click", () => {
  lockEditing();
});

els.lockEditBtn.addEventListener("click", () => {
  lockEditing();
});

els.domainForm.addEventListener("submit", (event) => {
  event.preventDefault();
  addDomain(els.domainInput.value);
});

els.domainModeSelect.addEventListener("change", async () => {
  if (!canEditSettings()) {
    return;
  }
  const nextDefaultMode = normalizeDomainMode(
    els.domainModeSelect.value,
    DEFAULT_SETTINGS.defaultMode
  );
  currentSettings.defaultMode = nextDefaultMode;
  await saveSettings({ defaultMode: nextDefaultMode });
});

els.domainInput.addEventListener("input", () => {
  showInlineError(els.domainError, "");
});

els.exceptionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  addException(els.exceptionInput.value);
});

els.exceptionInput.addEventListener("input", () => {
  showInlineError(els.exceptionError, "");
});

els.cleanNowBtn.addEventListener("click", async () => {
  els.cleanNowBtn.disabled = true;
  els.cleanNowBtn.textContent = "Membersihkan...";
  els.cleanFeedback.classList.add("hidden");
  els.cleanFeedback.classList.remove("is-error");

  try {
    const response = await chrome.runtime.sendMessage({ type: "CLEAN_NOW" });
    if (!response?.ok) {
      throw new Error(response?.error || "Gagal membersihkan riwayat");
    }

    const removed = Number(response.removed) || 0;
    els.cleanFeedback.textContent =
      removed > 0
        ? `${removed} riwayat berhasil dihapus.`
        : "Riwayat sudah bersih.";
    els.cleanFeedback.classList.remove("hidden");
    await loadSettings();
    renderAll();
  } catch (err) {
    els.cleanFeedback.textContent = err?.message || "Terjadi kesalahan.";
    els.cleanFeedback.classList.add("is-error");
    els.cleanFeedback.classList.remove("hidden");
  } finally {
    els.cleanNowBtn.disabled = false;
    els.cleanNowBtn.textContent = "Bersihkan History Lama";
  }
});

els.optCooldownSeconds.addEventListener("change", async () => {
  if (!canEditSettings()) {
    return;
  }
  const nextSeconds = clampCooldownSeconds(els.optCooldownSeconds.value);
  currentSettings.cooldownSeconds = nextSeconds;
  await saveSettings({ cooldownSeconds: nextSeconds });
});

els.optStartup.addEventListener("change", async () => {
  currentSettings.autoCleanOnStartup = els.optStartup.checked;
  await saveSettings({ autoCleanOnStartup: els.optStartup.checked });
});

els.optPeriodic.addEventListener("change", async () => {
  currentSettings.periodicClean = els.optPeriodic.checked;
  await saveSettings({ periodicClean: els.optPeriodic.checked });
});

chrome.storage.onChanged.addListener(async (_changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  await loadSettings();
  renderAll();
});

window.addEventListener("unload", () => {
  if (cooldownIntervalId !== null) {
    clearInterval(cooldownIntervalId);
    cooldownIntervalId = null;
  }
  stopEditCooldownTimer();
  stopPassTicker();
});

setActiveTab("domains");
loadSettings().then(renderAll);
