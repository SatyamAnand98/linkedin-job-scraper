const APPLIED_JOBS_STORAGE_KEY = 'linkedin-jobs-applied-job-ids';
const PREFERENCES_STORAGE_KEY = 'linkedin-jobs-frontend-preferences';
const SESSION_PROFILE_STORAGE_KEY = 'linkedin-jobs-session-profile';
const LEGACY_LOCAL_DEV_API_KEY = 'change-me-local-dev-api-key';
const DEFAULT_SEARCH_PAGE_NUMBER = 1;
const FIXED_ROWS_PER_PAGE = 10;
const FIXED_REQUEST_DELAY_MS = 600;
const FIXED_DETAIL_CONCURRENCY = 3;
const SCORE_RANGE_MIN = 1;
const SCORE_RANGE_MAX = 10;
const PHONE_COUNTRY_CODES = ['+971', '+91', '+65', '+61', '+49', '+44', '+1'];

const isBrowser = typeof document !== 'undefined';
const page = isBrowser ? document.body.dataset.page ?? '' : '';
const authMode = isBrowser ? document.body.dataset.authMode ?? '' : '';
const authRedirect = isBrowser ? document.body.dataset.authRedirect ?? '/app/account' : '/app/account';
const requiresAuth = isBrowser ? document.body.dataset.requiresAuth === 'true' : false;
const searchForm = isBrowser ? document.querySelector('#search-form') : null;
const accountForm = isBrowser ? document.querySelector('#account-form') : null;
const apiKeyInput = isBrowser ? document.querySelector('#api-key') : null;
const hideAppliedInput = isBrowser ? document.querySelector('#hide-applied') : null;
const resultsSortInput = isBrowser ? document.querySelector('#results-sort') : null;
const resultsSummary = isBrowser ? document.querySelector('#results-summary') : null;
const resultsList = isBrowser ? document.querySelector('#results-list') : null;
const statusBanner = isBrowser ? document.querySelector('#status-banner') : null;
const searchButton = isBrowser ? document.querySelector('#search-button') : null;
const nextPageButton = isBrowser ? document.querySelector('#next-page') : null;
const previousPageButton = isBrowser ? document.querySelector('#previous-page') : null;
const paginationFooter = isBrowser ? document.querySelector('.pagination-footer') : null;
const resetFiltersButton = isBrowser ? document.querySelector('#reset-filters') : null;
const requestOtpButton = isBrowser ? document.querySelector('#request-otp') : null;
const verifyOtpButton = isBrowser ? document.querySelector('#verify-otp') : null;
const googleLoginButton = isBrowser ? document.querySelector('#google-login') : null;
const otpFieldRow = isBrowser ? document.querySelector('[data-otp-field]') : null;
const otpSubmitRow = isBrowser ? document.querySelector('[data-otp-submit]') : null;
const otpHint = isBrowser ? document.querySelector('[data-otp-hint]') : null;
const openVisibleButton = isBrowser ? document.querySelector('#open-visible') : null;
const clearAppliedButton = isBrowser ? document.querySelector('#clear-applied') : null;
const sendEmailButton = isBrowser ? document.querySelector('#send-email-now') : null;
const saveAlertButton = isBrowser ? document.querySelector('#save-email-alert') : null;
const refreshAlertsButton = isBrowser ? document.querySelector('#refresh-alerts') : null;
const jobCardTemplate = isBrowser ? document.querySelector('#job-card-template') : null;
const selectiveResetButtons = isBrowser ? [...document.querySelectorAll('[data-reset-target]')] : [];
const resumeFileState = isBrowser ? document.querySelector('#resume-file-state') : null;
const resumeAutofillState = isBrowser ? document.querySelector('#resume-autofill-state') : null;
const alertsList = isBrowser ? document.querySelector('#alerts-list') : null;
const alertsSummary = isBrowser ? document.querySelector('#alerts-summary') : null;
const cronPresetButtons = isBrowser ? [...document.querySelectorAll('[data-cron-value]')] : [];
const authGate = isBrowser ? document.querySelector('[data-auth-gate]') : null;
const protectedContent = isBrowser ? document.querySelector('[data-protected-content]') : null;
const authOnlyNodes = isBrowser ? [...document.querySelectorAll('[data-auth-only]')] : [];
const guestOnlyNodes = isBrowser ? [...document.querySelectorAll('[data-guest-only]')] : [];
const signOutButtons = isBrowser ? [...document.querySelectorAll('[data-signout]')] : [];
const sessionStateNodes = isBrowser ? [...document.querySelectorAll('[data-session-state]')] : [];
const sessionEmailNodes = isBrowser ? [...document.querySelectorAll('[data-session-email]')] : [];
const sessionNameNodes = isBrowser ? [...document.querySelectorAll('[data-session-name]')] : [];
const refreshSessionButton = isBrowser ? document.querySelector('#refresh-session') : null;
const saveProfileButton = isBrowser ? document.querySelector('#save-profile') : null;
const copyApiKeyButton = isBrowser ? document.querySelector('#copy-api-key') : null;
const scoreRangeControls = isBrowser ? [...document.querySelectorAll('[data-score-range]')] : [];

let lastResponse = null;
let lastVisibleItems = [];
let otpRequested = false;
let otpRequestedEmail = '';
let uiLoading = false;
let appliedJobsPersistenceMode = 'local';
let appliedJobsCache = new Set();
let pendingSearchPageNumber = null;
let searchLoadingState = null;

if (isBrowser) {
    bootstrap();
}

function getField(fieldName) {
    return searchForm?.elements?.namedItem(fieldName)
        ?? accountForm?.elements?.namedItem(fieldName)
        ?? null;
}

function readFieldValue(fieldName, fallback = '') {
    const field = getField(fieldName);
    return typeof field?.value === 'string' ? field.value : fallback;
}

function readTrimmedFieldValue(fieldName) {
    return readFieldValue(fieldName).trim();
}

function splitPhoneNumber(phoneNumber) {
    const normalized = `${phoneNumber ?? ''}`.trim();
    if (!normalized) {
        return {
            countryCode: '',
            localNumber: '',
        };
    }

    for (const countryCode of PHONE_COUNTRY_CODES) {
        if (normalized === countryCode || normalized.startsWith(countryCode)) {
            return {
                countryCode,
                localNumber: normalized.slice(countryCode.length).trim(),
            };
        }
    }

    return {
        countryCode: '',
        localNumber: normalized,
    };
}

function composePhoneNumber({ countryCode, localNumber }) {
    const normalizedLocalNumber = `${localNumber ?? ''}`.trim();
    if (!normalizedLocalNumber) {
        return '';
    }

    if (normalizedLocalNumber.startsWith('+')) {
        return normalizedLocalNumber;
    }

    const normalizedCountryCode = `${countryCode ?? ''}`.trim();
    return normalizedCountryCode ? `${normalizedCountryCode} ${normalizedLocalNumber}` : normalizedLocalNumber;
}

function parsePositiveInteger(value, fallback = DEFAULT_SEARCH_PAGE_NUMBER) {
    const parsed = Number.parseInt(`${value ?? ''}`, 10);
    return Number.isFinite(parsed) && parsed >= DEFAULT_SEARCH_PAGE_NUMBER
        ? Math.trunc(parsed)
        : fallback;
}

function getSearchPageNumber() {
    return parsePositiveInteger(readFieldValue('pageNumber', `${DEFAULT_SEARCH_PAGE_NUMBER}`));
}

function setSearchPageNumber(value) {
    const field = getField('pageNumber');
    if (field) {
        field.value = `${parsePositiveInteger(value)}`;
    }
}

function resetSearchPagination() {
    pendingSearchPageNumber = null;
    setSearchPageNumber(DEFAULT_SEARCH_PAGE_NUMBER);
}

function normalizeScoreValue(value, fallback) {
    const parsed = Number.parseFloat(`${value ?? ''}`);
    if (!Number.isFinite(parsed)) {
        return fallback;
    }

    return Math.min(SCORE_RANGE_MAX, Math.max(SCORE_RANGE_MIN, Math.round(parsed * 10) / 10));
}

function formatScoreValue(value) {
    const normalized = Math.round(value * 10) / 10;
    return Number.isInteger(normalized) ? `${normalized}` : normalized.toFixed(1);
}

function isFullScoreRange(minValue, maxValue) {
    return minValue === SCORE_RANGE_MIN && maxValue === SCORE_RANGE_MAX;
}

function setScoreRangeTouchLock(locked) {
    if (!isBrowser) {
        return;
    }

    document.body.classList.toggle('score-range-dragging', locked);
}

function bindScoreRangeTouchHandlers(input) {
    if (!input || input.dataset.touchGuard === 'true') {
        return;
    }

    const startTouchDrag = () => {
        setScoreRangeTouchLock(true);
    };
    const stopTouchDrag = () => {
        setScoreRangeTouchLock(false);
    };
    const preventTouchScroll = (event) => {
        if (event.cancelable) {
            event.preventDefault();
        }
    };

    input.addEventListener('touchstart', startTouchDrag, { passive: true });
    input.addEventListener('touchmove', preventTouchScroll, { passive: false });
    input.addEventListener('touchend', stopTouchDrag, { passive: true });
    input.addEventListener('touchcancel', stopTouchDrag, { passive: true });
    input.addEventListener('change', stopTouchDrag);
    input.addEventListener('blur', stopTouchDrag);
    input.dataset.touchGuard = 'true';
}

