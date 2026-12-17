export const DOMAIN_MODES = Object.freeze({
  HISTORY: "history",
  COOLDOWN: "cooldown",
  BLOCK: "block",
});

export const COOLDOWN_DURATION_OPTIONS = Object.freeze([5, 10, 15]);
export const EDIT_COOLDOWN_SECONDS = 30;
export const RECENT_OPEN_WINDOW_MS = 2 * 60 * 60 * 1000;
export const MAX_EFFECTIVE_COOLDOWN_SECONDS = 180;

const VALID_MODES = new Set(Object.values(DOMAIN_MODES));

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  domains: ["youtube.com", "youtu.be", "instagram.com"],
  domainModes: Object.freeze({
    "youtube.com": DOMAIN_MODES.COOLDOWN,
    "youtu.be": DOMAIN_MODES.COOLDOWN,
    "instagram.com": DOMAIN_MODES.COOLDOWN,
  }),
  defaultMode: DOMAIN_MODES.BLOCK,
  cooldownSeconds: 20,
  dailyLimits: Object.freeze({
    "instagram.com": 60,
  }),
  domainUsage: Object.freeze({}),
  activePasses: Object.freeze({}),
  exceptions: [],
  autoCleanOnStartup: true,
  periodicClean: true,
  removedCount: 0,
  lastCleanedAt: null,
});

const LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Normalize a domain or URL string into a lowercase hostname.
 * Returns null if the input is not a valid domain.
 */
export function normalizeDomain(input, { stripWww = true } = {}) {
  if (typeof input !== "string") {
    return null;
  }

  let value = input.trim().toLowerCase();
  if (!value || /\s/.test(value)) {
    return null;
  }

  if (value.includes("://") || value.includes("/") || value.includes(":")) {
    try {
      const candidate = value.includes("://") ? value : `https://${value}`;
      const parsed = new URL(candidate);
      value = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  value = value.replace(/\.+$/, "");
  if (stripWww) {
    value = value.replace(/^www\./, "");
  }

  if (!value || value.length > 253 || !value.includes(".")) {
    return null;
  }

  const labels = value.split(".");
  if (labels.some((label) => !LABEL_REGEX.test(label))) {
    return null;
  }

  return value;
}

/**
 * Check whether a hostname matches a domain or any of its subdomains.
 */
export function hostMatchesDomain(hostname, domain) {
  if (typeof hostname !== "string" || typeof domain !== "string") {
    return false;
  }

  const cleanHost = hostname.trim().toLowerCase().replace(/\.+$/, "");
  const cleanDomain = domain.trim().toLowerCase().replace(/\.+$/, "");

  if (!cleanHost || !cleanDomain) {
    return false;
  }

  return cleanHost === cleanDomain || cleanHost.endsWith(`.${cleanDomain}`);
}

/**
 * Determine if a URL should be deleted from browser history according to settings.
 */
export function shouldRemoveUrl(urlString, settings, { ignoreEnabled = false } = {}) {
  if (!settings || (!ignoreEnabled && !settings.enabled)) {
    return false;
  }

  if (typeof urlString !== "string" || !urlString) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hostname) {
    return false;
  }

  const exceptions = Array.isArray(settings.exceptions) ? settings.exceptions : [];
  if (exceptions.some((exception) => hostMatchesDomain(hostname, exception))) {
    return false;
  }

  const domains = Array.isArray(settings.domains) ? settings.domains : [];
  return domains.some((domain) => hostMatchesDomain(hostname, domain));
}

export function normalizeDomainMode(mode, fallback = DOMAIN_MODES.HISTORY) {
  if (typeof mode === "string" && VALID_MODES.has(mode)) {
    return mode;
  }
  return VALID_MODES.has(fallback) ? fallback : DOMAIN_MODES.HISTORY;
}

export function clampCooldownSeconds(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.cooldownSeconds;
  }
  return Math.min(300, Math.max(3, Math.round(num)));
}

export function clampPassMinutes(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 10;
  }
  return Math.min(240, Math.max(1, Math.round(num)));
}

