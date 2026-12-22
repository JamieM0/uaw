// Shared behaviour of the three Studio canvas editors (Physical, Digital, Displays):
// pan and zoom, selection, drawing, dragging, resizing, snapping and the link to the JSON editor.
// Each subclass supplies its own item model, rendering and persistence, and sets the
// configuration properties below in its constructor.
class CanvasEditorBase {
    constructor() {
        this.canvas = null;
        this.propsPanel = null;
        this.monacoEditor = null;
        this.world = null;

        // Configuration, overridden per editor
        this.worldClassName = '';         // class of the pan/zoom container
        this.itemSelector = '';           // matches every item on the canvas
        this.drawingRectClass = '';       // class of the rubber-band rectangle
        this.panningBodyClass = '';       // body class while the canvas is panned
        this.tabName = null;              // data-tab of the editor's tab; null means always active
        this.logPrefix = '';
        this.minItemSize = 10;            // smallest width or height a resize may produce (world px)
        this.wheelBaseSpeed = 0.014;
        this.editorReloadDelay = 50;      // ms to wait after a JSON edit before reloading
        this.resizeLabelBackground = 'rgba(0, 123, 255, 0.9)';
        // true: a resize snap changes nothing but the edge being dragged. The opposite edge stays
        // where it is and the other dimension is left alone, even below minItemSize.
        this.resizeSnapMovesOnlyDraggedEdge = false;

        this.isDrawing = false;
        this.isDragging = false;
        this.isPreparingToDrag = false;
        this.isResizing = false;
        this.isPreparingToResize = false;
        this.activeRectEl = null;
        this.selectedRectId = null;
        this.startCoords = { x: 0, y: 0 };
        this.dragOffset = { x: 0, y: 0 };
        this.currentDragPosition = { x: 0, y: 0 };
        this.initialMousePosition = { x: 0, y: 0 };
        this.resizeDirection = null; // 'n','s','e','w','ne','nw','se','sw'
        this.resizeStartRect = null; // {x,y,width,height}
        this.resizeLabelEl = null;   // size indicator during resize

        this.isUpdatingJson = false;
        this.hasInitiallyLoaded = false;

        // Canvas bounds, cached by the editors that call cacheCanvasRect()
        this.canvasRect = null;

        // Debouncing for JSON updates
        this.updateSimulationJsonTimeout = null;

        this.snapSettings = {
            xEnabled: false,
            yEnabled: false,
            tolerance: 10
        };

        this.view = {
            scale: 1,
            x: 0,
            y: 0,
            isPanning: false,
            lastPan: { x: 0, y: 0 },
            scrollSensitivity: 1
        };

        // Space key timing for quick tap detection
        this.spaceKeyState = {
            isDown: false,
            downTime: 0,
            panActivated: false
        };

        // Sources that currently want animations disabled
        this.animationDisablers = new Set();
    }

    // ----- Set-up -----

    initialize(canvasEl, propsPanelEl, editor) {
        this.mount(canvasEl, propsPanelEl, editor);
        this.setupEventListeners();
        this.loadFromSimulation();
        this.watchEditorChanges();
    }

    mount(canvasEl, propsPanelEl, editor) {
        this.canvas = canvasEl;
        this.propsPanel = propsPanelEl;
        this.monacoEditor = editor;
        this.createWorld();
    }

    createWorld() {
        this.world = document.createElement('div');
        this.world.className = this.worldClassName;
        this.canvas.appendChild(this.world);
    }

    // Reload the canvas when the JSON changes, unless this editor made the change
    watchEditorChanges() {
        if (this.monacoEditor && this.monacoEditor.onDidChangeModelContent) {
            this.monacoEditor.onDidChangeModelContent(() => {
                if (!this.isWritingToEditor()) {
                    setTimeout(() => this.reloadAfterEditorChange(), this.editorReloadDelay);
                }
            });
        }
    }

    isWritingToEditor() {
        return this.isUpdatingJson;
    }

    reloadAfterEditorChange() {
        this.loadFromSimulation();
        this.renderPropertiesPanel();
    }

    bindCanvasEvents() {
        this.canvas.addEventListener('mousedown', this.onCanvasMouseDown.bind(this));
        this.canvas.addEventListener('wheel', this.onCanvasWheel.bind(this), { passive: false });
        document.addEventListener('mousemove', this.onMouseMove.bind(this));
        document.addEventListener('mouseup', this.onMouseUp.bind(this));
        document.addEventListener('keydown', this.onKeyDown.bind(this));
        document.addEventListener('keyup', this.onKeyUp.bind(this));
    }

