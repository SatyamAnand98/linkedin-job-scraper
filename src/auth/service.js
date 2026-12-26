import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import jwt from 'jsonwebtoken';

import { hasPermission, resolvePermissions } from './permissions.js';
import { createGoogleLoginAttempt, exchangeGoogleCode, parseGoogleState, validateNextPath, verifyGoogleIdToken } from './google.js';

function httpError(statusCode, message, code) {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    return error;
}

function safeEqual(left, right) {
    if (!left || !right) {
        return false;
    }

    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function normalizeEmail(email) {
    const normalized = `${email ?? ''}`.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
        throw httpError(400, 'A valid "email" is required.', 'bad_request');
    }

    return normalized;
}

function normalizeProfileName(name) {
    const normalized = `${name ?? ''}`.trim();
    if (!normalized) {
        throw httpError(400, 'A non-empty "name" is required.', 'bad_request');
    }

    return normalized.slice(0, 100);
}

function normalizePhoneNumber(phoneNumber) {
    const normalized = `${phoneNumber ?? ''}`.trim();
    if (!normalized) {
        return null;
    }

    const digitsOnly = normalized.replace(/\D/g, '');
    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
        throw httpError(400, '"phoneNumber" must contain between 7 and 15 digits.', 'bad_request');
    }

    if (!/^\+?[0-9()\-\s]+$/.test(normalized)) {
        throw httpError(400, '"phoneNumber" may only include digits, spaces, parentheses, hyphens, and an optional leading +.', 'bad_request');
    }

    return normalized.slice(0, 30);
}

function sanitizeIdentity(identity, authType) {
    return {
        clientId: identity.clientId,
        userId: identity.userId ?? null,
        email: identity.email ?? null,
        name: identity.name,
        phoneNumber: identity.phoneNumber ?? null,
        avatarUrl: identity.avatarUrl ?? null,
        role: identity.role,
        permissions: resolvePermissions(identity),
        authType,
    };
}

function hashToken(value) {
    return createHash('sha256').update(value).digest('hex');
}

function hashOtp({ email, otp, secret }) {
    return hashToken(`${secret}:${email}:${otp}`);
}

function generateOtpCode() {
    return `${randomInt(0, 1_000_000)}`.padStart(6, '0');
}

function generateApiKey() {
    return `lj_${randomBytes(24).toString('base64url')}`;
}

function generateClientId() {
    return `user_${randomBytes(10).toString('hex')}`;
}

function toUserDocument(user) {
    const { _id, kind, ...rest } = user ?? {};
    return rest;
}

