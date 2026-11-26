// Playground Timeline - Timeline rendering and interactions
// Universal Automation Wiki - Simulation Playground

// Utility functions for JSON parsing and HTML sanitization
function stripJsonComments(jsonString) {
    let result = '';
    let inString = false;
    let inSingleLineComment = false;
    let inMultiLineComment = false;
    let escapeNext = false;

    for (let i = 0; i < jsonString.length; i++) {
        const char = jsonString[i];
        const nextChar = jsonString[i + 1];

        if (escapeNext) {
            result += char;
            escapeNext = false;
            continue;
        }

        if (char === '\\') {
            escapeNext = true;
            result += char;
            continue;
        }

        if (inString) {
            result += char;
            if (char === '"') inString = false;
            continue;
        }

        if (char === '"') {
            inString = true;
            result += char;
            continue;
        }

        if (inSingleLineComment) {
            if (char === '\n') {
                inSingleLineComment = false;
                result += char;
            }
            continue;
        }

        if (inMultiLineComment) {
            if (char === '*' && nextChar === '/') {
                inMultiLineComment = false;
                result += '*/';
                i++;
            }
            continue;
        }

        if (char === '/' && nextChar === '/') {
            inSingleLineComment = true;
            i++;
            continue;
        }

        if (char === '/' && nextChar === '*') {
            inMultiLineComment = true;
            result += '/*';
            i++;
            continue;
        }

        result += char;
    }
    return result;
}

function sanitizeHTML(unsafe) {
    if (unsafe === null || unsafe === undefined) {
        return '';
    }
    const safeStr = String(unsafe);
    return safeStr
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/\//g, '&#x2F;');
}

// Constants
const EDGE_DETECTION_THRESHOLD = 8; // pixels for resize edge detection
const UNASSIGNED_LANE_ID = '__workspec_unassigned__';

// Narrow blocks keep a central area for clicking and dragging: the edge zone
// never covers more than a quarter of the block's width on each side.
function taskEdgeZone(rect, relativeX) {
    const threshold = Math.min(EDGE_DETECTION_THRESHOLD, rect.width / 4);
    return {
        left: relativeX <= threshold,
        right: relativeX >= rect.width - threshold
    };
}
const THROTTLE_DELAY = 16; // ~60fps for mousemove throttling
const MIN_TASK_DURATION = 1; // minimum task duration in minutes

// Timeline rendering variables
let renderTimeout;
let currentSimulationData = null;
let alwaysShowTimeIndicators = false;
let highlightActiveObjects = true;
try {
    const savedHighlight = localStorage.getItem("uaw-highlight-active-objects");
    if (savedHighlight !== null) {
        highlightActiveObjects = savedHighlight === "true";
    }
} catch (e) {}

// Multi-period view controller
let multiPeriodViewController = null;

// Drag and drop variables
let isDragging = false;
let draggedTask = null;
let dragStartX = 0;
let dragStartY = 0;
let dragOffsetX = 0; // Offset from left edge of task to cursor
let originalTaskData = null;

// Resize variables
let isResizing = false;
let resizeType = null; // 'left' or 'right'
let resizeHandle = null;
let dragGestureMoved = false;
let resizeGestureMoved = false;
let resizeStartX = 0;
const RESIZE_MOVE_THRESHOLD = 4; // pixels a resize must move before it edits the task
let suppressTaskClickId = null;
let suppressTaskClickTimer = null;
let originalDuration = 0;
let originalStartMinutes = null;
let durationPreview = null;

// Drag time preview variable
let timePreview = null;

// Event listener cleanup tracking
let eventListeners = [];

// Utility Functions

/**
 * Throttle function to limit execution rate
 * @param {Function} func - Function to throttle
 * @param {number} delay - Delay in milliseconds
 * @returns {Function} Throttled function
 */
function throttle(func, delay) {
    let lastCall = 0;
    return function(...args) {
        const now = Date.now();
        if (now - lastCall >= delay) {
            lastCall = now;
            return func.apply(this, args);
        }
    };
}

/**
 * Convert absolute minutes to WorkSpec day + time-of-day.
 * @param {number} minutes - Total minutes
 * @returns {{day:number,time:string,minutes_in_day:number}}
 */
