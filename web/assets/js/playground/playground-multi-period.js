// Playground Multi-Period - Multi-day simulation engine
// Universal Automation Wiki - Simulation Playground

/**
 * Pre-process JSON to convert date expressions outside of strings into quoted strings
 * Example: { "date": date.today + 5 } => { "date": "date.today + 5" }
 */
function preprocessDateExpressions(jsonString) {
    // Pattern to match date expressions that are NOT already in quotes
    // Matches patterns like: date.today, date.start, date.today + 5, date.start - 3
    const dateExprPattern = /:\s*(date\.(today|start)(?:\s*[+\-]\s*\d+)?)\s*([,\}])/g;

    // Replace unquoted date expressions with quoted versions
    return jsonString.replace(dateExprPattern, ': "$1"$3');
}

/**
 * Parse date expressions like "date.today", "date.start", "date.today + 5", "date.start + 3", "2025-01-15"
 */
function parseDateExpression(expr, baseDate = null, startDate = null) {
    if (!expr) return null;

    // If it's already a Date object, return it
    if (expr instanceof Date) return Number.isNaN(expr.getTime()) ? null : new Date(expr);

    const trimmed = typeof expr === 'string' ? expr.trim() : '';

    // If it's a string in YYYY-MM-DD format, parse it directly
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const date = new Date(`${trimmed}T00:00:00`);
        const [year, month, day] = trimmed.split('-').map(Number);
        if (Number.isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day) return null;
        return date;
    }

    // If it's a string with date.start (refers to start_date from simulation_config)
    if (trimmed.startsWith('date.start')) {
        const start = new Date(startDate || baseDate || new Date());
        if (Number.isNaN(start.getTime())) return null;
        start.setHours(0, 0, 0, 0);

        // Check for arithmetic operations (date.start + 5, date.start - 3)
        const match = trimmed.match(/^date\.start(?:\s*([+\-])\s*(\d+))?$/);
        if (match) {
            const operator = match[1];
            const days = parseInt(match[2]);
            const result = new Date(start);
            if (operator === '+') {
                result.setDate(result.getDate() + days);
            } else {
                result.setDate(result.getDate() - days);
            }
            return result;
        }

        // Just "date.start"
        return start;
    }

    // If it's a string with date.today
    if (trimmed.startsWith('date.today')) {
        const today = new Date(baseDate || new Date());
        if (Number.isNaN(today.getTime())) return null;
        today.setHours(0, 0, 0, 0);

        // Check for arithmetic operations (date.today + 5, date.today - 3)
        const match = trimmed.match(/^date\.today(?:\s*([+\-])\s*(\d+))?$/);
        if (match) {
            const operator = match[1];
            const days = parseInt(match[2]);
            const result = new Date(today);
            if (operator === '+') {
                result.setDate(result.getDate() + days);
            } else {
                result.setDate(result.getDate() - days);
            }
            return result;
        }

        // Just "date.today"
        return today;
    }

    return null;
}

/**
 * Format a Date object to YYYY-MM-DD
 */
