// Pure resume -> search-form autofill extraction.
// Only high-confidence signals are returned: a field stays null when the
// resume does not clearly state it, so the form is never filled with a guess.

const SENIORITY_PREFIX = '(?:Senior|Sr\\.?|Lead|Principal|Staff|Associate|Junior|Jr\\.?|Entry[- ]Level|Chief|Head of|Vice President(?: of)?|VP(?: of)?|Director(?: of)?)';
const DOMAIN_WORDS = [
    'Backend', 'Front[- ]?End', 'Full[- ]?Stack', 'Software', 'Web', 'Mobile',
    'Android', 'iOS', 'Data', 'Machine Learning', 'Artificial Intelligence',
    'AI', 'ML', 'DevOps', 'Site Reliability', 'Platform', 'Cloud', 'Security',
    'QA', 'Quality Assurance', 'Test', 'Automation', 'Product', 'Project',
    'Program', 'Operations', 'Business', 'Marketing', 'Sales',
    'Customer Success', 'Human Resources', 'HR', 'UI/UX', 'UI', 'UX',
    'Graphic', 'Content', 'Finance', 'Supply Chain', 'Engineering',
    'Systems', 'Network', 'Database', 'Embedded', 'Blockchain',
].join('|');
const ROLE_NOUN = '(?:Engineer|Developer|Manager|Designer|Analyst|Scientist|Architect|Consultant|Specialist|Executive|Owner|Administrator|Recruiter|Accountant|Lead)';
const TITLE_PATTERN = new RegExp(
    `\\b((?:${SENIORITY_PREFIX}\\s+)?(?:(?:${DOMAIN_WORDS})\\s+){0,2}(?:${ROLE_NOUN}(?:\\s+Intern)?|Intern))\\b`,
    'gi',
);
const SDE_PATTERN = /\b(SDE[-\s]?(?:I{1,3}|[1-3]))\b/i;

const KNOWN_CITIES = new Map(Object.entries({
    bengaluru: 'Bengaluru', bangalore: 'Bengaluru', mumbai: 'Mumbai',
    bombay: 'Mumbai', delhi: 'Delhi', 'new delhi': 'New Delhi',
    hyderabad: 'Hyderabad', chennai: 'Chennai', madras: 'Chennai',
    pune: 'Pune', kolkata: 'Kolkata', calcutta: 'Kolkata',
    ahmedabad: 'Ahmedabad', jaipur: 'Jaipur', gurugram: 'Gurugram',
    gurgaon: 'Gurugram', noida: 'Noida', kochi: 'Kochi',
    coimbatore: 'Coimbatore', indore: 'Indore', lucknow: 'Lucknow',
    chandigarh: 'Chandigarh', bhubaneswar: 'Bhubaneswar',
    thiruvananthapuram: 'Thiruvananthapuram', trivandrum: 'Thiruvananthapuram',
    mysuru: 'Mysuru', mysore: 'Mysore', nagpur: 'Nagpur', surat: 'Surat',
    vadodara: 'Vadodara', patna: 'Patna', ranchi: 'Ranchi',
    deoghar: 'Deoghar', prayagraj: 'Prayagraj', allahabad: 'Prayagraj',
    varanasi: 'Varanasi', kanpur: 'Kanpur', bhopal: 'Bhopal',
    visakhapatnam: 'Visakhapatnam', vizag: 'Visakhapatnam',
    goa: 'Goa', remote: 'Remote',
    singapore: 'Singapore', dubai: 'Dubai', 'abu dhabi': 'Abu Dhabi',
    london: 'London', berlin: 'Berlin', munich: 'Munich',
    amsterdam: 'Amsterdam', dublin: 'Dublin', toronto: 'Toronto',
    vancouver: 'Vancouver', sydney: 'Sydney', melbourne: 'Melbourne',
    'new york': 'New York', 'san francisco': 'San Francisco',
    seattle: 'Seattle', austin: 'Austin', boston: 'Boston',
    chicago: 'Chicago', 'los angeles': 'Los Angeles',
}));

const SECTION_HEADING = /^(experience|work experience|employment|skills|education|projects|summary|profile|objective|certifications?|achievements?|languages?)\b/i;