function bindScoreRangeTrackTouchHandlers(control, controlElement, minInput, maxInput) {
    if (!control || !controlElement || !minInput || !maxInput || controlElement.dataset.touchTrackGuard === 'true') {
        return;
    }

    let activeHandle = null;
    let hasDragged = false;

    const getValueFromClientX = (clientX) => {
        const rect = controlElement.getBoundingClientRect();
        if (!rect.width) {
            return SCORE_RANGE_MIN;
        }

        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        const value = SCORE_RANGE_MIN + ratio * (SCORE_RANGE_MAX - SCORE_RANGE_MIN);
        return normalizeScoreValue(value, SCORE_RANGE_MIN);
    };

    const pickHandle = (value) => {
        const minValue = normalizeScoreValue(minInput.value, SCORE_RANGE_MIN);
        const maxValue = normalizeScoreValue(maxInput.value, SCORE_RANGE_MAX);

        if (value <= minValue) {
            return 'min';
        }

        if (value >= maxValue) {
            return 'max';
        }

        return Math.abs(value - minValue) <= Math.abs(value - maxValue) ? 'min' : 'max';
    };

    const applyDraggedValue = (value) => {
        if (!activeHandle) {
            return;
        }

        if (activeHandle === 'min') {
            minInput.value = `${Math.min(value, normalizeScoreValue(maxInput.value, SCORE_RANGE_MAX))}`;
        } else {
            maxInput.value = `${Math.max(value, normalizeScoreValue(minInput.value, SCORE_RANGE_MIN))}`;
        }

        updateScoreRangeControl(control, activeHandle);
    };

    const handleTouchStart = (event) => {
        const touch = event.touches?.[0];
        if (!touch) {
            return;
        }

        if (event.cancelable) {
            event.preventDefault();
        }

        activeHandle = pickHandle(getValueFromClientX(touch.clientX));
        hasDragged = true;
        setScoreRangeTouchLock(true);
        applyDraggedValue(getValueFromClientX(touch.clientX));
    };

    const handleTouchMove = (event) => {
        if (!activeHandle) {
            return;
        }

        const touch = event.touches?.[0];
        if (!touch) {
            return;
        }

        if (event.cancelable) {
            event.preventDefault();
        }

        applyDraggedValue(getValueFromClientX(touch.clientX));
    };

    const handleTouchEnd = () => {
        if (hasDragged) {
            persistPreferences();
        }

        activeHandle = null;
        hasDragged = false;
        setScoreRangeTouchLock(false);
    };

    controlElement.addEventListener('touchstart', handleTouchStart, { passive: false });
    controlElement.addEventListener('touchmove', handleTouchMove, { passive: false });
    controlElement.addEventListener('touchend', handleTouchEnd, { passive: true });
    controlElement.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    controlElement.dataset.touchTrackGuard = 'true';
}

function updateScoreRangeControl(control, trigger = '') {
    if (!control) {
        return;
    }

    const minField = control.querySelector('input[name="resumeMatchMinScore"]');
    const maxField = control.querySelector('input[name="resumeMatchMaxScore"]');
    const minInput = control.querySelector('[data-score-range-min]');
    const maxInput = control.querySelector('[data-score-range-max]');
    const fill = control.querySelector('[data-score-range-fill]');
    const summary = control.querySelector('[data-score-range-summary]');
    const minLabel = control.querySelector('[data-score-range-min-label]');
    const maxLabel = control.querySelector('[data-score-range-max-label]');

    if (!minField || !maxField || !minInput || !maxInput || !fill) {
        return;
    }

    let minValue = normalizeScoreValue(minInput.value, SCORE_RANGE_MIN);
    let maxValue = normalizeScoreValue(maxInput.value, SCORE_RANGE_MAX);

    if (trigger === 'min' && minValue > maxValue) {
        maxValue = minValue;
    } else if (trigger === 'max' && maxValue < minValue) {
        minValue = maxValue;
    } else if (minValue > maxValue) {
        [minValue, maxValue] = [maxValue, minValue];
    }

    minInput.value = `${minValue}`;
    maxInput.value = `${maxValue}`;

    const useFullRange = isFullScoreRange(minValue, maxValue);
    minField.value = useFullRange ? '' : formatScoreValue(minValue);
    maxField.value = useFullRange ? '' : formatScoreValue(maxValue);

    const toPercent = (value) => ((value - SCORE_RANGE_MIN) / (SCORE_RANGE_MAX - SCORE_RANGE_MIN)) * 100;
    fill.style.left = `${toPercent(minValue)}%`;
    fill.style.right = `${100 - toPercent(maxValue)}%`;

    if (summary) {
        summary.textContent = `${formatScoreValue(minValue)} to ${formatScoreValue(maxValue)} / 10`;
    }

    if (minLabel) {
        minLabel.textContent = formatScoreValue(minValue);
    }

    if (maxLabel) {
        maxLabel.textContent = formatScoreValue(maxValue);
    }
}

function syncScoreRangeControlsFromFields() {
    scoreRangeControls.forEach((control) => {
        const minField = control.querySelector('input[name="resumeMatchMinScore"]');
        const maxField = control.querySelector('input[name="resumeMatchMaxScore"]');
        const minInput = control.querySelector('[data-score-range-min]');
        const maxInput = control.querySelector('[data-score-range-max]');

        if (!minField || !maxField || !minInput || !maxInput) {
            return;
        }

        const minValue = minField.value === ''
            ? SCORE_RANGE_MIN
            : normalizeScoreValue(minField.value, SCORE_RANGE_MIN);
        const maxValue = maxField.value === ''
            ? SCORE_RANGE_MAX
            : normalizeScoreValue(maxField.value, SCORE_RANGE_MAX);

        minInput.value = `${Math.min(minValue, maxValue)}`;
        maxInput.value = `${Math.max(minValue, maxValue)}`;
        updateScoreRangeControl(control);
    });
}

function initializeScoreRangeControls() {
    scoreRangeControls.forEach((control) => {
        if (control.dataset.initialized === 'true') {
            return;
        }

        const minInput = control.querySelector('[data-score-range-min]');
        const maxInput = control.querySelector('[data-score-range-max]');
        const resetButton = control.querySelector('[data-score-range-reset]');
        const controlElement = control.querySelector('.score-range__control');

        bindScoreRangeTouchHandlers(minInput);
        bindScoreRangeTouchHandlers(maxInput);
        bindScoreRangeTrackTouchHandlers(control, controlElement, minInput, maxInput);

        minInput?.addEventListener('input', () => {
            updateScoreRangeControl(control, 'min');
            persistPreferences();
        });
        maxInput?.addEventListener('input', () => {
            updateScoreRangeControl(control, 'max');
            persistPreferences();
        });
        resetButton?.addEventListener('click', () => {
            if (!minInput || !maxInput) {
                return;
            }

            setScoreRangeTouchLock(false);
            minInput.value = `${SCORE_RANGE_MIN}`;
            maxInput.value = `${SCORE_RANGE_MAX}`;
            updateScoreRangeControl(control);
            persistPreferences();
        });

        control.dataset.initialized = 'true';
    });

    syncScoreRangeControlsFromFields();
}

function normalizeOtpValue(value) {
    return `${value ?? ''}`.replace(/\D/g, '').slice(0, 6);
}

function readSelectedValues(fieldName) {
    const field = getField(fieldName);
    if (!field?.selectedOptions) {
        return [];
    }

    return [...field.selectedOptions].map((option) => option.value);
}

function readFileValue(fieldName) {
    const field = getField(fieldName);
    return field?.files?.[0] ?? null;
}

function normalizeCronLines(value) {
    return [...new Set(`${value ?? ''}`
        .split(/\r?\n+/g)
        .map((line) => line.trim())
        .filter(Boolean))];
}

function appendCronPreset(cronValue) {
    const cronField = getField('cronExpression');
    if (!cronField || !cronValue) {
        return;
    }

    const lines = normalizeCronLines(cronField.value);
    if (!lines.includes(cronValue)) {
        lines.push(cronValue);
    }

    cronField.value = lines.join('\n');
    persistPreferences();
}