export function isSafeHttpUrl(urlString) {
  if (typeof urlString !== "string" || !urlString) {
    return false;
  }
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function findMatchingDomain(hostname, domains) {
  if (typeof hostname !== "string" || !hostname || !Array.isArray(domains)) {
    return null;
  }

  let bestMatch = null;
  let bestLength = -1;

  for (const domain of domains) {
    if (typeof domain !== "string") {
      continue;
    }
    const trimmed = domain.trim().toLowerCase().replace(/\.+$/, "");
    if (!trimmed) {
      continue;
    }
    if (hostMatchesDomain(hostname, trimmed) && trimmed.length > bestLength) {
      bestMatch = domain;
      bestLength = trimmed.length;
    }
  }

  return bestMatch;
}

export function getDomainMode(domain, settings) {
  if (typeof domain !== "string" || !domain || !settings?.domainModes) {
    return DOMAIN_MODES.HISTORY;
  }
  return normalizeDomainMode(settings.domainModes[domain], DOMAIN_MODES.HISTORY);
}

export function hasActivePass(domain, activePasses, now = Date.now()) {
  if (typeof domain !== "string" || !domain || !activePasses || typeof activePasses !== "object") {
    return false;
  }
  const expiresAt = Number(activePasses[domain]);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function pruneExpiredPasses(activePasses, now = Date.now()) {
  const cleaned = {};
  const expiredEntries = [];
  let changed = false;

  if (!activePasses || typeof activePasses !== "object" || Array.isArray(activePasses)) {
    return { activePasses: cleaned, changed: Boolean(activePasses), expiredEntries };
  }

  for (const [domain, rawExpiresAt] of Object.entries(activePasses)) {
    const expiresAt = Number(rawExpiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > now) {
      cleaned[domain] = expiresAt;
    } else {
      changed = true;
      if (Number.isFinite(expiresAt) && expiresAt > 0) {
        expiredEntries.push([domain, expiresAt]);
      }
    }
  }

  return { activePasses: cleaned, changed, expiredEntries };
}

export function getLocalDateKey(now = Date.now()) {
  const date = new Date(now);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function clampDailyLimitMinutes(value) {
  if (value === "" || value === null || value === undefined) {
    return 0;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.min(1440, Math.round(num));
}

export function getDailyLimitMinutes(domain, settings) {
  if (typeof domain !== "string" || !domain || !settings?.dailyLimits) {
    return 0;
  }
  return clampDailyLimitMinutes(settings.dailyLimits[domain]);
}

export function getDomainUsageForDate(domain, domainUsage, now = Date.now()) {
  const todayKey = getLocalDateKey(now);
  const entry =
    typeof domain === "string" &&
    domain &&
    domainUsage &&
    typeof domainUsage === "object" &&
    !Array.isArray(domainUsage)
      ? domainUsage[domain]
      : null;

  const isSameDay = Boolean(entry && typeof entry === "object" && entry.dateKey === todayKey);
  const usedMinutesToday = isSameDay
    ? Math.max(0, Math.round(Number(entry.usedMinutesToday) || 0))
    : 0;
  const sessionsToday = isSameDay
    ? Math.max(0, Math.round(Number(entry.sessionsToday) || 0))
    : 0;

  const rawTimestamps = Array.isArray(entry?.recentOpenTimestamps)
    ? entry.recentOpenTimestamps
    : [];
  const recentOpenTimestamps = rawTimestamps
    .map((ts) => Number(ts))
    .filter((ts) => Number.isFinite(ts) && ts > 0 && ts <= now && now - ts <= RECENT_OPEN_WINDOW_MS);

  const rawEndedAt = Number(entry?.lastSessionEndedAt);
  const lastSessionEndedAt = Number.isFinite(rawEndedAt) && rawEndedAt > 0 ? rawEndedAt : null;

  const rawStartedAt = Number(entry?.lastPassStartedAt);
  const lastPassStartedAt = Number.isFinite(rawStartedAt) && rawStartedAt > 0 ? rawStartedAt : null;

  const rawLastMinutes = Number(entry?.lastPassMinutes);
  const lastPassMinutes =
    Number.isFinite(rawLastMinutes) && rawLastMinutes > 0 ? Math.round(rawLastMinutes) : 0;

  return {
    dateKey: todayKey,
    usedMinutesToday,
    sessionsToday,
    recentOpenTimestamps,
    lastSessionEndedAt,
    lastPassStartedAt,
    lastPassMinutes,
  };
}

export function getRemainingDailyMinutes(domain, settings, now = Date.now()) {
  const limit = getDailyLimitMinutes(domain, settings);
  if (limit <= 0) {
    return null;
  }
  const usage = getDomainUsageForDate(domain, settings?.domainUsage, now);
  return Math.max(0, limit - usage.usedMinutesToday);
}

export function getAllowedCooldownDurations(remainingDailyMinutes) {
  if (remainingDailyMinutes === null || remainingDailyMinutes === undefined) {
    return [...COOLDOWN_DURATION_OPTIONS];
  }
  const remaining = Math.floor(Number(remainingDailyMinutes));
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return [];
  }
  const filtered = COOLDOWN_DURATION_OPTIONS.filter((m) => m <= remaining);
  if (filtered.length === 0) {
    return [remaining];
  }
  return filtered;
}

export function calculateEffectiveCooldown(domain, settings, now = Date.now()) {
  const baseSeconds = clampCooldownSeconds(settings?.cooldownSeconds);
  const usage = getDomainUsageForDate(domain, settings?.domainUsage, now);
  const recentOpensCount = usage.recentOpenTimestamps.length;
  const recentPenaltySeconds = recentOpensCount * 10;

  const rawExpiredPass = Number(settings?.activePasses?.[domain]);
  const expiredPassEnd =
    Number.isFinite(rawExpiredPass) && rawExpiredPass > 0 && rawExpiredPass <= now
      ? rawExpiredPass
      : 0;
  const effectiveLastEnd = Math.max(usage.lastSessionEndedAt || 0, expiredPassEnd);

  const secondsSinceLastEnd =
    effectiveLastEnd > 0 && now >= effectiveLastEnd
      ? Math.floor((now - effectiveLastEnd) / 1000)
      : null;

  let quickReopenPenaltySeconds = 0;
  if (secondsSinceLastEnd !== null) {
    if (secondsSinceLastEnd <= 5 * 60) {
      quickReopenPenaltySeconds = 20;
    } else if (secondsSinceLastEnd <= 15 * 60) {
      quickReopenPenaltySeconds = 10;
    }
  }

  const totalSeconds = Math.min(
    MAX_EFFECTIVE_COOLDOWN_SECONDS,
    baseSeconds + recentPenaltySeconds + quickReopenPenaltySeconds
  );

  return {
    totalSeconds,
    baseSeconds,
    recentOpensCount,
    recentPenaltySeconds,
    quickReopenPenaltySeconds,
    secondsSinceLastEnd,
  };
}

/**
 * Evaluate whether a URL should be allowed, blocked, or gated by strict cooldown.
 */
export function evaluateUrlAccess(urlString, settings, now = Date.now()) {
  if (!settings || !settings.enabled) {
    return { action: "allow", reason: "disabled" };
  }

  if (typeof urlString !== "string" || !urlString) {
    return { action: "allow", reason: "invalid" };
  }

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return { action: "allow", reason: "invalid" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { action: "allow", reason: "protocol" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hostname) {
    return { action: "allow", reason: "invalid" };
  }

  const exceptions = Array.isArray(settings.exceptions) ? settings.exceptions : [];
  if (exceptions.some((exception) => hostMatchesDomain(hostname, exception))) {
    return { action: "allow", reason: "exception" };
  }

  const matchedDomain = findMatchingDomain(hostname, settings.domains);
  if (!matchedDomain) {
    return { action: "allow", reason: "unlisted" };
  }

  const mode = getDomainMode(matchedDomain, settings);
  if (mode === DOMAIN_MODES.HISTORY) {
    return { action: "allow", reason: "history_only", matchedDomain, mode };
  }

  if (mode === DOMAIN_MODES.BLOCK) {
    return { action: "block", matchedDomain, mode };
  }

  if (hasActivePass(matchedDomain, settings.activePasses, now)) {
    return {
      action: "allow",
      reason: "active_pass",
      matchedDomain,
      mode,
      passExpiresAt: Number(settings.activePasses[matchedDomain]),
    };
  }

  const dailyLimitMinutes = getDailyLimitMinutes(matchedDomain, settings);
  const usage = getDomainUsageForDate(matchedDomain, settings.domainUsage, now);
  const remainingDailyMinutes = getRemainingDailyMinutes(matchedDomain, settings, now);

  if (dailyLimitMinutes > 0 && remainingDailyMinutes <= 0) {
    return {
      action: "daily_limit",
      matchedDomain,
      mode,
      dailyLimitMinutes,
      usedMinutesToday: usage.usedMinutesToday,
      remainingDailyMinutes: 0,
    };
  }

  const cooldownBreakdown = calculateEffectiveCooldown(matchedDomain, settings, now);

  return {
    action: "cooldown",
    matchedDomain,
    mode,
    cooldownSeconds: cooldownBreakdown.totalSeconds,
    cooldownBreakdown,
    dailyLimitMinutes,
    usedMinutesToday: usage.usedMinutesToday,
    remainingDailyMinutes,
  };
}