function minutesToDayTime(minutes) {
    const safeMinutes = (typeof minutes === 'number' && Number.isFinite(minutes)) ? minutes : 0;
    // Date-time projects label times on the real calendar in their time zone.
    const framed = window.currentWorkSpecTimeFrame?.dayTime?.(safeMinutes);
    if (framed) {
        const [hours, mins] = framed.time.split(':').map(Number);
        return { day: framed.day, time: framed.time, minutes_in_day: (hours * 60) + mins };
    }
    const day = Math.floor(safeMinutes / 1440) + 1;
    const minutesInDay = ((safeMinutes % 1440) + 1440) % 1440;
    const hours = Math.floor(minutesInDay / 60);
    const mins = Math.floor(minutesInDay % 60);
    return {
        day,
        time: `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
        minutes_in_day: minutesInDay
    };
}

/**
 * Format absolute minutes as a timeline label (avoids "33:00" style hours).
 * @param {number} minutes - Total minutes
 * @returns {string} Label like "09:30" or "Day 2 09:30"
 */
function formatTimeFromMinutes(minutes) {
    const { day, time } = minutesToDayTime(minutes);
    return day > 1 ? `Day ${day} ${time}` : time;
}

/**
 * Format absolute minutes as a WorkSpec task.start value.
 * - Day 1: "HH:MM"
 * - Day 2+: { day: N, time: "HH:MM" }
 * @param {number} minutes - Total minutes
 * @returns {string|{day:number,time:string}}
 */
function formatWorkSpecStartFromMinutes(minutes) {
    // Keep a date-time project's starts as ISO date-times.
    if (window.currentWorkSpecTimeFrame?.iso) return window.currentWorkSpecTimeFrame.isoStart(minutes);
    const { day, time } = minutesToDayTime(minutes);
    return day > 1 ? { day, time } : time;
}

/**
 * Clean up drag/resize state
 */
function cleanupDragResizeState() {
    if (isResizing) {
        document.body.classList.remove('resizing-active');
        if (resizeHandle) {
            resizeHandle.classList.remove('resizing');
        }
        if (durationPreview) {
            durationPreview.remove();
            durationPreview = null;
        }
        isResizing = false;
        resizeType = null;
        resizeHandle = null;
    }

    if (isDragging) {
        document.body.classList.remove('dragging-active');
        if (draggedTask) {
            draggedTask.style.opacity = '';
            draggedTask.style.zIndex = '';
            draggedTask.style.transform = '';
            draggedTask.style.overflow = '';
        }
        if (timePreview) {
            timePreview.remove();
            timePreview = null;
        }
        // Clear timeline highlights
        document.querySelectorAll('.task-track').forEach(track => {
            track.classList.remove('drag-target', 'drag-invalid');
        });
        isDragging = false;
        draggedTask = null;
        originalTaskData = null;
    }
}

/**
 * Remove all tracked event listeners and clean up
 */
function cleanupEventListeners() {
    eventListeners.forEach(({ element, event, handler }) => {
        element.removeEventListener(event, handler);
    });
    eventListeners = [];
}

// Process simulation data with timeline calculations
function processSimulationData(simulationData) {
    if (!simulationData) {
        console.error('TIMELINE: simulationData is undefined');
        return { tasks: [], start_time_minutes: 360, end_time_minutes: 1080, total_duration_minutes: 720 };
    }
    
    const sim = simulationData.simulation;
    if (!sim) {
        console.error('TIMELINE: simulationData.simulation is undefined');
        return { tasks: [], start_time_minutes: 360, end_time_minutes: 1080, total_duration_minutes: 720 };
    }
    
    const config = sim.config || {};
    const rawTasks = Array.isArray(sim.process?.tasks)
        ? sim.process.tasks
        : (Array.isArray(sim.tasks) ? sim.tasks : []);
    const startTime = config.start_time || "06:00";
    const clockContext = window.WorkSpecTime?.createClockContext?.(sim, rawTasks);
    const timeFrame = window.WorkSpecTime?.frameFor?.(sim, rawTasks) || null;
    window.currentWorkSpecTimeFrame = timeFrame;
    const runtimeShift = timeFrame?.offsetMinutes || 0;
    const startTimeMinutes = clockContext
        ? window.WorkSpecTime.taskStartMinutes(startTime, clockContext)
        : parseTimeToMinutes(startTime) ?? 360;

    let actualLastTaskEnd = startTimeMinutes;
    let actualFirstTaskStart = null;

    const allObjects = Array.isArray(sim.world?.objects)
        ? [...sim.world.objects]
        : (Array.isArray(sim.objects) ? [...sim.objects] : []);

    // Include digital locations from the simulation structure
    // Support both new (nested) and old (root-level) formats for backward compatibility
    const digitalSpace = (simulationData.simulation && simulationData.simulation.digital_space) || simulationData.digital_space;
    if (digitalSpace && digitalSpace.digital_locations) {
        allObjects.push(...digitalSpace.digital_locations);
    }
    if (digitalSpace && digitalSpace.digital_objects) {
        allObjects.push(...digitalSpace.digital_objects);
    }
    const displays = sim.displays || sim.world?.displays || simulationData.displays || [];
    
    // Group objects by type dynamically (no hardcoded filtering)
    const objectsByType = {};
    allObjects.forEach(obj => {
        if (!obj || !obj.type) return; // Skip invalid objects
        if (!objectsByType[obj.type]) {
            objectsByType[obj.type] = [];
        }
        objectsByType[obj.type].push(obj);
    });

    const timeUnit = (typeof config.time_unit === 'string') ? config.time_unit : 'minutes';

    const projectChanges = window.workSpecChangesEditor?.getValue?.()
        ?? window.UAWProjectStore?.getCurrent?.()?.changesDraft
        ?? '';
    const projectGenerator = window.workSpecGeneratorEditor?.getValue?.()
        ?? window.UAWProjectStore?.getCurrent?.()?.generatorDraft
        ?? '';
    const projectSeed = window.UAWProjectStore?.getCurrent?.()?.seed ?? 1;
    const authoritativeRun = sim.schema_version === '2.2' && window.WorkSpecRuntime?.runProject
        ? (window.WorkSpecStudioRun
            ? window.WorkSpecStudioRun.get(simulationData, projectChanges, projectGenerator, { seed: projectSeed })
            : window.WorkSpecRuntime.runProject(simulationData, projectChanges, projectGenerator, { seed: projectSeed }))
        : null;
    const timelineTasks = authoritativeRun
        ? [...authoritativeRun.index.tasks.values()]
        : rawTasks;

    const tasksWithMinutes = timelineTasks.map(task => {
        if (!task) return null;

        const resolvedTiming = authoritativeRun?.timings?.get(task.id);
        if (authoritativeRun && !resolvedTiming?.resolved) return null;
        // Runtime minutes are epoch minutes for date-time projects; shift
        // them into Studio's minutes-from-first-midnight frame.
        let taskStartMinutes = resolvedTiming?.resolved ? resolvedTiming.start - runtimeShift : startTimeMinutes;
        try {
            if (resolvedTiming?.resolved) {
                taskStartMinutes = resolvedTiming.start - runtimeShift;
            } else if (clockContext && window.WorkSpecTime?.taskStartMinutes) {
                taskStartMinutes = window.WorkSpecTime.taskStartMinutes(task.start, clockContext);
            } else if (window.WorkSpecValidator && typeof window.WorkSpecValidator.parseTaskStart === 'function') {
                const parsedStart = window.WorkSpecValidator.parseTaskStart(task.start);
                if (parsedStart && parsedStart.ok) {
                    if (typeof parsedStart.startMinutes === 'number') {
                        taskStartMinutes = parsedStart.startMinutes;
                    }
                }
            } else if (typeof task.start === 'string') {
                const [taskHour, taskMin] = (task.start || "00:00").split(":").map(Number);
                taskStartMinutes = taskHour * 60 + taskMin;
            }
        } catch {
            taskStartMinutes = startTimeMinutes;
        }

        let taskDurationMinutes = resolvedTiming?.duration ?? 0;
        try {
            if (resolvedTiming?.resolved) {
                taskDurationMinutes = resolvedTiming.duration;
            } else if (window.WorkSpecValidator && typeof window.WorkSpecValidator.parseDurationToMinutes === 'function') {
                const parsedDuration = window.WorkSpecValidator.parseDurationToMinutes(task.duration, timeUnit);
                if (parsedDuration && parsedDuration.ok && typeof parsedDuration.minutes === 'number') {
                    taskDurationMinutes = parsedDuration.minutes;
                }
            } else if (typeof task.duration === 'number') {
                taskDurationMinutes = task.duration;
            }
        } catch {
            taskDurationMinutes = 0;
        }

        const taskEndMinutes = resolvedTiming?.end ?? taskStartMinutes + taskDurationMinutes;
        actualLastTaskEnd = Math.max(actualLastTaskEnd, taskEndMinutes);
        actualFirstTaskStart = actualFirstTaskStart === null
            ? taskStartMinutes
            : Math.min(actualFirstTaskStart, taskStartMinutes);
        return { ...task, start_minutes: taskStartMinutes, end_minutes: taskEndMinutes, duration: taskDurationMinutes };
    }).filter(task => task !== null);
    
    // --- START OF THE UNIFIED SCALING FIX ---

    // 1. Determine the actual visual start time (earliest task or config start)
    const visualStartTimeMinutes = actualFirstTaskStart ?? startTimeMinutes;
    const visualStartTimeStr = formatTimeFromMinutes(visualStartTimeMinutes);

    // 2. Determine the logical end time, including a small buffer for visuals.
    const logicalEndTime = actualLastTaskEnd + 30;

    // 3. Calculate a visually clean, rounded-up total duration for the timeline.
    // This becomes the single source of truth for all rendering.
    const logicalTotalDuration = logicalEndTime - visualStartTimeMinutes;
    const visualTotalDuration = Math.ceil(logicalTotalDuration / 60) * 60; // Round up to the next full hour.

    // 4. Calculate the end time string based on this visual duration.
    const visualEndTimeMinutes = visualStartTimeMinutes + visualTotalDuration;
    const visualEndTimeStr = formatTimeFromMinutes(visualEndTimeMinutes);

    // --- END OF THE UNIFIED SCALING FIX ---

    const processedTasks = tasksWithMinutes.map(task => {
        const taskId = task.id || "";
        // Tasks may omit a human name; a readable label beats a raw id, and no
        // emoji should render as a placeholder token.
        const humaniseTaskId = (value) => String(value)
            .replace(/[_-]+/g, " ")
            .replace(/\b\w/g, (character) => character.toUpperCase());
        let displayName = task.name || (taskId ? humaniseTaskId(taskId) : taskId), emoji = "";
        
        // Check for new emoji field first
        if (task.emoji) {
            emoji = task.emoji;
        } else if (taskId.includes("🔸")) {
            // Fallback to old format for backwards compatibility
            const parts = taskId.split("🔸");
            displayName = parts[0].trim();
            emoji = parts[1].trim();
        }
        
        // A select_member performer is chosen by the run. Put the task in the
        // lane of the performer the run selected; if none was selected, use
        // a shared "Not assigned" lane so the task is still visible.
        let laneActorId = task.actor_id;
        if (typeof laneActorId !== 'string') {
            const runtimeRecord = authoritativeRun?.state?.taskRuntime?.get?.(taskId);
            laneActorId = runtimeRecord?.selected_actor_id
                || runtimeRecord?.assignment_history?.[runtimeRecord.assignment_history.length - 1]?.actor_id
                || UNASSIGNED_LANE_ID;
        }

        return {
            ...task,
            authored_actor_id: task.actor_id,
            actor_id: laneActorId,
            display_name: displayName,
            emoji: emoji,
            start_display: formatTimeFromMinutes(task.start_minutes),
            // All percentages now use the same, consistent denominator and dynamic start time.
            start_percentage: ((task.start_minutes - visualStartTimeMinutes) / visualTotalDuration) * 100,
            duration_percentage: (task.duration / visualTotalDuration) * 100
        };
    });
    
    const actorWorkloads = {};
    processedTasks.forEach(task => {
        actorWorkloads[task.actor_id] = (actorWorkloads[task.actor_id] || 0) + (task.duration || 0);
    });

    // Build timeline lanes:
    // - Always include actor objects (even with 0 tasks) so each actor has a row.
    // - Include non-actor objects only when they have tasks.
    const timelineActors = [];
    if (processedTasks.some(task => task.actor_id === UNASSIGNED_LANE_ID)) {
        allObjects.push({ id: UNASSIGNED_LANE_ID, type: 'actor', name: 'Not assigned', emoji: '❔', properties: {} });
    }
    allObjects.forEach(obj => {
        if (!obj) return;
        const workload = actorWorkloads[obj.id] || 0;
        const includeInTimeline = obj.type === 'actor' || workload > 0;
        if (!includeInTimeline) return;

        // Utilization should also be based on the visual duration of the workday shown.
        const utilization = visualTotalDuration > 0 ? (workload / visualTotalDuration) * 100 : 0;
        timelineActors.push({ ...obj, utilization_percentage: Math.round(utilization * 10) / 10 });
    });

    const result = {
        _workspec_document: simulationData,
        _workspec_changes: projectChanges,
        _workspec_generator: projectGenerator,
        _workspec_seed: projectSeed,
        _workspec_change_history: authoritativeRun?.history || [],
        _workspec_run: authoritativeRun,
        _workspec_frame_offset: runtimeShift,
        start_time: visualStartTimeStr, // Use the dynamic visual start time
        end_time: visualEndTimeStr, // Use the new visual end time
        start_time_minutes: visualStartTimeMinutes, // Use the dynamic start time
        end_time_minutes: visualEndTimeMinutes, // Use the new visual end time
        total_duration_minutes: visualTotalDuration, // This is now the unified duration
        tasks: processedTasks,
        article_title: sim.meta?.title || sim.meta?.article_title || "Process Simulation",
        domain: sim.meta?.domain || "General",
    };

    // Add lane objects to a special "timeline_actors" group for timeline rendering
    result.timeline_actors = timelineActors;

    // Track which object type keys come from digital space
    const digitalObjectTypeKeys = new Set();
    if (digitalSpace && digitalSpace.digital_locations) {
        digitalSpace.digital_locations.forEach(loc => {
            if (loc.type) {
                digitalObjectTypeKeys.add(loc.type);
            }
        });
    }
    if (digitalSpace && digitalSpace.digital_objects) {
        digitalSpace.digital_objects.forEach(obj => {
            if (obj.type) {
                digitalObjectTypeKeys.add(obj.type);
            }
        });
    }

    // Add all object types dynamically
    Object.entries(objectsByType).forEach(([type, objects]) => {
        result[type] = objects;
    });

    // Store the digital object types as metadata
    result._digitalObjectTypeKeys = Array.from(digitalObjectTypeKeys);
    // Retain environment collections so the one application clock can apply
    // interaction state in the Digital and Display editors as well as Timeline.
    result.digital_space = digitalSpace || { digital_locations: [], digital_objects: [] };
    result.displays = displays;

    return result;
}

function toggleHighlightActiveObjects(enabled) {
    highlightActiveObjects = enabled;
    try {
        localStorage.setItem("uaw-highlight-active-objects", enabled ? "true" : "false");
    } catch (e) {}
    const project = window.UAWProjectStore?.getCurrent?.();
    if (project) {
        project.settings = { ...(project.settings || {}), highlightActiveObjects: enabled };
        window.UAWProjectStore.put(project).catch(error => console.warn("Could not save highlight active objects preference:", error));
    }
    applyHighlightActiveObjects(enabled);
}

function applyHighlightActiveObjects(enabled) {
    if (typeof document === "undefined") return;
    if (enabled) {
        document.body.removeAttribute("data-highlight-active-objects");
    } else {
        document.body.setAttribute("data-highlight-active-objects", "false");
    }
    const liveContainer = document.getElementById("live-state-container");
    if (liveContainer) {
        if (enabled) {
            liveContainer.removeAttribute("data-highlight-active-objects");
        } else {
            liveContainer.setAttribute("data-highlight-active-objects", "false");
        }
    }
}

if (typeof window !== "undefined") {
    window.toggleHighlightActiveObjects = toggleHighlightActiveObjects;
    window.applyHighlightActiveObjects = applyHighlightActiveObjects;
}

function toggleAllTimeIndicators(show) {
    alwaysShowTimeIndicators = show;
    const project = window.UAWProjectStore?.getCurrent?.();
    if (project) {
        project.settings = { ...(project.settings || {}), alwaysShowTimeIndicators: show };
        window.UAWProjectStore.put(project).catch(error => console.warn('Could not save timeline preference:', error));
    }

    const taskTracks = document.querySelectorAll('.task-track');

    taskTracks.forEach(track => {
        if (show) {
            // Find all task blocks in this track
            const taskBlocks = track.querySelectorAll('.task-block');
            taskBlocks.forEach(taskBlock => {
                const taskId = taskBlock.dataset.taskId;
                const trackId = `time-indicator-${taskId}`;
                let indicator = track.querySelector(`#${trackId}`);

                if (!indicator) {
                    indicator = document.createElement('div');
                    indicator.id = trackId;
                    indicator.className = 'task-time-indicator';
                    indicator.style.cssText = `position: absolute; top: -22px; left: ${taskBlock.style.left}; background: #007bff; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.7rem; white-space: nowrap; pointer-events: none; z-index: 1001; box-shadow: 0 2px 4px rgba(0,0,0,0.2);`;
                    indicator.textContent = taskBlock.dataset.start;
                    track.appendChild(indicator);
                }
            });
        } else {
            // Remove all indicators from this track
            const indicators = track.querySelectorAll('.task-time-indicator');
            indicators.forEach(indicator => indicator.remove());
        }
    });
}

