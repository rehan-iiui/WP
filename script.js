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
}

function renderList() {
  const query = $("search-input").value.trim().toLowerCase();
  const filter = $("filter-select").value;
  const shown = project().tasks.filter((t) =>
    t.title.toLowerCase().includes(query) && (filter === "all" || statusOf(t) === filter));

  $("task-list").replaceChildren(...shown.map((t) => {
    const status = statusOf(t);
    const item = el("li", undefined, `task-item ${status}`);
    const label = status === "active" ? "In progress" : status[0].toUpperCase() + status.slice(1);
    const edit = el("button", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => openTask(t.id));
    item.append(el("span", t.title), el("span", `${label}, ${t.effort} d`, "badge"), edit);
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

  $("project-select").replaceChildren(
    ...state.projects.map((x) => new Option(x.name, x.id, false, x.id === p.id)));
  $("objective-heading").textContent = p.objective || "Name your objective";
  $("objective-deadline").textContent = p.deadline ? `Deadline: ${p.deadline}` : "No deadline set";

  const total = p.tasks.reduce((sum, t) => sum + t.effort, 0);
  const done = p.tasks.filter((t) => t.status === "done").reduce((sum, t) => sum + t.effort, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;
  $("progress-bar").value = percent;
  $("progress-text").textContent = `${percent}%`;

  for (const name of ["ready", "blocked", "active", "done"]) {
    $(`stat-${name}`).textContent = p.tasks.filter((t) => statusOf(t) === name).length;
  }

  const best = bestTask();
  $("best-title").textContent = best ? best.title : "No task is ready.";
  $("best-reason").textContent = best ? `Finishing it helps unlock ${unlockCount(best)} other task(s).` : "";
  $("start-best-btn").disabled = !best;

  fillOptions($("quick-depends"), p.tasks, [...$("quick-depends").selectedOptions].map((o) => o.value));

  const note = p.notes[0];
  $("return-note").hidden = !note || p.noteSeen;
  if (note) {
    $("return-doing").textContent = note.doing;
    $("return-broken").textContent = note.broken || "Nothing noted";
    $("return-next").textContent = note.next;
  }

  $("note-history").replaceChildren(...p.notes.map((n) =>
    el("li", `${n.date}\nDoing: ${n.doing}\nBroken: ${n.broken || "Nothing noted"}\nNext: ${n.next}`)));

  renderList();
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
  save(); // the note appears on your next visit
  $("note-history").prepend(el("li", "Note saved."));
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

render();