function cleanLine(value) {
    return `${value ?? ''}`.replace(/\s+/g, ' ').trim();
}

function headerLines(resumeText, maxLines = 20) {
    const lines = `${resumeText ?? ''}`
        .split('\n')
        .map(cleanLine)
        .filter(Boolean);
    const header = [];
    for (const line of lines) {
        if (header.length >= maxLines) break;
        // Once a body section starts, later lines are job/company details,
        // not the candidate's own title/location.
        if (header.length > 2 && SECTION_HEADING.test(line) && line.length < 40) break;
        header.push(line);
    }
    return header;
}

function normalizeTitle(raw) {
    return cleanLine(raw)
        .replace(/^Sr\.?\s+/i, 'Senior ')
        .replace(/^Jr\.?\s+/i, 'Junior ')
        .replace(/\s+at\s+.*$/i, '')
        .replace(/[.]+$/, '')
        .trim();
}

function titleCandidatesIn(text) {
    const candidates = [];
    for (const match of `${text ?? ''}`.matchAll(TITLE_PATTERN)) {
        const title = normalizeTitle(match[1]);
        // A bare role noun ("Manager", "Lead") is too vague to search with.
        if (title.split(/\s+/).length >= 2) candidates.push(title);
    }
    const sde = `${text ?? ''}`.match(SDE_PATTERN);
    if (sde) candidates.push(sde[1].toUpperCase().replace(/\s+/, '-'));
    return candidates;
}

function extractTitle(resumeText, lines) {
    // Explicit label wins: "Title: Senior Backend Developer".
    const labelled = `${resumeText ?? ''}`.slice(0, 3000).match(
        /(?:current\s+(?:role|title)|job\s+title|title|role|designation|position)\s*[:\-]\s*([^\n|•·]{3,70})/i,
    );
    if (labelled) {
        const [candidate] = titleCandidatesIn(labelled[1]);
        if (candidate) return candidate;
        const raw = normalizeTitle(labelled[1].split(/[,;]/)[0]);
        if (raw && raw.length <= 60 && !/[@\d]/.test(raw)) return raw;
    }

    // Header lines, segment by segment ("Name | Senior Backend Developer | City").
    let best = null;
    lines.forEach((line, lineIndex) => {
        if (/@|https?:|www\./i.test(line) && !line.includes('|')) return;
        for (const segment of line.split(/[|•·—–]/)) {
            const cleanSegment = cleanLine(segment);
            if (!cleanSegment || cleanSegment.length > 90) continue;
            for (const candidate of titleCandidatesIn(cleanSegment)) {
                const exact = cleanSegment.toLowerCase() === candidate.toLowerCase()
                    || cleanSegment.toLowerCase().startsWith(`${candidate.toLowerCase()},`)
                    || cleanSegment.toLowerCase().startsWith(`${candidate.toLowerCase()} at `);
                const score = (exact ? 100 : 40)
                    + (/\b(senior|lead|principal|staff|director|head|chief)\b/i.test(candidate) ? 10 : 0)
                    - lineIndex * 3;
                if (!best || score > best.score) best = { candidate, score };
            }
        }
    });
    if (best) return best.candidate;

    // Fallback: a title mentioned in the opening summary ("5+ years as a
    // Senior Backend Developer ..."). Earliest senior-sounding one wins.
    const opening = `${resumeText ?? ''}`.slice(0, 3000);
    const candidates = titleCandidatesIn(opening);
    return candidates.find((c) => /\b(senior|lead|principal|staff)\b/i.test(c))
        ?? candidates[0]
        ?? null;
}

function extractLocation(resumeText, lines) {
    const labelled = `${resumeText ?? ''}`.slice(0, 3000).match(
        /(?:location|based\s+in|residing\s+in|address)\s*[:\-]\s*([A-Za-z][A-Za-z .'-]{1,40}(?:,\s*[A-Za-z][A-Za-z .'-]{1,40})?)/i,
    );
    if (labelled) {
        const value = cleanLine(labelled[1]).replace(/[.]+$/, '');
        if (value && !/@/.test(value)) return canonicalCity(value);
    }

    for (const line of lines.slice(0, 14)) {
        for (const segment of line.split(/[|•·—–]/)) {
            const cleanSegment = cleanLine(segment);
            if (!cleanSegment || cleanSegment.length > 60 || /@|https?:/i.test(cleanSegment)) continue;
            const cityMatch = matchKnownCity(cleanSegment);
            if (cityMatch) return cityMatch;
            // Generic "City, State" / "City, Country" contact segment.
            const generic = cleanSegment.match(/^([A-Z][A-Za-z .'-]{1,30}),\s*([A-Z][A-Za-z .'-]{1,30})$/);
            if (generic && !titleCandidatesIn(cleanSegment).length) {
                return `${generic[1].trim()}, ${generic[2].trim()}`;
            }
        }
    }
    return null;
}