    // Cache canvas bounds now and on every window resize
    cacheCanvasRect() {
        this.updateCanvasRect();
        window.addEventListener('resize', () => this.updateCanvasRect());
    }

    updateCanvasRect() {
        if (this.canvas) {
            this.canvasRect = this.canvas.getBoundingClientRect();
        }
    }

    bindZoomButtons(zoomInId, zoomOutId, zoomFitId) {
        const zoomInBtn = document.getElementById(zoomInId);
        const zoomOutBtn = document.getElementById(zoomOutId);
        const zoomFitBtn = document.getElementById(zoomFitId);

        if (zoomInBtn) zoomInBtn.addEventListener('click', () => this.zoomIn());
        if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => this.zoomOut());
        if (zoomFitBtn) zoomFitBtn.addEventListener('click', () => this.zoomToFit());
    }

    bindScrollSensitivity(sliderId) {
        const slider = document.getElementById(sliderId);
        if (slider) {
            this.view.scrollSensitivity = parseFloat(slider.value);
            slider.addEventListener('input', (e) => {
                this.view.scrollSensitivity = parseFloat(e.target.value);
            });
        }
    }

    // Snapping options start from the current state of their controls
    bindSnapControls(snapXId, snapYId, toleranceId) {
        const snapXCheckbox = document.getElementById(snapXId);
        const snapYCheckbox = document.getElementById(snapYId);
        const snapToleranceInput = document.getElementById(toleranceId);

        if (snapXCheckbox) {
            this.snapSettings.xEnabled = snapXCheckbox.checked;
            snapXCheckbox.addEventListener('change', (e) => {
                this.snapSettings.xEnabled = e.target.checked;
            });
        }

        if (snapYCheckbox) {
            this.snapSettings.yEnabled = snapYCheckbox.checked;
            snapYCheckbox.addEventListener('change', (e) => {
                this.snapSettings.yEnabled = e.target.checked;
            });
        }

        if (snapToleranceInput) {
            this.snapSettings.tolerance = parseInt(snapToleranceInput.value) || 10;
            snapToleranceInput.addEventListener('change', (e) => {
                this.snapSettings.tolerance = parseInt(e.target.value);
            });
        }
    }

    // ----- Animations -----

    disableAnimations(source) {
        this.animationDisablers.add(source);
        document.body.classList.add('disable-animations');
    }

    enableAnimations(source) {
        this.animationDisablers.delete(source);
        if (this.animationDisablers.size === 0) {
            document.body.classList.remove('disable-animations');
        }
    }

    // ----- JSON -----

    // Debounced write of this editor's part of the simulation back to the JSON editor.
    // Subclasses implement writeToSimulation(simulation).
    updateSimulationJson() {
        if (this.isUpdatingJson || !this.monacoEditor) return;

        // Debounce to prevent excessive updates and infinite loops
        if (this.updateSimulationJsonTimeout) {
            clearTimeout(this.updateSimulationJsonTimeout);
        }

        this.updateSimulationJsonTimeout = setTimeout(() => {
            try {
                const data = JSON.parse(stripJsonComments(this.monacoEditor.getValue()));

                if (!data.simulation) {
                    data.simulation = {};
                }
                this.writeToSimulation(data.simulation);

                this.isUpdatingJson = true;
                this.monacoEditor.setValue(JSON.stringify(data, null, 2));
                this.isUpdatingJson = false;
            } catch (e) {
                console.error(`${this.logPrefix}: Error updating simulation JSON:`, e);
            }
        }, 50); // 50ms debounce for better responsiveness
    }

    // ----- Coordinates and measurements -----

    screenToWorldCoordinates(clientX, clientY) {
        const rect = this.canvasRect || this.canvas.getBoundingClientRect();
        return {
            x: (clientX - rect.left - this.view.x) / this.view.scale,
            y: (clientY - rect.top - this.view.y) / this.view.scale
        };
    }

    // How a pixel length is read back from an inline style
    parsePx(value) {
        return parseFloat(value);
    }

    // Position and size of an item in world px, from its inline styles
    readStyleRect(el) {
        return {
            x: this.parsePx(el.style.left) || 0,
            y: this.parsePx(el.style.top) || 0,
            width: this.parsePx(el.style.width) || el.offsetWidth,
            height: this.parsePx(el.style.height) || el.offsetHeight
        };
    }

    // Edges of an item in whole world px
    getWorldBounds(element) {
        const left = parseInt(element.style.left) || 0;
        const top = parseInt(element.style.top) || 0;
        const width = parseInt(element.style.width) || 0;
        const height = parseInt(element.style.height) || 0;

        return {
            left: left,
            top: top,
            right: left + width,
            bottom: top + height
        };
    }

    // Edges a resized item may snap to
    getResizeSnapBounds(element) {
        const rect = this.readStyleRect(element);
        return { left: rect.x, right: rect.x + rect.width, top: rect.y, bottom: rect.y + rect.height };
    }

    getOtherItemBounds(readBounds) {
        const bounds = [];
        document.querySelectorAll(this.itemSelector).forEach(el => {
            if (el === this.activeRectEl) return;
            bounds.push(readBounds(el));
        });
        return bounds;
    }

    // Topmost item under the pointer (highest z-index)
    getTopElementAt(clientX, clientY) {
        const elements = document.querySelectorAll(this.itemSelector);
        let topElement = null;
        let maxZIndex = -1;

        elements.forEach(el => {
            const rect = el.getBoundingClientRect();
            if (clientX >= rect.left && clientX <= rect.right &&
                clientY >= rect.top && clientY <= rect.bottom) {
                const zIndex = parseInt(getComputedStyle(el).zIndex) || 0;
                if (zIndex > maxZIndex) {
                    maxZIndex = zIndex;
                    topElement = el;
                }
            }
        });

        return topElement;
    }

    // Which edge or corner of an item the pointer is near: 'n','s','e','w','ne','nw','se','sw' or null
    getResizeDirection(e, rectEl, threshold = 12) {
        const rect = rectEl.getBoundingClientRect();
        const nearLeft = (e.clientX - rect.left) <= threshold;
        const nearRight = (rect.right - e.clientX) <= threshold;
        const nearTop = (e.clientY - rect.top) <= threshold;
        const nearBottom = (rect.bottom - e.clientY) <= threshold;

        let dir = null;
        if (nearTop && nearLeft) dir = 'nw';
        else if (nearTop && nearRight) dir = 'ne';
        else if (nearBottom && nearLeft) dir = 'sw';
        else if (nearBottom && nearRight) dir = 'se';
        else if (nearLeft) dir = 'w';
        else if (nearRight) dir = 'e';
        else if (nearTop) dir = 'n';
        else if (nearBottom) dir = 's';

        return dir;
    }

    isTabActive() {
        if (!this.tabName) return true;
        const tab = document.querySelector(`[data-tab="${this.tabName}"]`);
        return tab && tab.classList.contains('active');
    }

    // ----- View -----

    updateViewTransform() {
        if (this.world) {
            this.world.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.scale})`;
            // Update CSS custom property for dynamic font scaling
            this.world.style.setProperty('--current-zoom-scale', this.view.scale);
            // Update font-specific zoom scale with slower increase curve (40% reduction)
            const fontZoomScale = Math.pow(this.view.scale, 0.6);
            this.world.style.setProperty('--current-font-zoom-scale', fontZoomScale);
        }
    }

    // Applies a changed zoom level. fromWheel is true for mouse-wheel zooming.
    applyZoom(fromWheel) {
        this.updateViewTransform();
    }

    zoomIn() {
        this.zoomAboutCenter(Math.min(5, this.view.scale * 1.2)); // 20% zoom in, capped at 5x
    }

    zoomOut() {
        this.zoomAboutCenter(Math.max(0.1, this.view.scale * 0.833)); // ~20% zoom out (1/1.2), capped at 0.1x
    }

    zoomAboutCenter(newScale) {
        const canvasRect = this.canvas.getBoundingClientRect();
        const centerX = canvasRect.width / 2;
        const centerY = canvasRect.height / 2;

        const oldScale = this.view.scale;
        this.view.scale = newScale;

        this.view.x = centerX - (centerX - this.view.x) * (this.view.scale / oldScale);
        this.view.y = centerY - (centerY - this.view.y) * (this.view.scale / oldScale);

        this.applyZoom(false);
    }

    // Fits the area returned by getZoomToFitTarget(): {x, y, width, height, maxScale} in world px,
    // or null when there is nothing to fit.
    zoomToFit() {
        const target = this.getZoomToFitTarget();
        if (!target) {
            this.view.scale = 1;
            this.view.x = 0;
            this.view.y = 0;
            this.applyZoom(false);
            return;
        }

        const canvasRect = this.canvas.getBoundingClientRect();
        const padding = 50;

        const scaleX = (canvasRect.width - padding * 2) / target.width;
        const scaleY = (canvasRect.height - padding * 2) / target.height;
        this.view.scale = Math.min(scaleX, scaleY, target.maxScale);

        this.view.x = (canvasRect.width - target.width * this.view.scale) / 2 - target.x * this.view.scale;
        this.view.y = (canvasRect.height - target.height * this.view.scale) / 2 - target.y * this.view.scale;

        this.applyZoom(false);
    }

    onCanvasWheel(e) {
        e.preventDefault();

        // Detect scroll magnitude - different devices send different deltaY values
        const rawDelta = Math.abs(e.deltaY);
        const isTrackpad = rawDelta < 50; // Trackpads typically send smaller values

        // Normalize delta magnitude to a reasonable range
        let normalizedDelta = Math.min(rawDelta / 100, 3); // Cap at 3x for very sensitive mice
        if (isTrackpad) {
            normalizedDelta = Math.min(rawDelta / 10, 1); // More gentle for trackpads
        }

        const direction = e.deltaY > 0 ? -1 : 1;
        const oldScale = this.view.scale;

        // Adaptive zoom speed based on current zoom level
        // At 1x zoom: base speed, at higher zooms: slower, at lower zooms: faster
        const adaptiveSpeed = this.wheelBaseSpeed * Math.pow(this.view.scale, 0.3); // Gentle scaling curve

        // Calculate zoom step with maximum limits
        let zoomStep = direction * adaptiveSpeed * normalizedDelta;

        // Maximum zoom step limits to prevent dramatic jumps
        const maxStep = this.view.scale * 0.15; // Never change more than 15% of current scale
        zoomStep = Math.max(-maxStep, Math.min(maxStep, zoomStep));

        // Apply exponential zoom curve for smoother feel
        if (direction > 0) {
            this.view.scale = Math.min(5, this.view.scale * (1 + Math.abs(zoomStep)));
        } else {
            this.view.scale = Math.max(0.1, this.view.scale / (1 + Math.abs(zoomStep)));
        }

        // Zoom towards the cursor
        const rect = this.canvasRect || this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        this.view.x = mouseX - (mouseX - this.view.x) * (this.view.scale / oldScale);
        this.view.y = mouseY - (mouseY - this.view.y) * (this.view.scale / oldScale);

        this.applyZoom(true);
    }

    // ----- Keyboard -----

    isTypingTarget(e) {
        return e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.contentEditable === 'true';
    }

    onKeyDown(e) {
        // Don't intercept keys if user is typing in an input field
        if (this.isTypingTarget(e)) {
            return;
        }

        // Handle space key for panning or zoom-to-fit
        if (e.code === 'Space' && !this.spaceKeyState.isDown) {
            // Only start new space key handling if this tab is active
            if (!this.isTabActive()) {
                return;
            }
            e.preventDefault();
            this.spaceKeyState.isDown = true;
            this.spaceKeyState.downTime = Date.now();
            this.spaceKeyState.panActivated = false;

            // Start panning after a short delay to allow for quick taps
            setTimeout(() => {
                if (this.spaceKeyState.isDown && !this.view.isPanning) {
                    this.view.isPanning = true;
                    this.spaceKeyState.panActivated = true;
                    this.canvas.style.cursor = 'grab';
                    document.body.classList.add(this.panningBodyClass);
                    this.disableAnimations('space-key-pan');
                }
            }, 150); // 150ms delay to detect quick taps
            return;
        }

        this.handleEditorShortcut(e);
    }

    // Editor-specific keys; called for every key press that is not the start of a Space gesture
    handleEditorShortcut(e) {}

    onKeyUp(e) {
        // Don't intercept space key if user is typing in an input field
        if (this.isTypingTarget(e)) {
            return;
        }

        if (e.code === 'Space' && this.spaceKeyState.isDown) {
            const holdDuration = Date.now() - this.spaceKeyState.downTime;

            // A quick tap (< 150ms) without panning triggers zoom-to-fit, but only on the active tab
            if (holdDuration < 150 && !this.spaceKeyState.panActivated && this.isTabActive()) {
                this.zoomToFit();
            }

            // Clean up panning state regardless
            this.view.isPanning = false;
            this.spaceKeyState.isDown = false;
            this.spaceKeyState.panActivated = false;
            document.body.classList.remove(this.panningBodyClass);
            this.canvas.style.cursor = this.isDrawing ? 'crosshair' : 'default';
            this.enableAnimations('space-key-pan');
        }
    }

    // ----- Selection -----

    // Selector for the element of one item; subclasses override
    itemElementSelector(id) {
        return '';
    }

    selectItem(id) {
        document.querySelectorAll(`${this.itemSelector}.selected`).forEach(el => {
            el.classList.remove('selected');
        });

        const itemEl = document.querySelector(this.itemElementSelector(id));
        if (itemEl) {
            itemEl.classList.add('selected');
        }

        this.selectedRectId = id;
        this.renderPropertiesPanel();
    }

    deselectAll() {
        document.querySelectorAll(`${this.itemSelector}.selected`).forEach(el => {
            el.classList.remove('selected');
        });
        this.selectedRectId = null;
        this.renderPropertiesPanel();
    }

    // ----- Pointer -----

    onMouseMove(e) {
        if (this.view.isPanning) {
            this.panWithPointer(e);
            return;
        }

        if (this.isIdle()) {
            this.updateHoverCursor(e);
        }

        if (this.isDrawingShape() && this.activeRectEl) {
            this.updateDrawingRect(e);
        }

        if (this.isPreparingToResize && this.activeRectEl) {
            if (this.hasMovedPastThreshold(e)) {
                this.startResizing();
            }
        } else if (this.isResizing && this.activeRectEl) {
            this.performResize(e);
        } else if (this.isPreparingToDrag && this.activeRectEl) {
            if (this.hasMovedPastThreshold(e)) {
                this.startDragging();
            }
        }

        if (this.isDragging && this.activeRectEl) {
            this.dragActiveElement(e);
        }
    }

    onMouseUp(e) {
        if (this.view.isPanning) {
            this.endCanvasPan();
            return;
        }

        if (this.isDrawingShape() && this.activeRectEl) {
            this.finishDrawing();
        }

        if (this.isResizing) {
            this.finishResizing();
        } else if (this.isDragging) {
            this.finishDragging();
        } else if (this.isPreparingToDrag || this.isPreparingToResize) {
            // User clicked but didn't drag or resize - just clean up preparation state
            this.isPreparingToDrag = false;
            this.isPreparingToResize = false;
            this.activeRectEl = null;
        }
    }

    // True while a new shape is being drawn or is about to be
    isDrawingShape() {
        return this.isDrawing;
    }

    isIdle() {
        return !this.isDrawingShape() && !this.isDragging && !this.isResizing && !this.isPreparingToDrag && !this.isPreparingToResize;
    }

    // A press becomes a drag or resize once the pointer has moved more than 5 pixels
    hasMovedPastThreshold(e) {
        const deltaX = e.clientX - this.initialMousePosition.x;
        const deltaY = e.clientY - this.initialMousePosition.y;
        return Math.sqrt(deltaX * deltaX + deltaY * deltaY) > 5;
    }

    startCanvasPan(e) {
        this.view.isPanning = true;
        this.view.lastPan = { x: e.clientX, y: e.clientY };
        this.canvas.style.cursor = 'grabbing';
        document.body.classList.add(this.panningBodyClass);
        this.disableAnimations('canvas-pan');
        this.deselectAll();
    }

    panWithPointer(e) {
        this.view.x += e.clientX - this.view.lastPan.x;
        this.view.y += e.clientY - this.view.lastPan.y;
        this.view.lastPan = { x: e.clientX, y: e.clientY };
        this.updateViewTransform();
    }

    endCanvasPan() {
        this.view.isPanning = false;
        this.canvas.style.cursor = 'default';
        document.body.classList.remove(this.panningBodyClass);
        this.enableAnimations('canvas-pan');
    }

    // Show the resize cursor near the edges of the hovered item
    updateHoverCursor(e) {
        const dir = this.getHoverResizeDirection(e);
        this.canvas.style.cursor = dir ? CanvasEditorBase.RESIZE_CURSORS[dir] : 'default';
    }

    getHoverResizeDirection(e) {
        const hoveredEl = this.getTopElementAt(e.clientX, e.clientY);
        return hoveredEl ? this.getResizeDirection(e, hoveredEl) : null;
    }

    // A press on an item starts a resize near its edges and a drag elsewhere
    beginItemGesture(e, rectEl) {
        const dir = this.getResizeDirection(e, rectEl);
        if (dir) {
            this.prepareForResize(e, rectEl, dir);
        } else {
            this.prepareForDrag(e, rectEl);
        }
    }

    // ----- Drawing -----

    enterDrawingMode() {
        this.isDrawing = true;
        this.canvas.style.cursor = 'crosshair';
        this.deselectAll();
    }

    startDrawing(x, y) {
        this.startCoords = { x, y };

        // Create temporary rectangle
        this.activeRectEl = document.createElement('div');
        this.activeRectEl.className = this.drawingRectClass;
        this.placeDrawingRect(this.activeRectEl, x, y);

        // Disable animations during drawing for performance
        this.activeRectEl.style.transition = 'none';
        this.activeRectEl.style.transform = 'none';
        this.activeRectEl.style.boxShadow = 'none';
        this.disableAnimations('drawing');

        this.world.appendChild(this.activeRectEl);
    }

    placeDrawingRect(el, x, y) {
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        el.style.width = '0px';
        el.style.height = '0px';
    }

    // Stretches the rubber-band rectangle to the pointer; returns its new size
    updateDrawingRect(e) {
        const current = this.screenToWorldCoordinates(e.clientX, e.clientY);

        const width = Math.abs(current.x - this.startCoords.x);
        const height = Math.abs(current.y - this.startCoords.y);
        const left = Math.min(this.startCoords.x, current.x);
        const top = Math.min(this.startCoords.y, current.y);

        // Batch style updates for better performance
        this.activeRectEl.style.cssText += `left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px;`;
        return { width, height };
    }

    // Removes the rubber-band rectangle and leaves drawing mode
    endDrawing() {
        this.world.removeChild(this.activeRectEl);
        this.activeRectEl = null;
        this.isDrawing = false;
        this.canvas.style.cursor = 'default';
    }

    // ----- Dragging -----

    prepareForDrag(e, rectEl) {
        this.isPreparingToDrag = true;
        this.activeRectEl = rectEl;
        this.initialMousePosition = { x: e.clientX, y: e.clientY };

        this.stopTransitionsBeforeDrag(rectEl);

        // Drag offset in world coordinates keeps the item aligned with the pointer
        const mouse = this.screenToWorldCoordinates(e.clientX, e.clientY);
        const rectX = this.parsePx(rectEl.style.left) || 0;
        const rectY = this.parsePx(rectEl.style.top) || 0;

        this.dragOffset = {
            x: mouse.x - rectX,
            y: mouse.y - rectY
        };
        this.currentDragPosition = { x: rectX, y: rectY };
    }

    // Transitions are switched off before any movement to prevent lag
    stopTransitionsBeforeDrag(el) {
        el.style.transition = 'none';
        // Force reflow to ensure transition is disabled before any position changes
        el.offsetHeight;
    }

    startDragging() {
        this.isDragging = true;
        this.isPreparingToDrag = false;

        this.freezeActiveItem('dragging');
        if (this.activeRectEl) {
            // Force the browser to apply the frozen state before the item moves
            this.activeRectEl.offsetHeight;
        }
        this.markCanvasDragging();
    }

    markCanvasDragging() {
        this.canvas.style.cursor = 'move';
    }

    // Styles the active item while it follows the pointer. gesture is 'dragging' or 'resizing'.
    freezeActiveItem(gesture) {
        const el = this.activeRectEl;
        if (el) {
            el.style.transition = 'none';
            if (gesture === 'dragging') el.style.transform = 'none';
            el.classList.add(gesture);
        }
        this.disableAnimations(gesture);
    }

    releaseActiveItem(gesture) {
        const el = this.activeRectEl;
        if (el) {
            el.style.transition = '';
            if (gesture === 'dragging') el.style.transform = '';
            el.classList.remove(gesture);
        }
        this.enableAnimations(gesture);
    }

    dragActiveElement(e) {
        const mouse = this.screenToWorldCoordinates(e.clientX, e.clientY);
        const snappedPosition = this.applySnapping(mouse.x - this.dragOffset.x, mouse.y - this.dragOffset.y);

        // Store the current drag position for proper mouse up handling
        this.currentDragPosition = { x: snappedPosition.x, y: snappedPosition.y };
        this.activeRectEl.style.left = `${snappedPosition.x}px`;
        this.activeRectEl.style.top = `${snappedPosition.y}px`;
    }

    // Subclasses implement commitDrag(position) to store the new position
    finishDragging() {
        if (!this.isDragging || !this.selectedRectId) return;

        this.releaseActiveItem('dragging');
        this.commitDrag(this.currentDragPosition);

        this.isDragging = false;
        this.isPreparingToDrag = false;
        this.activeRectEl = null;
        this.canvas.style.cursor = 'default';
    }

    // Snaps a dragged item's edges to the edges of the other items, per enabled axis
    applySnapping(proposedX, proposedY) {
        const snap = this.snapSettings;
        if (!this.activeRectEl || (!snap.xEnabled && !snap.yEnabled)) {
            return { x: proposedX, y: proposedY };
        }

        const activeWidth = parseInt(this.activeRectEl.style.width) || 0;
        const activeHeight = parseInt(this.activeRectEl.style.height) || 0;
        const snapTargets = this.getOtherItemBounds(el => this.getWorldBounds(el));

        // near/far are 'left'/'right' or 'top'/'bottom'. The first target within tolerance wins;
        // the leading edge is tried before the trailing edge.
        const snapAxis = (proposed, size, near, far) => {
            for (const target of snapTargets) {
                if (Math.abs(proposed - target[near]) < snap.tolerance) return target[near];
                if (Math.abs(proposed - target[far]) < snap.tolerance) return target[far];
                if (Math.abs((proposed + size) - target[near]) < snap.tolerance) return target[near] - size;
                if (Math.abs((proposed + size) - target[far]) < snap.tolerance) return target[far] - size;
            }
            return proposed;
        };

        return {
            x: snap.xEnabled ? snapAxis(proposedX, activeWidth, 'left', 'right') : proposedX,
            y: snap.yEnabled ? snapAxis(proposedY, activeHeight, 'top', 'bottom') : proposedY
        };
    }

    // ----- Resizing -----

    prepareForResize(e, rectEl, dir) {
        this.isPreparingToResize = true;
        this.activeRectEl = rectEl;
        this.resizeDirection = dir;
        this.initialMousePosition = { x: e.clientX, y: e.clientY };

        // Capture starting rect in world coordinates (styles are already px relative to world)
        this.resizeStartRect = this.readStyleRect(rectEl);

        this.canvas.style.cursor = CanvasEditorBase.RESIZE_CURSORS[dir] || 'default';
        this.updateResizeLabel(this.resizeStartRect.width, this.resizeStartRect.height);
    }

    startResizing() {
        this.isResizing = true;
        this.isPreparingToResize = false;
        this.freezeActiveItem('resizing');
    }

    performResize(e) {
        if (!this.activeRectEl || !this.resizeStartRect) return;

        const mouse = this.screenToWorldCoordinates(e.clientX, e.clientY);
        const min = this.minItemSize;
        const start = this.resizeStartRect;
        const dir = this.resizeDirection;
        const right = start.x + start.width;
        const bottom = start.y + start.height;
        let newX = start.x, newY = start.y, newW = start.width, newH = start.height;

        if (dir.includes('e')) {
            newW = Math.max(min, mouse.x - start.x);
        }
        if (dir.includes('s')) {
            newH = Math.max(min, mouse.y - start.y);
        }
        if (dir.includes('w')) {
            newX = Math.min(mouse.x, right - min);
            newW = Math.max(min, right - newX);
        }
        if (dir.includes('n')) {
            newY = Math.min(mouse.y, bottom - min);
            newH = Math.max(min, bottom - newY);
        }

        // Snap the moving edges
        const snapped = this.applyResizeSnappingBounds({ x: newX, y: newY, width: newW, height: newH }, dir);
        newX = snapped.x; newY = snapped.y; newW = snapped.width; newH = snapped.height;

        if (this.resizeSnapMovesOnlyDraggedEdge) {
            // Re-enforce minimums against the fixed opposite edges
            if (dir.includes('w')) {
                newX = Math.min(newX, right - min);
                newW = Math.max(min, right - newX);
            }
            if (dir.includes('n')) {
                newY = Math.min(newY, bottom - min);
                newH = Math.max(min, bottom - newY);
            }
        }

        this.activeRectEl.style.left = `${newX}px`;
        this.activeRectEl.style.top = `${newY}px`;
        this.activeRectEl.style.width = `${newW}px`;
        this.activeRectEl.style.height = `${newH}px`;

        this.updateResizeLabel(newW, newH);
    }

    resizeSnapTolerance() {
        return this.snapSettings.tolerance || 10;
    }

    // Apply snapping while resizing, so the moving edges align with nearby edges.
    // bounds: {x, y, width, height} in world px
    // dir: one of 'n','s','e','w','ne','nw','se','sw'
    applyResizeSnappingBounds(bounds, dir) {
        const snap = this.snapSettings;
        if (!snap.xEnabled && !snap.yEnabled) return bounds;

        const tolerance = this.resizeSnapTolerance();
        const min = this.minItemSize;
        const targets = this.getOtherItemBounds(el => this.getResizeSnapBounds(el));

        let { x, y, width, height } = bounds;
        const right = x + width;
        const bottom = y + height;

        // near/far are 'left'/'right' or 'top'/'bottom'. Returns the first target edge within
        // tolerance of the moving edge, or null.
        const findEdge = (edge, near, far) => {
            for (const t of targets) {
                if (Math.abs(edge - t[near]) <= tolerance) return t[near];
                if (Math.abs(edge - t[far]) <= tolerance) return t[far];
            }
            return null;
        };
        const onlyDraggedEdge = this.resizeSnapMovesOnlyDraggedEdge;
        const limitOrigin = (edge, farEdge) => onlyDraggedEdge ? Math.min(farEdge - min, edge) : edge;

        // Horizontal snapping (left/right edges)
        if (snap.xEnabled) {
            if (dir.includes('w')) {
                const edge = findEdge(x, 'left', 'right');
                if (edge !== null) { x = limitOrigin(edge, right); width = Math.max(min, right - x); }
            }
            if (dir.includes('e')) {
                const edge = findEdge(right, 'left', 'right');
                if (edge !== null) width = Math.max(min, edge - x);
            }
        }

        // Vertical snapping (top/bottom edges)
        if (snap.yEnabled) {
            if (dir.includes('n')) {
                const edge = findEdge(y, 'top', 'bottom');
                if (edge !== null) { y = limitOrigin(edge, bottom); height = Math.max(min, bottom - y); }
            }
            if (dir.includes('s')) {
                const edge = findEdge(bottom, 'top', 'bottom');
                if (edge !== null) height = Math.max(min, edge - y);
            }
        }

        if (!onlyDraggedEdge) {
            // Enforce minimums on both dimensions
            width = Math.max(min, width);
            height = Math.max(min, height);
        }
        return { x, y, width, height };
    }

    // Subclasses implement commitResize() to store the new bounds of this.activeRectEl
    finishResizing() {
        if (!this.isResizing) return;

        this.releaseActiveItem('resizing');
        this.commitResize();
        this.resetResizeState();
        this.activeRectEl = null;
    }

    resetResizeState() {
        this.hideResizeLabel();
        this.isResizing = false;
        this.isPreparingToResize = false;
        this.resizeDirection = null;
        this.resizeStartRect = null;
        this.canvas.style.cursor = 'default';
    }

    // Shows the size of the item being resized; editors that show a label override this
    updateResizeLabel(width, height) {}

    showResizeLabel(anchorEl, text) {
        // Remove existing label if it exists
        this.hideResizeLabel();

        // Create new label positioned relative to world, not the element
        this.resizeLabelEl = document.createElement('div');
        this.resizeLabelEl.className = 'dimension-text';
        this.resizeLabelEl.style.position = 'absolute';
        this.resizeLabelEl.style.zIndex = '1001';
        this.resizeLabelEl.style.pointerEvents = 'none';
        this.resizeLabelEl.style.background = this.resizeLabelBackground;
        this.resizeLabelEl.style.color = '#ffffff';
        this.resizeLabelEl.style.padding = '2px 6px';
        this.resizeLabelEl.style.borderRadius = '4px';
        this.resizeLabelEl.style.fontSize = '11px';
        this.resizeLabelEl.style.fontWeight = '600';
        this.resizeLabelEl.style.whiteSpace = 'nowrap';
        this.resizeLabelEl.textContent = text;

        // Position label above the element in world coordinates
        const elementX = this.parsePx(anchorEl.style.left) || 0;
        const elementY = this.parsePx(anchorEl.style.top) || 0;
        this.resizeLabelEl.style.left = `${elementX}px`;
        this.resizeLabelEl.style.top = `${elementY - 25}px`;

        // Append to the world container, not the element
        this.world.appendChild(this.resizeLabelEl);
    }

    hideResizeLabel() {
        if (this.resizeLabelEl && this.resizeLabelEl.parentElement) {
            this.resizeLabelEl.parentElement.removeChild(this.resizeLabelEl);
        }
        this.resizeLabelEl = null;
    }
}

CanvasEditorBase.RESIZE_CURSORS = {
    n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
    ne: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize', sw: 'nesw-resize'
};

window.CanvasEditorBase = CanvasEditorBase;