// Render simulation with resources display
function renderSimulation(skipJsonValidation = false) {
    // Prevent recursive rendering loops
    if (window.simulationPlayerActive || window.renderingInProgress) {
        console.log('TIMELINE: Skipping renderSimulation() - already in progress');
        return;
    }

    window.renderingInProgress = true;

    const simulationContent =
        document.getElementById("simulation-content");
    const loadingOverlay =
        document.getElementById("simulation-loading");

    // Show non-blocking progress indicator
    showProgressIndicator('Processing simulation...');

    // Clean up any existing drag/resize state
    cleanupDragResizeState();

    try {
        loadingOverlay.style.display = "flex";

        // Use window.editor if available (for custom editor wrappers), otherwise fall back to global editor
        const editorToUse = window.editor || editor;

        // Basic JSON syntax validation (skip if already validated)
        let jsonText = editorToUse.getValue();

        // Pre-process date expressions (convert unquoted date.today/date.start to quoted strings)
        if (typeof window.preprocessDateExpressions === 'function') {
            jsonText = window.preprocessDateExpressions(jsonText);
        }

        if (!skipJsonValidation) {
            try {
                JSON.parse(stripJsonComments(jsonText));
            } catch (e) {
                simulationContent.innerHTML =
                    '<p style="color: var(--error-color); text-align: center; margin-top: 2rem;">Cannot render: Invalid JSON syntax</p>';
                loadingOverlay.style.display = "none";
                window.renderingInProgress = false;
                return;
            }
        }
        const simulationData = JSON.parse(stripJsonComments(jsonText));

        let dataToProcess = simulationData;

        if (simulationData.simulation) {
        } else {
            console.warn('TIMELINE: No simulation key found. Trying to adapt structure...');

            // If the JSON doesn't have a 'simulation' wrapper, try to adapt it
            if (simulationData.config || simulationData.tasks || simulationData.objects) {
                // The JSON is already in the 'simulation' format, wrap it
                dataToProcess = {
                    simulation: simulationData
                };
                console.log('TIMELINE: Wrapped flat JSON structure');
            } else {
                console.error('TIMELINE: Invalid simulation data structure:', simulationData);
                simulationContent.innerHTML = '<p style="color: var(--error-color); text-align: center; margin-top: 2rem;">Cannot render: Invalid simulation data structure. Please check your JSON format.</p>';
                return;
            }
        }

        // Check if this is a multi-period simulation (but not if we're rendering a single day from within multi-period view)
        // The day-by-day view reads tasks from day_types (previous syntax).
        // A canonical 2.2 document keeps its tasks in process.tasks with
        // { day, time } starts, so it renders on the single timeline instead.
        const simulationRoot = dataToProcess.simulation || {};
        const legacyDayTypeTasks = Object.values(simulationRoot.day_types || {}).some(dayType => Array.isArray(dayType?.tasks) && dayType.tasks.length > 0);
        const isMultiPeriod = simulationRoot.day_types && simulationRoot.calendar
            && (simulationRoot.schema_version !== '2.2' || legacyDayTypeTasks);

        if (isMultiPeriod && !window.renderingSingleDayFromMultiPeriod) {
            if (player && typeof player.destroy === 'function') player.destroy();
            player = null;
            window.player = null;
            // Initialize or update view controller for multi-period simulation
            if (!multiPeriodViewController) {
                multiPeriodViewController = new MultiPeriodViewController();
                window.multiPeriodViewController = multiPeriodViewController; // Make globally accessible
            }

            multiPeriodViewController.initialize(dataToProcess);

            // Add UI elements for multi-period views
            ensureMultiPeriodUI();

            // Delegate rendering to view controller
            multiPeriodViewController.render();

            loadingOverlay.style.display = "none";
            window.renderingInProgress = false;
            return;
        }

        // Single-day simulation - continue with existing logic
        // Hide multi-period UI elements ONLY if we're not rendering a day view from multi-period
        if (!window.renderingSingleDayFromMultiPeriod) {
            hideMultiPeriodUI();
        }

        currentSimulationData = processSimulationData(dataToProcess);

        if (spaceEditor && dataToProcess.simulation && (dataToProcess.simulation.world?.layout || dataToProcess.simulation.layout)) {
            const layout = dataToProcess.simulation.world?.layout || dataToProcess.simulation.layout;
            spaceEditor.loadLayout(layout);
        }

        const currentProject = window.UAWProjectStore?.getCurrent?.();
        if (currentProject?.settings?.highlightActiveObjects !== undefined) {
            highlightActiveObjects = currentProject.settings.highlightActiveObjects;
        } else {
            try {
                const saved = localStorage.getItem("uaw-highlight-active-objects");
                if (saved !== null) {
                    highlightActiveObjects = saved === "true";
                }
            } catch (e) {}
        }
        applyHighlightActiveObjects(highlightActiveObjects);

        simulationContent.innerHTML = "";
        const container = document.createElement("div");
        container.className = "simulation-container";

        const header = document.createElement("div");
        header.className = "simulation-header";
        header.innerHTML = `
            <div class="simulation-header-content">
                <h4>${sanitizeHTML(currentSimulationData.article_title)}</h4>
                <p><span>${sanitizeHTML(currentSimulationData.domain)}</span><span>${sanitizeHTML(currentSimulationData.start_time)}—${sanitizeHTML(currentSimulationData.end_time)}</span><span>${sanitizeHTML(currentSimulationData.total_duration_minutes)} minutes</span></p>
            </div>
        `;

        // Add View dropdown controls
        const viewControls = document.createElement('div');
        viewControls.className = 'view-controls';
        viewControls.style.cssText = 'margin-left: auto; position: relative;';

        const viewDropdown = document.createElement('div');
        viewDropdown.className = 'dropdown';
        viewDropdown.innerHTML = `
            <button class="action-btn dropdown-toggle">Display <span aria-hidden="true">⌄</span></button>
            <div class="dropdown-content" style="right: 0; left: auto; min-width: 180px;">
                <label class="dropdown-checkbox-item">
                    <input type="checkbox" id="view-toggle-timeline" checked>
                    <span>Timeline</span>
                </label>
                <label class="dropdown-checkbox-item">
                    <input type="checkbox" id="view-toggle-objects" checked>
                    <span>Objects</span>
                </label>
                <label class="dropdown-checkbox-item">
                    <input type="checkbox" id="view-toggle-digital-objects" checked>
                    <span>Digital Objects</span>
                </label>
                <label class="dropdown-checkbox-item">
                    <input type="checkbox" id="view-toggle-statistics" checked>
                    <span>Statistics</span>
                </label>
                <label class="dropdown-checkbox-item">
                    <input type="checkbox" id="view-toggle-always-show-time" ${alwaysShowTimeIndicators ? 'checked' : ''}>
                    <span>Always show start time indicators</span>
                </label>
                <div class="dropdown-divider" role="separator"></div>
                <div class="dropdown-section">
                    <label class="dropdown-checkbox-item">
                        <input type="checkbox" id="view-toggle-highlight-active-objects" ${highlightActiveObjects ? 'checked' : ''}>
                        <span>Highlight active objects</span>
                    </label>
                </div>
            </div>
        `;

        viewControls.appendChild(viewDropdown);
        header.appendChild(viewControls);

        const toggleBtn = viewDropdown.querySelector('.dropdown-toggle');
        if (toggleBtn) {
            toggleBtn.setAttribute('aria-haspopup', 'true');
            toggleBtn.setAttribute('aria-expanded', 'false');
        }
        if (typeof setupAccessibleDropdowns === 'function') {
            setupAccessibleDropdowns();
        }

        container.appendChild(header);

        // Add event listeners for view toggles
        setTimeout(() => {
            document.getElementById('view-toggle-timeline')?.addEventListener('change', (e) => {
                const timelineElement = document.querySelector('.simulation-timeline');
                if (timelineElement) {
                    timelineElement.style.display = e.target.checked ? '' : 'none';
                }
            });

            document.getElementById('view-toggle-objects')?.addEventListener('change', (e) => {
                const objectsPanels = document.querySelectorAll('.resources-panel[data-object-category="physical"]');
                objectsPanels.forEach(panel => {
                    panel.style.display = e.target.checked ? '' : 'none';
                });
            });

            document.getElementById('view-toggle-digital-objects')?.addEventListener('change', (e) => {
                const digitalPanels = document.querySelectorAll('.resources-panel[data-object-category="digital"]');
                digitalPanels.forEach(panel => {
                    panel.style.display = e.target.checked ? '' : 'none';
                });
            });

            document.getElementById('view-toggle-statistics')?.addEventListener('change', (e) => {
                const statsSection = document.querySelector('.simulation-stats');
                if (statsSection) {
                    // Use 'flex' explicitly to maintain the horizontal layout
                    statsSection.style.display = e.target.checked ? 'flex' : 'none';
                }
            });

            document.getElementById('view-toggle-always-show-time')?.addEventListener('change', (e) => {
                toggleAllTimeIndicators(e.target.checked);
            });

            document.getElementById('view-toggle-highlight-active-objects')?.addEventListener('change', (e) => {
                toggleHighlightActiveObjects(e.target.checked);
            });
        }, 0);

        const timeline = document.createElement("div");
        timeline.className = "simulation-timeline";
        timeline.style.cssText =
            "position: relative; min-height: 300px; background: var(--bg-color); border: 1px solid var(--border-color); border-radius: var(--border-radius-md); margin: 1rem 0; width: 100%; box-sizing: border-box;";

        const timeMarkers = document.createElement("div");
        timeMarkers.className = "timeline-time-markers";
        timeMarkers.setAttribute('role', 'presentation');
        timeMarkers.setAttribute('aria-label', 'Timeline time markers');
        const startMinutes = currentSimulationData.start_time_minutes;
        const durationMinutes = currentSimulationData.total_duration_minutes;
        const formatAxisTime = (minutes) => {
            const value = Math.round(minutes);
            return `${String(Math.floor(value / 60) % 24).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
        };
        timeMarkers.innerHTML = [0, .25, .5, .75, 1].map((ratio) => `<span style="left:${ratio * 100}%">${sanitizeHTML(formatAxisTime(startMinutes + durationMinutes * ratio))}</span>`).join('');

        timeline.appendChild(timeMarkers);

        const actorLanes = document.createElement("div");
        actorLanes.className = "actor-lanes";
        actorLanes.setAttribute('role', 'list');
        actorLanes.setAttribute('aria-label', 'Actor timelines');
        actorLanes.style.cssText =
            "padding: 1rem; width: 100%; box-sizing: border-box;";

        // Use objects that have tasks (regardless of type)
        const actors = currentSimulationData.timeline_actors || [];

        // Use DocumentFragment for efficient DOM batching
        const lanesFragment = document.createDocumentFragment();

        for (const actor of actors) {
            const lane = document.createElement("div");
            lane.className = "actor-lane";
            lane.setAttribute('role', 'listitem');
            lane.style.cssText =
                "display: flex; margin-bottom: 1rem; min-height: 60px; width: 100%; box-sizing: border-box;";

            const actorLabel = document.createElement("div");
            actorLabel.className = "actor-label";
            actorLabel.dataset.objectId = actor.id;
            actorLabel.style.cssText =
                "width: 150px; padding: 0.5rem; background: var(--bg-light); border-radius: var(--border-radius-sm); margin-right: 1rem; flex-shrink: 0;";
            // Determine display role based on object type
            let displayRole;
            if (actor.type === 'actor') {
                displayRole = actor.properties?.role || actor.name;
            } else if (actor.type === 'equipment') {
                displayRole = `${actor.name} (Equipment)`;
            } else if (actor.type === 'resource') {
                displayRole = `${actor.name} (Resource)`;
            } else if (actor.type === 'product') {
                displayRole = `${actor.name} (Product)`;
            } else {
                displayRole = `${actor.name} (${actor.type})`;
            }

            const actorEmoji = typeof actor.emoji === 'string' ? actor.emoji.trim() : '';
            const actorAvatar = actorEmoji
                ? `<span class="actor-avatar" aria-hidden="true">${sanitizeHTML(actorEmoji)}</span>`
                : '';
            actorLabel.innerHTML = `
                ${actorAvatar}
                <span class="actor-label-copy"><strong>${sanitizeHTML(displayRole)}</strong><small>${sanitizeHTML(actor.utilization_percentage)}% utilized</small></span>
            `;
            lane.appendChild(actorLabel);

            const taskTrack = document.createElement("div");
            taskTrack.className = "task-track";
            taskTrack.dataset.actorId = actor.id;
            taskTrack.setAttribute('role', 'group');
            taskTrack.setAttribute('aria-label', `Tasks for ${displayRole}`);
            taskTrack.style.cssText =
                "flex: 1; position: relative; background: #f8f9fa; border: 1px solid var(--border-color); border-radius: var(--border-radius-sm); min-height: 40px; width: 100%; box-sizing: border-box;";

            const actorTasks = currentSimulationData.tasks.filter(
                (task) => task.actor_id === actor.id,
            );

            // Use DocumentFragment for task batching
            const tasksFragment = document.createDocumentFragment();

            for (const task of actorTasks) {
                const taskElement = document.createElement("div");
                taskElement.className = "task-block";
                taskElement.dataset.taskId = task.id;
                taskElement.dataset.actorId = task.actor_id;
                const startDisplay = task.start_display || task.start;
                taskElement.dataset.start = startDisplay;
                taskElement.dataset.startMinutes = String(task.start_minutes);
                taskElement.dataset.duration = task.duration;
                taskElement.setAttribute('role', 'button');
                taskElement.setAttribute('aria-label', `Task: ${task.display_name}, ${task.duration} minutes, starts at ${startDisplay}`);
                taskElement.setAttribute('tabindex', '0');

                taskElement.style.cssText = `position: absolute; left: ${task.start_percentage}%; width: ${task.duration_percentage}%; height: 30px; top: 5px; background: var(--bg-color); color: var(--text-color); border: 2px solid var(--primary-color); border-radius: var(--border-radius-sm); font-size: 0.75rem; overflow: hidden; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.25rem; padding: 0.25rem 0.5rem; user-select: none;`;

                // Gracefully scale emoji down for tasks under 10 minutes
                let emojiStyle = '';
                if (task.duration < 10) {
                    // Linear scale from 16px (at 10 minutes) down to 10px (at 1 minute)
                    const normalSize = 16;
                    const minSize = 10;
                    const scaleFactor = Math.max(0, (task.duration - 1) / 9); // 0 at 1 minute, 1 at 10 minutes
                    const emojiSize = minSize + (normalSize - minSize) * scaleFactor;
                    emojiStyle = `style="font-size: ${emojiSize}px; line-height: 1;"`;
                }

                taskElement.innerHTML = `<span class="task-emoji" ${emojiStyle}>${sanitizeHTML(task.emoji)}</span><span class="task-block__label">${sanitizeHTML(task.display_name || task.id)}</span><span class="task-block__duration">${sanitizeHTML(task.duration)}m</span>`;
                taskElement.title = `${sanitizeHTML(task.display_name)} (${sanitizeHTML(task.duration)} minutes)`;

                // Add click event listener as backup for jump functionality
                taskElement.addEventListener("click", (e) => {
                    // Browsers dispatch a click after mouseup. Consume the trailing click
                    // from a drag or resize so it is not mistaken for a request to jump to
                    // this task in the JSON editor.
                    if (suppressTaskClickId === task.id) {
                        suppressTaskClickId = null;
                        if (suppressTaskClickTimer) {
                            clearTimeout(suppressTaskClickTimer);
                            suppressTaskClickTimer = null;
                        }
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                    }

                    // Only handle ordinary clicks; drag and resize gestures edit in place.
                    if (!isDragging) {
                        e.stopPropagation(); // Prevent bubbling to track scrubbing handler
                        scrollToTaskInJSON(task.id);
                    }
                });

                // Add throttled mousemove event listener for cursor changes on edges
                const throttledMouseMove = throttle((e) => {
                    if (isResizing || isDragging) return;

                    const rect = taskElement.getBoundingClientRect();
                    const relativeX = e.clientX - rect.left;
                    const edge = taskEdgeZone(rect, relativeX);

                    if (edge.left || edge.right) {
                        taskElement.style.cursor = "ew-resize";
                    } else {
                        taskElement.style.cursor = "pointer";
                    }
                }, THROTTLE_DELAY);

                taskElement.addEventListener("mousemove", throttledMouseMove);

                // Reset cursor when leaving task block
                taskElement.addEventListener("mouseleave", () => {
                    if (!isResizing) {
                        taskElement.style.cursor = "pointer";
                    }
                });

                // Add hover indicator for start time
                taskElement.addEventListener("mouseenter", () => {
                    if (isDragging || isResizing || alwaysShowTimeIndicators) return;

                    // Check if indicator already exists in track
                    const trackId = `time-indicator-${task.id}`;
                    let timeIndicator = taskTrack.querySelector(`#${trackId}`);
                    if (!timeIndicator) {
                        timeIndicator = document.createElement('div');
                        timeIndicator.id = trackId;
                        timeIndicator.className = 'task-time-indicator';
                        timeIndicator.style.cssText = `position: absolute; top: -22px; left: ${task.start_percentage}%; background: #007bff; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.7rem; white-space: nowrap; pointer-events: none; z-index: 1001; box-shadow: 0 2px 4px rgba(0,0,0,0.2);`;
                        timeIndicator.textContent = task.start_display || task.start;
                        taskTrack.appendChild(timeIndicator);
                    }
                });

                taskElement.addEventListener("mouseleave", () => {
                    if (!isDragging && !alwaysShowTimeIndicators) {
                        const trackId = `time-indicator-${task.id}`;
                        const timeIndicator = taskTrack.querySelector(`#${trackId}`);
                        if (timeIndicator) {
                            timeIndicator.remove();
                        }
                    }
                });

                // Add indicator if always show is enabled
                if (alwaysShowTimeIndicators) {
                    const timeIndicator = document.createElement('div');
                    timeIndicator.id = `time-indicator-${task.id}`;
                    timeIndicator.className = 'task-time-indicator';
                    timeIndicator.style.cssText = `position: absolute; top: -22px; left: ${task.start_percentage}%; background: #007bff; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.7rem; white-space: nowrap; pointer-events: none; z-index: 1001; box-shadow: 0 2px 4px rgba(0,0,0,0.2);`;
                    timeIndicator.textContent = task.start_display || task.start;
                    taskTrack.appendChild(timeIndicator);
                }

                tasksFragment.appendChild(taskElement);
            }

            // Batch append all tasks
            taskTrack.appendChild(tasksFragment);

            lane.appendChild(taskTrack);
            lanesFragment.appendChild(lane);
        }

        // Batch append all lanes
        actorLanes.appendChild(lanesFragment);

        timeline.appendChild(actorLanes);
        container.appendChild(timeline);


        // --- Dynamic State Panels ---
        const liveStateContainer = document.createElement('div');
        liveStateContainer.id = 'live-state-container';
        liveStateContainer.style.display = 'flex';
        liveStateContainer.style.gap = '1rem';
        liveStateContainer.style.marginTop = '1rem';

        // Create panels dynamically based on object types in simulation data
        const detectedTypes = new Set();
        const digitalObjectTypes = new Set();
        const digitalTypeKeys = new Set(currentSimulationData._digitalObjectTypeKeys || []);

        // Add types that have existing objects (both standard and custom types)
        Object.keys(currentSimulationData).forEach(key => {
            // Skip non-object-type keys and metadata keys
            if (['tasks', 'start_time', 'end_time', 'start_time_minutes', 'end_time_minutes', 'total_duration_minutes', 'article_title', 'domain', 'timeline_actors', '_digitalObjectTypeKeys'].includes(key)) {
                return;
            }

            // Check if this key represents an object type (arrays of objects)
            if (Array.isArray(currentSimulationData[key]) && currentSimulationData[key].length > 0) {
                // Verify it's actually an object type by checking if items have typical object properties
                const firstItem = currentSimulationData[key][0];
                if (firstItem && (firstItem.id || firstItem.type)) {
                    detectedTypes.add(key);

                    // Mark types that come from digital space as digital object types
                    if (digitalTypeKeys.has(key)) {
                        digitalObjectTypes.add(key);
                    }
                }
            }
        });

        // Also check for objects that will be created during tasks
        (currentSimulationData.tasks || []).forEach(task => {
            (task.interactions || []).forEach(interaction => {
                const created = [];
                if (interaction && interaction.action === 'create' && interaction.object) {
                    created.push(interaction.object);
                }
                if (interaction && interaction.add_objects) {
                    created.push(...interaction.add_objects);
                }
                created.forEach(obj => {
                    if (obj && obj.type) {
                        detectedTypes.add(obj.type);
                    }
                });
            });
        });

        const availableTypes = Array.from(detectedTypes);

        availableTypes.forEach(objectType => {
            const panel = document.createElement("div");
            panel.id = `live-${objectType}-panel`;
            panel.className = "resources-panel";
            // Mark digital object panels with a data attribute for reliable filtering
            if (digitalObjectTypes.has(objectType)) {
                panel.setAttribute('data-object-category', 'digital');
            } else {
                panel.setAttribute('data-object-category', 'physical');
            }
            panel.innerHTML = `<h5>${objectType} (at <span class="live-time">00:00</span>)</h5><div class="resource-grid"></div>`;
            liveStateContainer.appendChild(panel);
        });

        container.appendChild(liveStateContainer);

        const stats = document.createElement("div");
        stats.className = "simulation-stats";
        stats.style.cssText =
            "display: flex; gap: 2rem; padding: 1rem; background: var(--bg-light); border-radius: var(--border-radius-md); margin-top: 1rem;";
        // Generate stats dynamically based on available object types
        const objectStats = Object.entries(currentSimulationData)
            .filter(([key, value]) => Array.isArray(value) && !['tasks'].includes(key) && !['start_time', 'end_time', 'start_time_minutes', 'end_time_minutes', 'total_duration_minutes', 'article_title', 'domain', '_digitalObjectTypeKeys'].includes(key))
            .map(([type, objects]) => `<div class="stat-item"><span>${sanitizeHTML(type.charAt(0).toUpperCase() + type.slice(1))}</span><strong>${sanitizeHTML(objects.length)}</strong></div>`)
            .join('');
        
        stats.innerHTML = `
            <div class="stat-item"><span>Total duration</span><strong>${currentSimulationData.total_duration_minutes} min</strong></div>
            <div class="stat-item"><span>Tasks</span><strong>${currentSimulationData.tasks.length}</strong></div>
            ${objectStats}
        `;
        container.appendChild(stats);

        simulationContent.appendChild(container);

        // Preserve current playhead time across re-renders
        const previousPlayhead = (window.player && typeof window.player.playheadTime === 'number')
            ? window.player.playheadTime
            : currentSimulationData.start_time_minutes;

        if (player && typeof player.destroy == 'function') {
            player.destroy();
        }
        player = new SimulationPlayer(currentSimulationData);
        // Restore playhead position immediately after creating the player
        if (typeof previousPlayhead === 'number') {
            try { player.update(previousPlayhead); } catch (e) { /* noop */ }
        }
        window.player = player; // Make globally accessible for spacebar functionality

        // Dispatch event for actor animation system
        document.dispatchEvent(new CustomEvent('simulation-rendered', {
            detail: { simulationData: currentSimulationData }
        }));
    } catch (e) {
        simulationContent.innerHTML = `<p style="color: var(--error-color); text-align: center; margin-top: 2rem;">Render Error: ${e.message}</p>`;
        console.error("Render error:", e);
    } finally {
        loadingOverlay.style.display = "none";
        window.renderingInProgress = false;

        // Hide progress indicator
        hideProgressIndicator();

        // If we're in day view within multi-period, re-render breadcrumbs
        if (window.renderingSingleDayFromMultiPeriod && window.multiPeriodViewController) {
            window.multiPeriodViewController.renderBreadcrumbs();
        }
    }
}