function canonicalCity(value) {
    const [city, ...rest] = value.split(',').map((part) => part.trim());
    const canonical = KNOWN_CITIES.get(city.toLowerCase()) ?? city;
    return [canonical, ...rest].filter(Boolean).join(', ');
}

function matchKnownCity(segment) {
    const lower = segment.toLowerCase();
    // Longest city name first so "New Delhi" beats "Delhi".
    const cities = [...KNOWN_CITIES.keys()].sort((a, b) => b.length - a.length);
    for (const city of cities) {
        const index = lower.search(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));
        if (index === -1) continue;
        // Only accept when the segment is basically the place itself
        // ("Bengaluru", "Bangalore, India", "HSR Layout, Bengaluru"),
        // not a sentence that merely mentions a city.
        const words = segment.split(/\s+/).length;
        if (words > 6) continue;
        const after = segment.slice(index + city.length).match(/^\s*,\s*([A-Za-z][A-Za-z .'-]{1,30})/);
        const canonical = KNOWN_CITIES.get(city);
        return after ? `${canonical}, ${cleanLine(after[1])}` : canonical;
    }
    return null;
}

function extractYearsExperience(resumeText) {
    const text = `${resumeText ?? ''}`;
    const patterns = [
        /(\d{1,2})(?:\.\d+)?\s*\+\s*years?(?:\s+of)?\s+(?:professional\s+|relevant\s+|work\s+)?experience/i,
        /(\d{1,2})(?:\.\d+)?\s+years?(?:\s+of)?\s+(?:professional\s+|relevant\s+|work\s+)?experience/i,
        /(?:total\s+)?experience\s*(?:of|:|-)?\s*(\d{1,2})(?:\.\d+)?\s*\+?\s*years?/i,
    ];
    for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match) {
            const years = Number.parseInt(match[1], 10);
            if (Number.isFinite(years) && years >= 0 && years <= 50) return years;
        }
    }
    return null;
}

function experienceLevelFor(title, yearsExperience) {
    const titleText = `${title ?? ''}`;
    let titleLevel = null;
    if (/\b(intern|apprentice|trainee)\b/i.test(titleText)) titleLevel = 1;
    else if (/\b(director|head of|vice president|vp|chief)\b/i.test(titleText)) titleLevel = 5;
    else if (/\b(senior|lead|principal|staff)\b/i.test(titleText)) titleLevel = 4;
    else if (/\bassociate\b/i.test(titleText)) titleLevel = 3;
    else if (/\b(junior|entry[- ]level)\b/i.test(titleText)) titleLevel = 2;

    let yearsLevel = null;
    if (yearsExperience != null) {
        if (yearsExperience >= 5) yearsLevel = 4;
        else if (yearsExperience >= 2) yearsLevel = 3;
        else yearsLevel = 2;
    }

    // Current-title extremes (intern / director) describe the target level
    // better than a years count; otherwise take the stronger signal.
    if (titleLevel === 1 || titleLevel === 5) return titleLevel;
    if (titleLevel != null && yearsLevel != null) return Math.max(titleLevel, yearsLevel);
    return titleLevel ?? yearsLevel;
}

export function extractResumeAutofill(resumeText) {
    const lines = headerLines(resumeText);
    const title = extractTitle(resumeText, lines);
    const location = extractLocation(resumeText, lines);
    const yearsExperience = extractYearsExperience(resumeText);
    const experienceLevel = experienceLevelFor(title, yearsExperience);
    return {
        title: title ?? null,
        location: location ?? null,
        experienceLevel: experienceLevel != null ? `${experienceLevel}` : null,
        yearsExperience,
    };
}
