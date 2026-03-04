const LOG_LIMIT = 300;
const LOAD_TIMEOUT_MS = 45000;
const MESSAGE_RETRY = 15;
const MESSAGE_RETRY_DELAY_MS = 700;
const DAY_WATCH_ALARM = "daily-day-watch";
const RUNNING_STALE_MS = 2 * 60 * 1000;

const TASKS = [
  {
    id: "duckcoding_checkin",
    title: "DuckCoding 每日签到",
    description: "访问 DuckCoding 个人中心并执行签到。",
    url: "https://duckcoding.com/console/personal",
    action: "perform-duckcoding-checkin"
  }
];

function nowIso() {
  return new Date().toISOString();
}

function todayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function taskMetaMap() {
  const map = {};
  for (const t of TASKS) {
    map[t.id] = t;
  }
  return map;
}

async function getStore() {
  const store = await browser.storage.local.get({
    dayKey: "",
    taskStates: {},
    logs: []
  });
  return store;
}

async function appendLog(level, message, extra = {}) {
  const store = await getStore();
  const logs = Array.isArray(store.logs) ? store.logs : [];
  logs.push({
    time: nowIso(),
    level,
    message,
    ...extra
  });
  await browser.storage.local.set({ logs: logs.slice(-LOG_LIMIT) });
}

function initialTaskState() {
  return {
    status: "pending",
    attemptedDate: "",
    updatedAt: "",
    detail: ""
  };
}

function isRunningStale(state) {
  if (!state || state.status !== "running") {
    return false;
  }
  if (!state.updatedAt) {
    return true;
  }
  const ts = new Date(state.updatedAt).getTime();
  if (!Number.isFinite(ts)) {
    return true;
  }
  return Date.now() - ts > RUNNING_STALE_MS;
}

async function ensureTodayState() {
  const store = await getStore();
  const today = todayKey();
  const nextTaskStates = { ...(store.taskStates || {}) };
  let changed = false;
  const recoveredTaskIds = [];

  if (store.dayKey !== today) {
    for (const task of TASKS) {
      nextTaskStates[task.id] = initialTaskState();
    }
    await browser.storage.local.set({
      dayKey: today,
      taskStates: nextTaskStates
    });
    await appendLog("info", "Daily state reset", { from: store.dayKey || "", to: today });
    return { dayKey: today, taskStates: nextTaskStates, reset: true };
  }

  for (const task of TASKS) {
    if (!nextTaskStates[task.id]) {
      nextTaskStates[task.id] = initialTaskState();
      changed = true;
      continue;
    }

    if (isRunningStale(nextTaskStates[task.id])) {
      nextTaskStates[task.id] = {
        ...nextTaskStates[task.id],
        status: "failed",
        updatedAt: nowIso(),
        detail: "上次执行中断，已自动回收，请手动重试"
      };
      changed = true;
      recoveredTaskIds.push(task.id);
    }
  }

  if (changed) {
    await browser.storage.local.set({ taskStates: nextTaskStates });
    for (const taskId of recoveredTaskIds) {
      await appendLog("warn", "Recovered stale running state", { taskId, dayKey: today });
    }
  }

  return { dayKey: today, taskStates: nextTaskStates, reset: false };
}

async function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();

    async function poll() {
      try {
        const tab = await browser.tabs.get(tabId);
        if (tab.status === "complete") {
          resolve(true);
          return;
        }
      } catch (err) {
        reject(err);
        return;
      }

      if (Date.now() - start > timeoutMs) {
        reject(new Error("Page load timeout"));
        return;
      }

      setTimeout(poll, 500);
    }

    poll();
  });
}

async function sendTaskMessageWithRetry(tabId, action) {
  let lastError = null;

  for (let i = 0; i < MESSAGE_RETRY; i += 1) {
    try {
      const response = await browser.tabs.sendMessage(tabId, { action });
      if (response) {
        return response;
      }
    } catch (err) {
      lastError = err;
    }

    await new Promise((r) => setTimeout(r, MESSAGE_RETRY_DELAY_MS));
  }

  throw lastError || new Error("Cannot reach content script");
}

