class SpaceEditor extends CanvasEditorBase {
    constructor(canvasEl, propsPanelEl, editor) {
        super();
        this.worldClassName = 'space-world';
        this.itemSelector = '.location-rect';
        this.panningBodyClass = 'space-editor-panning';
        this.minItemSize = 5;
        this.wheelBaseSpeed = 0.02;
        this.resizeLabelBackground = 'rgba(59, 130, 246, 0.9)';
        this.resizeSnapMovesOnlyDraggedEdge = true;

        this.pixelsPerMeter = 20;
        this.locations = [];
        this.pendingSyncNeeded = false;
        this.isDayTypeMode = false; // Track if we're editing day_type locations
        this.currentDayTypeName = null; // Store the day_type name when in day_type mode

        // Layer management
        this.activeLayer = 'all';
        this.availableLayers = new Set();

        this.mount(canvasEl, propsPanelEl, editor);
        this.init();
        this.watchEditorChanges();
    }

    // Positions and sizes are read back as whole pixels on this canvas
    parsePx(value) {
        return parseInt(value);
    }

    // A JSON edit reloads the layout; loadLayout renders the properties panel itself
    reloadAfterEditorChange() {
        this.loadFromSimulation();
    }

    loadFromSimulation() {
        if (!this.monacoEditor) return;

        try {
            const jsonText = this.monacoEditor.getValue();
            const simulation = JSON.parse(stripJsonComments(jsonText));

            // Check if we're editing a day_type (multi-period context)
            const isEditingDayType = !!window.activeDayTypeEditor;

            if (isEditingDayType && simulation.simulation) {
                // Get the current day_type name from the multi-period view controller
                const viewController = window.multiPeriodViewController;
                const dayTypeName = viewController ? viewController.currentDayType : null;

                if (dayTypeName && simulation.simulation.day_types && simulation.simulation.day_types[dayTypeName]) {
                    const dayTypeData = simulation.simulation.day_types[dayTypeName];

                    // Transform day_type locations to Space Editor format
                    const layoutData = this.transformDayTypeLocationsToLayout(dayTypeData);
                    if (layoutData) {
                        // Mark that we're in day_type editing mode and store the day type name
                        this.isDayTypeMode = true;
                        this.currentDayTypeName = dayTypeName;
                        this.loadLayout(layoutData, false);
                        return;
                    }
                }
            }

            // Standard single-day or global layout loading
            this.isDayTypeMode = false;
            this.currentDayTypeName = null;
            if (simulation.simulation) {
                const layoutData =
                    simulation.simulation.world?.layout ||
                    simulation.simulation.layout;
                if (layoutData) {
                    this.loadLayout(layoutData, false);
                }
            }
        } catch (e) {
            console.warn("SPACE-EDITOR: Could not parse JSON for space layout", e);
        }
    }

    /**
     * Transform day_type locations array to Space Editor layout format
     * Day_types use: locations: [{ id, name, emoji, position: {x, y, z}, width?, height? }]
     * Space Editor expects: layout: { locations: [{ id, name, shape: {type, x, y, width, height, depth}, layer?, ... }] }
     */
    transformDayTypeLocationsToLayout(dayTypeData) {
        const dayTypeLocations = dayTypeData.locations || [];

        if (!dayTypeLocations || dayTypeLocations.length === 0) {
            return null;
        }

        // Transform each location from day_type format to Space Editor format
        const transformedLocations = dayTypeLocations.map(loc => {
            // Day_type locations may have:
            // - position: {x, y, z} (in meters, relative positioning)
            // - width, height (optional, in meters)
            // - emoji (visual identifier)
            // - name

            return {
                id: loc.id,
                name: loc.name || loc.id,
                shape: {
                    type: 'rect',
                    x: (loc.position?.x || 0) * this.pixelsPerMeter,
                    y: (loc.position?.z || 0) * this.pixelsPerMeter, // Z maps to Y in 2D view
                    width: (loc.width || 5) * this.pixelsPerMeter,    // Default 5m if not specified
                    height: (loc.height || 3) * this.pixelsPerMeter,  // Default 3m if not specified
                    depth: (loc.position?.y || 2.5) * this.pixelsPerMeter  // Y is vertical height
                },
                layer: loc.layer || "ground",
                emoji: loc.emoji,
                // Preserve any other properties
                ...Object.fromEntries(
                    Object.entries(loc).filter(([key]) =>
                        !['id', 'name', 'position', 'width', 'height', 'emoji', 'layer'].includes(key)
                    )
                )
            };
        });

        return {
            meta: {
                units: 'meters',
                pixels_per_unit: this.pixelsPerMeter
            },
            locations: transformedLocations
        };
    }

    /**
     * Transform Space Editor locations back to day_type locations format
     */
    transformLayoutToDayTypeLocations(locations) {
        return locations.map(loc => {
            return {
                id: loc.id,
                name: loc.name || loc.id,
                emoji: loc.emoji || "📍",
                position: {
                    x: loc.shape.x / this.pixelsPerMeter,
                    y: (loc.shape.elevation ?? loc.shape.depth ?? 0) / this.pixelsPerMeter,  // Vertical position
                    z: loc.shape.y / this.pixelsPerMeter       // Z maps to Y in 2D view
                },
                width: loc.shape.width / this.pixelsPerMeter,
                height: loc.shape.height / this.pixelsPerMeter,
                layer: loc.layer,
                // Preserve any other properties
                ...Object.fromEntries(
                    Object.entries(loc).filter(([key]) =>
                        !['id', 'name', 'shape', 'emoji', 'layer'].includes(key)
                    )
                )
            };
        });
    }

    init() {
        document.getElementById('add-location-btn').addEventListener('click', () => this.enterDrawingMode());

        this.bindCanvasEvents();
        document.addEventListener('contextmenu', this.onContextMenu.bind(this));

        this.bindZoomButtons('zoom-in-btn', 'zoom-out-btn', 'zoom-fit-btn');

        // Initialize zoom button states
        this.updateZoomButtonStates();

        // Layer filtering
        const layerFilter = document.getElementById('layer-filter');
        if (layerFilter) {
            layerFilter.addEventListener('change', (e) => {
                this.activeLayer = e.target.value;
                this.applyLayerFilter();
            });
        }

        // Z (width) runs along the canvas Y axis
        this.bindSnapControls('snap-x-enabled', 'snap-z-enabled', 'snap-tolerance');
        this.bindScrollSensitivity('space-scroll-sensitivity');
    }

