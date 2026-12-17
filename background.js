import {
  DEFAULT_SETTINGS,
  DOMAIN_MODES,
  clampCooldownSeconds,
  evaluateUrlAccess,
  getAllowedCooldownDurations,
  getDomainMode,
  getDomainUsageForDate,
  getRemainingDailyMinutes,
  normalizeDomainMode,
  pruneExpiredPasses,
  shouldRemoveUrl,
} from "./lib/domains.js";

const PERIODIC_ALARM_NAME = "periodic-history-clean";
const PERIODIC_INTERVAL_MINUTES = 30;
const PASS_ALARM_PREFIX = "pass-expire:";
const DELETE_CHUNK_SIZE = 50;

let statsQueue = Promise.resolve();

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function getSettings() {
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

function recordCleanupStats(addedCount, { updateTimestamp = false } = {}) {
  statsQueue = statsQueue.then(async () => {
    const { removedCount } = await chrome.storage.local.get({
      removedCount: DEFAULT_SETTINGS.removedCount,
    });
    const nextCount = (Number(removedCount) || 0) + addedCount;
    const patch = { removedCount: nextCount };
    if (updateTimestamp) {
      patch.lastCleanedAt = Date.now();
    }
    await saveSettings(patch);
  });
  return statsQueue;
}

async function updateBadge(enabled) {
  if (enabled) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }
  await chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
  await chrome.action.setBadgeText({ text: "OFF" });
}

async function syncPeriodicAlarm(enabled, periodicClean) {
  if (enabled && periodicClean) {
    await chrome.alarms.create(PERIODIC_ALARM_NAME, {
      periodInMinutes: PERIODIC_INTERVAL_MINUTES,
    });
  } else {
    await chrome.alarms.clear(PERIODIC_ALARM_NAME);
  }
}

function buildBlockedPageUrl(targetUrl, domain, mode) {
  const baseUrl = chrome.runtime.getURL("blocked.html");
  const params = new URLSearchParams({
    url: targetUrl,
    domain,
    mode,
  });
  return `${baseUrl}?${params.toString()}`;
}

function recordExpiredPassEnds(domainUsage, expiredEntries, now = Date.now()) {
  const nextUsage = isPlainObject(domainUsage) ? { ...domainUsage } : {};
  for (const [domain, expiresAt] of expiredEntries) {
    const base = getDomainUsageForDate(domain, nextUsage, now);
    nextUsage[domain] = {
      ...base,
      lastSessionEndedAt: Math.max(base.lastSessionEndedAt || 0, expiresAt),
      lastPassStartedAt: null,
      lastPassMinutes: 0,
    };
  }
  return nextUsage;
}

async function enforceTabAccess(tabId, urlString, settings) {
  if (typeof tabId !== "number" || tabId < 0 || !urlString) {
    return;
  }

  const result = evaluateUrlAccess(urlString, settings);
  if (
    result.action !== "block" &&
    result.action !== "cooldown" &&
    result.action !== "daily_limit"
  ) {
    return;
  }

  const modeParam =
    result.action === "daily_limit" ? "daily_limit" : result.mode;
  const blockedUrl = buildBlockedPageUrl(
    urlString,
    result.matchedDomain,
    modeParam
  );

  try {
    await chrome.tabs.update(tabId, { url: blockedUrl });
  } catch {
    // Tab might have closed or navigated away mid-flight.
  }

  if (shouldRemoveUrl(urlString, settings)) {
    try {
      await chrome.history.deleteUrl({ url: urlString });
    } catch {
      // Ignore history deletion errors on transient redirects.
    }
  }
}

async function enforceAllOpenTabs(settings) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map((tab) => {
      if (typeof tab.id !== "number" || !tab.url) {
        return Promise.resolve();
      }
      return enforceTabAccess(tab.id, tab.url, settings);
    })
  );
}

async function syncPassAlarms(activePasses, domainUsage) {
  const now = Date.now();
  const {
    activePasses: cleaned,
    changed,
    expiredEntries,
  } = pruneExpiredPasses(activePasses, now);

  if (changed || expiredEntries.length > 0) {
    const patch = { activePasses: cleaned };
    if (expiredEntries.length > 0) {
      patch.domainUsage = recordExpiredPassEnds(
        domainUsage,
        expiredEntries,
        now
      );
    }
    await saveSettings(patch);
  }

  const alarms = await chrome.alarms.getAll();
  const desiredAlarmNames = new Set(
    Object.keys(cleaned).map((domain) => `${PASS_ALARM_PREFIX}${domain}`)
  );

  await Promise.all(
    alarms
      .filter(
        (alarm) =>
          alarm.name.startsWith(PASS_ALARM_PREFIX) &&
          !desiredAlarmNames.has(alarm.name)
      )
      .map((alarm) => chrome.alarms.clear(alarm.name))
  );

  await Promise.all(
    Object.entries(cleaned).map(([domain, expiresAt]) =>
      chrome.alarms.create(`${PASS_ALARM_PREFIX}${domain}`, {
        when: expiresAt,
      })
    )
  );
}

