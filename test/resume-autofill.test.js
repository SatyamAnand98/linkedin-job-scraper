import assert from 'node:assert/strict';
import test from 'node:test';

import { extractResumeAutofill } from '../src/services/resume-autofill.js';

test('fills title, location, and experience from a resume header', () => {
    const result = extractResumeAutofill([
        'Satyam Anand',
        'Senior Backend Developer | Software Engineer',
        'Bangalore, India | satyam@example.com | +91 9513868175',
        '',
        'PROFESSIONAL SUMMARY',
        'Senior Backend Developer with 5+ years of experience building platforms.',
    ].join('\n'));

    assert.deepEqual(result, {
        title: 'Senior Backend Developer',
        location: 'Bengaluru, India',
        experienceLevel: '4',
        yearsExperience: 5,
    });
});

test('maps years of experience to a level when the title has no seniority', () => {
    const result = extractResumeAutofill([
        'Jane Doe',
        'Product Manager',
        'Pune, Maharashtra | jane@example.com',
        'Product manager with 3 years of experience in B2B SaaS.',
    ].join('\n'));

    assert.equal(result.title, 'Product Manager');
    assert.equal(result.location, 'Pune, Maharashtra');
    assert.equal(result.experienceLevel, '3');
});

test('recognizes an intern title', () => {
    const result = extractResumeAutofill('John Smith\nSoftware Engineering Intern\nLondon');

    assert.equal(result.title, 'Software Engineering Intern');
    assert.equal(result.location, 'London');
    assert.equal(result.experienceLevel, '1');
});

test('returns nulls instead of guessing when the resume states none of it', () => {
    const result = extractResumeAutofill([
        'No Title Here',
        'someone@example.com',
        'Worked on many projects with a team for a long time.',
    ].join('\n'));

    assert.deepEqual(result, {
        title: null,
        location: null,
        experienceLevel: null,
        yearsExperience: null,
    });
});