function formatDate(date) {
    if (!date || !(date instanceof Date)) return null;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Get day of week from a date (0 = Monday, 6 = Sunday)
 */
function getDayOfWeek(date) {
    if (!date || !(date instanceof Date)) return 0;
    const day = date.getDay();
    // Convert Sunday (0) to 6, and shift others down by 1
    return day === 0 ? 6 : day - 1;
}

/**
 * MultiDaySimulator - Core class for handling multi-period simulations
 * Manages day types, patterns, and simulation day resolution
 */
class MultiDaySimulator {
    constructor(simulationData) {
        this.simulationData = simulationData;
        this.simulation = simulationData?.simulation;
        this.dayTypes = this.simulation?.day_types || {};
        this.calendar = this.simulation?.calendar || null;
        this.simulationConfig = this.simulation?.simulation_config || {};
        this.colorCache = new Map(); // Cache generated colors for day types

        // Parse start date
        this.startDate = this.parseStartDate();
    }

    /**
     * Parse the start_date from simulation_config
     */
    parseStartDate() {
        const startDateExpr = this.simulationConfig.start_date;
        if (!startDateExpr) {
            // Default to today if not specified
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            return today;
        }

        // For start_date, we don't have a startDate yet, so use baseDate (today) as reference
        return parseDateExpression(startDateExpr, new Date(), null) || new Date();
    }

    /**
     * Get the actual calendar date for a simulation day
     */
    getDateForDay(dayNumber) {
        if (!this.startDate) return null;
        const date = new Date(this.startDate);
        date.setDate(date.getDate() + (dayNumber - 1));
        return date;
    }

    /**
     * Get simulation day number from a calendar date
     */
    getDayNumberFromDate(date) {
        if (!this.startDate || !date) return null;
        const dateValue = date instanceof Date ? date : new Date(date);
        if (Number.isNaN(dateValue.getTime())) return null;
        // Compare civil dates rather than elapsed milliseconds so a DST
        // transition cannot turn a calendar day into 23 or 25 hours.
        const startCivil = Date.UTC(this.startDate.getFullYear(), this.startDate.getMonth(), this.startDate.getDate());
        const dateCivil = Date.UTC(dateValue.getFullYear(), dateValue.getMonth(), dateValue.getDate());
        const diffDays = Math.round((dateCivil - startCivil) / (1000 * 60 * 60 * 24));
        return diffDays + 1;
    }

    /**
     * Detect if this is a multi-period simulation
     */
    isMultiPeriod() {
        return !!(this.simulation?.day_types && this.simulation?.calendar);
    }

    /**
     * Get the total number of simulation days
     * If no duration_days specified, calculate days to end of current month from start_date
     */
    getTotalDays() {
        if (this.simulationConfig.duration_days) {
            return this.simulationConfig.duration_days;
        }

        // Calculate days to end of current month
        if (this.startDate) {
            // Count calendar days, not 24-hour periods: a day with a daylight
            // saving change is 23 or 25 hours long.
            const lastDayOfMonth = new Date(this.startDate.getFullYear(), this.startDate.getMonth() + 1, 0).getDate();
            return lastDayOfMonth - this.startDate.getDate() + 1;
        }

        return 30; // Default fallback
    }

    /**
     * Get the day type for a specific simulation day (1-indexed)
     */
    getDayTypeForDay(dayNumber) {
        if (!this.calendar || !this.calendar.pattern) {
            return null;
        }

        // Check overrides first (supports both day numbers and dates)
        if (this.calendar.overrides) {
            for (const override of this.calendar.overrides) {
                // Check if override uses date format
                if (override.date) {
                    const overrideDate = parseDateExpression(override.date, this.startDate, this.startDate);
                    const dayDate = this.getDateForDay(dayNumber);
                    if (overrideDate && dayDate &&
                        formatDate(overrideDate) === formatDate(dayDate)) {
                        return override.type;
                    }
                }
                // Check if override uses day number (legacy support)
                else if (override.day === dayNumber) {
                    return override.type;
                }
            }
        }

        // Calculate based on cycle pattern
        const cycleLength = this.calendar.cycle_length || 7;
        const cyclePosition = ((dayNumber - 1) % cycleLength) + 1; // 1-indexed within cycle

        const patternEntry = this.calendar.pattern.find(p => p.day === cyclePosition);
        return patternEntry ? patternEntry.type : null;
    }

    /**
     * Get the definition (full single-day simulation) for a day type
     * Merges global objects (from simulation root) with day-type specific objects
     * Merges global locations with day-type specific locations
     */
    getDayTypeDefinition(dayType) {
        if (!dayType || !this.dayTypes[dayType]) {
            return null;
        }

        const dayTypeData = this.dayTypes[dayType];

        // If there's a nested "definition" key, use it
        let definition;
        if (dayTypeData.definition) {
            definition = { ...dayTypeData.definition };
        } else {
            // Otherwise, the day type data IS the definition
            // Extract everything except the "name" field
            const { name, ...rest } = dayTypeData;
            definition = { ...rest };
        }

        // Merge global objects with day-type specific objects. Canonical v2
        // objects live under simulation.world; only use the legacy alias when
        // the canonical array is absent, not when it is intentionally empty.
        const globalObjects = Array.isArray(this.simulation?.world?.objects)
            ? this.simulation.world.objects
            : (Array.isArray(this.simulation?.objects) ? this.simulation.objects : []);
        const dayTypeObjects = definition.objects || [];

        // Combine global objects with day-type objects
        // Day-type objects take precedence if there are ID conflicts
        const combinedObjects = [...globalObjects];
        const globalObjectIds = new Set(globalObjects.map(o => o.id));

        for (const obj of dayTypeObjects) {
            if (globalObjectIds.has(obj.id)) {
                // Replace global object with day-type specific version
                const index = combinedObjects.findIndex(o => o.id === obj.id);
                combinedObjects[index] = obj;
            } else {
                // Add new day-type specific object
                combinedObjects.push(obj);
            }
        }

        definition.objects = combinedObjects;

        // Merge global locations with day-type specific locations
        // Day-type locations completely override global locations if specified
        const globalLocations = Array.isArray(this.simulation?.world?.layout?.locations)
            ? this.simulation.world.layout.locations
            : (Array.isArray(this.simulation?.locations) ? this.simulation.locations : []);
        const dayTypeLocations = dayTypeData.locations || definition.locations || [];

        if (dayTypeLocations.length > 0) {
            // Day type has specific locations - use them instead of global
            definition.locations = dayTypeLocations;
        } else if (globalLocations.length > 0) {
            // No day-type specific locations - use global locations
            definition.locations = globalLocations;
        }

        return definition;
    }

    /**
     * Get day type name for display
     */
    getDayTypeName(dayType) {
        if (!dayType || !this.dayTypes[dayType]) {
            return dayType || 'Unknown';
        }
        return this.dayTypes[dayType].name || dayType;
    }

    /**
     * Simulate a single day and return metrics
     *
     * This method calculates financial metrics by analyzing:
     * 1. Labor costs from actor hourly rates
     * 2. Resource consumption costs
     * 3. Revenue from sales and production
     *
     * Revenue and costs can be tracked through:
     * - Property changes on ANY object (not just products/resources)
     * - Financial property names (sales_usd, revenue_usd, cost_usd, etc.)
     * - Delta operations on financial properties
     */
    simulateDay(dayDefinition) {
        if (!dayDefinition) {
            return { revenue: 0, costs: 0, profit: 0, tasks: 0 };
        }

        const tasks = dayDefinition.tasks || [];
        const objects = dayDefinition.objects || [];
        const actors = objects.filter(o => o.type === 'actor');

        // Create a map of ALL objects for fast lookup
        const objectMap = new Map(objects.map(o => [o.id, o]));

        // Calculate labor costs - check both cost_per_hour and hourly_rate
        let totalLaborCost = 0;
        const actorCostMap = new Map(actors.map(a => [
            a.id,
            a.properties?.cost_per_hour || a.properties?.hourly_rate || 0
        ]));

        for (const task of tasks) {
            const costPerHour = actorCostMap.get(task.actor_id) || 0;
            const durationHours = (task.duration || 0) / 60;
            totalLaborCost += costPerHour * durationHours;
        }

        // Calculate resource costs and revenue from all interactions
        let totalResourceCost = 0;
        let totalRevenue = 0;

        // Helper function to check if a property name indicates revenue
        const isRevenueProperty = (propName) => {
            const lower = propName.toLowerCase();
            return (lower.includes('sales') || lower.includes('revenue') || lower.includes('income')) &&
                   (lower.includes('usd') || lower.includes('price') || lower.includes('total'));
        };

        // Helper function to check if a property name indicates cost
        const isCostProperty = (propName) => {
            const lower = propName.toLowerCase();
            return (lower.includes('cost') || lower.includes('expense') || lower.includes('fee')) &&
                   (lower.includes('usd') || lower.includes('total'));
        };

        for (const task of tasks) {
            // Old-style consumes/produces (legacy support)
            for (const [resId, amount] of Object.entries(task.consumes || {})) {
                const obj = objectMap.get(resId);
                const cost = obj?.properties?.cost_per_unit || obj?.properties?.unit_cost || 0;
                totalResourceCost += cost * amount;
            }
            for (const [resId, amount] of Object.entries(task.produces || {})) {
                const obj = objectMap.get(resId);
                const revenue = obj?.properties?.revenue_per_unit ||
                               obj?.properties?.sale_price ||
                               obj?.properties?.retail_price ||
                               obj?.properties?.retail_price_usd || 0;
                totalRevenue += revenue * amount;
            }

            // New-style interactions
            for (const interaction of (task.interactions || [])) {
                const targetId = interaction?.target_id || interaction?.object_id;
                const obj = targetId ? objectMap.get(targetId) : null;
                if (!obj) continue;

                // Handle interaction_type format (consume/create/produce)
                if (interaction.interaction_type && interaction.quantity) {
                    const quantity = interaction.quantity;
                    if (interaction.interaction_type === 'consume') {
                        const cost = obj.properties?.cost_per_unit || obj.properties?.unit_cost || 0;
                        totalResourceCost += cost * quantity;
                    } else if (interaction.interaction_type === 'create' || interaction.interaction_type === 'produce') {
                        const revenue = obj.properties?.revenue_per_unit ||
                                       obj.properties?.sale_price ||
                                       obj.properties?.retail_price ||
                                       obj.properties?.retail_price_usd || 0;
                        totalRevenue += revenue * quantity;
                    }
                }
                // Handle property_changes format - iterate through ALL properties
                else if (interaction.property_changes) {
                    for (const [propName, propChange] of Object.entries(interaction.property_changes)) {
                        // Check if this is a financial property by name
                        const isRevenue = isRevenueProperty(propName);
                        const isCost = isCostProperty(propName);

                        // Handle delta operations
                        if (propChange.delta !== undefined) {
                            const deltaAmount = propChange.delta;

                            // Direct financial property (e.g., daily_sales_today_usd)
                            if (isRevenue && deltaAmount > 0) {
                                totalRevenue += deltaAmount;
                            } else if (isCost && deltaAmount > 0) {
                                totalResourceCost += deltaAmount;
                            }
                            // Resource/product quantity changes
                            else if (!isRevenue && !isCost) {
                                // Negative delta = consumption (cost)
                                if (deltaAmount < 0 && (obj.type === 'resource' || obj.type === 'product')) {
                                    const cost = obj.properties?.cost_per_unit || obj.properties?.unit_cost || 0;
                                    totalResourceCost += cost * Math.abs(deltaAmount);
                                }
                                // Positive delta = production (revenue)
                                else if (deltaAmount > 0 && obj.type === 'product') {
                                    const revenue = obj.properties?.revenue_per_unit ||
                                                   obj.properties?.sale_price ||
                                                   obj.properties?.retail_price ||
                                                   obj.properties?.retail_price_usd || 0;
                                    totalRevenue += revenue * deltaAmount;
                                }
                            }
                        }
                        // Handle from/to operations (quantity changed from X to Y)
                        else if (propChange.from !== undefined && propChange.to !== undefined) {
                            const change = propChange.to - propChange.from;

                            // Direct financial property
                            if (isRevenue && change > 0) {
                                totalRevenue += change;
                            } else if (isCost && change > 0) {
                                totalResourceCost += change;
                            }
                            // Resource/product quantity changes
                            else if (!isRevenue && !isCost) {
                                // Negative change = consumption (cost)
                                if (change < 0 && (obj.type === 'resource' || obj.type === 'product')) {
                                    const cost = obj.properties?.cost_per_unit || obj.properties?.unit_cost || 0;
                                    totalResourceCost += cost * Math.abs(change);
                                }
                                // Positive change = production (revenue)
                                else if (change > 0 && obj.type === 'product') {
                                    const revenue = obj.properties?.revenue_per_unit ||
                                                   obj.properties?.sale_price ||
                                                   obj.properties?.retail_price ||
                                                   obj.properties?.retail_price_usd || 0;
                                    totalRevenue += revenue * change;
                                }
                            }
                        }
                    }
                }
            }
        }

        const totalCosts = totalLaborCost + totalResourceCost;
        const profit = totalRevenue - totalCosts;

        return {
            revenue: totalRevenue,
            costs: totalCosts,
            profit: profit,
            tasks: tasks.length,
            laborCost: totalLaborCost,
            resourceCost: totalResourceCost
        };
    }

    /**
     * Simulate a range of days and return results
     */
    simulateRange(startDay, numDays) {
        const results = [];

        for (let i = 0; i < numDays; i++) {
            const currentDay = startDay + i;
            const dayType = this.getDayTypeForDay(currentDay);
            const dayDefinition = this.getDayTypeDefinition(dayType);

            const metrics = this.simulateDay(dayDefinition);

            results.push({
                day: currentDay,
                dayType: dayType,
                dayTypeName: this.getDayTypeName(dayType),
                metrics: metrics
            });
        }

        return results;
    }

    /**
     * Aggregate metrics by week
     */
    aggregateByWeek(dailyResults) {
        const weeks = [];
        let currentWeek = [];
        let weekNumber = 1;

        for (const dayResult of dailyResults) {
            currentWeek.push(dayResult);

            if (currentWeek.length === 7 || dayResult === dailyResults[dailyResults.length - 1]) {
                // Calculate week totals
                const weekMetrics = currentWeek.reduce((acc, day) => ({
                    revenue: acc.revenue + day.metrics.revenue,
                    costs: acc.costs + day.metrics.costs,
                    profit: acc.profit + day.metrics.profit,
                    tasks: acc.tasks + day.metrics.tasks
                }), { revenue: 0, costs: 0, profit: 0, tasks: 0 });

                weeks.push({
                    weekNumber: weekNumber,
                    startDay: currentWeek[0].day,
                    endDay: currentWeek[currentWeek.length - 1].day,
                    days: currentWeek,
                    metrics: weekMetrics
                });

                currentWeek = [];
                weekNumber++;
            }
        }

        return weeks;
    }

    /**
     * Get all unique day types used in the simulation
     */
    getAllDayTypes() {
        const types = new Set();
        const totalDays = this.getTotalDays();

        for (let day = 1; day <= totalDays; day++) {
            const dayType = this.getDayTypeForDay(day);
            if (dayType) {
                types.add(dayType);
            }
        }

        return Array.from(types);
    }

    /**
     * Calculate color distance in LAB color space for perceptual difference
     */
    calculateColorDistance(color1, color2) {
        // Convert hex/hsl to RGB
        const getRGB = (color) => {
            if (color.startsWith('#')) {
                const hex = color.substring(1);
                const r = parseInt(hex.substr(0, 2), 16);
                const g = parseInt(hex.substr(2, 2), 16);
                const b = parseInt(hex.substr(4, 2), 16);
                return [r, g, b];
            } else if (color.startsWith('hsl')) {
                const match = color.match(/hsl\((\d+),\s*(\d+)%,\s*(\d+)%\)/);
                if (match) {
                    const h = parseInt(match[1]) / 360;
                    const s = parseInt(match[2]) / 100;
                    const l = parseInt(match[3]) / 100;
                    // HSL to RGB conversion
                    let r, g, b;
                    if (s === 0) {
                        r = g = b = l;
                    } else {
                        const hue2rgb = (p, q, t) => {
                            if (t < 0) t += 1;
                            if (t > 1) t -= 1;
                            if (t < 1/6) return p + (q - p) * 6 * t;
                            if (t < 1/2) return q;
                            if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
                            return p;
                        };
                        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
                        const p = 2 * l - q;
                        r = hue2rgb(p, q, h + 1/3);
                        g = hue2rgb(p, q, h);
                        b = hue2rgb(p, q, h - 1/3);
                    }
                    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
                }
            }
            return [128, 128, 128]; // default gray
        };

        const [r1, g1, b1] = getRGB(color1);
        const [r2, g2, b2] = getRGB(color2);

        // Simple Euclidean distance in RGB space (good enough for our purposes)
        return Math.sqrt(Math.pow(r2 - r1, 2) + Math.pow(g2 - g1, 2) + Math.pow(b2 - b1, 2));
    }

    /**
     * Generate a visually distinct color for a day type
     * Dynamically generates colors that are maximally distinct from existing ones
     */
    generateColorForDayType(dayType, allDayTypes) {
        // Check cache first
        if (this.colorCache.has(dayType)) {
            return this.colorCache.get(dayType);
        }

        const index = allDayTypes.indexOf(dayType);
        const existingColors = Array.from(this.colorCache.values());

        let color;

        if (index === 0) {
            // First color - pick a random vibrant color
            const hue = Math.floor(Math.random() * 360);
            color = `hsl(${hue}, 70%, 55%)`;
        } else {
            // Find the most distinct color from existing ones
            let bestColor = null;
            let maxMinDistance = 0;

            // Try multiple candidate colors
            for (let attempt = 0; attempt < 50; attempt++) {
                // Generate candidate using golden ratio and some randomness
                const goldenRatio = 0.618033988749895;
                const baseHue = (index * goldenRatio * 360) % 360;
                const hue = (baseHue + (attempt * 17)) % 360; // Spread attempts
                const saturation = 60 + (attempt % 3) * 10; // 60%, 70%, 80%
                const lightness = 45 + ((attempt / 3) % 3) * 10; // 45%, 55%, 65%

                const candidate = `hsl(${Math.floor(hue)}, ${saturation}%, ${lightness}%)`;

                // Find minimum distance to existing colors
                let minDistance = Infinity;
                for (const existing of existingColors) {
                    const distance = this.calculateColorDistance(candidate, existing);
                    minDistance = Math.min(minDistance, distance);
                }

                // Keep the candidate with the maximum minimum distance
                if (minDistance > maxMinDistance) {
                    maxMinDistance = minDistance;
                    bestColor = candidate;
                }
            }

            color = bestColor;
        }

        this.colorCache.set(dayType, color);
        return color;
    }

    /**
     * Get color map for all day types in the simulation
     */
    getDayTypeColors() {
        const allTypes = this.getAllDayTypes();
        const colorMap = {};

        for (const dayType of allTypes) {
            colorMap[dayType] = this.generateColorForDayType(dayType, allTypes);
        }

        return colorMap;
    }

    /**
     * Get week info for a specific day
     */
    getWeekForDay(dayNumber) {
        const weekNumber = Math.ceil(dayNumber / 7);
        const startDay = (weekNumber - 1) * 7 + 1;
        const endDay = Math.min(startDay + 6, this.getTotalDays());

        return {
            weekNumber: weekNumber,
            startDay: startDay,
            endDay: endDay,
            daysInWeek: endDay - startDay + 1
        };
    }
}

// Export to global scope
window.MultiDaySimulator = MultiDaySimulator;
window.preprocessDateExpressions = preprocessDateExpressions;
