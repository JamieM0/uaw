// WorkSpec 2 project validation orchestration.
// Composes document, source, runtime/history, and Constraint validation without
// teaching the document validator about executable project sources.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./workspec-validator.js'), require('./workspec-runtime.js'));
    } else if (root) {
        root.WorkSpecProjectValidator = factory(root.WorkSpecValidator, root.WorkSpecRuntime);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (documentValidator, runtime) {
    'use strict';

    const NS = 'https://universalautomation.wiki/workspec';
    const plain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const simOf = (documentValue) => plain(documentValue?.simulation) ? documentValue.simulation : documentValue;

    function scopedProblem(problem, fallbackScope, fallbackSource, forceFallback) {
        const scope = forceFallback ? fallbackScope : (problem?.scope || fallbackScope);
        const source = forceFallback ? fallbackSource : (problem?.provenance?.source || fallbackSource);
        return {
            ...(problem || {}),
            scope,
            provenance: { ...(problem?.provenance || {}), layer: scope, source }
        };
    }

    function sourceProblem(diagnostic) {
        const metricId = diagnostic.code || 'changes.source.invalid';
        return scopedProblem({
            type: `${NS}/errors/${metricId}`,
            title: metricId.split('.').map((part) => part.replace(/_/g, ' ')).join(' '),
            severity: diagnostic.severity || 'error',
            detail: diagnostic.message || metricId,
            instance: `/changes:${diagnostic.line || 1}:${diagnostic.column || 1}`,
            metric_id: metricId,
            context: diagnostic.taskId ? { task_id: diagnostic.taskId } : {},
            suggestions: []
        }, 'source', 'changes.workspec.js');
    }

    function orchestrationProblem(metricId, detail, scope, source, context) {
        return scopedProblem({
            type: `${NS}/errors/${metricId}`,
            title: metricId.split('.').map((part) => part.replace(/_/g, ' ')).join(' '),
            severity: 'error',
            detail,
            instance: `/${source.replace('.workspec.js', '')}`,
            metric_id: metricId,
            context: context || {},
            suggestions: []
        }, scope, source);
    }

    // The tasks, or the Generator, behind the values a violated Constraint names.
    function violationCauses(violation, run) {
        if (!run || !runtime.causesOf) return [];
        const seen = new Set();
        return (violation.objects || [])
            .flatMap((id) => runtime.causesOf(run, id, violation.property, violation.time))
            .filter((effect) => {
                const key = stableJson(effect);
                return !seen.has(key) && seen.add(key);
            });
    }

    function constraintViolationProblem(violation, run) {
        const causes = violationCauses(violation, run);
        const metricId = violation.constraint_id || 'runtime.constraint';
        return scopedProblem({
            type: `${NS}/errors/${metricId}`,
            title: metricId.split('.').map((part) => part.replace(/_/g, ' ')).join(' '),
            severity: ['warning', 'info'].includes(violation.severity) ? violation.severity : 'error',
            detail: violation.message || `Constraint '${metricId}' was violated.`,
            instance: `/constraints/${metricId.replace(/~/g, '~0').replace(/\//g, '~1')}`,
            metric_id: metricId,
            context: {
                time: violation.time,
                objects: violation.objects || [],
                ...(violation.property ? { property: violation.property } : {}),
                ...(Object.prototype.hasOwnProperty.call(violation, 'observed') ? { observed: violation.observed } : {}),
                ...(Object.prototype.hasOwnProperty.call(violation, 'expected') ? { expected: violation.expected } : {}),
                ...(causes.length ? { causes } : {})
            },
            suggestions: [],
            violation
        }, 'constraint', 'constraints.workspec.js');
    }

    function stableJson(value) {
        try { return JSON.stringify(value) ?? ''; } catch (_error) { return ''; }
    }

    // Two Problems are duplicates only if everything a reader sees matches:
    // severity and context included. Otherwise an error could be dropped in
    // favour of a same-message warning, and `ok` would become true.
    function dedupeProblems(problems) {
        const seen = new Set();
        return problems.filter((problem) => {
            const key = `${problem.metric_id}|${problem.instance}|${problem.detail}|${problem.scope}|${problem.severity}|${stableJson(problem.context)}|${stableJson(problem.violation)}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    const problemIdentity = (problem) => `${problem?.metric_id}|${problem?.instance}|${problem?.detail}`;

    function baseType(type, definitions, seen = new Set()) {
        if (!type || seen.has(type)) return type || '';
        if (['actor', 'equipment', 'resource', 'product', 'service', 'display', 'screen_element', 'digital_object'].includes(type)) return type;
        seen.add(type);
        return baseType(definitions?.[type]?.extends, definitions, seen);
    }

    function boundedUnusedResourceProblems(startingState, run, until) {
        if (!Number.isFinite(until)) return [];
        const sim = simOf(startingState) || {};
        const objects = Array.isArray(sim.world?.objects) ? sim.world.objects : [];
        const definitions = plain(sim.type_definitions) ? sim.type_definitions : {};
        const used = run?.state?.usage instanceof Set ? run.state.usage : new Set();
        const resolvedThrough = typeof run?.resolvedThrough === 'number' ? run.resolvedThrough : until;
        if (!Number.isFinite(resolvedThrough)) return [];
        return objects.flatMap((object, index) => {
            if (!plain(object) || baseType(object.type, definitions) !== 'resource' || used.has(object.id)) return [];
            const metricId = 'object.optimization.unused_resource';
            return [scopedProblem({
                type: `${NS}/errors/${metricId}`,
                title: 'Resource Unused During Bounded Run',
                severity: 'info',
                detail: `Resource '${object.id}' was not used during the resolved run through minute ${resolvedThrough}.`,
                instance: `/simulation/world/objects/${index}`,
                metric_id: metricId,
                context: { object_id: object.id, horizon_minutes: resolvedThrough, requested_horizon_minutes: until },
                suggestions: ['Confirm the validation horizon covers the intended process, or reference the resource from an executed task effect or reservation.']
            }, 'runtime', 'resolved-history')];
        });
    }

    function validateProject(startingState, options = {}) {
        if (!documentValidator?.validate || !runtime?.runProject || !runtime?.analyzeChanges) {
            throw new Error('WorkSpec project validation requires the canonical document validator and runtime.');
        }

        const changesSource = typeof options.changesSource === 'string' ? options.changesSource : '';
        const generatorSource = typeof options.generatorSource === 'string' ? options.generatorSource : '';
        const constraintsSource = typeof options.constraintsSource === 'string' ? options.constraintsSource : '';
        const optionProblems = [];
        const optionProblem = (name, value, expected) => optionProblems.push(orchestrationProblem(
            'project.option.invalid',
            `Validation option '${name}' is ${stableJson(value) || String(value)}, but it must be ${expected}.`,
            'document',
            'options',
            { option: name, value }
        ));
        let seed = options.seed ?? 1;
        if (!Number.isSafeInteger(seed)) { optionProblem('seed', options.seed, 'a whole number'); seed = 1; }
        let until;
        if (options.until !== undefined && options.until !== null) {
            if (typeof options.until === 'number' && Number.isFinite(options.until) && options.until >= 0) until = options.until;
            else optionProblem('until', options.until, 'a finite number of minutes, zero or more');
        }
        // Whole numbers go to the runtime, which reports out-of-range budgets itself.
        if (options.maxEvents !== undefined && !Number.isInteger(options.maxEvents)) {
            optionProblem('maxEvents', options.maxEvents, 'a positive whole number');
        }
        // The project layer reports the runtime's shape checks itself, as errors.
        const document = documentValidator.validate(startingState, { projectShapeChecks: false });
        let declarativeProblems = [];
        try {
            declarativeProblems = runtime.validateSource
                ? runtime.validateSource(startingState).map((problem) => scopedProblem(problem, 'document', 'start.workspec.json', true))
                : [];
        } catch (_error) {
            // The document validator has already described the malformed
            // shape; the runtime's own shape checks cannot run on it.
        }
        const rawTasks = simOf(startingState)?.process?.tasks;
        const taskIds = (Array.isArray(rawTasks) ? rawTasks : []).map((task) => (plain(task) ? task.id : null)).filter(Boolean);
        const changesAnalysis = runtime.analyzeChanges(changesSource, { taskIds });
        let problems = [
            ...optionProblems,
            ...(document.problems || []).map((problem) => scopedProblem(problem, 'document', 'start.workspec.json')),
            ...declarativeProblems,
            ...changesAnalysis.diagnostics.map(sourceProblem)
        ];

        let run = null;
        let constraintResult = null;
        const documentErrors = problems.filter((problem) => problem.scope === 'document' && problem.severity === 'error');
        const documentHasErrors = documentErrors.length > 0;
        if (!documentHasErrors) {
            try {
                // A host that already ran this exact project (for example
                // Studio's timeline) can pass that run in to avoid a second
                // execution. It is used only for natural-end validation.
                const precomputed = until === undefined && !Number.isInteger(options.maxEvents) && typeof options.precomputedRun === 'function'
                    ? options.precomputedRun()
                    : null;
                run = precomputed && Array.isArray(precomputed.history) && precomputed.index
                    ? precomputed
                    : runtime.runProject(startingState, changesSource, generatorSource, {
                        seed,
                        ...(until === undefined ? {} : { until }),
                        ...(Number.isInteger(options.maxEvents) ? { maxEvents: options.maxEvents } : {})
                    });
                const declarativeIdentities = new Set(declarativeProblems.map(problemIdentity));
                const sourceIdentities = new Set((run.sourceProblems || []).map(problemIdentity));
                run.problems.forEach((problem) => {
                    const identity = problemIdentity(problem);
                    if (declarativeIdentities.has(identity)) return;
                    if (sourceIdentities.has(identity)) {
                        problems.push(scopedProblem(problem, 'source', 'changes.workspec.js', true));
                    } else {
                        problems.push(scopedProblem(problem, 'runtime', 'resolved-history'));
                    }
                });
                problems.push(...boundedUnusedResourceProblems(startingState, run, until));
            } catch (error) {
                // Only blame Changes when there is Changes source to blame.
                problems.push(changesSource.trim()
                    ? orchestrationProblem('changes.compile.failed', error?.message || String(error), 'source', 'changes.workspec.js')
                    : orchestrationProblem('runtime.execution.failed', `The project could not run: ${error?.message || String(error)}`, 'runtime', 'resolved-history'));
            }

            if (run && constraintsSource.trim() && runtime.runConstraintsOnResult) {
                constraintResult = runtime.runConstraintsOnResult(run, constraintsSource, until === undefined ? {} : { time: until });
                const runProblemIdentities = new Set(run.problems.map(problemIdentity));
                problems.push(...constraintResult.problems
                    .filter((problem) => !runProblemIdentities.has(problemIdentity(problem)))
                    .map((problem) => scopedProblem(problem, 'runtime', 'resolved-history')));
                problems.push(...constraintResult.violations.map((violation) => constraintViolationProblem(violation, run)));
            }
        }

        problems = dedupeProblems(problems).map((entry) => ({
            ...entry,
            provenance: {
                ...(entry.provenance || {}),
                validation_mode: 'project',
                seed,
                horizon: until === undefined ? 'natural_end' : until,
                resolved_through: run?.resolvedThrough ?? null
            }
        }));
        return {
            ok: problems.every((problem) => problem.severity !== 'error'),
            validationMode: 'project',
            problems,
            // Document-scope errors include the runtime's shape checks, so
            // document.ok agrees with what this result reports for the document.
            document: { ...document, ok: document.ok !== false && documentErrors.length === 0 },
            changesAnalysis,
            run,
            state: run ? runtime.serialiseState(run) : null,
            history: run?.history || [],
            usage: run?.state?.usage instanceof Set ? [...run.state.usage].sort() : [],
            violations: constraintResult?.violations || [],
            time: constraintResult?.time ?? (run ? until ?? null : null),
            executed: Boolean(run),
            horizon: until === undefined ? null : {
                until,
                requested: until,
                resolvedThrough: run?.resolvedThrough ?? null,
                complete: Boolean(run) && run.complete !== false,
                unit: 'minutes',
                explicit: true
            },
            seed
        };
    }

    return { validateProject };
}));
