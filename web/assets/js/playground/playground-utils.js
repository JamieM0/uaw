// Playground Utils - General helper functions and utilities
// Universal Automation Wiki - Simulation Playground

// One authoritative run per project input.
// Validation, the timeline and playback all read the same run for the same
// Starting State, Changes, Generator and seed, instead of each running the
// project again (playback previously re-ran it on every refresh frame).
const WorkSpecStudioRun = (() => {
    const entries = [];
    const MAX_ENTRIES = 3;
    const documentKey = (documentValue) => (typeof documentValue === 'string' ? documentValue : JSON.stringify(documentValue));
    const keyFor = (documentValue, changes, generator, options = {}) => JSON.stringify([
        documentKey(documentValue), changes || '', generator || '', options.seed ?? 1, options.maxEvents ?? null
    ]);
    function get(documentValue, changes, generator, options = {}) {
        const runtime = typeof window !== 'undefined' ? window.WorkSpecRuntime : null;
        if (!runtime?.runProject) return null;
        const key = keyFor(documentValue, changes, generator, options);
        const hit = entries.find((entry) => entry.key === key);
        if (hit) return hit.run;
        const run = runtime.runProject(documentValue, changes || '', generator || '', {
            seed: options.seed ?? 1,
            ...(Number.isInteger(options.maxEvents) ? { maxEvents: options.maxEvents } : {})
        });
        entries.unshift({ key, run });
        entries.length = Math.min(entries.length, MAX_ENTRIES);
        return run;
    }
    // Snapshot a run at a time. Past the point the run resolved (for example
    // when the work budget ran out) the last resolved state is returned and
    // `clamped` is set, instead of throwing.
    function snapshot(run, time) {
        const runtime = typeof window !== 'undefined' ? window.WorkSpecRuntime : null;
        if (!run || !runtime?.snapshotRunAt) return null;
        const resolvedThrough = Number.isFinite(run.resolvedThrough) ? run.resolvedThrough : null;
        let requested = Number(time);
        if (!Number.isFinite(requested)) return null;
        const clamped = resolvedThrough !== null && requested > resolvedThrough;
        if (clamped) requested = resolvedThrough;
        try {
            return { state: runtime.snapshotRunAt(run, requested), clamped, resolvedThrough, time: requested };
        } catch (_error) {
            return null;
        }
    }
    function clear() { entries.length = 0; }
    return { get, snapshot, clear };
})();
if (typeof window !== 'undefined') window.WorkSpecStudioRun = WorkSpecStudioRun;

// Duration writing helpers.
// Studio edits measure durations in minutes. Write them back in the form the
// project already uses: an ISO or shorthand string keeps its form, and a bare
// number is expressed in config.time_unit. When the configured unit cannot
// hold the value as a whole number, an ISO 8601 duration is written instead.
function isoDurationFromMinutes(totalMinutes) {
    const totalSeconds = Math.max(1, Math.round(Number(totalMinutes) * 60));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const time = `${hours ? `${hours}H` : ''}${minutes ? `${minutes}M` : ''}${seconds ? `${seconds}S` : ''}`;
    return `P${days ? `${days}D` : ''}${time ? `T${time}` : ''}`;
}

function formatDurationForDocument(minutes, simulation, previousValue) {
    const value = Number(minutes);
    if (!Number.isFinite(value) || value <= 0) return previousValue;
    if (typeof previousValue === 'string') {
        const previous = previousValue.trim();
        if (/^P/i.test(previous)) return isoDurationFromMinutes(value);
        const shorthand = previous.match(/^[0-9]+(?:\.[0-9]+)?([smhdwWM])$/);
        if (shorthand) {
            const factors = { s: 1 / 60, m: 1, h: 60, d: 1440, w: 10080, W: 10080, M: 43200 };
            const amount = value / factors[shorthand[1]];
            if (Number.isInteger(amount) && amount > 0) return `${amount}${shorthand[1]}`;
            return Number.isInteger(value) ? `${value}m` : isoDurationFromMinutes(value);
        }
    }
    const unit = String(simulation?.config?.time_unit ?? 'minutes').trim().toLowerCase();
    const factor = unit === 'hours' ? 60 : unit === 'seconds' ? 1 / 60 : 1;
    const amount = value / factor;
    const rounded = Math.round(amount * 1e9) / 1e9;
    if (Number.isInteger(rounded) && rounded > 0) return rounded;
    return isoDurationFromMinutes(value);
}