// Make renderSimulation globally accessible
window.renderSimulation = renderSimulation;

// Debounced rendering
function debounceRender() {
    // Avoid scheduling renders during active scrubbing/playback or while the
    // simulation player is writing back to the editor.
    if (window.simulationPlayerActive || window.simulationPlayerUpdatingEditor) {
        return;
    }
    clearTimeout(renderTimeout);
    renderTimeout = setTimeout(renderSimulation, 300); // Wait 300ms for user to finish typing
}

// Drag and drop functionality
function initializeDragAndDrop() {
    // Clean up any existing listeners first
    cleanupEventListeners();

    // Create throttled version of handleMouseMove
    const throttledMouseMove = throttle(handleMouseMove, THROTTLE_DELAY);

    // Store event listener references for cleanup
    const mouseDownHandler = handleMouseDown;
    const mouseUpHandler = handleMouseUp;

    document.addEventListener('mousedown', mouseDownHandler);
    document.addEventListener('mousemove', throttledMouseMove);
    document.addEventListener('mouseup', mouseUpHandler);

    // Track listeners for cleanup
    eventListeners.push(
        { element: document, event: 'mousedown', handler: mouseDownHandler },
        { element: document, event: 'mousemove', handler: throttledMouseMove },
        { element: document, event: 'mouseup', handler: mouseUpHandler }
    );
}

