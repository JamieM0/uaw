// Digital Space Editor - Models digital environments, objects, and storage locations
class DigitalSpaceEditor extends CanvasEditorBase {
    constructor() {
        super();
        this.worldClassName = 'digital-world';
        this.itemSelector = '.digital-location-rect';
        this.drawingRectClass = 'digital-location-rect drawing';
        this.panningBodyClass = 'digital-space-panning';
        this.tabName = 'digital-space';
        this.logPrefix = 'DIGITAL-SPACE';
        this.editorReloadDelay = 100; // Longer delay to ensure JSON updates complete first

        this.pixelsPerMeter = 20;
        this.digitalLocations = [];
        this.digitalObjects = [];
        this.connections = [];
        this.dataFlows = [];

        // Connection visualization
        this.showConnections = true;
        this.selectedConnectionId = null;
        this.connectionElements = new Map();

        // Object type filter
        this.activeLayer = 'all';
    }

    setupEventListeners() {
        // Drawing button
        const addLocationBtn = document.getElementById('add-digital-location-btn');
        if (addLocationBtn) {
            addLocationBtn.addEventListener('click', () => this.enterDrawingMode());
        }

        // Add digital object button
        const addObjectBtn = document.getElementById('add-digital-object-btn');
        if (addObjectBtn) {
            addObjectBtn.addEventListener('click', () => {
                this.createNewDigitalObject();
            });
        }
        
        this.bindCanvasEvents();
        this.cacheCanvasRect();
        this.bindZoomButtons('digital-zoom-in-btn', 'digital-zoom-out-btn', 'digital-zoom-fit-btn');

        // Layer filtering
        const layerFilter = document.getElementById('digital-layer-filter');
        if (layerFilter) {
            layerFilter.addEventListener('change', (e) => {
                this.activeLayer = e.target.value;
                this.applyObjectTypeFilter();
            });
        }

        this.bindScrollSensitivity('digital-scroll-sensitivity');

        // Show connections checkbox
        const showConnectionsCheckbox = document.getElementById('digital-show-connections');
        if (showConnectionsCheckbox) {
            this.showConnections = showConnectionsCheckbox.checked;
            showConnectionsCheckbox.addEventListener('change', (e) => {
                this.showConnections = e.target.checked;
                this.renderAllConnections();
            });
        }
    }

    onCanvasMouseDown(e) {
        if (this.view.isPanning) {
            this.view.lastPan = { x: e.clientX, y: e.clientY };
            this.canvas.style.cursor = 'grabbing';
            return;
        }

        // Check if clicking on existing location first - use same method as hover detection
        const clickedEl = this.getTopElementAt(e.clientX, e.clientY);
        if (clickedEl) {
            this.selectLocation(clickedEl.dataset.locationId);
            this.beginItemGesture(e, clickedEl);
            return;
        }

        // Allow drawing and panning on canvas or world container (background areas)
        if (e.target === this.canvas || e.target.classList.contains('digital-world')) {
            // Update rect cache for accuracy during interaction
            this.updateCanvasRect();

            if (this.isDrawing) {
                const { x, y } = this.screenToWorldCoordinates(e.clientX, e.clientY);
                this.startDrawing(x, y);
            } else {
                // Start background panning when not in drawing mode
                this.startCanvasPan(e);
            }
        }
    }

    commitResize() {
        const location = this.digitalLocations.find(l => l.id === this.selectedRectId);
        if (location) {
            const rect = this.readStyleRect(this.activeRectEl);
            location.x = rect.x / this.pixelsPerMeter;
            location.y = rect.y / this.pixelsPerMeter;
            location.width = rect.width / this.pixelsPerMeter;
            location.height = rect.height / this.pixelsPerMeter;
            this.updateSimulationJson();
            this.renderPropertiesPanel();
        }
    }

    finishDrawing() {
        // Size of the drawn rectangle in pixels
        const widthPx = parseFloat(this.activeRectEl.style.width);
        const heightPx = parseFloat(this.activeRectEl.style.height);

        // Re-enable animations after drawing
        this.enableAnimations('drawing');

        if (widthPx < 20 || heightPx < 20) {
            // Too small, cancel
            this.endDrawing();
            return;
        }

        // Create new digital location
        const locationId = 'digital_location_' + Date.now();
        const location = {
            id: locationId,
            name: 'New Digital Location',
            type: 'storage',
            layer: 1,
            x: parseFloat(this.activeRectEl.style.left) / this.pixelsPerMeter,
            y: parseFloat(this.activeRectEl.style.top) / this.pixelsPerMeter,
            z: 0,
            width: widthPx / this.pixelsPerMeter,
            height: heightPx / this.pixelsPerMeter,
            depth: 1,
            parent_id: null,
            physical_object_id: null,
            capacity_gb: 1000,
            storage_type: 'file_system'
        };

        this.digitalLocations.push(location);
        this.renderLocation(location);
        this.selectLocation(locationId);
        this.updateSimulationJson();

        this.endDrawing();
    }

    renderLocation(location) {
        const existingEl = document.querySelector(`[data-location-id="${location.id}"]`);
        if (existingEl) {
            existingEl.remove();
        }

        const rectEl = document.createElement('div');
        rectEl.className = 'digital-location-rect';
        rectEl.dataset.locationId = location.id;
        rectEl.style.left = (location.x * this.pixelsPerMeter) + 'px';
        rectEl.style.top = (location.y * this.pixelsPerMeter) + 'px';
        rectEl.style.width = (location.width * this.pixelsPerMeter) + 'px';
        rectEl.style.height = (location.height * this.pixelsPerMeter) + 'px';
        
        // Add visual styling based on type
        rectEl.style.border = '2px solid #4CAF50';
        rectEl.style.backgroundColor = 'rgba(76, 175, 80, 0.1)';
        
        // Add icon and label with object count
        const icon = this.getLocationIcon(location.storage_type);
        const objectCount = this.digitalObjects.filter(obj => obj.properties?.location_id === location.id).length;

        rectEl.innerHTML = `
            <div class="location-label">
                <span class="location-icon">${sanitizeHTML(icon)}</span>
                <span class="location-name">${sanitizeHTML(location.name)}</span>
                ${objectCount > 0 ? `<span class="object-count-badge">${objectCount}</span>` : ''}
            </div>
        `;
        
        this.world.appendChild(rectEl);
    }

    getLocationIcon(storageType) {
        const icons = {
            'file_system': '💾',
            'database': '🗄️',
            'cloud': '☁️',
            'cache': '⚡',
            'backup': '💿',
            'network': '🌐',
            'server': '🖥️'
        };
        return icons[storageType] || '💾';
    }

    itemElementSelector(locationId) {
        return `[data-location-id="${locationId}"]`;
    }

    selectLocation(locationId) {
        this.selectItem(locationId);
    }

