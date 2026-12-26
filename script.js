"use strict";

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const STORAGE_KEY = "warboard-v1";

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// ---------- State ----------
function newProject(name) {
  return { id: uid(), name, objective: "", deadline: "", tasks: [], notes: [], noteSeen: true };
}

function freshState() {
  const project = newProject("My project");
  return { projects: [project], currentId: project.id, theme: "light" };
}

function isValidState(data) {
  return Boolean(data) && Array.isArray(data.projects) && data.projects.length > 0 &&
    data.projects.every((p) => p && typeof p.id === "string" &&
      Array.isArray(p.notes) && Array.isArray(p.tasks) &&
      p.tasks.every((t) => t && typeof t.id === "string" && Array.isArray(t.depends)));
}

let canSave = true;

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshState();
    const data = JSON.parse(raw);
    if (isValidState(data)) return data;
  } catch (error) {
    console.error(error);
  }
  canSave = false; // don't overwrite data we could not read
  return freshState();
}

let state = load();
let editingId = null;
const justSaved = new Set(); // projects whose note was written during this visit

const project = () => state.projects.find((p) => p.id === state.currentId) || state.projects[0];
const findTask = (id) => project().tasks.find((t) => t.id === id);

function save() {
  let message = "Not saved. Export your work to keep it.";
  if (canSave) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      message = "Saved in this browser";
    } catch (error) {
      console.error(error);
    }
  }
  $("save-status").textContent = message;
}

function commit() {
  slipping = new Set();
  slipEnds = null;
  $("slip-report").textContent = "";
  save();
  render();
}

// ---------- Task logic ----------
function statusOf(task) {
  if (task.status === "done" || task.status === "active") return task.status;
  const waiting = task.depends.some((id) => {
    const other = findTask(id);
    return other && other.status !== "done";
  });
  return waiting ? "blocked" : "ready";
}

// True if `fromId` waits for `targetId`, directly or through other tasks
function dependsOn(fromId, targetId, seen = new Set()) {
  if (seen.has(fromId)) return false;
  seen.add(fromId);
  const task = findTask(fromId);
  return Boolean(task) && task.depends.some((id) => id === targetId || dependsOn(id, targetId, seen));
}

const unlockCount = (task) =>
  project().tasks.filter((t) => t.status !== "done" && dependsOn(t.id, task.id)).length;

function bestTask() {
  return project().tasks
    .filter((t) => statusOf(t) === "ready")
    .sort((a, b) => unlockCount(b) - unlockCount(a) || a.effort - b.effort)[0];
}

// ---------- Rendering ----------
function fillOptions(select, tasks, selected = []) {
  select.replaceChildren(...tasks.map((t) => {
    const option = new Option(t.title, t.id);
    option.selected = selected.includes(t.id);
    return option;
  }));
  select.sync?.();
}

function renderList() {
  const query = $("search-input").value.trim().toLowerCase();
  const filter = $("filter-select").value;
  const shown = project().tasks.filter((t) =>
    t.title.toLowerCase().includes(query) && (filter === "all" || statusOf(t) === filter));

  const sorters = {
    due: (a, b) => (a.due || "9999").localeCompare(b.due || "9999"),
    effort: (a, b) => a.effort - b.effort,
    unlocks: (a, b) => unlockCount(b) - unlockCount(a)
  };
  if (sorters[sortSelect.value]) shown.sort(sorters[sortSelect.value]);

  $("task-list").replaceChildren(...shown.map((t) => {
    const status = statusOf(t);
    const item = el("li", undefined, `task-item ${status}`);
    const label = status === "active" ? "In progress" : status[0].toUpperCase() + status.slice(1);
    const edit = el("button", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => openTask(t.id));
    const badge = el("span", `${label}, ${t.effort} d`, "badge");
    if (t.due) {
      const today = dateAfter(0);
      const open = t.status !== "done";
      const late = open && t.due < today;
      const when = late ? "overdue since" : open && t.due === today ? "due today," : "due";
      badge.textContent += `, ${when} ${t.due}`;
      if (late) {
        badge.style.color = "var(--danger)";
        item.style.borderLeftColor = "var(--danger)";
      }
    }
    const info = el("div");
    info.style.marginRight = "auto";
    info.append(el("div", t.title));
    const waiting = t.depends.map(findTask)
      .filter((other) => other && other.status !== "done")
      .map((other) => other.title);
    for (const line of [
      t.details,
      t.status !== "done" && waiting.length ? `Waiting for: ${waiting.join(", ")}` : ""
    ]) {
      if (!line) continue;
      const extra = el("div", line, "badge");
      extra.style.whiteSpace = "pre-wrap";
      info.append(extra);
    }
    item.append(info, badge);
    const step = { ready: ["Start", "active"], active: ["Done", "done"], done: ["Reopen", "todo"] }[status];
    if (step) {
      const move = el("button", step[0]);
      move.type = "button";
      move.addEventListener("click", () => {
        t.status = step[1];
        commit();
      });
      item.append(move);
    }
    item.append(edit);
    return item;
  }));

  $("list-empty").hidden = shown.length > 0;
  $("list-empty").textContent = project().tasks.length
    ? "No tasks match."
    : "No tasks yet. Add one from the panel.";
}