function handleMouseDown(e) {
    try {
        // Check if simulation data is available
        if (!currentSimulationData) {
            console.warn('Cannot start drag/drop: No simulation data loaded');
            return;
        }

        const taskElement = e.target.closest('.task-block');
        if (!taskElement) return;

        // Context-menu clicks must not begin a drag or resize operation.
        if (e.button !== 0) return;

        // Stop the event from bubbling up to the track, which would trigger scrubbing
        e.stopPropagation();

        const rect = taskElement.getBoundingClientRect();
        const relativeX = e.clientX - rect.left;
        const edge = taskEdgeZone(rect, relativeX);
        const isLeftEdge = edge.left;
        const isRightEdge = edge.right;

        if (isLeftEdge || isRightEdge) {
            // Start resizing. Nothing is written unless the pointer moves.
            isResizing = true;
            resizeGestureMoved = false;
            resizeStartX = e.clientX;
            resizeType = isLeftEdge ? 'left' : 'right';
            resizeHandle = taskElement;
            originalDuration = parseInt(taskElement.dataset.duration);
            originalStartMinutes = Number.parseInt(taskElement.dataset.startMinutes, 10);
            if (!Number.isFinite(originalStartMinutes)) {
                originalStartMinutes = parseTimeToMinutes(taskElement.dataset.start);
            }
            
            document.body.classList.add('resizing-active');
            resizeHandle.classList.add('resizing');
            
            // Create duration preview overlay
            durationPreview = document.createElement('div');
            durationPreview.className = 'duration-preview';
            durationPreview.style.cssText = `
                position: fixed;
                background: rgba(0, 0, 0, 0.8);
                color: white;
                padding: 0.5rem;
                border-radius: 4px;
                font-size: 0.75rem;
                pointer-events: none;
                z-index: 10000;
                left: ${e.clientX + 10}px;
                top: ${e.clientY - 10}px;
            `;
            durationPreview.textContent = `${originalDuration} minutes`;
            document.body.appendChild(durationPreview);
            
            e.preventDefault();
        } else {
            // Start dragging
            document.body.classList.add('dragging-active');
            isDragging = true;
            dragGestureMoved = false;
            draggedTask = taskElement;
            dragStartX = e.clientX;
            dragStartY = e.clientY;

            // Calculate offset from left edge of task to cursor position
            const rect = taskElement.getBoundingClientRect();
            dragOffsetX = e.clientX - rect.left;

            originalTaskData = {
                taskId: taskElement.dataset.taskId,
                actorId: taskElement.dataset.actorId,
                startLabel: taskElement.dataset.start,
                startMinutes: (() => {
                    const parsed = Number.parseInt(taskElement.dataset.startMinutes, 10);
                    return Number.isFinite(parsed) ? parsed : parseTimeToMinutes(taskElement.dataset.start);
                })(),
                duration: parseInt(taskElement.dataset.duration)
            };

            taskElement.style.opacity = '0.7';
            taskElement.style.zIndex = '1000';
            taskElement.style.overflow = 'visible';

            const track = taskElement.closest('.task-track');
            if (track) {
                const trackId = `time-indicator-${taskElement.dataset.taskId}`;
                let timeIndicator = track.querySelector(`#${trackId}`);

                if (!timeIndicator) {
                    timeIndicator = document.createElement('div');
                    timeIndicator.id = trackId;
                    timeIndicator.className = 'task-time-indicator';
                    timeIndicator.style.cssText = `position: absolute; top: -22px; left: ${taskElement.style.left}; background: #007bff; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.7rem; white-space: nowrap; pointer-events: none; z-index: 1001; box-shadow: 0 2px 4px rgba(0,0,0,0.2);`;
                    timeIndicator.textContent = originalTaskData.startLabel;
                    track.appendChild(timeIndicator);
                }

                timePreview = timeIndicator;
            }

            e.preventDefault();
        }
    } catch (error) {
        console.error('Error in handleMouseDown:', error);
        // Clean up any partial state
        cleanupDragResizeState();
    }
}

