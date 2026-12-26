import { createHash, createPublicKey, createVerify, randomBytes } from 'node:crypto';

import jwt from 'jsonwebtoken';

export const GOOGLE_STATE_COOKIE = 'ad_google_state';
export const GOOGLE_EXCHANGE_COOKIE = 'ad_google_exchange';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const STATE_TTL_SECONDS = 600;

function httpError(statusCode, message, code) {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    return error;
}

export function validateNextPath(next, fallback = '/app/account') {
    const value = `${next ?? ''}`.trim();
    if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value)) {
        return fallback;
    }
    try {
        const url = new URL(value, 'https://example.invalid');
        if (url.origin !== 'https://example.invalid') return fallback;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return fallback;
    }
}

export function createGoogleLoginAttempt({ clientId, redirectUri, next, jwtSecret }) {
    const nonce = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(48).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const state = jwt.sign({
        nonce,
        codeVerifier,
        next: validateNextPath(next),
        purpose: 'google-oauth-state',
    }, jwtSecret, { expiresIn: STATE_TTL_SECONDS });
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    return { url: url.toString(), stateCookieValue: createHash('sha256').update(nonce).digest('hex'), maxAge: STATE_TTL_SECONDS };
}

export function parseGoogleState(state, stateCookieValue, jwtSecret) {
    let payload;
    try {
        payload = jwt.verify(state, jwtSecret);
    } catch {
        throw httpError(400, 'Google sign-in expired. Please try again.', 'google_state_invalid');
    }
    const expected = createHash('sha256').update(payload.nonce ?? '').digest('hex');
    if (payload.purpose !== 'google-oauth-state' || !stateCookieValue || expected !== stateCookieValue) {
        throw httpError(400, 'Google sign-in could not be verified. Please try again.', 'google_state_invalid');
    }
    return { nonce: payload.nonce, codeVerifier: payload.codeVerifier, next: validateNextPath(payload.next) };
}

let jwksCache = null;
async function getGoogleKeys(fetchImpl) {
    if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
    const response = await fetchImpl(GOOGLE_JWKS_URL);
    if (!response.ok) throw httpError(502, 'Google sign-in is temporarily unavailable.', 'google_unavailable');
    const body = await response.json();
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers?.get?.('cache-control') ?? '')?.[1] ?? 3600);
    jwksCache = { keys: body.keys ?? [], expiresAt: Date.now() + Math.min(maxAge, 86400) * 1000 };
    return jwksCache.keys;
}

export async function verifyGoogleIdToken(idToken, { clientId, nonce, fetchImpl = fetch }) {
    const [headerPart, payloadPart, signaturePart] = `${idToken ?? ''}`.split('.');
    if (!headerPart || !payloadPart || !signaturePart) throw httpError(401, 'Invalid Google sign-in.', 'google_invalid_token');
    let header; let payload;
    try {
        header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
        payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    } catch {
        throw httpError(401, 'Invalid Google sign-in.', 'google_invalid_token');
    }
    if (header.alg !== 'RS256' || !header.kid) throw httpError(401, 'Invalid Google sign-in.', 'google_invalid_token');
    const keys = await getGoogleKeys(fetchImpl);
    const jwk = keys.find((key) => key.kid === header.kid);
    if (!jwk) throw httpError(401, 'Invalid Google sign-in.', 'google_invalid_token');
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${headerPart}.${payloadPart}`);
    verifier.end();
    let valid = false;
    try {
        valid = verifier.verify(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signaturePart, 'base64url'));
    } catch { valid = false; }
    const now = Math.floor(Date.now() / 1000);
    if (!valid
        || !['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)
        || payload.aud !== clientId
        || payload.exp <= now
        || payload.nonce !== nonce
        || !payload.sub
        || payload.email_verified !== true
        || !payload.email) {
        throw httpError(401, 'Google could not verify this account. Use a verified Google email or email OTP.', 'google_invalid_token');
    }
    return payload;
}

export async function exchangeGoogleCode({ code, codeVerifier, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
    const response = await fetchImpl(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
            code_verifier: codeVerifier,
        }),
    });
    if (!response.ok) throw httpError(401, 'Google sign-in failed. Please try again.', 'google_exchange_failed');
    const body = await response.json();
    if (!body.id_token) throw httpError(401, 'Google sign-in failed. Please try again.', 'google_exchange_failed');
    return body.id_token;
}