function render() {
  const p = project();
  const root = document.documentElement;
  root.dataset.theme = state.theme;
  $("theme-btn").setAttribute("aria-pressed", String(state.theme === "dark"));
  weekendBox.checked = Boolean(p.skipWeekends);

  $("project-select").replaceChildren(
    ...state.projects.map((x) => new Option(x.name, x.id, false, x.id === p.id)));
  $("objective-heading").textContent = p.objective || "Name your objective";
  $("objective-deadline").textContent = p.deadline ? `Deadline: ${p.deadline}` : "No deadline set";

  const total = p.tasks.reduce((sum, t) => sum + t.effort, 0);
  const done = p.tasks.filter((t) => t.status === "done").reduce((sum, t) => sum + t.effort, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;
  $("progress-bar").value = percent;
  $("progress-text").textContent = `${percent}%`;
  renderBreakdown();

  for (const name of ["ready", "blocked", "active", "done"]) {
    $(`stat-${name}`).textContent = p.tasks.filter((t) => statusOf(t) === name).length;
  }

  const best = bestTask();
  $("best-title").textContent = best ? best.title : "No task is ready.";
  $("best-reason").textContent = best ? `Finishing it helps unlock ${unlockCount(best)} other task(s).` : "";
  $("start-best-btn").disabled = !best;

  fillOptions($("quick-depends"), p.tasks, [...$("quick-depends").selectedOptions].map((o) => o.value));

  const note = p.notes[0];
  $("return-note").hidden = !note || p.noteSeen || justSaved.has(p.id);
  if (note) {
    $("return-doing").textContent = note.doing;
    $("return-broken").textContent = note.broken || "Nothing noted";
    $("return-next").textContent = note.next;
  }

  $("note-history").replaceChildren(...p.notes.map((n) =>
    el("li", `${n.date}\nDoing: ${n.doing}\nBroken: ${n.broken || "Nothing noted"}\nNext: ${n.next}`)));

  renderList();
  renderMap();
  renderTimeline();
}

// ---------- Dialogs ----------
function openDialog(id) {
  const dialog = $(id);
  dialog.returnValue = "";
  dialog.showModal();
}

function openTask(id) {
  const task = findTask(id);
  editingId = id;
  $("task-title").value = task.title;
  $("task-details").value = task.details || "";
  $("task-status").value = task.status;
  $("task-effort").value = task.effort;
  $("task-due").value = task.due || "";
  // Leave out choices that would create a loop
  const choices = project().tasks.filter((t) => t.id !== id && !dependsOn(t.id, id));
  fillOptions($("task-depends"), choices, task.depends);
  openDialog("task-dialog");
}

function onSave(dialogId, handler) {
  const dialog = $(dialogId);
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "save") handler();
  });
  // Without this, pressing Enter would trigger Cancel
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName === "INPUT") {
      event.preventDefault();
      dialog.querySelector("form").requestSubmit(dialog.querySelector('button[value="save"]'));
    }
  });
}

onSave("task-dialog", () => {
  const task = findTask(editingId);
  task.title = $("task-title").value.trim() || task.title;
  task.details = $("task-details").value;
  task.status = $("task-status").value;
  task.effort = Number($("task-effort").value) || 1;
  task.due = $("task-due").value;
  task.depends = [...$("task-depends").selectedOptions].map((o) => o.value);
  commit();
});