function bootstrap() {
    hydratePreferences();
    resetSearchPagination();
    hydrateAppliedJobsCache();
    renderSessionChrome();
    syncOtpFormState();
    window.addEventListener('storage', handleStorageUpdate);

    if (requiresAuth && !getActiveApiKey()) {
        redirectToLogin();
        return;
    }

    if (resultsList) {
        renderResults([]);
    }

    if (resultsSummary) {
        updateSummary();
    }

    if (accountForm && page === 'account') {
        accountForm.addEventListener('submit', handleAccountSubmit);
    }

    if (searchForm && searchButton) {
        searchForm.addEventListener('submit', handleSearchSubmit);
    } else if (searchForm) {
        searchForm.addEventListener('submit', (event) => {
            event.preventDefault();
        });
    }

    nextPageButton?.addEventListener('click', () => changePageNumber(1));
    previousPageButton?.addEventListener('click', () => changePageNumber(-1));
    resetFiltersButton?.addEventListener('click', handleReset);
    requestOtpButton?.addEventListener('click', handleRequestOtp);
    void initGoogleLogin();
    verifyOtpButton?.addEventListener('click', handleVerifyOtp);
    getField('signupEmail')?.addEventListener('input', handleAuthEmailInput);
    getField('signupOtp')?.addEventListener('input', handleOtpInput);
    openVisibleButton?.addEventListener('click', openVisibleJobs);
    clearAppliedButton?.addEventListener('click', () => {
        void handleClearAppliedJobs();
    });
    sendEmailButton?.addEventListener('click', handleSendEmail);
    saveAlertButton?.addEventListener('click', handleSaveAlert);
    refreshAlertsButton?.addEventListener('click', loadAlerts);
    selectiveResetButtons.forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            resetField(button.dataset.resetTarget);
        });
    });
    cronPresetButtons.forEach((button) => {
        button.addEventListener('click', () => {
            appendCronPreset(button.dataset.cronValue);
        });
    });

    // Visual cron builder
    const cronTabs = document.querySelectorAll('.cron-tab');
    const cronPanelInterval = document.querySelector('#cron-panel-interval');
    const cronPanelDaily = document.querySelector('#cron-panel-daily');

    cronTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            cronTabs.forEach(t => t.classList.remove('cron-tab--active'));
            tab.classList.add('cron-tab--active');
            const mode = tab.dataset.mode;
            if (cronPanelInterval) cronPanelInterval.hidden = mode !== 'interval';
            if (cronPanelDaily) cronPanelDaily.hidden = mode !== 'daily';
        });
    });

    document.querySelector('#cron-add-interval')?.addEventListener('click', () => {
        const val = parseInt(document.querySelector('#cron-interval-value')?.value || '30', 10);
        const unit = document.querySelector('#cron-interval-unit')?.value || 'minutes';
        const cron = unit === 'minutes' ? `*/${val} * * * *` : `0 */${val} * * *`;
        appendCronPreset(cron);
    });

    document.querySelector('#cron-add-daily')?.addEventListener('click', () => {
        let hour = parseInt(document.querySelector('#cron-hour')?.value || '9', 10);
        const minute = parseInt(document.querySelector('#cron-minute')?.value || '0', 10);
        const ampm = document.querySelector('#cron-ampm')?.value || 'AM';
        if (ampm === 'PM' && hour !== 12) hour += 12;
        if (ampm === 'AM' && hour === 12) hour = 0;
        const days = [...document.querySelectorAll('.cron-day-chips input:checked')].map(c => c.value);
        const dayStr = days.length === 7 || days.length === 0 ? '*' : days.join(',');
        const cron = `${minute} ${hour} * * ${dayStr}`;
        appendCronPreset(cron);
    });
    hideAppliedInput?.addEventListener('change', () => {
        persistPreferences();
        rerenderFromLastResponse();
    });
    resultsSortInput?.addEventListener('change', () => {
        persistPreferences();
        rerenderFromLastResponse();
    });
    apiKeyInput?.addEventListener('change', () => {
        persistPreferences();
        renderSessionChrome();
    });
    getField('signupName')?.addEventListener('input', persistPreferences);
    getField('phoneCountryCode')?.addEventListener('change', persistPreferences);
    getField('phoneNumber')?.addEventListener('input', persistPreferences);
    apiKeyInput?.addEventListener('blur', async () => {
        persistPreferences();
        renderSessionChrome();
        if (apiKeyInput?.value?.trim()) {
            await refreshSessionProfile({ silent: true });
        }
    });
    getField('resumeFile')?.addEventListener('change', () => {
        updateResumeFileState();
        const file = readFileValue('resumeFile');
        if (file) {
            void autofillFromResume({ resumeFile: file });
        } else {
            setResumeAutofillState('');
        }
    });
    let resumeUrlAutofillTimer = null;
    const resumeUrlField = getField('resumeUrl');
    const scheduleResumeUrlAutofill = (delayMs) => {
        persistPreferences();
        const resumeUrl = resumeUrlField?.value?.trim() ?? '';
        clearTimeout(resumeUrlAutofillTimer);
        if (!resumeUrl) {
            lastAutofilledResumeUrl = '';
            setResumeAutofillState('');
            return;
        }
        if (!normalizeResumeUrl(resumeUrl)) {
            setResumeAutofillState('Paste the full resume link — fields fill automatically.');
            return;
        }
        // No Enter / blur needed: typing or pasting alone triggers the read
        // after a short pause, so a half-typed link is never fetched.
        resumeUrlAutofillTimer = setTimeout(() => {
            void autofillFromResume({ resumeUrl });
        }, delayMs);
    };
    resumeUrlField?.addEventListener('input', (event) => {
        const pasted = event.inputType === 'insertFromPaste'
            || event.inputType === 'insertFromDrop';
        scheduleResumeUrlAutofill(pasted ? 250 : 700);
    });
    // Backup paths only (autofill, browser restore, leaving the field) —
    // the input handler above is what makes this work without Enter.
    resumeUrlField?.addEventListener('change', () => scheduleResumeUrlAutofill(0));
    if (resumeUrlField?.value?.trim()) {
        scheduleResumeUrlAutofill(600);
    }
    getField('cronExpression')?.addEventListener('input', persistPreferences);
    refreshSessionButton?.addEventListener('click', async () => {
        try {
            setLoadingState(true);
            await refreshSessionProfile();
            showStatus('Session refreshed.', 'success');
        } catch (error) {
            showStatus(error.message, 'error');
        } finally {
            setLoadingState(false);
        }
    });
    copyApiKeyButton?.addEventListener('click', handleCopyApiKey);
    signOutButtons.forEach((button) => {
        button.addEventListener('click', handleSignOut);
    });
    updateResumeFileState();
    initializeScoreRangeControls();

    if (alertsList) {
        loadAlerts().catch(() => {
            renderAlerts([]);
        });
    }

    if (getActiveApiKey()) {
        void refreshSessionProfile({ silent: true });
        void loadAppliedJobs({ silent: true });
    }
}

function defaultApiKeyValue() {
    return '';
}

function normalizeApiKeyValue(value) {
    const normalized = `${value ?? ''}`.trim();
    return normalized === LEGACY_LOCAL_DEV_API_KEY ? '' : normalized;
}

function readStoredPreferences() {
    if (!isBrowser) {
        return {};
    }

    try {
        const value = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}');
        return value && typeof value === 'object' ? value : {};
    } catch {
        return {};
    }
}

function writeStoredPreferences(preferences) {
    if (!isBrowser) {
        return;
    }

    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
}

function getNextPath() {
    if (!isBrowser) {
        return authRedirect;
    }

    const params = new URLSearchParams(window.location.search);
    const next = params.get('next') || '';
    return next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : authRedirect;
}

function redirectToLogin() {
    if (!isBrowser) {
        return;
    }

    const next = `${window.location.pathname}${window.location.search}` || '/app/account';
    const params = new URLSearchParams({ next });
    window.location.replace(`/login?${params.toString()}`);
}

function getStoredApiKey(preferences = readStoredPreferences()) {
    return normalizeApiKeyValue(preferences.apiKey);
}

function getActiveApiKey() {
    const storedApiKey = getStoredApiKey();
    return normalizeApiKeyValue(apiKeyInput?.value) || storedApiKey || '';
}

function setActiveApiKey(apiKey) {
    const normalized = normalizeApiKeyValue(apiKey);
    if (apiKeyInput) {
        apiKeyInput.value = normalized;
    }

    writeStoredPreferences({
        ...readStoredPreferences(),
        apiKey: normalized,
    });
}

function getStoredSessionProfile() {
    if (!isBrowser) {
        return null;
    }

    try {
        const value = JSON.parse(localStorage.getItem(SESSION_PROFILE_STORAGE_KEY) ?? 'null');
        return value && typeof value === 'object' ? value : null;
    } catch {
        return null;
    }
}

function saveSessionProfile(profile) {
    if (!isBrowser) {
        return;
    }

    if (!profile || typeof profile !== 'object') {
        localStorage.removeItem(SESSION_PROFILE_STORAGE_KEY);
        return;
    }

    localStorage.setItem(SESSION_PROFILE_STORAGE_KEY, JSON.stringify(profile));
}

function applyAuthGateState(isAuthenticated) {
    if (authGate) {
        authGate.hidden = isAuthenticated;
    }

    if (protectedContent) {
        protectedContent.hidden = !isAuthenticated;
    }
}

function renderSessionChrome(profile = getStoredSessionProfile()) {
    const preferences = readStoredPreferences();
    const isAuthenticated = Boolean(getActiveApiKey());
    const activeProfile = isAuthenticated ? profile : null;
    const email = activeProfile?.email
        || readTrimmedFieldValue('signupEmail')
        || preferences.signupEmail
        || (isAuthenticated ? 'Signed-in session ready' : 'Log in with email OTP');
    const name = activeProfile?.name
        || readTrimmedFieldValue('signupName')
        || preferences.signupName
        || (isAuthenticated ? 'ApplyDesk user' : 'Guest');
    const stateLabel = isAuthenticated ? 'Signed in' : 'Guest mode';

    sessionStateNodes.forEach((node) => {
        node.textContent = stateLabel;
    });
    sessionEmailNodes.forEach((node) => {
        node.textContent = email;
    });
    sessionNameNodes.forEach((node) => {
        node.textContent = name;
    });
    authOnlyNodes.forEach((node) => {
        node.hidden = !isAuthenticated;
    });
    guestOnlyNodes.forEach((node) => {
        node.hidden = isAuthenticated;
    });
    signOutButtons.forEach((button) => {
        button.hidden = !isAuthenticated;
    });

    if (refreshSessionButton) {
        refreshSessionButton.disabled = !isAuthenticated;
    }

    if (copyApiKeyButton) {
        copyApiKeyButton.disabled = !isAuthenticated;
    }

    if (requiresAuth) {
        applyAuthGateState(isAuthenticated);
    }
}

function syncAuthStateFromStorage() {
    const storedApiKey = getStoredApiKey();

    if (apiKeyInput) {
        apiKeyInput.value = storedApiKey || defaultApiKeyValue();
    }

    const profile = storedApiKey ? getStoredSessionProfile() : null;
    fillSessionFields(profile);
    renderSessionChrome(profile);
    void loadAppliedJobs({ silent: true });

    if (requiresAuth && !storedApiKey) {
        redirectToLogin();
    }
}

function handleStorageUpdate(event) {
    if (!event || ![APPLIED_JOBS_STORAGE_KEY, PREFERENCES_STORAGE_KEY, SESSION_PROFILE_STORAGE_KEY].includes(event.key)) {
        return;
    }

    if (event.key === APPLIED_JOBS_STORAGE_KEY) {
        if (appliedJobsPersistenceMode !== 'local') {
            return;
        }

        hydrateAppliedJobsCache();
        rerenderFromLastResponse();
        return;
    }

    syncAuthStateFromStorage();
}

function syncOtpFormState() {
    if (authMode !== 'login') {
        return;
    }

    const email = readTrimmedFieldValue('signupEmail');
    const otpField = getField('signupOtp');
    const otpValue = normalizeOtpValue(otpField?.value);
    const hasOtp = otpValue.length === 6;

    if (otpField && otpField.value !== otpValue) {
        otpField.value = otpValue;
    }

    if (requestOtpButton) {
        requestOtpButton.disabled = uiLoading || !email;
    }

    if (otpField) {
        otpField.disabled = uiLoading || !otpRequested;
    }

    if (otpFieldRow) {
        otpFieldRow.hidden = !otpRequested;
    }

    if (otpHint) {
        otpHint.textContent = otpRequested ? 'Enter the 6-digit code.' : 'Request OTP first.';
    }

    if (otpSubmitRow) {
        otpSubmitRow.hidden = !otpRequested || !hasOtp;
    }

    if (verifyOtpButton) {
        verifyOtpButton.hidden = !otpRequested || !hasOtp;
        verifyOtpButton.disabled = uiLoading || !hasOtp;
    }
}

function resetOtpRequestState({ keepStatus = true } = {}) {
    otpRequested = false;
    otpRequestedEmail = '';

    const otpField = getField('signupOtp');
    if (otpField) {
        otpField.value = '';
    }

    if (!keepStatus) {
        hideStatus();
    }

    syncOtpFormState();
}