async function cleanExistingHistory({ ignoreEnabled = false } = {}) {
  const settings = await getSettings();
  if ((!ignoreEnabled && !settings.enabled) || settings.domains.length === 0) {
    return { removed: 0 };
  }

  const urlsToDelete = new Set();

  for (const domain of settings.domains) {
    const items = await chrome.history.search({
      text: domain,
      startTime: 0,
      maxResults: 10000,
    });

    for (const item of items) {
      if (item.url && shouldRemoveUrl(item.url, settings, { ignoreEnabled })) {
        urlsToDelete.add(item.url);
      }
    }
  }

  const urls = Array.from(urlsToDelete);
  for (let i = 0; i < urls.length; i += DELETE_CHUNK_SIZE) {
    const chunk = urls.slice(i, i + DELETE_CHUNK_SIZE);
    await Promise.all(chunk.map((url) => chrome.history.deleteUrl({ url })));
  }

  await recordCleanupStats(urls.length, { updateTimestamp: true });
  return { removed: urls.length };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const initialPatch = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) {
      if (Array.isArray(value)) {
        initialPatch[key] = [...value];
      } else if (isPlainObject(value)) {
        initialPatch[key] = { ...value };
      } else {
        initialPatch[key] = value;
      }
    }
  }
  if (Object.keys(initialPatch).length > 0) {
    await saveSettings(initialPatch);
  }

  const settings = await getSettings();
  await updateBadge(settings.enabled);
  await syncPeriodicAlarm(settings.enabled, settings.periodicClean);
  await syncPassAlarms(settings.activePasses, settings.domainUsage);
  await enforceAllOpenTabs(settings);
  await cleanExistingHistory();
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  await updateBadge(settings.enabled);
  await syncPeriodicAlarm(settings.enabled, settings.periodicClean);
  await syncPassAlarms(settings.activePasses, settings.domainUsage);
  await enforceAllOpenTabs(settings);
  if (settings.autoCleanOnStartup) {
    await cleanExistingHistory();
  }
});

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0 || details.tabId < 0 || !details.url) {
    return;
  }
  const settings = await getSettings();
  await enforceTabAccess(details.tabId, details.url, settings);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo?.url) {
    return;
  }
  const settings = await getSettings();
  await enforceTabAccess(tabId, changeInfo.url, settings);
});

chrome.history.onVisited.addListener(async (historyItem) => {
  if (!historyItem?.url) {
    return;
  }

  const settings = await getSettings();
  if (!shouldRemoveUrl(historyItem.url, settings)) {
    return;
  }

  await chrome.history.deleteUrl({ url: historyItem.url });
  await recordCleanupStats(1);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === PERIODIC_ALARM_NAME) {
    await cleanExistingHistory();
    return;
  }

  if (alarm.name.startsWith(PASS_ALARM_PREFIX)) {
    const now = Date.now();
    const settings = await getSettings();
    const {
      activePasses,
      changed,
      expiredEntries,
    } = pruneExpiredPasses(settings.activePasses, now);

    let nextUsage = settings.domainUsage;
    if (changed || expiredEntries.length > 0) {
      const patch = { activePasses };
      if (expiredEntries.length > 0) {
        nextUsage = recordExpiredPassEnds(
          settings.domainUsage,
          expiredEntries,
          now
        );
        patch.domainUsage = nextUsage;
      }
      await saveSettings(patch);
    }

    const updatedSettings = {
      ...settings,
      activePasses,
      domainUsage: nextUsage,
    };
    await enforceAllOpenTabs(updatedSettings);
  }
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  const needsBadgeOrPeriodic = Boolean(changes.enabled || changes.periodicClean);
  const needsEnforcement = Boolean(
    changes.enabled ||
      changes.domains ||
      changes.domainModes ||
      changes.dailyLimits ||
      changes.exceptions ||
      changes.activePasses
  );

  if (!needsBadgeOrPeriodic && !needsEnforcement) {
    return;
  }

  const settings = await getSettings();

  if (needsBadgeOrPeriodic) {
    await updateBadge(settings.enabled);
    await syncPeriodicAlarm(settings.enabled, settings.periodicClean);
  }

  if (changes.activePasses) {
    await syncPassAlarms(settings.activePasses, settings.domainUsage);
  }

  if (needsEnforcement) {
    await enforceAllOpenTabs(settings);
  }
});