onSave("objective-dialog", () => {
  project().objective = $("objective-input").value.trim();
  project().deadline = $("deadline-input").value;
  commit();
});

onSave("stop-dialog", () => {
  project().notes.unshift({
    date: new Date().toLocaleString(),
    doing: $("note-doing").value.trim(),
    broken: $("note-broken").value.trim(),
    next: $("note-next").value.trim()
  });
  project().noteSeen = false;
  $("stop-form").reset();
  justSaved.add(project().id); // the note appears on your next visit
  commit();
  $("save-status").textContent = canSave ? "Note saved. See you next time." : $("save-status").textContent;
});

// ---------- Events ----------
$("quick-add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const title = $("quick-title").value.trim();
  if (!title) return;
  project().tasks.push({
    id: uid(),
    title,
    effort: Number($("quick-effort").value) || 1,
    status: "todo",
    depends: [...$("quick-depends").selectedOptions].map((o) => o.value)
  });
  event.target.reset();
  $("quick-depends").selectedIndex = -1;
  commit();
});

$("delete-task-btn").addEventListener("click", () => {
  const p = project();
  const index = p.tasks.findIndex((t) => t.id === editingId);
  deleted = {
    projectId: p.id,
    index,
    task: p.tasks[index],
    followers: p.tasks.filter((t) => t.depends.includes(editingId)).map((t) => t.id)
  };
  undoButton.hidden = false;
  p.tasks = p.tasks.filter((t) => t.id !== editingId);
  p.tasks.forEach((t) => (t.depends = t.depends.filter((id) => id !== editingId)));
  $("task-dialog").close();
  commit();
});

$("start-best-btn").addEventListener("click", () => {
  const task = bestTask();
  if (!task) return;
  task.status = "active";
  commit();
});

$("new-project-btn").addEventListener("click", () => {
  const added = newProject(`Project ${state.projects.length + 1}`);
  state.projects.push(added);
  state.currentId = added.id;
  commit();
});

// Rename and delete buttons, placed beside "New project"
function projectButton(label, action) {
  const button = el("button", label);
  button.type = "button";
  button.addEventListener("click", action);
  document.querySelector(".project-switcher").append(button);
}

projectButton("Rename", () => {
  const name = prompt("New project name", project().name);
  if (!name || !name.trim()) return;
  project().name = name.trim();
  commit();
});

projectButton("Delete", () => {
  if (!confirm(`Delete "${project().name}" and all its tasks and notes? This can't be undone.`)) return;
  state.projects = state.projects.filter((p) => p.id !== state.currentId);
  if (!state.projects.length) state.projects.push(newProject("My project"));
  state.currentId = state.projects[0].id;
  selectedId = null;
  commit();
});

$("project-select").addEventListener("change", (event) => {
  state.currentId = event.target.value;
  commit();
});

$("edit-objective-btn").addEventListener("click", () => {
  $("objective-input").value = project().objective;
  $("deadline-input").value = project().deadline;
  openDialog("objective-dialog");
});

$("stop-work-btn").addEventListener("click", () => openDialog("stop-dialog"));

$("dismiss-note-btn").addEventListener("click", () => {
  project().noteSeen = true;
  commit();
});

$("theme-btn").addEventListener("click", () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  commit();
});

$("search-input").addEventListener("input", renderList);
$("filter-select").addEventListener("change", renderList);

const tabs = [...document.querySelectorAll('[role="tab"]')];
tabs.forEach((tab) => tab.addEventListener("click", () => {
  tabs.forEach((other) => {
    other.setAttribute("aria-selected", String(other === tab));
    $(other.getAttribute("aria-controls")).hidden = other !== tab;
  });
}));

$("export-btn").addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
  link.download = "warboard-backup.json";
  link.click();
  URL.revokeObjectURL(link.href);
});

$("import-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!isValidState(data)) throw new Error("Not a Warboard backup");
    state = data;
    canSave = true;
    commit();
  } catch (error) {
    $("save-status").textContent = "That file is not a Warboard backup.";
  }
  event.target.value = "";
});

// ---------- Map ----------
const NODE_W = 180;
const NODE_H = 52;
let view = { x: 20, y: 20, scale: 1 };

