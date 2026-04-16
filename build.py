import os

html = """<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>lenspan</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <div id="menu-btn">&equiv;</div>
    <aside id="dashboard">
        <h2>Chronology</h2>
        <ul id="dashboard-list"></ul>
    </aside>

    <div id="universe"></div>
    
    <div id="hud" class="show-clock">
        <span class="clock"></span>
        <span class="focus-delta"></span>
    </div>
    
    <div id="input-container" class="hidden">
        <input type="text" id="task-name" placeholder="Capture a node in time..." autocomplete="off">
        <input type="text" id="task-ddl" class="hidden" placeholder="DDL (e.g. +2d, tomorrow, 2026-04-18)" autocomplete="off">
    </div>

    <script src="app.js"></script>
</body>
</html>"""

css = """/* Import highly legible, clean sans-serif font */
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap');

body {
    margin: 0;
    overflow: hidden;
    background: radial-gradient(circle at center, #121212 0%, #080808 100%);
    color: #e0e0e0;
    font-family: 'Inter', system-ui, sans-serif;
    -webkit-user-select: none;
    user-select: none;
    height: 100vh;
    width: 100vw;
}

#universe {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0;
    height: 0;
}

.task {
    position: absolute;
    transform-origin: center center;
    transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1), 
                opacity 0.4s cubic-bezier(0.2, 0.8, 0.2, 1), 
                filter 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
    white-space: nowrap;
    will-change: transform, opacity, filter;
    font-size: 16px;
    font-weight: 500;
    cursor: pointer;
}

.task.completed {
    text-decoration: line-through;
    opacity: 0 !important;
    filter: blur(10px) !important;
    transform: scale(0.5) !important;
    pointer-events: none;
}

#hud {
    position: absolute;
    bottom: 40px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 13px;
    font-weight: 500;
    color: #888;
    background: rgba(20, 20, 20, 0.6);
    padding: 6px 16px;
    border-radius: 20px;
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    pointer-events: none;
    display: flex;
    justify-content: center;
    align-items: center;
}

#hud .clock, #hud .focus-delta {
    position: absolute;
    transition: opacity 0.5s ease;
    white-space: nowrap;
}

#hud.show-clock .focus-delta { opacity: 0; }
#hud.show-clock .clock { opacity: 1; position: relative; }

#hud.show-focus .clock { opacity: 0; }
#hud.show-focus .focus-delta { opacity: 1; position: relative; }

#menu-btn {
    position: fixed;
    top: 20px;
    left: 20px;
    font-size: 24px;
    cursor: pointer;
    color: #888;
    z-index: 50;
    transition: color 0.3s;
}

#menu-btn:hover {
    color: #fff;
}

#dashboard {
    position: fixed;
    top: 0;
    left: 0;
    width: 260px;
    height: 100vh;
    background: rgba(12, 12, 12, 0.95);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    border-right: 1px solid rgba(255,255,255,0.05);
    transform: translateX(-100%);
    transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
    z-index: 40;
    padding: 60px 20px 20px;
    box-sizing: border-box;
    overflow-y: auto;
}

#dashboard.open {
    transform: translateX(0);
}

#dashboard h2 {
    font-size: 14px;
    color: #666;
    text-transform: uppercase;
    letter-spacing: 1px;
    margin-bottom: 20px;
}

#dashboard-list {
    list-style: none;
    padding: 0;
    margin: 0;
}

#dashboard-list li {
    font-size: 13px;
    padding: 8px 0;
    border-bottom: 1px solid rgba(255,255,255,0.05);
    color: #ccc;
}

#dashboard-list li span {
    display: flex;
    justify-content: space-between;
}

#dashboard-list li .dl-time {
    color: #666;
    font-size: 11px;
}

#input-container {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    background: rgba(8, 8, 8, 0.4);
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    z-index: 100;
    transition: opacity 0.3s ease;
}

#input-container.hidden {
    opacity: 0;
    pointer-events: none;
}

#input-container input {
    background: transparent;
    border: none;
    border-bottom: 2px solid rgba(255, 255, 255, 0.3);
    color: #fff;
    font-size: 28px;
    outline: none;
    text-align: center;
    font-family: inherit;
    font-weight: 400;
    width: 60%;
    padding-bottom: 8px;
    transition: border-color 0.3s, opacity 0.3s, transform 0.3s;
    position: absolute;
}

#input-container input.hidden {
    opacity: 0;
    pointer-events: none;
    transform: translateY(20px);
}

#input-container input:focus {
    border-bottom-color: rgba(255, 255, 255, 0.9);
}
"""

