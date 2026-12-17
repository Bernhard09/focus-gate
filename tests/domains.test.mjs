import test from "node:test";
import assert from "node:assert/strict";
import {
  COOLDOWN_DURATION_OPTIONS,
  DEFAULT_SETTINGS,
  DOMAIN_MODES,
  EDIT_COOLDOWN_SECONDS,
  MAX_EFFECTIVE_COOLDOWN_SECONDS,
  RECENT_OPEN_WINDOW_MS,
  calculateEffectiveCooldown,
  clampCooldownSeconds,
  clampDailyLimitMinutes,
  clampPassMinutes,
  evaluateUrlAccess,
  findMatchingDomain,
  getAllowedCooldownDurations,
  getDailyLimitMinutes,
  getDomainMode,
  getDomainUsageForDate,
  getLocalDateKey,
  getRemainingDailyMinutes,
  hasActivePass,
  hostMatchesDomain,
  isSafeHttpUrl,
  normalizeDomain,
  normalizeDomainMode,
  pruneExpiredPasses,
  shouldRemoveUrl,
} from "../lib/domains.js";

test("DEFAULT_SETTINGS includes youtube and instagram defaults", () => {
  assert.equal(DEFAULT_SETTINGS.enabled, true);
  assert.deepEqual(DEFAULT_SETTINGS.domains, [
    "youtube.com",
    "youtu.be",
    "instagram.com",
  ]);
  assert.deepEqual(DEFAULT_SETTINGS.exceptions, []);
});

test("normalizeDomain cleans URLs, www, trailing dots, and rejects invalid inputs", () => {
  assert.equal(normalizeDomain("https://www.YouTube.com/watch?v=123"), "youtube.com");
  assert.equal(normalizeDomain("  www.instagram.com. "), "instagram.com");
  assert.equal(
    normalizeDomain("https://music.youtube.com/", { stripWww: false }),
    "music.youtube.com"
  );
  assert.equal(
    normalizeDomain("www.example.com", { stripWww: false }),
    "www.example.com"
  );
  assert.equal(normalizeDomain("youtube.com:443/feed"), "youtube.com");
  assert.equal(normalizeDomain(""), null);
  assert.equal(normalizeDomain("localhost"), null);
  assert.equal(normalizeDomain("not a domain"), null);
  assert.equal(normalizeDomain("bad_domain!.com"), null);
});

test("hostMatchesDomain matches exact domain and subdomains, not lookalikes", () => {
  assert.equal(hostMatchesDomain("youtube.com", "youtube.com"), true);
  assert.equal(hostMatchesDomain("www.youtube.com", "youtube.com"), true);
  assert.equal(hostMatchesDomain("m.youtube.com", "youtube.com"), true);
  assert.equal(hostMatchesDomain("notyoutube.com", "youtube.com"), false);
  assert.equal(hostMatchesDomain("youtube.com.evil.org", "youtube.com"), false);
});

test("shouldRemoveUrl respects enabled state, exceptions, protocols, and query strings", () => {
  const settings = {
    enabled: true,
    domains: ["youtube.com", "youtu.be", "instagram.com"],
    exceptions: ["music.youtube.com"],
  };

  assert.equal(shouldRemoveUrl("https://www.youtube.com/watch?v=abc", settings), true);
  assert.equal(shouldRemoveUrl("https://youtu.be/abc", settings), true);
  assert.equal(shouldRemoveUrl("https://www.instagram.com/reels/", settings), true);
  assert.equal(shouldRemoveUrl("https://music.youtube.com/watch?v=abc", settings), false);
  assert.equal(shouldRemoveUrl("https://www.google.com/search?q=youtube.com", settings), false);
  assert.equal(shouldRemoveUrl("https://notyoutube.com/", settings), false);
  assert.equal(shouldRemoveUrl("chrome://history/", settings), false);
  assert.equal(shouldRemoveUrl("file:///tmp/youtube.com", settings), false);

  const disabledSettings = { ...settings, enabled: false };
  assert.equal(shouldRemoveUrl("https://www.youtube.com/", disabledSettings), false);
  assert.equal(
    shouldRemoveUrl("https://www.youtube.com/", disabledSettings, { ignoreEnabled: true }),
    true
  );
});