function svg(tag, attrs = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

// Column = length of the longest chain of tasks that must finish first
function positions() {
  const depth = new Map();
  const depthOf = (task, seen = new Set()) => {
    if (depth.has(task.id)) return depth.get(task.id);
    if (seen.has(task.id)) return 0; // guards against loops in imported files
    seen.add(task.id);
    const before = task.depends.map(findTask).filter(Boolean);
    const value = before.length ? 1 + Math.max(...before.map((t) => depthOf(t, seen))) : 0;
    depth.set(task.id, value);
    return value;
  };

  const rows = {};
  const result = new Map();
  for (const task of project().tasks) {
    const column = depthOf(task);
    const row = rows[column] || 0;
    rows[column] = row + 1;
    result.set(task.id, { x: column * (NODE_W + 70), y: row * (NODE_H + 28) });
  }
  return result;
}

function applyView() {
  $("map-content").setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.scale})`);
}

let selectedId = null;
let slipping = new Set();
let slipEnds = null; // schedule from the latest slip simulation

// First click selects a task, a second click opens it
function pick(id) {
  if (selectedId === id) return openTask(id);
  selectedId = id;
  slipping = new Set();
  slipEnds = null;
  renderTimeline();
  $("slip-report").textContent = "";
  renderMap();
  $("map-content").querySelector(`[data-id="${CSS.escape(id)}"]`).focus();
}

// Finish day of every task, counted in days from today
function schedule(lateId, lateDays = 0) {
  const ends = new Map();
  const endOf = (task, seen = new Set()) => {
    if (ends.has(task.id)) return ends.get(task.id);
    if (seen.has(task.id)) return 0;
    seen.add(task.id);
    const start = Math.max(0, ...task.depends.map(findTask).filter(Boolean).map((t) => endOf(t, seen)));
    const own = task.status === "done" ? 0 : task.effort + (task.id === lateId ? lateDays : 0);
    ends.set(task.id, start + own);
    return start + own;
  };
  project().tasks.forEach((t) => endOf(t));
  return ends;
}

function dateAfter(days) {
  const date = new Date();
  let left = Math.ceil(days);
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    if (!(project().skipWeekends && weekend)) left -= 1;
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function renderTimeline() {
  const ends = slipEnds || schedule();
  const total = Math.max(1, ...ends.values());
  const open = project().tasks
    .filter((t) => t.status !== "done")
    .map((t) => {
      const late = slipEnds && t.id === selectedId ? Number($("slip-days").value) : 0;
      return { task: t, end: ends.get(t.id), length: t.effort + late };
    })
    .sort((a, b) => (a.end - a.length) - (b.end - b.length));

  const rows = open.map(({ task, end, length }) => {
    const row = el("div", undefined, "timeline-row");
    const track = el("div", undefined, "timeline-track");
    const bar = el("div", undefined, `timeline-bar${slipping.has(task.id) ? " slipping" : ""}`);
    bar.style.left = `${((end - length) / total) * 100}%`;
    bar.style.width = `${(length / total) * 100}%`;
    const span = `${task.title}: ${dateAfter(end - length)} to ${dateAfter(end)}`;
    bar.title = span;
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", span);
    track.append(bar);
    row.append(el("span", task.title), track);
    return row;
  });

  if (rows.length) {
    rows.unshift(el("p", `Today to ${dateAfter(total)}. Point at a bar to see its dates.`));
  } else {
    rows.push(el("p", "No unfinished tasks to show."));
  }
  $("timeline").replaceChildren(...rows);
}

function simulateSlip() {
  const task = findTask(selectedId);
  const days = Number($("slip-days").value);
  if (!task || !(days > 0)) {
    $("slip-report").textContent = "Select a task and enter the number of days late.";
    return;
  }
  const before = schedule();
  const after = schedule(task.id, days);
  const delayed = project().tasks.filter((t) => t.status !== "done" && after.get(t.id) > before.get(t.id));
  slipping = new Set(delayed.map((t) => t.id));

  const oldEnd = Math.max(0, ...before.values());
  const newEnd = Math.max(0, ...after.values());
  const others = delayed.filter((t) => t.id !== task.id).map((t) => t.title);
  let report = others.length ? `Also delayed: ${others.join(", ")}. ` : "No other task is delayed. ";
  report += newEnd > oldEnd
    ? `The project finishes ${newEnd - oldEnd} day(s) later, on ${dateAfter(newEnd)}.`
    : "The finish date stays the same.";
  const { deadline } = project();
  if (deadline && dateAfter(newEnd) > deadline) report += " That is after your deadline.";
  slipEnds = after;
  renderMap();
  renderTimeline();
  $("slip-report").textContent = report;
}

$("slip-btn").addEventListener("click", simulateSlip);

function renderMap() {
  const pos = positions();
  const best = bestTask();
  const edges = [];
  const nodes = [];

  for (const task of project().tasks) {
    const to = pos.get(task.id);
    for (const id of task.depends) {
      const from = pos.get(id);
      if (!from) continue;
      const x1 = from.x + NODE_W;
      const y1 = from.y + NODE_H / 2;
      const y2 = to.y + NODE_H / 2;
      edges.push(svg("path", {
        class: "edge",
        "marker-end": "url(#arrow)",
        "data-from": id,
        "data-to": task.id,
        d: `M${x1} ${y1} C${x1 + 35} ${y1} ${to.x - 35} ${y2} ${to.x} ${y2}`
      }));
    }

    const status = statusOf(task);
    const group = svg("g", {
      class: `node ${status}${best && best.id === task.id ? " best" : ""}${slipping.has(task.id) ? " slipping" : ""}`,
      "data-id": task.id,
      "aria-pressed": task.id === selectedId,
      transform: `translate(${to.x} ${to.y})`,
      tabindex: 0,
      role: "button",
      "aria-label": `${task.title}, ${status}`
    });
    const short = task.title.length > 22 ? `${task.title.slice(0, 21)}…` : task.title;
    group.append(
      svg("title", {}, task.title),
      svg("rect", { width: NODE_W, height: NODE_H, rx: 6 }),
      svg("text", { x: 12, y: 31 }, short)
    );
    if (task.id === selectedId) group.querySelector("rect").style.fill = "var(--line)";
    group.addEventListener("click", () => pick(task.id));
    group.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      pick(task.id);
    });
    nodes.push(group);
  }

  $("map-content").replaceChildren(...edges, ...nodes);
  highlightPath();
  applyView();
  const chosen = findTask(selectedId);
  $("slip-btn").disabled = !chosen || chosen.status === "done";
}

function zoom(factor) {
  view.scale = Math.min(2.5, Math.max(0.1, view.scale * factor));
  applyView();
}

$("zoom-in-btn").addEventListener("click", () => zoom(1.2));
$("zoom-out-btn").addEventListener("click", () => zoom(1 / 1.2));
$("zoom-reset-btn").addEventListener("click", () => {
  view = { x: 20, y: 20, scale: 1 };
  applyView();
});

// Drag with one finger or the mouse, pinch with two fingers
const pointers = new Map();
let panning = false;

function pointOnMap(event) {
  const box = $("map").getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}

$("map").addEventListener("pointerdown", (event) => {
  if (event.isPrimary) pointers.clear(); // forget any touch whose release was missed
  pointers.set(event.pointerId, pointOnMap(event));
  if (event.isPrimary) panning = !event.target.closest(".node");
  if (!event.target.closest(".node")) $("map").setPointerCapture(event.pointerId);
});

$("map").addEventListener("pointermove", (event) => {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  const now = pointOnMap(event);

  if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
    const oldGap = Math.hypot(last.x - other.x, last.y - other.y);
    const newGap = Math.hypot(now.x - other.x, now.y - other.y);
    const scale = Math.min(2.5, Math.max(0.1, view.scale * (oldGap ? newGap / oldGap : 1)));
    const factor = scale / view.scale;
    // Keep the point between the fingers under the fingers
    view.x = (now.x + other.x) / 2 - ((last.x + other.x) / 2 - view.x) * factor;
    view.y = (now.y + other.y) / 2 - ((last.y + other.y) / 2 - view.y) * factor;
    view.scale = scale;
    applyView();
  } else if (pointers.size === 1 && panning) {
    view.x += now.x - last.x;
    view.y += now.y - last.y;
    applyView();
  }

  pointers.set(event.pointerId, now);
});

for (const type of ["pointerup", "pointercancel"]) {
  $("map").addEventListener(type, (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size === 1) panning = true;
  });
}

function fitMap() {
  const all = [...positions().values()];
  const { clientWidth, clientHeight } = $("map");
  if (!all.length || !clientWidth) return;
  const width = Math.max(...all.map((p) => p.x)) + NODE_W;
  const height = Math.max(...all.map((p) => p.y)) + NODE_H;
  const scale = Math.max(0.1, Math.min(1, (clientWidth - 40) / width, (clientHeight - 40) / height));
  view = { x: (clientWidth - width * scale) / 2, y: (clientHeight - height * scale) / 2, scale };
  applyView();
}

const fitButton = el("button", "Fit to screen");
fitButton.type = "button";
fitButton.addEventListener("click", fitMap);
$("zoom-reset-btn").after(fitButton);

// ---------- Undo delete ----------
let deleted = null;
const undoButton = el("button", "Undo delete");
undoButton.type = "button";
undoButton.hidden = true;
$("stop-work-btn").before(undoButton);

undoButton.addEventListener("click", () => {
  const owner = deleted && state.projects.find((p) => p.id === deleted.projectId);
  if (owner) {
    owner.tasks.splice(deleted.index, 0, deleted.task);
    owner.tasks
      .filter((t) => deleted.followers.includes(t.id))
      .forEach((t) => t.depends.push(deleted.task.id));
    state.currentId = owner.id;
  }
  deleted = null;
  undoButton.hidden = true;
  commit();
});

// ---------- Sort the task list ----------
const sortSelect = el("select");
sortSelect.setAttribute("aria-label", "Sort tasks");
sortSelect.append(
  new Option("Order added", "added"),
  new Option("Due date", "due"),
  new Option("Shortest first", "effort"),
  new Option("Unlocks the most", "unlocks")
);
sortSelect.addEventListener("change", renderList);
$("filter-select").after(sortSelect);

// ---------- Duplicate project ----------
projectButton("Duplicate", () => {
  const source = project();
  const ids = new Map(source.tasks.map((t) => [t.id, uid()]));
  const copy = {
    ...newProject(`${source.name} (copy)`),
    objective: source.objective,
    deadline: source.deadline,
    skipWeekends: source.skipWeekends,
    tasks: source.tasks.map((t) => ({
      ...t,
      id: ids.get(t.id),
      status: "todo",
      due: "",
      depends: t.depends.map((id) => ids.get(id)).filter(Boolean)
    }))
  };
  state.projects.push(copy);
  state.currentId = copy.id;
  commit();
});

// ---------- Spreadsheet export ----------
function toCsv() {
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`; // stop spreadsheets running it as a formula
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = project().tasks.map((t) => [
    t.title, statusOf(t), t.effort, t.due,
    t.depends.map(findTask).filter(Boolean).map((other) => other.title).join("; "),
    t.details
  ]);
  return [["Task", "Status", "Days", "Due", "Waits for", "Details"], ...rows]
    .map((row) => row.map(cell).join(",")).join("\r\n");
}

