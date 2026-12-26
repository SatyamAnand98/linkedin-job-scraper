import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import test from 'node:test';

import { createAuthService } from '../src/auth/service.js';
import { validateNextPath } from '../src/auth/google.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };

function signIdToken(payload) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${body}`);
    signer.end();
    return `${header}.${body}.${signer.sign(privateKey).toString('base64url')}`;
}

function makeService({ existing = null } = {}) {
    let stored = existing;
    const config = {
        identities: [], jwtSecret: 'test-secret', accessTokenTtlSeconds: 3600,
        otpTtlSeconds: 600, otpSecret: 'otp-secret', defaultUserRole: 'user',
        google: { clientId: 'client-123', clientSecret: 'secret', redirectUri: null, allowedDomains: [] },
    };
    let nonce;
    const fetchImpl = async (url) => {
        if (url.includes('/certs')) {
            return { ok: true, headers: { get: () => 'public, max-age=3600' }, json: async () => ({ keys: [jwk] }) };
        }
        const now = Math.floor(Date.now() / 1000);
        return {
            ok: true,
            json: async () => ({
                id_token: signIdToken({
                    iss: 'https://accounts.google.com', aud: 'client-123', exp: now + 3600,
                    nonce, sub: 'google-sub-1', email: 'Person@Example.com', email_verified: true,
                    name: 'Person Example', picture: 'https://example.com/p.png',
                }),
            }),
        };
    };
    const service = createAuthService(config, {
        fetchImpl,
        userRepository: {
            findByEmail: async () => stored,
            findByGoogleExchangeHash: async (hash) => (stored?.googleExchange?.hash === hash ? stored : null),
            saveUser: async (user) => { stored = { ...user }; return stored; },
        },
        otpRepository: {},
        emailService: {},
    });
    return { service, getStored: () => stored, setNonce: (v) => { nonce = v; } };
}

test('validateNextPath blocks open redirects', () => {
    assert.equal(validateNextPath('/app/search?x=1'), '/app/search?x=1');
    assert.equal(validateNextPath('//evil.example'), '/app/account');
    assert.equal(validateNextPath('https://evil.example'), '/app/account');
    assert.equal(validateNextPath('/\\evil'), '/app/account');
});

test('google login creates account, exchange is single-use', async () => {
    const { service, getStored, setNonce } = makeService();
    const attempt = service.beginGoogleLogin({ redirectUri: 'https://jobs.example/v1/auth/google/callback', next: '//evil.example' });
    const url = new URL(attempt.url);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    setNonce(url.searchParams.get('nonce'));
    const result = await service.completeGoogleLogin({
        code: 'code-1', state: url.searchParams.get('state'),
        stateCookieValue: attempt.stateCookieValue,
        redirectUri: 'https://jobs.example/v1/auth/google/callback',
    });
    assert.equal(result.next, '/app/account');
    assert.equal(result.created, true);
    assert.equal(getStored().email, 'person@example.com');
    assert.equal(getStored().authProviders.google.sub, 'google-sub-1');
    const session = await service.exchangeGoogleSession(result.exchangeCode);
    assert.equal(session.user.email, 'person@example.com');
    assert.ok(session.apiKey.startsWith('lj_'));
    await assert.rejects(() => service.exchangeGoogleSession(result.exchangeCode), /expired/);
});

test('google login links to existing OTP account preserving role', async () => {
    const existing = {
        userId: 'u1', clientId: 'user_1', email: 'person@example.com', emailNormalized: 'person@example.com',
        name: 'Existing Name', role: 'admin', permissions: [], apiKeyHash: 'old', apiKeyPreview: 'lj_old...',
        apiKeyHashes: [], createdAt: '2026-01-01T00:00:00.000Z',
    };
    const { service, getStored, setNonce } = makeService({ existing });
    const attempt = service.beginGoogleLogin({ redirectUri: 'https://jobs.example/v1/auth/google/callback', next: '/app/search' });
    const url = new URL(attempt.url);
    setNonce(url.searchParams.get('nonce'));
    const result = await service.completeGoogleLogin({
        code: 'code-1', state: url.searchParams.get('state'),
        stateCookieValue: attempt.stateCookieValue,
        redirectUri: 'https://jobs.example/v1/auth/google/callback',
    });
    assert.equal(result.created, false);
    assert.equal(getStored().role, 'admin');
    assert.equal(getStored().name, 'Existing Name');
    assert.equal(getStored().clientId, 'user_1');
});

test('google callback rejects bad state cookie', async () => {
    const { service } = makeService();
    const attempt = service.beginGoogleLogin({ redirectUri: 'https://jobs.example/v1/auth/google/callback' });
    const url = new URL(attempt.url);
    await assert.rejects(() => service.completeGoogleLogin({
        code: 'x', state: url.searchParams.get('state'), stateCookieValue: 'wrong',
        redirectUri: 'https://jobs.example/v1/auth/google/callback',
    }), /could not be verified/);
});
