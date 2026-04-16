// ==========================================
// MockAPI for pywebview bridge
// ==========================================
const MockAPI = {
  addTask: (task) => console.log("[MockAPI] Task added:", task),
  completeTask: (taskId) => console.log("[MockAPI] Task completed:", taskId),
};
window.pywebview = { api: MockAPI };

// ==========================================
// Chrono-Ripple Engine State & Constants
// ==========================================
let tasks = [];
let system_current_time = Date.now();
let current_focus_time = system_current_time;

// Constants mapping Time to Space
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SCALE_FACTOR = 100 / MS_PER_DAY; // 1 day = 100px radius
const GOLDEN_ANGLE = 137.5 * (Math.PI / 180);

// Visual Falloff Constants
const FADE_THRESHOLD = 3 * MS_PER_DAY; // Fully fade at a 3-day delta
const BLUR_THRESHOLD = 7 * MS_PER_DAY; // Max blur at a 7-day delta
const SCALE_THRESHOLD = 14 * MS_PER_DAY; // Max shrink at a 14-day delta

// DOM Elements
const universe = document.getElementById("universe");
const hud = document.getElementById("hud");
const inputContainer = document.getElementById("input-container");
const taskInput = document.getElementById("task-input");

let hudTimeout;

// ==========================================
// Initialization & Render Loop
// ==========================================
function init() {
  // Generate 15 dummy tasks ranging from -1 hour to +14 days
  const now = Date.now();

  tasks = Array.from({ length: 15 }, (_, i) => {
    const offset =
      -1 * (60 * 60 * 1000) +
      Math.random() * (14 * MS_PER_DAY + 60 * 60 * 1000);
    return {
      id: i,
      text: `Protocol Objective ${i + 1}`,
      target_time: now + offset,
      completed: false,
    };
  });

  calculateAnglesAndNodes();
  requestAnimationFrame(animationLoop);
}

function calculateAnglesAndNodes() {
  // Sort tasks strictly chronologically to assign Golden Angles cleanly
  tasks.sort((a, b) => a.target_time - b.target_time);

  tasks.forEach((task, index) => {
    task.angle = index * GOLDEN_ANGLE;
    if (!task.el) {
      const el = document.createElement("div");
      el.className = "task";
      el.textContent = task.text;
      el.id = `task-${task.id}`;
      universe.appendChild(el);
      task.el = el;
    }
  });
}

function updateHUD() {
  const diff = current_focus_time - system_current_time;
  if (Math.abs(diff) < 1000) {
    hud.textContent = "Focus: Now";
  } else {
    const days = diff / MS_PER_DAY;
    hud.textContent = `Focus: ${days > 0 ? "+" : ""}${days.toFixed(2)} Days`;
  }

  hud.classList.add("visible");
  clearTimeout(hudTimeout);
  hudTimeout = setTimeout(() => {
    hud.classList.remove("visible");
  }, 2500);
}

function render() {
  tasks.forEach((task) => {
    if (task.completed) return;

    // 1. Calculate space mapping relative to system time
    const distanceFromCenter =
      (task.target_time - system_current_time) * SCALE_FACTOR;
    const x = Math.cos(task.angle) * distanceFromCenter;
    const y = Math.sin(task.angle) * distanceFromCenter;

    // 2. Calculate Visual Falloff Math relative to Focus Plane
    const focusDelta = Math.abs(task.target_time - current_focus_time);

    const opacity = Math.max(0.05, 1 - focusDelta / FADE_THRESHOLD);
    const blurNum = Math.min(10, (focusDelta / BLUR_THRESHOLD) * 10);
    const blur = blurNum + "px";
    const scale = Math.max(0.7, 1 - focusDelta / SCALE_THRESHOLD);

    // 3. Apply style properties with 2.5D visual effects
    task.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    task.el.style.opacity = opacity;
    task.el.style.filter = `blur(${blur})`;

    // Ensure perfectly focused task stays on top
    if (focusDelta < 3 * 60 * 60 * 1000) {
      task.el.style.zIndex = 10;
    } else {
      task.el.style.zIndex = 1;
    }
  });
}

function animationLoop() {
  system_current_time = Date.now();
  render();
  requestAnimationFrame(animationLoop);
}

// ==========================================
// Humanized Interactions
// ==========================================

// Trackpad/Wheel to scrub time
window.addEventListener("wheel", (e) => {
  if (!inputContainer.classList.contains("hidden")) return;

  // Scale tracking delta depending on zoom sensitivity
  const deltaMs = e.deltaY * MS_PER_DAY * 0.002;
  current_focus_time += deltaMs;

  updateHUD();
  render();
});

// Keyboard Mapping
window.addEventListener("keydown", (e) => {
  // --- CONTEXT: ADD TASK OVERLAY ACTIVE ---
  if (!inputContainer.classList.contains("hidden")) {
    if (e.key === "Escape") {
      inputContainer.classList.add("hidden");
      taskInput.blur();
    } else if (e.key === "Enter" && taskInput.value.trim() !== "") {
      const newTask = {
        id: Date.now(),
        text: taskInput.value.trim(),
        target_time: current_focus_time, // CRITICAL: Target is current focal plane
        completed: false,
      };

      tasks.push(newTask);
      calculateAnglesAndNodes(); // Reassign theta for all tasks cleanly

      // Send to Pywebview backend
      window.pywebview.api.addTask({
        id: newTask.id,
        text: newTask.text,
        target_time: newTask.target_time,
      });

      inputContainer.classList.add("hidden");
      taskInput.value = "";
      taskInput.blur();
      render();
    }
    return;
  }

  // --- CONTEXT: IDLE MODE ---
  const activeTasks = tasks.filter((t) => !t.completed);

  if (e.key === "Escape") {
    // Reset purely to spatial origin
    current_focus_time = system_current_time;
    updateHUD();
    render();
  } else if (e.key === "Tab") {
    // Context-Aware Add
    e.preventDefault();
    inputContainer.classList.remove("hidden");
    taskInput.focus();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    // Magnetic Snapping
    if (activeTasks.length === 0) return;

    let targetTask = null;
    if (e.key === "ArrowDown") {
      // Next chronological task ahead of T_focus (plus 1 minute buffer)
      targetTask = activeTasks.find(
        (t) => t.target_time > current_focus_time + 60000,
      );
      if (!targetTask) targetTask = activeTasks[activeTasks.length - 1]; // clamp to latest
    } else if (e.key === "ArrowUp") {
      // Previous chronological task behind T_focus (minus 1 minute buffer)
      const reversed = activeTasks.slice().reverse();
      targetTask = reversed.find(
        (t) => t.target_time < current_focus_time - 60000,
      );
      if (!targetTask) targetTask = activeTasks[0]; // clamp to earliest
    }

    if (targetTask) {
      current_focus_time = targetTask.target_time;
      updateHUD();
      render();
    }
  } else if (e.key === "Enter") {
    // Complete the centered perfectly focused task
    if (activeTasks.length === 0) return;

    let minDelta = Infinity;
    let focusedTask = null;

    activeTasks.forEach((t) => {
      const delta = Math.abs(t.target_time - current_focus_time);
      if (delta < minDelta) {
        minDelta = delta;
        focusedTask = t;
      }
    });

    // Define "Perfectly Focused" threshold as being within 2 hours of current T_focus
    if (focusedTask && minDelta <= 2 * 60 * 60 * 1000) {
      focusedTask.completed = true;
      focusedTask.el.classList.add("completed");
      window.pywebview.api.completeTask(focusedTask.id);
      render();
    }
  }
});

// Boot the renderer
init();