const csvButton = el("button", "Export CSV");
csvButton.type = "button";
csvButton.addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff" + toCsv()], { type: "text/csv" }));
  link.download = "warboard-tasks.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});
$("export-btn").after(csvButton);

// ---------- Keyboard shortcuts ----------
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector("dialog[open]")) return;
  if (event.target.closest("input, textarea, select")) return;
  const key = event.key.toLowerCase();
  if (key === "n") $("quick-title").focus();
  else if (key === "/") { $("tab-list").click(); $("search-input").focus(); }
  else if (key === "f") { $("tab-map").click(); fitMap(); }
  else return;
  event.preventDefault();
});

// ---------- Skip weekends ----------
const weekendBox = el("input");
weekendBox.type = "checkbox";
weekendBox.style.width = "auto";
const weekendLabel = el("label");
weekendLabel.append(weekendBox, " Skip weekends");
$("edit-objective-btn").after(weekendLabel);
weekendLabel.style.gridColumn = "1 / -1";

weekendBox.addEventListener("change", () => {
  project().skipWeekends = weekendBox.checked;
  commit();
});

// ---------- Progress breakdown ----------
const breakdown = el("div");
breakdown.style.cssText = "display:flex;height:0.8rem;margin-top:0.4rem;background:var(--line)";
const tally = el("div", "", "badge");
document.querySelector(".progress").append(breakdown, tally);