test("DOMAIN_MODES, normalizeDomainMode, and getDomainMode resolve modes safely", () => {
  assert.deepEqual(DOMAIN_MODES, {
    HISTORY: "history",
    COOLDOWN: "cooldown",
    BLOCK: "block",
  });

  assert.equal(normalizeDomainMode("block"), "block");
  assert.equal(normalizeDomainMode("cooldown"), "cooldown");
  assert.equal(normalizeDomainMode("history"), "history");
  assert.equal(normalizeDomainMode("invalid"), "history");
  assert.equal(normalizeDomainMode("invalid", DOMAIN_MODES.BLOCK), "block");

  const settings = {
    domainModes: {
      "youtube.com": "cooldown",
      "instagram.com": "block",
      "broken.com": "unknown",
    },
  };
  assert.equal(getDomainMode("youtube.com", settings), "cooldown");
  assert.equal(getDomainMode("instagram.com", settings), "block");
  assert.equal(getDomainMode("broken.com", settings), "history");
  assert.equal(getDomainMode("missing.com", settings), "history");
});

test("clampCooldownSeconds, clampPassMinutes, and isSafeHttpUrl validate ranges and URLs", () => {
  assert.equal(clampCooldownSeconds(1), 3);
  assert.equal(clampCooldownSeconds(15), 15);
  assert.equal(clampCooldownSeconds(999), 300);
  assert.equal(clampCooldownSeconds("bad"), DEFAULT_SETTINGS.cooldownSeconds);

  assert.equal(clampPassMinutes(0), 1);
  assert.equal(clampPassMinutes(10.6), 11);
  assert.equal(clampPassMinutes(500), 240);
  assert.equal(clampPassMinutes("bad"), 10);

  assert.equal(isSafeHttpUrl("https://youtube.com/watch?v=1"), true);
  assert.equal(isSafeHttpUrl("http://example.com"), true);
  assert.equal(isSafeHttpUrl("javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("chrome://settings"), false);
  assert.equal(isSafeHttpUrl("not-a-url"), false);
});

test("findMatchingDomain selects the most specific matching domain", () => {
  const domains = ["youtube.com", "music.youtube.com", "instagram.com"];
  assert.equal(findMatchingDomain("music.youtube.com", domains), "music.youtube.com");
  assert.equal(findMatchingDomain("www.youtube.com", domains), "youtube.com");
  assert.equal(findMatchingDomain("google.com", domains), null);
});

test("hasActivePass and pruneExpiredPasses handle expiration timestamps", () => {
  const now = 10_000;
  const passes = {
    "youtube.com": 20_000,
    "youtu.be": 10_000,
    "reddit.com": 5_000,
    "bad.com": "NaN",
  };

  assert.equal(hasActivePass("youtube.com", passes, now), true);
  assert.equal(hasActivePass("youtu.be", passes, now), false);
  assert.equal(hasActivePass("reddit.com", passes, now), false);

  const pruned = pruneExpiredPasses(passes, now);
  assert.equal(pruned.changed, true);
  assert.deepEqual(pruned.activePasses, { "youtube.com": 20_000 });
  assert.deepEqual(pruned.expiredEntries, [
    ["youtu.be", 10_000],
    ["reddit.com", 5_000],
  ]);

  const alreadyClean = pruneExpiredPasses({ "youtube.com": 20_000 }, now);
  assert.equal(alreadyClean.changed, false);
  assert.deepEqual(alreadyClean.activePasses, { "youtube.com": 20_000 });
  assert.deepEqual(alreadyClean.expiredEntries, []);
});

test("evaluateUrlAccess enforces block, cooldown, passes, exceptions, and history-only modes", () => {
  const now = 100_000;
  const baseSettings = {
    enabled: true,
    domains: ["youtube.com", "instagram.com", "reddit.com"],
    domainModes: {
      "youtube.com": "cooldown",
      "instagram.com": "block",
      "reddit.com": "history",
    },
    cooldownSeconds: 20,
    dailyLimits: {},
    domainUsage: {},
    activePasses: {},
    exceptions: ["music.youtube.com"],
  };

  assert.deepEqual(
    evaluateUrlAccess("https://www.instagram.com/", { ...baseSettings, enabled: false }, now),
    { action: "allow", reason: "disabled" }
  );
  assert.deepEqual(evaluateUrlAccess("not-a-url", baseSettings, now), {
    action: "allow",
    reason: "invalid",
  });
  assert.deepEqual(evaluateUrlAccess("chrome://extensions", baseSettings, now), {
    action: "allow",
    reason: "protocol",
  });
  assert.deepEqual(
    evaluateUrlAccess("https://music.youtube.com/watch?v=1", baseSettings, now),
    { action: "allow", reason: "exception" }
  );
  assert.deepEqual(
    evaluateUrlAccess("https://example.com/", baseSettings, now),
    { action: "allow", reason: "unlisted" }
  );
  assert.deepEqual(
    evaluateUrlAccess("https://www.reddit.com/r/all", baseSettings, now),
    {
      action: "allow",
      reason: "history_only",
      matchedDomain: "reddit.com",
      mode: "history",
    }
  );
  assert.deepEqual(
    evaluateUrlAccess("https://www.instagram.com/reels/", baseSettings, now),
    {
      action: "block",
      matchedDomain: "instagram.com",
      mode: "block",
    }
  );
  assert.deepEqual(
    evaluateUrlAccess("https://www.youtube.com/watch?v=abc", baseSettings, now),
    {
      action: "cooldown",
      matchedDomain: "youtube.com",
      mode: "cooldown",
      cooldownSeconds: 20,
      cooldownBreakdown: {
        totalSeconds: 20,
        baseSeconds: 20,
        recentOpensCount: 0,
        recentPenaltySeconds: 0,
        quickReopenPenaltySeconds: 0,
        secondsSinceLastEnd: null,
      },
      dailyLimitMinutes: 0,
      usedMinutesToday: 0,
      remainingDailyMinutes: null,
    }
  );

  const withValidPass = {
    ...baseSettings,
    activePasses: { "youtube.com": now + 60_000 },
  };
  assert.deepEqual(
    evaluateUrlAccess("https://www.youtube.com/watch?v=abc", withValidPass, now),
    {
      action: "allow",
      reason: "active_pass",
      matchedDomain: "youtube.com",
      mode: "cooldown",
      passExpiresAt: now + 60_000,
    }
  );

  const withExpiredPass = {
    ...baseSettings,
    activePasses: { "youtube.com": now - 1 },
  };
  assert.deepEqual(
    evaluateUrlAccess("https://www.youtube.com/watch?v=abc", withExpiredPass, now),
    {
      action: "cooldown",
      matchedDomain: "youtube.com",
      mode: "cooldown",
      cooldownSeconds: 40,
      cooldownBreakdown: {
        totalSeconds: 40,
        baseSeconds: 20,
        recentOpensCount: 0,
        recentPenaltySeconds: 0,
        quickReopenPenaltySeconds: 20,
        secondsSinceLastEnd: 0,
      },
      dailyLimitMinutes: 0,
      usedMinutesToday: 0,
      remainingDailyMinutes: null,
    }
  );
});

test("daily limit helpers validate limits, date keys, and allowed duration options", () => {
  assert.deepEqual(COOLDOWN_DURATION_OPTIONS, [5, 10, 15]);
  assert.equal(EDIT_COOLDOWN_SECONDS, 30);

  const sampleDate = new Date(2026, 11, 17, 12, 0, 0).getTime();
  assert.equal(getLocalDateKey(sampleDate), "2026-12-17");

  assert.equal(clampDailyLimitMinutes(""), 0);
  assert.equal(clampDailyLimitMinutes(-5), 0);
  assert.equal(clampDailyLimitMinutes(60), 60);
  assert.equal(clampDailyLimitMinutes(2000), 1440);
  assert.equal(clampDailyLimitMinutes("bad"), 0);

  assert.equal(
    getDailyLimitMinutes("instagram.com", { dailyLimits: { "instagram.com": 45 } }),
    45
  );
  assert.equal(getDailyLimitMinutes("youtube.com", { dailyLimits: {} }), 0);

  assert.deepEqual(getAllowedCooldownDurations(null), [5, 10, 15]);
  assert.deepEqual(getAllowedCooldownDurations(60), [5, 10, 15]);
  assert.deepEqual(getAllowedCooldownDurations(12), [5, 10]);
  assert.deepEqual(getAllowedCooldownDurations(3), [3]);
  assert.deepEqual(getAllowedCooldownDurations(0), []);
});

test("calculateEffectiveCooldown escalates with frequent opens and quick reopens up to cap", () => {
  const now = 10_000_000;
  const dateKey = getLocalDateKey(now);

  // First open -> base 20s
  const firstOpen = calculateEffectiveCooldown(
    "instagram.com",
    { cooldownSeconds: 20, domainUsage: {}, activePasses: {} },
    now
  );
  assert.equal(firstOpen.totalSeconds, 20);

  // 2 opens within 2h + 1 open older than 2h -> +20s (only 2 count)
  const frequentOpens = calculateEffectiveCooldown(
    "instagram.com",
    {
      cooldownSeconds: 20,
      domainUsage: {
        "instagram.com": {
          dateKey,
          recentOpenTimestamps: [
            now - RECENT_OPEN_WINDOW_MS - 1000,
            now - 30 * 60 * 1000,
            now - 10 * 60 * 1000,
          ],
          lastSessionEndedAt: now - 20 * 60 * 1000,
        },
      },
    },
    now
  );
  assert.equal(frequentOpens.recentOpensCount, 2);
  assert.equal(frequentOpens.recentPenaltySeconds, 20);
  assert.equal(frequentOpens.quickReopenPenaltySeconds, 0);
  assert.equal(frequentOpens.totalSeconds, 40);

  // Reopen within 5 minutes of lastSessionEndedAt -> +20s quick reopen penalty
  const quickReopen = calculateEffectiveCooldown(
    "instagram.com",
    {
      cooldownSeconds: 20,
      domainUsage: {
        "instagram.com": {
          dateKey,
          recentOpenTimestamps: [now - 6 * 60 * 1000],
          lastSessionEndedAt: now - 60 * 1000,
        },
      },
    },
    now
  );
  assert.equal(quickReopen.recentPenaltySeconds, 10);
  assert.equal(quickReopen.quickReopenPenaltySeconds, 20);
  assert.equal(quickReopen.totalSeconds, 50);

  // Reopen within 5-15 minutes -> +10s quick reopen penalty
  const mediumReopen = calculateEffectiveCooldown(
    "instagram.com",
    {
      cooldownSeconds: 20,
      domainUsage: {
        "instagram.com": {
          dateKey,
          recentOpenTimestamps: [],
          lastSessionEndedAt: now - 10 * 60 * 1000,
        },
      },
    },
    now
  );
  assert.equal(mediumReopen.quickReopenPenaltySeconds, 10);
  assert.equal(mediumReopen.totalSeconds, 30);

  // Combined escalation capped at MAX_EFFECTIVE_COOLDOWN_SECONDS (180s)
  const manyTimestamps = Array.from({ length: 20 }, (_, i) => now - (i + 1) * 1000);
  const capped = calculateEffectiveCooldown(
    "instagram.com",
    {
      cooldownSeconds: 20,
      domainUsage: {
        "instagram.com": {
          dateKey,
          recentOpenTimestamps: manyTimestamps,
          lastSessionEndedAt: now - 10_000,
        },
      },
    },
    now
  );
  assert.equal(capped.totalSeconds, MAX_EFFECTIVE_COOLDOWN_SECONDS);
});

test("evaluateUrlAccess enforces daily limits, resets usage on new day, and allows active passes", () => {
  const now = new Date(2026, 11, 17, 14, 0, 0).getTime();
  const todayKey = getLocalDateKey(now);
  const yesterdayKey = getLocalDateKey(now - 24 * 60 * 60 * 1000);

  const settings = {
    enabled: true,
    domains: ["instagram.com"],
    domainModes: { "instagram.com": "cooldown" },
    cooldownSeconds: 20,
    dailyLimits: { "instagram.com": 30 },
    domainUsage: {
      "instagram.com": {
        dateKey: todayKey,
        usedMinutesToday: 30,
        sessionsToday: 2,
        recentOpenTimestamps: [],
      },
    },
    activePasses: {},
    exceptions: [],
  };

  assert.deepEqual(
    evaluateUrlAccess("https://www.instagram.com/", settings, now),
    {
      action: "daily_limit",
      matchedDomain: "instagram.com",
      mode: "cooldown",
      dailyLimitMinutes: 30,
      usedMinutesToday: 30,
      remainingDailyMinutes: 0,
    }
  );

  // Active pass still allowed even if usedMinutesToday === dailyLimitMinutes
  assert.deepEqual(
    evaluateUrlAccess(
      "https://www.instagram.com/",
      { ...settings, activePasses: { "instagram.com": now + 300_000 } },
      now
    ),
    {
      action: "allow",
      reason: "active_pass",
      matchedDomain: "instagram.com",
      mode: "cooldown",
      passExpiresAt: now + 300_000,
    }
  );

  // Previous day's usage resets for today
  const prevDayUsage = getDomainUsageForDate(
    "instagram.com",
    {
      "instagram.com": {
        dateKey: yesterdayKey,
        usedMinutesToday: 30,
        sessionsToday: 3,
        recentOpenTimestamps: [],
      },
    },
    now
  );
  assert.equal(prevDayUsage.usedMinutesToday, 0);
  assert.equal(
    getRemainingDailyMinutes(
      "instagram.com",
      {
        ...settings,
        domainUsage: {
          "instagram.com": {
            dateKey: yesterdayKey,
            usedMinutesToday: 30,
            sessionsToday: 3,
          },
        },
      },
      now
    ),
    30
  );
});