function handleMouseMove(e) {
    try {
        if (isDragging && !dragGestureMoved) {
            const movedX = Math.abs(e.clientX - dragStartX);
            const movedY = Math.abs(e.clientY - dragStartY);
            dragGestureMoved = movedX >= 4 || movedY >= 4;
        }

        if (isResizing && !resizeGestureMoved) {
            resizeGestureMoved = Math.abs(e.clientX - resizeStartX) >= RESIZE_MOVE_THRESHOLD;
            if (!resizeGestureMoved) return;
        }

        if (isResizing && resizeHandle && durationPreview) {
            // Check if simulation data is available
            if (!currentSimulationData || typeof currentSimulationData.total_duration_minutes === 'undefined' ||
                typeof currentSimulationData.start_time_minutes === 'undefined') {
                console.warn('Cannot resize: Invalid simulation data');
                return;
            }

            const trackElement = resizeHandle.closest('.task-track');
            if (!trackElement) return;

            const trackRect = trackElement.getBoundingClientRect();
            const newPosition = calculateNewTimeFromPosition(e.clientX, trackElement);
            if (newPosition === null) return; // Invalid simulation data
            const taskStartMinutes = originalStartMinutes;
            if (!Number.isFinite(taskStartMinutes)) return;

            let newDuration, newStartMinutes = taskStartMinutes;
            if (resizeType === 'left') {
                // Resizing from the left edge
                newStartMinutes = newPosition;
                const originalEndMinutes = taskStartMinutes + originalDuration;
                newDuration = originalEndMinutes - newStartMinutes;
            } else {
                // Resizing from the right edge
                newDuration = newPosition - taskStartMinutes;
            }

            // Minimum duration constraint
            newDuration = Math.max(MIN_TASK_DURATION, Math.round(newDuration));

            // Update preview tooltip
            durationPreview.textContent = `${newDuration} minutes`;
            durationPreview.style.left = `${e.clientX + 10}px`;
            durationPreview.style.top = `${e.clientY - 10}px`;

            // Apply immediate visual feedback to the task block
            const totalDurationMinutes = currentSimulationData.total_duration_minutes;
            const startTimeMinutes = currentSimulationData.start_time_minutes;

            if (resizeType === 'left') {
                // Update both position and width for left edge resize
                const newStartPercentage = ((newStartMinutes - startTimeMinutes) / totalDurationMinutes) * 100;
                const newDurationPercentage = (newDuration / totalDurationMinutes) * 100;
                resizeHandle.style.left = `${newStartPercentage}%`;
                resizeHandle.style.width = `${newDurationPercentage}%`;
            } else {
                // Update only width for right edge resize
                const newDurationPercentage = (newDuration / totalDurationMinutes) * 100;
                resizeHandle.style.width = `${newDurationPercentage}%`;
            }

        } else if (isDragging && draggedTask && timePreview) {
            // Clear previous timeline highlights
            document.querySelectorAll('.task-track').forEach(track => {
                track.classList.remove('drag-target', 'drag-invalid');
            });

            // Find the timeline track under the cursor
            const elementBelow = document.elementFromPoint(e.clientX, e.clientY);
            const targetTrack = elementBelow?.closest('.task-track');
            const currentTrack = draggedTask.closest('.task-track');

            // Highlight the target timeline
            if (targetTrack) {
                if (targetTrack !== currentTrack) {
                    // Cross-timeline move - highlight target
                    targetTrack.classList.add('drag-target');
                    // Move indicator to target track
                    if (timePreview.parentNode !== targetTrack) {
                        targetTrack.appendChild(timePreview);
                    }
                    // Update time indicator to show the target actor
                    const targetActorId = targetTrack.dataset.actorId;
                    const newTime = calculateNewTimeFromPosition(e.clientX - dragOffsetX, targetTrack);
                    if (newTime !== null) {
                        const timeString = formatTimeFromMinutes(newTime);
                        timePreview.textContent = `→ ${targetActorId} at ${timeString}`;
                    }
                } else {
                    // Same timeline move - show just the time
                    const newTime = calculateNewTimeFromPosition(e.clientX - dragOffsetX, targetTrack);
                    if (newTime !== null) {
                        const timeString = formatTimeFromMinutes(newTime);
                        timePreview.textContent = timeString;
                    }
                }
            } else {
                // Not over a valid drop target
                timePreview.textContent = 'Invalid drop zone';
            }

            // Calculate the new position of the left edge of the task in the original timeline
            const trackElement = draggedTask.closest('.task-track');
            if (!trackElement) return;

            const newLeftX = e.clientX - dragOffsetX;
            const trackRect = trackElement.getBoundingClientRect();
            const relativeX = newLeftX - trackRect.left;
            let newStartPercentage = (relativeX / trackRect.width) * 100;

            // Clamp the value between 0 and (100 - task_width)
            const taskWidthPercentage = parseFloat(draggedTask.style.width);
            newStartPercentage = Math.max(0, Math.min(newStartPercentage, 100 - taskWidthPercentage));

            // Apply the new position directly to the 'left' property
            draggedTask.style.left = `${newStartPercentage}%`;

            // Update indicator position to match task
            if (timePreview) {
                timePreview.style.left = `${newStartPercentage}%`;
            }
        }
    } catch (error) {
        console.error('Error in handleMouseMove:', error);
        // Clean up any problematic state
        cleanupDragResizeState();
    }
}