function renderBreakdown() {
  const colors = { done: "var(--ok)", active: "var(--active)", ready: "var(--accent)", blocked: "var(--muted)" };
  const tasks = project().tasks;
  breakdown.replaceChildren(...Object.entries(colors).map(([status, color]) => {
    const count = tasks.filter((t) => statusOf(t) === status).length;
    const part = el("div");
    part.title = `${status}: ${count}`;
    part.style.cssText = `flex:${count};background:${color}`;
    return part;
  }));
  const done = tasks.filter((t) => t.status === "done").length;
  tally.textContent = tasks.length && done === tasks.length
    ? "All tasks done. Objective complete!"
    : `${done} of ${tasks.length} tasks done`;
}

// ---------- Demo project ----------
projectButton("Demo", () => {
  const demo = newProject("Demo: launch a website");
  demo.objective = "Launch my website";
  const add = (title, effort, status, after = []) => {
    const task = { id: uid(), title, effort, status, depends: after.map((t) => t.id) };
    demo.tasks.push(task);
    return task;
  };
  const plan = add("Plan pages", 1, "done");
  const design = add("Design layout", 2, "active", [plan]);
  const text = add("Write text", 2, "todo", [plan]);
  const build = add("Build pages", 3, "todo", [design]);
  const testing = add("Test on phones", 1, "todo", [build, text]);
  add("Publish", 0.5, "todo", [testing]);
  state.projects.push(demo);
  state.currentId = demo.id;
  commit();
  fitMap();
});

