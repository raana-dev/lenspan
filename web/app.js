let currentView = "short";
let tasks = [];
let isInputMode = false;
let highlightedTaskIndex = 0;

const shortTermContainer = document.getElementById("short-term-container");
const longTermContainer = document.getElementById("long-term-container");
const shortTermList = document.getElementById("short-term-list");
const longTermList = document.getElementById("long-term-list");
const inputOverlay = document.getElementById("input-overlay");
const taskInput = document.getElementById("task-input");

function currentLevelTasks() {
  return tasks.filter(
    (task) => task.level === currentView && task.completed === 0,
  );
}

function setFocusLayers() {
  if (currentView === "short") {
    shortTermContainer.classList.add("focused-layer");
    shortTermContainer.classList.remove("blurred-layer");
    longTermContainer.classList.add("blurred-layer");
    longTermContainer.classList.remove("focused-layer");
    return;
  }

  longTermContainer.classList.add("focused-layer");
  longTermContainer.classList.remove("blurred-layer");
  shortTermContainer.classList.add("blurred-layer");
  shortTermContainer.classList.remove("focused-layer");
}

function renderLevel(listElement, level) {
  const levelTasks = tasks.filter(
    (task) => task.level === level && task.completed === 0,
  );
  listElement.innerHTML = "";

  if (levelTasks.length === 0) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "task-item empty";
    emptyItem.textContent = "No tasks in focus";
    listElement.appendChild(emptyItem);
    return;
  }

  levelTasks.forEach((task, index) => {
    const item = document.createElement("li");
    item.className = "task-item";
    if (level === currentView && index === highlightedTaskIndex) {
      item.classList.add("is-selected");
    }
    item.textContent = task.content;
    item.dataset.taskId = String(task.id);
    listElement.appendChild(item);
  });
}

function renderTasks() {
  setFocusLayers();
  renderLevel(shortTermList, "short");
  renderLevel(longTermList, "long");
}

async function refreshTasks() {
  tasks = await window.pywebview.api.get_tasks();

  if (!Array.isArray(tasks)) {
    tasks = [];
  }

  const currentTasks = currentLevelTasks();
  if (highlightedTaskIndex >= currentTasks.length) {
    highlightedTaskIndex = 0;
  }

  renderTasks();
}

function setInputMode(enabled) {
  isInputMode = enabled;
  inputOverlay.classList.toggle("hidden", !enabled);
  inputOverlay.setAttribute("aria-hidden", String(!enabled));

  if (enabled) {
    taskInput.value = "";
    taskInput.focus();
    return;
  }

  taskInput.blur();
}

async function addTaskFromInput() {
  const content = taskInput.value.trim();

  if (!content) {
    setInputMode(false);
    return;
  }

  await window.pywebview.api.add_task(content, currentView);
  setInputMode(false);
  await refreshTasks();
}

async function completeHighlightedTask() {
  const inView = currentLevelTasks();
  const highlightedTask = inView[highlightedTaskIndex] || inView[0];

  if (!highlightedTask) {
    return;
  }

  await window.pywebview.api.complete_task(highlightedTask.id);
  await refreshTasks();
}

function moveHighlight(direction) {
  const inView = currentLevelTasks();
  if (inView.length === 0) {
    highlightedTaskIndex = 0;
    renderTasks();
    return;
  }

  highlightedTaskIndex =
    (highlightedTaskIndex + direction + inView.length) % inView.length;
  renderTasks();
}

function swapCurrentView() {
  currentView = currentView === "short" ? "long" : "short";
  highlightedTaskIndex = 0;
  setFocusLayers();
  renderTasks();
}

function registerKeyboardListeners() {
  document.addEventListener("keydown", async (event) => {
    if (event.key === "Tab") {
      event.preventDefault();
      setInputMode(!isInputMode);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (isInputMode) {
        await addTaskFromInput();
        return;
      }
      await completeHighlightedTask();
      return;
    }

    if (!isInputMode && event.code === "Space") {
      event.preventDefault();
      swapCurrentView();
      return;
    }

    if (isInputMode && event.key === "Escape") {
      event.preventDefault();
      setInputMode(false);
      return;
    }

    if (
      !isInputMode &&
      (event.key === "ArrowDown" || event.key.toLowerCase() === "j")
    ) {
      event.preventDefault();
      moveHighlight(1);
      return;
    }

    if (
      !isInputMode &&
      (event.key === "ArrowUp" || event.key.toLowerCase() === "k")
    ) {
      event.preventDefault();
      moveHighlight(-1);
    }
  });
}

async function waitForBridge() {
  if (window.pywebview && window.pywebview.ready) {
    await window.pywebview.ready;
    return;
  }

  await new Promise((resolve) => {
    window.addEventListener("pywebviewready", resolve, { once: true });
  });
}

async function init() {
  await waitForBridge();
  registerKeyboardListeners();
  renderTasks();
  await refreshTasks();
}

init();
