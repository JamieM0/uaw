class SimulationPlayer {
    constructor(simulationData) {
        this.simData = simulationData;
        this.playheadTime = simulationData.start_time_minutes || 0;
        this.isPlaying = false;
        this.playbackSpeed = 1;
        this.animationFrameId = null;
        this.hasPropertyChanges = false;
        this.isUpdatingEditor = false;
        this.isScrubbing = false;
        this.trackedEventListeners = [];
        this.currentObjectStates = new Map();
        this.sortedTasks = [...(simulationData.tasks || [])].sort((a, b) => a.start_minutes - b.start_minutes);
        this.playbackModel = simulationData._workspec_document?.simulation?.schema_version === '2.2'
            ? null
            : window.WorkSpecPlaybackState?.createPlaybackModel?.(simulationData);

        // Cache for optimized state calculations
        this.lastStateCalculationTime = -1;
        this.stateCalculationThreshold = 0.5; // Only recalculate if moved > 0.5 minutes
        this.lastStateRefreshTimestamp = 0;
        this.lastStateBoundaryIndex = -1;
        this.taskTracks = [];
        this.playheads = [];

        this.ui = {
            playPauseBtn: document.getElementById('player-play-pause-btn'),
            speedSelect: document.getElementById('player-speed-select'),
            currentTimeDisplay: document.getElementById('player-current-time'),
            timeMarkers: document.querySelector('.timeline-time-markers'),
            liveTimeSpans: document.querySelectorAll('.live-time'),
            livePanels: this.findLivePanels(),
        };

        this.init();
        window.workSpecTimeController?.attachPlayer?.(this);
    }

    destroy() {
        this.isPlaying = false;
        window.simulationPlayerActive = false;
        cancelAnimationFrame(this.animationFrameId);
        this.animationFrameId = null;

        this.trackedEventListeners.forEach(({ element, event, handler }) => {
            element.removeEventListener(event, handler);
        });
        this.trackedEventListeners = [];
        window.workSpecTimeController?.detachPlayer?.(this);

        if (this.ui.playPauseBtn) {
            this.ui.playPauseBtn.removeEventListener('click', () => this.togglePlay());
        }
        if (this.ui.speedSelect) {
            this.ui.speedSelect.removeEventListener('change', () => this.setSpeed());
        }
        if (this.ui.playPauseBtn) {
            this.ui.playPauseBtn.innerHTML = '<span class="player-control-icon" aria-hidden="true">▶</span><span class="player-control-label">Play</span>';
            this.ui.playPauseBtn.setAttribute('aria-label', 'Play or pause simulation');
        }
    }

    trackEventListener(element, event, handler) {
        element.addEventListener(event, handler);
        this.trackedEventListeners.push({ element, event, handler });
    }

    findLivePanels() {
        const panels = {};
        document.querySelectorAll('[id^="live-"][id$="-panel"]').forEach(panel => {
            const match = panel.id.match(/^live-(.+)-panel$/);
            if (match) {
                const objectType = match[1];
                const resourceGrid = panel.querySelector('.resource-grid');
                if (resourceGrid) {
                    panels[objectType] = resourceGrid;
                }
            }
        });
        return panels;
    }

    init() {
        if (this.ui.playPauseBtn) {
            this.trackEventListener(this.ui.playPauseBtn, 'click', () => this.togglePlay());
        }
        if (this.ui.speedSelect) {
            this.trackEventListener(this.ui.speedSelect, 'change', (e) => this.setSpeed(e.target.value));
        }
        this.initScrubbing();
        this.update(this.playheadTime);

        // Initialize spacebar functionality globally (only once)
        SimulationPlayer.initGlobalSpacebarPlayPause();
    }

    static initGlobalSpacebarPlayPause() {
        // Prevent multiple initializations
        if (SimulationPlayer.spacebarInitialized) {
            return;
        }
        SimulationPlayer.spacebarInitialized = true;
        
        let spacebarPressed = false;
        
        // Add global keydown listener for spacebar play/pause
        document.addEventListener('keydown', (e) => {
            // Only trigger on spacebar (key code 32 or ' ')
            if (e.code !== 'Space' && e.key !== ' ') {
                return;
            }
            
            // Prevent multiple triggers from key repeat
            if (spacebarPressed) {
                e.preventDefault();
                return;
            }
            spacebarPressed = true;
            
            // Don't trigger if user is typing in input fields
            const activeElement = document.activeElement;
            if (activeElement && (
                activeElement.tagName === 'INPUT' || 
                activeElement.tagName === 'TEXTAREA' || 
                activeElement.contentEditable === 'true' ||
                activeElement.closest('.monaco-editor') // Monaco editor
            )) {
                spacebarPressed = false; // Reset flag
                return;
            }
            
            // Playback is application-wide. Canvas and editor controls still keep
            // their normal spacebar behaviour via the input checks above.
            const playbackAvailable = document.querySelector('.playback-controls-group')?.offsetParent !== null;

            if (playbackAvailable) {
                e.preventDefault(); // Prevent page scroll
                
                // Find the current player instance and call togglePlay on it
                if (window.player && typeof window.player.togglePlay === 'function') {
                    window.player.togglePlay();
                }
            }
            
            spacebarPressed = false; // Reset flag after processing
        });
        
        // Reset flag on keyup to handle key repeat properly
        document.addEventListener('keyup', (e) => {
            if (e.code === 'Space' || e.key === ' ') {
                spacebarPressed = false;
            }
        });
    }

    formatTime(minutes) {
        const safeMinutes = (typeof minutes === 'number' && Number.isFinite(minutes)) ? minutes : 0;
        const framed = window.currentWorkSpecTimeFrame?.dayTime?.(safeMinutes);
        if (framed) return framed.day > 1 ? `Day ${framed.day} ${framed.time}` : framed.time;
        const day = Math.floor(safeMinutes / 1440) + 1;
        const minutesInDay = ((safeMinutes % 1440) + 1440) % 1440;
        const h = Math.floor(minutesInDay / 60);
        const m = Math.floor(minutesInDay % 60);
        const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        return day > 1 ? `Day ${day} ${time}` : time;
    }

    togglePlay() {
        if (window.__uawPlaybackBlocked) {
            this.isPlaying = false;
            this.update(0, { force: true });
            return;
        }
        this.isPlaying = !this.isPlaying;
        
        // CRITICAL FIX: Set global flag to prevent renderSimulation during playback
        window.simulationPlayerActive = this.isPlaying;
        
        if (this.ui.playPauseBtn) {
            this.ui.playPauseBtn.innerHTML = this.isPlaying
                ? '<span class="player-control-icon" aria-hidden="true">⏸</span><span class="player-control-label">Pause</span>'
                : '<span class="player-control-icon" aria-hidden="true">▶</span><span class="player-control-label">Play</span>';
            this.ui.playPauseBtn.setAttribute('aria-label', this.isPlaying ? 'Pause simulation' : 'Play simulation');
        }

        if (this.isPlaying) {
            const firstTaskStart = (this.simData.tasks || [])
                .map(task => Number(task.start_minutes))
                .filter(Number.isFinite)
                .reduce((earliest, start) => Math.min(earliest, start), this.simData.start_time_minutes);
            // Restart only after reaching the end. Pausing and resuming must
            // preserve the application's one selected moment.
            if (this.playheadTime >= this.simData.end_time_minutes || this.playheadTime < firstTaskStart) {
                this.update(firstTaskStart);
            }

            // Initialize lastFrameTime immediately before starting the loop.
            this.lastFrameTime = performance.now();
            this.animationFrameId = requestAnimationFrame((t) => this.gameLoop(t));
        } else {
            cancelAnimationFrame(this.animationFrameId);
            // Bring the panels and title clock level with the playhead on pause.
            try { this.update(this.playheadTime, { force: true }); }
            catch (error) { console.error('Playback update failed:', error); }
        }

    }

    setSpeed(speed) {
        this.playbackSpeed = Number(speed);
    }

    gameLoop(timestamp) {
        if (!this.isPlaying) return;

        const deltaTime = (timestamp - this.lastFrameTime) / 1000; // time in seconds
        this.lastFrameTime = timestamp;

        // Calendar scale only changes navigation granularity. Playback speed is
        // controlled exclusively by the base rate and the visible speed selector.
        const minutesPerSecond = window.workSpecTimeController?.getMinutesPerSecond?.() || 5;
        let timeIncrement = deltaTime * minutesPerSecond * this.playbackSpeed;
        
        let newTime = this.playheadTime + timeIncrement;

        if (newTime >= this.simData.end_time_minutes) {
            newTime = this.simData.end_time_minutes;
            this.togglePlay(); // Stop playback at the end
        }

        try {
            this.update(newTime, { force: newTime >= this.simData.end_time_minutes });
        } catch (error) {
            // A failed frame must not stop playback from scheduling the next one.
            console.error('Playback frame failed:', error);
        }

        if (this.isPlaying) {
            this.animationFrameId = requestAnimationFrame((t) => this.gameLoop(t));
        }
    }

    update(timeInMinutes, options = {}) {
        if (window.__uawPlaybackBlocked) timeInMinutes = 0;
        this.playheadTime = timeInMinutes;

        // 1. Update Playhead Position (always fast, no optimization needed)
        const percentage = (this.playheadTime - this.simData.start_time_minutes) / this.simData.total_duration_minutes;

        // Create playheads if they don't exist or track count changed, otherwise just reposition them
        if (!this.taskTracks.length || this.taskTracks.some(track => !track.isConnected)) {
            this.taskTracks = Array.from(document.querySelectorAll('.task-track'));
        }
        let existingPlayheads = this.playheads.filter(playhead => playhead.isConnected);
        const taskTracks = this.taskTracks;
        let playheadsChanged = false;

        if (existingPlayheads.length === 0 || existingPlayheads.length !== taskTracks.length) {
            playheadsChanged = true;
            // Remove any existing playheads before creating new ones
            existingPlayheads.forEach(el => el.remove());

            // Create playheads for each task track
            taskTracks.forEach(track => {
                const playheadClone = document.createElement('div');
                playheadClone.className = 'timeline-playhead';
                playheadClone.style.cssText = `
                    position: absolute;
                    left: ${percentage * 100}%;
                    top: 0;
                    bottom: 0;
                    width: 2px;
                    background: #FF0000;
                    z-index: 1000;
                    pointer-events: all;
                    box-shadow: 0 0 4px rgba(255, 0, 0, 0.5);
                    cursor: ew-resize;
                `;
                track.appendChild(playheadClone);
            });
            existingPlayheads = Array.from(document.querySelectorAll('.timeline-playhead'));
            this.playheads = existingPlayheads;
        } else {
            // Just reposition existing playheads
            existingPlayheads.forEach(playhead => {
                playhead.style.left = `${percentage * 100}%`;
            });
        }

        // Only attach scrubbing handlers if we're not currently scrubbing
        // This prevents duplicate playheads during drag operations
        if (playheadsChanged && this.attachScrubbing && !this.isScrubbing) {
            this.attachScrubbing();
        }

        // 2. Update Time Displays (always fast)
        if (window.workSpecTimeController?.model) {
            window.workSpecTimeController.setTime(this.playheadTime, { source: 'player', ...options });
        } else {
            const formattedTime = this.formatTime(this.playheadTime);
            if (this.ui.currentTimeDisplay) this.ui.currentTimeDisplay.textContent = formattedTime;
            if (this.ui.liveTimeSpans) this.ui.liveTimeSpans.forEach(span => span.textContent = formattedTime);
        }

        // Keep the visual timeline legible as a player: past, current and future
        // tasks should be obvious without opening a detail panel.
        if (!window.workSpecTimeController?.model) {
            taskTracks.forEach(track => {
                track.querySelectorAll('.task-block').forEach(taskBlock => {
                    const start = Number(taskBlock.dataset.startMinutes);
                    const duration = Number(taskBlock.dataset.duration);
                    const end = start + duration;
                    const active = Number.isFinite(start) && Number.isFinite(end) && this.playheadTime >= start && this.playheadTime < end;
                    const completed = Number.isFinite(end) && this.playheadTime >= end;
                    taskBlock.classList.toggle('active', active);
                    taskBlock.classList.toggle('completed', completed);
                    taskBlock.setAttribute('aria-current', active ? 'step' : 'false');
                });
            });
        }

        // 3-5. Optimize expensive state calculations - only recalculate if significant movement
        const timeDelta = Math.abs(this.playheadTime - this.lastStateCalculationTime);
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const boundaryIndex = window.workSpecTimeController?.getBoundaryIndex?.(this.playheadTime) ?? -1;
        const boundaryChanged = boundaryIndex !== this.lastStateBoundaryIndex;
        const refreshIntervalElapsed = (now - this.lastStateRefreshTimestamp) >= 80;
        const shouldRecalculateStates = (
            this.lastStateCalculationTime === -1 || // First run
            options.force === true ||
            !this.isPlaying || // Direct click/scrub while paused
            boundaryChanged || // Task boundary crossed
            (refreshIntervalElapsed && (this.isPlaying || timeDelta >= this.stateCalculationThreshold))
        );

        if (shouldRecalculateStates) {
            // 3. Calculate live object states (including created/deleted objects)
            this.updateLiveObjectState();

            // 4. Calculate and Render Live States
            this.updateAllObjectStates();
            window.workSpecTimeController?.applyTemporalState?.();

            // Cache this calculation time
            this.lastStateCalculationTime = this.playheadTime;
            this.lastStateRefreshTimestamp = now;
            this.lastStateBoundaryIndex = boundaryIndex;
        }

    }

    updateLiveObjectState() {
        if (this.simData._workspec_document?.simulation?.schema_version === '2.2' && window.WorkSpecRuntime?.snapshotRunAt) {
            // Reuse the run the timeline already computed. Re-running the
            // project on every refresh frame made playback slow, and threw
            // once the playhead passed the end of the resolved run.
            const run = this.simData._workspec_run || window.WorkSpecStudioRun?.get?.(
                this.simData._workspec_document,
                this.simData._workspec_changes || '',
                this.simData._workspec_generator || '',
                { seed: this.simData._workspec_seed ?? 1 }
            );
            const resolved = window.WorkSpecStudioRun?.snapshot?.(run, this.playheadTime + (this.simData._workspec_frame_offset || 0));
            if (!resolved) return;
            if (resolved.clamped && !this.reportedUnresolvedRun) {
                this.reportedUnresolvedRun = true;
                console.warn(`WorkSpec run resolved only through minute ${resolved.resolvedThrough}; later times show the last resolved state.`);
                window.dispatchEvent(new CustomEvent('uaw:run-unresolved', { detail: { resolvedThrough: resolved.resolvedThrough } }));
            }
            const snapshot = resolved.state;
            const initial = this.simData._workspec_document.simulation.world?.objects || [];
            const initialIds = new Set(initial.map(object => object.id));
            const objects = Object.values(snapshot.objects || {});
            this.worldSnapshot = { runtime: true };
            this.liveObjects = { created: [], deleted: [] };
            objects.forEach(object => {
                if (!Array.isArray(this.liveObjects[object.type])) this.liveObjects[object.type] = [];
                this.liveObjects[object.type].push(object);
                if (!initialIds.has(object.id)) this.liveObjects.created.push(object);
            });
            initial.forEach(object => {
                if (!snapshot.objects?.[object.id]) this.liveObjects.deleted.push(object);
            });
            this.liveObjectMap = new Map(objects.map(object => [object.id, object]));
            return;
        }
        this.worldSnapshot = window.WorkSpecPlaybackState?.resolveWorldStateAtTime?.(this.playbackModel, this.playheadTime);
        if (!this.worldSnapshot) return;
        this.liveObjects = {
            ...this.worldSnapshot.objectsByType,
            created: this.worldSnapshot.created.map(entry => entry.object),
            deleted: this.worldSnapshot.deleted.map(entry => ({
                ...entry.object,
                deletedAt: entry.time,
                deletedBy: entry.taskId
            }))
        };
        this.liveObjectMap = this.worldSnapshot.objectsById;
    }

    updateAllObjectStates() {
        this.currentObjectStates.clear();
        Object.entries(this.ui.livePanels).forEach(([objectType, panel]) => {
            this.updateObjectTypeState(objectType, panel);
        });
    }

    updateObjectTypeState(objectType, panel) {
        if (!panel) return;

        const liveObjects = this.worldSnapshot
            ? (this.liveObjects?.[objectType] || [])
            : (this.simData[objectType] || []);
        
        // All object types now use the generic handler for full flexibility
        this.updateGenericObjectTypeState(objectType, panel, liveObjects);
    }


    updateGenericObjectTypeState(objectType, panel, liveObjects) {
        const states = {};
        const propertyOverrides = {};
        const stocks = {};
        
        liveObjects.forEach(obj => { 
            states[obj.id] = typeof obj.properties?.state === 'string' ? obj.properties.state : '';
            propertyOverrides[obj.id] = { ...obj.properties, emoji: obj.emoji, location: obj.location };
            if (obj.properties?.quantity !== undefined) {
                stocks[obj.id] = obj.properties.quantity;
            }
        });

        // Quantities are counts of discrete things in almost every model;
        // "2.00 trays" reads like a measurement rather than a count.
        const formatQuantity = (value) => Number.isFinite(value)
            ? (Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100))
            : '—';

        // Sort objects chronologically by their creation time, then by their id
        const sortedObjects = [...liveObjects].sort((a, b) => {
            const aCreated = this.liveObjects?.created?.find(obj => obj.id === a.id);
            const bCreated = this.liveObjects?.created?.find(obj => obj.id === b.id);
            const aTime = aCreated?.createdAt || 0;
            const bTime = bCreated?.createdAt || 0;
            if (aTime !== bTime) return aTime - bTime;
            return a.id.localeCompare(b.id);
        });

        Object.entries(states).forEach(([objectId, state]) => {
            this.currentObjectStates.set(objectId, state);
        });

        panel.innerHTML = sortedObjects.map(item => {
            const isCreated = this.liveObjects?.created?.find(obj => obj.id === item.id);
            const createdClass = isCreated ? 'created-object' : '';
            const createdTitle = isCreated ? `Created by ${isCreated.createdBy}` : '';
            
            // Apply property overrides from interactions
            const emojiValue = propertyOverrides[item.id]?.emoji ?? item.emoji ?? item.properties?.emoji;
            const currentEmoji = typeof emojiValue === 'string' ? emojiValue.trim() : '';
            const emojiMarkup = currentEmoji ? `<div class="resource-emoji">${currentEmoji}</div>` : '';
            
            // Handle different display formats based on indicator_property
            let stateDisplay;
            const indicatorProperty = item.indicator_property || item.properties?.indicator_property;
            const quantityText = stocks[item.id] !== undefined
                ? `${formatQuantity(stocks[item.id])}${item.properties?.unit ? ` ${item.properties.unit}` : ''}`
                : '';
            
            if (indicatorProperty) {
                if (Array.isArray(indicatorProperty)) {
                    // Multiple properties to display
                    stateDisplay = indicatorProperty.map(prop => {
                        if (prop === 'quantity' && stocks[item.id] !== undefined) {
                            return quantityText;
                        } else if (prop === 'state') {
                            return states[item.id];
                        } else if (propertyOverrides[item.id]?.[prop] !== undefined) {
                            return String(propertyOverrides[item.id][prop]);
                        } else {
                            return item.properties?.[prop] ?? '';
                        }
                    }).filter(val => val !== undefined && val !== null && val !== '').join(' • ');
                } else {
                    // Single property to display
                    if (indicatorProperty === 'quantity' && stocks[item.id] !== undefined) {
                        stateDisplay = quantityText;
                    } else if (indicatorProperty === 'state') {
                        stateDisplay = states[item.id];
                    } else if (propertyOverrides[item.id]?.[indicatorProperty] !== undefined) {
                        stateDisplay = String(propertyOverrides[item.id][indicatorProperty]);
                    } else {
                        stateDisplay = String(item.properties?.[indicatorProperty] ?? '');
                    }
                }
            } else {
                // An object can carry both a lifecycle state and a quantity
                // (for example packaged trays: "wrapped… · 2 trays"). Hiding the
                // state behind the stock count hides the process story.
                stateDisplay = [states[item.id], quantityText]
                    .filter(part => part !== '')
                    .join(' · ');
            }

            // The resolved tooltip is the one place every observable property
            // is inspectable during playback (temperature, results, release
            // status, ...), so keep it current with the rendered state.
            const resolvedProperties = propertyOverrides[item.id] || {};
            const tooltipLines = [
                item.name || item.id,
                `Location: ${resolvedProperties.location ?? item.location ?? '—'}`,
                ...Object.entries(resolvedProperties)
                    .filter(([key, value]) => key !== 'emoji' && key !== 'location' && value !== undefined && value !== null && typeof value !== 'object')
                    .map(([key, value]) => `${key}: ${String(value)}`)
            ];
            if (isCreated) tooltipLines.splice(1, 0, createdTitle);
            const tooltipText = tooltipLines.join('\n')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/"/g, '&quot;');
            
            return `
            <div class="resource-item ${createdClass}" title="${tooltipText}" data-object-id="${item.id}" style="cursor: pointer;">
                ${emojiMarkup}
                <div class="resource-info">
                    <div class="resource-name">${item.name || item.id}${isCreated ? ' ✨' : ''}</div>
                    <div class="resource-state ${stocks[item.id] !== undefined ? 'available' : states[item.id]}">${stateDisplay}</div>
                </div>
            </div>
            `;
        }).join("");
        
        // Add click event listeners to generic object items
        panel.querySelectorAll('.resource-item[data-object-id]').forEach(item => {
            item.addEventListener('click', () => {
                const objectId = item.dataset.objectId;
                if (window.handleObjectClick && typeof window.handleObjectClick === 'function') {
                    window.handleObjectClick(objectId, this.playheadTime);
                }
            });
        });
    }

    initScrubbing() {
        let currentScrubTrack = null;
        let rafId = null; // RequestAnimationFrame ID for throttling
        let pendingUpdate = null; // Store pending update data

        const onScrub = (e) => {
            if (!this.isScrubbing || !currentScrubTrack) return;

            // Calculate new time but don't update immediately
            const rect = currentScrubTrack.getBoundingClientRect();
            const percentage = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            const newTime = this.simData.start_time_minutes + (percentage * this.simData.total_duration_minutes);

            // Store pending update
            pendingUpdate = newTime;

            // Only schedule update if one isn't already pending
            if (!rafId) {
                rafId = requestAnimationFrame(() => {
                    if (pendingUpdate !== null) {
                        this.update(pendingUpdate);
                        pendingUpdate = null;
                    }
                    rafId = null; // Clear ID so next mousemove can schedule
                });
            }
        };

        const startScrubbing = (e, track) => {
            this.isScrubbing = true;
            currentScrubTrack = track;

            // CRITICAL FIX: Set global flag to prevent renderSimulation during scrubbing
            window.simulationPlayerActive = true;

            if (this.isPlaying) this.togglePlay();
            onScrub(e);

            document.addEventListener('mousemove', onScrub);
            document.addEventListener('mouseup', () => {
                this.isScrubbing = false;
                currentScrubTrack = null;

                // Cancel any pending RAF
                if (rafId) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }

                // CRITICAL FIX: Clear global flag when scrubbing ends
                window.simulationPlayerActive = false;

                document.removeEventListener('mousemove', onScrub);
            }, { once: true });
        };

        // Add scrubbing to all existing task tracks
        this.attachScrubbing = () => {
            document.querySelectorAll('.task-track').forEach(track => {
                // Remove existing listeners to prevent duplicates
                track.removeEventListener('mousedown', track._scrubHandler);

                // Create and store the handler - only respond to left-clicks on track background
                track._scrubHandler = (e) => {
                    if (e.button === 0 && !e.target.closest('.task-block')) { // Only left-click on background
                        startScrubbing(e, track);
                    }
                };
                track.addEventListener('mousedown', track._scrubHandler);

                // Also make playheads draggable
                const playhead = track.querySelector('.timeline-playhead');
                if (playhead) {
                    playhead.removeEventListener('mousedown', playhead._scrubHandler);
                    playhead._scrubHandler = (e) => {
                        if (e.button === 0) { // Only left-click
                            e.stopPropagation(); // Prevent event bubbling
                            startScrubbing(e, track);
                        }
                    };
                    playhead.addEventListener('mousedown', playhead._scrubHandler);
                    playhead.style.pointerEvents = 'all'; // Make sure playhead is clickable
                }
            });
        };

        // Initial attachment
        this.attachScrubbing();
    }
}