if (typeof window !== 'undefined') {
    window.formatDurationForDocument = formatDurationForDocument;
    window.isoDurationFromMinutes = isoDurationFromMinutes;
}

// Get current simulation data
function getCurrentSimulationData() {
    try {
        // Check if editor exists
        if (typeof editor === 'undefined' || !editor) {
            console.warn('Editor is not initialized');
            return null;
        }

        // Check if getValue method exists
        if (typeof editor.getValue !== 'function') {
            console.warn('Editor does not have getValue method');
            return null;
        }

        const jsonText = editor.getValue();

        // Validate jsonText
        if (!jsonText || typeof jsonText !== 'string') {
            return null;
        }

        const trimmedText = jsonText.trim();
        if (!trimmedText) {
            return null;
        }

        return JSON.parse(trimmedText);
    } catch (e) {
        return null; // the editor shows the syntax error itself
    }
}

// Find object state modifier at time
function findObjectStateModifierAtTime(objectId, timeInMinutes) {
    // Input validation
    if (!objectId || typeof objectId !== 'string') {
        console.warn('Invalid objectId provided to findObjectStateModifierAtTime');
        return null;
    }

    if (typeof timeInMinutes !== 'number' || isNaN(timeInMinutes) || timeInMinutes < 0) {
        console.warn('Invalid timeInMinutes provided to findObjectStateModifierAtTime');
        return null;
    }

    if (!currentSimulationData || !currentSimulationData.tasks) {
        return null;
    }

    // Validate tasks is an array
    if (!Array.isArray(currentSimulationData.tasks)) {
        console.warn('currentSimulationData.tasks is not an array');
        return null;
    }

    const sortedTasks = [...currentSimulationData.tasks].sort((a, b) => {
        const aStart = (a && typeof a.start_minutes === 'number') ? a.start_minutes : 0;
        const bStart = (b && typeof b.start_minutes === 'number') ? b.start_minutes : 0;
        return aStart - bStart;
    });
    let currentModifier = null;

    for (const task of sortedTasks) {
        // Validate task object
        if (!task || typeof task !== 'object') {
            continue;
        }

        if (typeof task.start_minutes !== 'number' || task.start_minutes > timeInMinutes) {
            break;
        }

        const endMinutes = typeof task.end_minutes === 'number' ? task.end_minutes : task.start_minutes;
        const isTaskActive = timeInMinutes >= task.start_minutes && timeInMinutes < endMinutes;
        const isTaskCompleted = timeInMinutes >= endMinutes;

        // Check equipment_interactions (old style)
        if (Array.isArray(task.equipment_interactions)) {
            task.equipment_interactions.forEach(interaction => {
                if (interaction && interaction.id === objectId) {
                    if (isTaskActive) {
                        currentModifier = task.id;
                    } else if (isTaskCompleted && !interaction.revert_after) {
                        currentModifier = task.id;
                    }
                }
            });
        }

        // Check interactions (new style)
        if (Array.isArray(task.interactions)) {
            task.interactions.forEach(interaction => {
                if (!interaction || typeof interaction !== 'object') return;

                const targetId = interaction.target_id || interaction.object_id;
                if (targetId !== objectId) return;

                const hasStateChange = Boolean(interaction.state || (interaction.property_changes && interaction.property_changes.state));
                if (!hasStateChange) return;

                const isTemporary = Boolean(interaction.temporary || interaction.revert_after);

                if (isTaskActive) {
                    currentModifier = task.id;
                } else if (isTaskCompleted && !isTemporary) {
                    currentModifier = task.id;
                }
            });
        }
    }

    return currentModifier;
}

