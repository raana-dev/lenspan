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
      target_time: now + 5000,
      completed: false,
      hue: 0,
    });
    this.tasks.push({
      id: 2,
      text: "End of day",
      target_time: now + 23 * 3600000 + 59 * 60000,
      completed: false,
      hue: 137.5,
    });
    this.tasks.push({
      id: 3,
      text: "Long term task",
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
let tasks = [...MockAPI.tasks];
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

// Overlay Elements
const overlay = document.getElementById("overlay");
const colorBlob = document.getElementById("color-blob");
const taskNameInput = document.getElementById("task-name");
const shortTermInputs = document.getElementById("short-term-inputs");
const longTermInputs = document.getElementById("long-term-inputs");
const inputContainer = document.getElementById("input-container");

// State
let inputState = 0; // 0: hidden, 1: name, 2: short-term, 3: long-term

// ==========================================
// Math & Rendering
// ==========================================
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_24H = MS_PER_DAY;

function getRadius(deltaMs) {
  if (deltaMs < 0) return 0;
  // Logarithmic mapping avoiding 0
  return Math.pow(deltaMs / 60000, 0.6) * 2;
}

function updateObjects() {
  const now = Date.now();
  const systemFocus = current_focus_time;

  tasks.forEach((task, i) => {
    if (!task.el) {
      createTaskElement(task);
    }

    if (task.completed || task.dead) return;

    const delta = task.target_time - systemFocus;

    // Death state machine
    if (delta < 0) {
      handleDeath(task, now);
      return;
    }

    const r = getRadius(delta);
    const angle = i * 137.5 * (Math.PI / 180);

    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;

    task.el.style.transform = `translate(${x}px, ${y}px)`;

    // LOD computation
    const daysLeft = delta / MS_24H;
    if (daysLeft > 7) {
      // Long-term independent render
      // Pure color block, no text
      task.blobEl.style.opacity = "1";
      task.textEl.style.opacity = "0";
      task.el.classList.add("long-term");

      // Scale proportional/inversely to distance
      const baseScale = Math.max(0.1, 30 / daysLeft);
      task.blobEl.style.transform = `scale(${baseScale})`;
      if (task.themeColor) task.blobEl.style.background = task.themeColor;
    } else {
      task.el.classList.remove("long-term");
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

function createTaskElement(task) {
  const el = document.createElement("div");
  el.className = "task";

  const blob = document.createElement("div");
  blob.className = "task-blob";
  blob.style.background = `hsl(${task.hue}, 40%, 50%)`;

  const text = document.createElement("div");
  text.className = "task-text";
  text.textContent = task.text;

  el.appendChild(blob);
  el.appendChild(text);
  universe.appendChild(el);

  task.el = el;
  task.blobEl = blob;
  task.textEl = text;
}

function handleDeath(task, nowMs) {
  task.dead = true;
  task.el.classList.add("annihilating");

  setTimeout(() => {
    task.el.remove();
  }, 800); // 800ms elegant kill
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
    const h = Math.floor(delta / 3600000);
    focusEl.textContent = `Focus: ${h >= 0 ? "+" : ""}${h}h`;
  } else {
    hud.classList.add("show-clock");
    hud.classList.remove("show-focus");
  }
}

let snapBackTween = null;
function animationLoop() {
  const now = Date.now();

  // Idle check for snapback
  if (now - last_interaction_time > 10000) {
    if (Math.abs(current_focus_time - now) > 1000) {
      current_focus_time += (now - current_focus_time) * 0.05;
    }
  }

  updateObjects();
  updateHUD();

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
  const msDelta = Math.abs(current_focus_time - Date.now());
  let stepMs = 0.5 * 3600000;
  const hours = msDelta / 3600000;
  if (hours < 12) stepMs = 0.5 * 3600000;
  else if (hours < 24) stepMs = 1 * 3600000;
  else if (hours < 48) stepMs = 4 * 3600000;
  else if (hours <= 7 * 24) stepMs = 24 * 3600000;
  else stepMs = 48 * 3600000;
  current_focus_time += Math.sign(e.deltaY) * stepMs;
});

// Tab State Machine
document.addEventListener("keydown", (e) => {
  last_interaction_time = Date.now();

  if (e.key === "Tab") {
    e.preventDefault();
    if (inputState === 0) {
      inputState = 1;
      overlay.classList.remove("hidden");
      taskNameInput.focus();
      current_hue = (current_hue + 137.5) % 360;
      colorBlob.style.background = `hsl(${current_hue}, 40%, 50%)`;
      taskNameInput.classList.remove("hidden");
      shortTermInputs.classList.add("hidden");
      longTermInputs.classList.add("hidden");
    } else if (inputState === 1) {
      inputState = 2;
      taskNameInput.classList.add("hidden");
      shortTermInputs.classList.remove("hidden");
      document.getElementById("task-hh").focus();
    } else if (inputState === 2) {
      inputState = 3;
      shortTermInputs.classList.add("hidden");
      longTermInputs.classList.remove("hidden");
      document.getElementById("task-date").focus();
    }
  } else if (e.key === "Enter" && inputState > 0) {
    // Save
    let target = Date.now();
    if (inputState === 2) {
      const h = parseInt(document.getElementById("task-hh").value || 0);
      const m = parseInt(document.getElementById("task-mm").value || 0);
      target += h * 3600000 + m * 60000;
    } else if (inputState === 3) {
      const d = document.getElementById("task-date").valueAsDate;
      const t = document.getElementById("task-time").value || "00:00";
      if (d) {
        const [hours, minutes] = t.split(":").map(Number);
        d.setHours(hours, minutes);
        target = d.getTime();
      }
    }

    const themeColor = document.getElementById("task-color").value || "#888888";

    tasks.push({
      id: Date.now(),
      text: taskNameInput.value || "Untitled Task",
      target_time: target,
      completed: false,
      themeColor: themeColor,
      hue: current_hue,
    });

    inputState = 0;
    overlay.classList.add("hidden");
    renderDashboard();
  }
});

menuBtn.addEventListener("click", () => {
  dashboard.classList.toggle("open");
});

function renderDashboard() {
  dashboardList.innerHTML = "";
  tasks
    .sort((a, b) => a.target_time - b.target_time)
    .forEach((task) => {
      if (task.completed || task.dead) return;
      const li = document.createElement("li");

      const delta = task.target_time - Date.now();
      const days = delta / (24 * 3600000);
      
      if (days <= 1) li.className = "db-tier-1";
      else if (days <= 3) li.className = "db-tier-2";
      else if (days <= 7) li.className = "db-tier-3";
      else li.className = "db-long-term";

      if (task.themeColor) {
        li.style.borderLeftColor = task.themeColor;
      }

      const textSpan = document.createElement("span");
      textSpan.textContent = task.text;
      li.appendChild(textSpan);

      const dateSpan = document.createElement("span");
      dateSpan.className = "db-date-hover";
      const d = new Date(task.target_time);
      dateSpan.textContent = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      li.appendChild(dateSpan);

      const btn = document.createElement("button");
      btn.innerHTML = "&times;";
      btn.className = "dashboard-btn-kill";
      btn.onclick = () => {
        task.completed = true;
        handleDeath(task, Date.now());
        renderDashboard();
      };

      li.appendChild(btn);
      dashboardList.appendChild(li);
    });
}

// Init
renderDashboard();
requestAnimationFrame(animationLoop);