js = """// ==========================================
// MockAPI for pywebview bridge
// ==========================================
const MockAPI = {
    addTask: (task) => console.log('[MockAPI] Task added:', task),
    completeTask: (taskId) => console.log('[MockAPI] Task completed:', taskId)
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
const R_MIN = 60; 
const SCALE_FACTOR = 160 / Math.pow(MS_PER_DAY, 0.6); 
const SPIRAL_ANGLE_OFFSET = 137.5 * (Math.PI / 180);

// Visual Falloff Constants
const FADE_THRESHOLD = 3 * MS_PER_DAY;  
const BLUR_THRESHOLD = 7 * MS_PER_DAY;  
const SCALE_THRESHOLD = 14 * MS_PER_DAY;

// DOM Elements
const universe = document.getElementById('universe');
const hud = document.getElementById('hud');
const clockEl = hud.querySelector('.clock');
const focusEl = hud.querySelector('.focus-delta');
const inputContainer = document.getElementById('input-container');
const taskNameInput = document.getElementById('task-name');
const taskDdlInput = document.getElementById('task-ddl');
const menuBtn = document.getElementById('menu-btn');
const dashboard = document.getElementById('dashboard');
const dashboardList = document.getElementById('dashboard-list');

let hudTimeout;
let focusTweenId = null;
let currentInputStep = 1;

// ==========================================
// Initialization & Render Loop
// ==========================================
function init() {
    const now = Date.now();
    tasks = Array.from({ length: 15 }, (_, i) => {
        const offset = -1 * (60 * 60 * 1000) + (Math.random() * (14 * MS_PER_DAY + (60 * 60 * 1000)));
        return {
            id: i,
            text: `Protocol Objective ${i + 1}`,
            target_time: now + offset,
            completed: false
        };
    });
    
    calculateAnglesAndNodes();
    updateDashboard();
    
    // Live Clock
    setInterval(updateClock, 1000);
    updateClock();
    
    requestAnimationFrame(animationLoop);
}

function updateClock() {
    const d = new Date();
    const t = [d.getHours(), d.getMinutes(), d.getSeconds()]
        .map(x => x.toString().padStart(2, '0')).join(':');
    clockEl.textContent = t;
}

function calculateAnglesAndNodes() {
    tasks.sort((a, b) => a.target_time - b.target_time);
    
    tasks.forEach((task, index) => {
        task.angle = index * SPIRAL_ANGLE_OFFSET;
        if (!task.el) {
            const el = document.createElement('div');
            el.className = 'task';
            el.textContent = task.text;
            el.id = `task-${task.id}`;
            
            // Interaction: Click to focus
            el.addEventListener('click', () => {
                tweenFocusTo(task.target_time);
            });
            
            universe.appendChild(el);
            task.el = el;
        }
    });
}

function updateDashboard() {
    dashboardList.innerHTML = '';
    const activeTasks = tasks.filter(t => !t.completed).sort((a,b) => a.target_time - b.target_time);
    
    activeTasks.forEach(task => {
        const li = document.createElement('li');
        const diff = task.target_time - Date.now();
        const days = (diff / MS_PER_DAY).toFixed(1);
        const timeStr = diff < 0 ? 'Past' : `+${days}d`;
        
        li.innerHTML = `<span>${task.text} <span class="dl-time">${timeStr}</span></span>`;
        li.style.cursor = "pointer";
        li.addEventListener('click', () => {
            dashboard.classList.remove('open');
            tweenFocusTo(task.target_time);
        });
        dashboardList.appendChild(li);
    });
}

function showHUD() {
    const diff = current_focus_time - system_current_time;
    if (Math.abs(diff) < 1000) {
        focusEl.textContent = "Focus: Now";
    } else {
        const days = diff / MS_PER_DAY;
        focusEl.textContent = `Focus: ${days > 0 ? '+' : ''}${days.toFixed(2)} Days`;
    }
    
    hud.className = 'show-focus';
    
    clearTimeout(hudTimeout);
    hudTimeout = setTimeout(() => {
        hud.className = 'show-clock';
    }, 1500);
}

function render() {
    tasks.forEach(task => {
        if (task.completed) return;
        
        const timeDelta = task.target_time - system_current_time;
        // 1. Non-linear space mapping
        const absDelta = Math.abs(timeDelta);
        const distanceFromCenter = R_MIN + SCALE_FACTOR * Math.pow(absDelta, 0.6);
        
        const sign = timeDelta >= 0 ? 1 : -1;
        const x = Math.cos(task.angle) * distanceFromCenter * sign;
        const y = Math.sin(task.angle) * distanceFromCenter * sign;
        
        // 2. Visual Falloff Math relative to Focus Plane
        const focusDelta = Math.abs(task.target_time - current_focus_time);
        
        const opacity = Math.max(0.05, 1 - (focusDelta / FADE_THRESHOLD));
        const blurNum = Math.min(10, (focusDelta / BLUR_THRESHOLD) * 10);
        const blur = blurNum + 'px';
        const scale = Math.max(0.7, 1 - (focusDelta / SCALE_THRESHOLD));
        
        // 3. Apply style properties with 2.5D visual effects
        task.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
        task.el.style.opacity = opacity;
        task.el.style.filter = `blur(${blur})`;
        
        if (focusDelta < (3 * 60 * 60 * 1000)) { 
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

function tweenFocusTo(targetTime) {
    if (focusTweenId) cancelAnimationFrame(focusTweenId);
    
    const animate = () => {
        const diff = targetTime - current_focus_time;
        if (Math.abs(diff) < 1000) {
            current_focus_time = targetTime;
            showHUD();
            return;
        }
        current_focus_time += diff * 0.1; // Simple lerp
        showHUD();
        focusTweenId = requestAnimationFrame(animate);
    };
    animate();
}

// ==========================================
// Interactions
// ==========================================
menuBtn.addEventListener('click', () => {
    dashboard.classList.toggle('open');
});

menuBtn.addEventListener('mouseenter', () => {
    dashboard.classList.add('open');
});

document.addEventListener('click', (e) => {
    if (!dashboard.contains(e.target) && e.target !== menuBtn) {
        dashboard.classList.remove('open');
    }
});

// Trackpad/Wheel to scrub time
window.addEventListener('wheel', (e) => {
    if (!inputContainer.classList.contains('hidden')) return;
    if (focusTweenId) cancelAnimationFrame(focusTweenId);
    
    const deltaMs = e.deltaY * MS_PER_DAY * 0.002; 
    current_focus_time += deltaMs;
    
    showHUD();
});

// Simple DDL String Parser
function parseDDL(str) {
    str = str.toLowerCase().trim();
    if (!str) return current_focus_time;
    if (str === 'tomorrow') return Date.now() + MS_PER_DAY;
    if (str.startsWith('+') && str.endsWith('d')) {
        const d = parseFloat(str.replace('+', '').replace('d', ''));
        if (!isNaN(d)) return Date.now() + d * MS_PER_DAY;
    }
    const d = new Date(str).getTime();
    if (!isNaN(d)) return d;
    
    return current_focus_time;
}

function resetInput() {
    inputContainer.classList.add('hidden');
    taskNameInput.classList.remove('hidden');
    taskDdlInput.classList.add('hidden');
    taskNameInput.value = '';
    taskDdlInput.value = '';
    taskNameInput.blur();
    taskDdlInput.blur();
    currentInputStep = 1;
}

// Keyboard Mapping
window.addEventListener('keydown', (e) => {
    // --- ADD TASK OVERLAY ACTIVE ---
    if (!inputContainer.classList.contains('hidden')) {
        if (e.key === 'Escape') {
            resetInput();
        } 
        else if (e.key === 'Tab') {
            e.preventDefault();
            if (currentInputStep === 1) {
                if (taskNameInput.value.trim() === '') return;
                currentInputStep = 2;
                taskNameInput.classList.add('hidden');
                taskDdlInput.classList.remove('hidden');
                taskDdlInput.focus();
            }
        }
        else if (e.key === 'Enter') {
            if (currentInputStep === 1 && taskNameInput.value.trim() !== '') {
                // Treat Enter as Next if DDL is missing, or user can push Tab
                e.preventDefault();
                currentInputStep = 2;
                taskNameInput.classList.add('hidden');
                taskDdlInput.classList.remove('hidden');
                taskDdlInput.focus();
            } 
            else if (currentInputStep === 2) {
                const newTask = {
                    id: Date.now(),
                    text: taskNameInput.value.trim(),
                    target_time: parseDDL(taskDdlInput.value),
                    completed: false
                };
                
                tasks.push(newTask);
                calculateAnglesAndNodes();
                updateDashboard();
                
                window.pywebview.api.addTask({
                    id: newTask.id,
                    text: newTask.text,
                    target_time: newTask.target_time
                });
                resetInput();
            }
        }
        return;
    }

    // --- IDLE MODE ---
    const activeTasks = tasks.filter(t => !t.completed);
    
    if (e.key === 'Escape') {
        if (focusTweenId) cancelAnimationFrame(focusTweenId);
        current_focus_time = system_current_time;
        showHUD();
    } 
    else if (e.key === 'Tab') {
        e.preventDefault();
        inputContainer.classList.remove('hidden');
        taskNameInput.focus();
    } 
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (activeTasks.length === 0) return;
        
        let targetTask = null;
        if (e.key === 'ArrowDown') {
            targetTask = activeTasks.find(t => t.target_time > current_focus_time + 60000);
            if (!targetTask) targetTask = activeTasks[activeTasks.length - 1]; 
        } else if (e.key === 'ArrowUp') {
            const reversed = activeTasks.slice().reverse();
            targetTask = reversed.find(t => t.target_time < current_focus_time - 60000);
            if (!targetTask) targetTask = activeTasks[0]; 
        }
        
        if (targetTask) {
            tweenFocusTo(targetTask.target_time);
        }
    } 
    else if (e.key === 'Enter') {
        if (activeTasks.length === 0) return;
        let minDelta = Infinity;
        let focusedTask = null;
        
        activeTasks.forEach(t => {
            const delta = Math.abs(t.target_time - current_focus_time);
            if (delta < minDelta) {
                minDelta = delta;
                focusedTask = t;
            }
        });
        
        if (focusedTask && minDelta <= 2 * 60 * 60 * 1000) { 
            focusedTask.completed = true;
            focusedTask.el.classList.add('completed');
            updateDashboard();
            window.pywebview.api.completeTask(focusedTask.id);
        }
    }
});

// Boot the renderer
init();
"""

with open("web/index.html", "w", encoding="utf-8") as f: f.write(html)
with open("web/style.css", "w", encoding="utf-8") as f: f.write(css)
with open("web/app.js", "w", encoding="utf-8") as f: f.write(js)
