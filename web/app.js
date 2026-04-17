// ==========================================
// MockAPI for testing constraints
// ==========================================
const MockAPI = {
  tasks: [],
  generateTests: function () {
    const now = Date.now();
    this.tasks.push({
      id: 1,
      text: "Expiring soon",
      deadline: now + 5000,
      target_time: now + 5000,
      completed: false,
      hue: 0,
    });
    this.tasks.push({
      id: 2,
      text: "End of day",
      deadline: now + 23 * 3600000 + 59 * 60000,
      target_time: now + 23 * 3600000 + 59 * 60000,
      completed: false,
      hue: 137.5,
    });
    this.tasks.push({
      id: 3,
      text: "Long term task",
      deadline: now + 48 * 3600000,
      target_time: now + 48 * 3600000,
      completed: false,
      hue: 275,
    });
  },
};
MockAPI.generateTests();

// ==========================================
// Chrono-Ripple Engine State & Constants
// ==========================================
function normalizeTask(task) {
  const resolvedDeadline =
    typeof task.deadline === "number" ? task.deadline : task.target_time;
  const safeDeadline =
    typeof resolvedDeadline === "number" ? resolvedDeadline : Date.now();
  return {
    ...task,
    deadline: safeDeadline,
    target_time: safeDeadline,
  };
}

function getTaskDeadline(task) {
  return typeof task.deadline === "number" ? task.deadline : task.target_time;
}

let tasks = MockAPI.tasks.map(normalizeTask);
let current_focus_time = Date.now();
let last_interaction_time = Date.now();

let current_hue = 0;

// DOM Elements
const universe = document.getElementById("universe");
const hud = document.getElementById("hud");
const clockEl = hud.querySelector(".clock");
const focusEl = hud.querySelector(".focus-delta");
const menuBtn = document.getElementById("menu-btn");
const dashboard = document.getElementById("dashboard");
const dashboardList = document.getElementById("dashboard-list");
const dashboardLongList = document.getElementById("dashboard-long-list");
const universeShort = document.getElementById("universe-short");
const universeLong = document.getElementById("universe-long");

// Overlay Elements
const overlay = document.getElementById("overlay");
const colorBlob = document.getElementById("color-blob");
const taskNameInput = document.getElementById("task-name");
const taskColorInput = document.getElementById("task-color");
const shortTimeInput = document.getElementById("task-short-time");
const taskDateInput = document.getElementById("task-date");
const shortTermInputs = document.getElementById("short-term-inputs");
const longTermInputs = document.getElementById("long-term-inputs");
const inputContainer = document.getElementById("input-container");

// State
const CreationState = Object.freeze({
  IDLE: "IDLE",
  INPUT_NAME: "INPUT_NAME",
  INPUT_TIME: "INPUT_TIME",
  DONE: "DONE",
});

const TimeInputMode = Object.freeze({
  SHORT: "SHORT",
  LONG: "LONG",
});

let creationState = CreationState.IDLE;
let timeInputMode = TimeInputMode.SHORT;
let shortTimeInteracted = false;
let lastFrameTime = Date.now();
let lastDashboardRefresh = 0;
let lastCountdownRefresh = 0;
let startupExpirationScanned = false;
let startupBootTimestamp = performance.now();
const appStartRealTime = Date.now();
const coldStartLongTermTaskIds = new Set();
const hoveredDashboardTaskIds = new Set();
const taskRuntimeIds = new WeakMap();
let taskRuntimeCounter = 0;

// ==========================================
// Math & Rendering
// ==========================================
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;
const SHORT_TIME_STEP_MIN = 30;
const MS_24H = MS_PER_DAY;
const DAY_SCALE_SWITCH_MS = 48 * MS_PER_HOUR;
const STEP_10D_MS = 10 * MS_PER_DAY;
const LONG_TERM_DISSOLVE_WINDOW_MS = 30000;
const PREVIEW_DISSOLVE_WINDOW_MS = 2000;
const LONG_TERM_COLD_START_TRIGGER_MS = MS_PER_DAY;
const LONG_TERM_MAX_SCALE = 1.1;
const PREVIEW_MODE_EPSILON_MS = 1000;