// Handle object click for navigation
function handleObjectClick(objectId, currentTime) {
    // Input validation
    if (!objectId || typeof objectId !== 'string') {
        console.warn('Invalid objectId provided to handleObjectClick');
        return;
    }

    if (typeof currentTime !== 'number' || isNaN(currentTime) || currentTime < 0) {
        console.warn('Invalid currentTime provided to handleObjectClick');
        return;
    }

    // Check if required functions exist
    if (typeof scrollToObjectInJSON !== 'function') {
        console.warn('scrollToObjectInJSON function not available');
        return;
    }

    if (currentTime === 0 || currentTime === currentSimulationData?.start_time_minutes) {
        // At time=0, go to object definition
        scrollToObjectInJSON(objectId);
    } else {
        // Find what's currently modifying this object
        const modifyingTaskId = findObjectStateModifierAtTime(objectId, currentTime);
        if (modifyingTaskId) {
            if (typeof scrollToTaskInJSON === 'function') {
                scrollToTaskInJSON(modifyingTaskId);
            } else {
                console.warn('scrollToTaskInJSON function not available');
                scrollToObjectInJSON(objectId);
            }
        } else {
            // No modifier found, go to object definition
            scrollToObjectInJSON(objectId);
        }
    }
}

// Make function available globally for simulation-player.js
window.handleObjectClick = handleObjectClick;

// Debounce function
function debounce(func, wait) {
    // Input validation
    if (typeof func !== 'function') {
        throw new TypeError('First argument must be a function');
    }

    const waitTime = typeof wait === 'number' && wait >= 0 ? wait : 300;

    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func.apply(this, args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, waitTime);
    };
}

