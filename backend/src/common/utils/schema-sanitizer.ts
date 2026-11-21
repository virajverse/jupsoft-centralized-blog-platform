/**
 * Utilities for normalizing Schema.org JSON-LD inputs so <script> wrapper tags
 * pasted by users never break consumer <script type="application/ld+json"> output.
 */

const SCRIPT_BLOCK_REGEX = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
const LEADING_SCRIPT_OPEN_REGEX = /^\s*<script\b[^>]*>/i;
const TRAILING_SCRIPT_CLOSE_REGEX = /<\/script>\s*$/i;

/**
 * Strips outer <script type="application/ld+json">...</script> wrapper tags from customSchema.
 * If multiple valid JSON-LD <script> blocks were pasted together, merges them into a @graph object.
 */
export function sanitizeCustomSchema(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const matches: string[] = [];
  let match: RegExpExecArray | null;
  SCRIPT_BLOCK_REGEX.lastIndex = 0;

  while ((match = SCRIPT_BLOCK_REGEX.exec(trimmed)) !== null) {
    const inner = (match[1] || '').trim();
    if (inner) matches.push(inner);
  }

  if (matches.length === 1) {
    return matches[0];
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
        // Ignore unparseable block when attempting multi-block @graph merge
      }
    }
    if (parsedBlocks.length === matches.length) {
      return JSON.stringify(
        {
          '@context': 'https://schema.org',
          '@graph': parsedBlocks,
        },
        null,
        2,
      );
    }
    return matches.join('\n');
  }

  return trimmed
    .replace(LEADING_SCRIPT_OPEN_REGEX, '')
    .replace(TRAILING_SCRIPT_CLOSE_REGEX, '')
    .trim();
}

/**
 * Parses sanitized customSchema into a plain JSON object/array for API emission.
 * Returns null when empty or invalid JSON so callers can fall back to auto-generated schema.
 */
export function parseCustomSchemaObject(
  raw?: string | null,
): Record<string, unknown> | unknown[] | null {
  const cleaned = sanitizeCustomSchema(raw);
  if (!cleaned) return null;

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown> | unknown[];
    }
  } catch {
    return null;
  }
  return null;
}

const LINK_HREF_REGEX = /<link\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/i;

/**
 * Trims canonicalUrl whitespace and extracts the href value if an HTML <link rel="canonical" ...> tag was pasted.
 */
export function sanitizeCanonicalUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const match = LINK_HREF_REGEX.exec(trimmed);
  if (match) {
    return (match[1] || match[2] || match[3] || '').trim();
  }
  return trimmed;
}