function handleMouseUp(e) {
    try {
        if (isResizing && resizeHandle) {
            suppressNextTaskClick(resizeHandle.dataset.taskId);
            const trackElement = resizeHandle.closest('.task-track');
            // A click on a task edge without movement is not a resize.
            if (!resizeGestureMoved) {
                resizeHandle.style.left = '';
                resizeHandle.style.width = '';
            }
            if (resizeGestureMoved && trackElement && currentSimulationData) {
                const newPosition = calculateNewTimeFromPosition(e.clientX, trackElement);
                if (newPosition === null) return; // Invalid simulation data
                const taskId = resizeHandle.dataset.taskId;
                const taskStartMinutes = originalStartMinutes;
                if (!Number.isFinite(taskStartMinutes)) return;
                
                let newDuration;
                let newStartValue = null;

                if (resizeType === 'left') {
                    // Resizing from the left edge
                    const newStartMinutes = newPosition;
                    const originalEndMinutes = taskStartMinutes + originalDuration;
                    newDuration = originalEndMinutes - newStartMinutes;

                    // Update start time
                    newStartValue = formatWorkSpecStartFromMinutes(newStartMinutes);
                } else {
                    // Resizing from the right edge
                    newDuration = newPosition - taskStartMinutes;
                }

                // Minimum duration constraint
                newDuration = Math.max(MIN_TASK_DURATION, Math.round(newDuration));
                
                updateTaskDurationInJSON(taskId, newDuration, newStartValue);
            }
            
            // Clean up resize state but don't reset styles immediately to avoid visual jump
            document.body.classList.remove('resizing-active');
            resizeHandle.classList.remove('resizing');
            if (durationPreview) {
                durationPreview.remove();
            }
            isResizing = false;
            resizeType = null;
            resizeHandle = null;
            durationPreview = null;
            
        } else if (isDragging && draggedTask) {
            if (dragGestureMoved) {
                suppressNextTaskClick(draggedTask.dataset.taskId);
            }
            const elementBelow = document.elementFromPoint(e.clientX, e.clientY);
            const newTrack = elementBelow?.closest('.task-track');
            const currentTrack = draggedTask.closest('.task-track');

            if (newTrack && originalTaskData) {
                const newActorId = newTrack.dataset.actorId;
                // Account for the drag offset when calculating final position
                const newTime = calculateNewTimeFromPosition(e.clientX - dragOffsetX, newTrack);

                if (newActorId && newTime !== null) {
                    // Check if position actually changed (either different track or different time)
                    const originalTimeMinutes = originalTaskData.startMinutes;
                    if (newTrack !== currentTrack || Math.abs(newTime - originalTimeMinutes) > 1) {
                        updateTaskInJSON(originalTaskData.taskId, newActorId, newTime);
                    }
                }
            }

            // Reset task appearance and clear transform immediately
            if (draggedTask) {
                draggedTask.style.opacity = '';
                draggedTask.style.zIndex = '';
                draggedTask.style.transform = '';
                draggedTask.style.overflow = '';

                // Remove time indicator from track if not always showing
                if (!alwaysShowTimeIndicators) {
                    const track = draggedTask.closest('.task-track');
                    if (track) {
                        const trackId = `time-indicator-${draggedTask.dataset.taskId}`;
                        const timeIndicator = track.querySelector(`#${trackId}`);
                        if (timeIndicator) {
                            timeIndicator.remove();
                        }
                    }
                }
            }

            // Clear timeline highlights
            document.querySelectorAll('.task-track').forEach(track => {
                track.classList.remove('drag-target', 'drag-invalid');
            });

            // Clean up drag state immediately
            document.body.classList.remove('dragging-active');
            isDragging = false;
            dragGestureMoved = false;
            draggedTask = null;
            timePreview = null;
            originalTaskData = null;
        }
    } catch (error) {
        console.error('Error in handleMouseUp:', error);
        // Clean up all drag/resize state
        cleanupDragResizeState();
    }
}