async function handleGrantPass(domain, minutes) {
  const now = Date.now();
  const settings = await getSettings();

  if (!settings.domains.includes(domain)) {
    return { ok: false, error: "Domain tidak ada di daftar." };
  }
  if (getDomainMode(domain, settings) !== DOMAIN_MODES.COOLDOWN) {
    return { ok: false, error: "Domain tidak menggunakan mode cooldown." };
  }

  const remainingDailyMinutes = getRemainingDailyMinutes(domain, settings, now);
  if (remainingDailyMinutes !== null && remainingDailyMinutes <= 0) {
    return { ok: false, error: "Batas harian untuk domain ini sudah habis." };
  }

  const allowedDurations = getAllowedCooldownDurations(remainingDailyMinutes);
  const requestedMinutes = Math.round(Number(minutes));
  if (!allowedDurations.includes(requestedMinutes)) {
    return {
      ok: false,
      error: "Pilih durasi yang tersedia (5, 10, atau 15 menit).",
    };
  }

  const {
    activePasses: currentPasses,
    expiredEntries,
  } = pruneExpiredPasses(settings.activePasses, now);

  const baseUsage =
    expiredEntries.length > 0
      ? recordExpiredPassEnds(settings.domainUsage, expiredEntries, now)
      : { ...settings.domainUsage };

  const usage = getDomainUsageForDate(domain, baseUsage, now);
  const nextUsage = {
    ...baseUsage,
    [domain]: {
      ...usage,
      usedMinutesToday: usage.usedMinutesToday + requestedMinutes,
      sessionsToday: usage.sessionsToday + 1,
      recentOpenTimestamps: [...usage.recentOpenTimestamps, now],
      lastPassStartedAt: now,
      lastPassMinutes: requestedMinutes,
    },
  };

  const expiresAt = now + requestedMinutes * 60 * 1000;
  const nextPasses = {
    ...currentPasses,
    [domain]: expiresAt,
  };

  await saveSettings({ activePasses: nextPasses, domainUsage: nextUsage });
  await chrome.alarms.create(`${PASS_ALARM_PREFIX}${domain}`, {
    when: expiresAt,
  });

  return {
    ok: true,
    domain,
    minutes: requestedMinutes,
    expiresAt,
  };
}

async function handleRevokePass(domain) {
  const now = Date.now();
  const settings = await getSettings();
  const nextPasses = { ...settings.activePasses };
  delete nextPasses[domain];

  const usage = getDomainUsageForDate(domain, settings.domainUsage, now);
  let nextUsedMinutes = usage.usedMinutesToday;
  if (
    usage.lastPassStartedAt &&
    usage.lastPassMinutes > 0 &&
    usage.usedMinutesToday > 0
  ) {
    const elapsedMinutes = Math.max(
      1,
      Math.ceil((now - usage.lastPassStartedAt) / 60000)
    );
    const refund = Math.max(0, usage.lastPassMinutes - elapsedMinutes);
    nextUsedMinutes = Math.max(0, usage.usedMinutesToday - refund);
  }

  const nextUsage = {
    ...settings.domainUsage,
    [domain]: {
      ...usage,
      usedMinutesToday: nextUsedMinutes,
      lastSessionEndedAt: now,
      lastPassStartedAt: null,
      lastPassMinutes: 0,
    },
  };

  await chrome.alarms.clear(`${PASS_ALARM_PREFIX}${domain}`);
  await saveSettings({ activePasses: nextPasses, domainUsage: nextUsage });
  await enforceAllOpenTabs({
    ...settings,
    activePasses: nextPasses,
    domainUsage: nextUsage,
  });

  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "CLEAN_NOW") {
    cleanExistingHistory({ ignoreEnabled: true })
      .then((result) => sendResponse({ ok: true, removed: result.removed }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err?.message || "Gagal membersihkan riwayat",
        })
      );
    return true;
  }

  if (message?.type === "GRANT_PASS") {
    handleGrantPass(message.domain, message.minutes)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err?.message || "Gagal membuka akses sementara",
        })
      );
    return true;
  }

  if (message?.type === "REVOKE_PASS") {
    handleRevokePass(message.domain)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err?.message || "Gagal mengunci akses kembali",
        })
      );
    return true;
  }

  if (message?.type === "CLOSE_CURRENT_TAB") {
    const tabId = sender?.tab?.id;
    if (typeof tabId === "number") {
      chrome.tabs
        .remove(tabId)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    sendResponse({ ok: false });
    return false;
  }

  return false;
});