    nudgeSelectedRectangle(keyCode) {
        if (!this.selectedRectId) return;
        
        const loc = this.locations.find(l => l.id === this.selectedRectId);
        const rectEl = document.querySelector(`.location-rect[data-id="${this.selectedRectId}"]`);
        
        if (!loc || !rectEl) return;
        
        // Calculate nudge distance - smaller increments for precision
        // Use 1 pixel at 1x zoom, but scale with zoom level for consistency
        const nudgeDistance = Math.max(1, Math.round(5 / this.view.scale));
        
        let deltaX = 0;
        let deltaY = 0;
        
        switch(keyCode) {
            case 'ArrowUp':
                deltaY = -nudgeDistance;
                break;
            case 'ArrowDown':
                deltaY = nudgeDistance;
                break;
            case 'ArrowLeft':
                deltaX = -nudgeDistance;
                break;
            case 'ArrowRight':
                deltaX = nudgeDistance;
                break;
        }
        
        // Update location data
        loc.shape.x += deltaX;
        loc.shape.y += deltaY;
        
        // Update visual element
        rectEl.style.left = `${loc.shape.x}px`;
        rectEl.style.top = `${loc.shape.y}px`;
        
        // Update hierarchical display and JSON
        this.updateHierarchicalDisplay();
        this.updateJson();
    }

    ensureContentVisible() {
        // Public method to ensure content is visible - useful for tutorials
        if (this.locations.length > 0) {
            this.view.scale = 1;
            this.view.x = 0;
            this.view.y = 0;
            this.updateViewTransform();
            this.zoomToFit();
        }
    }

    zoomToFit() {
        if (this.locations.length === 0) return;

        const padding = 50; // 50px padding around the content
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        // A quick Space tap means "fit selection" when a location is selected,
        // and falls back to fitting the complete canvas when nothing is selected.
        const locationsToFit = this.selectedRectId
            ? this.locations.filter((location) => location.id === this.selectedRectId)
            : this.locations;

        locationsToFit.forEach(loc => {
            minX = Math.min(minX, loc.shape.x);
            minY = Math.min(minY, loc.shape.y);
            maxX = Math.max(maxX, loc.shape.x + loc.shape.width);
            maxY = Math.max(maxY, loc.shape.y + loc.shape.height);
        });

        const contentWidth = maxX - minX;
        const contentHeight = maxY - minY;
        const canvasWidth = this.canvas.clientWidth;
        const canvasHeight = this.canvas.clientHeight;

        const scaleX = canvasWidth / (contentWidth + padding * 2);
        const scaleY = canvasHeight / (contentHeight + padding * 2);
        this.view.scale = Math.min(scaleX, scaleY, this.selectedRectId ? 2.5 : 1);

        this.view.x = (canvasWidth / 2) - (contentWidth / 2 + minX) * this.view.scale;
        this.view.y = (canvasHeight / 2) - (contentHeight / 2 + minY) * this.view.scale;

        this.updateViewTransform();
        this.updateZoomButtonStates();
    }

    applyZoom() {
        this.updateViewTransform();
        this.updateZoomButtonStates();
    }

    updateZoomButtonStates() {
        const zoomInBtn = document.getElementById('zoom-in-btn');
        const zoomOutBtn = document.getElementById('zoom-out-btn');

        if (zoomInBtn) {
            zoomInBtn.disabled = this.view.scale >= 5; // Max zoom limit
        }

        if (zoomOutBtn) {
            zoomOutBtn.disabled = this.view.scale <= 0.1; // Min zoom limit
        }
    }

    handleEditorShortcut(e) {
        // Handle arrow keys for nudging selected rectangles
        if (this.selectedRectId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
            e.preventDefault();
            this.nudgeSelectedRectangle(e.code);
        }
    }

    onContextMenu(e) {
        this.cleanupDragStates();
    }

    cleanupDragStates() {
        // Reset all drag-related states and restore element transitions
        this.isDragging = false;
        this.isPreparingToDrag = false;
        this.isDrawing = false;
    this.isResizing = false;
    this.isPreparingToResize = false;
        this.view.isPanning = false;

        // Clean up canvas state
        this.canvas.classList.remove('is-dragging');
        this.canvas.style.cursor = 'default';
        document.body.classList.remove('space-editor-panning');

        // Restore transitions on all elements
        document.querySelectorAll('.location-rect').forEach(el => {
            el.classList.add('enable-transitions');
            el.classList.remove('dragging', 'colliding');
        });

        // Clear active element reference
        this.activeRectEl = null;
    this.hideResizeLabel();

        // Re-enable animations
        this.enableAnimations('context-menu-cleanup');
        this.enableAnimations('dragging');
        this.enableAnimations('canvas-pan');
        this.enableAnimations('space-key-pan');
    }