function activateOtpRequestState(email) {
    otpRequested = true;
    otpRequestedEmail = email;
    syncOtpFormState();

    const otpField = getField('signupOtp');
    otpField?.focus();
}

function handleAuthEmailInput() {
    const email = readTrimmedFieldValue('signupEmail');
    const isSameRequestedEmail = otpRequested && email === otpRequestedEmail;

    if (!isSameRequestedEmail && otpRequested) {
        resetOtpRequestState();
    } else {
        syncOtpFormState();
    }

    persistPreferences();
}

function handleOtpInput() {
    const otpField = getField('signupOtp');
    if (otpField) {
        otpField.value = normalizeOtpValue(otpField.value);
    }

    syncOtpFormState();
}

function normalizeSessionProfile(profile) {
    if (!profile || typeof profile !== 'object') {
        return null;
    }

    return {
        clientId: profile.clientId ?? null,
        email: profile.email ?? null,
        name: profile.name ?? null,
        phoneNumber: profile.phoneNumber ?? null,
        role: profile.role ?? null,
    };
}

function fillSessionFields(profile) {
    if (!profile) {
        return;
    }

    const emailField = getField('signupEmail');
    if (emailField) {
        emailField.value = profile.email ?? '';
    }

    const nameField = getField('signupName');
    if (nameField) {
        nameField.value = profile.name ?? '';
    }

    const phoneParts = splitPhoneNumber(profile.phoneNumber);
    const phoneCountryCodeField = getField('phoneCountryCode');
    if (phoneCountryCodeField) {
        phoneCountryCodeField.value = phoneParts.countryCode;
    }

    const phoneField = getField('phoneNumber');
    if (phoneField) {
        phoneField.value = phoneParts.localNumber;
    }

    const deliveryEmailField = getField('deliveryEmail');
    if (deliveryEmailField && !deliveryEmailField.value && profile.email) {
        deliveryEmailField.value = profile.email;
    }
}

async function refreshSessionProfile({ silent = false } = {}) {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        saveSessionProfile(null);
        setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
        renderSessionChrome(null);
        return null;
    }

    try {
        const response = await request('/v1/auth/me', {
            method: 'GET',
            headers: {
                'x-api-key': apiKey,
            },
        });
        const profile = normalizeSessionProfile(response.identity);
        saveSessionProfile(profile);
        fillSessionFields(profile);
        persistPreferences();
        renderSessionChrome(profile);
        await loadAppliedJobs({ silent: true });
        return profile;
    } catch (error) {
        if (`${error.message ?? ''}`.toLowerCase().includes('api key')) {
            if (apiKeyInput) {
                apiKeyInput.value = '';
            }
            writeStoredPreferences({
                ...readStoredPreferences(),
                apiKey: '',
            });
            saveSessionProfile(null);
            setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
            persistPreferences();
            renderSessionChrome(null);
            if (requiresAuth) {
                redirectToLogin();
            }
        }

        if (!silent) {
            throw error;
        }

        renderSessionChrome(getStoredSessionProfile());
        return null;
    }
}

async function updateCurrentProfile({ name, phoneNumber }) {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        throw new Error('Log in to continue.');
    }

    const response = await request('/v1/auth/profile', {
        method: 'PATCH',
        headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
        },
        body: JSON.stringify({
            name,
            phoneNumber: phoneNumber || null,
        }),
    });

    return normalizeSessionProfile(response.identity);
}

async function handleAccountSubmit(event) {
    event.preventDefault();

    const name = readTrimmedFieldValue('signupName');
    const phoneNumber = composePhoneNumber({
        countryCode: readTrimmedFieldValue('phoneCountryCode'),
        localNumber: readTrimmedFieldValue('phoneNumber'),
    });
    if (!name) {
        showStatus('Name is required.', 'error');
        return;
    }

    try {
        setLoadingState(true);
        const profile = await updateCurrentProfile({ name, phoneNumber });
        saveSessionProfile(profile);
        fillSessionFields(profile);
        persistPreferences();
        renderSessionChrome(profile);
        showStatus('Profile updated.', 'success');
    } catch (error) {
        showStatus(error.message, 'error');
    } finally {
        setLoadingState(false);
    }
}

async function handleSearchSubmit(event) {
    event.preventDefault();

    const isPageNavigation = pendingSearchPageNumber != null;
    if (!isPageNavigation) {
        setSearchPageNumber(DEFAULT_SEARCH_PAGE_NUMBER);
    }

    const payload = buildPayload(searchForm);
    const validationError = validatePayload(payload);
    if (validationError) {
        pendingSearchPageNumber = null;
        updatePaginationControls();
        showStatus(validationError, 'error');
        return;
    }

    searchLoadingState = {
        pageNumber: payload.pageNumber,
        isPageNavigation,
    };
    setLoadingState(true);
    renderSearchLoadingState();
    updateSummary();
    showStatus(isPageNavigation ? `Loading page ${payload.pageNumber}...` : `Searching page ${payload.pageNumber}...`);

    try {
        const response = await searchJobs(payload);
        lastResponse = {
            payload,
            response,
        };
        searchLoadingState = null;

        persistPreferences();
        rerenderFromLastResponse();
        showStatus('Results loaded.', 'success');
    } catch (error) {
        searchLoadingState = null;
        if (lastResponse) {
            rerenderFromLastResponse();
        } else {
            renderResults([]);
            updateSummary();
        }
        showStatus(error.message, 'error');
    } finally {
        pendingSearchPageNumber = null;
        searchLoadingState = null;
        setLoadingState(false);
    }
}

async function handleSendEmail() {
    const payload = buildPayload(searchForm);
    const validationError = validatePayload(payload, {
        requireDeliveryEmail: true,
    });
    if (validationError) {
        showStatus(validationError, 'error');
        return;
    }

    setLoadingState(true);
    showStatus('Sending jobs email...');

    try {
        const response = await sendJobsByEmail(payload);
        persistPreferences();
        showStatus(`Sent ${response.count} jobs to ${response.recipientEmail}.`, 'success');
    } catch (error) {
        showStatus(error.message, 'error');
    } finally {
        setLoadingState(false);
    }
}

const GOOGLE_ERROR_MESSAGES = {
    google_cancelled: 'Google sign-in was cancelled. You can try again or use email OTP.',
    google_not_configured: 'Google sign-in is not available yet. Please use email OTP.',
    google_domain_not_allowed: 'This Google account is not allowed here. Try another account or email OTP.',
    google_state_invalid: 'Google sign-in expired. Please try again.',
    google_exchange_expired: 'Google sign-in expired. Please try again.',
};

async function initGoogleLogin() {
    if (authMode !== 'login' || !googleLoginButton) {
        return;
    }
    const params = new URLSearchParams(window.location.search);
    const next = getNextPath();
    googleLoginButton.href = `/v1/auth/google?next=${encodeURIComponent(next)}`;
    if (params.get('error')) {
        showStatus(GOOGLE_ERROR_MESSAGES[params.get('error')] ?? 'Google sign-in failed. Please try again or use email OTP.', 'error');
    }
    try {
        const providers = await request('/v1/auth/providers');
        if (!providers.google) {
            googleLoginButton.setAttribute('aria-disabled', 'true');
            googleLoginButton.title = 'Google sign-in is not configured yet';
        }
    } catch {}
    if (params.get('google') === 'complete') {
        setLoadingState(true);
        showStatus('Finishing Google sign-in...');
        try {
            const response = await request('/v1/auth/google/exchange', { method: 'POST' });
            setActiveApiKey(response.apiKey);
            const profile = normalizeSessionProfile(response.user);
            saveSessionProfile(profile);
            fillSessionFields(profile);
            persistPreferences();
            renderSessionChrome(profile);
            showStatus(`Signed in as ${response.user.email}. Redirecting...`, 'success');
            window.setTimeout(() => window.location.assign(next), 400);
        } catch (error) {
            showStatus(GOOGLE_ERROR_MESSAGES[error.code] ?? error.message, 'error');
            window.history.replaceState({}, '', `/login?next=${encodeURIComponent(next)}`);
        } finally {
            setLoadingState(false);
        }
    }
}

async function handleRequestOtp() {
    const email = readTrimmedFieldValue('signupEmail');
    if (!email) {
        showStatus('Email is required.', 'error');
        return;
    }

    setLoadingState(true);
    showStatus('Sending OTP...');

    try {
        await request('/v1/auth/email/request-otp', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                email,
                name: authMode === 'signup' ? (readTrimmedFieldValue('signupName') || undefined) : undefined,
            }),
        });
        persistPreferences();
        activateOtpRequestState(email);
        showStatus(`OTP sent to ${email}.`, 'success');
    } catch (error) {
        resetOtpRequestState();
        showStatus(error.message, 'error');
    } finally {
        setLoadingState(false);
        syncOtpFormState();
    }
}

async function handleVerifyOtp() {
    const email = readTrimmedFieldValue('signupEmail');
    const otp = readTrimmedFieldValue('signupOtp');
    if (!email || !otp) {
        showStatus('Email and OTP are required.', 'error');
        return;
    }

    setLoadingState(true);
    showStatus('Verifying OTP...');

    try {
        const response = await request('/v1/auth/email/verify-otp', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                email,
                otp,
                name: authMode === 'signup' ? (readTrimmedFieldValue('signupName') || undefined) : undefined,
            }),
        });
        setActiveApiKey(response.apiKey);
        const otpField = getField('signupOtp');
        if (otpField) {
            otpField.value = '';
        }
        resetOtpRequestState();
        const profile = normalizeSessionProfile(response.user);
        saveSessionProfile(profile);
        fillSessionFields(profile);
        persistPreferences();
        renderSessionChrome(profile);
        showStatus(`Signed in as ${response.user.email}. Redirecting to the dashboard.`, 'success');
        const redirectPath = getNextPath();
        if (redirectPath) {
            window.setTimeout(() => {
                window.location.assign(redirectPath);
            }, 500);
        }
    } catch (error) {
        showStatus(error.message, 'error');
    } finally {
        setLoadingState(false);
        syncOtpFormState();
    }
}

