import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Expire trials that have passed their trialEndsAt date — runs daily at 3am UTC
crons.daily(
  "expire-trials",
  { hourUTC: 3, minuteUTC: 0 },
  internal.subscriptions.expireTrials
);

// Cleanup expired admin sessions — runs hourly
crons.interval(
  "cleanup-admin-sessions",
  { minutes: 60 },
  internal.admin.cleanupExpiredSessions
);

// Process nurture sequence for new users — runs daily at 10am UTC (good for UK)
// Sends day 1-5 welcome nudges, trial ending reminders, re-engagement messages
crons.daily(
  "nurture-sequence",
  { hourUTC: 10, minuteUTC: 0 },
  internal.nurture.processNurtureSequence
);

// Prune notifications older than 30 days — runs daily at 4am UTC
crons.daily(
  "prune-old-notifications",
  { hourUTC: 4, minuteUTC: 0 },
  internal.notifications.pruneOld
);

// Auto-archive stale pantry items — runs daily at 3am UTC
// Archives items that are out-of-stock, not pinned, with no purchase in 90 days
crons.daily(
  "archive stale pantry items",
  { hourUTC: 3, minuteUTC: 0 },
  internal.pantryItems.archiveStaleItems,
);

// Compute daily platform metrics — runs daily at 2am UTC
// Precomputes analytics to avoid full table scans in admin dashboard
crons.daily(
  "compute-daily-metrics",
  { hourUTC: 2, minuteUTC: 0 },
  internal.analytics.computeDailyMetrics
);

// Aggregate daily AI usage for capacity planning — runs daily at 1am UTC
crons.daily(
  "aggregate-ai-usage-daily",
  { hourUTC: 1, minuteUTC: 0 },
  internal.analytics.aggregateAIUsageDaily
);

// Check AI capacity alerts (after daily aggregation) — runs daily at 2:15am UTC
crons.daily(
  "check-ai-capacity",
  { hourUTC: 2, minuteUTC: 15 },
  internal.monitoring.checkAICapacity
);

// Check Azure TTS character quota — runs daily at 2:30am UTC
crons.daily(
  "check-tts-quota",
  { hourUTC: 2, minuteUTC: 30 },
  internal.monitoring.checkTTSQuota
);

// Provider scaling nudge — counts AI DAU and alerts admin when approaching free tier limits
// Runs at 9pm UTC (end of UK peak usage) to capture full day's activity
crons.daily(
  "check-provider-scaling-needs",
  { hourUTC: 21, minuteUTC: 0 },
  internal.monitoring.checkProviderScalingNeeds
);

// Advanced Analytics — Phase 2
crons.daily(
  "compute-user-segments",
  { hourUTC: 2, minuteUTC: 30 },
  internal.analytics_advanced.computeUserSegments
);

crons.daily(
  "compute-cohort-retention",
  { hourUTC: 3, minuteUTC: 0 },
  internal.analytics_advanced.computeCohortRetention
);

crons.daily(
  "compute-churn-risk",
  { hourUTC: 3, minuteUTC: 30 },
  internal.analytics_advanced.computeChurnRisk
);

crons.monthly(
  "compute-monthly-analytics",
  { day: 1, hourUTC: 4, minuteUTC: 0 },
  internal.analytics_advanced.runMonthlyAnalytics
);

// Automated Workflows — Phase 4
crons.daily(
  "process-workflows",
  { hourUTC: 5, minuteUTC: 0 },
  internal.workflows.processWorkflows
);

// Real-time Monitoring — Phase 4
crons.interval(
  "check-receipt-health",
  { minutes: 30 },
  internal.monitoring.checkReceiptFailures
);

crons.interval(
  "check-api-latency",
  { minutes: 15 },
  internal.monitoring.checkApiLatency
);

crons.interval(
  "check-security-anomalies",
  { minutes: 15 },
  internal.monitoring.checkSecurityAnomalies
);

crons.interval(
  "check-price-anomalies",
  { minutes: 30 },
  internal.monitoring.checkPriceAnomalies
);

crons.daily(
  "prune-old-alerts",
  { hourUTC: 5, minuteUTC: 0 },
  internal.monitoring.pruneAlerts
);