function suppressNextTaskClick(taskId) {
    if (!taskId) return;

    suppressTaskClickId = taskId;
    if (suppressTaskClickTimer) clearTimeout(suppressTaskClickTimer);
    // Clear stale suppression if the browser does not emit a click (for example,
    // when the timeline re-renders after the edit).
    suppressTaskClickTimer = setTimeout(() => {
        suppressTaskClickId = null;
        suppressTaskClickTimer = null;
    }, 100);
}

function calculateNewTimeFromPosition(clientX, trackElement) {
    try {
        // Check if simulation data is available
        if (!currentSimulationData || 
            typeof currentSimulationData.total_duration_minutes === 'undefined' || 
            typeof currentSimulationData.start_time_minutes === 'undefined') {
            console.warn('Cannot calculate time position: Invalid simulation data');
            return null;
        }

        const trackRect = trackElement.getBoundingClientRect();
        const relativeX = clientX - trackRect.left;
        const percentage = (relativeX / trackRect.width) * 100;
        const clampedPercentage = Math.max(0, Math.min(100, percentage));
        
        const totalMinutes = currentSimulationData.total_duration_minutes;
        const startTimeMinutes = currentSimulationData.start_time_minutes;
        const newTime = startTimeMinutes + (clampedPercentage / 100) * totalMinutes;
        
        return Math.round(newTime);
    } catch (error) {
        console.error('Error in calculateNewTimeFromPosition:', error);
        return null;
    }
}

function updateTaskInJSON(taskId, newActorId, newTimeMinutes) {
    try {
        // Use window.editor if available (for custom editor wrappers), otherwise fall back to global editor
        const editorToUse = window.editor || editor;

        const currentJson = JSON.parse(stripJsonComments(editorToUse.getValue()));

        const sim = currentJson.simulation || currentJson;
        const tasks = Array.isArray(sim?.process?.tasks) ? sim.process.tasks : Array.isArray(sim?.tasks) ? sim.tasks : [];
        const task = tasks.find(t => t.id === taskId);

        if (task) {
            // Update actor. A performer expression (select_member) is chosen by
            // the run, so a drag changes only the time and keeps the expression.
            if (typeof task.actor_id === 'string' || task.actor_id === undefined) {
                if (newActorId && newActorId !== UNASSIGNED_LANE_ID) task.actor_id = newActorId;
            }

            // Update time
            task.start = formatWorkSpecStartFromMinutes(newTimeMinutes);

            editorToUse.setValue(JSON.stringify(currentJson, null, 2));
        }
    } catch (e) {
        console.error('Error updating task in JSON:', e);
    }
}

function updateTaskDurationInJSON(taskId, newDuration, newStartValue) {
    try {
        // Use window.editor if available (for custom editor wrappers), otherwise fall back to global editor
        const editorToUse = window.editor || editor;

        const currentJson = JSON.parse(stripJsonComments(editorToUse.getValue()));
        const sim = currentJson.simulation || currentJson;
        const tasks = Array.isArray(sim?.process?.tasks) ? sim.process.tasks : Array.isArray(sim?.tasks) ? sim.tasks : [];
        const task = tasks.find(t => t.id === taskId);

        if (task) {
            task.duration = typeof formatDurationForDocument === 'function'
                ? formatDurationForDocument(newDuration, sim, task.duration)
                : newDuration;
            if (newStartValue !== null && newStartValue !== undefined) {
                task.start = newStartValue;
            }

            editorToUse.setValue(JSON.stringify(currentJson, null, 2));
        }
    } catch (e) {
        console.error('Error updating task duration in JSON:', e);
    }
}

// Dynamic panels update
function updateDynamicPanels() {
    try {
        const jsonText = editor.getValue();
        const simulationData = JSON.parse(stripJsonComments(jsonText));
        const processedData = processSimulationData(simulationData);

        // Check if live state container exists
        const liveStateContainer = document.getElementById('live-state-container');
        if (!liveStateContainer) return;

        // Update existing panels or create new ones as needed
        const detectedTypes = new Set();
        const digitalObjectTypes = new Set();
        const digitalTypeKeys = new Set(processedData._digitalObjectTypeKeys || []);

        // Add types that have existing objects
        Object.keys(processedData).forEach(key => {
            // Skip non-object-type keys and metadata keys
            if (['tasks', 'start_time', 'end_time', 'start_time_minutes', 'end_time_minutes', 'total_duration_minutes', 'article_title', 'domain', 'timeline_actors', '_digitalObjectTypeKeys'].includes(key)) {
                return;
            }

            // If there's no container yet, we'll let renderSimulation create it
            if (Array.isArray(processedData[key]) && processedData[key].length > 0) {
                const firstItem = processedData[key][0];
                if (firstItem && (firstItem.id || firstItem.type)) {
                    detectedTypes.add(key);
                    // Mark types that come from digital space as digital object types
                    if (digitalTypeKeys.has(key)) {
                        digitalObjectTypes.add(key);
                    }
                }
            }
        });

        // Check for objects that will be created during tasks
        (processedData.tasks || []).forEach(task => {
            (task.interactions || []).forEach(interaction => {
                const created = [];
                if (interaction && interaction.action === 'create' && interaction.object) {
                    created.push(interaction.object);
                }
                if (interaction && interaction.add_objects) {
                    created.push(...interaction.add_objects);
                }
                created.forEach(obj => {
                    if (obj && obj.type) {
                        detectedTypes.add(obj.type);
                    }
                });
            });
        });

        // Create panels for new types
        detectedTypes.forEach(objectType => {
            const existingPanel = document.getElementById(`live-${objectType}-panel`);
            if (!existingPanel) {
                const panel = document.createElement("div");
                panel.id = `live-${objectType}-panel`;
                panel.className = "resources-panel";
                // Mark digital object panels with a data attribute for reliable filtering
                if (digitalObjectTypes.has(objectType)) {
                    panel.setAttribute('data-object-category', 'digital');
                } else {
                    panel.setAttribute('data-object-category', 'physical');
                }
                panel.innerHTML = `<h5>${objectType} (at <span class="live-time">00:00</span>)</h5><div class="resource-grid"></div>`;
                liveStateContainer.appendChild(panel);
            }
        });

    } catch (e) {
        // JSON might be invalid during typing, ignore errors
    }
}

// Multi-period UI management functions
function ensureMultiPeriodUI() {
    const simulationContent = document.getElementById('simulation-content');
    if (!simulationContent) return;

    // Add breadcrumb container if it doesn't exist
    let breadcrumbsContainer = document.getElementById('multi-period-breadcrumbs');
    if (!breadcrumbsContainer) {
        breadcrumbsContainer = document.createElement('div');
        breadcrumbsContainer.id = 'multi-period-breadcrumbs';
        breadcrumbsContainer.className = 'multi-period-breadcrumbs';
        simulationContent.parentElement.insertBefore(breadcrumbsContainer, simulationContent);
    }

    breadcrumbsContainer.style.display = 'flex';
    window.UAWPlaygroundShell?.renderCommandbar?.();
}

function hideMultiPeriodUI() {
    const breadcrumbsContainer = document.getElementById('multi-period-breadcrumbs');
    if (breadcrumbsContainer) {
        breadcrumbsContainer.style.display = 'none';
    }
    // Do not let the command bar keep advertising the previous project's
    // calendar after a multi-day document is replaced by a single-day one.
    if (!window.renderingSingleDayFromMultiPeriod) {
        multiPeriodViewController = null;
        window.multiPeriodViewController = null;
    }
    window.UAWPlaygroundShell?.renderCommandbar?.();
}

// Helper function for parseTimeToMinutes (if not already defined)
function parseTimeToMinutes(timeStr) {
    if (timeStr === null || timeStr === undefined) return null;

    // WorkSpec start object: { day: N, time: "HH:MM" }
    if (typeof timeStr === 'object' && typeof timeStr.day === 'number' && typeof timeStr.time === 'string') {
        const day = Number.isFinite(timeStr.day) ? timeStr.day : 1;
        const parsed = parseTimeToMinutes(timeStr.time);
        if (parsed === null) return null;
        return ((Math.max(1, Math.floor(day)) - 1) * 1440) + parsed;
    }

    if (typeof timeStr !== 'string') return null;
    const trimmed = timeStr.trim();
    if (!trimmed) return null;

    // Timeline label: "Day N HH:MM"
    const dayMatch = trimmed.match(/^Day\s+(\d+)\s+(\d{1,2}:\d{2})$/i);
    if (dayMatch) {
        const day = parseInt(dayMatch[1], 10);
        const inner = parseTimeToMinutes(dayMatch[2]);
        if (inner === null) return null;
        return ((Math.max(1, day) - 1) * 1440) + inner;
    }

    // Plain time: "HH:MM"
    if (!trimmed.match(/^\d{1,2}:\d{2}$/)) return null;
    const [hours, minutes] = trimmed.split(':').map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
    return (hours * 60) + minutes;
}