    loadLayout(layoutData, forceZoomToFit = false) {
        const wasDrawing = this.isDrawing;

        if (!layoutData || !layoutData.locations) {
            console.warn("SPACE-EDITOR: loadLayout called with invalid or empty layoutData. Canvas will be blank.");
            this.locations = [];
            this.canvas.innerHTML = ''; // Clear canvas if no layout
            this.createWorld();
            this.updateViewTransform(); // Reset view
            this.renderPropertiesPanel();
            return;
        }

        this.pixelsPerMeter = layoutData.meta?.pixels_per_unit || 20;

        const defaultWidthPx = this.pixelsPerMeter * 5;
        const defaultHeightPx = this.pixelsPerMeter * 3;
        const defaultDepthPx = 50;
        const locationGapPx = 20;

        const toFiniteNumber = (value, fallback) => {
            const numeric = Number(value);
            return Number.isFinite(numeric) ? numeric : fallback;
        };

        const normalizeLocation = (loc, index) => {
            const input = (loc && typeof loc === 'object') ? loc : {};
            const shapeInput = (input.shape && typeof input.shape === 'object') ? input.shape : {};
            const coordinates = (input.coordinates && typeof input.coordinates === 'object') ? input.coordinates : {};

            const fallbackWidth = toFiniteNumber(coordinates.width, defaultWidthPx);
            const fallbackHeight = toFiniteNumber(coordinates.height, defaultHeightPx);
            const gridX = (index % 4) * (fallbackWidth + locationGapPx);
            const gridY = Math.floor(index / 4) * (fallbackHeight + locationGapPx);

            const shape = {
                ...shapeInput,
                type: (typeof shapeInput.type === 'string' && shapeInput.type.trim()) ? shapeInput.type : 'rect',
                x: toFiniteNumber(shapeInput.x, toFiniteNumber(coordinates.x, gridX)),
                y: toFiniteNumber(shapeInput.y, toFiniteNumber(coordinates.z, gridY)),
                width: Math.max(1, toFiniteNumber(shapeInput.width, fallbackWidth)),
                height: Math.max(1, toFiniteNumber(shapeInput.height, fallbackHeight)),
                depth: Math.max(1, toFiniteNumber(shapeInput.depth, toFiniteNumber(coordinates.depth, defaultDepthPx))),
                elevation: toFiniteNumber(shapeInput.elevation, toFiniteNumber(coordinates.y, 0))
            };

            const id = (typeof input.id === 'string' && input.id.trim())
                ? input.id
                : `location_${index + 1}`;

            const layer = (typeof input.layer === 'string' && input.layer.trim())
                ? input.layer
                : 'ground';

            const normalized = {
                ...input,
                id,
                name: (typeof input.name === 'string' && input.name.trim()) ? input.name : id,
                shape,
                layer
            };

            if (normalized.isTransition && !Array.isArray(normalized.transitionLayers)) {
                normalized.transitionLayers = [layer];
            }

            return normalized;
        };

        this.locations = (layoutData.locations || []).map((loc, index) => normalizeLocation(loc, index));

        this.world.innerHTML = ''; // Clear only the world container
        this.locations.forEach(loc => this.createRectElement(loc));
        this.updateLayerDropdown();
        this.applyLayerFilter();
        this.updateHierarchicalDisplay();
        this.renderPropertiesPanel();
       
        if (this.locations.length > 0) {
            // Reset view and zoom to fit on initial load or when explicitly requested
            if (!this.hasInitiallyLoaded || forceZoomToFit) {
                this.view.scale = 1;
                this.view.x = 0;
                this.view.y = 0;
                this.updateViewTransform();
                this.zoomToFit();
                this.hasInitiallyLoaded = true;
            } else {
                // Just update the transform without resetting position/scale
                this.updateViewTransform();
            }
        } else {
            // Ensure transform is applied even with no locations
            this.updateViewTransform();
        }

        //Restore drawing state
        this.isDrawing = wasDrawing;
        if (this.isDrawing) {
            this.canvas.style.cursor = 'crosshair';
        }
    }

    createRectElement(loc) {
        const rectEl = document.createElement('div');
        rectEl.className = 'location-rect enable-transitions';
        rectEl.dataset.id = loc.id;

        // Display emoji if available (common in day_type locations)
        const displayText = loc.emoji
            ? `${loc.emoji} ${sanitizeHTML(loc.name || loc.id)}`
            : sanitizeHTML(loc.name || loc.id);

        rectEl.innerHTML = `<span class="location-text">${displayText}</span>`;
        rectEl.addEventListener('mousedown', (e) => this.onRectMouseDown(e, loc.id));
        
        // Apply 3D transformation
        this.apply3DTransform(rectEl, loc);
        
        // Adjust text size to fit within rectangle
        this.adjustTextSize(rectEl);
        
        this.world.appendChild(rectEl);
        return rectEl;
    }

    updateLayerDropdown() {
        const layerFilter = document.getElementById('layer-filter');
        if (!layerFilter) return;

        // Collect all unique layers
        this.availableLayers.clear();
        this.locations.forEach(loc => {
            this.getVisibleLayersForLocation(loc).forEach(layer => this.availableLayers.add(layer));
        });

        // Preserve current selection
        const currentValue = layerFilter.value;
        
        // Rebuild dropdown
        layerFilter.innerHTML = '<option value="all">All Layers</option>';
        
        const sortedLayers = Array.from(this.availableLayers).sort();
        sortedLayers.forEach(layer => {
            const option = document.createElement('option');
            option.value = layer;
            option.textContent = layer;
            layerFilter.appendChild(option);
        });

        // Restore selection if it still exists
        if (Array.from(layerFilter.options).some(opt => opt.value === currentValue)) {
            layerFilter.value = currentValue;
        } else {
            layerFilter.value = 'all';
            this.activeLayer = 'all';
        }
    }

    applyLayerFilter() {
        this.locations.forEach(loc => {
            const rectEl = document.querySelector(`.location-rect[data-id="${loc.id}"]`);
            if (!rectEl) return;

            let shouldShow = false;
            
            if (this.activeLayer === 'all') {
                shouldShow = true;
            } else {
                const visibleLayers = this.getVisibleLayersForLocation(loc);
                shouldShow = visibleLayers.includes(this.activeLayer);
            }
            
            rectEl.style.display = shouldShow ? 'flex' : 'none';
        });
    }

    getVisibleLayersForLocation(loc) {
        const baseLayer = (typeof loc.layer === 'string' && loc.layer.trim()) ? loc.layer.trim() : 'ground';
        if (!loc.isTransition) return [baseLayer];

        if (Array.isArray(loc.transitionLayers)) {
            const cleaned = loc.transitionLayers
                .map(layer => (typeof layer === 'string' ? layer.trim() : ''))
                .filter(Boolean);
            if (cleaned.length > 0) return cleaned;
        }

        // Transition zones always need at least one visible layer.
        return [baseLayer];
    }

    populateParentDropdown(currentLocationId) {
        const parentSelect = document.getElementById('prop-parent');
        if (!parentSelect) return;

        const currentLocation = this.locations.find(l => l.id === currentLocationId);
        
        // Clear existing options except the first one
        parentSelect.innerHTML = '<option value="">None (Root)</option>';
        
        // Add all other locations as potential parents, excluding self and descendants
        this.locations.forEach(loc => {
            if (loc.id === currentLocationId) return; // Can't be parent of self
            if (this.isDescendantOf(currentLocationId, loc.id)) return; // Prevent circular references
            
            const option = document.createElement('option');
            option.value = loc.id;
            option.textContent = loc.name || loc.id;
            if (currentLocation && currentLocation.parentId === loc.id) {
                option.selected = true;
            }
            parentSelect.appendChild(option);
        });
    }

    isDescendantOf(ancestorId, potentialDescendantId) {
        let currentId = potentialDescendantId;
        const visited = new Set();

        while (currentId) {
            if (visited.has(currentId)) {
                console.error("Circular dependency detected in hierarchy involving ID:", currentId);
                return true; // Prevent selection to avoid deepening the cycle
            }
            visited.add(currentId);

            const location = this.locations.find(l => l.id === currentId);
            if (!location || !location.parentId) break;
            
            if (location.parentId === ancestorId) return true;
            currentId = location.parentId;
        }
        return false;
    }

