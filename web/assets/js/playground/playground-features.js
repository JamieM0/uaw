// Playground Features - Tutorial, LLM integration, and other features
// Universal Automation Wiki - Simulation Playground

// Constants
const LLM_MAX_CONTEXT_SIZE = 50000; // Max characters for LLM context
const LLM_RESPONSE_TIMEOUT = 30000; // 30 seconds timeout for LLM responses
const LLM_MAX_INPUT_LENGTH = 1000; // Max characters for user input

// Initialize tutorial system
function initializeTutorial() {
    try {
        // Check for required dependencies
        if (!tutorialData) {
            console.warn('Tutorial data not loaded - tutorial feature unavailable');
            return false;
        }

        if (!editor) {
            console.warn('Editor not initialized - tutorial feature unavailable');
            return false;
        }

        // Get required DOM elements
        const playgroundElements = {
            panel: document.getElementById('tutorial-panel'),
            title: document.getElementById('tutorial-title'),
            instructions: document.getElementById('tutorial-instructions'),
            status: document.getElementById('tutorial-status'),
            nextBtn: document.getElementById('tutorial-next-btn'),
            prevBtn: document.getElementById('tutorial-prev-btn'),
            skipBtn: document.getElementById('tutorial-skip-btn'),
            exitBtn: document.getElementById('tutorial-exit-btn')
        };

        // Check if all required elements exist
        const missingElements = Object.entries(playgroundElements)
            .filter(([key, element]) => key !== 'skipBtn' && !element)
            .map(([key]) => key);

        if (missingElements.length > 0) {
            console.error('Tutorial initialization failed - missing elements:', missingElements);
            return false;
        }

        const startTutorialFlow = () => {
            if (typeof closeAllPlaygroundDropdowns === 'function') {
                closeAllPlaygroundDropdowns();
            }
            tutorialManager.start();
        };

        // Initialize tutorial manager
        tutorialManager = new TutorialManager(tutorialData, editor, playgroundElements);
        window.tutorialManager = tutorialManager;
        window.startTutorial = startTutorialFlow;

        // Set up event listener
        const startBtn = document.getElementById('start-tutorial-btn');
        if (startBtn) {
            startBtn.addEventListener('click', (e) => {
                e.preventDefault();
                startTutorialFlow();
            });

            return true;
        } else {
            console.error('Tutorial start button not found');
            return false;
        }
    } catch (error) {
        console.error('Tutorial initialization error:', error);
        return false;
    }
}

// Initialize auto-validation toggle functionality
function initializeAutoValidationToggle() {
    try {
        // Initialize auto-validation as enabled by default
        if (window.autoValidationEnabled === undefined) {
            window.autoValidationEnabled = true;
        }

        const toggleBtn = document.getElementById('toggle-auto-validate-btn');
        const runValidationBtn = document.getElementById('run-validation-btn');

        if (!toggleBtn || !runValidationBtn) {
            console.warn('Auto-validation toggle unavailable - missing required buttons');
            return false;
        }

        function updateToggleUI() {
            if (window.autoValidationEnabled) {
                toggleBtn.textContent = 'Disable Auto-Validate';
                toggleBtn.setAttribute('aria-label', 'Disable automatic validation');
                runValidationBtn.style.display = 'none';
            } else {
                toggleBtn.textContent = 'Enable Auto-Validate';
                toggleBtn.setAttribute('aria-label', 'Enable automatic validation');
                runValidationBtn.style.display = 'inline-block';
            }
        }

        // Set initial UI state
        updateToggleUI();

        // Handle toggle button click
        toggleBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof closeAllPlaygroundDropdowns === 'function') {
                closeAllPlaygroundDropdowns();
            }

            window.autoValidationEnabled = !window.autoValidationEnabled;
            updateToggleUI();

            // If auto-validation was re-enabled, run validation immediately
            if (window.autoValidationEnabled && typeof validateJSON === 'function') {
                try {
                    validateJSON();
                } catch (error) {
                    console.error('Validation error:', error);
                }
            }
        });

        // Handle manual run validation button click
        runValidationBtn.addEventListener('click', () => {
            if (typeof runManualValidation === 'function') {
                try {
                    runManualValidation();
                } catch (error) {
                    console.error('Manual validation error:', error);
                }
            }
        });

        return true;

    } catch (error) {
        console.error('Auto-validation toggle initialization error:', error);
        return false;
    }
}

// Initialize toggle when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Wait a bit to ensure other components are initialized
    setTimeout(() => {
        try {
            initializeAutoValidationToggle();
        } catch (error) {
            console.error('Error during auto-validation toggle initialization:', error);
        }
    }, 100);
});