// Maintenance: Move old admin logs to archive weekly (Sunday at 2am UTC)
// Uses dayOfWeek parameter required by Convex crons.weekly()
crons.weekly(
  "archive-old-admin-logs",
  { dayOfWeek: "sunday", hourUTC: 2, minuteUTC: 0 },
  internal.admin.archiveOldAdminLogs
);

// Scheduled Reports: Weekly Summary (Monday at 6am)
crons.weekly(
  "weekly-admin-summary-report",
  { dayOfWeek: "monday", hourUTC: 6, minuteUTC: 0 },
  internal.admin.runScheduledReports,
  { type: "weekly_summary" }
);

// Scheduled Reports: Monthly Financial (1st of month at 7am)
crons.monthly(
  "monthly-financial-report",
  { day: 1, hourUTC: 7, minuteUTC: 0 },
  internal.admin.runScheduledReports,
  { type: "monthly_financial" }
);

// Points System — Phase 2
crons.monthly(
  "expire-old-points",
  { day: 1, hourUTC: 1, minuteUTC: 0 },
  internal.points.expireOldPoints
);

// Global Catalog & Data Maintenance
crons.monthly(
  "compress-old-price-history",
  { day: 1, hourUTC: 1, minuteUTC: 30 },
  internal.priceHistory.compressOldData
);

crons.monthly(
  "prune-stale-products",
  { day: 1, hourUTC: 2, minuteUTC: 0 },
  internal.currentPrices.pruneStale
);

crons.monthly(
  "cleanup-old-receipt-images",
  { day: 15, hourUTC: 3, minuteUTC: 0 },
  internal.receipts.cleanupOldImages
);

// Cleanup processed webhook records older than 90 days
crons.monthly(
  "cleanup-old-webhooks",
  { day: 1, hourUTC: 4, minuteUTC: 30 },
  internal.stripe.cleanupOldWebhooks
);

// Prune health analysis older than 30 days
crons.daily(
  "prune-stale-health-analyses",
  { hourUTC: 4, minuteUTC: 30 },
  internal.shoppingLists.pruneStaleHealthAnalyses
);

crons.daily(
  "reconcile-stripe-points",
  { hourUTC: 2, minuteUTC: 30 },
  internal.stripe.reconcilePointRedemptions
);

crons.hourly(
  "check-fraud-alerts",
  { minuteUTC: 0 },
  internal.points.checkFraudAlerts
);

// Cleanup expired point reservations (orphaned pending reservations past 5-minute window)
crons.hourly(
  "cleanup-expired-reservations",
  { minuteUTC: 15 },
  internal.stripe.cleanupExpiredReservations
);

// Auto-deactivate seasonal events past their end date — runs daily at 0:30am UTC
crons.daily(
  "deactivate-expired-events",
  { hourUTC: 0, minuteUTC: 30 },
  internal.events.deactivateExpiredEvents
);

// Stock Update Reminders — Wednesdays and Fridays at 6pm UTC
crons.weekly(
  "stock-reminder-wednesday",
  { dayOfWeek: "wednesday", hourUTC: 18, minuteUTC: 0 },
  internal.pantryReminders.sendStockUpdateReminders,
  { day: "wednesday" }
);

crons.weekly(
  "stock-reminder-friday",
  { dayOfWeek: "friday", hourUTC: 18, minuteUTC: 0 },
  internal.pantryReminders.sendStockUpdateReminders,
  { day: "friday" }
);

// Raises an alert even if the import itself never ran
crons.daily(
  "check-open-prices",
  { hourUTC: 6, minuteUTC: 40 },
  internal.openPrices.checkImport,
  {}
);

// UK shelf prices from Open Prices (ODbL)
crons.daily(
  "import-open-prices",
  { hourUTC: 3, minuteUTC: 40 },
  internal.openPrices.importUk,
  { maxPages: 30 }
);

// Ends budget periods and sweeps what was kept under cap into savings
crons.daily(
  "close-budget-periods",
  { hourUTC: 4, minuteUTC: 20 },
  internal.money.close.closeDueForAll,
  {}
);

export default crons;