async function handleCopyApiKey() {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        showStatus('No API key is loaded.', 'error');
        return;
    }

    try {
        if (!navigator?.clipboard?.writeText) {
            throw new Error('Clipboard unavailable');
        }
        await navigator.clipboard.writeText(apiKey);
        showStatus('API key copied.', 'success');
    } catch {
        showStatus('Clipboard access is unavailable in this browser.', 'error');
    }
}

function handleSignOut() {
    const preferences = readStoredPreferences();
    if (apiKeyInput) {
        apiKeyInput.value = '';
    }

    writeStoredPreferences({
        ...preferences,
        apiKey: '',
    });
    saveSessionProfile(null);
    setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
    persistPreferences();
    renderSessionChrome(null);
    rerenderFromLastResponse();
    hideStatus();

    if (requiresAuth) {
        redirectToLogin();
    }
}

async function handleSaveAlert() {
    const payload = buildPayload(searchForm);
    const validationError = validatePayload(payload, {
        requireDeliveryEmail: true,
        requireCronExpression: true,
    });
    if (validationError) {
        showStatus(validationError, 'error');
        return;
    }

    setLoadingState(true);
    showStatus('Saving email alert...');

    try {
        const response = await createEmailAlert(payload);
        persistPreferences();
        await loadAlerts();
        const count = response.count ?? response.alerts?.length ?? (response.alert ? 1 : 0);
        const nextRunAt = response.alert?.nextRunAt;
        showStatus(
            count > 1
                ? `Saved ${count} alerts. First next run: ${formatDateTime(nextRunAt)}.`
                : `Saved alert for ${response.alert.recipientEmail}. Next run: ${formatDateTime(nextRunAt)}.`,
            'success',
        );
    } catch (error) {
        showStatus(error.message, 'error');
    } finally {
        setLoadingState(false);
    }
}

function handleReset() {
    const existingApiKey = getActiveApiKey();
    searchForm?.reset();

    if (apiKeyInput) {
        apiKeyInput.value = existingApiKey || defaultApiKeyValue();
    }

    if (hideAppliedInput) {
        hideAppliedInput.checked = true;
    }

    if (resultsSortInput) {
        resultsSortInput.value = 'api';
    }

    resetSearchPagination();

    if (getField('cronPreset')) {
        getField('cronPreset').value = '0 * * * *';
    }

    if (getField('cronExpression')) {
        getField('cronExpression').value = '0 * * * *';
    }

    lastResponse = null;
    lastVisibleItems = [];

    if (resultsList) {
        renderResults([]);
    }

    if (resultsSummary) {
        updateSummary();
    }

    updateResumeFileState();
    syncScoreRangeControlsFromFields();
    persistPreferences();
    renderSessionChrome();
    hideStatus();
}

function resetField(fieldName) {
    const field = getField(fieldName);
    if (!field) {
        return;
    }

    if (typeof HTMLSelectElement !== 'undefined' && field instanceof HTMLSelectElement) {
        [...field.options].forEach((option) => {
            option.selected = false;
        });
    } else if (field.type === 'file') {
        field.value = '';
        resumeAutofillSequence += 1;
        setResumeAutofillState('');
        updateResumeFileState();
    } else {
        field.value = '';
    }

    persistPreferences();
}

function changePageNumber(delta) {
    if (!searchForm || uiLoading || pendingSearchPageNumber != null) {
        return;
    }

    const currentValue = lastResponse?.payload?.pageNumber ?? getSearchPageNumber();
    const nextValue = Math.max(DEFAULT_SEARCH_PAGE_NUMBER, currentValue + delta);
    if (nextValue === currentValue) {
        updatePaginationControls();
        return;
    }

    pendingSearchPageNumber = nextValue;
    setSearchPageNumber(nextValue);
    searchForm.requestSubmit();
}

function buildPayload(currentForm) {
    const selectedValues = (fieldName) => {
        const field = currentForm?.elements?.namedItem(fieldName);
        return field?.selectedOptions ? [...field.selectedOptions].map((option) => option.value) : [];
    };
    const parseList = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
    const parseOptionalNumber = (value) => {
        if (!value) {
            return null;
        }

        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : null;
    };

    return {
        alertName: currentForm?.elements?.alertName?.value?.trim?.() ?? '',
        title: currentForm?.elements?.title?.value?.trim?.() ?? '',
        location: currentForm?.elements?.location?.value?.trim?.() ?? '',
        rows: FIXED_ROWS_PER_PAGE,
        pageNumber: page === 'search'
            ? (pendingSearchPageNumber ?? getSearchPageNumber())
            : DEFAULT_SEARCH_PAGE_NUMBER,
        publishedAt: currentForm?.elements?.publishedAt?.value ?? '',
        companyName: parseList(currentForm?.elements?.companyName?.value ?? ''),
        companyId: parseList(currentForm?.elements?.companyId?.value ?? ''),
        workType: selectedValues('workType'),
        contractType: selectedValues('contractType'),
        experienceLevel: selectedValues('experienceLevel'),
        resumeUrl: normalizeResumeUrl(currentForm?.elements?.resumeUrl?.value)
            || (currentForm?.elements?.resumeUrl?.value?.trim?.() ?? ''),
        resumeFile: currentForm?.elements?.resumeFile?.files?.[0] ?? null,
        resumeMatchMinScore: parseOptionalNumber(currentForm?.elements?.resumeMatchMinScore?.value ?? ''),
        resumeMatchMaxScore: parseOptionalNumber(currentForm?.elements?.resumeMatchMaxScore?.value ?? ''),
        requestDelayMs: FIXED_REQUEST_DELAY_MS,
        detailConcurrency: FIXED_DETAIL_CONCURRENCY,
        deliveryEmail: currentForm?.elements?.deliveryEmail?.value?.trim?.() ?? '',
        cronExpression: currentForm?.elements?.cronExpression?.value?.trim?.() ?? '',
    };
}

async function searchJobs(payload) {
    return requestWithSearchPayload('/v1/jobs/search', payload, {
        includeApplied: !(hideAppliedInput?.checked ?? true),
    });
}

async function sendJobsByEmail(payload) {
    return requestWithSearchPayload('/v1/jobs/deliveries/send', payload);
}

async function createEmailAlert(payload) {
    return requestWithSearchPayload('/v1/jobs/alerts', payload);
}

async function requestWithSearchPayload(path, payload, extraFields = {}) {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        throw new Error('Log in to continue.');
    }

    const headers = {
        'x-api-key': apiKey,
    };

    if (payload.resumeFile) {
        const formData = new FormData();
        appendFormDataValue(formData, 'title', payload.title);
        appendFormDataValue(formData, 'location', payload.location);
        appendFormDataValue(formData, 'rows', payload.rows);
        appendFormDataValue(formData, 'pageNumber', payload.pageNumber);
        appendFormDataValue(formData, 'publishedAt', payload.publishedAt);
        appendFormDataValue(formData, 'companyName', payload.companyName.join(','));
        appendFormDataValue(formData, 'companyId', payload.companyId.join(','));
        appendFormDataValue(formData, 'workType', payload.workType.join(','));
        appendFormDataValue(formData, 'contractType', payload.contractType.join(','));
        appendFormDataValue(formData, 'experienceLevel', payload.experienceLevel.join(','));
        appendFormDataValue(formData, 'resumeUrl', payload.resumeUrl);
        appendFormDataValue(formData, 'resumeMatchMinScore', payload.resumeMatchMinScore);
        appendFormDataValue(formData, 'resumeMatchMaxScore', payload.resumeMatchMaxScore);
        appendFormDataValue(formData, 'requestDelayMs', payload.requestDelayMs);
        appendFormDataValue(formData, 'detailConcurrency', payload.detailConcurrency);
        appendFormDataValue(formData, 'alertName', payload.alertName);
        appendFormDataValue(formData, 'deliveryEmail', payload.deliveryEmail);
        appendFormDataValue(formData, 'cronExpression', payload.cronExpression);
        for (const [key, value] of Object.entries(extraFields)) {
            appendFormDataValue(formData, key, value);
        }
        formData.append('resumeFile', payload.resumeFile);

        return request(path, {
            method: 'POST',
            headers,
            body: formData,
        });
    }

    headers['content-type'] = 'application/json';

    return request(path, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            title: payload.title || undefined,
            location: payload.location || undefined,
            alertName: payload.alertName || undefined,
            rows: payload.rows,
            pageNumber: payload.pageNumber,
            publishedAt: payload.publishedAt || undefined,
            companyName: payload.companyName,
            companyId: payload.companyId,
            workType: payload.workType,
            contractType: payload.contractType,
            experienceLevel: payload.experienceLevel,
            resumeUrl: payload.resumeUrl || undefined,
            resumeMatchMinScore: payload.resumeMatchMinScore ?? undefined,
            resumeMatchMaxScore: payload.resumeMatchMaxScore ?? undefined,
            requestDelayMs: payload.requestDelayMs,
            detailConcurrency: payload.detailConcurrency,
            deliveryEmail: payload.deliveryEmail || undefined,
            cronExpression: payload.cronExpression || undefined,
            ...extraFields,
        }),
    });
}

async function request(path, options) {
    const response = await fetch(path, options);
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};

    if (!response.ok) {
        const error = new Error(payload.error ?? `Request failed with status ${response.status}`);
        error.code = payload.code;
        throw error;
    }

    return payload;
}

function appendFormDataValue(formData, key, value) {
    if (value == null || value === '') {
        return;
    }

    formData.append(key, `${value}`);
}

function validatePayload(payload, { requireDeliveryEmail = false, requireCronExpression = false } = {}) {
    if (!payload.title && payload.companyName.length === 0 && payload.companyId.length === 0) {
        return 'Provide at least a title, company name, or company ID.';
    }

    if (payload.resumeUrl && payload.resumeFile) {
        return 'Provide either a resume URL or a resume file, not both.';
    }

    if (
        (payload.resumeMatchMinScore != null || payload.resumeMatchMaxScore != null)
        && !payload.resumeUrl
        && !payload.resumeFile
    ) {
        return 'Add a resume URL or upload a resume to filter by resume match score.';
    }

    if (
        payload.resumeMatchMinScore != null
        && payload.resumeMatchMaxScore != null
        && payload.resumeMatchMinScore > payload.resumeMatchMaxScore
    ) {
        return 'Minimum resume match score cannot be greater than the maximum.';
    }

    if (requireDeliveryEmail && !payload.deliveryEmail) {
        return 'Delivery email is required.';
    }

    if (requireCronExpression && !payload.cronExpression) {
        return 'Cron expression is required for email alerts.';
    }

    if (requireCronExpression && normalizeCronLines(payload.cronExpression).length === 0) {
        return 'Provide at least one cron expression for email alerts.';
    }

    return null;
}

