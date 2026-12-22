// Display Editor - Models digital display interfaces with overlapping UI elements
class DisplayEditor extends CanvasEditorBase {
    constructor() {
        super();
        this.worldClassName = 'display-world';
        this.itemSelector = '.display-element-rect';
        this.drawingRectClass = 'display-viewport-drawing drawing';
        this.panningBodyClass = 'display-editor-panning';
        this.tabName = 'display-editor';
        this.logPrefix = 'DISPLAY-EDITOR';
        this.view.scrollSensitivity = 2.5;

        // The only shape drawn on this canvas is a new display viewport
        this.isDrawingDisplay = false;
        this.resizeTargetType = null; // 'element' | 'viewport'
        this.displays = [];
        this.activeDisplayId = null;
        this.isUpdatingProperties = false;
        this.showGrid = true;

        // Copy/paste buffer
        this.copiedElement = null;

        // UI element types and their properties
        this.elementTypes = {
            'window': { icon: '🪟', canHaveChildren: true, defaultWidth: 400, defaultHeight: 300 },
            'button': { icon: '🔘', canHaveChildren: false, defaultWidth: 80, defaultHeight: 30 },
            'textbox': { icon: '📝', canHaveChildren: false, defaultWidth: 150, defaultHeight: 25 },
            'label': { icon: '🏷️', canHaveChildren: false, defaultWidth: 100, defaultHeight: 20 },
            'panel': { icon: '📋', canHaveChildren: true, defaultWidth: 200, defaultHeight: 150 },
            'menu': { icon: '📋', canHaveChildren: true, defaultWidth: 120, defaultHeight: 200 },
            'dialog': { icon: '💭', canHaveChildren: true, defaultWidth: 300, defaultHeight: 200 },
            'dropdown': { icon: '🔽', canHaveChildren: false, defaultWidth: 150, defaultHeight: 30 },
            'checkbox': { icon: '☑️', canHaveChildren: false, defaultWidth: 20, defaultHeight: 20 },
            'radio': { icon: '🔘', canHaveChildren: false, defaultWidth: 20, defaultHeight: 20 },
            'slider': { icon: '🎚️', canHaveChildren: false, defaultWidth: 200, defaultHeight: 30 },
            'progressbar': { icon: '📊', canHaveChildren: false, defaultWidth: 200, defaultHeight: 20 },
            'image': { icon: '🖼️', canHaveChildren: false, defaultWidth: 100, defaultHeight: 100 },
            'table': { icon: '📋', canHaveChildren: true, defaultWidth: 300, defaultHeight: 200 },
            'tabs': { icon: '📑', canHaveChildren: true, defaultWidth: 400, defaultHeight: 300 },
            'accordion': { icon: '📑', canHaveChildren: true, defaultWidth: 300, defaultHeight: 200 },
            'tooltip': { icon: '💡', canHaveChildren: false, defaultWidth: 120, defaultHeight: 40 },
            'modal': { icon: '📱', canHaveChildren: true, defaultWidth: 400, defaultHeight: 300 },
            'navbar': { icon: '📌', canHaveChildren: true, defaultWidth: 600, defaultHeight: 50 },
            'sidebar': { icon: '🗂️', canHaveChildren: true, defaultWidth: 200, defaultHeight: 400 },
            'card': { icon: '🃏', canHaveChildren: true, defaultWidth: 250, defaultHeight: 300 },
            'list': { icon: '📜', canHaveChildren: true, defaultWidth: 200, defaultHeight: 300 }
        };
    }