export function createAuthService(authConfig, {
    userRepository = null,
    otpRepository = null,
    emailService = null,
    fetchImpl = fetch,
} = {}) {
    const identities = authConfig.identities ?? [];

    function ensureOtpAuthConfigured() {
        if (!userRepository || !otpRepository || !emailService) {
            throw httpError(500, 'Email OTP signup is not configured. Set MONGO_URI and SMTP settings.', 'otp_not_configured');
        }
    }

    function findByClientId(clientId) {
        return identities.find((identity) => identity.clientId === clientId) ?? null;
    }

    async function authenticateApiKey(apiKey) {
        const configIdentity = identities.find((candidate) => candidate.apiKey && safeEqual(candidate.apiKey, apiKey));
        if (configIdentity) {
            return sanitizeIdentity(configIdentity, 'api_key');
        }

        if (userRepository) {
            const user = await userRepository.findByApiKeyHash(hashToken(apiKey));
            if (user) {
                return sanitizeIdentity(toUserDocument(user), 'api_key');
            }
        }

        throw httpError(401, 'Invalid API key.', 'unauthorized');
    }

    async function issueAccessToken({ clientId, clientSecret }) {
        const identity = findByClientId(clientId);
        if (!identity?.clientSecret || !safeEqual(identity.clientSecret, clientSecret)) {
            throw httpError(401, 'Invalid client credentials.', 'unauthorized');
        }

        const subject = sanitizeIdentity(identity, 'bearer');
        const accessToken = jwt.sign(subject, authConfig.jwtSecret, {
            expiresIn: authConfig.accessTokenTtlSeconds,
            subject: subject.clientId,
        });

        return {
            accessToken,
            tokenType: 'Bearer',
            expiresIn: authConfig.accessTokenTtlSeconds,
            subject,
        };
    }

    function verifyAccessToken(token) {
        try {
            const payload = jwt.verify(token, authConfig.jwtSecret);
            return {
                clientId: payload.clientId,
                userId: payload.userId ?? null,
                email: payload.email ?? null,
                name: payload.name,
                role: payload.role,
                permissions: payload.permissions ?? [],
                authType: 'bearer',
            };
        } catch {
            throw httpError(401, 'Invalid or expired access token.', 'unauthorized');
        }
    }

    async function authenticateRequest(headers) {
        const authorization = headers.authorization ?? '';
        if (authorization.startsWith('Bearer ')) {
            return verifyAccessToken(authorization.slice('Bearer '.length));
        }

        const apiKey = headers['x-api-key'];
        if (typeof apiKey === 'string' && apiKey.trim()) {
            return authenticateApiKey(apiKey.trim());
        }

        throw httpError(401, 'Missing authentication credentials.', 'unauthorized');
    }

    function authorize(identity, permission) {
        if (!hasPermission(identity, permission)) {
            throw httpError(403, `Missing required permission: ${permission}`, 'forbidden');
        }
    }

    function isGoogleConfigured() {
        return Boolean(authConfig.google?.clientId && authConfig.google?.clientSecret && userRepository);
    }

    async function issueUserSession({ existingUser, email, name, avatarUrl = null, authProvider = null }) {
        const now = new Date().toISOString();
        const apiKey = generateApiKey();
        const existingHashes = [...(existingUser?.apiKeyHashes ?? [])];
        if (existingUser?.apiKeyHash && !existingHashes.some((k) => k.hash === existingUser.apiKeyHash)) {
            existingHashes.push({ hash: existingUser.apiKeyHash, preview: existingUser.apiKeyPreview, createdAt: existingUser.createdAt || now });
        }
        existingHashes.push({ hash: hashToken(apiKey), preview: `${apiKey.slice(0, 8)}...`, createdAt: now });
        const existingName = `${existingUser?.name ?? ''}`.trim();
        const nextUser = {
            ...(existingUser ? toUserDocument(existingUser) : {}),
            userId: existingUser?.userId ?? randomBytes(12).toString('hex'),
            clientId: existingUser?.clientId ?? generateClientId(),
            email,
            emailNormalized: email,
            name: (existingName && existingName.toLowerCase() !== email ? existingName : `${name ?? existingName ?? email}`.trim()) || email,
            avatarUrl: avatarUrl ?? existingUser?.avatarUrl ?? null,
            role: existingUser?.role ?? authConfig.defaultUserRole,
            permissions: existingUser?.permissions ?? [],
            authProviders: {
                ...(existingUser?.authProviders ?? {}),
                ...(authProvider ? { [authProvider.name]: { ...authProvider.profile, lastLoginAt: now } } : {}),
            },
            apiKeyHash: hashToken(apiKey),
            apiKeyPreview: `${apiKey.slice(0, 8)}...`,
            apiKeyHashes: existingHashes.slice(-5),
            createdAt: existingUser?.createdAt ?? now,
            updatedAt: now,
            verifiedAt: now,
            lastLoginAt: now,
        };
        await userRepository.saveUser(nextUser);
        return { user: sanitizeIdentity(nextUser, 'api_key'), apiKey, created: !existingUser, storedUser: nextUser };
    }

    function beginGoogleLogin({ redirectUri, next }) {
        if (!isGoogleConfigured()) throw httpError(503, 'Google sign-in is not configured yet.', 'google_not_configured');
        return createGoogleLoginAttempt({
            clientId: authConfig.google.clientId,
            redirectUri: authConfig.google.redirectUri ?? redirectUri,
            next,
            jwtSecret: authConfig.jwtSecret,
        });
    }

    async function completeGoogleLogin({ code, state, stateCookieValue, redirectUri }) {
        if (!isGoogleConfigured()) throw httpError(503, 'Google sign-in is not configured yet.', 'google_not_configured');
        if (!code) throw httpError(400, 'Google sign-in was cancelled.', 'google_cancelled');
        const parsed = parseGoogleState(state, stateCookieValue, authConfig.jwtSecret);
        const effectiveRedirectUri = authConfig.google.redirectUri ?? redirectUri;
        const idToken = await exchangeGoogleCode({
            code,
            codeVerifier: parsed.codeVerifier,
            clientId: authConfig.google.clientId,
            clientSecret: authConfig.google.clientSecret,
            redirectUri: effectiveRedirectUri,
            fetchImpl,
        });
        const profile = await verifyGoogleIdToken(idToken, {
            clientId: authConfig.google.clientId,
            nonce: parsed.nonce,
            fetchImpl,
        });
        const email = normalizeEmail(profile.email);
        const allowedDomains = authConfig.google.allowedDomains ?? [];
        if (allowedDomains.length && !allowedDomains.includes(email.split('@')[1])) {
            throw httpError(403, 'This Google account is not allowed for this workspace.', 'google_domain_not_allowed');
        }
        const existingUser = await userRepository.findByEmail(email);
        const session = await issueUserSession({
            existingUser,
            email,
            name: profile.name,
            avatarUrl: typeof profile.picture === 'string' ? profile.picture.slice(0, 500) : null,
            authProvider: { name: 'google', profile: { sub: profile.sub, email } },
        });
        // One-time exchange code: only its hash is stored; the raw code travels
        // in an httpOnly cookie, never in a URL, and is cleared on first use.
        const exchangeCode = randomBytes(32).toString('base64url');
        await userRepository.saveUser({
            ...session.storedUser,
            googleExchange: { hash: hashToken(exchangeCode), expiresAt: new Date(Date.now() + 120000).toISOString() },
        });
        return { exchangeCode, next: validateNextPath(parsed.next), created: session.created };
    }

    async function exchangeGoogleSession(exchangeCode) {
        if (!exchangeCode || !userRepository?.findByGoogleExchangeHash) {
            throw httpError(401, 'Google sign-in expired. Please try again.', 'google_exchange_expired');
        }
        const user = await userRepository.findByGoogleExchangeHash(hashToken(exchangeCode));
        if (!user?.googleExchange || Date.parse(user.googleExchange.expiresAt) < Date.now()) {
            throw httpError(401, 'Google sign-in expired. Please try again.', 'google_exchange_expired');
        }
        // Clear first (single use), then rotate a fresh API key for this browser.
        const { googleExchange, ...rest } = toUserDocument(user);
        await userRepository.saveUser(rest);
        const session = await issueUserSession({ existingUser: rest, email: rest.emailNormalized, name: rest.name });
        return { user: session.user, apiKey: session.apiKey, created: false };
    }

    async function requestEmailOtp({ email, name }) {
        ensureOtpAuthConfigured();

        const normalizedEmail = normalizeEmail(email);
        const otpCode = generateOtpCode();
        const expiresAt = new Date(Date.now() + (authConfig.otpTtlSeconds * 1000)).toISOString();

        await otpRepository.saveOtpChallenge({
            email: normalizedEmail,
            emailNormalized: normalizedEmail,
            name: `${name ?? ''}`.trim() || null,
            otpHash: hashOtp({
                email: normalizedEmail,
                otp: otpCode,
                secret: authConfig.otpSecret,
            }),
            expiresAt,
            requestedAt: new Date().toISOString(),
        });

        await emailService.sendOtpEmail({
            recipientEmail: normalizedEmail,
            otpCode,
            expiresInMinutes: Math.max(1, Math.round(authConfig.otpTtlSeconds / 60)),
        });

        return {
            email: normalizedEmail,
            expiresInSeconds: authConfig.otpTtlSeconds,
        };
    }

    async function verifyEmailOtp({ email, otp, name }) {
        ensureOtpAuthConfigured();

        const normalizedEmail = normalizeEmail(email);
        const normalizedOtp = `${otp ?? ''}`.trim();
        if (!/^\d{6}$/.test(normalizedOtp)) {
            throw httpError(400, 'A valid 6-digit "otp" is required.', 'bad_request');
        }

        const challenge = await otpRepository.getOtpChallenge(normalizedEmail);
        if (!challenge || Date.parse(challenge.expiresAt) < Date.now()) {
            if (challenge) {
                await otpRepository.deleteOtpChallenge(normalizedEmail);
            }

            throw httpError(401, 'OTP expired or not found. Request a new OTP.', 'unauthorized');
        }

        const expectedHash = hashOtp({
            email: normalizedEmail,
            otp: normalizedOtp,
            secret: authConfig.otpSecret,
        });

        if (!safeEqual(challenge.otpHash, expectedHash)) {
            throw httpError(401, 'Invalid OTP.', 'unauthorized');
        }

        const existingUser = userRepository ? await userRepository.findByEmail(normalizedEmail) : null;
        const session = await issueUserSession({
            existingUser,
            email: normalizedEmail,
            name: name ?? challenge.name,
        });
        await otpRepository.deleteOtpChallenge(normalizedEmail);
        return { user: session.user, apiKey: session.apiKey, created: session.created };
    }

    async function updateProfile({ identity, name, phoneNumber }) {
        if (!userRepository) {
            throw httpError(500, 'Profile updates are not configured.', 'profile_updates_not_configured');
        }

        if (!identity?.clientId) {
            throw httpError(401, 'Missing authenticated user identity.', 'unauthorized');
        }

        const existingUser = await userRepository.findByClientId(identity.clientId);
        if (!existingUser) {
            throw httpError(404, 'User profile not found.', 'not_found');
        }

        const nextUser = {
            ...toUserDocument(existingUser),
            name: normalizeProfileName(name ?? existingUser.name),
            phoneNumber: phoneNumber === undefined
                ? (existingUser.phoneNumber ?? null)
                : normalizePhoneNumber(phoneNumber),
            updatedAt: new Date().toISOString(),
        };

        await userRepository.saveUser(nextUser);
        return sanitizeIdentity(nextUser, identity.authType ?? 'api_key');
    }

    return {
        issueAccessToken,
        verifyAccessToken,
        authenticateRequest,
        authorize,
        requestEmailOtp,
        verifyEmailOtp,
        isGoogleConfigured,
        beginGoogleLogin,
        completeGoogleLogin,
        exchangeGoogleSession,
        updateProfile,
    };
}