async function setTaskState(taskId, patch) {
  const store = await getStore();
  const taskStates = { ...(store.taskStates || {}) };
  taskStates[taskId] = {
    ...initialTaskState(),
    ...(taskStates[taskId] || {}),
    ...patch
  };
  await browser.storage.local.set({ taskStates });
  return taskStates[taskId];
}

function summarizeResult(result) {
  if (!result) {
    return "No result";
  }
  if (typeof result.detail === "string" && result.detail) {
    return result.detail;
  }
  return result.status || "unknown";
}

async function executeTask(taskId, options = {}) {
  const meta = taskMetaMap()[taskId];
  if (!meta) {
    throw new Error(`Unknown task id: ${taskId}`);
  }

  const { manual = false } = options;
  const statePack = await ensureTodayState();
  const state = statePack.taskStates[taskId] || initialTaskState();

  const attemptedToday = state.attemptedDate === statePack.dayKey;
  const canSkipAuto = attemptedToday && state.status === "done";
  if (!manual && canSkipAuto) {
    await appendLog("info", "Skip auto task already attempted today", { taskId, dayKey: statePack.dayKey });
    return {
      taskId,
      skipped: true,
      reason: "already_attempted"
    };
  }

  await setTaskState(taskId, {
    status: "running",
    attemptedDate: statePack.dayKey,
    updatedAt: nowIso(),
    detail: "任务执行中"
  });

  await appendLog("info", "Task started", { taskId, dayKey: statePack.dayKey, manual });

  let tab = null;
  try {
    tab = await browser.tabs.create({ url: meta.url, active: false });
    await waitForTabComplete(tab.id, LOAD_TIMEOUT_MS);
    const result = await sendTaskMessageWithRetry(tab.id, meta.action);

    const successLike = result.status === "checked_in" || result.status === "already_signed";
    await setTaskState(taskId, {
      status: successLike ? "done" : "failed",
      attemptedDate: statePack.dayKey,
      updatedAt: nowIso(),
      detail: summarizeResult(result)
    });

    await appendLog(successLike ? "info" : "warn", "Task completed", {
      taskId,
      dayKey: statePack.dayKey,
      result
    });

    return { taskId, result, success: successLike };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    await setTaskState(taskId, {
      status: "failed",
      attemptedDate: statePack.dayKey,
      updatedAt: nowIso(),
      detail: msg
    });
    await appendLog("error", "Task failed", { taskId, dayKey: statePack.dayKey, error: msg });
    return { taskId, success: false, error: msg };
  } finally {
    if (tab && typeof tab.id === "number") {
      try {
        await browser.tabs.remove(tab.id);
      } catch (_) {
        // Ignore.
      }
    }
  }
}

async function runAutoDailyTasks(options = {}) {
  const { manual = false } = options;
  await ensureTodayState();
  for (const task of TASKS) {
    await executeTask(task.id, { manual });
  }
}

async function getDashboardData() {
  const state = await ensureTodayState();
  const store = await getStore();
  return {
    dayKey: state.dayKey,
    tasks: TASKS,
    taskStates: state.taskStates,
    logs: (store.logs || []).slice(-80)
  };
}

function ensureDayWatchAlarm() {
  browser.alarms.create(DAY_WATCH_ALARM, { periodInMinutes: 1 });
}

browser.runtime.onStartup.addListener(() => {
  ensureDayWatchAlarm();
  runAutoDailyTasks({ manual: false });
});

browser.runtime.onInstalled.addListener(() => {
  ensureDayWatchAlarm();
  runAutoDailyTasks({ manual: false });
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (!alarm || alarm.name !== DAY_WATCH_ALARM) {
    return;
  }
  ensureTodayState();
});

browser.runtime.onMessage.addListener((message) => {
  if (!message) {
    return undefined;
  }

  if (message.action === "get-dashboard") {
    return getDashboardData();
  }

  if (message.action === "run-all") {
    return runAutoDailyTasks({ manual: true }).then(() => getDashboardData());
  }

  if (message.action === "run-task") {
    return executeTask(message.taskId, { manual: true }).then(() => getDashboardData());
  }

  if (message.action === "clear-logs") {
    return browser.storage.local.set({ logs: [] }).then(() => getDashboardData());
  }

  return undefined;
});