// ---------- Critical path ----------
let showCritical = false;

const criticalButton = el("button", "Show critical path");
criticalButton.type = "button";
$("slip-btn").before(criticalButton);

const pathReport = el("p");
pathReport.setAttribute("role", "status");
pathReport.style.fontWeight = "600";
$("slip-report").before(pathReport);

// The longest chain of unfinished work, which sets the finish date
function criticalPath(ends) {
  const latest = (tasks) => tasks.filter(Boolean).sort((a, b) => ends.get(b.id) - ends.get(a.id))[0];
  const seen = new Set();
  const path = [];
  let task = latest(project().tasks);
  while (task && !seen.has(task.id)) {
    seen.add(task.id);
    if (task.status !== "done") path.unshift(task);
    task = latest(task.depends.map(findTask));
  }
  return path;
}

function highlightPath() {
  pathReport.textContent = "";
  if (!showCritical) return;
  const ends = schedule();
  const path = criticalPath(ends);
  if (!path.length) {
    pathReport.textContent = "No unfinished tasks.";
    return;
  }
  const ids = path.map((t) => t.id);
  for (const item of $("map-content").children) {
    const { id, from, to } = item.dataset;
    const onPath = id
      ? ids.includes(id)
      : ids.includes(from) && ids.indexOf(to) === ids.indexOf(from) + 1;
    item.style.opacity = onPath ? "1" : "0.25";
  }
  const names = path.map((t) => t.title).join(" → ");
  const days = Math.max(...ends.values());
  pathReport.textContent = `Longest chain: ${names} (${days} days). To finish sooner, this chain has to get shorter.`;
}

criticalButton.addEventListener("click", () => {
  showCritical = !showCritical;
  criticalButton.textContent = showCritical ? "Hide critical path" : "Show critical path";
  renderMap();
});

// ---------- "Waits for" as checkboxes ----------
// The hidden select still holds the choice, so saving works as before
function useCheckboxes(id) {
  const select = $(id);
  const list = el("div");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", "Waits for");
  list.style.cssText = "display:flex;flex-direction:column;max-height:9rem;overflow:auto;" +
    "border:1px solid var(--line);border-radius:4px;padding:0.4rem 0.6rem;background:var(--surface)";
  select.after(list);
  select.hidden = true;

  select.sync = () => {
    const rows = [...select.options].map((option) => {
      const check = el("input");
      check.type = "checkbox";
      check.checked = option.selected;
      check.style.width = "auto";
      check.addEventListener("change", () => (option.selected = check.checked));
      const row = el("label");
      row.append(check, ` ${option.text}`);
      return row;
    });
    list.replaceChildren(...(rows.length ? rows : [el("span", "No other tasks yet.", "badge")]));
  };
}

useCheckboxes("quick-depends");
useCheckboxes("task-depends");

render();
