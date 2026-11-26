'use strict';

// CLI runs in these tests trust their own fixture projects. Remembered trust
// goes to a throwaway file so the developer's real trust list is untouched.
process.env.WORKSPEC_TRUST_FILE = process.env.WORKSPEC_TRUST_FILE || require('path').join(require('os').tmpdir(), `workspec-test-trust-${process.pid}.json`);
process.env.WORKSPEC_TRUST = '1';

const test = require('node:test');
const assert = require('assert/strict');

const workspec = require('../index.js');

test('package index re-exports validator, migrator, and custom validation APIs', () => {
    assert.equal(typeof workspec.validate, 'function');
    assert.equal(typeof workspec.validateProject, 'function');
    assert.equal(typeof workspec.migrate, 'function');
    assert.equal(typeof workspec.runCustomValidation, 'function');
    assert.equal(typeof workspec.runCustomValidationInProcess, 'function');
    assert.equal(typeof workspec.renderSnapshotToSvg, 'function');
    assert.equal(typeof workspec.renderProjectToSvg, 'function');
});