    updateHierarchicalDisplay() {
        // Add visual indicators for hierarchy - connecting lines or indentation
        this.locations.forEach(loc => {
            const rectEl = document.querySelector(`.location-rect[data-id="${loc.id}"]`);
            if (!rectEl) return;
            
            // Remove existing hierarchy classes
            rectEl.classList.remove('has-parent', 'has-children');
            
            // Add hierarchy indicators
            if (loc.parentId) {
                rectEl.classList.add('has-parent');
            }
            
            const hasChildren = this.locations.some(l => l.parentId === loc.id);
            if (hasChildren) {
                rectEl.classList.add('has-children');
            }
            
            // Update z-index for hierarchy (children appear above parents)
            const hierarchyDepth = this.getHierarchyDepth(loc.id);
            const layerZIndex = this.getLayerZIndex(loc.layer || "ground");
            const baseZIndex = Math.floor((loc.shape.y + loc.shape.x) / 10) + layerZIndex * 1000;
            rectEl.style.zIndex = baseZIndex + hierarchyDepth * 10;
        });
    }

    getHierarchyDepth(locationId) {
        let depth = 0;
        let currentId = locationId;
        
        while (currentId) {
            const location = this.locations.find(l => l.id === currentId);
            if (!location || !location.parentId) break;
            
            depth++;
            currentId = location.parentId;
            
            // Prevent infinite loops
            if (depth > 10) break;
        }
        
        return depth;
    }

    getLayerZIndex(layerName) {
        // Convert string layer names to numeric z-index values for proper stacking
        // Create a sorted array of all unique layer names and use index as z-value
        const sortedLayers = Array.from(this.availableLayers).sort();
        const index = sortedLayers.indexOf(layerName);
        return index >= 0 ? index : 0;
    }

    // Resize snapping uses the tolerance as entered and whole-pixel edges, like drag snapping
    resizeSnapTolerance() {
        return this.snapSettings.tolerance;
    }

    getResizeSnapBounds(element) {
        return this.getWorldBounds(element);
    }