function getRadius(deltaMs) {
  if (deltaMs < 0) return 0;
  // Logarithmic mapping avoiding 0
  return Math.pow(deltaMs / 60000, 0.6) * 2;
}

function toNoonTimestamp(ts) {
  const d = new Date(ts);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

function getStartOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getTaskDateWindow(taskDeadline) {
  const startOfDay = getStartOfDay(taskDeadline);
  const endOfDay = startOfDay + 23 * MS_PER_HOUR + 59 * 60000 + 30000;
  const dissolveStart = endOfDay;
  const dissolveEnd = dissolveStart + LONG_TERM_DISSOLVE_WINDOW_MS;
  return { startOfDay, endOfDay, dissolveStart, dissolveEnd };
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatTimeHHmm(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatCountdown(deltaMs) {
  const safe = Math.max(0, deltaMs);
  const totalSeconds = Math.floor(safe / 1000);
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

function applyLongTermDissolveProgress(task, progress, baseScale) {
  const clamped = Math.max(0, Math.min(1, progress));
  const scale = baseScale * (1 + 0.2 * clamped);
  task.el.classList.add("long-dissolving");
  task.blobEl.style.opacity = `${0.6 * (1 - clamped)}`;
  task.blobEl.style.transform = `scale(${scale})`;
  if (task.el.parentElement !== universeLong) {
    universeLong.appendChild(task.el);
  }
}

function ensureTaskIdentity(task) {
  if (!taskRuntimeIds.has(task)) {
    taskRuntimeCounter += 1;
    taskRuntimeIds.set(task, `task-${taskRuntimeCounter}`);
  }
  return taskRuntimeIds.get(task);
}

function isPreviewMode(nowPreview, nowReal) {
  return Math.abs(nowPreview - nowReal) > PREVIEW_MODE_EPSILON_MS;
}

function getRenderNow(nowReal = Date.now()) {
  return isPreviewMode(current_focus_time, nowReal) ? current_focus_time : nowReal;
}

function getLongTermDissolveProgress(task, taskDeadline, nowPreview, nowReal, previewMode) {
  const { startOfDay, dissolveStart, dissolveEnd } = getTaskDateWindow(taskDeadline);
  const runtimeId = ensureTaskIdentity(task);

  if (!previewMode) {
    // Cold-start rule: if app started after the dissolve window day rollover,
    // play the full real-time dissolve once from app launch.
    if (coldStartLongTermTaskIds.has(runtimeId)) {
      const coldProgress =
        (nowReal - appStartRealTime) / LONG_TERM_DISSOLVE_WINDOW_MS;
      if (coldProgress >= 1) {
        coldStartLongTermTaskIds.delete(runtimeId);
      }
      return Math.max(0, Math.min(1, coldProgress));
    }
    if (nowReal < dissolveStart) return null;
    if (nowReal >= dissolveEnd) return 1;
    const progress = (nowReal - dissolveStart) / LONG_TERM_DISSOLVE_WINDOW_MS;
    return Math.max(0, Math.min(1, progress));
  }

  if (nowPreview < dissolveStart) return null;
  const realProgress =
    (nowPreview - dissolveStart) / LONG_TERM_DISSOLVE_WINDOW_MS;
  const accelerated =
    realProgress * (LONG_TERM_DISSOLVE_WINDOW_MS / PREVIEW_DISSOLVE_WINDOW_MS);
  return Math.max(0, Math.min(1, accelerated));
}

function updateLongTermTaskVisual(task, index, nowPreview, nowReal, previewMode) {
  const taskDeadline = getTaskDeadline(task);
  const { startOfDay, endOfDay } = getTaskDateWindow(taskDeadline);
  const dayProgressRaw = (nowPreview - startOfDay) / (endOfDay - startOfDay);
  const dayProgress = Math.max(0, Math.min(1, dayProgressRaw));
  const dissolveProgress = getLongTermDissolveProgress(
    task,
    taskDeadline,
    nowPreview,
    nowReal,
    previewMode,
  );

  task.el.classList.add("long-term");
  task.el.classList.remove("dissolving");
  task.textEl.style.opacity = "0";
  task.textEl.textContent = "";
  task.textEl.style.pointerEvents = "none";
  if (task.el.parentElement !== universeLong) {
    universeLong.appendChild(task.el);
  }

  const hueSeed =
    typeof task.hue === "number" ? task.hue : ((index * 137.5) % 360 + 360) % 360;
  const baseColor = task.themeColor || `hsla(${hueSeed}, 42%, 52%, 0.58)`;
  task.blobEl.style.background = `radial-gradient(circle at 38% 35%, rgba(255,255,255,0.16) 0%, ${baseColor} 46%, rgba(0,0,0,0) 78%)`;
  task.blobEl.style.filter = "blur(28px) saturate(0.72)";
  task.blobEl.style.borderRadius = "50%";

  const angle = index * 137.5 * (Math.PI / 180);
  const farRadius = 280;
  const nearRadius = 0;
  const radius = farRadius - (farRadius - nearRadius) * dayProgress;
  const x = Math.cos(angle) * radius;
  const y = Math.sin(angle) * radius;
  const baseScale = 0.25 + (LONG_TERM_MAX_SCALE - 0.25) * dayProgress;
  task.el.style.transform = `translate(${x}px, ${y}px)`;

  if (dissolveProgress === null) {
    task.el.classList.remove("long-dissolving");
    task.blobEl.style.opacity = "0.6";
    task.blobEl.style.transform = `scale(${baseScale})`;
    return dissolveProgress;
  }

  applyLongTermDissolveProgress(task, dissolveProgress, baseScale);
  return dissolveProgress;
}

function renderPreviewExpiredShortTask(task, previewProgress, layoutTransform) {
  const clamped = Math.max(0, Math.min(1, previewProgress));
  task.el.classList.add("dissolving");
  task.el.style.opacity = `${1 - clamped}`;
  task.el.style.filter = `blur(${(2 * clamped).toFixed(2)}px)`;
  task.el.style.transform = `${layoutTransform} scale(${(1 - 0.05 * clamped).toFixed(3)}) translateY(${(-5 * clamped).toFixed(2)}px)`;
}

function isDayScaleOffset(deltaMs) {
  return Math.abs(deltaMs) > DAY_SCALE_SWITCH_MS;
}

function getVisualDelta(taskDeadline, systemFocus) {
  const rawDelta = taskDeadline - systemFocus;
  if (!isDayScaleOffset(rawDelta)) return rawDelta;
  const noonTask = toNoonTimestamp(taskDeadline);
  const noonFocus = toNoonTimestamp(systemFocus);
  return noonTask - noonFocus;
}

// Pure segmented time-travel step function.
function getTimeStep(currentDelta, wheelDirection) {
  const deltaMs = Math.abs(currentDelta);
  let stepMs = 0.5 * 3600000;
  const hours = deltaMs / 3600000;

  if (hours < 12) stepMs = 0.5 * 3600000;
  else if (hours < 24) stepMs = 1 * 3600000;
  else if (hours < 48) stepMs = 4 * 3600000;
  else if (hours <= 7 * 24) stepMs = 24 * 3600000;
  else if (deltaMs > STEP_10D_MS) stepMs = 24 * 3600000;
  else stepMs = 48 * 3600000;

  const direction = Math.sign(wheelDirection);
  return direction === 0 ? 0 : direction * stepMs;
}

function formatRemaining(deltaMs) {
  const safeDelta = Math.max(0, deltaMs);
  if (safeDelta < MS_24H) {
    const totalMinutes = Math.ceil(safeDelta / 60000);
    const hh = Math.floor(totalMinutes / 60)
      .toString()
      .padStart(2, "0");
    const mm = (totalMinutes % 60).toString().padStart(2, "0");
    return `${hh}:${mm}`;
  }

  const days = Math.ceil(safeDelta / MS_PER_DAY);
  return `${days}d`;
}

function formatDeadline(ts) {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function circularHueDelta(a, b) {
  const raw = Math.abs(a - b) % 360;
  return Math.min(raw, 360 - raw);
}

function generateDistinctHue(previousHue, minDelta = 40) {
  let nextHue = Math.floor(Math.random() * 360);
  let attempts = 0;
  while (attempts < 18 && circularHueDelta(nextHue, previousHue) < minDelta) {
    nextHue = Math.floor(Math.random() * 360);
    attempts += 1;
  }
  if (circularHueDelta(nextHue, previousHue) < minDelta) {
    nextHue = (previousHue + minDelta + Math.floor(Math.random() * 120)) % 360;
  }
  return nextHue;
}

function hslToHex(h, s, l) {
  const saturation = s / 100;
  const lightness = l / 100;
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));

  let r = 0;
  let g = 0;
  let b = 0;
  if (hp >= 0 && hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const m = lightness - c / 2;
  const toHex = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function applyCreationHue(hue) {
  current_hue = ((hue % 360) + 360) % 360;
  const visualColor = `hsl(${current_hue}, 65%, 55%)`;
  colorBlob.style.background = visualColor;
  taskColorInput.value = hslToHex(current_hue, 65, 55);
}

function generateCreationHue() {
  // Extension point: replace this with animated hue-ring picker logic later.
  return generateDistinctHue(current_hue, 40);
}

function toTwoDigits(value) {
  return String(value).padStart(2, "0");
}

function minutesToTimeString(minutes) {
  const maxMinute = 24 * 60 - SHORT_TIME_STEP_MIN;
  const safeMinutes = Math.max(0, Math.min(maxMinute, minutes));
  const hh = Math.floor(safeMinutes / 60);
  const mm = safeMinutes % 60;
  return `${toTwoDigits(hh)}:${toTwoDigits(mm)}`;
}

function timeStringToMinutes(value) {
  if (!value || !value.includes(":")) return null;
  const [hhRaw, mmRaw] = value.split(":");
  const hh = Number(hhRaw);
  const mm = Number(mmRaw);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

function snapMinutes(minutes, stepMinutes = SHORT_TIME_STEP_MIN) {
  const maxMinute = 24 * 60 - stepMinutes;
  const clamped = Math.max(0, Math.min(maxMinute, minutes));
  const snapped = Math.round(clamped / stepMinutes) * stepMinutes;
  return Math.max(0, Math.min(maxMinute, snapped));
}

function getDefaultShortTimeValue() {
  const now = new Date();
  const total = now.getHours() * 60 + now.getMinutes();
  const snapped = Math.ceil(total / SHORT_TIME_STEP_MIN) * SHORT_TIME_STEP_MIN;
  return minutesToTimeString(snapped);
}

function ensureShortTimeValue() {
  if (!shortTimeInput.value) {
    shortTimeInput.value = getDefaultShortTimeValue();
  }
}

function setShortTimeMode(showLongTerm) {
  taskNameInput.classList.add("hidden");
  if (showLongTerm) {
    shortTermInputs.classList.add("hidden");
    longTermInputs.classList.remove("hidden");
    if (!taskDateInput.value) {
      const nextDay = new Date(Date.now() + MS_PER_DAY);
      taskDateInput.value = `${nextDay.getFullYear()}-${toTwoDigits(
        nextDay.getMonth() + 1,
      )}-${toTwoDigits(nextDay.getDate())}`;
    }
    taskDateInput.focus();
  } else {
    shortTermInputs.classList.remove("hidden");
    longTermInputs.classList.add("hidden");
    ensureShortTimeValue();
    shortTimeInput.focus();
  }
}

function enterInputNameState() {
  creationState = CreationState.INPUT_NAME;
  timeInputMode = TimeInputMode.SHORT;
  shortTimeInteracted = false;
  overlay.classList.remove("hidden");
  taskNameInput.classList.remove("hidden");
  shortTermInputs.classList.add("hidden");
  longTermInputs.classList.add("hidden");
  applyCreationHue(generateCreationHue());
  taskNameInput.focus();
}

function enterInputTimeState(mode = TimeInputMode.SHORT) {
  if (creationState === CreationState.INPUT_NAME) {
    creationState = CreationState.INPUT_TIME;
  }
  if (creationState !== CreationState.INPUT_TIME) return;
  timeInputMode = mode;
  setShortTimeMode(mode === TimeInputMode.LONG);
}

function cancelCreationFlow() {
  creationState = CreationState.IDLE;
  timeInputMode = TimeInputMode.SHORT;
  shortTimeInteracted = false;
  overlay.classList.add("hidden");
  taskNameInput.classList.remove("hidden");
  shortTermInputs.classList.add("hidden");
  longTermInputs.classList.add("hidden");
}

function applyShortTimeStep(stepDirection) {
  ensureShortTimeValue();
  const currentMinutes = timeStringToMinutes(shortTimeInput.value) ?? 0;
  const step = stepDirection < 0 ? -SHORT_TIME_STEP_MIN : SHORT_TIME_STEP_MIN;
  const nextMinutes = snapMinutes(currentMinutes + step);
  shortTimeInput.value = minutesToTimeString(nextMinutes);
  shortTimeInteracted = true;
}

function getSelectedDeadline() {
  if (timeInputMode === TimeInputMode.LONG) {
    const pickedDate = taskDateInput.valueAsDate;
    if (pickedDate) {
      pickedDate.setHours(23, 59, 0, 0);
      return pickedDate.getTime();
    }
    return Date.now();
  }

  ensureShortTimeValue();
  const selectedMinutes =
    timeStringToMinutes(shortTimeInput.value) ??
    timeStringToMinutes(getDefaultShortTimeValue()) ??
    0;
  const today = new Date();
  const hh = Math.floor(selectedMinutes / 60);
  const mm = selectedMinutes % 60;
  today.setHours(hh, mm, 0, 0);
  return today.getTime();
}

function commitTaskCreation() {
  if (creationState !== CreationState.INPUT_TIME) return;
  creationState = CreationState.DONE;

  const deadline = getSelectedDeadline();
  const themeColor = taskColorInput.value || hslToHex(current_hue, 65, 55);
  tasks.push(
    normalizeTask({
      id: Date.now(),
      text: taskNameInput.value || "Untitled Task",
      deadline: deadline,
      target_time: deadline,
      completed: false,
      themeColor: themeColor,
      hue: current_hue,
      originMode: timeInputMode,
      longTerm: timeInputMode === TimeInputMode.LONG,
    }),
  );

  renderDashboard();
  cancelCreationFlow();
}

function isLongTermOriginTask(task) {
  return task.longTerm === true || task.originMode === TimeInputMode.LONG;
}

function runStartupExpirationCheck() {
  if (startupExpirationScanned) return;
  startupExpirationScanned = true;
  const now = Date.now();

  tasks.forEach((task) => {
    if (task.completed || task.dead) return;
    if (!isLongTermOriginTask(task)) return;
    const taskDeadline = getTaskDeadline(task);
    const { startOfDay } = getTaskDateWindow(taskDeadline);
    const reachedNextDay = now >= startOfDay + LONG_TERM_COLD_START_TRIGGER_MS;
    if (!reachedNextDay) return;
    coldStartLongTermTaskIds.add(ensureTaskIdentity(task));
  });

  renderDashboard();
}

function beginStartupSequence() {
  // Let first paint happen before non-critical transitions and scan.
  requestAnimationFrame(() => {
    document.body.classList.remove("app-preload");
  });
  const elapsedSinceBoot = performance.now() - startupBootTimestamp;
  const checkDelay = Math.max(0, 1000 - elapsedSinceBoot);
  setTimeout(runStartupExpirationCheck, checkDelay);
}

function formatFocusOffset(deltaMs) {
  const absDelta = Math.abs(deltaMs);
  const sign = deltaMs >= 0 ? "+" : "-";
  if (isDayScaleOffset(deltaMs)) {
    return `${sign}${Math.floor(absDelta / MS_PER_DAY)}d`;
  }
  return `${sign}${Math.floor(absDelta / MS_PER_HOUR)}h`;
}

function updateObjects() {
  const nowReal = Date.now();
  const nowPreview = current_focus_time;
  const previewMode = isPreviewMode(nowPreview, nowReal);

  tasks.forEach((task, i) => {
    if (!task.el) {
      createTaskElement(task);
    }

    if (task.completed || task.dead) return;
    task.el.style.display = "";
    task.el.classList.remove("dissolving", "long-dissolving");
    task.el.style.filter = "";
    task.el.style.opacity = "";

    const taskDeadline = getTaskDeadline(task);
    const delta = getVisualDelta(taskDeadline, nowPreview);
    const isLongTermTask = isLongTermOriginTask(task);

    if (isLongTermTask) {
      const longProgress = updateLongTermTaskVisual(
        task,
        i,
        nowPreview,
        nowReal,
        previewMode,
      );
      if (!previewMode && longProgress !== null && longProgress >= 1) {
        task.dead = true;
        if (task.el) {
          task.el.style.display = "none";
        }
      }
      return;
    }

    // Death state machine
    if (delta < 0) {
      if (!startupExpirationScanned && isLongTermTask) {
        return;
      }
      if (previewMode) {
        const shortPreviewProgress = Math.max(
          0,
          Math.min(1, -delta / PREVIEW_DISSOLVE_WINDOW_MS),
        );
        const previewRadius = getRadius(Math.max(0, delta + PREVIEW_DISSOLVE_WINDOW_MS));
        const previewAngle = i * 137.5 * (Math.PI / 180);
        const previewX = Math.cos(previewAngle) * previewRadius;
        const previewY = Math.sin(previewAngle) * previewRadius;
        const layoutTransform = `translate(${previewX}px, ${previewY}px)`;
        renderPreviewExpiredShortTask(task, shortPreviewProgress, layoutTransform);
      } else {
        handleDeath(task, nowReal);
      }
      return;
    }

    const r = getRadius(delta);
    const angle = i * 137.5 * (Math.PI / 180);

    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;

    task.el.style.transform = `translate(${x}px, ${y}px)`;
    delete task.el.dataset.previewBaseTransform;

    // LOD computation
    const daysLeft = delta / MS_24H;
    if (daysLeft > 7) {
      if (task.el.parentElement !== universeLong) {
        universeLong.appendChild(task.el);
      }
      // Long-term independent render
      // Pure color block, no text
      task.blobEl.style.opacity = "1";
      task.textEl.style.opacity = "0";
      task.textEl.textContent = "";
      task.el.classList.add("long-term");

      // Scale proportional/inversely to distance
      const baseScale = Math.max(0.1, 30 / daysLeft);
      task.blobEl.style.transform = `scale(${baseScale})`;
      if (task.themeColor) task.blobEl.style.background = task.themeColor;
    } else {
      if (task.el.parentElement !== universeShort) {
        universeShort.appendChild(task.el);
      }
      task.el.classList.remove("long-term");
      task.textEl.textContent = task.text;
      task.blobEl.style.transform = "scale(1)";
      if (task.themeColor) task.blobEl.style.background = task.themeColor;
      else task.blobEl.style.background = `hsl(${task.hue}, 40%, 50%)`;

      if (delta <= MS_24H) {
        // Core Layer
        task.blobEl.style.opacity = "0";
        task.textEl.style.opacity = "1";
      } else {
        // Mid/Peripheral Layer
        task.blobEl.style.opacity = "1";
        task.textEl.style.opacity = "0";
      }
    }
  });
}

function clearPreviewOnlyVisualState() {
  tasks.forEach((task) => {
    if (!task.el) return;
    task.el.classList.remove("dissolving", "long-dissolving");
    task.el.style.filter = "";
    task.el.style.opacity = "";
    delete task.el.dataset.previewBaseTransform;
  });
}

function createTaskElement(task) {
  const el = document.createElement("div");
  el.className = "task";

  const blob = document.createElement("div");
  blob.className = "task-blob";
  blob.style.background = `hsl(${task.hue}, 40%, 50%)`;
  blob.style.filter = "";
  blob.style.borderRadius = "";

  const text = document.createElement("div");
  text.className = "task-text";
  text.textContent = task.text;

  el.appendChild(blob);
  el.appendChild(text);
  if (isLongTermOriginTask(task)) {
    universeLong.appendChild(el);
    el.classList.add("long-term");
    text.style.opacity = "0";
    text.textContent = "";
  } else {
    universeShort.appendChild(el);
  }

  task.el = el;
  task.blobEl = blob;
  task.textEl = text;
}

function handleDeath(task, nowMs) {
  if (task.dead) return;
  task.dead = true;
  const baseTransform = task.el.style.transform || "translate(0px, 0px)";
  task.el.classList.add("dissolving");
  task.el.style.transform = `${baseTransform} scale(0.95) translateY(-5px)`;

  setTimeout(() => {
    task.el.remove();
  }, 700);
}

function updateHUD() {
  const now = new Date();
  clockEl.textContent = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((v) => v.toString().padStart(2, "0"))
    .join(":");

  const delta = current_focus_time - Date.now();
  if (Math.abs(delta) > 1000) {
    hud.classList.remove("show-clock");
    hud.classList.add("show-focus");
    focusEl.textContent = `Focus: ${formatFocusOffset(delta)}`;
  } else {
    hud.classList.add("show-clock");
    hud.classList.remove("show-focus");
  }
}

function updateAmbientMotion(nowMs) {
  const t = nowMs / 1000;
  const ux = Math.sin(t * 0.35) * 2;
  const uy = Math.cos(t * 0.28) * 2;
  universe.style.transform = `translate(${ux}px, ${uy}px)`;

  const hudX = Math.cos(t * 0.45) * 1.4;
  const hudY = Math.sin(t * 0.4) * 1.2;
  hud.style.transform = `translateX(-50%) translate(${hudX}px, ${hudY}px)`;

  const menuX = Math.sin(t * 0.6) * 1.2;
  const menuY = Math.cos(t * 0.5) * 1.2;
  menuBtn.style.transform = `translate(${menuX}px, ${menuY}px)`;

  const dashY = Math.sin(t * 0.3) * 1.2;
  dashboard.style.transform = `translateY(${dashY}px)`;

  if (!overlay.classList.contains("hidden")) {
    const blobScale = 1 + Math.sin(t * 1.5) * 0.08;
    colorBlob.style.transform = `scale(${blobScale})`;
  }
}

function animationLoop() {
  const now = Date.now();
  const frameDelta = Math.max(0, now - lastFrameTime);
  lastFrameTime = now;

  // Keep focus time synchronized with real-world elapsed time.
  if (isPreviewMode(current_focus_time, now)) {
    // Preserve preview offset: now_preview = now_real + offset
    current_focus_time += frameDelta;
  } else {
    current_focus_time = now;
  }

  // Idle check for snapback
  if (now - last_interaction_time > 10000 && isPreviewMode(current_focus_time, now)) {
    current_focus_time += (now - current_focus_time) * 0.05;
  }

  updateObjects();
  updateHUD();
  updateAmbientMotion(now);

  if (now - lastDashboardRefresh > 1000) {
    renderDashboard();
    lastDashboardRefresh = now;
  }
  if (now - lastCountdownRefresh > 1000) {
    refreshDashboardCountdowns();
    lastCountdownRefresh = now;
  }

  requestAnimationFrame(animationLoop);
}

// ==========================================
// Inputs & Interactions
// ==========================================
document.addEventListener(
  "mousemove",
  () => (last_interaction_time = Date.now()),
);
document.addEventListener("click", () => (last_interaction_time = Date.now()));
document.addEventListener("wheel", (e) => {
  last_interaction_time = Date.now();
  if (
    creationState === CreationState.INPUT_TIME &&
    timeInputMode === TimeInputMode.SHORT &&
    !overlay.classList.contains("hidden")
  ) {
    e.preventDefault();
    applyShortTimeStep(e.deltaY > 0 ? 1 : -1);
    return;
  }
  current_focus_time += getTimeStep(current_focus_time - Date.now(), e.deltaY);
  if (Math.abs(current_focus_time - Date.now()) <= PREVIEW_MODE_EPSILON_MS) {
    current_focus_time = Date.now();
    clearPreviewOnlyVisualState();
  }
}, { passive: false });

shortTimeInput.addEventListener("input", () => {
  const parsed = timeStringToMinutes(shortTimeInput.value);
  if (parsed === null) return;
  shortTimeInput.value = minutesToTimeString(snapMinutes(parsed));
  shortTimeInteracted = true;
});

shortTimeInput.addEventListener("change", () => {
  const parsed = timeStringToMinutes(shortTimeInput.value);
  if (parsed === null) return;
  shortTimeInput.value = minutesToTimeString(snapMinutes(parsed));
  shortTimeInteracted = true;
});

colorBlob.addEventListener("click", () => {
  applyCreationHue(generateCreationHue());
});

// Tab State Machine
document.addEventListener("keydown", (e) => {
  last_interaction_time = Date.now();

  if (e.key === "Escape") {
    e.preventDefault();
    if (creationState !== CreationState.IDLE) {
      cancelCreationFlow();
      return;
    }
    dashboard.classList.toggle("open");
  } else if (e.key === "Tab") {
    e.preventDefault();
    if (creationState === CreationState.IDLE) {
      enterInputNameState();
    } else if (creationState === CreationState.INPUT_NAME) {
      enterInputTimeState(TimeInputMode.SHORT);
    } else if (
      creationState === CreationState.INPUT_TIME &&
      timeInputMode === TimeInputMode.SHORT &&
      !shortTimeInteracted
    ) {
      enterInputTimeState(TimeInputMode.LONG);
    }
  } else if (e.key === "Enter") {
    if (creationState === CreationState.INPUT_NAME) {
      e.preventDefault();
      enterInputTimeState(TimeInputMode.SHORT);
      return;
    }
    if (creationState === CreationState.INPUT_TIME) {
      e.preventDefault();
      commitTaskCreation();
    }
  }
});

menuBtn.addEventListener("click", () => {
  dashboard.classList.toggle("open");
});

function renderDashboard() {
  const renderNow = getRenderNow(Date.now());
  dashboardList.innerHTML = "";
  dashboardLongList.innerHTML = "";
  [...tasks]
    .sort((a, b) => getTaskDeadline(a) - getTaskDeadline(b))
    .forEach((task) => {
      if (task.completed || task.dead) return;
      const li = document.createElement("li");
      li.dataset.runtimeId = ensureTaskIdentity(task);

      const delta = getTaskDeadline(task) - renderNow;
      const days = delta / (24 * 3600000);
      const isLongTerm = isLongTermOriginTask(task);

      if (isLongTerm) li.className = "db-tier-3 db-long-term";
      else if (days < 1) li.className = "db-tier-1";
      else if (days <= 7) li.className = "db-tier-2";
      else li.className = "db-tier-3";

      if (task.themeColor) {
        li.style.borderLeftColor = task.themeColor;
      }

      const textSpan = document.createElement("span");
      textSpan.textContent = task.text;
      li.appendChild(textSpan);

      const timingWrap = document.createElement("span");
      timingWrap.className = "db-timing";

      const deadlineSpan = document.createElement("span");
      deadlineSpan.className = "db-deadline";
      const deadlineTs = getTaskDeadline(task);
      if (isLongTerm) {
        deadlineSpan.textContent = formatDeadline(deadlineTs);
        timingWrap.appendChild(deadlineSpan);
      } else {
        deadlineSpan.textContent = formatTimeHHmm(deadlineTs);
        const targetLabel = deadlineSpan.textContent;
        li.addEventListener("mouseenter", () => {
          hoveredDashboardTaskIds.add(ensureTaskIdentity(task));
          deadlineSpan.textContent = formatCountdown(getTaskDeadline(task) - getRenderNow(Date.now()));
        });
        li.addEventListener("mouseleave", () => {
          hoveredDashboardTaskIds.delete(ensureTaskIdentity(task));
          deadlineSpan.textContent = targetLabel;
        });
        timingWrap.appendChild(deadlineSpan);
      }

      li.appendChild(timingWrap);

      const btn = document.createElement("button");
      btn.innerHTML = "&times;";
      btn.className = "dashboard-btn-kill";
      btn.onclick = () => {
        task.completed = true;
        handleDeath(task, Date.now());
        renderDashboard();
      };

      li.appendChild(btn);
      if (isLongTerm) {
        dashboardLongList.appendChild(li);
      } else {
        dashboardList.appendChild(li);
      }
    });
}

function refreshDashboardCountdowns() {
  const renderNow = getRenderNow(Date.now());
  hoveredDashboardTaskIds.forEach((runtimeId) => {
    const task = tasks.find((t) => ensureTaskIdentity(t) === runtimeId);
    if (!task || task.completed || task.dead) {
      hoveredDashboardTaskIds.delete(runtimeId);
      return;
    }
    const target = dashboard.querySelector(`[data-runtime-id="${runtimeId}"] .db-deadline`);
    if (!target) return;
    target.textContent = formatCountdown(getTaskDeadline(task) - renderNow);
  });
}

// Init
renderDashboard();
beginStartupSequence();
requestAnimationFrame(animationLoop);