    renderPropertiesPanel() {
        // Check if editor is initialized
        if (!this.propsPanel) {
            return;
        }
        
        if (!this.selectedRectId) {
            this.propsPanel.innerHTML = `
                <p style="color: var(--text-lighter); font-style: italic; font-size: 13px; text-align: center; padding: 16px;">Select a digital location, or click '+ Add Location' to create a new storage area.</p>

                <div class="prop-section">
                    <div class="section-header">
                        <div class="section-label">Digital Objects</div>
                        <button class="btn btn-sm add-object-btn" onclick="digitalSpaceEditor.createNewDigitalObject()" title="Add new digital object">+ Add</button>
                    </div>
                    <div class="digital-objects-list" id="digital-objects-list">
                        ${this.digitalObjects.length > 0 ? this.digitalObjects.map(obj => {
                            const locationId = obj.properties?.location_id;
                            const location = this.digitalLocations.find(loc => loc.id === locationId);
                            const locationName = location ? location.name : 'No Location';
                            const locationIcon = location ? this.getLocationIcon(location.storage_type) : '❓';
                            const sizeMB = obj.properties?.size_mb || 1;

                            return `
                                <div class="object-item enhanced" data-object-id="${obj.id}">
                                    <div class="object-header">
                                        <span class="object-icon">${this.getObjectIcon(obj.type)}</span>
                                        <span class="object-name clickable" onclick="digitalSpaceEditor.renameDigitalObject('${obj.id}')" title="Click to rename">${sanitizeHTML(obj.name)}</span>
                                        <button class="btn-danger-small" onclick="digitalSpaceEditor.deleteDigitalObject('${obj.id}')" title="Delete object">×</button>
                                    </div>
                                    <div class="object-details">
                                        <div class="object-detail-row">
                                            <span class="detail-label">Type:</span>
                                            <span class="detail-value">${obj.type}</span>
                                        </div>
                                        <div class="object-detail-row">
                                            <span class="detail-label">Location:</span>
                                            <span class="detail-value location-link" onclick="digitalSpaceEditor.selectLocationById('${locationId}')" title="Click to select location">
                                                ${locationIcon} ${sanitizeHTML(locationName)}
                                            </span>
                                        </div>
                                        <div class="object-detail-row">
                                            <span class="detail-label">Size:</span>
                                            <span class="detail-value">${sizeMB} MB</span>
                                        </div>
                                        ${obj.properties?.permissions ? `
                                            <div class="object-detail-row">
                                                <span class="detail-label">Access:</span>
                                                <span class="detail-value">${obj.properties.permissions}</span>
                                            </div>
                                        ` : ''}
                                        ${obj.properties?.encrypted ? `
                                            <div class="object-detail-row">
                                                <span class="detail-label">Security:</span>
                                                <span class="detail-value encrypted">🔒 Encrypted</span>
                                            </div>
                                        ` : ''}
                                    </div>
                                    <div class="object-actions">
                                        <button class="btn btn-xs" onclick="digitalSpaceEditor.showMoveObjectDialog('${obj.id}')" title="Move to different location">Move</button>
                                        <button class="btn btn-xs" onclick="digitalSpaceEditor.showEditObjectDialog('${obj.id}')" title="Edit object properties">Edit</button>
                                        <button class="btn btn-xs" onclick="digitalSpaceEditor.showConnectionDialog('${obj.id}')" title="Manage connections">Connections</button>
                                    </div>
                                </div>
                            `;
                        }).join('') : '<div class="empty-state">No digital objects yet. Click "Add" to create one.</div>'}
                    </div>
                </div>
            `;
            // Apply the current filter after rendering the objects list
            setTimeout(() => this.applyObjectTypeFilter(), 0);
            return;
        }

        const location = this.digitalLocations.find(l => l.id === this.selectedRectId);
        if (!location) return;

        this.propsPanel.innerHTML = `
            <div class="prop-section">
                <label class="section-label">Location Properties</label>
                
                <div class="prop-field">
                    <label for="digital-location-name">Name:</label>
                    <input type="text" id="digital-location-name" value="${location.name}">
                </div>
                
                <div class="prop-field">
                    <label for="digital-storage-type">Storage Type:</label>
                    <input type="text" id="digital-storage-type" list="storage-type-options" value="${location.storage_type}" placeholder="Select or type custom storage type...">
                    <datalist id="storage-type-options">
                        <option value="file_system">💾 File System</option>
                        <option value="database">🗄️ Database</option>
                        <option value="cloud">☁️ Cloud Storage</option>
                        <option value="cache">⚡ Cache</option>
                        <option value="backup">💿 Backup Storage</option>
                        <option value="network">🌐 Network Storage</option>
                        <option value="server">🖥️ Server</option>
                    </datalist>
                </div>
                
                <div class="prop-field">
                    <label for="digital-capacity">Capacity (GB):</label>
                    <input type="number" id="digital-capacity" value="${location.capacity_gb}" min="1" step="100">
                </div>
                
                <div class="prop-field">
                    <label for="digital-parent">Parent Location:</label>
                    <select id="digital-parent">
                        <option value="">None (Root Level)</option>
                        ${this.digitalLocations.filter(l => l.id !== location.id).map(l => 
                            `<option value="${l.id}" ${location.parent_id === l.id ? 'selected' : ''}>${l.name}</option>`
                        ).join('')}
                    </select>
                </div>
                
                <div class="prop-field">
                    <label for="digital-physical-link">Linked Physical Object:</label>
                    <input type="text" id="digital-physical-link" value="${location.physical_object_id || ''}" placeholder="e.g., server_rack_01">
                    <small style="color: var(--text-light); font-size: 0.75rem;">Links this digital location to a physical object</small>
                </div>
                
                <div class="inline-inputs cols-2" style="margin-top: 1rem;">
                    <div class="inline-input-group">
                        <label for="digital-width">Width</label>
                        <input type="number" id="digital-width" value="${location.width.toFixed(2)}" step="0.1" min="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="digital-height">Height</label>
                        <input type="number" id="digital-height" value="${location.height.toFixed(2)}" step="0.1" min="0.1">
                    </div>
                </div>
                <div class="inline-inputs cols-2">
                    <div class="inline-input-group">
                        <label for="digital-x">X</label>
                        <input type="number" id="digital-x" value="${location.x.toFixed(2)}" step="0.1">
                    </div>
                    <div class="inline-input-group">
                        <label for="digital-y">Y</label>
                        <input type="number" id="digital-y" value="${location.y.toFixed(2)}" step="0.1">
                    </div>
                </div>
            </div>
            
            <div style="margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border-color);">
                <button type="button" class="btn-danger" id="delete-digital-location" style="width: 100%;">Delete Location</button>
            </div>
        `;

        this.setupPropertyListeners();
    }

