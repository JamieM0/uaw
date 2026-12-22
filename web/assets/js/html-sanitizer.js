// HTML Sanitizer Utility - Prevents XSS vulnerabilities
// Universal Automation Wiki - Security Utilities

/**
 * Sanitizes HTML content by escaping dangerous characters
 * @param {string} unsafe - The unsafe HTML string to sanitize
 * @returns {string} - The sanitized HTML string
 */
function sanitizeHTML(unsafe) {
    // Accept numbers and other primitive values by coercing to string.
    // Preserve previous behavior for null/undefined by returning an empty string.
    if (unsafe === null || unsafe === undefined) {
        return '';
    }

    // Coerce to string so numeric values (like utilization percentages) are preserved
    // and then escape dangerous characters.
    const safeStr = String(unsafe);

    return safeStr
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/\//g, '&#x2F;');
}

// Make functions available globally
if (typeof window !== 'undefined') {
    window.sanitizeHTML = sanitizeHTML;
}