    populateConnectedLocations(loc) {
        const connectedDiv = document.getElementById('connected-locations-list');
        const addBtn = document.getElementById('add-connection-btn');
        
        if (!connectedDiv || !addBtn) return;
        
        // Clear existing connections
        connectedDiv.innerHTML = '';
        
        // Display current connections
        if (loc.connectedLocations) {
            loc.connectedLocations.forEach((connectionId, index) => {
                const connectedLoc = this.locations.find(l => l.id === connectionId);
                const connectionDiv = document.createElement('div');
                connectionDiv.className = 'connection-item';
                connectionDiv.innerHTML = `
                    <span>${sanitizeHTML(connectedLoc ? connectedLoc.name : connectionId)}</span>
                    <button type="button" class="remove-connection" data-index="${sanitizeHTML(index)}">×</button>
                `;
                connectedDiv.appendChild(connectionDiv);
            });
        }
        
        // Add connection button handler
        addBtn.onclick = () => {
            this.showConnectionSelector(loc);
        };
        
        // Remove connection handlers
        connectedDiv.querySelectorAll('.remove-connection').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.target.dataset.index);
                loc.connectedLocations.splice(index, 1);
                this.populateConnectedLocations(loc);
                this.updateJson();
            });
        });
    }

    showConnectionSelector(loc) {
        const availableLocations = this.locations.filter(l => 
            l.id !== loc.id && 
            !(loc.connectedLocations || []).includes(l.id)
        );
        
        if (availableLocations.length === 0) {
            alert('No available locations to connect to.');
            return;
        }
        
        const locationName = prompt(
            'Enter the name/ID of the location to connect:\n' + 
            availableLocations.map(l => `• ${l.name || l.id}`).join('\n')
        );
        
        if (locationName) {
            const targetLoc = availableLocations.find(l => 
                (l.name && l.name.toLowerCase() === locationName.toLowerCase()) ||
                l.id.toLowerCase() === locationName.toLowerCase()
            );
            
            if (targetLoc) {
                if (!loc.connectedLocations) loc.connectedLocations = [];
                loc.connectedLocations.push(targetLoc.id);
                this.populateConnectedLocations(loc);
                this.updateJson();
            } else {
                alert('Location not found.');
            }
        }
    }

    populateTransitionLayersDropdown(loc) {
        const transitionLayersContainer = document.getElementById('prop-transition-layers');
        if (!transitionLayersContainer) return;

        transitionLayersContainer.innerHTML = '';

        // Get all available layers and ensure the location's current/base layer exists as an option.
        const layerSet = new Set(this.availableLayers);
        const baseLayer = (typeof loc.layer === 'string' && loc.layer.trim()) ? loc.layer.trim() : 'ground';
        layerSet.add(baseLayer);
        const sortedLayers = Array.from(layerSet).sort();
        const selectedLayers = new Set(this.getVisibleLayersForLocation(loc));

        if (sortedLayers.length === 0) {
            transitionLayersContainer.innerHTML = '<div style="font-size: 12px; color: var(--text-light);">No layers available</div>';
            return;
        }

        sortedLayers.forEach((layer) => {
            const row = document.createElement('label');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.gap = '8px';
            row.style.marginBottom = '6px';
            row.style.fontSize = '13px';
            row.style.cursor = 'pointer';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = layer;
            checkbox.checked = selectedLayers.has(layer);
            checkbox.style.cursor = 'pointer';

            const text = document.createElement('span');
            text.textContent = layer;

            row.appendChild(checkbox);
            row.appendChild(text);
            transitionLayersContainer.appendChild(row);

            checkbox.addEventListener('change', () => {
                const checked = Array.from(
                    transitionLayersContainer.querySelectorAll('input[type="checkbox"]:checked')
                ).map((input) => input.value).filter(Boolean);

                // Never allow empty transition layer coverage.
                loc.transitionLayers = checked.length > 0 ? checked : [baseLayer];

                // If none were checked, re-check fallback in UI.
                if (checked.length === 0) {
                    const fallbackCheckbox = Array.from(
                        transitionLayersContainer.querySelectorAll('input[type="checkbox"]')
                    ).find((input) => input.value === baseLayer);
                    if (fallbackCheckbox) fallbackCheckbox.checked = true;
                }

                this.updateLayerDropdown();
                this.applyLayerFilter();
                this.updateRectElement(loc);
                this.updateJson();
            });
        });
    }
    
    updateJson() {
        try {
            this.isUpdatingJson = true;
            const fullSim = JSON.parse(stripJsonComments(this.monacoEditor.getValue()));
            if (!fullSim.simulation) fullSim.simulation = {};

            // Check if we're in day_type editing mode
            if (this.isDayTypeMode && this.currentDayTypeName) {
                // Transform locations back to day_type format and save to correct path
                if (!fullSim.simulation.day_types) fullSim.simulation.day_types = {};
                if (!fullSim.simulation.day_types[this.currentDayTypeName]) {
                    fullSim.simulation.day_types[this.currentDayTypeName] = {};
                }

                fullSim.simulation.day_types[this.currentDayTypeName].locations =
                    this.transformLayoutToDayTypeLocations(this.locations);
            } else {
                // Standard layout format
                const normalizedLayout = {
                    meta: { units: 'meters', pixels_per_unit: this.pixelsPerMeter },
                    locations: this.locations
                };

                // Canonical path used by WorkSpec v2 / timeline renderer.
                if (!fullSim.simulation.world || typeof fullSim.simulation.world !== 'object') {
                    fullSim.simulation.world = {};
                }
                fullSim.simulation.world.layout = normalizedLayout;

                // Legacy mirror used by older playground flows.
                fullSim.simulation.layout = normalizedLayout;
            }

            this.monacoEditor.setValue(JSON.stringify(fullSim, null, 2));
            setTimeout(() => { this.isUpdatingJson = false; }, 5);
        } catch(e) {
            this.isUpdatingJson = false;
            console.error("Failed to update JSON from Space Editor:", e);
        }
    }

    checkPendingSync() {
        if (
            this.pendingSyncNeeded &&
            !this.isDrawing &&
            !this.isDragging &&
            !this.isPreparingToDrag &&
            !this.view.isPanning &&
            !this.isUpdatingJson
        ) {
            this.pendingSyncNeeded = false;
            this.loadFromSimulation();
        }
    }

    onCanvasMouseDown(e) {
        // Prevent text selection and other default behaviors during interactions
        e.preventDefault();
        if (this.view.isPanning) {
            this.view.lastPan = { x: e.clientX, y: e.clientY };
            this.canvas.style.cursor = 'grabbing';
            return;
        }

        // Only allow drawing/panning on the canvas itself or the world container
        if (e.target !== this.canvas && !e.target.classList.contains('space-world')) return;

        if (this.isDrawing) {
            // The drawn rectangle becomes the new location's element, so it gets no temporary styling
            const worldCoords = this.screenToWorldCoordinates(e.clientX, e.clientY);
            this.startCoords = { x: worldCoords.x, y: worldCoords.y };

            this.activeRectEl = document.createElement('div');
            this.activeRectEl.className = 'location-rect selected';
            this.placeDrawingRect(this.activeRectEl, worldCoords.x, worldCoords.y);

            this.world.appendChild(this.activeRectEl);
        } else {
            // Start background panning when not in drawing mode
            this.startCanvasPan(e);
        }
    }
    
    onRectMouseDown(e, id) {
        // Prevent text selection and allow smooth drag initiation
        e.preventDefault();
        e.stopPropagation();


        // Immediately clear any previous states
        this.isDrawing = false;
        this.isDragging = false;
        this.isPreparingToDrag = false;
        this.canvas.classList.remove('is-dragging');

        // Clear any previous activeRectEl reference and restore its transitions
        const rectEl = e.currentTarget; // Always use the rectangle element, not inner spans
        if (this.activeRectEl && this.activeRectEl !== rectEl) {
            this.activeRectEl.classList.add('enable-transitions');
            this.activeRectEl.classList.remove('dragging');
        }

    // Avoid triggering pending synchronization during drag start; it will be checked after drag completes

        // Clear any lingering collision states
        document.querySelectorAll('.location-rect.colliding').forEach(el => {
            el.classList.remove('colliding');
        });

        // Resize near the edges, otherwise prepare for a potential drag
        this.beginItemGesture(e, rectEl);

        // Select the rectangle
        this.selectRect(id);
    }

    // A resize needs a selection to finish and, unlike on the other canvases,
    // leaves the resized rectangle as the active element.
    finishResizing() {
        if (!this.isResizing || !this.selectedRectId) return;

        this.releaseActiveItem();
        this.commitResize();
        this.resetResizeState();
    }

    commitResize() {
        const loc = this.locations.find(l => l.id === this.selectedRectId);
        if (loc) {
            const rect = this.readStyleRect(this.activeRectEl);
            loc.shape.x = rect.x;
            loc.shape.y = rect.y;
            loc.shape.width = rect.width;
            loc.shape.height = rect.height;
            this.updateRectElement(loc);
            this.updateJson();
            this.renderPropertiesPanel();
        }
    }

    // The resize label shows meters
    updateResizeLabel(widthPx, heightPx) {
        const lenM = (widthPx / this.pixelsPerMeter).toFixed(2);
        const widM = (heightPx / this.pixelsPerMeter).toFixed(2);
        this.showResizeLabel(this.activeRectEl, `${lenM} m × ${widM} m`);
    }

    // Rectangles are frozen and released through classes, for drags and resizes alike
    stopTransitionsBeforeDrag(el) {
        el.classList.remove('enable-transitions');
        // Force reflow to apply class change immediately
        el.offsetHeight;
    }

    freezeActiveItem() {
        if (this.activeRectEl) {
            this.activeRectEl.classList.remove('enable-transitions');
            this.activeRectEl.classList.add('dragging');
        }
        this.disableAnimations('dragging');
    }

    releaseActiveItem() {
        if (this.activeRectEl) {
            this.activeRectEl.classList.add('enable-transitions');
            this.activeRectEl.classList.remove('dragging');
        }
        this.enableAnimations('dragging');
    }

    markCanvasDragging() {
        this.canvas.classList.add('is-dragging');
    }

    // Topmost rectangle under the pointer: the last one in document order
    getTopElementAt(clientX, clientY) {
        const elements = Array.from(document.querySelectorAll('.location-rect'));
        for (let i = elements.length - 1; i >= 0; i--) {
            const el = elements[i];
            const rect = el.getBoundingClientRect();
            if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
                return el;
            }
        }
        return null;
    }

    dragActiveElement(e) {
        super.dragActiveElement(e);
        this.checkCollisions();
    }

    // Each pointer move does exactly one thing here, and a pressed rectangle follows
    // the pointer even before the drag threshold is passed.
    onMouseMove(e) {
        if (this.view.isPanning) {
            this.panWithPointer(e);
            return;
        }

        if (this.isDrawing && this.activeRectEl) {
            this.updateDrawingRect(e);
        } else if (this.isPreparingToResize && this.activeRectEl) {
            if (this.hasMovedPastThreshold(e)) {
                this.startResizing();
            }
        } else if (this.isResizing && this.activeRectEl) {
            this.performResize(e);
        } else if (this.isPreparingToDrag && this.activeRectEl) {
            this.dragActiveElement(e);
            if (this.hasMovedPastThreshold(e)) {
                this.startDragging();
            }
        } else if (this.isDragging && this.activeRectEl) {
            this.dragActiveElement(e);
        }

        // Hover: show resize cursor near edges when idle
        if (this.isIdle()) {
            this.updateHoverCursor(e);
        }
    }

    onMouseUp(e) {
        if (this.view.isPanning && !this.isDrawing && !this.isDragging) {
            this.endCanvasPan();
            return;
        }

        // Finalize drawing a new rectangle
        if (this.isDrawing && this.activeRectEl) {
            this.isDrawing = false;
            this.canvas.style.cursor = 'default';

            // Check for pending synchronization after drawing completes
            setTimeout(() => this.checkPendingSync(), 0);
            
            const width = parseInt(this.activeRectEl.style.width);
            const height = parseInt(this.activeRectEl.style.height);

            // Do not create a new location if the drawn rectangle is too small
            if (width < 5 || height < 5) {
                this.activeRectEl.remove();
                this.activeRectEl = null;
                return;
            }

            const newId = `location_${Date.now()}`;
            const newName = `New Location ${this.locations.length + 1}`;
            const newLocation = {
                id: newId,
                name: newName,
                shape: {
                    type: 'rect',
                    x: parseInt(this.activeRectEl.style.left),
                    y: parseInt(this.activeRectEl.style.top),
                    width: width,      // X = length (LEFT-RIGHT) 
                    height: height,    // Z = width (UP-DOWN)
                    depth: 50         // Y = height (vertical space, not rendered)
                }
            };
            this.locations.push(newLocation);
            this.activeRectEl.dataset.id = newId;
            this.activeRectEl.textContent = newName;
            this.activeRectEl.addEventListener('mousedown', (ev) => this.onRectMouseDown(ev, newId));
            
            // Adjust text size for the newly created rectangle
            this.adjustTextSize(this.activeRectEl);
            
            this.selectRect(newId);
            this.updateLayerDropdown();
            this.applyLayerFilter();
            this.updateJson();
        } 
        // Finalize dragging an existing rectangle
        else if (this.isDragging && this.activeRectEl) {
            // Commit the position using the stored drag position to prevent jumping
            const loc = this.locations.find(l => l.id === this.selectedRectId);
            if (loc) {
                loc.shape.x = this.currentDragPosition.x;
                loc.shape.y = this.currentDragPosition.y;
            }

            // Re-enable transitions after dragging
            this.releaseActiveItem();
            this.activeRectEl.classList.remove('colliding');
            // Force immediate border style update by re-applying selection class
            this.activeRectEl.classList.remove('selected');
            this.activeRectEl.classList.add('selected');

            // Use comprehensive cleanup to ensure no state corruption
            this.cleanupDragStates();

            // Check for pending synchronization after dragging completes
            setTimeout(() => this.checkPendingSync(), 0);

            // Update JSON after position is committed
            this.updateJson();
        } else if (this.isResizing && this.activeRectEl) {
            this.finishResizing();
        } else if (this.isPreparingToDrag || this.isPreparingToResize) {
            // User clicked but didn't drag - use comprehensive cleanup
            this.cleanupDragStates();
        }
    }

    itemElementSelector(id) {
        return `.location-rect[data-id="${id}"]`;
    }

    selectRect(id) {
        this.selectItem(id);
    }
    
    checkCollisions() {
        if (!this.activeRectEl) return;
        let isColliding = false;
        const activeRect = this.activeRectEl.getBoundingClientRect();
        const activeWorldRect = this.getWorldBounds(this.activeRectEl);
        
        document.querySelectorAll('.location-rect').forEach(rect => {
            if (rect === this.activeRectEl) return;
            const staticWorldRect = this.getWorldBounds(rect);
            
            // Check for overlap in world coordinates
            if (!(activeWorldRect.right <= staticWorldRect.left || 
                  activeWorldRect.left >= staticWorldRect.right || 
                  activeWorldRect.bottom <= staticWorldRect.top || 
                  activeWorldRect.top >= staticWorldRect.bottom)) {
                isColliding = true;
            }
        });
        
        this.activeRectEl.classList.toggle('colliding', isColliding);
    }

        renderPropertiesPanel() {
        if (!this.selectedRectId) {
            this.propsPanel.innerHTML = `<p class="placeholder">Select a location, or click '+ Add' to draw a new one.</p>`;
            return;
        }
        const loc = this.locations.find(l => l.id === this.selectedRectId);
        if (!loc) return;

        const lengthM = (loc.shape.width / this.pixelsPerMeter).toFixed(2);  // X = length (LEFT-RIGHT)
        const widthM = (loc.shape.height / this.pixelsPerMeter).toFixed(2);  // Z = width (UP-DOWN in 2D view)
        const heightM = ((loc.shape.depth || 50) / this.pixelsPerMeter).toFixed(2);  // Y = height (vertical space, not rendered)
        
        // Convert position pixels to meters
        const posXM = (loc.shape.x / this.pixelsPerMeter).toFixed(2);
        const posYM = ((loc.shape.elevation || 0) / this.pixelsPerMeter).toFixed(2);
        const posZM = (loc.shape.y / this.pixelsPerMeter).toFixed(2); // Z position maps to CSS top
        
        this.propsPanel.innerHTML = `
            <div class="prop-field">
                <label for="prop-name">Name</label>
                <input type="text" id="prop-name" value="${loc.name || ''}">
            </div>
            ${this.isDayTypeMode ? `
            <div class="prop-field">
                <label for="prop-emoji">Emoji</label>
                <input type="text" id="prop-emoji" value="${loc.emoji || ''}" placeholder="📍" maxlength="2">
                <small>Visual identifier for this location</small>
            </div>
            ` : ''}

            <div class="prop-section">
                <label class="section-label">Position</label>
                <div class="inline-inputs cols-3">
                    <div class="inline-input-group">
                        <label for="prop-pos-x">X</label>
                        <input type="number" id="prop-pos-x" value="${posXM}" step="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="prop-pos-y">Y</label>
                        <input type="number" id="prop-pos-y" value="${posYM}" step="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="prop-pos-z">Z</label>
                        <input type="number" id="prop-pos-z" value="${posZM}" step="0.1">
                    </div>
                </div>
            </div>
            
            <div class="prop-section">
                <label class="section-label">Dimensions (m)</label>
                <div class="inline-inputs cols-3">
                    <div class="inline-input-group">
                        <label for="prop-length">Length (X)</label>
                        <input type="number" id="prop-length" value="${lengthM}" step="0.1" min="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="prop-height">Height (Y)</label>
                        <input type="number" id="prop-height" value="${heightM}" step="0.1" min="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="prop-width">Width (Z)</label>
                        <input type="number" id="prop-width" value="${widthM}" step="0.1" min="0.1">
                    </div>
                </div>
            </div>
            <div class="prop-field" style="display: ${loc.isTransition ? 'none' : 'block'};" id="single-layer-field">
                <label for="prop-layer">Layer</label>
                <input type="text" id="prop-layer" value="${loc.layer || 'ground'}">
            </div>
            <div class="prop-field">
                <label for="prop-parent">Parent Location</label>
                <select id="prop-parent">
                    <option value="">None (Root)</option>
                </select>
            </div>
            <div class="prop-field">
                <label class="checkbox-label" for="prop-transition">
                    <input type="checkbox" id="prop-transition" ${loc.isTransition ? 'checked' : ''}> Transition Zone
                </label>
                <small>Allows occupancy of multiple locations simultaneously</small>
            </div>
            <div class="prop-field" style="display: ${loc.isTransition ? 'block' : 'none'};" id="transition-layers-field">
                <label for="prop-transition-layers">Layers</label>
                <div id="prop-transition-layers" style="max-height: 140px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 4px; padding: 6px; background: var(--bg-light);">
                    <!-- Layer checkbox options will be populated here -->
                </div>
                <small>Select one or more layers</small>
            </div>
            <div class="prop-field" style="display: ${loc.isTransition ? 'block' : 'none'};" id="connected-locations-field">
                <label for="prop-connected">Connected Locations</label>
                <div id="connected-locations-list">
                    <!-- Connected locations will be populated here -->
                </div>
                <button type="button" id="add-connection-btn" class="btn btn-sm">+ Add Connection</button>
            </div>
            <div class="prop-field">
                <label for="prop-id">ID (Auto-generated)</label>
                <input type="text" id="prop-id" value="${loc.id}" readonly>
            </div>
        `;
        
        const nameInput = document.getElementById('prop-name');
        const idInput = document.getElementById('prop-id');
        
        // Populate parent dropdown
        this.populateParentDropdown(loc.id);

        nameInput.addEventListener('input', e => {
            const newName = e.target.value;
            
            // Only update the visual label immediately, don't modify the data model yet
            const rectEl = document.querySelector(`.location-rect[data-id="${this.selectedRectId}"]`);
            if (rectEl) {
                const textSpan = rectEl.querySelector('.location-text');
                if (textSpan) {
                    textSpan.textContent = newName || loc.id; // Show text immediately or fallback to original ID
                }
                this.adjustTextSize(rectEl);
            }
        });
        
        // Update the data model and JSON only when user stops editing or presses enter
        const updateNameData = () => {
            const newName = nameInput.value;
            const newId = newName.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
            loc.name = newName;
            loc.id = newId;
            
            loc.name = newName;
            loc.id = newId;
            
            const rectEl = document.querySelector(`.location-rect[data-id="${this.selectedRectId}"]`);
            if (rectEl) {
                const textSpan = rectEl.querySelector('.location-text');
                if (textSpan) {
                    textSpan.textContent = newName || newId;
                }
                rectEl.dataset.id = newId;
                this.adjustTextSize(rectEl);
            }
            this.selectedRectId = newId;
            idInput.value = newId;
            this.updateJson();
        };
        
        nameInput.addEventListener('blur', updateNameData);
        nameInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.target.blur(); // This will trigger the blur event and updateNameData
            }
        });

        // Emoji input listener (only in day_type mode)
        if (this.isDayTypeMode) {
            const emojiInput = document.getElementById('prop-emoji');
            if (emojiInput) {
                emojiInput.addEventListener('input', e => {
                    loc.emoji = e.target.value;
                    // Update visual display immediately
                    const rectEl = document.querySelector(`.location-rect[data-id="${this.selectedRectId}"]`);
                    if (rectEl) {
                        const textSpan = rectEl.querySelector('.location-text');
                        if (textSpan) {
                            const displayText = loc.emoji
                                ? `${loc.emoji} ${loc.name || loc.id}`
                                : loc.name || loc.id;
                            textSpan.textContent = displayText;
                        }
                        this.adjustTextSize(rectEl);
                    }
                    this.updateJson();
                });
            }
        }

        // Position event listeners
        document.getElementById('prop-pos-x').addEventListener('change', e => {
            const newPosXM = parseFloat(e.target.value);
            if (!Number.isFinite(newPosXM)) return;
            loc.shape.x = newPosXM * this.pixelsPerMeter;  // X position maps to CSS left
            this.updateRectElement(loc);
            this.updateJson();
        });

        document.getElementById('prop-pos-y').addEventListener('change', e => {
            const newPosYM = parseFloat(e.target.value);
            if (!Number.isFinite(newPosYM)) return;
            // Y is vertical position in world units (not rendered in current 2D plane).
            loc.shape.elevation = newPosYM * this.pixelsPerMeter;
            this.updateJson();
        });

        document.getElementById('prop-pos-z').addEventListener('change', e => {
            const newPosZM = parseFloat(e.target.value);
            if (!Number.isFinite(newPosZM)) return;
            loc.shape.y = newPosZM * this.pixelsPerMeter;  // Z position maps to CSS top
            this.updateRectElement(loc);
            this.updateJson();
        });

        // Dimension event listeners
        document.getElementById('prop-length').addEventListener('change', e => {
            const newLengthM = parseFloat(e.target.value);
            if (!Number.isFinite(newLengthM) || newLengthM <= 0) return;
            if (this.locations.length === 1) {
                this.pixelsPerMeter = loc.shape.width / newLengthM;
            }
            const newWidthM = parseFloat(document.getElementById('prop-width').value);
            const newHeightM = parseFloat(document.getElementById('prop-height').value);
            loc.shape.width = newLengthM * this.pixelsPerMeter;  // X = length (LEFT-RIGHT) maps to CSS width
            if (Number.isFinite(newWidthM) && newWidthM > 0) {
                loc.shape.height = newWidthM * this.pixelsPerMeter;  // Z = width (UP-DOWN) maps to CSS height
            }
            if (Number.isFinite(newHeightM) && newHeightM > 0) {
                loc.shape.depth = newHeightM * this.pixelsPerMeter;  // Y = height (vertical space)
            }
            this.updateRectElement(loc);
            this.updateJson();
        });

        document.getElementById('prop-height').addEventListener('change', e => {
            const newHeightM = parseFloat(e.target.value);
            if (!Number.isFinite(newHeightM) || newHeightM <= 0) return;
            loc.shape.depth = newHeightM * this.pixelsPerMeter;  // Y = height (vertical space, not rendered)
            this.updateJson();
        });

        document.getElementById('prop-width').addEventListener('change', e => {
            const newWidthM = parseFloat(e.target.value);
            if (!Number.isFinite(newWidthM) || newWidthM <= 0) return;
            loc.shape.height = newWidthM * this.pixelsPerMeter;  // Z = width (UP-DOWN) maps to CSS height
            this.updateRectElement(loc);
            this.updateJson();
        });

        const layerInput = document.getElementById('prop-layer');
        if (layerInput) {
            layerInput.addEventListener('change', e => {
                const newLayer = e.target.value.trim() || 'ground';
                loc.layer = newLayer;
                this.updateRectElement(loc);
                this.updateLayerDropdown();
                this.applyLayerFilter();
                this.updateJson();
            });
        }

        document.getElementById('prop-parent').addEventListener('change', e => {
            const newParentId = e.target.value || null;
            loc.parentId = newParentId;
            this.updateHierarchicalDisplay();
            this.updateJson();
        });

        document.getElementById('prop-transition').addEventListener('change', e => {
            loc.isTransition = e.target.checked;
            if (loc.isTransition && !loc.connectedLocations) {
                loc.connectedLocations = [];
            }
            if (loc.isTransition && !loc.transitionLayers) {
                loc.transitionLayers = [loc.layer || "ground"];
            }
            document.getElementById('single-layer-field').style.display = loc.isTransition ? 'none' : 'block';
            document.getElementById('transition-layers-field').style.display = loc.isTransition ? 'block' : 'none';
            document.getElementById('connected-locations-field').style.display = loc.isTransition ? 'block' : 'none';
            if (loc.isTransition) {
                this.populateTransitionLayersDropdown(loc);
            }
            this.updateLayerDropdown();
            this.applyLayerFilter();
            this.updateRectElement(loc);
            this.updateJson();
        });

        // Populate connected locations and transition layers if it's a transition zone
        if (loc.isTransition) {
            this.populateConnectedLocations(loc);
            this.populateTransitionLayersDropdown(loc);
        }
    }

    updateRectElement(loc) {
        const rectEl = document.querySelector(`.location-rect[data-id="${loc.id}"]`);
        if (!rectEl) return;

        // Update text content (including emoji if present)
        const textSpan = rectEl.querySelector('.location-text');
        if (textSpan) {
            const displayText = loc.emoji
                ? `${loc.emoji} ${loc.name || loc.id}`
                : loc.name || loc.id;
            textSpan.textContent = displayText;
        }

        // Update 3D positioning and styling
        this.apply3DTransform(rectEl, loc);

        // Re-adjust text size after rectangle update
        this.adjustTextSize(rectEl);
    }

    apply3DTransform(rectEl, loc) {
        // Set base position (top-left corner is fixed)
        rectEl.style.left = `${loc.shape.x}px`;
        rectEl.style.top = `${loc.shape.y}px`;
        rectEl.style.width = `${loc.shape.width}px`;
        rectEl.style.height = `${loc.shape.height}px`;
        
        // Set position and remove shadows
        rectEl.style.position = 'absolute';
        rectEl.style.boxShadow = 'none';
        
        // Add depth visualization class for 3D borders
        rectEl.classList.add('cube-3d');
        
        // Add transition zone styling
        if (loc.isTransition) {
            rectEl.classList.add('transition-zone');
        } else {
            rectEl.classList.remove('transition-zone');
        }
        
        // Set z-index based on position for proper layering
        const layerZIndex = this.getLayerZIndex(loc.layer || "ground");
        const zIndex = Math.floor((loc.shape.y + loc.shape.x) / 10) + layerZIndex * 1000;
        rectEl.style.zIndex = zIndex;
    }

    adjustTextSize(rectEl) {
        // Skip if no text content
        const textSpan = rectEl.querySelector('.location-text');
        if (!textSpan || !textSpan.textContent || textSpan.textContent.trim() === '') {
            return;
        }

        // Use setTimeout to ensure the element is fully rendered
        setTimeout(() => {
            // Get the available space inside the rectangle (accounting for padding)
            const availableWidth = rectEl.offsetWidth - 10; // 5px padding on each side
            const availableHeight = rectEl.offsetHeight;
            
            if (availableWidth <= 0 || availableHeight <= 0) {
                return;
            }

            // Start with a reasonable font size and work our way down
            let fontSize = 16;
            
            // Create a temporary element to measure text dimensions
            const tempEl = document.createElement('span');
            tempEl.style.visibility = 'hidden';
            tempEl.style.position = 'absolute';
            tempEl.style.whiteSpace = 'nowrap';
            tempEl.style.fontFamily = getComputedStyle(rectEl).fontFamily || 'Inter, sans-serif';
            tempEl.style.fontWeight = getComputedStyle(rectEl).fontWeight || '600';
            tempEl.textContent = textSpan.textContent;
            document.body.appendChild(tempEl);

            // Decrease font size until text fits within the available width
            while (fontSize > 6) { // Set minimum font size to 6px
                tempEl.style.fontSize = fontSize + 'px';
                
                if (tempEl.offsetWidth <= availableWidth && tempEl.offsetHeight <= availableHeight) {
                    break;
                }
                
                fontSize--;
            }

            // Apply the calculated font size
            rectEl.style.fontSize = fontSize + 'px';
            
            // Clean up temporary element
            document.body.removeChild(tempEl);
        }, 0);
    }
}