function updateResumeFileState() {
    if (!resumeFileState) {
        return;
    }

    const file = readFileValue('resumeFile');
    resumeFileState.textContent = file
        ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB`
        : 'No file selected';
}

const EXPERIENCE_LEVEL_LABELS = {
    1: 'Internship',
    2: 'Entry level',
    3: 'Associate',
    4: 'Mid-Senior level',
    5: 'Director',
};

let resumeAutofillSequence = 0;
let lastAutofilledResumeUrl = '';

function setResumeAutofillState(message) {
    if (resumeAutofillState) {
        resumeAutofillState.textContent = message;
    }
}

function normalizeResumeUrl(value) {
    const raw = `${value ?? ''}`.trim();
    if (!raw || /\s/.test(raw)) {
        return '';
    }
    // People paste links like "satyamanand.in/resume" without a scheme;
    // that used to fail URL parsing silently and nothing ever filled.
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    let parsedUrl;
    try {
        parsedUrl = new URL(withScheme);
    } catch {
        return '';
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return '';
    }
    const host = parsedUrl.hostname;
    if (host !== 'localhost' && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)) {
        return '';
    }
    return parsedUrl.href;
}

async function autofillFromResume({ resumeUrl: rawResumeUrl = '', resumeFile = null } = {}) {
    const resumeUrl = rawResumeUrl ? normalizeResumeUrl(rawResumeUrl) : '';
    if (!searchForm || (!resumeUrl && !resumeFile)) {
        return;
    }
    if (resumeUrl && resumeUrl === lastAutofilledResumeUrl) {
        return;
    }
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        setResumeAutofillState('Log in to auto-fill from your resume link.');
        return;
    }

    const sequence = ++resumeAutofillSequence;
    setResumeAutofillState('Reading resume…');
    try {
        let response;
        if (resumeFile) {
            const formData = new FormData();
            formData.append('resumeFile', resumeFile);
            response = await request('/v1/resume/autofill', {
                method: 'POST',
                headers: { 'x-api-key': apiKey },
                body: formData,
            });
        } else {
            response = await request('/v1/resume/autofill', {
                method: 'POST',
                headers: {
                    'x-api-key': apiKey,
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ resumeUrl }),
            });
            lastAutofilledResumeUrl = resumeUrl;
        }
        if (sequence !== resumeAutofillSequence) {
            return;
        }
        // The link may have been edited while this read was in flight;
        // the newer input already scheduled its own read.
        if (resumeUrl && normalizeResumeUrl(getField('resumeUrl')?.value) !== resumeUrl) {
            return;
        }
        applyResumeAutofill(response.autofill ?? {});
    } catch {
        if (sequence === resumeAutofillSequence) {
            lastAutofilledResumeUrl = '';
            setResumeAutofillState('Could not read that resume link yet — check it, fields fill automatically once it works.');
        }
    }
}

function applyResumeAutofill(autofill) {
    const filled = [];
    const setField = (fieldName, value, label) => {
        const field = getField(fieldName);
        if (!field || !value) {
            return;
        }
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        filled.push(label ?? value);
    };

    setField('title', autofill.title);
    setField('location', autofill.location);
    setField(
        'experienceLevel',
        autofill.experienceLevel,
        EXPERIENCE_LEVEL_LABELS[autofill.experienceLevel],
    );
    persistPreferences();
    setResumeAutofillState(filled.length
        ? `Filled from resume: ${filled.join(' · ')}`
        : 'Resume read — no title, location, or experience found in it.');
}

function getResultsSortValue() {
    return resultsSortInput?.value ?? 'api';
}

function sortResultItems(items) {
    const sortValue = getResultsSortValue();
    if (sortValue === 'api') {
        return [...items];
    }

    const sorted = items.map((item, index) => ({
        item,
        index,
        score: typeof item.resumeMatch?.score === 'number' ? item.resumeMatch.score : null,
    }));

    sorted.sort((left, right) => {
        if (left.score == null && right.score == null) {
            return left.index - right.index;
        }

        if (left.score == null) {
            return 1;
        }

        if (right.score == null) {
            return -1;
        }

        const scoreDelta = sortValue === 'match-asc'
            ? left.score - right.score
            : right.score - left.score;
        return scoreDelta || (left.index - right.index);
    });

    return sorted.map(({ item }) => item);
}

function rerenderFromLastResponse() {
    if (!lastResponse) {
        renderResults([]);
        updateSummary();
        return;
    }

    const appliedJobs = getAppliedJobIds();
    const hideApplied = hideAppliedInput.checked;
    const visibleItems = lastResponse.response.items.filter((item) => !hideApplied || !appliedJobs.has(item.jobId));
    const sortedVisibleItems = sortResultItems(visibleItems);
    lastVisibleItems = sortedVisibleItems;
    renderResults(sortedVisibleItems);
    updateSummary(sortedVisibleItems.length);
}

function renderResults(items) {
    if (!resultsList || !jobCardTemplate) {
        return;
    }

    resultsList.setAttribute('aria-busy', 'false');
    resultsList.innerHTML = '';
    updatePaginationControls();

    if (items.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state';
        emptyState.textContent = lastResponse
            ? 'No visible jobs for this page after the current filters.'
            : 'No jobs loaded yet.';
        resultsList.append(emptyState);
        return;
    }

    const appliedJobs = getAppliedJobIds();

    for (const item of items) {
        const fragment = jobCardTemplate.content.cloneNode(true);
        const card = fragment.querySelector('.job-card');
        const logo = fragment.querySelector('.job-card__logo');
        const meta = fragment.querySelector('.job-card__meta');
        const title = fragment.querySelector('.job-card__title');
        const company = fragment.querySelector('.job-card__company');
        const score = fragment.querySelector('.job-card__score');
        const chips = fragment.querySelector('.job-card__chips');
        const breakdown = fragment.querySelector('.job-card__breakdown');
        const breakdownToggle = fragment.querySelector('.job-card__breakdown-toggle');
        const breakdownLabel = fragment.querySelector('.job-card__breakdown-toggle-label');
        const applyButton = fragment.querySelector('.job-card__apply');
        const toggleButton = fragment.querySelector('.job-card__toggle');

        const isApplied = appliedJobs.has(item.jobId);
        card.dataset.applied = `${isApplied}`;

        if (logo && item.companyLogoUrl) {
            logo.src = item.companyLogoUrl;
            logo.hidden = false;
            logo.style.display = 'block';
        }

        meta.textContent = [item.location, item.postedTimeAgo || item.listedAtText, item.applicantsText, `Job ID ${item.jobId}`].filter(Boolean).join(' · ');
        title.textContent = item.title ?? 'Untitled role';
        company.textContent = item.companyName ?? 'Unknown company';

        if (item.resumeMatch) {
            score.innerHTML = `<strong>${item.resumeMatch.score}</strong><span>/10 match</span>`;
        } else {
            score.innerHTML = '<strong>--</strong><span>No resume</span>';
        }

        applyButton.href = item.url ?? '#';
        applyButton.textContent = isApplied ? 'Open applied job' : 'Open job';

        const breakdownItems = [
            createChip(item.employmentType, 'default'),
            createChip(item.seniorityLevel, 'default'),
            createChip(item.industries, 'default'),
            createChip(item.resumeMatch?.matchedPhrases?.[0], 'accent'),
            createChip(item.resumeMatch?.matchedKeywords?.[0], 'olive'),
        ].filter(Boolean);

        for (const chip of breakdownItems) {
            chips.append(chip);
        }

        if (item.resumeMatch?.breakdown) {
            for (const [key, value] of Object.entries(item.resumeMatch.breakdown)) {
                breakdown.append(createChip(`${humanizeMetricName(key)} ${value}`, 'default'));
            }
            breakdownToggle.hidden = false;
            breakdownToggle.addEventListener('click', () => {
                const isHidden = breakdown.hidden;
                breakdown.hidden = !isHidden;
                breakdownLabel.textContent = isHidden ? 'Hide match details' : 'Show match details';
                breakdownToggle.querySelector('.job-card__breakdown-toggle-icon').textContent = isHidden ? '▴' : '▾';
            });
        }

        toggleButton.textContent = isApplied ? 'Remove applied mark' : 'Mark applied';
        toggleButton.addEventListener('click', () => {
            void handleAppliedJobToggle(item.jobId);
        });

        resultsList.append(fragment);
    }
}

function renderSearchLoadingState() {
    if (!resultsList) {
        return;
    }

    resultsList.setAttribute('aria-busy', 'true');
    resultsList.innerHTML = '';
    updatePaginationControls();

    const loadingState = document.createElement('div');
    loadingState.className = 'results-loading';
    loadingState.setAttribute('role', 'status');
    loadingState.setAttribute('aria-live', 'polite');

    const pageNumber = searchLoadingState?.pageNumber ?? getSearchPageNumber();

    const title = document.createElement('strong');
    title.className = 'results-loading__title';
    title.textContent = searchLoadingState?.isPageNavigation
        ? `Loading page ${pageNumber}...`
        : 'Searching for jobs...';

    const description = document.createElement('p');
    description.className = 'results-loading__text';
    description.textContent = 'Fetching results and scoring resume matches. Please wait.';

    const skeletons = document.createElement('div');
    skeletons.className = 'results-loading__skeletons';

    for (let index = 0; index < 3; index += 1) {
        const skeleton = document.createElement('div');
        skeleton.className = 'results-loading__skeleton';
        skeletons.append(skeleton);
    }

    loadingState.append(title, description, skeletons);
    resultsList.append(loadingState);
}

function createChip(value, tone) {
    if (!value) {
        return null;
    }

    const chip = document.createElement('span');
    chip.className = `chip${tone === 'accent' ? ' chip--accent' : tone === 'olive' ? ' chip--olive' : ''}`;
    chip.textContent = value;
    return chip;
}

function humanizeMetricName(value) {
    return value
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, (letter) => letter.toUpperCase());
}

function updateSummary(visibleCount = 0) {
    if (!resultsSummary) {
        return;
    }

    if (searchLoadingState) {
        resultsSummary.textContent = searchLoadingState.isPageNavigation
            ? `Loading page ${searchLoadingState.pageNumber}...`
            : `Searching page ${searchLoadingState.pageNumber}...`;
        return;
    }

    if (!lastResponse) {
        resultsSummary.textContent = 'Run a search to load jobs.';
        return;
    }

    const { payload, response } = lastResponse;
    const pageText = `Page ${payload.pageNumber}`;
    const scoredText = response.resumeMatchScoredCount != null
        ? ` · scored ${response.resumeMatchScoredCount}`
        : '';
    resultsSummary.textContent = `${pageText} · visible ${visibleCount} / returned ${response.count}${scoredText} · scanned ${response.pagesScanned} search pages`;
}

function updatePaginationControls() {
    if (!paginationFooter) {
        return;
    }

    if (!lastResponse) {
        paginationFooter.style.display = 'none';
        if (previousPageButton) {
            previousPageButton.disabled = true;
            previousPageButton.textContent = '← Previous';
        }
        if (nextPageButton) {
            nextPageButton.disabled = true;
            nextPageButton.textContent = 'Next →';
        }
        return;
    }

    paginationFooter.style.display = 'flex';

    if (previousPageButton) {
        previousPageButton.textContent = '← Previous';
    }

    if (nextPageButton) {
        nextPageButton.textContent = 'Next →';
    }

    if (previousPageButton) {
        previousPageButton.disabled = uiLoading || lastResponse.payload.pageNumber <= DEFAULT_SEARCH_PAGE_NUMBER;
    }

    if (nextPageButton) {
        nextPageButton.disabled = uiLoading || (lastResponse.response.count ?? 0) < FIXED_ROWS_PER_PAGE;
    }

    if (uiLoading && searchLoadingState?.isPageNavigation) {
        if (searchLoadingState.pageNumber > lastResponse.payload.pageNumber) {
            nextPageButton && (nextPageButton.textContent = 'Loading…');
        } else if (searchLoadingState.pageNumber < lastResponse.payload.pageNumber) {
            previousPageButton && (previousPageButton.textContent = 'Loading…');
        }
    }
}

function setLoadingState(isLoading) {
    uiLoading = isLoading;

    if (requestOtpButton) {
        requestOtpButton.disabled = isLoading || !readTrimmedFieldValue('signupEmail');
        requestOtpButton.textContent = isLoading ? 'Working…' : 'Send OTP';
    }

    if (verifyOtpButton) {
        verifyOtpButton.disabled = isLoading || normalizeOtpValue(readTrimmedFieldValue('signupOtp')).length !== 6;
        verifyOtpButton.textContent = isLoading
            ? 'Working…'
            : authMode === 'login'
                ? 'Continue'
                : 'Verify OTP';
    }

    if (searchButton) {
        searchButton.disabled = isLoading;
        searchButton.textContent = isLoading && !searchLoadingState?.isPageNavigation ? 'Searching…' : 'Search Jobs';
    }

    nextPageButton && (nextPageButton.disabled = isLoading);
    previousPageButton && (previousPageButton.disabled = isLoading);
    resultsSortInput && (resultsSortInput.disabled = isLoading);
    openVisibleButton && (openVisibleButton.disabled = isLoading);
    clearAppliedButton && (clearAppliedButton.disabled = isLoading);

    if (sendEmailButton) {
        sendEmailButton.disabled = isLoading;
        sendEmailButton.textContent = isLoading ? 'Working…' : 'Send Jobs Now';
    }

    if (saveAlertButton) {
        saveAlertButton.disabled = isLoading;
        saveAlertButton.textContent = isLoading ? 'Working…' : 'Save Email Alert';
    }

    if (refreshSessionButton) {
        refreshSessionButton.disabled = isLoading || !getActiveApiKey();
    }

    if (refreshAlertsButton) {
        refreshAlertsButton.disabled = isLoading;
    }

    if (saveProfileButton) {
        saveProfileButton.disabled = isLoading;
        saveProfileButton.textContent = isLoading ? 'Saving…' : 'Save profile';
    }

    updatePaginationControls();
}

function showStatus(message, tone) {
    if (!statusBanner) {
        return;
    }

    statusBanner.hidden = false;
    statusBanner.dataset.tone = tone ?? '';
    statusBanner.textContent = message;
}

function hideStatus() {
    if (!statusBanner) {
        return;
    }

    statusBanner.hidden = true;
    statusBanner.textContent = '';
    delete statusBanner.dataset.tone;
}

function readLocalAppliedJobIds() {
    try {
        const value = JSON.parse(localStorage.getItem(APPLIED_JOBS_STORAGE_KEY) ?? '[]');
        return new Set(Array.isArray(value) ? value : []);
    } catch {
        return new Set();
    }
}

function saveLocalAppliedJobIds(appliedJobs) {
    localStorage.setItem(APPLIED_JOBS_STORAGE_KEY, JSON.stringify([...appliedJobs]));
}

function hydrateAppliedJobsCache() {
    setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
}

function setAppliedJobIds(appliedJobs, { source = appliedJobsPersistenceMode } = {}) {
    const normalized = new Set(
        [...appliedJobs]
            .map((jobId) => `${jobId ?? ''}`.trim())
            .filter(Boolean),
    );
    appliedJobsPersistenceMode = source;
    appliedJobsCache = normalized;

    if (source === 'local') {
        if (normalized.size === 0) {
            localStorage.removeItem(APPLIED_JOBS_STORAGE_KEY);
        } else {
            saveLocalAppliedJobIds(normalized);
        }
    }
}

function getAppliedJobIds() {
    return new Set(appliedJobsCache);
}

async function loadAppliedJobs({ silent = false } = {}) {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
        return null;
    }

    try {
        const response = await request('/v1/jobs/applied', {
            method: 'GET',
            headers: {
                'x-api-key': apiKey,
            },
        });
        setAppliedJobIds(
            new Set((response.items ?? []).map((item) => `${item?.jobId ?? ''}`.trim()).filter(Boolean)),
            { source: 'remote' },
        );
        rerenderFromLastResponse();
        return response;
    } catch (error) {
        setAppliedJobIds(readLocalAppliedJobIds(), { source: 'local' });
        if (!silent) {
            throw error;
        }

        return null;
    }
}

async function markAppliedJob(jobId) {
    const normalizedJobId = `${jobId ?? ''}`.trim();
    if (!normalizedJobId) {
        throw new Error('Job ID is required.');
    }

    if (appliedJobsPersistenceMode === 'remote') {
        await request('/v1/jobs/applied', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-api-key': getActiveApiKey(),
            },
            body: JSON.stringify({
                jobId: normalizedJobId,
            }),
        });
        const appliedJobs = getAppliedJobIds();
        appliedJobs.add(normalizedJobId);
        setAppliedJobIds(appliedJobs, { source: 'remote' });
        return true;
    }

    const appliedJobs = getAppliedJobIds();
    appliedJobs.add(normalizedJobId);
    setAppliedJobIds(appliedJobs, { source: 'local' });
    return true;
}

async function removeAppliedJob(jobId) {
    const normalizedJobId = `${jobId ?? ''}`.trim();
    if (!normalizedJobId) {
        throw new Error('Job ID is required.');
    }

    if (appliedJobsPersistenceMode === 'remote') {
        await request(`/v1/jobs/applied/${encodeURIComponent(normalizedJobId)}`, {
            method: 'DELETE',
            headers: {
                'x-api-key': getActiveApiKey(),
            },
        });
        const appliedJobs = getAppliedJobIds();
        appliedJobs.delete(normalizedJobId);
        setAppliedJobIds(appliedJobs, { source: 'remote' });
        return false;
    }

    const appliedJobs = getAppliedJobIds();
    appliedJobs.delete(normalizedJobId);
    setAppliedJobIds(appliedJobs, { source: 'local' });
    return false;
}

async function toggleAppliedJob(jobId) {
    const normalizedJobId = `${jobId ?? ''}`.trim();
    const appliedJobs = getAppliedJobIds();
    return appliedJobs.has(normalizedJobId)
        ? removeAppliedJob(normalizedJobId)
        : markAppliedJob(normalizedJobId);
}

async function handleAppliedJobToggle(jobId) {
    try {
        const isApplied = await toggleAppliedJob(jobId);
        rerenderFromLastResponse();
        showStatus(isApplied ? 'Job marked as applied.' : 'Applied mark removed.', 'success');
    } catch (error) {
        showStatus(error.message, 'error');
    }
}

async function handleClearAppliedJobs() {
    try {
        if (appliedJobsPersistenceMode === 'remote') {
            await request('/v1/jobs/applied', {
                method: 'DELETE',
                headers: {
                    'x-api-key': getActiveApiKey(),
                },
            });
            setAppliedJobIds(new Set(), { source: 'remote' });
        } else {
            setAppliedJobIds(new Set(), { source: 'local' });
        }
    } catch (error) {
        showStatus(error.message, 'error');
        return;
    }

    rerenderFromLastResponse();
    showStatus('Applied marks cleared.', 'success');
}

function openVisibleJobs() {
    if (lastVisibleItems.length === 0) {
        showStatus('No visible jobs to open.', 'error');
        return;
    }

    for (const item of lastVisibleItems) {
        if (item.url) {
            window.open(item.url, '_blank', 'noopener,noreferrer');
        }
    }
    showStatus(`Opened ${lastVisibleItems.length} jobs in new tabs. Mark applied to hide them from future searches.`, 'success');
}

async function loadAlerts() {
    try {
        const apiKey = getActiveApiKey();
        if (!alertsList || !apiKey) {
            renderAlerts([], {
                emptySummary: 'Log in to view and manage saved schedules.',
            });
            return;
        }

        if (refreshAlertsButton) {
            refreshAlertsButton.disabled = true;
        }
        const response = await request('/v1/jobs/alerts', {
            method: 'GET',
            headers: {
                'x-api-key': apiKey,
            },
        });
        renderAlerts(response.alerts ?? []);
    } catch (error) {
        renderAlerts([]);
        showStatus(error.message, 'error');
    } finally {
        if (refreshAlertsButton) {
            refreshAlertsButton.disabled = false;
        }
    }
}

function renderAlerts(alerts, options = {}) {
    if (!alertsList) {
        return;
    }

    alertsList.innerHTML = '';
    if (alertsSummary) {
        alertsSummary.textContent = alerts.length === 0
            ? (options.emptySummary ?? 'No saved alerts yet. Save one or more cron lines to create recurring deliveries.')
            : `${alerts.length} saved ${alerts.length === 1 ? 'alert' : 'alerts'} for this API key.`;
    }

    if (alerts.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state';
        emptyState.textContent = 'No email alerts saved yet.';
        alertsList.append(emptyState);
        return;
    }

    for (const alert of alerts) {
        const card = document.createElement('article');
        card.className = 'alert-card';

        const kicker = document.createElement('div');
        kicker.className = 'alert-card__kicker';
        kicker.textContent = alert.alertName || 'Recurring alert';

        const title = document.createElement('h3');
        title.textContent = summarizeAlertTarget(alert.searchMetadata);

        const meta = document.createElement('p');
        meta.className = 'alert-card__meta';
        meta.textContent = [
            alert.recipientEmail,
            alert.cronExpression,
            `next ${formatDateTime(alert.nextRunAt)}`,
        ].filter(Boolean).join(' · ');

        const stats = document.createElement('p');
        stats.className = 'alert-card__stats';
        stats.textContent = [
            `emails ${alert.totalEmailsSent ?? 0}`,
            `jobs ${alert.totalJobsSent ?? 0}`,
            `last result ${alert.lastResultCount ?? 0}`,
            alert.lastSentAt ? `last sent ${formatDateTime(alert.lastSentAt)}` : null,
            alert.lastError ? `last error ${alert.lastError}` : null,
        ].filter(Boolean).join(' · ');

        const config = document.createElement('div');
        config.className = 'alert-card__config';
        [
            alert.searchInputSummary?.resumeUrl ? 'Resume URL' : null,
            alert.searchInputSummary?.hasResumeFile ? 'Resume file stored' : null,
            alert.searchInputSummary?.publishedAt ? `Posted ${alert.searchInputSummary.publishedAt}` : null,
            alert.searchInputSummary?.resumeMatchMinScore != null || alert.searchInputSummary?.resumeMatchMaxScore != null
                ? `Resume fit ${alert.searchInputSummary.resumeMatchMinScore ?? 1}-${alert.searchInputSummary.resumeMatchMaxScore ?? 10}/10`
                : null,
        ].filter(Boolean).forEach((value) => {
            config.append(createChip(value, 'default'));
        });

        const actions = document.createElement('div');
        actions.className = 'alert-card__actions';

        const loadButton = document.createElement('button');
        loadButton.type = 'button';
        loadButton.className = 'button button--ghost';
        loadButton.textContent = 'Load into form';
        loadButton.addEventListener('click', () => {
            loadAlertIntoForm(alert);
            showStatus(
                `Loaded "${alert.alertName || summarizeAlertTarget(alert.searchMetadata)}" into the form.${alert.searchInputSummary?.hasResumeFile ? ' Reattach the resume file before saving if you need the file-based match again.' : ''}`,
                'success',
            );
        });

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'button button--ghost';
        deleteButton.textContent = 'Delete alert';
        deleteButton.addEventListener('click', async () => {
            try {
                await deleteAlert(alert.id);
                await loadAlerts();
                showStatus('Email alert deleted.', 'success');
            } catch (error) {
                showStatus(error.message, 'error');
            }
        });

        actions.append(loadButton, deleteButton);
        card.append(kicker, title, meta, stats);
        if (config.childElementCount > 0) {
            card.append(config);
        }
        card.append(actions);
        alertsList.append(card);
    }
}

async function deleteAlert(alertId) {
    const apiKey = getActiveApiKey();
    if (!apiKey) {
        throw new Error('Log in to continue.');
    }

    await request(`/v1/jobs/alerts/${alertId}`, {
        method: 'DELETE',
        headers: {
            'x-api-key': apiKey,
        },
    });
}

function summarizeAlertTarget(searchMetadata = {}) {
    const primary = [searchMetadata.title, searchMetadata.location].filter(Boolean).join(' · ');
    const companies = Array.isArray(searchMetadata.companyName) && searchMetadata.companyName.length > 0
        ? searchMetadata.companyName.join(', ')
        : null;

    return primary || companies || 'Saved jobs alert';
}

function applyMultiSelectValues(fieldName, values = []) {
    const field = getField(fieldName);
    if (!field?.options) {
        return;
    }

    for (const option of field.options) {
        option.selected = values.includes(option.value);
    }
}

function loadAlertIntoForm(alert) {
    if (!searchForm) {
        return;
    }

    const summary = alert.searchInputSummary ?? {};
    const setValue = (fieldName, value) => {
        const field = getField(fieldName);
        if (field) {
            field.value = value ?? '';
        }
    };

    setValue('alertName', alert.alertName ?? '');
    setValue('deliveryEmail', alert.recipientEmail ?? '');
    setValue('cronExpression', alert.cronExpression ?? '');
    setValue('title', summary.title ?? '');
    setValue('location', summary.location ?? '');
    setValue('publishedAt', summary.publishedAt ?? '');
    setValue('companyName', Array.isArray(summary.companyName) ? summary.companyName.join(', ') : '');
    setValue('companyId', Array.isArray(summary.companyId) ? summary.companyId.join(', ') : '');
    setValue('resumeUrl', summary.resumeUrl ?? '');
    setValue('resumeMatchMinScore', summary.resumeMatchMinScore ?? '');
    setValue('resumeMatchMaxScore', summary.resumeMatchMaxScore ?? '');
    if (getField('resumeFile')) {
        getField('resumeFile').value = '';
    }
    applyMultiSelectValues('workType', summary.workType ?? []);
    applyMultiSelectValues('contractType', summary.contractType ?? []);
    applyMultiSelectValues('experienceLevel', summary.experienceLevel ?? []);
    updateResumeFileState();
    syncScoreRangeControlsFromFields();
    persistPreferences();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function formatDateTime(value) {
    if (!value) {
        return 'n/a';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }

    return date.toLocaleString();
}

function persistPreferences() {
    const existing = readStoredPreferences();
    const readValue = (fieldName, fallback = '') => getField(fieldName)
        ? readFieldValue(fieldName, fallback)
        : (existing[fieldName] ?? fallback);
    const readSelected = (fieldName) => getField(fieldName)
        ? readSelectedValues(fieldName)
        : (Array.isArray(existing[fieldName]) ? existing[fieldName] : []);

    const preferences = {
        ...existing,
        apiKey: normalizeApiKeyValue(apiKeyInput?.value) || getStoredApiKey(existing) || '',
        hideApplied: hideAppliedInput?.checked ?? true,
        resultsSort: resultsSortInput?.value ?? 'api',
        signupName: readValue('signupName'),
        signupEmail: readValue('signupEmail'),
        alertName: readValue('alertName'),
        title: readValue('title'),
        location: readValue('location'),
        publishedAt: readValue('publishedAt'),
        companyName: readValue('companyName'),
        companyId: readValue('companyId'),
        resumeUrl: readValue('resumeUrl'),
        resumeMatchMinScore: readValue('resumeMatchMinScore'),
        resumeMatchMaxScore: readValue('resumeMatchMaxScore'),
        phoneCountryCode: readValue('phoneCountryCode'),
        phoneNumber: readValue('phoneNumber'),
        deliveryEmail: readValue('deliveryEmail'),
        cronExpression: readValue('cronExpression'),
        workType: readSelected('workType'),
        contractType: readSelected('contractType'),
        experienceLevel: readSelected('experienceLevel'),
    };

    writeStoredPreferences(preferences);
}

function hydratePreferences() {
    if (apiKeyInput) {
        apiKeyInput.value = defaultApiKeyValue();
    }

    try {
        const preferences = readStoredPreferences();
        if (!preferences || typeof preferences !== 'object') {
            return;
        }
        const normalizedStoredApiKey = normalizeApiKeyValue(preferences.apiKey);
        if (normalizedStoredApiKey !== `${preferences.apiKey ?? ''}`) {
            writeStoredPreferences({
                ...preferences,
                apiKey: normalizedStoredApiKey,
            });
        }

        if (apiKeyInput) {
            apiKeyInput.value = normalizedStoredApiKey || apiKeyInput.value;
        }
        if (hideAppliedInput) {
            hideAppliedInput.checked = preferences.hideApplied ?? true;
        }
        if (resultsSortInput) {
            resultsSortInput.value = preferences.resultsSort ?? 'api';
        }

        const phoneParts = preferences.phoneCountryCode != null
            ? {
                countryCode: preferences.phoneCountryCode,
                localNumber: preferences.phoneNumber ?? '',
            }
            : splitPhoneNumber(preferences.phoneNumber);
        const phoneCountryCodeField = getField('phoneCountryCode');
        if (phoneCountryCodeField) {
            phoneCountryCodeField.value = phoneParts.countryCode;
        }
        const phoneField = getField('phoneNumber');
        if (phoneField) {
            phoneField.value = phoneParts.localNumber;
        }

        for (const fieldName of [
            'alertName',
            'title',
            'signupName',
            'signupEmail',
            'location',
            'publishedAt',
            'companyName',
            'companyId',
            'resumeUrl',
            'resumeMatchMinScore',
            'resumeMatchMaxScore',
            'deliveryEmail',
            'cronExpression',
        ]) {
            const field = getField(fieldName);
            if (preferences[fieldName] != null && field) {
                field.value = preferences[fieldName];
            }
        }

        for (const [fieldName, values] of Object.entries({
            workType: preferences.workType,
            contractType: preferences.contractType,
            experienceLevel: preferences.experienceLevel,
        })) {
            const field = getField(fieldName);
            if (!Array.isArray(values) || !field) {
                continue;
            }

            for (const option of field.options) {
                option.selected = values.includes(option.value);
            }
        }

        syncScoreRangeControlsFromFields();
        syncOtpFormState();
    } catch {
        if (apiKeyInput) {
            apiKeyInput.value = defaultApiKeyValue();
        }
    }
}
