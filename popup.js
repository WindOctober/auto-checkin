function fmtDateTime(iso) {
  if (!iso) {
    return "-";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function statusText(status) {
  switch (status) {
    case "pending":
      return "待执行";
    case "running":
      return "执行中";
    case "done":
      return "已完成";
    case "failed":
      return "失败";
    default:
      return status || "未知";
  }
}

function statusClass(status) {
  if (status === "running" || status === "done" || status === "failed") {
    return `status-${status}`;
  }
  return "status-pending";
}

async function send(action, payload = {}) {
  return browser.runtime.sendMessage({ action, ...payload });
}

function setBusy(id, busy) {
  const btn = document.getElementById(id);
  if (!btn) {
    return;
  }
  btn.disabled = busy;
}

async function runTask(taskId) {
  setBusy("run-all", true);
  setBusy("refresh", true);
  try {
    await send("run-task", { taskId });
    await loadDashboard();
  } finally {
    setBusy("run-all", false);
    setBusy("refresh", false);
  }
}

function renderTasks(data) {
  const box = document.getElementById("task-list");
  box.innerHTML = "";

  if (!data.tasks || !data.tasks.length) {
    box.innerHTML = '<div class="empty">暂无任务</div>';
    return;
  }

  for (const task of data.tasks) {
    const state = (data.taskStates && data.taskStates[task.id]) || {
      status: "pending",
      attemptedDate: "",
      updatedAt: "",
      detail: ""
    };

    const item = document.createElement("div");
    item.className = "task-item";

    const top = document.createElement("div");
    top.className = "task-top";

    const name = document.createElement("p");
    name.className = "task-name";
    name.textContent = task.title;

    const badge = document.createElement("span");
    badge.className = `status ${statusClass(state.status)}`;
    badge.textContent = statusText(state.status);

    top.appendChild(name);
    top.appendChild(badge);

    const desc = document.createElement("p");
    desc.className = "task-desc";
    desc.textContent = task.description;

    const meta = document.createElement("div");
    meta.className = "task-meta";
    meta.textContent = `最近更新: ${fmtDateTime(state.updatedAt)} | 详情: ${state.detail || "-"}`;

    const btn = document.createElement("button");
    btn.className = "mini-btn";
    btn.textContent = "手动执行";
    btn.disabled = state.status === "running";
    btn.addEventListener("click", () => runTask(task.id));

    item.appendChild(top);
    item.appendChild(desc);
    item.appendChild(meta);
    item.appendChild(btn);
    box.appendChild(item);
  }
}

function renderLogs(data) {
  const list = document.getElementById("log-list");
  list.innerHTML = "";

  const logs = Array.isArray(data.logs) ? data.logs.slice().reverse().slice(0, 30) : [];
  if (!logs.length) {
    list.innerHTML = '<li class="empty">暂无日志</li>';
    return;
  }

  for (const log of logs) {
    const li = document.createElement("li");
    li.className = `log-item ${log.level || "info"}`;
    li.textContent = `[${fmtDateTime(log.time)}] ${log.message || "(no message)"}`;
    list.appendChild(li);
  }
}

async function loadDashboard() {
  const data = await send("get-dashboard");
  const dayInfo = document.getElementById("day-info");
  dayInfo.textContent = `当前任务日: ${data.dayKey}（0 点自动刷新状态） · 刷新于 ${fmtDateTime(new Date().toISOString())}`;

  renderTasks(data);
  renderLogs(data);
}

document.getElementById("refresh").addEventListener("click", async () => {
  setBusy("refresh", true);
  try {
    await loadDashboard();
  } finally {
    setBusy("refresh", false);
  }
});

document.getElementById("run-all").addEventListener("click", async () => {
  setBusy("run-all", true);
  setBusy("refresh", true);
  try {
    await send("run-all");
    await loadDashboard();
  } finally {
    setBusy("run-all", false);
    setBusy("refresh", false);
  }
});

document.getElementById("clear-logs").addEventListener("click", async () => {
  await send("clear-logs");
  await loadDashboard();
});

loadDashboard();
