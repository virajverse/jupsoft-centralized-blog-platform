const SCRIPT_BLOCK_REGEX = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
const LEADING_SCRIPT_OPEN_REGEX = /^\s*<script\b[^>]*>/i;
const TRAILING_SCRIPT_CLOSE_REGEX = /<\/script>\s*$/i;

export interface SanitizedSchemaResult {
  cleaned: string;
  strippedScriptTags: boolean;
}

export interface SchemaValidationResult {
  isEmpty: boolean;
  isValid: boolean;
  error: string | null;
  parsed: unknown | null;
  formatted: string | null;
}

/**
 * Removes <script type="application/ld+json">...</script> wrapper tags so only pure JSON-LD is saved.
 */
export function sanitizeCustomSchemaInput(raw?: string | null): SanitizedSchemaResult {
  if (!raw || typeof raw !== 'string') {
    return { cleaned: '', strippedScriptTags: false };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { cleaned: '', strippedScriptTags: false };
  }

  const hadScriptTag = /<\/?script\b/i.test(trimmed);
  if (!hadScriptTag) {
    return { cleaned: raw, strippedScriptTags: false };
  }

  const matches: string[] = [];
  let match: RegExpExecArray | null;
  SCRIPT_BLOCK_REGEX.lastIndex = 0;

  while ((match = SCRIPT_BLOCK_REGEX.exec(trimmed)) !== null) {
    const inner = (match[1] || '').trim();
    if (inner) matches.push(inner);
  }

  if (matches.length === 1) {
    return { cleaned: matches[0], strippedScriptTags: true };
  }

  if (matches.length > 1) {
    const parsedBlocks: unknown[] = [];
    for (const block of matches) {
      try {
        const parsed = JSON.parse(block);
        if (parsed && typeof parsed === 'object') {
          parsedBlocks.push(parsed);
        }
      } catch {
        // Ignore unparseable block when combining
      }
    }
    if (parsedBlocks.length === matches.length) {
      return {
        cleaned: JSON.stringify(
          {
            '@context': 'https://schema.org',
            '@graph': parsedBlocks,
          },
          null,
          2,
        ),
        strippedScriptTags: true,
      };
    }
    return { cleaned: matches.join('\n'), strippedScriptTags: true };
  }

  const stripped = trimmed
    .replace(LEADING_SCRIPT_OPEN_REGEX, '')
    .replace(TRAILING_SCRIPT_CLOSE_REGEX, '')
    .trim();

  return { cleaned: stripped, strippedScriptTags: stripped !== trimmed };
}

/**
 * Validates custom Schema.org JSON-LD and returns a prettified string when valid.
 */
export function validateCustomSchema(raw?: string | null): SchemaValidationResult {
  const { cleaned } = sanitizeCustomSchemaInput(raw);
  const text = cleaned.trim();
  if (!text) {
    return { isEmpty: true, isValid: true, error: null, parsed: null, formatted: null };
  }

  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
      return {
        isEmpty: false,
        isValid: false,
        error: 'Schema must be a JSON object or array (starting with { or [).',
        parsed: null,
        formatted: null,
      };
    }
    return {
      isEmpty: false,
      isValid: true,
      error: null,
      parsed,
      formatted: JSON.stringify(parsed, null, 2),
    };
  } catch (err) {
    return {
      isEmpty: false,
      isValid: false,
      error: err instanceof Error ? err.message : 'Invalid JSON syntax',
      parsed: null,
      formatted: null,
    };
  }
}

const LINK_HREF_REGEX = /<link\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/i;

export interface SanitizedCanonicalResult {
  cleaned: string;
  strippedLinkTag: boolean;
}

/**
 * Extracts href URL if a <link rel="canonical" ...> tag was pasted, otherwise leaves typing intact for input editing.
 */
export function sanitizeCanonicalUrlInput(raw?: string | null): SanitizedCanonicalResult {
  if (!raw || typeof raw !== 'string') {
    return { cleaned: '', strippedLinkTag: false };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { cleaned: '', strippedLinkTag: false };
  }

  const match = LINK_HREF_REGEX.exec(trimmed);
  if (match) {
    const extracted = (match[1] || match[2] || match[3] || '').trim();
    return { cleaned: extracted, strippedLinkTag: true };
  }

  return { cleaned: raw, strippedLinkTag: false };
}

/**
 * Validates that an entered Canonical URL is empty or a valid http/https URL.
 */
export function isValidCanonicalUrl(raw?: string | null): boolean {
  const { cleaned } = sanitizeCanonicalUrlInput(raw);
  const value = cleaned.trim();
  if (!value) return true;
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(value);
}