    setupEventListeners() {
        // Display management
        const addDisplayBtn = document.getElementById('add-display-btn');
        if (addDisplayBtn) {
            addDisplayBtn.addEventListener('click', () => this.createNewDisplay());
        }

        const displaySelect = document.getElementById('display-select');
        if (displaySelect) {
            displaySelect.addEventListener('change', (e) => {
                this.activeDisplayId = e.target.value;
                this.renderActiveDisplay();
            });
        }
        
        // Element creation
        const addElementBtn = document.getElementById('add-display-element-btn');
        if (addElementBtn) {
            addElementBtn.addEventListener('click', () => {
                this.showElementTypeDialog();
            });
        }

        // Quick element buttons
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('element-quick-btn')) {
                const elementType = e.target.dataset.elementType;
                this.createQuickElement(elementType);
            }
        });

        // Grid toggle
        const showGridCheckbox = document.getElementById('display-show-grid');
        if (showGridCheckbox) {
            showGridCheckbox.addEventListener('change', (e) => {
                this.showGrid = e.target.checked;
                this.updateGridVisibility();
            });
        }
        
        this.bindCanvasEvents();
        this.cacheCanvasRect();
        this.bindZoomButtons('display-zoom-in-btn', 'display-zoom-out-btn', 'display-zoom-fit-btn');
        this.bindScrollSensitivity('display-scroll-sensitivity');
        this.bindSnapControls('display-snap-x-enabled', 'display-snap-y-enabled', 'display-snap-tolerance');
    }

    createNewDisplay() {
        this.isDrawingDisplay = true;
        this.canvas.style.cursor = 'crosshair';
        this.deselectAll();
    }

    showElementTypeDialog() {
        if (!this.getActiveDisplay()) {
            UAWDialogs.alert('Please create or select a display first.');
            return;
        }

        const dialog = document.createElement('div');
        dialog.className = 'dialog-overlay';
        dialog.id = 'element-type-dialog';

        const elementTypes = Object.entries(this.elementTypes).map(([type, info]) => {
            const displayName = type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ');
            return `
                <button class="element-type-option" data-type="${type}">
                    <span class="element-icon">${info.icon}</span>
                    <span class="element-name">${displayName}</span>
                </button>
            `;
        }).join('');

        dialog.innerHTML = `
            <div class="dialog" style="max-width: 600px;">
                <div class="dialog-header">
                    <h3>Choose Element Type</h3>
                    <button class="dialog-close" onclick="this.closest('.dialog-overlay').remove()">×</button>
                </div>
                <div class="dialog-content">
                    <div class="element-type-grid">
                        ${elementTypes}
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(dialog);

        // Add click handlers for each element type
        dialog.querySelectorAll('.element-type-option').forEach(btn => {
            btn.addEventListener('click', () => {
                const type = btn.dataset.type;
                this.createQuickElement(type);
                dialog.remove();
            });
        });

        // Close on overlay click
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) {
                dialog.remove();
            }
        });

        // Close on Escape key
        const closeOnEscape = (e) => {
            if (e.key === 'Escape') {
                dialog.remove();
                document.removeEventListener('keydown', closeOnEscape);
            }
        };
        document.addEventListener('keydown', closeOnEscape);
    }

    createQuickElement(elementType) {
        if (!this.getActiveDisplay()) {
            UAWDialogs.alert('Please create or select a display first.');
            return;
        }

        const typeInfo = this.elementTypes[elementType] || this.elementTypes.button;
        const elementId = 'element_' + Date.now();
        const element = {
            id: elementId,
            type: elementType,
            bounds: {
                x: 50 + Math.random() * 100,
                y: 50 + Math.random() * 100,
                width: typeInfo.defaultWidth,
                height: typeInfo.defaultHeight
            },
            z_index: this.getNextZIndex(),
            parent_id: null,
            content: {
                type: 'text',
                value: elementType.charAt(0).toUpperCase() + elementType.slice(1),
                alignment: 'center'
            },
            properties: {
                visible: true,
                clickable: elementType === 'button' || elementType === 'textbox',
                background: elementType === 'button' ? '#007bff' : '#f0f0f0',
                border: elementType === 'button' ? '#0056b3' : '#cccccc',
                text_color: elementType === 'button' ? '#ffffff' : '#333333',
                layout: 'stretch'
            },
            state: {
                enabled: true,
                selected: false,
                visible: true,
                value: elementType === 'textbox' ? '' : (elementType === 'checkbox' || elementType === 'radio' ? false : null),
                validation_state: 'valid',
                loading: false
            },
            interactions: [],
            animations: []
        };

        const activeDisplay = this.getActiveDisplay();
        activeDisplay.rectangles.push(element);
        this.renderElement(element);
        this.selectElement(elementId);
        this.updateSimulationJson();
    }

    updateGridVisibility() {
        if (this.canvas) {
            if (this.showGrid) {
                this.canvas.style.backgroundImage = 'linear-gradient(rgba(0, 0, 0, 0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(0, 0, 0, 0.05) 1px, transparent 1px)';
                this.canvas.style.backgroundSize = '20px 20px';
            } else {
                this.canvas.style.backgroundImage = 'none';
                this.canvas.style.backgroundSize = 'auto';
            }
        }
    }

    updateDisplaySelect() {
        const displaySelect = document.getElementById('display-select');
        if (!displaySelect) return;

        displaySelect.innerHTML = this.displays.map(display => 
            `<option value="${display.id}" ${display.id === this.activeDisplayId ? 'selected' : ''}>
                ${display.name}
            </option>`
        ).join('');
    }

    // Animations are switched off for the whole page without tracking who asked,
    // so the end of any one gesture switches them back on.
    disableAnimations() {
        document.body.classList.add('disable-animations');
    }

    enableAnimations() {
        document.body.classList.remove('disable-animations');
    }

    isWritingToEditor() {
        return this.isUpdatingJson || this.isUpdatingProperties;
    }

    onCanvasMouseDown(e) {
        // Update rect cache for accuracy during interaction
        this.updateCanvasRect();

        if (this.isDrawingDisplay) {
            const { x, y } = this.screenToWorldCoordinates(e.clientX, e.clientY);
            this.startDrawing(x, y);
            return;
        }

        // Check if clicking on existing element (use topmost element due to z-index)
        const clickedEl = this.getTopElementAt(e.clientX, e.clientY);
        if (clickedEl) {
            this.selectElement(clickedEl.dataset.elementId);
            this.beginItemGesture(e, clickedEl);
        } else if (e.ctrlKey || e.metaKey) {
            // Pan mode
            this.view.isPanning = true;
            this.view.lastPan = { x: e.clientX, y: e.clientY };
            this.canvas.style.cursor = 'move';
        } else {
            // If clicking near viewport edge, allow resizing the display viewport
            const activeDisplay = this.getActiveDisplay();
            if (activeDisplay && this.viewport) {
                const dir = this.getResizeDirection(e, this.viewport);
                if (dir) {
                    this.deselectAll();
                    this.prepareForResize(e, this.viewport, dir);
                    return;
                }
            }
            this.deselectAll();
        }
    }

    // Ctrl/Cmd-drag panning leaves the page classes alone, so ending a pan only resets the cursor
    endCanvasPan() {
        this.view.isPanning = false;
        this.canvas.style.cursor = 'default';
    }

    // With no element under the pointer, the viewport edges are resize handles too
    getHoverResizeDirection(e) {
        const hoveredEl = this.getTopElementAt(e.clientX, e.clientY);
        if (hoveredEl) {
            return this.getResizeDirection(e, hoveredEl);
        }
        return this.getActiveDisplay() && this.viewport ? this.getResizeDirection(e, this.viewport) : null;
    }

    isDrawingShape() {
        return this.isDrawingDisplay;
    }

    // Temporary display viewport rectangle
    placeDrawingRect(el, x, y) {
        el.style.position = 'absolute';
        super.placeDrawingRect(el, x, y);
        el.style.border = '3px dashed #ff6b35';
        el.style.backgroundColor = 'rgba(255, 107, 53, 0.1)';
        el.innerHTML = '<div class="dimension-text" style="position: absolute; top: -25px; left: 0; color: #ff6b35; font-size: 12px; font-weight: bold;">New Display (0 × 0px)</div>';
    }

    updateDrawingRect(e) {
        const { width, height } = super.updateDrawingRect(e);

        const dimensionText = this.activeRectEl.querySelector('.dimension-text');
        if (dimensionText) {
            dimensionText.textContent = `New Display (${Math.round(width)} × ${Math.round(height)}px)`;
        }
    }

    endDrawing() {
        super.endDrawing();
        this.isDrawingDisplay = false;
    }

    // ----- Resize: elements and the display viewport -----
    prepareForResize(e, rectEl, dir) {
        this.resizeTargetType = rectEl === this.viewport ? 'viewport' : 'element';
        super.prepareForResize(e, rectEl, dir);
    }

    updateResizeLabel(width, height) {
        this.showResizeLabel(this.activeRectEl, `${Math.round(width)} × ${Math.round(height)} px`);
    }

    // Optional snapping for element resizing (not for viewport)
    applyResizeSnappingBounds(bounds, dir) {
        return this.resizeTargetType === 'element' ? super.applyResizeSnappingBounds(bounds, dir) : bounds;
    }

    finishResizing() {
        if (!this.isResizing || !this.activeRectEl) return;
        super.finishResizing();
        this.resizeTargetType = null;
    }

    commitResize() {
        const rect = this.readStyleRect(this.activeRectEl);

        if (this.resizeTargetType === 'viewport') {
            const activeDisplay = this.getActiveDisplay();
            if (activeDisplay) {
                activeDisplay.viewport.width = Math.round(rect.width);
                activeDisplay.viewport.height = Math.round(rect.height);
                // Viewport should remain at 0,0
                this.viewport.style.left = '0px';
                this.viewport.style.top = '0px';
                this.updateSimulationJson();
                this.renderActiveDisplay();
                this.renderPropertiesPanel();
            }
        } else if (this.resizeTargetType === 'element' && this.selectedRectId) {
            const activeDisplay = this.getActiveDisplay();
            const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
            if (element) {
                element.bounds.x = rect.x;
                element.bounds.y = rect.y;
                element.bounds.width = Math.round(rect.width);
                element.bounds.height = Math.round(rect.height);
                this.updateSimulationJson();
                this.renderPropertiesPanel();
            }
        }
    }

    // Turns the drawn rectangle into a new display
    async finishDrawing() {
        const outline = this.activeRectEl;
        const widthPx = parseFloat(outline.style.width);
        const heightPx = parseFloat(outline.style.height);

        // Re-enable animations after drawing
        this.enableAnimations('drawing');

        if (widthPx < 50 || heightPx < 50) {
            // Too small for a display, cancel
            this.endDrawing();
            return;
        }

        // Leave drawing mode now. The outline stays on the canvas while the name is asked for.
        this.activeRectEl = null;
        this.isDrawing = false;
        this.isDrawingDisplay = false;
        this.canvas.style.cursor = 'default';
        const displayName = await UAWDialogs.prompt('Display name', { title: 'New display', value: 'New Display', confirmLabel: 'Create display' });
        outline.remove();
        if (!displayName || displayName.trim() === '') return; // cancelled

        // Generate ID from name (replace spaces with underscores, make lowercase, add timestamp for uniqueness)
        const displayId = displayName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now();
        const newDisplay = {
            id: displayId,
            name: displayName.trim(),
            physical_object_id: null,
            digital_object_id: null,
            viewport: { 
                width: Math.round(widthPx), 
                height: Math.round(heightPx) 
            },
            rectangles: []
        };

        this.displays.push(newDisplay);
        this.activeDisplayId = displayId;
        this.updateDisplaySelect();
        this.updateSimulationJson();

        // Render the new display
        this.renderActiveDisplay();
        this.renderPropertiesPanel();
        this.updateGridVisibility();
    }

    getNextZIndex() {
        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay || !activeDisplay.rectangles.length) return 1;
        
        const maxZ = Math.max(...activeDisplay.rectangles.map(r => r.z_index || 0));
        return maxZ + 1;
    }

    renderElement(element) {
        const existingEl = document.querySelector(`[data-element-id="${element.id}"]`);
        if (existingEl) {
            existingEl.remove();
        }

        const rectEl = document.createElement('div');
        rectEl.className = 'display-element-rect';
        rectEl.dataset.elementId = element.id;
        rectEl.style.position = 'absolute';
        rectEl.style.left = element.bounds.x + 'px';
        rectEl.style.top = element.bounds.y + 'px';
        rectEl.style.width = element.bounds.width + 'px';
        rectEl.style.height = element.bounds.height + 'px';
        rectEl.style.zIndex = element.z_index || 1;

        // Prevent default browser dragging behavior
        rectEl.draggable = false;
        rectEl.addEventListener('dragstart', (e) => e.preventDefault());
        rectEl.addEventListener('contextmenu', (e) => {
            if (this.isDragging) e.preventDefault();
        });

        // Apply visual styling
        rectEl.style.border = `1px solid ${element.properties.border || '#cccccc'}`;
        rectEl.style.backgroundColor = element.properties.background || '#f0f0f0';
        rectEl.style.color = element.properties.text_color || '#333333';

        // Apply state-based styling
        if (element.state) {
            const stateVisible = element.state.visible !== undefined ? element.state.visible : true;
            rectEl.style.display = (element.properties.visible && stateVisible) ? 'block' : 'none';

            // Disabled state
            if (!element.state.enabled) {
                rectEl.style.opacity = '0.5';
                rectEl.style.cursor = 'not-allowed';
            }

            // Selected state
            if (element.state.selected) {
                rectEl.style.boxShadow = '0 0 0 2px #007bff inset';
            }

            // Loading state
            if (element.state.loading) {
                rectEl.style.cursor = 'wait';
                rectEl.classList.add('loading-state');
            }

            // Validation states
            if (element.state.validation_state === 'invalid') {
                rectEl.style.borderColor = '#dc3545';
                rectEl.style.borderWidth = '2px';
            } else if (element.state.validation_state === 'warning') {
                rectEl.style.borderColor = '#ffc107';
                rectEl.style.borderWidth = '2px';
            }
        } else {
            rectEl.style.display = element.properties.visible ? 'block' : 'none';
        }

        // Add content
        this.renderElementContent(rectEl, element);

        // Append to viewport if it exists, otherwise to world (for compatibility)
        const container = this.viewport || this.world;
        container.appendChild(rectEl);
    }

    renderElementContent(rectEl, element) {
        const typeInfo = this.elementTypes[element.type] || this.elementTypes.button;
        const textColor = element.properties.text_color || '#333333';
        const layout = element.properties.layout || 'stretch';

        // Determine object-fit style based on layout setting
        const getObjectFit = (layout) => {
            switch (layout) {
                case 'center': return 'none';
                case 'contain': return 'contain';
                case 'cover': return 'cover';
                case 'none': return 'none';
                case 'stretch':
                default: return 'fill';
            }
        };

        // Get alignment styles for centering when layout is 'center' or 'none'
        const getCenteringStyle = (layout) => {
            if (layout === 'center' || layout === 'none') {
                return 'display: flex; align-items: center; justify-content: center;';
            }
            return '';
        };

        if (element.content.type === 'text') {
            rectEl.innerHTML = `
                <div class="element-content" data-layout="${layout}" style="
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    height: 100%;
                    text-align: ${element.content.alignment || 'center'};
                    font-size: 12px;
                    overflow: hidden;
                    color: ${textColor};
                ">
                    <span class="element-icon">${sanitizeHTML(typeInfo.icon)}</span>
                    <span class="element-text">${sanitizeHTML(element.content.value || '')}</span>
                </div>
            `;
        } else if (element.content.type === 'image') {
            const objectFit = getObjectFit(layout);
            const centeringStyle = getCenteringStyle(layout);

            // Resolve asset reference to actual data URL if needed
            let imageSource = element.content.value;
            if (window.AssetManager && window.AssetManager.isAssetReference(element.content.value)) {
                imageSource = window.AssetManager.resolveAsset(element.content.value);
            }

            rectEl.innerHTML = `
                <div class="element-content" data-layout="${layout}" style="
                    width: 100%;
                    height: 100%;
                    overflow: ${layout === 'none' ? 'visible' : 'hidden'};
                    ${centeringStyle}
                ">
                    <img src="${sanitizeHTML(imageSource)}" style="
                        ${layout === 'center' || layout === 'none' ? 'max-width: 100%; max-height: 100%;' : 'width: 100%; height: 100%;'}
                        object-fit: ${objectFit};
                        object-position: center;
                    " draggable="false" />
                </div>
            `;
        } else {
            rectEl.innerHTML = `
                <div class="element-content" data-layout="${layout}" style="
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    height: 100%;
                    color: ${textColor};
                ">
                    ${sanitizeHTML(typeInfo.icon)}
                </div>
            `;
        }
    }

    itemElementSelector(elementId) {
        return `[data-element-id="${elementId}"]`;
    }

    selectElement(elementId) {
        this.selectItem(elementId);
    }

    renderPropertiesPanel() {
        // Check if editor is initialized
        if (!this.propsPanel) {
            return;
        }
        
        if (!this.selectedRectId) {
            const activeDisplay = this.getActiveDisplay();
            this.propsPanel.innerHTML = `
                <div class="prop-section">
                    <label class="section-label">Display Overview</label>
                    ${activeDisplay ? `
                        <div style="font-size: 0.8rem; color: var(--text-light); margin-bottom: 0.5rem;">
                            <div><strong>${activeDisplay.name}</strong></div>
                            <div style="display: flex; align-items: center; gap: 8px; margin: 4px 0;">
                                <span>Size:</span>
                                <input type="number" id="display-width" value="${activeDisplay.viewport.width}" min="100" step="10" style="width: 70px; padding: 2px 4px; border: 1px solid var(--border-color); border-radius: 3px; font-size: 0.75rem;">
                                <span>×</span>
                                <input type="number" id="display-height" value="${activeDisplay.viewport.height}" min="100" step="10" style="width: 70px; padding: 2px 4px; border: 1px solid var(--border-color); border-radius: 3px; font-size: 0.75rem;">
                                <span>px</span>
                            </div>
                            ${activeDisplay.physical_object_id ? `<div>Linked to: ${activeDisplay.physical_object_id}</div>` : ''}
                        </div>
                    ` : `
                        <div style="font-size: 0.8rem; color: var(--text-light); margin-bottom: 0.5rem; font-style: italic;">
                            No display selected. Create a new display to start designing interfaces.
                        </div>
                    `}
                </div>

                ${activeDisplay ? `
                    <div class="prop-section">
                        <label class="section-label">Elements</label>
                        <div class="elements-list" style="overflow-y: auto; border: 1px solid var(--border-color); border-radius: 4px; background: var(--bg-light); flex: 1;">
                            ${activeDisplay.rectangles.length > 0 ? activeDisplay.rectangles
                                .sort((a, b) => (b.z_index || 1) - (a.z_index || 1))
                                .map(element => `
                                    <div class="element-item" data-element-id="${element.id}" style="display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-bottom: 1px solid var(--border-color); cursor: pointer; font-size: 12px;" onclick="window.displayEditor && window.displayEditor.selectElement('${element.id}')">
                                        <span>${this.elementTypes[element.type]?.icon || '⬜'}</span>
                                        <span style="flex: 1;">${element.content.value || element.type}</span>
                                        <span style="color: var(--text-light); font-size: 10px;">z:${element.z_index || 1}</span>
                                    </div>
                                `).join('') : 
                                '<div style="padding: 8px; text-align: center; color: var(--text-light); font-style: italic; font-size: 12px;">No elements added yet</div>'
                            }
                        </div>
                    </div>
                ` : ''}
            `;

            // Setup display property listeners if display is active
            if (activeDisplay) {
                this.setupDisplayPropertyListeners();
            }
            return;
        }

        const activeDisplay = this.getActiveDisplay();
        const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
        if (!element) return;

        this.propsPanel.innerHTML = `
            <div class="prop-section">
                <label class="section-label">Element Properties</label>
                
                <div class="prop-field">
                    <label for="element-type">Type:</label>
                    <select id="element-type">
                        ${Object.entries(this.elementTypes).map(([type, info]) => 
                            `<option value="${type}" ${element.type === type ? 'selected' : ''}>${info.icon} ${type.charAt(0).toUpperCase() + type.slice(1)}</option>`
                        ).join('')}
                    </select>
                </div>
                
                <div class="prop-field">
                    <label for="element-parent">Parent Element:</label>
                    <select id="element-parent">
                        <option value="">None (Root Level)</option>
                        ${activeDisplay.rectangles.filter(r => r.id !== element.id && this.elementTypes[r.type]?.canHaveChildren).map(r => 
                            `<option value="${r.id}" ${element.parent_id === r.id ? 'selected' : ''}>${r.content.value || r.type}</option>`
                        ).join('')}
                    </select>
                </div>
                
                <div class="prop-field">
                    <label for="element-z-index">Z-Index (Layer):</label>
                    <input type="number" id="element-z-index" value="${element.z_index || 1}" min="1">
                    <small style="color: var(--text-light); font-size: 0.75rem;">Higher numbers appear on top</small>
                </div>
            </div>
            
            <div class="prop-section">
                <label class="section-label">Content</label>
                
                <div class="prop-field">
                    <label for="content-type">Content Type:</label>
                    <select id="content-type">
                        <option value="text" ${element.content.type === 'text' ? 'selected' : ''}>📝 Text</option>
                        <option value="image" ${element.content.type === 'image' ? 'selected' : ''}>🖼️ Image</option>
                        <option value="icon" ${element.content.type === 'icon' ? 'selected' : ''}>🎨 Icon Only</option>
                    </select>
                </div>
                
                <div class="prop-field" id="content-value-field">
                    ${element.content.type === 'image' ? `
                        <label for="content-file">Custom SVG/Image:</label>
                        <input type="file" id="content-file" accept=".svg,.png,.jpg,.jpeg,.gif,.webp" style="margin-bottom: 8px;">
                        <label for="content-value">Or Image URL:</label>
                        <input type="text" id="content-value" value="${window.AssetManager && window.AssetManager.isAssetReference(element.content.value) ? '' : (element.content.value || '')}" placeholder="https://example.com/image.png">
                        ${window.AssetManager && window.AssetManager.isAssetReference(element.content.value) ? `
                            <div style="font-size: 0.75rem; color: var(--text-light); margin-top: 4px; padding: 4px 8px; background: var(--bg-light); border-radius: 3px; border: 1px solid var(--border-color);">
                                📎 Using uploaded file: ${element.content.value}
                            </div>
                        ` : ''}
                    ` : `
                        <label for="content-value">Text:</label>
                        <input type="text" id="content-value" value="${element.content.value || ''}" placeholder="Button text">
                    `}
                </div>
            </div>
            
            <div class="prop-section">
                <label class="section-label">Position & Size</label>
                
                <div class="inline-inputs position-size">
                    <div class="inline-input-group">
                        <label for="element-x">X (px)</label>
                        <input type="number" id="element-x" value="${element.bounds.x}" step="1">
                    </div>
                    <div class="inline-input-group">
                        <label for="element-y">Y (px)</label>
                        <input type="number" id="element-y" value="${element.bounds.y}" step="1">
                    </div>
                    <div class="inline-input-group">
                        <label for="element-width">Width</label>
                        <input type="number" id="element-width" value="${element.bounds.width}" step="1" min="10">
                    </div>
                    <div class="inline-input-group">
                        <label for="element-height">Height</label>
                        <input type="number" id="element-height" value="${element.bounds.height}" step="1" min="10">
                    </div>
                </div>
            </div>
            
            <div class="prop-section">
                <label class="section-label">Appearance</label>
                
                <div class="inline-inputs appearance">
                    <div class="inline-input-group">
                        <label for="element-background">Background</label>
                        <input type="color" id="element-background" value="${element.properties.background || '#f0f0f0'}">
                    </div>
                    <div class="inline-input-group">
                        <label for="element-border">Border</label>
                        <input type="color" id="element-border" value="${element.properties.border || '#cccccc'}">
                    </div>
                    <div class="inline-input-group">
                        <label for="element-text-color">Text</label>
                        <input type="color" id="element-text-color" value="${element.properties.text_color || '#333333'}">
                    </div>
                </div>
                
                <div class="prop-field">
                    <label class="checkbox-label">
                        <input type="checkbox" id="element-visible" ${element.properties.visible ? 'checked' : ''}> Visible
                    </label>
                </div>

                <div class="prop-field">
                    <label class="checkbox-label">
                        <input type="checkbox" id="element-clickable" ${element.properties.clickable ? 'checked' : ''}> Clickable/Interactive
                    </label>
                </div>

                <div class="prop-field">
                    <label for="element-layout">SVG/Icon Layout:</label>
                    <select id="element-layout">
                        <option value="stretch" ${(element.properties.layout || 'stretch') === 'stretch' ? 'selected' : ''}>🔄 Stretch (Default)</option>
                        <option value="center" ${element.properties.layout === 'center' ? 'selected' : ''}>🎯 Center</option>
                        <option value="contain" ${element.properties.layout === 'contain' ? 'selected' : ''}>📐 Contain</option>
                        <option value="cover" ${element.properties.layout === 'cover' ? 'selected' : ''}>📋 Cover</option>
                        <option value="none" ${element.properties.layout === 'none' ? 'selected' : ''}>⭐ None (Actual Size)</option>
                    </select>
                    <small style="color: var(--text-light); font-size: 0.75rem;">How SVG icons and images fit within the element</small>
                </div>
            </div>

            <div class="prop-section">
                <label class="section-label">State Management</label>

                <div class="prop-field">
                    <label class="checkbox-label">
                        <input type="checkbox" id="state-enabled" ${element.state && element.state.enabled !== false ? 'checked' : ''}> Enabled
                    </label>
                </div>

                <div class="prop-field">
                    <label class="checkbox-label">
                        <input type="checkbox" id="state-selected" ${element.state && element.state.selected ? 'checked' : ''}> Selected
                    </label>
                </div>

                <div class="prop-field">
                    <label class="checkbox-label">
                        <input type="checkbox" id="state-loading" ${element.state && element.state.loading ? 'checked' : ''}> Loading
                    </label>
                </div>

                <div class="prop-field">
                    <label for="state-validation">Validation State:</label>
                    <select id="state-validation">
                        <option value="valid" ${!element.state || element.state.validation_state === 'valid' ? 'selected' : ''}>✅ Valid</option>
                        <option value="invalid" ${element.state && element.state.validation_state === 'invalid' ? 'selected' : ''}>❌ Invalid</option>
                        <option value="warning" ${element.state && element.state.validation_state === 'warning' ? 'selected' : ''}>⚠️ Warning</option>
                    </select>
                </div>

                ${element.type === 'textbox' || element.type === 'checkbox' || element.type === 'radio' || element.type === 'dropdown' || element.type === 'slider' ? `
                    <div class="prop-field">
                        <label for="state-value">Current Value:</label>
                        <input type="text" id="state-value" value="${element.state && element.state.value !== null && element.state.value !== undefined ? element.state.value : ''}" placeholder="Element value">
                        <small style="color: var(--text-light); font-size: 0.75rem;">Current state value for this element</small>
                    </div>
                ` : ''}
            </div>

            <div class="prop-section">
                <label class="section-label">Interactions (${element.interactions ? element.interactions.length : 0})</label>
                <button type="button" class="btn-secondary" id="add-interaction-btn" style="width: 100%; margin-bottom: 0.5rem;">+ Add Interaction</button>
                <div id="interactions-list" style="max-height: 150px; overflow-y: auto;">
                    ${element.interactions && element.interactions.length > 0 ? element.interactions.map((interaction, index) => `
                        <div class="interaction-item" style="padding: 0.5rem; border: 1px solid var(--border-color); border-radius: 4px; margin-bottom: 0.5rem; background: var(--bg-light);">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.25rem;">
                                <strong style="font-size: 0.85rem;">${interaction.trigger || 'click'} → ${interaction.action || 'none'}</strong>
                                <button type="button" class="btn-danger remove-interaction-btn" data-index="${index}" style="padding: 0.1rem 0.4rem; font-size: 0.7rem;">✕</button>
                            </div>
                            <div style="font-size: 0.75rem; color: var(--text-light);">
                                ${interaction.target ? `Target: ${interaction.target}` : 'No target'}
                                ${interaction.task_id ? ` | Task: ${interaction.task_id}` : ''}
                            </div>
                        </div>
                    `).join('') : '<div style="padding: 0.5rem; text-align: center; color: var(--text-light); font-style: italic; font-size: 0.8rem;">No interactions defined</div>'}
                </div>
            </div>

            <div class="prop-section">
                <label class="section-label">Layout Tools</label>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.25rem; margin-bottom: 0.5rem;">
                    <button type="button" class="btn-secondary" id="align-left-btn" style="font-size: 0.7rem; padding: 0.3rem;">⬅️ Left</button>
                    <button type="button" class="btn-secondary" id="align-center-h-btn" style="font-size: 0.7rem; padding: 0.3rem;">↔️ Center</button>
                    <button type="button" class="btn-secondary" id="align-right-btn" style="font-size: 0.7rem; padding: 0.3rem;">➡️ Right</button>
                    <button type="button" class="btn-secondary" id="align-top-btn" style="font-size: 0.7rem; padding: 0.3rem;">⬆️ Top</button>
                    <button type="button" class="btn-secondary" id="align-center-v-btn" style="font-size: 0.7rem; padding: 0.3rem;">↕️ Middle</button>
                    <button type="button" class="btn-secondary" id="align-bottom-btn" style="font-size: 0.7rem; padding: 0.3rem;">⬇️ Bottom</button>
                </div>
                <small style="color: var(--text-light); font-size: 0.7rem; display: block; margin-bottom: 0.5rem;">
                    Keyboard: Arrow keys to nudge (Shift for 10px), Ctrl+D to duplicate, Delete to remove
                </small>
            </div>

            <div style="margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border-color); display: flex; gap: 0.5rem;">
                <button type="button" class="btn-secondary" id="duplicate-element" style="flex: 1;">Duplicate</button>
                <button type="button" class="btn-danger" id="delete-element" style="flex: 1;">Delete</button>
            </div>
        `;

        this.setupElementPropertyListeners();
    }

    setupDisplayPropertyListeners() {
        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        // Display size inputs
        const widthInput = document.getElementById('display-width');
        const heightInput = document.getElementById('display-height');
        
        if (widthInput) {
            widthInput.addEventListener('input', (e) => {
                const rawValue = e.target.value;
                if (rawValue !== '' && !isNaN(parseInt(rawValue))) {
                    const newWidth = parseInt(rawValue);
                    if (newWidth >= 100) {
                        activeDisplay.viewport.width = newWidth;
                        this.renderActiveDisplay();
                        this.updateSimulationJson();
                        
                        // Refresh properties panel to update element count and other info if needed
                        if (!this.selectedRectId) {
                            this.renderPropertiesPanel();
                        }
                    }
                }
            });
        }
        
        if (heightInput) {
            heightInput.addEventListener('input', (e) => {
                const rawValue = e.target.value;
                if (rawValue !== '' && !isNaN(parseInt(rawValue))) {
                    const newHeight = parseInt(rawValue);
                    if (newHeight >= 100) {
                        activeDisplay.viewport.height = newHeight;
                        this.renderActiveDisplay();
                        this.updateSimulationJson();
                        
                        // Refresh properties panel to update element count and other info if needed
                        if (!this.selectedRectId) {
                            this.renderPropertiesPanel();
                        }
                    }
                }
            });
        }
    }

    setupElementPropertyListeners() {
        const activeDisplay = this.getActiveDisplay();
        const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
        if (!element) return;

        // Element type
        const typeSelect = document.getElementById('element-type');
        if (typeSelect) {
            typeSelect.addEventListener('change', (e) => {
                element.type = e.target.value;
                const typeInfo = this.elementTypes[element.type];
                if (typeInfo) {
                    element.bounds.width = Math.max(element.bounds.width, typeInfo.defaultWidth);
                    element.bounds.height = Math.max(element.bounds.height, typeInfo.defaultHeight);
                }
                this.renderElement(element);
                this.renderPropertiesPanel();
                this.updateSimulationJson();
            });
        }

        // Content properties
        ['content-type', 'content-value', 'content-alignment'].forEach(id => {
            const input = document.getElementById(id);
            if (input) {
                input.addEventListener('input', (e) => {
                    this.isUpdatingProperties = true;

                    const prop = id.split('-')[1];

                    // Special handling for content-value to preserve asset references
                    if (id === 'content-value' && element.content.type === 'image') {
                        // If user enters a value, it replaces any existing asset reference
                        // If user clears the field and there's an asset reference, don't overwrite it
                        if (e.target.value.trim() !== '') {
                            element.content[prop] = e.target.value;
                        } else if (!window.AssetManager || !window.AssetManager.isAssetReference(element.content.value)) {
                            // Only clear if it's not an asset reference
                            element.content[prop] = e.target.value;
                        }
                    } else {
                        element.content[prop] = e.target.value;
                    }

                    this.renderElement(element);
                    if (prop === 'type') this.renderPropertiesPanel();
                    this.updateSimulationJson();

                    // Use setTimeout to clear flag after all synchronous operations complete
                    setTimeout(() => {
                        this.isUpdatingProperties = false;
                    }, 0);
                });
            }
        });

        // File input for images
        const fileInput = document.getElementById('content-file');
        if (fileInput) {
            fileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    const reader = new FileReader();
                    reader.onload = (event) => {
                        // Set updating flag to prevent other handlers from interfering
                        this.isUpdatingProperties = true;

                        try {
                            // Use AssetManager to store the file and get a reference
                            if (window.AssetManager) {
                                const assetReference = window.AssetManager.storeAsset(event.target.result);
                                if (assetReference) {
                                    element.content.value = assetReference;
                                } else {
                                    // Fallback to direct storage if AssetManager fails
                                    element.content.value = event.target.result;
                                    console.warn('AssetManager failed, using direct storage');
                                }
                            } else {
                                // Fallback if AssetManager is not available
                                element.content.value = event.target.result;
                                console.warn('AssetManager not available, using direct storage');
                            }

                            // Clear the URL input to show we're using the file
                            const urlInput = document.getElementById('content-value');
                            if (urlInput) urlInput.value = '';

                            this.renderElement(element);
                            this.updateSimulationJson();

                            // Refresh properties panel to show the asset reference indicator
                            this.renderPropertiesPanel();
                        } finally {
                            // Clear updating flag after all operations complete
                            setTimeout(() => {
                                this.isUpdatingProperties = false;
                            }, 100); // Longer delay to ensure all async operations complete
                        }
                    };
                    reader.readAsDataURL(file);
                }
            });
        }

        // Position and size
        ['x', 'y', 'width', 'height'].forEach(prop => {
            const input = document.getElementById(`element-${prop}`);
            if (input) {
                input.addEventListener('input', (e) => {
                    const rawValue = e.target.value;
                    // Only update if we have a valid numeric value
                    if (rawValue !== '' && !isNaN(parseFloat(rawValue))) {
                        const value = parseFloat(rawValue);
                        const minValue = prop.includes('width') || prop.includes('height') ? 10 : 0;
                        element.bounds[prop] = Math.max(value, minValue);
                        this.renderElement(element);
                        this.updateSimulationJson();
                    }
                    // If invalid input, don't update the element bounds but leave the input as-is
                    // This allows users to clear fields temporarily while typing
                });
            }
        });

        // Appearance properties
        ['background', 'border', 'text-color'].forEach(prop => {
            const input = document.getElementById(`element-${prop}`); // Use hyphen, not underscore
            if (input) {
                input.addEventListener('input', (e) => {
                    this.isUpdatingProperties = true;
                    
                    element.properties[prop.replace('-', '_')] = e.target.value; // Store with underscore in properties
                    this.renderElement(element);
                    this.updateSimulationJson();
                    
                    setTimeout(() => {
                        this.isUpdatingProperties = false;
                    }, 0);
                });
            }
        });

        // Checkboxes
        ['visible', 'clickable'].forEach(prop => {
            const checkbox = document.getElementById(`element-${prop}`);
            if (checkbox) {
                checkbox.addEventListener('change', (e) => {
                    element.properties[prop] = e.target.checked;
                    this.renderElement(element);
                    this.updateSimulationJson();
                });
            }
        });

        // Layout select
        const layoutSelect = document.getElementById('element-layout');
        if (layoutSelect) {
            layoutSelect.addEventListener('change', (e) => {
                element.properties.layout = e.target.value;
                this.renderElement(element);
                this.updateSimulationJson();
            });
        }

        // Z-index
        const zIndexInput = document.getElementById('element-z-index');
        if (zIndexInput) {
            zIndexInput.addEventListener('input', (e) => {
                const rawValue = e.target.value;
                if (rawValue !== '' && !isNaN(parseInt(rawValue))) {
                    element.z_index = Math.max(parseInt(rawValue), 1);
                    this.renderElement(element);
                    this.updateSimulationJson();
                }
            });
        }

        // Parent
        const parentSelect = document.getElementById('element-parent');
        if (parentSelect) {
            parentSelect.addEventListener('change', (e) => {
                element.parent_id = e.target.value || null;
                this.updateSimulationJson();
            });
        }

        // State controls
        const stateControls = ['state-enabled', 'state-selected', 'state-loading'];
        stateControls.forEach(id => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', (e) => {
                    if (!element.state) element.state = {};
                    const stateProp = id.replace('state-', '');
                    element.state[stateProp] = e.target.checked;
                    this.renderElement(element);
                    this.updateSimulationJson();
                });
            }
        });

        const stateValidation = document.getElementById('state-validation');
        if (stateValidation) {
            stateValidation.addEventListener('change', (e) => {
                if (!element.state) element.state = {};
                element.state.validation_state = e.target.value;
                this.renderElement(element);
                this.updateSimulationJson();
            });
        }

        const stateValue = document.getElementById('state-value');
        if (stateValue) {
            stateValue.addEventListener('input', (e) => {
                if (!element.state) element.state = {};
                element.state.value = e.target.value;
                this.updateSimulationJson();
            });
        }

        // Interaction management
        const addInteractionBtn = document.getElementById('add-interaction-btn');
        if (addInteractionBtn) {
            addInteractionBtn.addEventListener('click', async () => {
                const interaction = await UAWDialogs.form({
                    title: 'Add interaction',
                    confirmLabel: 'Add interaction',
                    fields: [
                        { name: 'trigger', label: 'Trigger', type: 'select', value: 'click', options: ['click', 'hover', 'focus'] },
                        { name: 'action', label: 'Action', type: 'select', value: 'navigate', options: ['navigate', 'show_tooltip', 'update_value', 'toggle_visibility'] },
                        { name: 'target', label: 'Target', placeholder: 'Element ID or screen' }
                    ]
                });
                if (!interaction) return;

                if (!element.interactions) element.interactions = [];
                element.interactions.push({
                    trigger: interaction.trigger,
                    action: interaction.action,
                    target: interaction.target,
                    task_id: null
                });
                this.renderPropertiesPanel();
                this.updateSimulationJson();
            });
        }

        document.querySelectorAll('.remove-interaction-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.target.dataset.index);
                if (element.interactions && index >= 0) {
                    element.interactions.splice(index, 1);
                    this.renderPropertiesPanel();
                    this.updateSimulationJson();
                }
            });
        });

        // Alignment buttons
        const alignLeftBtn = document.getElementById('align-left-btn');
        if (alignLeftBtn) {
            alignLeftBtn.addEventListener('click', () => this.alignLeft([element.id]));
        }

        const alignRightBtn = document.getElementById('align-right-btn');
        if (alignRightBtn) {
            alignRightBtn.addEventListener('click', () => this.alignRight([element.id]));
        }

        const alignTopBtn = document.getElementById('align-top-btn');
        if (alignTopBtn) {
            alignTopBtn.addEventListener('click', () => this.alignTop([element.id]));
        }

        const alignBottomBtn = document.getElementById('align-bottom-btn');
        if (alignBottomBtn) {
            alignBottomBtn.addEventListener('click', () => this.alignBottom([element.id]));
        }

        const alignCenterHBtn = document.getElementById('align-center-h-btn');
        if (alignCenterHBtn) {
            alignCenterHBtn.addEventListener('click', () => this.alignCenterHorizontal([element.id]));
        }

        const alignCenterVBtn = document.getElementById('align-center-v-btn');
        if (alignCenterVBtn) {
            alignCenterVBtn.addEventListener('click', () => this.alignCenterVertical([element.id]));
        }

        // Action buttons
        const deleteBtn = document.getElementById('delete-element');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', () => this.deleteElement(element.id));
        }

        const duplicateBtn = document.getElementById('duplicate-element');
        if (duplicateBtn) {
            duplicateBtn.addEventListener('click', () => this.duplicateElement(element));
        }
    }

    getActiveDisplay() {
        return this.displays.find(d => d.id === this.activeDisplayId);
    }

    deleteElement(elementId) {
        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const index = activeDisplay.rectangles.findIndex(r => r.id === elementId);
        if (index >= 0) {
            activeDisplay.rectangles.splice(index, 1);
            const rectEl = document.querySelector(`[data-element-id="${elementId}"]`);
            if (rectEl) rectEl.remove();
            this.deselectAll();
            this.updateSimulationJson();
        }
    }

    duplicateElement(element) {
        const newElement = {
            ...JSON.parse(JSON.stringify(element)),
            id: 'element_' + Date.now(),
            bounds: {
                ...element.bounds,
                x: element.bounds.x + 20,
                y: element.bounds.y + 20
            },
            z_index: this.getNextZIndex()
        };

        const activeDisplay = this.getActiveDisplay();
        if (activeDisplay) {
            activeDisplay.rectangles.push(newElement);
            this.renderElement(newElement);
            this.selectElement(newElement.id);
            this.updateSimulationJson();
        }
    }

    renderActiveDisplay() {
        // Check if editor is initialized
        if (!this.world) {
            return;
        }
        
        // Clear existing elements
        this.world.innerHTML = '';
        
        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        // Render display viewport boundary
        this.viewport = document.createElement('div');
        this.viewport.className = 'display-viewport';
        this.viewport.dataset.displayId = activeDisplay.id;
        this.viewport.style.position = 'absolute';
        this.viewport.style.left = '0px';
        this.viewport.style.top = '0px';
        this.viewport.style.width = activeDisplay.viewport.width + 'px';
        this.viewport.style.height = activeDisplay.viewport.height + 'px';
        this.viewport.style.border = '2px solid #333';
        this.viewport.style.backgroundColor = '#ffffff';
        this.viewport.style.zIndex = '0';
        this.world.appendChild(this.viewport);
        
        // Render all elements
        activeDisplay.rectangles
            .sort((a, b) => (a.z_index || 1) - (b.z_index || 1))
            .forEach(element => {
                this.renderElement(element);
            });
    }

    loadFromSimulation() {
        if (!this.monacoEditor) return;

        // Skip reloading if we're currently updating properties to prevent position reset
        if (this.isUpdatingProperties) {
            return;
        }

        try {
            const jsonText = this.monacoEditor.getValue();
            const data = JSON.parse(stripJsonComments(jsonText));

            // Access the nested simulation object, or use data directly if not wrapped
            const simulation = data.simulation || data;

            // For backward compatibility, check both new (nested) and old (root) locations
            const displays = simulation.displays || data.displays;

            // Clear existing data first to prevent stale data from previous simulations
            const previousDisplayIds = this.displays.map(d => d.id);
            this.displays = [];
            this.selectedRectId = null;

            if (displays && Array.isArray(displays)) {
                // Ensure numeric values are properly preserved during JSON loading
                this.displays = displays.map(display => ({
                    ...display,
                    rectangles: display.rectangles.map(rect => ({
                        ...rect,
                        bounds: {
                            x: typeof rect.bounds.x === 'number' ? rect.bounds.x : parseFloat(rect.bounds.x) || 0,
                            y: typeof rect.bounds.y === 'number' ? rect.bounds.y : parseFloat(rect.bounds.y) || 0,
                            width: typeof rect.bounds.width === 'number' ? rect.bounds.width : parseFloat(rect.bounds.width) || 100,
                            height: typeof rect.bounds.height === 'number' ? rect.bounds.height : parseFloat(rect.bounds.height) || 30
                        },
                        z_index: typeof rect.z_index === 'number' ? rect.z_index : parseInt(rect.z_index) || 1
                    }))
                }));
            }

            // Reset active display ID if:
            // 1. No displays exist (set to null)
            // 2. Current active display no longer exists in new simulation (reset to first)
            // 3. The set of display IDs has changed (new simulation loaded)
            if (this.displays.length === 0) {
                this.activeDisplayId = null;
            } else {
                const currentDisplayIds = this.displays.map(d => d.id);
                const displayIdsChanged = previousDisplayIds.length !== currentDisplayIds.length ||
                    !previousDisplayIds.every(id => currentDisplayIds.includes(id));

                if (displayIdsChanged || !this.displays.find(d => d.id === this.activeDisplayId)) {
                    // New simulation or current display no longer exists - reset to first display
                    this.activeDisplayId = this.displays[0].id;
                }
            }

            // Always update UI to reflect current state (even if displays is empty)
            this.updateDisplaySelect();
            this.renderActiveDisplay();
            this.renderPropertiesPanel();
        } catch (e) {
            // The JSON is not parseable (for example mid-edit); keep the current canvas
        }
    }

    writeToSimulation(simulation) {
        simulation.displays = this.displays;
    }

    // Zoom buttons and the wheel scale linearly here, unlike the other canvases
    zoomIn() {
        this.view.scale = Math.min(this.view.scale * 1.2, 3);
        this.updateViewTransform();
    }

    zoomOut() {
        this.view.scale = Math.max(this.view.scale / 1.2, 0.1);
        this.updateViewTransform();
    }

    // Fits the selected element when there is one, otherwise the whole viewport
    getZoomToFitTarget() {
        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return null;

        const selectedElement = this.selectedRectId
            ? activeDisplay.rectangles.find((element) => element.id === this.selectedRectId)
            : null;
        const targetBounds = selectedElement?.bounds || {
            x: 0,
            y: 0,
            width: activeDisplay.viewport.width,
            height: activeDisplay.viewport.height
        };

        return {
            x: targetBounds.x,
            y: targetBounds.y,
            width: targetBounds.width,
            height: targetBounds.height,
            maxScale: selectedElement ? 3 : 2
        };
    }

    onCanvasWheel(e) {
        e.preventDefault();
        const rect = this.canvasRect || this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const oldScale = this.view.scale;
        const zoomSpeed = 0.001;
        const delta = -e.deltaY * zoomSpeed * this.view.scrollSensitivity;
        
        this.view.scale = Math.max(0.1, Math.min(3, this.view.scale + delta));
        
        const scaleDiff = this.view.scale - oldScale;
        this.view.x -= (mouseX - this.view.x) * scaleDiff / oldScale;
        this.view.y -= (mouseY - this.view.y) * scaleDiff / oldScale;

        this.updateViewTransform();
    }

    handleEditorShortcut(e) {
        // Delete element
        if (e.key === 'Delete' && this.selectedRectId) {
            e.preventDefault();
            this.deleteElement(this.selectedRectId);
            return;
        }

        // Duplicate element (Ctrl/Cmd + D)
        if ((e.ctrlKey || e.metaKey) && e.key === 'd' && this.selectedRectId) {
            e.preventDefault();
            const activeDisplay = this.getActiveDisplay();
            const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
            if (element) {
                this.duplicateElement(element);
            }
            return;
        }

        // Copy element (Ctrl/Cmd + C)
        if ((e.ctrlKey || e.metaKey) && e.key === 'c' && this.selectedRectId) {
            e.preventDefault();
            const activeDisplay = this.getActiveDisplay();
            const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
            if (element) {
                this.copiedElement = JSON.parse(JSON.stringify(element));
            }
            return;
        }

        // Paste element (Ctrl/Cmd + V)
        if ((e.ctrlKey || e.metaKey) && e.key === 'v' && this.copiedElement) {
            e.preventDefault();
            const newElement = {
                ...JSON.parse(JSON.stringify(this.copiedElement)),
                id: 'element_' + Date.now(),
                bounds: {
                    ...this.copiedElement.bounds,
                    x: this.copiedElement.bounds.x + 20,
                    y: this.copiedElement.bounds.y + 20
                }
            };
            const activeDisplay = this.getActiveDisplay();
            if (activeDisplay) {
                activeDisplay.rectangles.push(newElement);
                this.renderElement(newElement);
                this.selectElement(newElement.id);
                this.updateSimulationJson();
            }
            return;
        }

        // Arrow key nudging
        if (this.selectedRectId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            const activeDisplay = this.getActiveDisplay();
            const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
            if (element) {
                const shift = e.shiftKey ? 10 : 1;
                if (e.key === 'ArrowUp') element.bounds.y -= shift;
                if (e.key === 'ArrowDown') element.bounds.y += shift;
                if (e.key === 'ArrowLeft') element.bounds.x -= shift;
                if (e.key === 'ArrowRight') element.bounds.x += shift;
                this.renderElement(element);
                this.renderPropertiesPanel();
                this.updateSimulationJson();
            }
            return;
        }
    }

    // Elements are only frozen once a drag actually starts
    stopTransitionsBeforeDrag() {}

    freezeActiveItem(gesture) {
        super.freezeActiveItem(gesture);
        if (gesture === 'dragging' && this.activeRectEl) {
            this.activeRectEl.style.boxShadow = 'none';
        }
    }

    releaseActiveItem(gesture) {
        super.releaseActiveItem(gesture);
        if (gesture === 'dragging' && this.activeRectEl) {
            this.activeRectEl.style.boxShadow = '';
        }
    }

    commitDrag(position) {
        const activeDisplay = this.getActiveDisplay();
        const element = activeDisplay?.rectangles.find(r => r.id === this.selectedRectId);
        if (element) {
            element.bounds.x = position.x;
            element.bounds.y = position.y;
            this.updateSimulationJson();
            this.renderPropertiesPanel();
        }
    }

    refreshFromSimulation() {
        // Called by simulation player when display elements might have moved
        // Refresh the displays and re-render the active display
        this.loadFromSimulation();
        
        // Re-render the active display to show any moved elements
        this.renderActiveDisplay();
        
        // Refresh properties panel if needed
        this.renderPropertiesPanel();
    }

    // Alignment and layout tools
    alignLeft(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const minX = Math.min(...elements.map(e => e.bounds.x));
        elements.forEach(e => {
            e.bounds.x = minX;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }

    alignRight(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const maxRight = Math.max(...elements.map(e => e.bounds.x + e.bounds.width));
        elements.forEach(e => {
            e.bounds.x = maxRight - e.bounds.width;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }

    alignTop(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const minY = Math.min(...elements.map(e => e.bounds.y));
        elements.forEach(e => {
            e.bounds.y = minY;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }

    alignBottom(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const maxBottom = Math.max(...elements.map(e => e.bounds.y + e.bounds.height));
        elements.forEach(e => {
            e.bounds.y = maxBottom - e.bounds.height;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }

    alignCenterHorizontal(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const minX = Math.min(...elements.map(e => e.bounds.x));
        const maxRight = Math.max(...elements.map(e => e.bounds.x + e.bounds.width));
        const centerX = (minX + maxRight) / 2;

        elements.forEach(e => {
            e.bounds.x = centerX - e.bounds.width / 2;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }

    alignCenterVertical(elementIds = null) {
        const ids = elementIds || (this.selectedRectId ? [this.selectedRectId] : []);
        if (ids.length === 0) return;

        const activeDisplay = this.getActiveDisplay();
        if (!activeDisplay) return;

        const elements = activeDisplay.rectangles.filter(r => ids.includes(r.id));
        if (elements.length === 0) return;

        const minY = Math.min(...elements.map(e => e.bounds.y));
        const maxBottom = Math.max(...elements.map(e => e.bounds.y + e.bounds.height));
        const centerY = (minY + maxBottom) / 2;

        elements.forEach(e => {
            e.bounds.y = centerY - e.bounds.height / 2;
            this.renderElement(e);
        });
        this.updateSimulationJson();
        this.renderPropertiesPanel();
    }
}

// Export for global use
window.DisplayEditor = DisplayEditor;