    setupPropertyListeners() {
        const location = this.digitalLocations.find(l => l.id === this.selectedRectId);
        if (!location) return;

        // Name
        const nameInput = document.getElementById('digital-location-name');
        if (nameInput) {
            nameInput.addEventListener('input', (e) => {
                location.name = e.target.value;
                this.renderLocation(location);
                this.updateSimulationJson();
            });
        }

        // Storage type
        const typeInput = document.getElementById('digital-storage-type');
        if (typeInput) {
            typeInput.addEventListener('input', (e) => {
                location.storage_type = e.target.value;
                this.renderLocation(location);
                this.updateSimulationJson();
            });

            // Store original value and manage dropdown visibility
            let originalValue = '';

            typeInput.addEventListener('focus', (e) => {
                // Store the current value and clear field to show all options
                originalValue = e.target.value;
                e.target.value = '';
                // Mark that we're in "show all options" mode
                e.target.dataset.showingAll = 'true';
            });

            typeInput.addEventListener('blur', (e) => {
                // If user didn't type anything, restore original value
                if (e.target.value === '' && e.target.dataset.showingAll === 'true') {
                    e.target.value = originalValue;
                }
                // Clean up the flag
                delete e.target.dataset.showingAll;
            });
        }

        // Capacity
        const capacityInput = document.getElementById('digital-capacity');
        if (capacityInput) {
            capacityInput.addEventListener('input', (e) => {
                location.capacity_gb = parseFloat(e.target.value) || 1000;
                this.updateSimulationJson();
            });
        }

        // Parent
        const parentSelect = document.getElementById('digital-parent');
        if (parentSelect) {
            parentSelect.addEventListener('change', (e) => {
                location.parent_id = e.target.value || null;
                this.updateSimulationJson();
            });
        }

        // Physical link
        const linkInput = document.getElementById('digital-physical-link');
        if (linkInput) {
            linkInput.addEventListener('input', (e) => {
                location.physical_object_id = e.target.value || null;
                this.updateSimulationJson();
            });
        }

        // Position and size
        ['x', 'y', 'width', 'height'].forEach(prop => {
            const input = document.getElementById(`digital-${prop}`);
            if (input) {
                input.addEventListener('input', (e) => {
                    const value = parseFloat(e.target.value) || 0;
                    location[prop] = Math.max(value, prop.includes('width') || prop.includes('height') ? 0.1 : -1000);
                    this.renderLocation(location);
                    this.updateSimulationJson();
                });
            }
        });

        // Delete button
        const deleteBtn = document.getElementById('delete-digital-location');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', () => {
                this.deleteLocation(location.id);
            });
        }
    }

    deleteLocation(locationId) {
        const index = this.digitalLocations.findIndex(l => l.id === locationId);
        if (index >= 0) {
            this.digitalLocations.splice(index, 1);
            const rectEl = document.querySelector(`[data-location-id="${locationId}"]`);
            if (rectEl) rectEl.remove();
            this.deselectAll();
            this.updateSimulationJson();
        }
    }

    loadFromSimulation() {
        if (!this.monacoEditor) return;

        try {
            const jsonText = this.monacoEditor.getValue();
            if (!jsonText || jsonText.trim() === '') {
                console.warn('DIGITAL-SPACE: No simulation data available');
                return;
            }
            const data = JSON.parse(stripJsonComments(jsonText));

            // Access the nested simulation object, or use data directly if not wrapped
            const simulation = data.simulation || data;

            // For backward compatibility, check both new (nested) and old (root) locations
            const digitalSpace = simulation.digital_space || data.digital_space;

            // Clear all existing data first to prevent stale data from previous simulations
            const previousLocationCount = this.digitalLocations.length;
            this.digitalLocations = [];
            this.digitalObjects = [];
            this.connections = [];
            this.dataFlows = [];
            this.selectedRectId = null;

            // Load digital locations
            if (digitalSpace && digitalSpace.digital_locations) {
                this.digitalLocations = [...digitalSpace.digital_locations];
            }

            // Load digital objects
            if (digitalSpace && digitalSpace.digital_objects) {
                this.digitalObjects = [...digitalSpace.digital_objects];
            }

            // Load connections
            if (digitalSpace && digitalSpace.connections) {
                this.connections = [...digitalSpace.connections];
            }

            // Load data flows
            if (digitalSpace && digitalSpace.data_flows) {
                this.dataFlows = [...digitalSpace.data_flows];
            }

            // Render all content
            this.renderAllLocations();
            this.renderDigitalObjectsInLocations();
            this.renderAllConnections();
            this.renderPropertiesPanel();

            // Reset view and zoom to fit when loading a different simulation
            // (detected by change in location count or first load)
            if (this.digitalLocations.length > 0 &&
                (!this.hasInitiallyLoaded || previousLocationCount !== this.digitalLocations.length)) {
                this.view.scale = 1;
                this.view.x = 0;
                this.view.y = 0;
                this.updateViewTransform();
                this.zoomToFit();
                this.hasInitiallyLoaded = true;
            }
        } catch (e) {
            // The JSON is not parseable (for example mid-edit); keep the current canvas
        }
    }

    renderAllLocations() {
        // Clear existing
        this.world.innerHTML = '';

        // Render all locations
        this.digitalLocations.forEach(location => {
            this.renderLocation(location);
        });
    }

    renderDigitalObjectsInLocations() {
        // Clear existing object displays
        document.querySelectorAll('.digital-object-visual').forEach(el => el.remove());

        // Group objects by location
        const objectsByLocation = {};
        this.digitalObjects.forEach(obj => {
            const locationId = obj.properties?.location_id;
            if (locationId) {
                if (!objectsByLocation[locationId]) {
                    objectsByLocation[locationId] = [];
                }
                objectsByLocation[locationId].push(obj);
            }
        });

        // Render objects in each location
        Object.entries(objectsByLocation).forEach(([locationId, objects]) => {
            const locationEl = document.querySelector(`[data-location-id="${locationId}"]`);
            if (locationEl) {
                this.renderObjectsInLocation(locationEl, objects);
            }
        });
    }

    renderObjectsInLocation(locationEl, objects) {
        if (!objects || objects.length === 0) return;

        const locationRect = {
            width: parseFloat(locationEl.style.width) || 100,
            height: parseFloat(locationEl.style.height) || 100
        };

        // Calculate object size and grid layout
        const padding = 4;
        const maxObjectsPerRow = Math.floor(Math.sqrt(objects.length)) + 1;
        const availableWidth = locationRect.width - (padding * 2);
        const availableHeight = locationRect.height - (padding * 2);

        // Calculate object size - it should scale down as more objects are added
        const baseObjectSize = Math.min(24, Math.max(12, Math.min(availableWidth / maxObjectsPerRow, availableHeight / Math.ceil(objects.length / maxObjectsPerRow))));
        const objectSize = Math.max(8, baseObjectSize - 2); // Minimum size of 8px

        // Create a grid container for objects
        const objectContainer = document.createElement('div');
        objectContainer.className = 'digital-objects-container';
        objectContainer.style.cssText = `
            position: absolute;
            top: ${padding}px;
            left: ${padding}px;
            width: ${availableWidth}px;
            height: ${availableHeight}px;
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(${objectSize}px, 1fr));
            gap: 2px;
            align-content: start;
            pointer-events: none;
        `;

        // Create visual representation for each object
        objects.forEach(obj => {
            const objectEl = document.createElement('div');
            objectEl.className = 'digital-object-visual';
            objectEl.dataset.objectId = obj.id;
            objectEl.style.cssText = `
                width: ${objectSize}px;
                height: ${objectSize}px;
                background: #fff;
                border: 1px solid #ccc;
                border-radius: 3px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: ${Math.max(8, objectSize * 0.6)}px;
                cursor: grab;
                transition: all 0.2s ease;
                box-shadow: 0 1px 3px rgba(0,0,0,0.2);
                pointer-events: auto;
                user-select: none;
            `;

            // Add icon based on object type
            const icon = this.getObjectIcon(obj.type);
            objectEl.innerHTML = icon;

            // Enhanced tooltip with more information
            const sizeMB = obj.properties?.size_mb || 1;
            const permissions = obj.properties?.permissions || 'read_write';
            const encrypted = obj.properties?.encrypted ? ' 🔒' : '';
            const lastModified = obj.modified_time ? new Date(obj.modified_time).toLocaleDateString() : 'Unknown';

            objectEl.title = `${obj.name} (${obj.type})\nSize: ${sizeMB} MB\nPermissions: ${permissions}${encrypted}\nLast Modified: ${lastModified}\n\nDrag to move between locations`;

            // Add subtle visual feedback based on object properties
            if (obj.properties?.encrypted) {
                objectEl.style.border = '1px solid #28a745';
                objectEl.style.borderWidth = '2px';
            }

            if (obj.properties?.size_mb > 100) {
                objectEl.style.boxShadow = '0 1px 3px rgba(255, 193, 7, 0.3)';
            }

            // Add hover effect
            objectEl.addEventListener('mouseenter', () => {
                objectEl.style.transform = 'scale(1.1)';
                objectEl.style.zIndex = '10';
                objectEl.style.boxShadow = '0 2px 6px rgba(0,0,0,0.3)';
            });

            objectEl.addEventListener('mouseleave', () => {
                if (!objectEl.classList.contains('dragging')) {
                    objectEl.style.transform = 'scale(1)';
                    objectEl.style.zIndex = '1';
                    objectEl.style.boxShadow = '0 1px 3px rgba(0,0,0,0.2)';
                }
            });

            // Add drag functionality for moving between locations
            this.addObjectDragListeners(objectEl, obj);

            objectContainer.appendChild(objectEl);
        });

        locationEl.appendChild(objectContainer);
    }

    addObjectDragListeners(objectEl, digitalObject) {
        let isDragging = false;
        let dragStartPos = { x: 0, y: 0 };
        let dragOffset = { x: 0, y: 0 };

        const onMouseDown = (e) => {
            // Don't start dragging locations if clicking on digital objects
            e.stopPropagation();

            isDragging = false;
            dragStartPos = { x: e.clientX, y: e.clientY };

            const rect = objectEl.getBoundingClientRect();
            dragOffset = {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top
            };

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        };

        const onMouseMove = (e) => {
            const distance = Math.sqrt(
                Math.pow(e.clientX - dragStartPos.x, 2) +
                Math.pow(e.clientY - dragStartPos.y, 2)
            );

            if (distance > 5 && !isDragging) {
                // Start dragging
                isDragging = true;
                objectEl.classList.add('dragging');
                objectEl.style.position = 'fixed';
                objectEl.style.zIndex = '1000';
                objectEl.style.pointerEvents = 'none';
                objectEl.style.transform = 'scale(1.2)';
                objectEl.style.transition = 'none';
                document.body.style.cursor = 'grabbing';

                // Create highlight overlay for drop zones
                this.createDropZoneOverlays();
            }

            if (isDragging) {
                objectEl.style.left = (e.clientX - dragOffset.x) + 'px';
                objectEl.style.top = (e.clientY - dragOffset.y) + 'px';

                // Highlight potential drop zones
                this.highlightDropZone(e.clientX, e.clientY);
            }
        };

        const onMouseUp = (e) => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            if (isDragging) {
                // Find the drop target
                const dropTarget = this.findDropTarget(e.clientX, e.clientY);

                if (dropTarget && dropTarget !== digitalObject.properties?.location_id) {
                    // Move object to new location
                    this.moveDigitalObjectToLocation(digitalObject.id, dropTarget);
                }

                // Clean up
                this.removeDropZoneOverlays();
                objectEl.classList.remove('dragging');
                objectEl.style.position = '';
                objectEl.style.zIndex = '';
                objectEl.style.pointerEvents = '';
                objectEl.style.transform = '';
                objectEl.style.transition = '';
                objectEl.style.left = '';
                objectEl.style.top = '';
                document.body.style.cursor = '';

                // Re-render objects in their new positions
                this.renderDigitalObjectsInLocations();
            }
        };

        objectEl.addEventListener('mousedown', onMouseDown);
    }

    createDropZoneOverlays() {
        // Remove existing overlays
        this.removeDropZoneOverlays();

        this.digitalLocations.forEach(location => {
            const locationEl = document.querySelector(`[data-location-id="${location.id}"]`);
            if (locationEl) {
                const overlay = document.createElement('div');
                overlay.className = 'drop-zone-overlay';
                overlay.dataset.locationId = location.id;

                const rect = locationEl.getBoundingClientRect();
                overlay.style.cssText = `
                    position: fixed;
                    left: ${rect.left}px;
                    top: ${rect.top}px;
                    width: ${rect.width}px;
                    height: ${rect.height}px;
                    border: 2px dashed #4CAF50;
                    background: rgba(76, 175, 80, 0.1);
                    pointer-events: none;
                    z-index: 999;
                    border-radius: 4px;
                    opacity: 0.7;
                `;

                document.body.appendChild(overlay);
            }
        });
    }

    removeDropZoneOverlays() {
        document.querySelectorAll('.drop-zone-overlay').forEach(el => el.remove());
    }

    highlightDropZone(clientX, clientY) {
        const overlays = document.querySelectorAll('.drop-zone-overlay');
        overlays.forEach(overlay => {
            const rect = overlay.getBoundingClientRect();
            const isOver = clientX >= rect.left && clientX <= rect.right &&
                          clientY >= rect.top && clientY <= rect.bottom;

            if (isOver) {
                overlay.style.background = 'rgba(76, 175, 80, 0.3)';
                overlay.style.borderColor = '#2E7D32';
            } else {
                overlay.style.background = 'rgba(76, 175, 80, 0.1)';
                overlay.style.borderColor = '#4CAF50';
            }
        });
    }

    findDropTarget(clientX, clientY) {
        const overlays = document.querySelectorAll('.drop-zone-overlay');
        for (const overlay of overlays) {
            const rect = overlay.getBoundingClientRect();
            if (clientX >= rect.left && clientX <= rect.right &&
                clientY >= rect.top && clientY <= rect.bottom) {
                return overlay.dataset.locationId;
            }
        }
        return null;
    }

    moveDigitalObjectToLocation(objectId, newLocationId) {
        const object = this.digitalObjects.find(obj => obj.id === objectId);
        if (object) {
            object.properties.location_id = newLocationId;
            object.modified_time = new Date().toISOString();
            this.updateSimulationJson();
            this.renderPropertiesPanel();
        }
    }

    writeToSimulation(simulation) {
        // Ensure digital_space structure exists within simulation
        if (!simulation.digital_space) {
            simulation.digital_space = {};
        }

        // Update digital locations, objects, connections, and data flows
        simulation.digital_space.digital_locations = this.digitalLocations;
        simulation.digital_space.digital_objects = this.digitalObjects;
        simulation.digital_space.connections = this.connections;
        simulation.digital_space.data_flows = this.dataFlows;
    }

    // Animations are switched off briefly while the zoom changes, to prevent blinking
    applyZoom(fromWheel) {
        document.body.classList.add('disable-animations');
        this.updateViewTransform();
        setTimeout(() => {
            document.body.classList.remove('disable-animations');
        }, fromWheel ? 5 : 10);
    }

    getZoomToFitTarget() {
        if (this.digitalLocations.length === 0) return null;

        // Fit the selected location when present. A quick Space tap therefore
        // behaves consistently across every canvas.
        const locationsToFit = this.selectedRectId
            ? this.digitalLocations.filter((location) => location.id === this.selectedRectId)
            : this.digitalLocations;

        // Calculate bounds
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        locationsToFit.forEach(location => {
            minX = Math.min(minX, location.x * this.pixelsPerMeter);
            minY = Math.min(minY, location.y * this.pixelsPerMeter);
            maxX = Math.max(maxX, (location.x + location.width) * this.pixelsPerMeter);
            maxY = Math.max(maxY, (location.y + location.height) * this.pixelsPerMeter);
        });

        return {
            x: minX,
            y: minY,
            width: maxX - minX,
            height: maxY - minY,
            maxScale: this.selectedRectId ? 3 : 2
        };
    }

    handleEditorShortcut(e) {
        if (e.key === 'Delete' && this.selectedRectId) {
            this.deleteLocation(this.selectedRectId);
        } else if (e.key === 'n' && (e.ctrlKey || e.metaKey)) {
            // Ctrl+N or Cmd+N to create new digital object
            e.preventDefault();
            this.createNewDigitalObject();
        } else if (e.key === 'l' && (e.ctrlKey || e.metaKey)) {
            // Ctrl+L or Cmd+L to create new location
            e.preventDefault();
            this.enterDrawingMode();
        }
    }

    commitDrag(position) {
        const location = this.digitalLocations.find(l => l.id === this.selectedRectId);
        if (location) {
            location.x = position.x / this.pixelsPerMeter;
            location.y = position.y / this.pixelsPerMeter;
            this.updateSimulationJson();
            this.renderPropertiesPanel();
        }
    }

    createNewDigitalObject() {
        if (this.digitalLocations.length === 0) {
            alert('Please create at least one digital location before adding digital objects.');
            return;
        }

        this.showDigitalObjectModal();
    }

    showDigitalObjectModal() {
        // Create modal if it doesn't exist
        let modal = document.getElementById('add-digital-object-modal');
        if (!modal) {
            modal = this.createDigitalObjectModal();
            document.body.appendChild(modal);
        }

        // Reset form
        const form = modal.querySelector('form');
        if (form) form.reset();

        // Populate location dropdown
        const locationSelect = modal.querySelector('#digital-object-location-select');
        if (locationSelect) {
            locationSelect.innerHTML = '<option value="">Select a digital location...</option>';
            this.digitalLocations.forEach(location => {
                const option = document.createElement('option');
                option.value = location.id;
                option.textContent = `${location.name} (${location.storage_type})`;
                locationSelect.appendChild(option);
            });
        }

        // Populate type dropdown
        const typeSelect = modal.querySelector('#digital-object-type-select');
        if (typeSelect) {
            typeSelect.innerHTML = `
                <option value="file">📄 File</option>
                <option value="folder">📁 Folder</option>
                <option value="database">🗃️ Database</option>
                <option value="application">💻 Application</option>
                <option value="service">⚙️ Service</option>
                <option value="process">🔄 Process</option>
                <option value="log">📋 Log</option>
                <option value="backup">💾 Backup</option>
                <option value="image">🖼️ Image</option>
                <option value="video">🎥 Video</option>
                <option value="audio">🎵 Audio</option>
                <option value="archive">📦 Archive</option>
            `;
        }

        modal.style.display = 'flex';
    }

    createDigitalObjectModal() {
        const modal = document.createElement('div');
        modal.id = 'add-digital-object-modal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content">
                <div class="modal-header">
                    <h3>Add Digital Object</h3>
                    <button type="button" class="modal-close" onclick="this.closest('.modal-overlay').style.display='none'">&times;</button>
                </div>
                <form id="digital-object-form">
                    <div class="modal-body">
                        <div class="form-group">
                            <label for="digital-object-name">Name: <span class="required">*</span></label>
                            <input type="text" id="digital-object-name" name="name" required placeholder="Enter object name..." />
                        </div>

                        <div class="form-group">
                            <label for="digital-object-type">Type: <span class="required">*</span></label>
                            <select id="digital-object-type-select" name="type" required>
                                <!-- Options populated dynamically -->
                            </select>
                        </div>

                        <div class="form-group">
                            <label for="digital-object-location-select">Location: <span class="required">*</span></label>
                            <select id="digital-object-location-select" name="location_id" required>
                                <!-- Options populated dynamically -->
                            </select>
                        </div>

                        <div class="form-group">
                            <label for="digital-object-size">Size (MB):</label>
                            <input type="number" id="digital-object-size" name="size_mb" min="0" step="0.1" value="1" />
                        </div>

                        <div class="form-group">
                            <label for="digital-object-permissions">Permissions:</label>
                            <select id="digital-object-permissions" name="permissions">
                                <option value="read_only">Read Only</option>
                                <option value="read_write" selected>Read/Write</option>
                                <option value="admin">Admin</option>
                                <option value="execute">Execute</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="checkbox-label">
                                <input type="checkbox" id="digital-object-encrypted" name="encrypted" />
                                Encrypted
                            </label>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').style.display='none'">Cancel</button>
                        <button type="submit" class="btn btn-primary">Add Object</button>
                    </div>
                </form>
            </div>
        `;

        // Setup form submission
        const form = modal.querySelector('#digital-object-form');
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.handleDigitalObjectFormSubmit(form);
        });

        return modal;
    }

    handleDigitalObjectFormSubmit(form) {
        const formData = new FormData(form);
        const name = formData.get('name').trim();
        const type = formData.get('type');
        const locationId = formData.get('location_id');
        const sizeMb = parseFloat(formData.get('size_mb')) || 1;
        const permissions = formData.get('permissions');
        const encrypted = formData.has('encrypted');

        if (!name || !type || !locationId) {
            alert('Please fill in all required fields.');
            return;
        }

        const objectId = 'digital_obj_' + Date.now();
        const newObject = {
            id: objectId,
            name: name,
            type: type,
            created_time: new Date().toISOString(),
            modified_time: new Date().toISOString(),
            properties: {
                location_id: locationId,
                size_mb: sizeMb,
                file_type: type === 'file' ? 'document' : type,
                permissions: permissions,
                encrypted: encrypted
            }
        };

        this.digitalObjects.push(newObject);
        this.renderDigitalObjectsInLocations();
        this.renderPropertiesPanel();
        this.updateSimulationJson();

        // Close modal
        document.getElementById('add-digital-object-modal').style.display = 'none';
    }

    renameDigitalObject(objectId) {
        const object = this.digitalObjects.find(obj => obj.id === objectId);
        if (!object) return;

        const newName = prompt('Enter a new name for the digital object:', object.name);
        
        // If user cancels or enters empty name, don't rename
        if (!newName || newName.trim() === '') {
            return;
        }

        object.name = newName.trim();
        object.modified_time = new Date().toISOString();
        this.renderDigitalObjectsInLocations();
        this.renderPropertiesPanel();
        this.updateSimulationJson();
    }

    deleteDigitalObject(objectId) {
        const index = this.digitalObjects.findIndex(obj => obj.id === objectId);
        if (index >= 0) {
            this.digitalObjects.splice(index, 1);
            this.renderDigitalObjectsInLocations();
            this.renderPropertiesPanel();
            this.updateSimulationJson();
        }
    }

    selectLocationById(locationId) {
        if (locationId && locationId !== 'undefined' && this.digitalLocations.find(loc => loc.id === locationId)) {
            this.selectLocation(locationId);
        }
    }

    showMoveObjectDialog(objectId) {
        const obj = this.digitalObjects.find(o => o.id === objectId);
        if (!obj) return;

        const currentLocationId = obj.properties?.location_id;
        const locations = this.digitalLocations.filter(loc => loc.id !== currentLocationId);
        if (locations.length === 0) {
            alert('No other locations available to move to.');
            return;
        }

        const locationOptions = locations.map(loc =>
            `<option value="${loc.id}">${loc.name} (${loc.storage_type})</option>`
        ).join('');

        const currentLocation = this.digitalLocations.find(loc => loc.id === currentLocationId);
        const currentLocationName = currentLocation ? currentLocation.name : 'Unknown';

        const modal = this.createQuickModal('Move Digital Object', `
            <p>Move <strong>${sanitizeHTML(obj.name)}</strong> from <em>${sanitizeHTML(currentLocationName)}</em> to:</p>
            <div class="form-group">
                <label>New Location:</label>
                <select id="move-location-select" style="width: 100%; padding: 6px; border: 1px solid #ccc; border-radius: 4px;">
                    ${locationOptions}
                </select>
            </div>
        `, [
            { text: 'Cancel', class: 'btn-secondary' },
            { text: 'Move', class: 'btn-primary', action: () => {
                const newLocationId = document.getElementById('move-location-select').value;
                if (newLocationId) {
                    this.moveDigitalObjectToLocation(objectId, newLocationId);
                }
            }}
        ]);
    }

    showEditObjectDialog(objectId) {
        const obj = this.digitalObjects.find(o => o.id === objectId);
        if (!obj) return;

        const modal = this.createQuickModal('Edit Digital Object', `
            <div class="form-group">
                <label>Name:</label>
                <input type="text" id="edit-object-name" value="${sanitizeHTML(obj.name)}" style="width: 100%; padding: 6px; border: 1px solid #ccc; border-radius: 4px;">
            </div>
            <div class="form-group">
                <label>Size (MB):</label>
                <input type="number" id="edit-object-size" value="${obj.properties?.size_mb || 1}" min="0" step="0.1" style="width: 100%; padding: 6px; border: 1px solid #ccc; border-radius: 4px;">
            </div>
            <div class="form-group">
                <label>Permissions:</label>
                <select id="edit-object-permissions" style="width: 100%; padding: 6px; border: 1px solid #ccc; border-radius: 4px;">
                    <option value="read_only" ${obj.properties?.permissions === 'read_only' ? 'selected' : ''}>Read Only</option>
                    <option value="read_write" ${obj.properties?.permissions === 'read_write' ? 'selected' : ''}>Read/Write</option>
                    <option value="admin" ${obj.properties?.permissions === 'admin' ? 'selected' : ''}>Admin</option>
                    <option value="execute" ${obj.properties?.permissions === 'execute' ? 'selected' : ''}>Execute</option>
                </select>
            </div>
            <div class="form-group">
                <label style="display: flex; align-items: center; gap: 8px;">
                    <input type="checkbox" id="edit-object-encrypted" ${obj.properties?.encrypted ? 'checked' : ''}>
                    Encrypted
                </label>
            </div>
        `, [
            { text: 'Cancel', class: 'btn-secondary' },
            { text: 'Save', class: 'btn-primary', action: () => {
                const name = document.getElementById('edit-object-name').value.trim();
                const size = parseFloat(document.getElementById('edit-object-size').value) || 1;
                const permissions = document.getElementById('edit-object-permissions').value;
                const encrypted = document.getElementById('edit-object-encrypted').checked;

                if (name) {
                    obj.name = name;
                    obj.properties.size_mb = size;
                    obj.properties.permissions = permissions;
                    obj.properties.encrypted = encrypted;
                    obj.modified_time = new Date().toISOString();

                    this.renderDigitalObjectsInLocations();
                    this.renderPropertiesPanel();
                    this.updateSimulationJson();
                }
            }}
        ]);
    }

    showConnectionDialog(objectId) {
        const obj = this.digitalObjects.find(o => o.id === objectId);
        if (!obj) return;

        // Get existing connections for this object
        const outgoingConnections = this.connections.filter(c => c.from === objectId);
        const incomingConnections = this.connections.filter(c => c.to === objectId);

        // Get available objects for new connections
        const availableObjects = this.digitalObjects.filter(o => o.id !== objectId);

        const modal = this.createQuickModal('Manage Connections', `
            <p style="margin-bottom: 12px;">Object: <strong>${sanitizeHTML(obj.name)}</strong></p>

            <div class="form-group">
                <label>Outgoing Connections (${outgoingConnections.length}):</label>
                <div style="max-height: 150px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 4px; padding: 8px; background: var(--bg-light);">
                    ${outgoingConnections.length > 0 ? outgoingConnections.map(conn => {
                        const toObj = this.digitalObjects.find(o => o.id === conn.to);
                        return `
                            <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px; margin-bottom: 4px; background: white; border-radius: 3px;">
                                <span style="font-size: 12px;">→ ${sanitizeHTML(toObj?.name || conn.to)} (${conn.type})</span>
                                <button onclick="digitalSpaceEditor.deleteConnection('${conn.id}')" style="background: var(--error-color); color: white; border: none; padding: 2px 6px; border-radius: 3px; cursor: pointer; font-size: 11px;">Delete</button>
                            </div>
                        `;
                    }).join('') : '<div style="color: var(--text-light); font-size: 12px; font-style: italic;">No outgoing connections</div>'}
                </div>
            </div>

            <div class="form-group">
                <label>Incoming Connections (${incomingConnections.length}):</label>
                <div style="max-height: 150px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 4px; padding: 8px; background: var(--bg-light);">
                    ${incomingConnections.length > 0 ? incomingConnections.map(conn => {
                        const fromObj = this.digitalObjects.find(o => o.id === conn.from);
                        return `
                            <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px; margin-bottom: 4px; background: white; border-radius: 3px;">
                                <span style="font-size: 12px;">← ${sanitizeHTML(fromObj?.name || conn.from)} (${conn.type})</span>
                                <button onclick="digitalSpaceEditor.deleteConnection('${conn.id}')" style="background: var(--error-color); color: white; border: none; padding: 2px 6px; border-radius: 3px; cursor: pointer; font-size: 11px;">Delete</button>
                            </div>
                        `;
                    }).join('') : '<div style="color: var(--text-light); font-size: 12px; font-style: italic;">No incoming connections</div>'}
                </div>
            </div>

            ${availableObjects.length > 0 ? `
                <div class="form-group">
                    <label>Add New Connection:</label>
                    <select id="new-connection-target" style="width: 100%; padding: 6px; border: 1px solid var(--border-color); border-radius: 4px; margin-bottom: 6px;">
                        <option value="">Select target object...</option>
                        ${availableObjects.map(o => `<option value="${o.id}">${sanitizeHTML(o.name)}</option>`).join('')}
                    </select>
                    <select id="new-connection-type" style="width: 100%; padding: 6px; border: 1px solid var(--border-color); border-radius: 4px;">
                        <option value="data_flow">Data Flow</option>
                        <option value="network">Network</option>
                        <option value="backup">Backup</option>
                        <option value="sync">Sync</option>
                    </select>
                </div>
            ` : '<p style="color: var(--text-light); font-size: 12px; font-style: italic;">No other objects available for connections</p>'}
        `, [
            { text: 'Close', class: 'btn-secondary' },
            ...(availableObjects.length > 0 ? [{
                text: 'Add Connection',
                class: 'btn-primary',
                action: () => {
                    const targetId = document.getElementById('new-connection-target').value;
                    const connectionType = document.getElementById('new-connection-type').value;

                    if (targetId) {
                        this.createConnection(objectId, targetId, connectionType);
                        // Reopen dialog to show updated connections
                        setTimeout(() => this.showConnectionDialog(objectId), 100);
                    } else {
                        alert('Please select a target object');
                        // Keep modal open
                        return false;
                    }
                }
            }] : [])
        ]);
    }

    createQuickModal(title, content, buttons) {
        // Remove existing quick modal
        const existingModal = document.getElementById('quick-modal');
        if (existingModal) existingModal.remove();

        const modal = document.createElement('div');
        modal.id = 'quick-modal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 400px;">
                <div class="modal-header">
                    <h3>${title}</h3>
                    <button type="button" class="modal-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
                </div>
                <div class="modal-body">
                    ${content}
                </div>
                <div class="modal-footer">
                    ${buttons.map((btn, index) =>
                        `<button type="button" class="btn ${btn.class}" data-action="${index}">${btn.text}</button>`
                    ).join('')}
                </div>
            </div>
        `;

        // Setup button actions
        buttons.forEach((btn, index) => {
            if (btn.action) {
                const button = modal.querySelector(`[data-action="${index}"]`);
                button.addEventListener('click', () => {
                    btn.action();
                    modal.remove();
                });
            } else {
                const button = modal.querySelector(`[data-action="${index}"]`);
                button.addEventListener('click', () => modal.remove());
            }
        });

        document.body.appendChild(modal);
        modal.style.display = 'flex';

        return modal;
    }

    getObjectIcon(objectType) {
        const icons = {
            'file': '📄',
            'folder': '📁',
            'database': '🗃️',
            'application': '💻',
            'service': '⚙️',
            'process': '🔄',
            'log': '📋',
            'backup': '💾',
            'image': '🖼️',
            'video': '🎥',
            'audio': '🎵',
            'archive': '📦'
        };
        return icons[objectType] || '📄';
    }

    applyObjectTypeFilter() {
        // Filter digital objects in the list by type
        const objectItems = document.querySelectorAll('.object-item');
        objectItems.forEach(item => {
            const objectId = item.dataset.objectId;
            const object = this.digitalObjects.find(obj => obj.id === objectId);
            if (!object) return;

            if (this.activeLayer === 'all') {
                item.style.display = '';
            } else {
                // Filter based on object type property
                const objectType = object.type || 'file';
                item.style.display = objectType === this.activeLayer ? '' : 'none';
            }
        });
    }

    refreshFromSimulation() {
        // Called by simulation player when digital objects might have moved
        // Refresh the digital objects list and re-render properties if needed
        this.loadFromSimulation();
        this.renderDigitalObjectsInLocations();

        // If properties panel is showing the digital objects list, refresh it
        if (!this.selectedRectId) {
            this.renderPropertiesPanel();
        }
    }

    // ========== CONNECTION VISUALIZATION SYSTEM ==========

    renderAllConnections() {
        // Clear existing connections
        this.connectionElements.forEach(el => el.remove());
        this.connectionElements.clear();

        if (!this.showConnections) {
            return;
        }

        // Render all connections
        this.connections.forEach(connection => {
            this.renderConnection(connection);
        });
    }

    renderConnection(connection) {
        const fromObject = this.digitalObjects.find(obj => obj.id === connection.from);
        const toObject = this.digitalObjects.find(obj => obj.id === connection.to);

        if (!fromObject || !toObject) {
            console.warn(`DIGITAL-SPACE: Cannot render connection ${connection.id} - objects not found`);
            return;
        }

        // Get object positions
        const fromPos = this.getObjectCenterPosition(fromObject);
        const toPos = this.getObjectCenterPosition(toObject);

        if (!fromPos || !toPos) {
            return;
        }

        // Create SVG line element
        const svg = this.getOrCreateConnectionSvg();
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', fromPos.x);
        line.setAttribute('y1', fromPos.y);
        line.setAttribute('x2', toPos.x);
        line.setAttribute('y2', toPos.y);
        line.setAttribute('stroke', this.getConnectionColor(connection.type));
        line.setAttribute('stroke-width', '2');
        line.setAttribute('stroke-dasharray', connection.type === 'backup' ? '5,5' : 'none');
        line.setAttribute('data-connection-id', connection.id);
        line.classList.add('connection-line');

        // Make connection interactive
        line.style.cursor = 'pointer';
        line.addEventListener('click', (e) => {
            e.stopPropagation();
            this.selectConnection(connection.id);
        });

        // Add arrow marker
        const markerId = `arrow-${connection.id}`;
        this.createArrowMarker(svg, markerId, this.getConnectionColor(connection.type));
        line.setAttribute('marker-end', `url(#${markerId})`);

        svg.appendChild(line);
        this.connectionElements.set(connection.id, line);

        // Add connection label
        if (connection.properties) {
            this.addConnectionLabel(line, connection, fromPos, toPos);
        }
    }

    getOrCreateConnectionSvg() {
        let svg = this.world.querySelector('.connections-svg');
        if (!svg) {
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.classList.add('connections-svg');
            svg.style.position = 'absolute';
            svg.style.top = '0';
            svg.style.left = '0';
            svg.style.width = '100%';
            svg.style.height = '100%';
            svg.style.pointerEvents = 'none';
            svg.style.zIndex = '0';
            this.world.insertBefore(svg, this.world.firstChild);
        }
        return svg;
    }

    createArrowMarker(svg, markerId, color) {
        let defs = svg.querySelector('defs');
        if (!defs) {
            defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
            svg.appendChild(defs);
        }

        // Remove existing marker if present
        const existingMarker = defs.querySelector(`#${markerId}`);
        if (existingMarker) {
            existingMarker.remove();
        }

        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', markerId);
        marker.setAttribute('markerWidth', '10');
        marker.setAttribute('markerHeight', '10');
        marker.setAttribute('refX', '9');
        marker.setAttribute('refY', '3');
        marker.setAttribute('orient', 'auto');
        marker.setAttribute('markerUnits', 'strokeWidth');

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M0,0 L0,6 L9,3 z');
        path.setAttribute('fill', color);

        marker.appendChild(path);
        defs.appendChild(marker);
    }

    addConnectionLabel(line, connection, fromPos, toPos) {
        const midX = (fromPos.x + toPos.x) / 2;
        const midY = (fromPos.y + toPos.y) / 2;

        let label = '';
        if (connection.properties?.bandwidth_mbps) {
            label = `${connection.properties.bandwidth_mbps} Mbps`;
        }
        if (connection.properties?.latency_ms) {
            label += label ? ` | ${connection.properties.latency_ms}ms` : `${connection.properties.latency_ms}ms`;
        }

        if (label) {
            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', midX);
            text.setAttribute('y', midY - 5);
            text.setAttribute('fill', '#666');
            text.setAttribute('font-size', '10');
            text.setAttribute('font-weight', '500');
            text.setAttribute('text-anchor', 'middle');
            text.textContent = label;
            text.style.pointerEvents = 'none';
            line.parentElement.appendChild(text);
        }
    }

    getConnectionColor(type) {
        const colors = {
            'data_flow': '#3B82F6',  // Blue
            'network': '#10B981',     // Green
            'backup': '#F59E0B',      // Amber
            'sync': '#8B5CF6'         // Purple
        };
        return colors[type] || '#6B7280';
    }

    getObjectCenterPosition(digitalObject) {
        const locationId = digitalObject.properties?.location_id;
        if (!locationId) return null;

        const location = this.digitalLocations.find(loc => loc.id === locationId);
        if (!location) return null;

        // Get location position in pixels
        const locX = location.x * this.pixelsPerMeter;
        const locY = location.y * this.pixelsPerMeter;
        const locWidth = location.width * this.pixelsPerMeter;
        const locHeight = location.height * this.pixelsPerMeter;

        // Return center of location (approximate object position)
        return {
            x: locX + locWidth / 2,
            y: locY + locHeight / 2
        };
    }

    selectConnection(connectionId) {
        this.selectedConnectionId = connectionId;

        // Highlight selected connection
        this.connectionElements.forEach((line, id) => {
            if (id === connectionId) {
                line.setAttribute('stroke-width', '4');
                line.style.filter = 'drop-shadow(0 0 4px rgba(59, 130, 246, 0.6))';
            } else {
                line.setAttribute('stroke-width', '2');
                line.style.filter = 'none';
            }
        });

        // Show connection properties panel
        this.renderConnectionPropertiesPanel(connectionId);
    }

    renderConnectionPropertiesPanel(connectionId) {
        const connection = this.connections.find(c => c.id === connectionId);
        if (!connection) return;

        const fromObject = this.digitalObjects.find(obj => obj.id === connection.from);
        const toObject = this.digitalObjects.find(obj => obj.id === connection.to);

        this.propsPanel.innerHTML = `
            <div class="prop-section">
                <label class="section-label">Connection Properties</label>

                <div class="prop-field">
                    <label>From:</label>
                    <div style="padding: 6px; background: var(--bg-light); border-radius: 4px; font-size: 12px;">
                        ${sanitizeHTML(fromObject?.name || connection.from)}
                    </div>
                </div>

                <div class="prop-field">
                    <label>To:</label>
                    <div style="padding: 6px; background: var(--bg-light); border-radius: 4px; font-size: 12px;">
                        ${sanitizeHTML(toObject?.name || connection.to)}
                    </div>
                </div>

                <div class="prop-field">
                    <label for="connection-type">Type:</label>
                    <select id="connection-type">
                        <option value="data_flow" ${connection.type === 'data_flow' ? 'selected' : ''}>Data Flow</option>
                        <option value="network" ${connection.type === 'network' ? 'selected' : ''}>Network</option>
                        <option value="backup" ${connection.type === 'backup' ? 'selected' : ''}>Backup</option>
                        <option value="sync" ${connection.type === 'sync' ? 'selected' : ''}>Sync</option>
                    </select>
                </div>

                <div class="prop-field">
                    <label for="connection-bandwidth">Bandwidth (Mbps):</label>
                    <input type="number" id="connection-bandwidth" value="${connection.properties?.bandwidth_mbps || 100}" min="1" step="10">
                </div>

                <div class="prop-field">
                    <label for="connection-latency">Latency (ms):</label>
                    <input type="number" id="connection-latency" value="${connection.properties?.latency_ms || 5}" min="0" step="1">
                </div>

                <div class="prop-field">
                    <label for="connection-protocol">Protocol:</label>
                    <input type="text" id="connection-protocol" value="${connection.properties?.protocol || 'TCP'}" placeholder="TCP, UDP, HTTP...">
                </div>
            </div>

            <div style="margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border-color);">
                <button type="button" class="btn-danger" id="delete-connection" style="width: 100%;">Delete Connection</button>
            </div>
        `;

        // Setup event listeners
        document.getElementById('connection-type').addEventListener('change', (e) => {
            connection.type = e.target.value;
            this.renderAllConnections();
            this.updateSimulationJson();
        });

        document.getElementById('connection-bandwidth').addEventListener('input', (e) => {
            if (!connection.properties) connection.properties = {};
            connection.properties.bandwidth_mbps = parseFloat(e.target.value) || 100;
            this.renderAllConnections();
            this.updateSimulationJson();
        });

        document.getElementById('connection-latency').addEventListener('input', (e) => {
            if (!connection.properties) connection.properties = {};
            connection.properties.latency_ms = parseFloat(e.target.value) || 5;
            this.renderAllConnections();
            this.updateSimulationJson();
        });

        document.getElementById('connection-protocol').addEventListener('input', (e) => {
            if (!connection.properties) connection.properties = {};
            connection.properties.protocol = e.target.value || 'TCP';
            this.updateSimulationJson();
        });

        document.getElementById('delete-connection').addEventListener('click', () => {
            this.deleteConnection(connectionId);
        });
    }

    deleteConnection(connectionId) {
        const index = this.connections.findIndex(c => c.id === connectionId);
        if (index >= 0) {
            this.connections.splice(index, 1);
            this.renderAllConnections();
            this.updateSimulationJson();
            this.deselectAll();
        }
    }

    createConnection(fromObjectId, toObjectId, type = 'data_flow') {
        const connectionId = `conn_${Date.now()}`;
        const newConnection = {
            id: connectionId,
            from: fromObjectId,
            to: toObjectId,
            type: type,
            properties: {
                bandwidth_mbps: 1000,
                latency_ms: 5,
                protocol: 'TCP'
            }
        };

        this.connections.push(newConnection);
        this.renderConnection(newConnection);
        this.updateSimulationJson();
        return connectionId;
    }
}

// Export for global use
window.DigitalSpaceEditor = DigitalSpaceEditor;