// Generate unique ID with prefix
function generateUniqueId(prefix = 'id') {
    // Input validation and sanitization
    let safePrefix = 'id';
    if (prefix && typeof prefix === 'string') {
        // Remove invalid characters for IDs (allow alphanumeric, underscore, hyphen)
        safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
    }

    return `${safePrefix}_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
}

// Format time string
function formatTime(timeStr) {
    // Input validation
    if (!timeStr || typeof timeStr !== 'string') {
        return '';
    }

    const trimmedTime = timeStr.trim();
    if (!trimmedTime) {
        return '';
    }

    // Split and validate
    const parts = trimmedTime.split(':');
    if (parts.length !== 2) {
        console.warn(`Invalid time format: "${timeStr}". Expected HH:MM format.`);
        return '';
    }

    const [hours, minutes] = parts;

    // Validate hours and minutes exist and are not empty
    if (!hours || !minutes) {
        console.warn(`Invalid time format: "${timeStr}". Missing hours or minutes.`);
        return '';
    }

    // Ensure they can be padded (are strings or convertible to strings)
    const hoursStr = String(hours).trim();
    const minutesStr = String(minutes).trim();

    if (!hoursStr || !minutesStr) {
        console.warn(`Invalid time format: "${timeStr}". Empty hours or minutes after trimming.`);
        return '';
    }

    return `${hoursStr.padStart(2, '0')}:${minutesStr.padStart(2, '0')}`;
}

// Convert minutes to time string
function minutesToTimeString(totalMinutes) {
    // Input validation
    if (typeof totalMinutes !== 'number' || isNaN(totalMinutes)) {
        console.warn('Invalid totalMinutes provided to minutesToTimeString');
        return '00:00';
    }

    // Handle negative values
    const absTotalMinutes = Math.abs(totalMinutes);
    const roundedMinutes = Math.round(absTotalMinutes);

    const hours = Math.floor(roundedMinutes / 60);
    const minutes = roundedMinutes % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

// Get current timeline context for adding objects/tasks
function getCurrentTimelineContext() {
    try {
        // Use the effective editor (day type wrapper if active, otherwise Monaco editor)
        const effectiveEditor = window.activeDayTypeEditor || editor;

        // Validate editor exists and has getValue method
        if (!effectiveEditor || typeof effectiveEditor.getValue !== 'function') {
            throw new Error('Editor not available or does not have getValue method');
        }

        // When in multi-period day view, editor.getValue() returns just the day type definition
        // wrapped in { simulation: {...} }. Otherwise it returns the full simulation.
        const editorValue = effectiveEditor.getValue();
        if (!editorValue || typeof editorValue !== 'string') {
            throw new Error('Editor value is invalid');
        }

        const simulation = JSON.parse(editorValue);
        const sim = simulation.simulation || simulation;

        // Validate sim is an object
        if (!sim || typeof sim !== 'object') {
            throw new Error('Simulation data is not an object');
        }

        // Extract locations for dropdown (support WorkSpec v2 world.layout and legacy layout)
        const layout = sim.world?.layout || sim.layout || simulation.layout;
        const locations = Array.isArray(layout?.locations)
            ? layout.locations.map(loc => ({
                id: loc?.id || '',
                name: loc?.name || loc?.id || ''
            })).filter(loc => loc.id) // Remove invalid entries
            : [];

        // Extract existing objects by type for reference
        // Support WorkSpec v2 world.objects and legacy sim.objects.
        const objects = Array.isArray(sim.world?.objects)
            ? sim.world.objects
            : (Array.isArray(sim.objects) ? sim.objects : []);
        const objectsByType = {};
        objects.forEach(obj => {
            if (obj && typeof obj === 'object' && obj.type) {
                if (!objectsByType[obj.type]) {
                    objectsByType[obj.type] = [];
                }
                objectsByType[obj.type].push(obj);
            }
        });

        // Get digital locations (from current context only)
        // Support both new (nested) and old (root-level) formats for backward compatibility
        const digitalSpace = sim.digital_space || simulation.digital_space;
        const digitalLocations = Array.isArray(digitalSpace?.digital_locations)
            ? digitalSpace.digital_locations
            : [];

        // Get digital objects (from current context only)
        const digitalObjects = Array.isArray(digitalSpace?.digital_objects)
            ? digitalSpace.digital_objects
            : [];

        // Get displays (from current context only)
        // Support both new (nested) and old (root-level) formats for backward compatibility
        const displays = Array.isArray(sim.displays)
            ? sim.displays
            : (Array.isArray(simulation.displays) ? simulation.displays : []);

        // Get display elements from all displays (from current context only)
        const displayElements = [];
        if (Array.isArray(displays)) {
            displays.forEach(display => {
                if (display && Array.isArray(display.rectangles)) {
                    display.rectangles.forEach(element => {
                        if (element && typeof element === 'object') {
                            displayElements.push({
                                ...element,
                                display_id: display.id,
                                display_name: display.name
                            });
                        }
                    });
                }
            });
        }

        // Get time range info
        const config = sim.config || {};
        const startTime = (typeof config.start_time === 'string' && config.start_time) ? config.start_time : "06:00";
        const endTime = (typeof config.end_time === 'string' && config.end_time) ? config.end_time : "18:00";

        return {
            locations,
            objectsByType,
            digitalLocations,
            digitalObjects,
            displays,
            displayElements,
            startTime,
            endTime,
            timeUnit: (typeof config.time_unit === 'string' && config.time_unit) ? config.time_unit : "minute"
        };
    } catch (e) {
        console.warn('Could not get timeline context:', e.message || e);
        return {
            locations: [],
            objectsByType: {},
            digitalLocations: [],
            digitalObjects: [],
            displays: [],
            displayElements: [],
            startTime: "06:00",
            endTime: "18:00",
            timeUnit: "minute"
        };
    }
}

// Get next available ID for object type
function getNextAvailableId(objectType, existingObjects) {
    // Input validation
    if (!objectType || typeof objectType !== 'string') {
        console.warn('Invalid objectType provided to getNextAvailableId');
        return 'object_1';
    }

    if (!Array.isArray(existingObjects)) {
        console.warn('Invalid existingObjects array provided to getNextAvailableId');
        existingObjects = [];
    }

    // Sanitize object type (remove invalid characters)
    const safeObjectType = objectType.replace(/[^a-zA-Z0-9_-]/g, '') || 'object';

    let counter = 1;
    let candidateId = `${safeObjectType}_${counter}`;

    // Safety limit to prevent infinite loops
    const maxIterations = 10000;
    let iterations = 0;

    while (existingObjects.some(obj => obj && obj.id === candidateId) && iterations < maxIterations) {
        counter++;
        candidateId = `${safeObjectType}_${counter}`;
        iterations++;
    }

    if (iterations >= maxIterations) {
        console.warn('Reached maximum iterations in getNextAvailableId');
        // Fallback to timestamp-based ID
        return `${safeObjectType}_${Date.now()}`;
    }

    return candidateId;
}

// Non-blocking progress indicator - doesn't prevent user interaction
function showProgressIndicator(message = 'Processing...') {
    try {
        // Validate and sanitize message
        const safeMessage = (message && typeof message === 'string')
            ? message.trim()
            : 'Processing...';

        // Create or update existing indicator
        let indicator = document.getElementById('uaw-progress-indicator');

        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'uaw-progress-indicator';
            indicator.style.cssText = `
                position: fixed;
                bottom: 20px;
                right: 20px;
                background: var(--primary-color, #4a90e2);
                color: white;
                padding: 12px 20px;
                border-radius: 8px;
                font-size: 14px;
                font-weight: 500;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
                z-index: 9999;
                display: flex;
                align-items: center;
                gap: 10px;
                pointer-events: none;
                opacity: 0;
                transition: opacity 0.2s ease-in-out;
            `;

            // Add spinner
            const spinner = document.createElement('div');
            spinner.className = 'progress-spinner';
            spinner.style.cssText = `
                width: 16px;
                height: 16px;
                border: 2px solid rgba(255, 255, 255, 0.3);
                border-top-color: white;
                border-radius: 50%;
                animation: spin 0.8s linear infinite;
            `;
            indicator.appendChild(spinner);

            // Add message span
            const messageSpan = document.createElement('span');
            messageSpan.className = 'progress-message';
            indicator.appendChild(messageSpan);

            // Add CSS animation if not already present
            if (!document.getElementById('uaw-progress-styles')) {
                const style = document.createElement('style');
                style.id = 'uaw-progress-styles';
                style.textContent = `
                    @keyframes spin {
                        to { transform: rotate(360deg); }
                    }
                `;
                document.head.appendChild(style);
            }

            // Ensure document.body exists
            if (!document.body) {
                console.warn('document.body not available for progress indicator');
                return;
            }

            document.body.appendChild(indicator);

            // Trigger reflow to enable transition
            void indicator.offsetHeight;
        }

        // Update message
        const messageSpan = indicator.querySelector('.progress-message');
        if (messageSpan) {
            messageSpan.textContent = safeMessage;
        }

        // Show indicator
        indicator.style.opacity = '1';
    } catch (e) {
        console.warn('Error showing progress indicator:', e);
    }
}

function hideProgressIndicator() {
    try {
        const indicator = document.getElementById('uaw-progress-indicator');
        if (indicator) {
            indicator.style.opacity = '0';

            // Remove after transition completes
            setTimeout(() => {
                try {
                    if (indicator && indicator.parentNode) {
                        indicator.parentNode.removeChild(indicator);
                    }
                } catch (e) {
                    console.warn('Error removing progress indicator:', e);
                }
            }, 200);
        }
    } catch (e) {
        console.warn('Error hiding progress indicator:', e);
    }
}
